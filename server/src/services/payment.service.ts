import { Donation, DonationPayment } from '../models/Operations.js';
import { AppError } from '../middleware/errorHandler.js';
import { toApiDoc } from '../utils/serializers.js';
import { bookSlotOnPayment, applyDonorFoodSlotPayment, pickCanonicalFoodSlot, slotIsBooked, bookRefreshmentSlotOnPayment, getRefreshmentSlotPrice, siblingQueryForCell } from './foodSlot.service.js';
import { FoodSlot } from '../models/Finance.js';
import { Home } from '../models/Core.js';
import {
  notifyDonorFoodSlotPaymentSuccess,
  notifyDonorNeedSponsored,
  notifyDonorRecurringReceived,
  notifyDonorRecurringEnded,
  deliverReceiptNotification,
} from './donorNotification.service.js';
import { issueDonationPaymentReceipt } from './receipt.service.js';

export async function completeDonationPayment(donationId: string, donorId: string) {
  const donation = await Donation.findById(donationId);
  if (!donation) throw new AppError('Donation not found', 404);
  if (donation.donor_id !== donorId) throw new AppError('Not authorized for this donation', 403);
  if (donation.status === 'COMPLETED' || donation.status === 'CANCELLED') {
    return { success: true, alreadyPaid: true, donation };
  }
  const isRecurring = String(donation.sponsorship_type).toUpperCase() === 'RECURRING';
  if (!isRecurring && donation.status === 'ACTIVE') {
    return { success: true, alreadyPaid: true, donation };
  }

  const today = new Date().toISOString().split('T')[0];
  const payment = await DonationPayment.create({
    donation_id: donationId,
    amount: donation.amount_pledged,
    payment_date: today,
    payment_reference: `MANUAL-${Date.now()}`,
    notes: 'Manual payment (development)',
  });

  donation.status = 'ACTIVE';
  donation.last_paid_date = today;
  await donation.save();

  if (isRecurring) {
    const { advanceRecurringDonationSchedule } = await import('./recurringDonation.service.js');
    await advanceRecurringDonationSchedule(donationId, today);
  }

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
    console.error('[donation-payment] thank-you letter failed:', err);
  }

  const home = await Home.findById(donation.home_id).select('name').lean();
  const homeName = home?.name || 'the home';

  if (donation.need_id) {
    const { Need } = await import('../models/Operations.js');
    const { recalculateNeedProgress } = await import('./needProgress.service.js');
    await recalculateNeedProgress(donation.need_id);
    const need = await Need.findById(donation.need_id).select('description').lean();
    await notifyDonorNeedSponsored(donorId, {
      needDescription: need?.description || 'a need',
      homeName,
      amount: donation.amount_pledged,
      needId: donation.need_id,
      receiptReference: issued?.referenceKey,
    });
  } else if (issued?.referenceKey) {
    await deliverReceiptNotification(donorId, issued.referenceKey, {
      description: `Donation to ${homeName}`,
      amount: donation.amount_pledged,
    });
  }

  const sponsorshipType = String(donation.sponsorship_type || '').toUpperCase();
  if (sponsorshipType.includes('RECURRING') || sponsorshipType.includes('MONTHLY') || sponsorshipType.includes('YEARLY')) {
    await notifyDonorRecurringReceived(donorId, {
      amount: donation.amount_pledged,
      homeName,
      donationId: donationId,
    });
  }

  return { success: true, donation };
}

export interface CompleteFoodSlotPaymentInput {
  food_slot_id?: string;
  home_id?: string;
  trust_id?: string;
  date?: string;
  time_slot?: string;
  amount?: number;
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
  include_refreshment?: boolean;
  skipThankYou?: boolean;
  skipStaffNotify?: boolean;
  skipAcknowledgement?: boolean;
}

/** Book slot on payment, or apply balance payment on an already-booked slot. */
export async function completeFoodSlotPayment(
  donorId: string,
  input: CompleteFoodSlotPaymentInput,
) {
  const {
    food_slot_id: foodSlotId,
    home_id: homeId,
    trust_id: trustId,
    date,
    time_slot: timeSlot,
    amount,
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
    skipThankYou,
    skipStaffNotify,
    skipAcknowledgement,
  } = input;

  if (!homeId || !trustId || !date || !timeSlot || amount == null) {
    throw new AppError('home_id, trust_id, date, time_slot, and amount are required', 400);
  }

  const refreshmentMealType =
    includeRefreshment && (timeSlot === 'MORNING' || timeSlot === 'AFTERNOON')
      ? (timeSlot === 'MORNING' ? 'Breakfast' : 'Lunch')
      : null;
  let refreshmentAmount = 0;
  let mainAmount = amount;
  if (refreshmentMealType) {
    refreshmentAmount = await getRefreshmentSlotPrice();
    mainAmount = Math.max(0, amount - refreshmentAmount);
    if (mainAmount <= 0) {
      mainAmount = amount;
      refreshmentAmount = 0;
    }
  }

  const bookRefreshmentIfNeeded = async () => {
    if (!refreshmentMealType || refreshmentAmount <= 0) return null;
    return bookRefreshmentSlotOnPayment({
      donorId,
      homeId,
      trustId,
      date,
      refreshmentMealType,
      amount: refreshmentAmount,
      occasionType,
      occasionNote,
      donationFor,
      eventDate,
      reason,
      sponsorFor,
      donateOnBehalfOf,
    });
  };

  const { parseFoodRecurringFrequency, createFoodRecurringPledge } = await import(
    './foodRecurringPledge.service.js'
  );
  const frequency = parseFoodRecurringFrequency(recurringFrequency);

  const attachPledge = async (slot: { _id: string; date: string; time_slot: string; amount?: number }) => {
    if (!frequency) return null;
    const pledge = await createFoodRecurringPledge({
      donorId,
      homeId,
      trustId,
      timeSlot: slot.time_slot || timeSlot,
      amount: slot.amount ?? amount,
      frequency,
      startDate: slot.date || date,
      firstFoodSlotId: slot._id,
      occasionType,
      occasionNote,
      donationFor,
      eventDate,
      donorBoardName,
    });
    return toApiDoc(pledge);
  };

  if (foodSlotId) {
    const existing = await FoodSlot.findById(foodSlotId);
    if (existing && slotIsBooked(existing) && existing.donor_id === donorId) {
      const paymentStatus = String(existing.payment_status ?? '').toUpperCase();
      if (paymentStatus === 'FULLY_PAID' || paymentStatus === 'PAID') {
        return { success: true, alreadyPaid: true, slot: toApiDoc(existing) };
      }
      const slot = await applyDonorFoodSlotPayment(existing, donorId, amount);
      await notifyDonorFoodSlotPaymentSuccess(donorId, slot, amount, { skipThankYou });
      const pledge = await attachPledge(slot);
      return { success: true, slot: toApiDoc(slot), pledge };
    }
  }

  const siblings = await FoodSlot.find(siblingQueryForCell(homeId, date, timeSlot, mealType));
  const bookedForDonor = pickCanonicalFoodSlot(
    siblings.filter((s) => slotIsBooked(s) && s.donor_id === donorId),
  );
  if (bookedForDonor) {
    const paymentStatus = String(bookedForDonor.payment_status ?? '').toUpperCase();
    if (paymentStatus === 'FULLY_PAID' || paymentStatus === 'PAID') {
      return { success: true, alreadyPaid: true, slot: toApiDoc(bookedForDonor) };
    }
    const slot = await applyDonorFoodSlotPayment(bookedForDonor, donorId, amount);
    await notifyDonorFoodSlotPaymentSuccess(donorId, slot, amount, { skipThankYou });
    const pledge = await attachPledge(slot);
    return { success: true, slot: toApiDoc(slot), pledge };
  }

  const slot = await bookSlotOnPayment({
    donorId,
    homeId,
    trustId,
    date,
    timeSlot,
    amount: mainAmount,
    foodSlotId,
    occasionType,
    occasionNote,
    donationFor,
    eventDate,
    mealType,
    reason,
    sponsorFor,
    donateOnBehalfOf,
    skipAcknowledgement,
  });

  const refreshmentSlot = await bookRefreshmentIfNeeded();

  await notifyDonorFoodSlotPaymentSuccess(donorId, slot, amount, { skipThankYou });
  const pledge = await attachPledge(slot);

  if (!skipStaffNotify) {
    try {
      const { notifySocialWorkersOfFoodBooking } = await import('./foodAdminBookingStaffNotify.service.js');
      const slotIds = [slot._id, ...(refreshmentSlot ? [refreshmentSlot._id] : [])];
      await notifySocialWorkersOfFoodBooking({
        slotIds,
        bookedByLabel: 'Donor Portal',
      });
    } catch (err) {
      console.error('[completeFoodSlotPayment] staff notify failed:', err);
    }
  }

  return { success: true, slot: toApiDoc(slot), pledge };
}

/** Book all items in a pending food slot cart after payment. */
export async function completeFoodSlotCartPayment(
  donorId: string,
  cartId: string,
  meta?: {
    occasion_type?: string;
    occasion_note?: string;
    recurring_frequency?: string;
    donation_for?: string;
    event_date?: string;
    reason?: string;
    sponsor_for?: string;
    donate_on_behalf_of?: string;
  },
) {
  const { FoodSlotCart } = await import('../models/FoodSlotCart.js');
  const cart = await FoodSlotCart.findById(cartId);
  if (!cart) throw new AppError('Food booking cart not found', 404);
  if (cart.status === 'paid') {
    return { success: true, alreadyPaid: true, booked: cart.items.length, failed: 0 };
  }

  const occasion_type = meta?.occasion_type || cart.occasion_type;
  const occasion_note = meta?.occasion_note || cart.occasion_note;
  const recurring_frequency = meta?.recurring_frequency || cart.recurring_frequency;
  const donation_for = meta?.donation_for || cart.donation_for;
  const event_date = meta?.event_date || cart.event_date;
  const reason = meta?.reason || cart.reason;
  const sponsor_for = meta?.sponsor_for || cart.sponsor_for;
  const donate_on_behalf_of = meta?.donate_on_behalf_of || cart.donate_on_behalf_of;

  let booked = 0;
  let failed = 0;
  const errors: string[] = [];
  const bookedSlotIds: string[] = [];

  for (const item of cart.items) {
    try {
      const result = await completeFoodSlotPayment(donorId, {
        food_slot_id: item.food_slot_id || undefined,
        home_id: item.home_id,
        trust_id: item.trust_id,
        date: item.date,
        time_slot: item.time_slot,
        amount: item.amount,
        occasion_type,
        occasion_note,
        recurring_frequency: booked === 0 ? recurring_frequency : undefined,
        donation_for,
        event_date,
        reason,
        sponsor_for,
        donate_on_behalf_of,
        skipThankYou: true,
        skipStaffNotify: true,
        skipAcknowledgement: true,
      });
      booked += 1;
      const slotId = (result as { slot?: { id?: string; _id?: string } })?.slot?.id
        || (result as { slot?: { id?: string; _id?: string } })?.slot?._id;
      if (slotId) bookedSlotIds.push(String(slotId));
    } catch (err) {
      failed += 1;
      errors.push(err instanceof Error ? err.message : 'Book failed');
    }
  }

  if (booked > 0) {
    cart.status = 'paid';
    cart.donor_id = donorId;
    await cart.save();
    try {
      const { sendFoodSponsorshipAcknowledgement } = await import('./foodSponsorshipAcknowledgement.service.js');
      await sendFoodSponsorshipAcknowledgement(bookedSlotIds);
    } catch (err) {
      console.error('[food-cart] acknowledgement failed:', err);
    }
    try {
      const { deliverFoodCartThankYou } = await import('./thankYouNote.service.js');
      const cartTotal = cart.items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
      await deliverFoodCartThankYou({
        cartId: String(cart._id),
        donorId,
        amount: cartTotal,
        slotIds: bookedSlotIds,
      });
    } catch (err) {
      console.error('[food-cart] thank-you letter failed:', err);
    }
    try {
      const { notifySocialWorkersOfFoodBooking } = await import('./foodAdminBookingStaffNotify.service.js');
      await notifySocialWorkersOfFoodBooking({
        slotIds: bookedSlotIds,
        bookedByLabel: 'Donor Portal',
      });
    } catch (err) {
      console.error('[food-cart] staff notify failed:', err);
    }
  }

  if (booked === 0 && failed > 0) {
    throw new AppError(errors[0] || 'Could not book any food slots', 409);
  }

  return { success: true, booked, failed, errors };
}
