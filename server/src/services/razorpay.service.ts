import crypto from 'crypto';
import { env } from '../config/env.js';
import { Donation, DonationPayment, Notification, Task } from '../models/Operations.js';
import { AppError } from '../middleware/errorHandler.js';
import { completeFoodSlotPayment } from './payment.service.js';
import { applyDonorFoodSlotPayment } from './foodSlot.service.js';
import { FoodSlot } from '../models/Finance.js';
import { Home } from '../models/Core.js';
import { Need } from '../models/Operations.js';
import { User } from '../models/User.js';
import {
  notifyDonorNeedSponsored,
  notifyDonorRecurringReceived,
  deliverReceiptNotification,
  checkAndNotifyMilestones,
  notifyDonorPaymentFailed,
} from './donorNotification.service.js';
import { issueDonationPaymentReceipt } from './receipt.service.js';

export interface RazorpayOrderNotes {
  donation_id?: string;
  donor_id?: string;
  donor_name?: string;
  donor_email?: string;
  food_slot_id?: string;
  home_id?: string;
  trust_id?: string;
  date?: string;
  time_slot?: string;
  occasion_type?: string;
  occasion_note?: string;
  recurring_frequency?: string;
  donation_for?: string;
  event_date?: string;
  donor_board_name?: string;
  purpose?: 'donation' | 'food_slot';
  meal_type?: string;
  reason?: string;
  sponsor_for?: string;
  donate_on_behalf_of?: string;
  include_refreshment?: string;
  food_cart_id?: string;
}

function noteValue(notes: Record<string, unknown> | undefined, key: string): string {
  const value = notes?.[key];
  return value != null ? String(value).trim() : '';
}

/** Razorpay receipt must be ≤ 40 characters. Full context lives in order notes. */
function buildRazorpayReceipt(notes: RazorpayOrderNotes): string {
  const MAX = 40;
  if (notes.donation_id) {
    return notes.donation_id.slice(0, MAX);
  }
  if (notes.home_id && notes.date && notes.time_slot) {
    const hash = crypto
      .createHash('sha256')
      .update(`${notes.home_id}|${notes.date}|${notes.time_slot}|${notes.donor_id || ''}|${Date.now()}`)
      .digest('hex')
      .slice(0, 12);
    return `fd_${hash}`; // e.g. fd_a1b2c3d4e5f6 (15 chars)
  }
  return `rcpt_${Date.now()}`.slice(0, MAX);
}

export async function createRazorpayOrder(
  amount: number,
  notes: RazorpayOrderNotes = {},
) {
  if (!env.razorpayKeyId || !env.razorpayKeySecret) throw new AppError('Razorpay not configured', 500);
  if (!amount || amount < 1) throw new AppError('Amount must be at least ₹1', 400);

  const receipt = buildRazorpayReceipt(notes);

  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Basic ' + Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64'),
    },
    body: JSON.stringify({
      amount: Math.round(amount * 100),
      currency: 'INR',
      receipt,
      notes: {
        donation_id: notes.donation_id || '',
        donor_id: notes.donor_id || '',
        donor_name: notes.donor_name || '',
        donor_email: notes.donor_email || '',
        food_slot_id: notes.food_slot_id || '',
        home_id: notes.home_id || '',
        trust_id: notes.trust_id || '',
        date: notes.date || '',
        time_slot: notes.time_slot || '',
        purpose: notes.purpose || (notes.donation_id ? 'donation' : notes.home_id ? 'food_slot' : ''),
        occasion_type: notes.occasion_type || '',
        occasion_note: (notes.occasion_note || '').slice(0, 250),
        recurring_frequency: notes.recurring_frequency || '',
        donation_for: (notes.donation_for || '').slice(0, 100),
        event_date: notes.event_date || '',
        donor_board_name: (notes.donor_board_name || '').slice(0, 100),
        meal_type: (notes.meal_type || '').slice(0, 40),
        reason: (notes.reason || '').slice(0, 250),
        sponsor_for: (notes.sponsor_for || '').slice(0, 100),
        donate_on_behalf_of: (notes.donate_on_behalf_of || '').slice(0, 100),
        include_refreshment: notes.include_refreshment ? 'true' : '',
        food_cart_id: notes.food_cart_id || '',
      },
    }),
  });
  const orderData = await response.json() as { id?: string; amount?: number; currency?: string; error?: { description?: string } };
  if (!response.ok) throw new AppError(orderData.error?.description || 'Failed to create payment order', 500);
  return { order_id: orderData.id, amount: orderData.amount, currency: orderData.currency, key_id: env.razorpayKeyId };
}

async function fetchRazorpayOrder(orderId: string): Promise<{ notes?: Record<string, string> }> {
  const response = await fetch(`https://api.razorpay.com/v1/orders/${orderId}`, {
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64'),
    },
  });
  const data = await response.json() as { notes?: Record<string, string>; error?: { description?: string } };
  if (!response.ok) throw new AppError(data.error?.description || 'Failed to fetch Razorpay order', 502);
  return data;
}

function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean {
  const expected = crypto.createHmac('sha256', env.razorpayKeySecret).update(`${orderId}|${paymentId}`).digest('hex');
  return expected === signature;
}

export function verifyWebhookSignature(rawBody: Buffer, signature: string): boolean {
  if (!env.razorpayWebhookSecret) return false;
  const expected = crypto
    .createHmac('sha256', env.razorpayWebhookSecret)
    .update(rawBody)
    .digest('hex');
  return expected === signature;
}

async function isPaymentAlreadyProcessed(paymentId: string): Promise<boolean> {
  const existing = await DonationPayment.findOne({ payment_reference: paymentId }).lean();
  return Boolean(existing);
}

async function notifySuperAdmins(params: {
  type: string;
  title: string;
  message: string;
  dedupeKey?: string;
}) {
  const admins = await User.find({ role: 'super_admin', status: 'active' }).select('_id').lean();
  for (const admin of admins) {
    if (params.dedupeKey) {
      const existing = await Notification.findOne({
        user_id: admin._id,
        dedupe_key: params.dedupeKey,
      }).lean();
      if (existing) continue;
    }
    await Notification.create({
      user_id: admin._id,
      type: params.type,
      title: params.title,
      message: params.message,
      is_read: false,
      dedupe_key: params.dedupeKey,
    });
  }
}

/** Apply a captured online payment to all food slots linked to a donation. */
async function syncFoodSlotsForDonationPayment(
  donationId: string,
  amountRupees: number,
  donorId?: string,
) {
  const slots = await FoodSlot.find({
    donation_id: donationId,
    status: { $in: ['BOOKED', 'PAID'] },
  });
  if (!slots.length) return { updated: 0 };

  let remaining = amountRupees;
  let updated = 0;
  for (const slot of slots) {
    if (remaining <= 0) break;
    const payDonorId = donorId || slot.donor_id;
    if (!payDonorId) continue;
    const total = slot.amount ?? 0;
    const paid = slot.amount_paid ?? 0;
    const due = Math.max(0, total - paid);
    if (due <= 0) continue;
    const apply = Math.min(remaining, due);
    await applyDonorFoodSlotPayment(slot, payDonorId, apply);
    remaining -= apply;
    updated += 1;
  }

  // Complete open collect-payment tasks for this donor/home when all linked slots are fully paid
  const stillDue = await FoodSlot.countDocuments({
    donation_id: donationId,
    payment_status: { $in: ['FULLY_PENDING', 'PARTIALLY_PAID', 'YET_TO_PAY'] },
  });
  if (stillDue === 0) {
    const donorIds = [...new Set(slots.map((s) => s.donor_id).filter(Boolean))];
    if (donorIds.length) {
      await Task.updateMany(
        {
          related_donor_id: { $in: donorIds },
          status: { $in: ['OPEN', 'IN_PROGRESS'] },
          title: { $regex: /^Collect food payment/i },
        },
        { $set: { status: 'COMPLETED', completed_at: new Date().toISOString() } },
      );
    }
  }

  return { updated };
}

/** Fulfill donation or food-slot booking after Razorpay confirms payment. */
export async function fulfillRazorpayCapturedPayment(params: {
  paymentId: string;
  orderId: string;
  amountPaise: number;
  notes: Record<string, unknown>;
  donorIdFallback?: string;
}) {
  const { paymentId, orderId, amountPaise, notes, donorIdFallback } = params;

  if (await isPaymentAlreadyProcessed(paymentId)) {
    return { success: true, alreadyProcessed: true, payment_id: paymentId, order_id: orderId };
  }

  const donationId = noteValue(notes, 'donation_id');
  const donorId = noteValue(notes, 'donor_id') || donorIdFallback;
  const homeId = noteValue(notes, 'home_id');
  const trustId = noteValue(notes, 'trust_id');
  const date = noteValue(notes, 'date');
  const timeSlot = noteValue(notes, 'time_slot');
  const foodSlotId = noteValue(notes, 'food_slot_id') || undefined;
  const purpose = noteValue(notes, 'purpose');
  const occasionType = noteValue(notes, 'occasion_type') || undefined;
  const occasionNote = noteValue(notes, 'occasion_note') || undefined;
  const recurringFrequency = noteValue(notes, 'recurring_frequency') || undefined;
  const donationFor = noteValue(notes, 'donation_for') || undefined;
  const eventDate = noteValue(notes, 'event_date') || undefined;
  const donorBoardName = noteValue(notes, 'donor_board_name') || undefined;
  const mealType = noteValue(notes, 'meal_type') || undefined;
  const reason = noteValue(notes, 'reason') || undefined;
  const sponsorFor = noteValue(notes, 'sponsor_for') || undefined;
  const donateOnBehalfOf = noteValue(notes, 'donate_on_behalf_of') || undefined;
  const includeRefreshment = noteValue(notes, 'include_refreshment') === 'true';
  const foodCartId = noteValue(notes, 'food_cart_id') || undefined;
  const amountRupees = amountPaise / 100;
  const payDate = new Date().toISOString().split('T')[0];

  if (donationId) {
    const payment = await DonationPayment.create({
      donation_id: donationId,
      amount: amountRupees,
      payment_date: payDate,
      payment_reference: paymentId,
      notes: `Razorpay Order: ${orderId}`,
    });
    const donation = await Donation.findByIdAndUpdate(
      donationId,
      { last_paid_date: payDate, status: 'ACTIVE' },
      { new: true },
    );
    if (donorId && donation) {
      const issued = await issueDonationPaymentReceipt({
        donorId,
        donation: donation.toObject() as typeof donation,
        payment: payment.toObject() as typeof payment,
      });
      try {
        const { deliverDonationPaymentThankYou } = await import('./thankYouNote.service.js');
        await deliverDonationPaymentThankYou(
          donation.toObject() as typeof donation,
          payment.toObject() as typeof payment,
        );
      } catch (err) {
        console.error('[razorpay-donation] thank-you letter failed:', err);
      }
      const home = await Home.findById(donation.home_id).select('name').lean();
      const homeName = home?.name || 'the home';
      if (donation.need_id) {
        const need = await Need.findById(donation.need_id).select('description').lean();
        await notifyDonorNeedSponsored(donorId, {
          needDescription: need?.description || 'a need',
          homeName,
          amount: amountRupees,
          needId: donation.need_id,
          receiptReference: issued?.referenceKey,
        });
      } else {
        await deliverReceiptNotification(
          donorId,
          issued?.referenceKey || `donation-${donationId}-${paymentId}`,
          {
            description: `Donation to ${homeName}`,
            amount: amountRupees,
          },
        );
        await checkAndNotifyMilestones(donorId);
      }
      const sponsorshipType = String(donation.sponsorship_type || '').toUpperCase();
      if (sponsorshipType.includes('RECURRING') || sponsorshipType.includes('MONTHLY') || sponsorshipType.includes('YEARLY')) {
        await notifyDonorRecurringReceived(donorId, {
          amount: amountRupees,
          homeName,
          donationId,
        });
      }
    }

    // Critical: /pay?donationId=… only had donation_id notes — sync linked food slots
    const slotSync = await syncFoodSlotsForDonationPayment(donationId, amountRupees, donorId);
    await notifySuperAdmins({
      type: 'payment_successful',
      title: 'Food payment received',
      message: `₹${Math.round(amountRupees).toLocaleString('en-IN')} received for donation ${donationId}${slotSync.updated ? ` (${slotSync.updated} food slot(s) updated)` : ''}.`,
      dedupeKey: `sa_payment_ok:${paymentId}`,
    });
  }

  if (foodCartId && donorId) {
    const { completeFoodSlotCartPayment } = await import('./payment.service.js');
    const result = await completeFoodSlotCartPayment(donorId, foodCartId, {
      occasion_type: occasionType,
      occasion_note: occasionNote,
      recurring_frequency: recurringFrequency,
      donation_for: donationFor,
      event_date: eventDate,
      reason,
      sponsor_for: sponsorFor,
      donate_on_behalf_of: donateOnBehalfOf,
    });
    await notifySuperAdmins({
      type: 'payment_successful',
      title: 'Food payment received',
      message: `₹${Math.round(amountRupees).toLocaleString('en-IN')} received for ${result.booked || 0} food sponsorship slot(s).`,
      dedupeKey: `sa_payment_ok:${paymentId}`,
    });
    return {
      payment_id: paymentId,
      order_id: orderId,
      ...result,
      success: true,
    };
  }

  const isFoodSlot =
    purpose === 'food_slot' ||
    (homeId && trustId && date && timeSlot);

  if (isFoodSlot && donorId) {
    const result = await completeFoodSlotPayment(donorId, {
      food_slot_id: foodSlotId,
      home_id: homeId,
      trust_id: trustId,
      date,
      time_slot: timeSlot,
      amount: amountRupees,
      occasion_type: occasionType,
      occasion_note: occasionNote,
      recurring_frequency: recurringFrequency,
      donation_for: donationFor,
      event_date: eventDate,
      donor_board_name: donorBoardName,
      meal_type: mealType,
      reason,
      sponsor_for: sponsorFor,
      donate_on_behalf_of: donateOnBehalfOf,
      include_refreshment: includeRefreshment,
    });
    await notifySuperAdmins({
      type: 'payment_successful',
      title: 'Food payment received',
      message: `₹${Math.round(amountRupees).toLocaleString('en-IN')} received for food sponsorship (${date || ''} ${timeSlot || ''}).`,
      dedupeKey: `sa_payment_ok:${paymentId}`,
    });
    return {
      payment_id: paymentId,
      order_id: orderId,
      ...result,
    };
  }

  if (donationId) {
    return { success: true, payment_id: paymentId, order_id: orderId };
  }

  return { success: true, ignored: true, payment_id: paymentId, order_id: orderId };
}

export async function verifyRazorpayPayment(
  data: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
    donation_id?: string;
    amount?: number;
    payment_date?: string;
    food_slot_id?: string;
    home_id?: string;
    trust_id?: string;
    date?: string;
    time_slot?: string;
    food_slot_amount?: number;
    occasion_type?: string;
    occasion_note?: string;
    recurring_frequency?: string;
    donation_for?: string;
    event_date?: string;
    donor_board_name?: string;
    meal_type?: string;
    reason?: string;
    sponsor_for?: string;
    donate_on_behalf_of?: string;
    include_refreshment?: string;
    food_cart_id?: string;
  },
  donorId?: string,
) {
  if (!verifyCheckoutSignature(data.razorpay_order_id, data.razorpay_payment_id, data.razorpay_signature)) {
    throw new AppError('Payment verification failed. Signature mismatch.', 400);
  }

  const amountPaise = data.amount ?? Math.round((data.food_slot_amount ?? 0) * 100);

  return fulfillRazorpayCapturedPayment({
    paymentId: data.razorpay_payment_id,
    orderId: data.razorpay_order_id,
    amountPaise,
    notes: {
      donation_id: data.donation_id || '',
      donor_id: donorId || '',
      food_slot_id: data.food_slot_id || '',
      home_id: data.home_id || '',
      trust_id: data.trust_id || '',
      date: data.date || '',
      time_slot: data.time_slot || '',
      purpose: data.food_cart_id
        ? 'food_slot'
        : data.home_id
          ? 'food_slot'
          : data.donation_id
            ? 'donation'
            : '',
      occasion_type: data.occasion_type || '',
      occasion_note: data.occasion_note || '',
      recurring_frequency: data.recurring_frequency || '',
      donation_for: data.donation_for || '',
      event_date: data.event_date || '',
      donor_board_name: data.donor_board_name || '',
      meal_type: data.meal_type || '',
      reason: data.reason || '',
      sponsor_for: data.sponsor_for || '',
      donate_on_behalf_of: data.donate_on_behalf_of || '',
      include_refreshment: data.include_refreshment || '',
      food_cart_id: data.food_cart_id || '',
    },
    donorIdFallback: donorId,
  });
}

interface RazorpayWebhookPayload {
  event?: string;
  payload?: {
    payment?: { entity?: Record<string, unknown> };
    order?: { entity?: Record<string, unknown> };
  };
}

export async function handleRazorpayWebhook(rawBody: Buffer) {
  const body = JSON.parse(rawBody.toString('utf8')) as RazorpayWebhookPayload;
  const event = body.event || '';

  if (event === 'payment.failed') {
    const paymentEntity = body.payload?.payment?.entity;
    if (!paymentEntity) {
      return { received: true, event, handled: false, reason: 'no_payment_entity' };
    }
    const paymentId = noteValue(paymentEntity, 'id');
    const orderId = noteValue(paymentEntity, 'order_id');
    const amountPaise = Number(paymentEntity.amount ?? 0);
    const amountRupees = amountPaise / 100;
    let notes: Record<string, unknown> = (paymentEntity.notes as Record<string, unknown>) || {};
    if (
      !noteValue(notes, 'donor_id') &&
      !noteValue(notes, 'donation_id') &&
      orderId
    ) {
      try {
        const order = await fetchRazorpayOrder(orderId);
        notes = order.notes || {};
      } catch {
        /* ignore */
      }
    }
    const donorId = noteValue(notes, 'donor_id');
    const donationId = noteValue(notes, 'donation_id');
    const errorDesc =
      noteValue(paymentEntity, 'error_description') ||
      noteValue(paymentEntity, 'error_reason') ||
      'Payment failed';

    if (donationId) {
      await DonationPayment.create({
        donation_id: donationId,
        amount: 0,
        payment_date: new Date().toISOString().split('T')[0],
        payment_reference: paymentId || `FAILED-${Date.now()}`,
        notes: `FAILED: ${errorDesc}`,
      });
      const slots = await FoodSlot.find({ donation_id: donationId });
      for (const slot of slots) {
        const prev = slot.note || '';
        slot.note = `${prev ? `${prev}\n` : ''}Payment failed ${new Date().toISOString()}: ${errorDesc}`.slice(
          0,
          2000,
        );
        await slot.save();
      }
    }

    if (donorId) {
      await notifyDonorPaymentFailed(donorId, {
        description: donationId ? `donation ${donationId}` : 'food sponsorship',
        amount: amountRupees || undefined,
      });
    }

    await notifySuperAdmins({
      type: 'payment_failed',
      title: 'Payment failed',
      message: `₹${Math.round(amountRupees).toLocaleString('en-IN')} payment failed${donationId ? ` (donation ${donationId})` : ''}: ${errorDesc}`,
      dedupeKey: paymentId ? `sa_payment_fail:${paymentId}` : undefined,
    });

    return { received: true, event, handled: true, payment_id: paymentId };
  }

  if (event !== 'payment.captured' && event !== 'order.paid') {
    return { received: true, event, handled: false };
  }

  const paymentEntity = body.payload?.payment?.entity;

  if (!paymentEntity) {
    return { received: true, event, handled: false, reason: 'no_payment_entity' };
  }

  const paymentId = noteValue(paymentEntity, 'id');
  const orderId = noteValue(paymentEntity, 'order_id');
  const amountPaise = Number(paymentEntity.amount ?? 0);
  const status = noteValue(paymentEntity, 'status');

  if (!paymentId || !orderId) {
    return { received: true, event, handled: false, reason: 'missing_ids' };
  }

  if (event === 'payment.captured' && status && status !== 'captured') {
    return { received: true, event, handled: false, reason: 'not_captured' };
  }

  let notes: Record<string, unknown> = (paymentEntity.notes as Record<string, unknown>) || {};
  const paymentNotesEmpty =
    !noteValue(notes, 'donor_id') &&
    !noteValue(notes, 'donation_id') &&
    !noteValue(notes, 'home_id');
  if (paymentNotesEmpty) {
    const order = await fetchRazorpayOrder(orderId);
    notes = order.notes || {};
  }

  const result = await fulfillRazorpayCapturedPayment({
    paymentId,
    orderId,
    amountPaise,
    notes,
  });

  return { received: true, event, handled: true, ...result };
}
