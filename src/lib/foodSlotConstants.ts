import type { FoodTimeSlot } from '@/hooks/useFoodSlots';

/** Full slot order (pricing, reports, legacy data). */
export const FOOD_TIME_SLOTS: FoodTimeSlot[] = [
  'MORNING',
  'REFRESHMENTS',
  'AFTERNOON',
  'EVENING',
  'OUTSIDE_FOOD',
];

/** Donor calendar: breakfast, lunch, dinner only — no outside food or standalone refreshments. */
export const DONOR_FOOD_CALENDAR_SLOTS: FoodTimeSlot[] = ['MORNING', 'AFTERNOON', 'EVENING'];

/**
 * Staff booking calendar columns: unit meal slots only.
 * Outside Food bookings appear on the matching meal column with distinct colour
 * (no separate Outside Food column).
 */
export const STAFF_FOOD_CALENDAR_SLOTS: FoodTimeSlot[] = [
  'MORNING',
  'AFTERNOON',
  'EVENING',
];

/** Map Outside Food meal_type → calendar column. */
export function timeSlotForOutsideMealType(
  mealType?: string | null,
): FoodTimeSlot | null {
  const m = String(mealType || '').trim().toLowerCase();
  if (m === 'breakfast') return 'MORNING';
  if (m === 'lunch') return 'AFTERNOON';
  if (m === 'dinner') return 'EVENING';
  if (m === 'refreshments') return 'REFRESHMENTS';
  return null;
}

export function isOutsideFoodSlot(slot?: {
  time_slot?: string | null;
  is_outside_food?: boolean | null;
} | null): boolean {
  if (!slot) return false;
  if (slot.is_outside_food) return true;
  return String(slot.time_slot || '').toUpperCase() === 'OUTSIDE_FOOD';
}

export const FOOD_TIME_SLOT_LABELS: Record<FoodTimeSlot, string> = {
  MORNING: 'Breakfast',
  REFRESHMENTS: 'Refreshments',
  AFTERNOON: 'Lunch',
  EVENING: 'Dinner',
  OUTSIDE_FOOD: 'Outside Food',
};

export const FOOD_TIME_SLOT_SHORT_LABELS: Record<FoodTimeSlot, string> = {
  MORNING: 'BF',
  REFRESHMENTS: 'Ref',
  AFTERNOON: 'Lun',
  EVENING: 'Din',
  OUTSIDE_FOOD: 'Out',
};

/** Meal types selectable when booking an Outside Food slot */
export type OutsideMealType = 'Breakfast' | 'Lunch' | 'Dinner' | 'Refreshments';

export const OUTSIDE_MEAL_TYPES: OutsideMealType[] = [
  'Breakfast',
  'Lunch',
  'Dinner',
  'Refreshments',
];

/** Map a regular meal calendar slot to Outside Food meal_type. */
export function outsideMealTypeForTimeSlot(timeSlot: FoodTimeSlot): OutsideMealType {
  switch (timeSlot) {
    case 'MORNING':
      return 'Breakfast';
    case 'AFTERNOON':
      return 'Lunch';
    case 'EVENING':
      return 'Dinner';
    case 'REFRESHMENTS':
      return 'Refreshments';
    default:
      return 'Lunch';
  }
}

/** Human-readable label for calendar cells, receipts, and notifications. */
export function formatFoodSlotLabel(
  timeSlot: FoodTimeSlot,
  mealType?: string | null,
): string {
  const base = FOOD_TIME_SLOT_LABELS[timeSlot] || timeSlot;
  if (timeSlot === 'OUTSIDE_FOOD' && mealType?.trim()) {
    return `${base} (${mealType.trim()})`;
  }
  if (timeSlot === 'REFRESHMENTS' && mealType?.trim()) {
    return `${base} (with ${mealType.trim().toLowerCase()})`;
  }
  return base;
}

/** Lower-case meal phrase for purpose / summary sentences. */
export function foodMealPhrase(
  timeSlot: FoodTimeSlot,
  mealType?: OutsideMealType | string | null,
): string {
  if (timeSlot === 'OUTSIDE_FOOD' && mealType) {
    return String(mealType).toLowerCase();
  }
  return FOOD_TIME_SLOT_LABELS[timeSlot]?.toLowerCase() || 'a meal';
}

/** Phase 1 occasion options for staff food sponsorship booking */
export const FOOD_OCCASION_OPTIONS = [
  'Birthday',
  'Memorial Day',
  'Wedding Anniversary',
  'Others',
] as const;

export type FoodOccasionOption = (typeof FOOD_OCCASION_OPTIONS)[number];
