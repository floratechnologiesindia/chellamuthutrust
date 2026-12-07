import type { FoodSlotPaymentStatus } from '@/lib/foodSlotUtils';

/**
 * PAID = record offline payment (NEFT/Cash/Cheque).
 * YET_TO_PAY = deferred online link (formerly Pay Later).
 * PAY_NOW = open Razorpay immediately at booking.
 */
export type FoodBookingPaymentTiming = 'PAID' | 'YET_TO_PAY' | 'PAY_NOW' | 'PAY_LATER';

/** Offline collect modes. YET_TO_PAY / Pay Later uses ONLINE. */
export type FoodBookingPaymentMode = 'NEFT' | 'Cash' | 'Cheque' | 'ONLINE';

export const FOOD_BOOKING_PAYMENT_MODES: Array<'NEFT' | 'Cash' | 'Cheque'> = [
  'NEFT',
  'Cash',
  'Cheque',
];

export const FOOD_BOOKING_PAYMENT_MODE_LABELS: Record<FoodBookingPaymentMode, string> = {
  NEFT: 'NEFT',
  Cash: 'Cash',
  Cheque: 'Cheque',
  ONLINE: 'Online (Yet to Pay)',
};

/** Offline Paid path — Fully / Partially paid. */
export const PAY_NOW_PAYMENT_STATUSES: Array<'FULLY_PAID' | 'PARTIALLY_PAID'> = [
  'FULLY_PAID',
  'PARTIALLY_PAID',
];

export function normalizePaymentTiming(
  timing: FoodBookingPaymentTiming | string | null | undefined,
): 'PAID' | 'YET_TO_PAY' | 'PAY_NOW' {
  if (timing === 'PAY_LATER' || timing === 'YET_TO_PAY') return 'YET_TO_PAY';
  if (timing === 'PAY_NOW') return 'PAY_NOW';
  return 'PAID';
}

/** @deprecated Use PAY_NOW_PAYMENT_STATUSES */
export const CASH_PAYMENT_STATUSES: FoodSlotPaymentStatus[] = [
  'FULLY_PAID',
  'PARTIALLY_PAID',
];
