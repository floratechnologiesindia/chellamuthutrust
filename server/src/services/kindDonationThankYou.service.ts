import { KindDonation, IKindDonation } from '../models/Finance.js';
import { Home } from '../models/Core.js';
import { User } from '../models/User.js';
import { AppError } from '../middleware/errorHandler.js';
import { generateReceiptHtml } from '../utils/generateReceiptHtml.js';
import { generateThanksLetterHtml } from '../utils/generateThanksLetterHtml.js';
import { generateThanksLetterText } from '../utils/generateThanksLetterText.js';
import { deliverKindDonationThankYouNote } from './thankYouNote.service.js';
import { notifyDonor, DONOR_NOTIFICATION_TYPES } from './donorNotification.service.js';

function buildKindDonationDescription(kind: IKindDonation): string {
  const parts = [kind.item_type];
  if (kind.item_description) parts.push(kind.item_description);
  if (kind.quantity) parts.push(`Qty: ${kind.quantity}`);
  return parts.join(' — ');
}

function buildKindDonationReceiptHtml(kind: IKindDonation, homeName: string, donorName: string) {
  const receiptNumber = `KD-${kind._id.slice(0, 8).toUpperCase()}`;
  return generateReceiptHtml({
    receiptNumber,
    date: kind.received_date,
    donorName,
    donorAddress: kind.donor_address,
    donorPhone: kind.donor_phone,
    donorEmail: kind.donor_email,
    panNumber: kind.donor_pan,
    amount: Number(kind.estimated_value || 0),
    description: buildKindDonationDescription(kind),
    homeName,
    donationType: 'kind_donation',
    paymentMode: 'In-Kind',
  });
}

export async function getKindDonationThankYouDocuments(kindDonationId: string) {
  const kind = await KindDonation.findById(kindDonationId).lean();
  if (!kind) throw new AppError('Kind donation not found', 404);

  const home = await Home.findById(kind.home_id).select('name').lean();
  const donorName =
    kind.donor_name ||
    (kind.donor_id ? (await User.findById(kind.donor_id).select('name').lean())?.name : null) ||
    'Donor';
  const letterData = {
    donorName,
    amount: Number(kind.estimated_value || 0),
    paymentMode: 'In-Kind',
    paymentDate: kind.received_date,
    description: buildKindDonationDescription(kind as IKindDonation),
    homeName: home?.name,
    isInKind: true,
  };

  return {
    kindDonationId: kind._id,
    thankYouHtml: generateThanksLetterHtml(letterData),
    thankYouText: generateThanksLetterText(letterData),
    receiptHtml: buildKindDonationReceiptHtml(kind as IKindDonation, home?.name || 'our project', donorName),
    sentAt: kind.thank_you_sent_at || null,
  };
}

export async function deliverKindDonationThankYou(
  kindDonationId: string,
  options?: { force?: boolean },
): Promise<{ sent: boolean; skipped?: string; emailSent: boolean; whatsappSent: boolean }> {
  const kind = await KindDonation.findById(kindDonationId);
  if (!kind) throw new AppError('Kind donation not found', 404);

  const status = String(kind.status || '').toUpperCase();
  if (!['RECEIVED', 'VERIFIED'].includes(status)) {
    throw new AppError('Thank-you letter is available after the donation is received', 400);
  }

  const result = await deliverKindDonationThankYouNote(kindDonationId, { force: options?.force });

  if (kind.donor_id) {
    await notifyDonor({
      userId: kind.donor_id,
      type: DONOR_NOTIFICATION_TYPES.RECEIPT_READY,
      title: 'Thank you for your in-kind donation',
      message: `Your thank-you letter for ${buildKindDonationDescription(kind)} is ready.`,
      dedupeKey: `kind_thankyou:${kind._id}`,
    });
  }

  return result;
}
