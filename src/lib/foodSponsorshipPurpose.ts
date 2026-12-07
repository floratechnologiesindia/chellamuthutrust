import type { FoodTimeSlot } from '@/hooks/useFoodSlots';
import type { OutsideMealType } from '@/lib/foodSlotConstants';
import {
  buildFoodPurpose,
  buildOccasionClause,
  getHomeFoodCategory,
  type HomeFoodCategory,
} from '@/lib/foodPurposeCore';

export { getHomeFoodCategory, type HomeFoodCategory };

/**
 * Auto-generate staff booking purpose text for one slot (MI / MR templates per client spec).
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
  return buildStaffFoodPurposeForSlots({
    slots: [
      {
        homeName: params.homeName,
        timeSlot: params.timeSlot,
        outsideMealType: params.outsideMealType,
        eventDate: params.eventDate,
      },
    ],
    occasion: params.occasion,
    customOccasion: params.customOccasion,
    personName: params.personName,
  });
}

/**
 * Multi-slot purpose: meals said together, each date once, projects grouped,
 * one occasion suffix. Long bookings collapse to a short summary.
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
  return buildFoodPurpose({
    slots: params.slots.map((s) => ({
      homeName: s.homeName,
      timeSlot: s.timeSlot,
      outsideMealType: s.outsideMealType,
      date: s.eventDate,
    })),
    occasionClause: buildOccasionClause({
      occasion: params.occasion,
      customOccasion: params.customOccasion,
      personName: params.personName,
    }),
  });
}
