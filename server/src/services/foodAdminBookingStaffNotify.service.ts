import { FoodSlot, IFoodSlot } from '../models/Finance.js';
import { Home } from '../models/Core.js';
import { User } from '../models/User.js';
import { Notification } from '../models/Operations.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  sendDonorEmail,
  sendAskEvaStaffFoodBookingNotify,
  sendWhatsApp,
} from './integrations.service.js';
import { getSocialWorkerIdsForHome } from './projectAssignment.service.js';
import { formatInr, timeSlotLabel } from './donorNotification.service.js';
import { normalizePaymentStatus } from './foodSlotPaymentNormalize.js';
import { formatPurposeDate, joinWithAnd } from '../utils/foodPurpose.js';
import { env } from '../config/env.js';

const TRUST_NAME = 'M.S. Chellamuthu Trust and Research Foundation';
export const ADMIN_FOOD_BOOKING_NOTIFY_TYPE = 'admin_food_booking';

function paymentStatusLabel(slot: IFoodSlot): string {
  if (String(slot.time_slot || '').toUpperCase() === 'OUTSIDE_FOOD') {
    return 'Outside Food';
  }
  const payment = normalizePaymentStatus(slot.payment_status, slot.status);
  if (payment === 'FULLY_PAID') return 'Paid Fully';
  if (payment === 'PARTIALLY_PAID') return 'Partially Paid';
  return 'Fully Pending';
}

/**
 * Group a home's slots by date (no repeated dates or home names) and number them:
 *   1) 02.01.2027 - Breakfast and Lunch (Paid Fully)
 *   2) 03.01.2027 - Dinner (Paid Fully)
 */
function buildNumberedHomeSlotLines(homeSlots: IFoodSlot[]): string[] {
  const byDate = new Map<string, { meals: string[]; statuses: Set<string>; total: number }>();
  const sorted = homeSlots
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.time_slot.localeCompare(b.time_slot));

  for (const slot of sorted) {
    const dateKey = slot.date || '';
    if (!byDate.has(dateKey)) {
      byDate.set(dateKey, { meals: [], statuses: new Set(), total: 0 });
    }
    const entry = byDate.get(dateKey)!;
    const meal = timeSlotLabel(slot.time_slot, slot.meal_type);
    if (!entry.meals.includes(meal)) entry.meals.push(meal);
    entry.statuses.add(paymentStatusLabel(slot));
    entry.total += Number(slot.amount) || 0;
  }

  return [...byDate.entries()].map(([dateKey, entry], idx) => {
    const formattedDate = formatPurposeDate(dateKey) || dateKey;
    const mealsText = joinWithAnd(entry.meals);
    const statusText = [...entry.statuses].join(' / ');
    const amountText = entry.total > 0 ? `, ${formatInr(entry.total)}` : '';
    return `${idx + 1}) ${formattedDate} - ${mealsText} (${statusText}${amountText})`;
  });
}

function buildStaffBookingMessage(params: {
  workerName: string;
  bookedByLabel: string;
  homeName: string;
  donorName: string;
  slotLines: string[];
  totalAmount: number;
  slotCount: number;
}): { subject: string; text: string; html: string; title: string; inAppMessage: string } {
  const greeting = params.workerName.trim() ? `Dear ${params.workerName.trim()},` : 'Dear Social Worker,';
  const slotBlock = params.slotLines.join('\n');
  const slotWord = params.slotCount === 1 ? 'slot' : 'slots';
  const totalLine = params.totalAmount > 0 ? `\n\nTotal amount: ${formatInr(params.totalAmount)}` : '';

  const text = `${greeting}

${params.bookedByLabel} has booked ${params.slotCount} food sponsorship ${slotWord} at ${params.homeName}.

Donor: ${params.donorName}

${slotBlock}${totalLine}

Please review the booking in the CRM and coordinate food distribution accordingly.

${TRUST_NAME}`;

  const html = text
    .split('\n\n')
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');

  const title = `New food sponsorship booked (${params.bookedByLabel})`;
  const inAppMessage = `${params.bookedByLabel} booked ${params.slotCount} food sponsorship ${slotWord} for ${params.donorName} at ${params.homeName}${params.totalAmount > 0 ? `. Total ${formatInr(params.totalAmount)}` : ''}.`;

  return {
    subject: `Food sponsorship booked at ${params.homeName}`,
    text,
    html,
    title,
    inAppMessage,
  };
}

async function notifyStaffInApp(params: {
  userId: string;
  title: string;
  message: string;
  dedupeKey: string;
}): Promise<boolean> {
  const existing = await Notification.findOne({
    user_id: params.userId,
    dedupe_key: params.dedupeKey,
  }).lean();
  if (existing) return false;

  await Notification.create({
    user_id: params.userId,
    type: ADMIN_FOOD_BOOKING_NOTIFY_TYPE,
    title: params.title,
    message: params.message,
    dedupe_key: params.dedupeKey,
    is_read: false,
  });
  return true;
}

export interface StaffFoodBookingNotifyResult {
  notifiedHomes: number;
  workersNotified: number;
  inAppSent: number;
  emailSent: number;
  whatsappSent: number;
  slotIds: string[];
  skipped?: string;
}

/**
 * Notify assigned social workers (wardens) for every home/project in a food booking
 * via In-App, Email, and AskEva WhatsApp (`staff_food_booking_notify`).
 */
export async function notifySocialWorkersOfFoodBooking(params: {
  slotIds: string[];
  bookedByLabel: string;
  force?: boolean;
}): Promise<StaffFoodBookingNotifyResult> {
  const ids = [...new Set(params.slotIds.filter(Boolean))];
  if (!ids.length) {
    return {
      notifiedHomes: 0,
      workersNotified: 0,
      inAppSent: 0,
      emailSent: 0,
      whatsappSent: 0,
      slotIds: [],
      skipped: 'no_slots',
    };
  }

  const slots = await FoodSlot.find({ _id: { $in: ids } }).lean();
  if (!slots.length) throw new AppError('Food slot(s) not found', 404);

  const pending = slots.filter(
    (s) =>
      ['BOOKED', 'PAID'].includes(String(s.status || '').toUpperCase()) &&
      (params.force || !s.staff_admin_booking_notify_sent_at),
  );
  if (!pending.length) {
    return {
      notifiedHomes: 0,
      workersNotified: 0,
      inAppSent: 0,
      emailSent: 0,
      whatsappSent: 0,
      slotIds: ids,
      skipped: 'already_notified',
    };
  }

  const homeIds = [...new Set(pending.map((s) => s.home_id))];
  const homes = await Home.find({ _id: { $in: homeIds } }).select('name').lean();
  const homeNames = new Map(homes.map((h) => [h._id, h.name]));

  const donorIds = [...new Set(pending.map((s) => s.donor_id).filter(Boolean))] as string[];
  const donorNameById = new Map<string, string>();
  if (donorIds.length) {
    const donors = await User.find({ _id: { $in: donorIds } }).select('name').lean();
    donors.forEach((d) => donorNameById.set(d._id, d.name || 'Donor'));
  }

  let notifiedHomes = 0;
  let workersNotified = 0;
  let inAppSent = 0;
  let emailSent = 0;
  let whatsappSent = 0;

  const slotsByHome = new Map<string, IFoodSlot[]>();
  for (const slot of pending as IFoodSlot[]) {
    const list = slotsByHome.get(slot.home_id) || [];
    list.push(slot);
    slotsByHome.set(slot.home_id, list);
  }

  for (const [homeId, homeSlots] of slotsByHome) {
    const workerIds = await getSocialWorkerIdsForHome(homeId);
    if (!workerIds.length) continue;

    const workers = await User.find({ _id: { $in: workerIds }, role: 'warden', status: 'active' })
      .select('name email phone')
      .lean();
    if (!workers.length) continue;

    const sortedSlotIds = homeSlots.map((s) => s._id).sort().join(',');
    const homeName = homeNames.get(homeId) || 'your project';
    const slotLines = buildNumberedHomeSlotLines(homeSlots);
    const totalAmount = homeSlots.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);

    const donorNames = [
      ...new Set(
        homeSlots.map((s) => s.donor_name?.trim() || (s.donor_id ? donorNameById.get(s.donor_id) : '') || 'Donor'),
      ),
    ];
    const donorName = donorNames.length === 1 ? donorNames[0]! : donorNames.join(', ');
    const whatsappDetails = slotLines.join('; ');

    notifiedHomes += 1;

    for (const worker of workers) {
      workersNotified += 1;
      const workerName = worker.name || 'Social Worker';
      const { subject, text, html, title, inAppMessage } = buildStaffBookingMessage({
        workerName,
        bookedByLabel: params.bookedByLabel,
        homeName,
        donorName,
        slotLines,
        totalAmount,
        slotCount: homeSlots.length,
      });

      const dedupeKey = `food_booking_staff:${homeId}:${sortedSlotIds}:${worker._id}`;
      if (await notifyStaffInApp({ userId: worker._id, title, message: inAppMessage, dedupeKey })) {
        inAppSent += 1;
      }

      if (worker.email) {
        try {
          await sendDonorEmail(worker.email, subject, html, text);
          emailSent += 1;
        } catch (err) {
          console.error('[staff-food-notify] email failed:', worker._id, err);
        }
      }

      if (worker.phone) {
        try {
          if (env.askevaToken) {
            await sendAskEvaStaffFoodBookingNotify({
              phone: worker.phone,
              workerName,
              homeName,
              donorName,
              details: whatsappDetails,
              bookedBy: params.bookedByLabel,
            });
          } else {
            await sendWhatsApp(worker.phone, text);
          }
          whatsappSent += 1;
        } catch (err) {
          console.error('[staff-food-notify] whatsapp failed:', worker._id, err);
        }
      }
    }
  }

  const sentAt = new Date().toISOString();
  await FoodSlot.updateMany(
    { _id: { $in: pending.map((s) => s._id) } },
    { $set: { staff_admin_booking_notify_sent_at: sentAt } },
  );

  return {
    notifiedHomes,
    workersNotified,
    inAppSent,
    emailSent,
    whatsappSent,
    slotIds: pending.map((s) => s._id),
  };
}

/** Notify assigned social workers about a donor pay-later booking request via WhatsApp. */
export async function notifySocialWorkersOfBookingRequestWhatsApp(params: {
  homeId: string;
  donorName: string;
  date: string;
  timeSlot: string;
  amount: number;
}) {
  const workerIds = await getSocialWorkerIdsForHome(params.homeId);
  if (!workerIds.length) return;

  const [home, workers] = await Promise.all([
    Home.findById(params.homeId).select('name').lean(),
    User.find({ _id: { $in: workerIds }, role: 'warden', status: 'active' })
      .select('name phone')
      .lean(),
  ]);

  const homeName = home?.name || 'your project';
  const formattedDate = formatPurposeDate(params.date) || params.date;
  const meal = timeSlotLabel(params.timeSlot);
  const amountText = params.amount > 0 ? `, ${formatInr(params.amount)}` : '';
  const details = `1) ${formattedDate} - ${meal} (Pay-Later Request${amountText})`;

  for (const worker of workers) {
    if (!worker.phone) continue;
    try {
      if (env.askevaToken) {
        await sendAskEvaStaffFoodBookingNotify({
          phone: worker.phone,
          workerName: worker.name || 'Social Worker',
          homeName,
          donorName: params.donorName || 'Donor',
          details,
          bookedBy: 'Donor Portal (Request)',
        });
      }
    } catch (err) {
      console.error('[staff-food-request-notify] whatsapp failed:', worker._id, err);
    }
  }
}

export async function notifySocialWorkersOfAdminFoodBooking(
  slotIds: string[],
  bookedByUserId: string,
): Promise<StaffFoodBookingNotifyResult> {
  const booker = await User.findById(bookedByUserId).select('name role').lean();
  if (!booker || !['admin', 'super_admin'].includes(booker.role)) {
    return {
      notifiedHomes: 0,
      workersNotified: 0,
      inAppSent: 0,
      emailSent: 0,
      whatsappSent: 0,
      slotIds: [],
      skipped: 'not_admin_booking',
    };
  }

  return notifySocialWorkersOfFoodBooking({
    slotIds,
    bookedByLabel: booker.name || 'Admin',
  });
}
