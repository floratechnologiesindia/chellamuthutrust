import { ThankYouNote, type ThankYouEntityType } from '../models/ThankYouNote.js';
import { User } from '../models/User.js';
import { Home } from '../models/Core.js';
import { FoodSlot, IFoodSlot, KindDonation, CorpusFundContribution } from '../models/Finance.js';
import { Donation, DonationPayment, Need, type IDonation, type IDonationPayment } from '../models/Operations.js';
import { AppError } from '../middleware/errorHandler.js';
import { sendDonorEmail, sendAskEvaThankYouLetter } from './integrations.service.js';
import { generateThanksLetterHtml } from '../utils/generateThanksLetterHtml.js';
import { generateThanksLetterText, type ThanksLetterTextData } from '../utils/generateThanksLetterText.js';
import { saveThanksLetterPdf } from '../utils/thanksLetterPdf.js';
import { getDonorDisplayEmail } from '../utils/donorEmail.js';
import { env } from '../config/env.js';
import { normalizePaymentStatus } from './foodSlotPaymentNormalize.js';
import { buildFoodPurpose, buildOccasionClause, type PurposeSlot } from '../utils/foodPurpose.js';

const TIME_SLOT_LABELS: Record<string, string> = {
  MORNING: 'Breakfast',
  AFTERNOON: 'Lunch',
  EVENING: 'Dinner',
  REFRESHMENTS: 'Refreshments',
  OUTSIDE_FOOD: 'Outside Food',
};

export interface DeliverThankYouInput {
  referenceKey: string;
  entityType: ThankYouEntityType;
  entityId: string;
  donorId?: string | null;
  donorName: string;
  donorEmail?: string | null;
  donorPhone?: string | null;
  amount: number;
  paymentMode?: string;
  paymentDate?: string;
  description: string;
  homeName?: string;
  isPartial?: boolean;
  balanceRemaining?: number;
  isInKind?: boolean;
  force?: boolean;
}

export interface DeliverThankYouResult {
  sent: boolean;
  skipped?: string;
  emailSent: boolean;
  whatsappSent: boolean;
  refNumber?: string;
}

function foodSlotLabel(slot: Pick<IFoodSlot, 'time_slot' | 'meal_type'>): string {
  const base = TIME_SLOT_LABELS[String(slot.time_slot || '').toUpperCase()] || slot.time_slot || 'meal';
  if (String(slot.time_slot).toUpperCase() === 'OUTSIDE_FOOD' && slot.meal_type) {
    return `${base} (${slot.meal_type})`;
  }
  return base;
}

export function isChequeAwaitingRealization(slot: {
  payment_mode?: string | null;
  cheque_status?: string | null;
}): boolean {
  const mode = String(slot.payment_mode ?? '').toLowerCase();
  if (!mode.includes('cheque')) return false;
  return String(slot.cheque_status ?? '').toUpperCase() !== 'REALIZED';
}

export async function allocateThankYouRefNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `TY-${year}-`;
  const count = await ThankYouNote.countDocuments({
    ref_number: { $regex: `^${prefix}` },
  });
  return `${prefix}${String(count + 1).padStart(6, '0')}`;
}

function buildNumberedFoodSlotsPurpose(
  slots: IFoodSlot[],
  homeNameById: Map<string, string>,
  multiline = true,
): string {
  const purposeSlots: PurposeSlot[] = slots.map((s) => ({
    homeName: homeNameById.get(s.home_id) || 'our project',
    timeSlot: s.time_slot,
    outsideMealType: s.time_slot === 'OUTSIDE_FOOD' ? s.meal_type : null,
    date: s.date,
  }));
  const occasionClauses = [
    ...new Set(
      slots
        .map((s) => {
          const occasion = s.sponsor_for?.trim() || s.occasion_type?.replace(/_/g, ' ') || '';
          return buildOccasionClause({
            occasion,
            customOccasion: s.occasion_note,
            personName: s.donate_on_behalf_of,
          });
        })
        .filter(Boolean),
    ),
  ];
  return buildFoodPurpose({
    slots: purposeSlots,
    occasionClause: occasionClauses.length === 1 ? occasionClauses[0] : undefined,
    multiline,
  });
}

export async function prepareFoodSlotThankYouContext(
  slot: IFoodSlot,
  options?: { paymentAmount?: number; previousPaid?: number },
) {
  const daySlots = await FoodSlot.find({
    donor_id: slot.donor_id,
    date: slot.date,
    status: { $in: ['BOOKED', 'PAID'] },
  }).lean();
  const effectiveSlots = (daySlots.length ? daySlots : [slot]) as IFoodSlot[];

  const homes = await Home.find({
    _id: { $in: [...new Set(effectiveSlots.map((s) => s.home_id).filter(Boolean))] },
  })
    .select('name')
    .lean();
  const homeNameById = new Map(homes.map((h) => [h._id, h.name]));

  const consolidatedPaid = effectiveSlots.reduce(
    (sum, s) => sum + Number(s.amount_paid ?? 0),
    0,
  );
  const consolidatedTotal = effectiveSlots.reduce((sum, s) => sum + Number(s.amount ?? 0), 0);
  const paid = Number(slot.amount_paid ?? 0);
  const previousPaid = Number(options?.previousPaid ?? 0);
  const paymentAmount = Number(options?.paymentAmount ?? Math.max(0, paid - previousPaid) ?? paid);
  const amountForLetter =
    consolidatedPaid > 0 ? consolidatedPaid : paymentAmount > 0 ? paymentAmount : paid;
  const isPartial = effectiveSlots.some(
    (s) => normalizePaymentStatus(s.payment_status, s.status) === 'PARTIALLY_PAID',
  );
  const description = buildNumberedFoodSlotsPurpose(effectiveSlots, homeNameById, true);

  return {
    referenceKey: `food:donor:${slot.donor_id}:day:${slot.date}`,
    effectiveSlots,
    amountForLetter,
    consolidatedTotal,
    consolidatedPaid,
    isPartial,
    balanceRemaining: isPartial ? Math.max(0, consolidatedTotal - consolidatedPaid) : 0,
    description,
  };
}

async function resolveDonorContacts(params: {
  donorId?: string | null;
  donorName: string;
  donorEmail?: string | null;
  donorPhone?: string | null;
  title?: string | null;
}) {
  let name = params.donorName?.trim() || 'Donor';
  let email = getDonorDisplayEmail(params.donorEmail);
  let phone = params.donorPhone?.trim() || null;
  let title = params.title || null;

  if (params.donorId) {
    const user = await User.findById(params.donorId).select('name email phone title').lean();
    if (user) {
      name = user.name || name;
      email = email || getDonorDisplayEmail(user.email);
      phone = phone || user.phone || null;
      title = title || (user as { title?: string }).title || null;
    }
  }

  return { name, email, phone, title };
}

export async function deliverThankYouNote(input: DeliverThankYouInput): Promise<DeliverThankYouResult> {
  if (!input.force) {
    const existing = await ThankYouNote.findOne({ reference_key: input.referenceKey }).lean();
    if (existing) {
      return {
        sent: Boolean(existing.email_sent || existing.whatsapp_sent),
        skipped: 'already_sent',
        emailSent: Boolean(existing.email_sent),
        whatsappSent: Boolean(existing.whatsapp_sent),
        refNumber: existing.ref_number,
      };
    }
  }

  const contacts = await resolveDonorContacts(input);
  const letterData: ThanksLetterTextData = {
    donorName: contacts.name,
    title: contacts.title,
    amount: Number(input.amount) || 0,
    paymentMode: input.paymentMode || (input.isInKind ? 'In-Kind' : 'Online'),
    paymentDate: input.paymentDate || new Date().toISOString().slice(0, 10),
    description: input.description,
    homeName: input.homeName,
    isPartial: Boolean(input.isPartial),
    balanceRemaining: input.balanceRemaining,
    isInKind: Boolean(input.isInKind),
  };

  let refNumber =
    (input.force
      ? (await ThankYouNote.findOne({ reference_key: input.referenceKey }).select('ref_number').lean())?.ref_number
      : undefined) || await allocateThankYouRefNumber();
  letterData.referenceNumber = refNumber;

  if (!input.force) {
    try {
      await ThankYouNote.create({
        reference_key: input.referenceKey,
        ref_number: refNumber,
        entity_type: input.entityType,
        entity_id: input.entityId,
        donor_id: input.donorId || undefined,
        amount: letterData.amount,
        email_sent: false,
        whatsapp_sent: false,
      });
    } catch (err) {
      const code = (err as { code?: number })?.code;
      if (code === 11000) {
        const existing = await ThankYouNote.findOne({ reference_key: input.referenceKey }).lean();
        return {
          sent: Boolean(existing?.email_sent || existing?.whatsapp_sent),
          skipped: 'already_sent',
          emailSent: Boolean(existing?.email_sent),
          whatsappSent: Boolean(existing?.whatsapp_sent),
          refNumber: existing?.ref_number,
        };
      }
      throw err;
    }
  }

  const pdf = await saveThanksLetterPdf(letterData, {
    filenamePrefix: `ThankYou_${refNumber}`,
  });

  let emailSent = false;
  let whatsappSent = false;

  if (contacts.email) {
    try {
      const subject = `Thank You ${refNumber} — MS Chellamuthu Trust`;
      const html = `
        <p>Dear ${contacts.name},</p>
        <p>Thank you for your generous support. Please find your thank-you letter attached.</p>
        ${generateThanksLetterHtml(letterData)}
        <p style="font-size:12px;color:#666;margin-top:24px;">
          A PDF copy of this letter is attached for your records.
        </p>
      `;
      await sendDonorEmail(contacts.email, subject, html, generateThanksLetterText(letterData), [
        { filename: pdf.filename, content: pdf.buffer, contentType: 'application/pdf' },
      ]);
      emailSent = true;
    } catch (err) {
      console.error('[thank-you] email failed:', err);
    }
  }

  if (contacts.phone) {
    try {
      if (env.askevaToken) {
        await sendAskEvaThankYouLetter({
          phone: contacts.phone,
          donorName: contacts.name,
          reference: refNumber,
          pdfUrl: pdf.publicUrl,
          filename: pdf.filename,
        });
        whatsappSent = true;
      } else {
        const { sendWhatsApp } = await import('./integrations.service.js');
        await sendWhatsApp(contacts.phone, generateThanksLetterText(letterData));
        whatsappSent = true;
      }
    } catch (err) {
      console.error('[thank-you] whatsapp failed:', err);
    }
  }

  await ThankYouNote.findOneAndUpdate(
    { reference_key: input.referenceKey },
    {
      reference_key: input.referenceKey,
      ref_number: refNumber,
      entity_type: input.entityType,
      entity_id: input.entityId,
      donor_id: input.donorId || undefined,
      amount: letterData.amount,
      pdf_url: pdf.publicUrl,
      pdf_filename: pdf.filename,
      email_sent: emailSent,
      whatsapp_sent: whatsappSent,
      sent_at: new Date(),
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  return {
    sent: emailSent || whatsappSent,
    skipped: emailSent || whatsappSent ? undefined : 'no_channel',
    emailSent,
    whatsappSent,
    refNumber,
  };
}

export async function deliverFoodSlotThankYou(
  slot: IFoodSlot,
  options?: { paymentAmount?: number; previousPaid?: number; force?: boolean },
): Promise<DeliverThankYouResult> {
  if (!slot.donor_id) return { sent: false, skipped: 'no_donor', emailSent: false, whatsappSent: false };
  if (isChequeAwaitingRealization(slot)) {
    return { sent: false, skipped: 'cheque_pending', emailSent: false, whatsappSent: false };
  }

  const paid = Number(slot.amount_paid ?? 0);
  const previousPaid = Number(options?.previousPaid ?? 0);
  const paymentAmount = Number(options?.paymentAmount ?? Math.max(0, paid - previousPaid) ?? paid);
  const isOutsideFood = String(slot.time_slot || '').toUpperCase() === 'OUTSIDE_FOOD';
  if (!isOutsideFood && paymentAmount <= 0 && paid <= 0) {
    return { sent: false, skipped: 'no_amount', emailSent: false, whatsappSent: false };
  }

  const ctx = await prepareFoodSlotThankYouContext(slot, options);
  const isOutsideFoodNoFee =
    ctx.effectiveSlots.every((s) => String(s.time_slot || '').toUpperCase() === 'OUTSIDE_FOOD') &&
    ctx.amountForLetter <= 0;

  return deliverThankYouNote({
    referenceKey: ctx.referenceKey,
    entityType: 'food_slot',
    entityId: String(slot._id),
    donorId: slot.donor_id,
    donorName: slot.donor_name || 'Donor',
    amount: ctx.amountForLetter,
    paymentMode: isOutsideFoodNoFee ? 'Outside Food' : slot.payment_mode || 'Online',
    paymentDate: new Date().toISOString().slice(0, 10),
    description: ctx.description,
    homeName: undefined,
    isPartial: ctx.isPartial,
    balanceRemaining: ctx.balanceRemaining,
    isInKind: false,
    force: options?.force,
  });
}

export async function deliverDonationPaymentThankYou(
  donation: IDonation,
  payment: IDonationPayment,
  options?: { force?: boolean },
): Promise<DeliverThankYouResult> {
  const [home, need, paidSoFar] = await Promise.all([
    Home.findById(donation.home_id).select('name').lean(),
    donation.need_id ? Need.findById(donation.need_id).select('description product_name').lean() : null,
    DonationPayment.aggregate<{ total: number }>([
      { $match: { donation_id: donation._id } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]),
  ]);

  const totalPaid = paidSoFar[0]?.total ?? payment.amount;
  const pledged = Number(donation.amount_pledged || 0);
  const isPartial = pledged > 0 && totalPaid + 0.01 < pledged;
  const homeName = home?.name || 'our project';
  const needLabel = need?.description || need?.product_name;
  const description = needLabel
    || donation.occasion_note
    || `donation to ${homeName}`;

  return deliverThankYouNote({
    referenceKey: `donation-payment:${payment._id}`,
    entityType: 'donation_payment',
    entityId: String(payment._id),
    donorId: donation.donor_id,
    donorName: 'Donor',
    amount: payment.amount,
    paymentMode: donation.payment_mode === 'online' ? 'Online' : donation.payment_mode || 'Online',
    paymentDate: payment.payment_date,
    description,
    homeName,
    isPartial,
    balanceRemaining: isPartial ? Math.max(0, pledged - totalPaid) : 0,
    force: options?.force,
  });
}

export async function deliverKindDonationThankYouNote(
  kindDonationId: string,
  options?: { force?: boolean },
): Promise<DeliverThankYouResult> {
  const kind = await KindDonation.findById(kindDonationId);
  if (!kind) throw new AppError('Kind donation not found', 404);

  const status = String(kind.status || '').toUpperCase();
  if (!['RECEIVED', 'VERIFIED'].includes(status)) {
    return { sent: false, skipped: 'not_received', emailSent: false, whatsappSent: false };
  }

  const home = await Home.findById(kind.home_id).select('name').lean();
  const parts = [kind.item_type, kind.item_description].filter(Boolean);
  if (kind.quantity) parts.push(`Qty: ${kind.quantity}`);
  const description = parts.join(' — ') || 'in-kind donation';

  const result = await deliverThankYouNote({
    referenceKey: `kind:${kind._id}`,
    entityType: 'kind_donation',
    entityId: String(kind._id),
    donorId: kind.donor_id,
    donorName: kind.donor_name || 'Donor',
    donorEmail: kind.donor_email,
    donorPhone: kind.donor_phone,
    amount: Number(kind.estimated_value || 0),
    paymentMode: 'In-Kind',
    paymentDate: kind.received_date,
    description,
    homeName: home?.name,
    isInKind: true,
    force: options?.force,
  });

  if (result.skipped !== 'not_received') {
    kind.thank_you_sent_at = kind.thank_you_sent_at || new Date().toISOString();
    await kind.save();
  }

  return result;
}

export async function deliverCorpusThankYou(
  contributionId: string,
  options?: { force?: boolean },
): Promise<DeliverThankYouResult> {
  const contribution = await CorpusFundContribution.findById(contributionId).lean();
  if (!contribution) throw new AppError('Corpus contribution not found', 404);

  return deliverThankYouNote({
    referenceKey: `corpus:${contribution._id}`,
    entityType: 'corpus_fund',
    entityId: String(contribution._id),
    donorId: contribution.donor_id,
    donorName: contribution.donor_name || 'Donor',
    amount: contribution.amount,
    paymentMode: 'Online',
    paymentDate: contribution.contribution_date,
    description: contribution.purpose?.trim() || 'corpus fund',
    force: options?.force,
  });
}

export async function deliverFoodCartThankYou(params: {
  cartId: string;
  donorId: string;
  amount: number;
  slotIds: string[];
  paymentDate?: string;
  force?: boolean;
}): Promise<DeliverThankYouResult> {
  const slots = await FoodSlot.find({ _id: { $in: params.slotIds } }).lean();
  const homeIds = [...new Set(slots.map((s) => s.home_id))];
  const homes = await Home.find({ _id: { $in: homeIds } }).select('name').lean();
  const homeNames = new Map(homes.map((h) => [h._id, h.name]));

  const description =
    slots.length > 0
      ? buildNumberedFoodSlotsPurpose(slots as IFoodSlot[], homeNames, true)
      : 'food sponsorship';

  return deliverThankYouNote({
    referenceKey: `food-cart:${params.cartId}`,
    entityType: 'food_cart',
    entityId: params.cartId,
    donorId: params.donorId,
    donorName: 'Donor',
    amount: params.amount,
    paymentMode: 'Online',
    paymentDate: params.paymentDate,
    description,
    homeName: undefined,
    force: params.force,
  });
}

export function foodSlotPaymentBecameThankable(
  previous: { amount_paid?: number | null; payment_status?: string | null; cheque_status?: string | null; payment_mode?: string | null; donor_id?: string | null; status?: string | null; time_slot?: string | null },
  next: { amount_paid?: number | null; payment_status?: string | null; cheque_status?: string | null; payment_mode?: string | null; donor_id?: string | null; status?: string | null; time_slot?: string | null },
): boolean {
  if (!next.donor_id) return false;
  if (isChequeAwaitingRealization(next)) return false;

  const isOutsideFood = String(next.time_slot || '').toUpperCase() === 'OUTSIDE_FOOD';
  const prevBooked = ['BOOKED', 'PAID'].includes(String(previous.status || '').toUpperCase());
  const nextBooked = ['BOOKED', 'PAID'].includes(String(next.status || '').toUpperCase());
  if (isOutsideFood && nextBooked && !prevBooked) return true;

  const prevPaid = Number(previous.amount_paid || 0);
  const nextPaid = Number(next.amount_paid || 0);
  if (nextPaid > prevPaid && nextPaid > 0) return true;

  const prevCheque = String(previous.cheque_status || '').toUpperCase();
  const nextCheque = String(next.cheque_status || '').toUpperCase();
  if (nextCheque === 'REALIZED' && prevCheque !== 'REALIZED' && nextPaid > 0) return true;

  return false;
}
