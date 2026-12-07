import type { FoodSlot, FoodTimeSlot } from '@/hooks/useFoodSlots';
import { isSlotOpen } from '@/lib/foodSlotUtils';
import { FOOD_TIME_SLOT_LABELS } from '@/lib/foodSlotConstants';

export interface DonorFoodCartItem {
  date: string; // yyyy-MM-dd
  homeId: string;
  homeName: string;
  trustId: string;
  timeSlot: FoodTimeSlot;
  amount: number;
  existingSlotId?: string | null;
  available: boolean;
  reason?: string;
}

export interface DonorFoodCart {
  available: DonorFoodCartItem[];
  unavailable: DonorFoodCartItem[];
  total: number;
}

function slotKey(homeId: string, date: string, timeSlot: string) {
  return `${homeId}|${date}|${timeSlot}`;
}

/** Expand dates × homes × meals and mark availability against existing slot rows. */
export function buildDonorFoodCart(params: {
  dates: string[];
  homes: Array<{ id: string; name: string; trust_id: string }>;
  meals: FoodTimeSlot[];
  priceMap: Partial<Record<FoodTimeSlot, number>>;
  existingSlots: FoodSlot[];
}): DonorFoodCart {
  const byCell = new Map<string, FoodSlot>();
  for (const slot of params.existingSlots) {
    const key = slotKey(slot.home_id, slot.date, slot.time_slot);
    const prev = byCell.get(key);
    if (!prev || !isSlotOpen(slot.status)) {
      byCell.set(key, slot);
    }
  }

  const available: DonorFoodCartItem[] = [];
  const unavailable: DonorFoodCartItem[] = [];

  const dates = [...params.dates].sort();
  for (const date of dates) {
    for (const home of params.homes) {
      for (const timeSlot of params.meals) {
        const amount = params.priceMap[timeSlot] ?? 75;
        const existing = byCell.get(slotKey(home.id, date, timeSlot));
        const open = !existing || isSlotOpen(existing.status);
        const item: DonorFoodCartItem = {
          date,
          homeId: home.id,
          homeName: home.name,
          trustId: home.trust_id,
          timeSlot,
          amount,
          existingSlotId: existing?.id || null,
          available: open,
          reason: open ? undefined : 'Already booked',
        };
        if (open) available.push(item);
        else unavailable.push(item);
      }
    }
  }

  const total = available.reduce((sum, item) => sum + item.amount, 0);
  return { available, unavailable, total };
}

export function formatCartMealLabel(timeSlot: FoodTimeSlot): string {
  return FOOD_TIME_SLOT_LABELS[timeSlot] || timeSlot;
}
