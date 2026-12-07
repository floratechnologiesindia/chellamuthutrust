import { format } from 'date-fns';
import type { FoodTimeSlot } from '@/hooks/useFoodSlots';
import {
  FOOD_TIME_SLOT_LABELS,
  type OutsideMealType,
} from '@/lib/foodSlotConstants';

export type HomeFoodCategory = 'MI' | 'MR' | 'OTHER';

const MEAL_PHRASE: Record<FoodTimeSlot, string> = {
  MORNING: 'breakfast',
  REFRESHMENTS: 'refreshments',
  AFTERNOON: 'lunch',
  EVENING: 'dinner',
  OUTSIDE_FOOD: 'outside food',
};

const OUTSIDE_MEAL_PHRASE: Record<OutsideMealType, string> = {
  Breakfast: 'breakfast',
  Lunch: 'lunch',
  Dinner: 'dinner',
  Refreshments: 'refreshments',
};

/** Detect MI / MR home from project name for purpose templates. */
export function getHomeFoodCategory(homeName: string): HomeFoodCategory {
  const name = homeName.trim();
  if (!name) return 'OTHER';

  if (/\bmr\b|adult mr|intellectually challenged|special children/i.test(name)) {
    return 'MR';
  }

  if (/mentally ill|mi home|mental illness/i.test(name)) {
    return 'MI';
  }

  return 'OTHER';
}

function miHomeLabel(homeName: string): string {
  if (/palani|pln/i.test(homeName)) return 'MI Home Palani';
  if (/madurai|mdu/i.test(homeName)) return 'MI Home Madurai';
  if (/ervadi|erw/i.test(homeName)) return 'MI Home Ervadi';
  return homeName.includes('MI Home') ? homeName : `MI Home ${homeName}`;
}

function mealPhrase(
  timeSlot: FoodTimeSlot,
  outsideMealType?: OutsideMealType,
): string {
  if (timeSlot === 'OUTSIDE_FOOD' && outsideMealType) {
    return OUTSIDE_MEAL_PHRASE[outsideMealType];
  }
  return MEAL_PHRASE[timeSlot] || FOOD_TIME_SLOT_LABELS[timeSlot]?.toLowerCase() || 'a meal';
}

function occasionPhrase(occasion: string, customOccasion?: string): string {
  if (occasion === 'Others' && customOccasion?.trim()) {
    return customOccasion.trim();
  }
  return occasion;
}

function slotProvisionCore(params: {
  homeName: string;
  timeSlot: FoodTimeSlot;
  outsideMealType?: OutsideMealType;
}): string {
  const meal = mealPhrase(params.timeSlot, params.outsideMealType);
  const category = getHomeFoodCategory(params.homeName);

  if (category === 'MI') {
    const home = miHomeLabel(params.homeName);
    return `${meal} to homeless persons with mental illness at ${home}`;
  }
  if (category === 'MR') {
    return `${meal} to intellectually challenged adolescent teens at MR Home`;
  }
  const home = params.homeName || 'our project';
  return `${meal} at ${home}`;
}

function formatEventDate(eventDate?: string): string {
  if (!eventDate) return '';
  return format(new Date(`${eventDate}T12:00:00`), 'dd.MM.yyyy');
}

function joinWithAnd(items: string[]): string {
  if (items.length <= 1) return items[0] || '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

/**
 * Auto-generate staff booking purpose text (MI / MR templates per client spec).
 * Result remains editable in the form before save.
 */
export function buildStaffFoodPurpose(params: {
  homeName: string;
  timeSlot: FoodTimeSlot;
  outsideMealType?: OutsideMealType;
  occasion: string;
  customOccasion?: string;
  personName?: string;
  eventDate?: string;
}): string {
  const occasion = occasionPhrase(params.occasion, params.customOccasion);
  const person = params.personName?.trim();
  const eventDate = formatEventDate(params.eventDate);
  let sentence = `Towards providing ${slotProvisionCore(params)}`;

  if (person) {
    sentence += ` on the occasion of ${person}'s ${occasion}`;
  } else {
    sentence += ` on the occasion of ${occasion}`;
  }

  if (eventDate) {
    sentence += ` on ${eventDate}`;
  }

  return `${sentence}.`;
}

/**
 * Multi-slot purpose: lists every selected meal / home / date, then one occasion suffix.
 */
export function buildStaffFoodPurposeForSlots(params: {
  slots: Array<{
    homeName: string;
    timeSlot: FoodTimeSlot;
    outsideMealType?: OutsideMealType;
    eventDate?: string;
  }>;
  occasion: string;
  customOccasion?: string;
  personName?: string;
}): string {
  if (params.slots.length === 0) return '';
  if (params.slots.length === 1) {
    const only = params.slots[0];
    return buildStaffFoodPurpose({
      homeName: only.homeName,
      timeSlot: only.timeSlot,
      outsideMealType: only.outsideMealType,
      occasion: params.occasion,
      customOccasion: params.customOccasion,
      personName: params.personName,
      eventDate: only.eventDate,
    });
  }

  const parts = params.slots.map((slot) => {
    const core = slotProvisionCore(slot);
    const date = formatEventDate(slot.eventDate);
    return date ? `${core} on ${date}` : core;
  });
  const uniqueParts = [...new Set(parts)];
  const occasion = occasionPhrase(params.occasion, params.customOccasion);
  const person = params.personName?.trim();

  let sentence = `Towards providing ${joinWithAnd(uniqueParts)}`;
  if (person) {
    sentence += ` on the occasion of ${person}'s ${occasion}`;
  } else {
    sentence += ` on the occasion of ${occasion}`;
  }
  return `${sentence}.`;
}
