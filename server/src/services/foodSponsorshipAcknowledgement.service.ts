import { FoodSlot, IFoodSlot } from '../models/Finance.js';
import { Home } from '../models/Core.js';
import { User } from '../models/User.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  sendAskEvaFoodAcknowledgement,
  sendDonorEmail,
  sendWhatsApp,
} from './integrations.service.js';
import { env } from '../config/env.js';
import { buildFoodPurpose, buildOccasionClause, type PurposeSlot } from '../utils/foodPurpose.js';
import { formatInr, notifyDonor, timeSlotLabel, DONOR_NOTIFICATION_TYPES } from './donorNotification.service.js';
import { formatDonorSalutationTitle } from '../utils/donorType.js';

const TRUST_NAME = 'M.S. Chellamuthu Trust and Research Foundation';

/** Turn stored purpose/reason into the clause used after "contribution of ₹X". */
export function sponsorshipDetailClause(reason: string): string {
  const trimmed = reason.trim().replace(/\.$/, '');
  if (!trimmed) return 'towards supporting our food sponsorship programme';

  if (/^towards /i.test(trimmed)) {
    return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
  }
  return `towards ${trimmed}`;
}

function buildNumberedPurposeForSlots(
  slots: IFoodSlot[],
  homeNames: Map<string, string>,
  multiline = false,
): string {
  const occasionClauses = [...new Set(slots.map(slotOccasionClause).filter(Boolean))];
  return buildFoodPurpose({
    slots: slots.map((s) => slotPurposeInput(s, homeNames.get(s.home_id) || 'our project')),
    occasionClause: occasionClauses.length === 1 ? occasionClauses[0] : undefined,
    multiline,
  });
}

function slotPurposeInput(slot: IFoodSlot, homeName: string): PurposeSlot {
  return {
    homeName: homeName || 'our project',
    timeSlot: slot.time_slot,
    outsideMealType: slot.time_slot === 'OUTSIDE_FOOD' ? slot.meal_type : null,
    date: slot.date,
  };
}

function slotOccasionClause(slot: IFoodSlot): string {
  const occasion = slot.sponsor_for?.trim() || slot.occasion_type?.replace(/_/g, ' ') || '';
  return buildOccasionClause({
    occasion,
    customOccasion: slot.occasion_note,
    personName: slot.donate_on_behalf_of,
  });
}

export function buildDetailFromSlot(slot: IFoodSlot, homeName: string): string {
  if (slot.reason?.trim()) {
    return sponsorshipDetailClause(slot.reason);
  }
  return sponsorshipDetailClause(
    buildFoodPurpose({
      slots: [slotPurposeInput(slot, homeName)],
      occasionClause: slotOccasionClause(slot),
    }),
  );
}

/** "towards providing …" → "Towards providing ….", for a standalone Purpose line. */
export function detailClauseToSentence(clause: string): string {
  const trimmed = clause.trim().replace(/\.$/, '');
  if (!trimmed) return '';
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}.`;
}

const MEAL_LABELS: Record<string, string> = {
  MORNING: 'Breakfast',
  AFTERNOON: 'Lunch',
  EVENING: 'Dinner',
  REFRESHMENTS: 'Refreshments',
  OUTSIDE_FOOD: 'Outside Food',
};

/** Build "Lunch ₹4,500 × 2 = ₹9,000" style lines for multi-meal bookings. */
export function buildMealBreakupLines(slots: IFoodSlot[]): string[] {
  const groups = new Map<string, { label: string; qty: number; unit: number }>();
  for (const slot of slots) {
    let label = MEAL_LABELS[slot.time_slot] || slot.time_slot;
    if (slot.time_slot === 'OUTSIDE_FOOD' && slot.meal_type) {
      label = `Outside Food (${slot.meal_type})`;
    } else if (slot.time_slot === 'REFRESHMENTS' && slot.meal_type) {
      label = `Refreshments (with ${slot.meal_type})`;
    }
    const unit = Number(slot.amount) || 0;
    const key = `${label}|${unit}`;
    const existing = groups.get(key);
    if (existing) existing.qty += 1;
    else groups.set(key, { label, qty: 1, unit });
  }
  return [...groups.values()].map((g) => {
    const lineTotal = g.unit * g.qty;
    if (g.unit <= 0) return `${g.label} × ${g.qty}`;
    return `${g.label} ${formatInr(g.unit)} × ${g.qty} = ${formatInr(lineTotal)}`;
  });
}

export function buildFoodSponsorshipAcknowledgementMessage(params: {
  donorName: string;
  title?: string | null;
  totalAmount: number;
  detailClause: string;
  breakupLines?: string[];
}): { subject: string; text: string; html: string } {
  const salutation = formatDonorSalutationTitle(params.title);
  const name = params.donorName.trim() || 'Donor';
  const greeting = salutation ? `Dear ${salutation} ${name},` : `Dear ${name},`;

  const breakupBlock =
    params.breakupLines && params.breakupLines.length > 0
      ? `\n\nEvent breakup:\n${params.breakupLines.map((l) => `• ${l}`).join('\n')}\nTotal: ${formatInr(params.totalAmount)}/-`
      : '';

  const text = `${greeting}

Greetings from ${TRUST_NAME}!

Thank you for registering your sponsorship with us.

We are grateful for your generous contribution of ${formatInr(params.totalAmount)} ${params.detailClause}.${breakupBlock}

Your kindness will help us serve those in need with dignity and care. We are honored to have you as a valued member of the Chellamuthu Trust family.

If you have any questions or would like to update your sponsorship details, please feel free to contact us.

Thank you once again for your trust and support.

With gratitude,
${TRUST_NAME}`;

  const html = text
    .split('\n\n')
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');

  return {
    subject: 'Thank you for registering your food sponsorship',
    text,
    html,
  };
}

/**
 * Always build the numbered, non-repeating purpose directly from the booked slots
 * so dates and homes/projects are never repeated.
 */
function combineDetailClauses(slots: IFoodSlot[], homeNames: Map<string, string>): string {
  return sponsorshipDetailClause(buildNumberedPurposeForSlots(slots, homeNames, true));
}

export async function sendFoodSponsorshipAcknowledgement(
  slotIds: string[],
): Promise<{ sent: boolean; emailSent: boolean; whatsappSent: boolean; slotIds: string[] }> {
  const ids = [...new Set(slotIds.filter(Boolean))];
  if (!ids.length) {
    return { sent: false, emailSent: false, whatsappSent: false, slotIds: [] };
  }

  const slots = await FoodSlot.find({ _id: { $in: ids } }).lean();
  if (!slots.length) throw new AppError('Food slot(s) not found', 404);

  const pending = slots.filter((s) => !s.acknowledgement_sent_at && s.donor_id && s.status === 'BOOKED');
  if (!pending.length) {
    return { sent: false, emailSent: false, whatsappSent: false, slotIds: ids };
  }

  const donorIds = [...new Set(pending.map((s) => s.donor_id!).filter(Boolean))];
  if (donorIds.length !== 1) {
    throw new AppError('All slots must belong to the same donor for a combined acknowledgement', 400);
  }

  const donorId = donorIds[0]!;
  const donor = await User.findById(donorId).select('name email phone role status title').lean();
  if (!donor || donor.role !== 'donor') {
    throw new AppError('Donor not found', 404);
  }

  const homeIds = [...new Set(pending.map((s) => s.home_id))];
  const homes = await Home.find({ _id: { $in: homeIds } }).select('name').lean();
  const homeNames = new Map(homes.map((h) => [h._id, h.name]));

  const totalAmount = pending.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
  const resolvedTotal =
    totalAmount || pending.reduce((sum, s) => sum + (Number(s.amount_paid) || 0), 0);
  const detailClause = combineDetailClauses(pending as IFoodSlot[], homeNames);
  const breakupLines = buildMealBreakupLines(pending as IFoodSlot[]);
  const { subject, text, html } = buildFoodSponsorshipAcknowledgementMessage({
    donorName: donor.name || 'Donor',
    title: (donor as { title?: string }).title,
    totalAmount: resolvedTotal,
    detailClause,
    breakupLines,
  });

  let emailSent = false;
  let whatsappSent = false;

  if (donor.email) {
    try {
      await sendDonorEmail(donor.email, subject, html, text);
      emailSent = true;
    } catch (err) {
      console.error('[food-ack] email failed:', err);
    }
  }

  // Requirement: Outside food bookings do NOT send a purpose message on WhatsApp.
  const nonOutsideSlots = (pending as IFoodSlot[]).filter(
    (s) => String(s.time_slot || '').toUpperCase() !== 'OUTSIDE_FOOD',
  );

  if (donor.phone && nonOutsideSlots.length > 0) {
    const whatsappPurpose = buildNumberedPurposeForSlots(nonOutsideSlots, homeNames, false);
    const whatsappAmount =
      nonOutsideSlots.reduce((sum, s) => sum + (Number(s.amount) || 0), 0) ||
      nonOutsideSlots.reduce((sum, s) => sum + (Number(s.amount_paid) || 0), 0) ||
      resolvedTotal;
    try {
      if (env.askevaToken) {
        // AskEva only sends approved templates: name, amount and numbered purpose go in as parameters.
        await sendAskEvaFoodAcknowledgement({
          phone: donor.phone,
          donorName: donor.name || 'Donor',
          amount: whatsappAmount,
          purpose: whatsappPurpose || 'Food sponsorship',
        });
      } else {
        await sendWhatsApp(donor.phone, text);
      }
      whatsappSent = true;
    } catch (err) {
      console.error('[food-ack] whatsapp failed:', err);
    }
  }

  const sentAt = new Date().toISOString();
  await FoodSlot.updateMany(
    { _id: { $in: pending.map((s) => s._id) } },
    { $set: { acknowledgement_sent_at: sentAt } },
  );

  const slotLabel = pending.length === 1
    ? timeSlotLabel(pending[0]!.time_slot).toLowerCase()
    : `${pending.length} food sponsorships`;

  await notifyDonor({
    userId: donorId,
    type: DONOR_NOTIFICATION_TYPES.FOOD_SPONSORSHIP_ACKNOWLEDGEMENT,
    title: 'Sponsorship registered — thank you!',
    message: `Thank you for registering your ${slotLabel}. We are grateful for your support.`,
    dedupeKey: `food_ack:${pending.map((s) => s._id).sort().join(',')}`,
  });

  return {
    sent: emailSent || whatsappSent,
    emailSent,
    whatsappSent,
    slotIds: pending.map((s) => s._id),
  };
}
