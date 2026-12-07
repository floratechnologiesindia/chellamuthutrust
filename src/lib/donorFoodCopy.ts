/** Encouraging copy for donor food selection wizard */
export const DONOR_FOOD_COPY = {
  title: 'Share a meal',
  subtitle:
    'Choose when, where, and which meals you’d like to sponsor. Every meal brings care to someone at our homes.',
  steps: {
    dates: {
      label: 'When',
      support: 'Pick one or more days that matter to you.',
    },
    homes: {
      label: 'Where',
      support: 'Choose the homes you’d like to support.',
    },
    meals: {
      label: 'Meals',
      support: 'Breakfast, lunch, or dinner — select all that you’d like to give.',
    },
    review: {
      label: 'Your gift',
      support: 'Here’s what your selection means.',
    },
  },
  emptyDates: 'Select at least one day to continue.',
  emptyHomes: 'A meal needs a home — pick one or more projects.',
  emptyMeals: 'Choose breakfast, lunch, and/or dinner.',
  someBooked: 'A few slots are already taken — we’ve left them out of your total.',
  noneAvailable:
    'Those combinations aren’t open right now. Try another date or home — every meal still helps.',
  stickyLabel: 'Your kindness so far',
  stickyHint: 'You’ll confirm details next.',
  continue: 'Continue',
  continueToDetails: 'Continue to details',
  back: 'Back',
  reviewThanks: (meals: number, homes: number) =>
    `Thank you for choosing to share ${meals} meal${meals === 1 ? '' : 's'} across ${homes} home${homes === 1 ? '' : 's'}.`,
  reviewSoft: 'Your sponsorship helps residents feel remembered and cared for.',
  daysSelected: (n: number) => `${n} day${n === 1 ? '' : 's'} selected`,
  unavailableHeading: (n: number) => `Unavailable (${n})`,
} as const;
