import { FoodSlot, IFoodSlot } from '../models/Finance.js';
import { Home } from '../models/Core.js';
import { User } from '../models/User.js';
import { ThankYouNote } from '../models/ThankYouNote.js';
import { AppError } from '../middleware/errorHandler.js';
import { issueFoodSlotReceipt } from './receipt.service.js';
import { sendDonorEmail, sendAskEvaThankYouLetter } from './integrations.service.js';
import { generateReceiptHtml, generateReceiptEmailText } from '../utils/generateReceiptHtml.js';
import { generateThanksLetterHtml } from '../utils/generateThanksLetterHtml.js';
import { generateThanksLetterText, type ThanksLetterTextData } from '../utils/generateThanksLetterText.js';
import { Receipt } from '../models/Operations.js';
import { notifyDonorReceiptReady, timeSlotLabel } from './donorNotification.service.js';
import { normalizePaymentStatus } from './foodSlotPaymentNormalize.js';
import { getDonorDisplayEmail } from '../utils/donorEmail.js';
import { saveReceiptPdf } from '../utils/receiptPdf.js';
import { saveThanksLetterPdf } from '../utils/thanksLetterPdf.js';
import { env } from '../config/env.js';
import {
  allocateThankYouRefNumber,
  prepareFoodSlotThankYouContext,
} from './thankYouNote.service.js';

const TIME_SLOT_LABELS: Record<string, string> = {
  MORNING: 'Breakfast',
  AFTERNOON: 'Lunch',
  EVENING: 'Dinner',
  REFRESHMENTS: 'Refreshments',
  OUTSIDE_FOOD: 'Outside Food',
};

function slotLabel(slot: IFoodSlot): string {
  const base = TIME_SLOT_LABELS[slot.time_slot] || timeSlotLabel(slot.time_slot);
  if (slot.time_slot === 'OUTSIDE_FOOD' && slot.meal_type) {
    return `${base} (${slot.meal_type})`;
  }
  return base;
}

function normalizeMode(mode?: string | null): string {
  const value = String(mode ?? '').trim();
  if (!value) return 'Online';
  if (value.toLowerCase() === 'online') return 'Online';
  return value;
}

export function isFoodReceiptThankYouEligible(
  slot: Pick<IFoodSlot, 'status' | 'payment_status' | 'payment_mode' | 'cheque_status' | 'donor_id' | 'time_slot'>,
): boolean {
  if (!slot.donor_id) return false;
  if (String(slot.status ?? '').toUpperCase() !== 'BOOKED') return false;

  if (String(slot.time_slot ?? '').toUpperCase() === 'OUTSIDE_FOOD') {
    return true;
  }

  const payment = normalizePaymentStatus(slot.payment_status, slot.status);
  if (payment !== 'FULLY_PAID') return false;

  const mode = String(slot.payment_mode ?? '').toLowerCase();
  if (mode === 'cheque') {
    const cheque = String(slot.cheque_status ?? '').toUpperCase();
    // CLEARED is set at booking for fully-paid cheques; REALIZED is post-clearance
    return cheque === 'REALIZED' || cheque === 'CLEARED';
  }

  return true;
}

export async function getFoodReceiptThankYouDocuments(slotId: string) {
  const slot = await FoodSlot.findById(slotId).lean();
  if (!slot) throw new AppError('Food slot not found', 404);
  if (!slot.donor_id) throw new AppError('No donor on this booking', 400);
  if (!isFoodReceiptThankYouEligible(slot as IFoodSlot)) {
    throw new AppError('Receipt and thank-you letter are available only after full payment is confirmed', 400);
  }

  const amountPaid = Number(slot.amount_paid ?? slot.amount ?? 0);
  const issued = await issueFoodSlotReceipt({
    donorId: slot.donor_id,
    slot: slot as IFoodSlot,
    amountPaid,
  });
  if (!issued?.receipt) throw new AppError('Could not prepare receipt', 500);

  const [donor, thankYouCtx] = await Promise.all([
    User.findById(slot.donor_id).select('name title').lean(),
    prepareFoodSlotThankYouContext(slot as IFoodSlot, { paymentAmount: amountPaid }),
  ]);

  const existingNote = await ThankYouNote.findOne({ reference_key: thankYouCtx.referenceKey })
    .select('ref_number')
    .lean();

  const thanksData: ThanksLetterTextData = {
    donorName: donor?.name || slot.donor_name || 'Donor',
    title: (donor as { title?: string } | null)?.title,
    amount: thankYouCtx.amountForLetter || amountPaid,
    paymentMode: normalizeMode(slot.payment_mode),
    paymentDate: slot.updated_at?.toISOString?.()?.slice(0, 10) || slot.date,
    description: thankYouCtx.description,
    referenceNumber: existingNote?.ref_number,
  };

  const invoice = {
    ...issued.receipt.invoice_data,
    receiptNumber: issued.receipt.receipt_number,
  };

  return {
    slotId: slot._id,
    referenceKey: issued.referenceKey,
    receiptNumber: issued.receipt.receipt_number,
    invoice,
    thankYouHtml: generateThanksLetterHtml(thanksData),
    thankYouText: generateThanksLetterText(thanksData),
    receiptHtml: generateReceiptHtml(invoice),
    sentAt: slot.receipt_thankyou_sent_at || null,
  };
}

/**
 * Send ONE combined Email (Thank-You Letter + Official Receipt + both PDFs attached)
 * and ONE WhatsApp message (Thank-You Letter PDF via `thank_you_letter` template)
 * for a fully paid food sponsorship — eliminating duplicate email/WhatsApp sends.
 */
export async function deliverFoodReceiptThankYou(
  slotId: string,
  options?: { force?: boolean },
): Promise<{
  sent: boolean;
  skipped?: string;
  emailSent: boolean;
  whatsappSent: boolean;
  referenceKey?: string;
  receiptNumber?: string;
}> {
  const slot = await FoodSlot.findById(slotId);
  if (!slot) throw new AppError('Food slot not found', 404);

  if (!isFoodReceiptThankYouEligible(slot)) {
    return { sent: false, skipped: 'not_eligible', emailSent: false, whatsappSent: false };
  }

  if (slot.receipt_thankyou_sent_at && !options?.force) {
    return { sent: false, skipped: 'already_sent', emailSent: false, whatsappSent: false };
  }

  const donorId = slot.donor_id!;
  const amountPaid = Number(slot.amount_paid ?? slot.amount ?? 0);
  const isOutsideFood = String(slot.time_slot ?? '').toUpperCase() === 'OUTSIDE_FOOD';

  // Outside food with ₹0 has no monetary receipt, but still gets a formal Thank-You Note PDF (Email + WhatsApp)
  if (isOutsideFood && amountPaid <= 0) {
    const { deliverFoodSlotThankYou } = await import('./thankYouNote.service.js');
    const result = await deliverFoodSlotThankYou(slot, {
      paymentAmount: 0,
      previousPaid: 0,
      force: options?.force,
    });
    if (result.sent) {
      await FoodSlot.updateMany(
        { donor_id: donorId, date: slot.date, status: { $in: ['BOOKED', 'PAID'] } },
        { $set: { receipt_thankyou_sent_at: new Date().toISOString() } },
      );
    }
    return {
      sent: result.sent,
      skipped: result.skipped,
      emailSent: result.emailSent,
      whatsappSent: result.whatsappSent,
    };
  }

  const issued = await issueFoodSlotReceipt({ donorId, slot, amountPaid });
  if (!issued?.receipt) {
    return { sent: false, skipped: 'receipt_not_issued', emailSent: false, whatsappSent: false };
  }

  const [donor, home, thankYouCtx] = await Promise.all([
    User.findById(donorId).select('name email phone title').lean(),
    Home.findById(slot.home_id).select('name').lean(),
    prepareFoodSlotThankYouContext(slot, { paymentAmount: amountPaid }),
  ]);
  if (!donor) throw new AppError('Donor not found', 404);

  const existingNote = await ThankYouNote.findOne({ reference_key: thankYouCtx.referenceKey }).lean();
  const refNumber = existingNote?.ref_number || (await allocateThankYouRefNumber());

  // Claim the ThankYouNote lock before sending so concurrent/subsequent calls never double-send
  if (!existingNote) {
    try {
      await ThankYouNote.create({
        reference_key: thankYouCtx.referenceKey,
        ref_number: refNumber,
        entity_type: 'food_slot',
        entity_id: String(slot._id),
        donor_id: donorId,
        amount: thankYouCtx.amountForLetter || amountPaid,
        email_sent: false,
        whatsapp_sent: false,
      });
    } catch (err) {
      if ((err as { code?: number })?.code === 11000 && !options?.force) {
        return { sent: false, skipped: 'already_sent', emailSent: false, whatsappSent: false };
      }
      if ((err as { code?: number })?.code !== 11000) throw err;
    }
  }

  const homeName = home?.name || 'our project';
  const meal = slotLabel(slot);
  const donorName = donor.name || slot.donor_name || 'Donor';
  const titleRaw = String((donor as { title?: string }).title || '').replace(/\./g, '').trim();
  const salutationTitle =
    titleRaw === 'Mr' || titleRaw === 'Mrs' || titleRaw === 'Ms' ? `${titleRaw}. ` : '';

  const paymentDate = new Date().toISOString().slice(0, 10);
  const paymentMode = normalizeMode(slot.payment_mode);

  const thanksData: ThanksLetterTextData = {
    donorName,
    title: (donor as { title?: string }).title,
    amount: thankYouCtx.amountForLetter || amountPaid,
    paymentMode,
    paymentDate,
    description: thankYouCtx.description,
    referenceNumber: refNumber,
  };

  const invoice = {
    ...issued.receipt.invoice_data,
    receiptNumber: issued.receipt.receipt_number,
  };
  const receiptHtml = generateReceiptHtml(invoice);
  const thanksHtml = generateThanksLetterHtml(thanksData);
  const combinedText = `${generateThanksLetterText(thanksData)}\n\n---\n\n${generateReceiptEmailText(invoice)}`;

  const [receiptPdf, thanksPdf] = await Promise.all([
    saveReceiptPdf({
      receiptNumber: issued.receipt.receipt_number,
      donorName,
      amount: thankYouCtx.amountForLetter || amountPaid,
      paymentMode,
      paymentDate: slot.date,
      description: thankYouCtx.description.replace(/\n/g, '; '),
      homeName,
    }),
    saveThanksLetterPdf(thanksData, {
      filenamePrefix: `ThankYou_${refNumber}`,
    }),
  ]);

  let emailSent = false;
  let whatsappSent = false;
  const donorEmail = getDonorDisplayEmail(donor.email);

  // Single unified Email containing Thank-You Letter + Receipt + both PDF attachments
  if (donorEmail && !donorEmail.endsWith('@walkin.local')) {
    try {
      const subject = `Thank You & Donation Receipt ${issued.receipt.receipt_number} — MS Chellamuthu Trust`;
      const html = `
        <p>Dear ${salutationTitle}${donorName},</p>
        <p>Thank you for your generous food sponsorship. Please find your thank-you letter and official donation receipt below (both PDFs are attached).</p>
        ${thanksHtml}
        <hr style="border: none; border-top: 2px dashed #ccc; margin: 32px 0;" />
        ${receiptHtml}
      `;
      await sendDonorEmail(donorEmail, subject, html, combinedText, [
        { filename: thanksPdf.filename, content: thanksPdf.buffer, contentType: 'application/pdf' },
        { filename: receiptPdf.filename, content: receiptPdf.buffer, contentType: 'application/pdf' },
      ]);
      emailSent = true;
    } catch (err) {
      console.error('[food-receipt-thankyou] email failed:', err);
    }
  }

  // Single WhatsApp message (Thank-You Letter PDF via `thank_you_letter` template)
  if (donor.phone && env.askevaToken) {
    try {
      await sendAskEvaThankYouLetter({
        phone: donor.phone,
        donorName,
        reference: `${refNumber} / ${issued.receipt.receipt_number}`,
        pdfUrl: thanksPdf.publicUrl,
        filename: thanksPdf.filename,
      });
      whatsappSent = true;
    } catch (err) {
      console.error('[food-receipt-thankyou] whatsapp failed:', err);
    }
  }

  await ThankYouNote.findOneAndUpdate(
    { reference_key: thankYouCtx.referenceKey },
    {
      reference_key: thankYouCtx.referenceKey,
      ref_number: refNumber,
      entity_type: 'food_slot',
      entity_id: String(slot._id),
      donor_id: donorId,
      amount: thankYouCtx.amountForLetter || amountPaid,
      pdf_url: thanksPdf.publicUrl,
      pdf_filename: thanksPdf.filename,
      email_sent: emailSent,
      whatsapp_sent: whatsappSent,
      sent_at: new Date(),
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  await notifyDonorReceiptReady(
    donorId,
    {
      description: `${meal} sponsorship · ${homeName} · ${slot.date}`,
      amount: thankYouCtx.amountForLetter || amountPaid,
      reference: issued.referenceKey,
    },
    { emailed: emailSent },
  );

  if (emailSent) {
    await Receipt.findByIdAndUpdate(issued.receipt._id, { receipt_emailed_at: new Date() });
  }

  // Mark all same-day slots for this donor so batch does not re-send
  await FoodSlot.updateMany(
    { donor_id: donorId, date: slot.date, status: { $in: ['BOOKED', 'PAID'] } },
    { $set: { receipt_thankyou_sent_at: new Date().toISOString() } },
  );

  return {
    sent: emailSent || whatsappSent,
    emailSent,
    whatsappSent,
    referenceKey: issued.referenceKey,
    receiptNumber: issued.receipt.receipt_number,
  };
}

export async function deliverFoodReceiptThankYouBatch(
  slotIds: string[],
  options?: { force?: boolean },
) {
  const ids = [...new Set(slotIds.filter(Boolean))];
  const slots = await FoodSlot.find({ _id: { $in: ids } }).select('_id donor_id date').lean();
  const seenDay = new Set<string>();
  const results = [];
  for (const slot of slots) {
    const dayKey = `${slot.donor_id || 'none'}:${slot.date}`;
    if (seenDay.has(dayKey) && !options?.force) {
      results.push({
        slotId: slot._id,
        sent: false,
        skipped: 'same_day_batch',
        emailSent: false,
        whatsappSent: false,
      });
      continue;
    }
    seenDay.add(dayKey);
    try {
      results.push({ slotId: slot._id, ...(await deliverFoodReceiptThankYou(String(slot._id), options)) });
    } catch (err) {
      results.push({
        slotId: slot._id,
        sent: false,
        emailSent: false,
        whatsappSent: false,
        error: err instanceof Error ? err.message : 'Failed',
      });
    }
  }
  return { results, count: results.filter((r) => r.sent).length };
}
