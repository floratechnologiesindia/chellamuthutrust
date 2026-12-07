import type { FoodSlotPaymentStatus } from '@/lib/foodSlotUtils';
import type {
  FoodBookingPaymentMode,
  FoodBookingPaymentTiming,
} from '@/lib/foodPaymentConstants';
import { normalizePaymentTiming } from '@/lib/foodPaymentConstants';

export function computeBalanceDue(totalAmount: number, amountPaid: number): number {
  return Math.max(0, totalAmount - amountPaid);
}

export function resolveBookingPaymentFields(params: {
  timing: FoodBookingPaymentTiming;
  mode: FoodBookingPaymentMode;
  totalAmount: number;
  payNowStatus?: 'FULLY_PAID' | 'PARTIALLY_PAID';
  amountReceived?: number;
}): {
  payment_mode: FoodBookingPaymentMode;
  payment_status: FoodSlotPaymentStatus;
  amount_paid: number;
} {
  const timing = normalizePaymentTiming(params.timing);

  // Yet to Pay / immediate Pay Now → online pending until paid
  if (timing === 'YET_TO_PAY' || timing === 'PAY_NOW') {
    return {
      payment_mode: 'ONLINE',
      payment_status: 'FULLY_PENDING',
      amount_paid: 0,
    };
  }

  // Paid = offline collection recorded now
  const status = params.payNowStatus || 'FULLY_PAID';
  const mode = params.mode === 'ONLINE' ? 'Cash' : params.mode;

  if (status === 'FULLY_PAID') {
    return {
      payment_mode: mode,
      payment_status: 'FULLY_PAID',
      amount_paid: params.totalAmount,
    };
  }

  return {
    payment_mode: mode,
    payment_status: 'PARTIALLY_PAID',
    amount_paid: Math.max(0, params.amountReceived ?? 0),
  };
}

/** Yet to Pay / Pay Now always need a link; partial Paid also gets a balance link. */
export function needsPaymentLink(params: {
  timing: FoodBookingPaymentTiming;
  payment_status: FoodSlotPaymentStatus;
  totalAmount: number;
}): boolean {
  if (params.totalAmount <= 0) return false;
  const timing = normalizePaymentTiming(params.timing);
  if (timing === 'YET_TO_PAY' || timing === 'PAY_NOW') return true;
  return params.payment_status === 'PARTIALLY_PAID';
}

export function needsCollectPaymentTask(params: {
  timing: FoodBookingPaymentTiming;
  payment_status: FoodSlotPaymentStatus;
  totalAmount: number;
}): boolean {
  if (params.totalAmount <= 0) return false;
  const timing = normalizePaymentTiming(params.timing);
  if (timing === 'YET_TO_PAY') return true;
  return params.payment_status === 'PARTIALLY_PAID';
}

/** Pending list on Payments page includes unpaid and partial. */
export function isPendingPaymentStatus(status: string | null | undefined): boolean {
  const s = String(status || '').toUpperCase();
  return s === 'FULLY_PENDING' || s === 'PARTIALLY_PAID' || s === 'YET_TO_PAY' || s === 'PREPAID';
}

export function isOfflinePaidTiming(timing: FoodBookingPaymentTiming | string | null | undefined): boolean {
  return normalizePaymentTiming(timing) === 'PAID';
}
