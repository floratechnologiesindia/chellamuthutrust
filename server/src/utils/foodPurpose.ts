/**
 * Concise, numbered food sponsorship purpose text without repeating dates or homes/projects.
 *
 * KEEP IN SYNC: this file is duplicated verbatim at
 *   - server/src/utils/foodPurpose.ts
 *   - src/lib/foodPurposeCore.ts
 * The frontend uses it for the editable preview; the server uses it for
 * acknowledgements, thank-you letters, and WhatsApp template parameters.
 * It must stay free of imports so both copies compile on their own.
 */

export type PurposeTimeSlot = 'MORNING' | 'AFTERNOON' | 'EVENING' | 'REFRESHMENTS' | 'OUTSIDE_FOOD' | string;

export interface PurposeSlot {
  homeName: string;
  timeSlot: PurposeTimeSlot;
  /** Outside Food meal (Breakfast / Lunch / Dinner / Refreshments). Ignored for regular slots. */
  outsideMealType?: string | null;
  /** yyyy-MM-dd */
  date?: string | null;
}

export type HomeFoodCategory = 'MI' | 'MR' | 'OTHER';

/** Above this length the purpose switches to a short summary (WhatsApp-safe). */
export const PURPOSE_SUMMARY_THRESHOLD = 600;

/** Meta caps a body text parameter at 1024 chars when the template has other components. */
export const WHATSAPP_PARAM_MAX = 1000;

const MEAL_PHRASE: Record<string, string> = {
  MORNING: 'breakfast',
  AFTERNOON: 'lunch',
  REFRESHMENTS: 'refreshments',
  EVENING: 'dinner',
  OUTSIDE_FOOD: 'outside food',
};

/** Time-of-day order used when listing meals together. */
const MEAL_ORDER = ['breakfast', 'lunch', 'refreshments', 'dinner', 'outside food'];

export function getHomeFoodCategory(homeName: string): HomeFoodCategory {
  const name = (homeName || '').trim();
  if (!name) return 'OTHER';
  if (/\bmr\b|adult mr|intellectually challenged|special children/i.test(name)) return 'MR';
  if (/mentally ill|mi home|mental illness/i.test(name)) return 'MI';
  return 'OTHER';
}

export function miHomeLabel(homeName: string): string {
  if (/palani|pln/i.test(homeName)) return 'MI Home Palani';
  if (/madurai|mdu/i.test(homeName)) return 'MI Home Madurai';
  if (/ervadi|erw/i.test(homeName)) return 'MI Home Ervadi';
  return homeName.includes('MI Home') ? homeName : `MI Home ${homeName}`;
}

export function purposeMealPhrase(timeSlot: PurposeTimeSlot, outsideMealType?: string | null): string {
  if (timeSlot === 'OUTSIDE_FOOD' && outsideMealType?.trim()) {
    return outsideMealType.trim().toLowerCase();
  }
  return MEAL_PHRASE[timeSlot] || String(timeSlot || 'a meal').toLowerCase();
}

/** "a", "a and b", "a, b and c" */
export function joinWithAnd(items: string[]): string {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list[0] || '';
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

function orderMeals(meals: Iterable<string>): string[] {
  return [...new Set(meals)].sort((a, b) => {
    const ia = MEAL_ORDER.indexOf(a);
    const ib = MEAL_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
  });
}

/** yyyy-MM-dd → dd.MM.yyyy (input returned unchanged if not ISO). */
export function formatPurposeDate(date?: string | null): string {
  if (!date) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : date;
}

function dayNumber(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return NaN;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
}

/**
 * Dates as a phrase that follows the meals:
 *   one date            → "on 07.12.2026"
 *   a few dates         → "on 07.12.2026 and 09.12.2026"
 *   one run of 3+ days  → "from 01.12.2026 to 07.12.2026"
 *   mixed               → "on 01.12.2026 to 03.12.2026 and 05.12.2026"
 */
export function formatPurposeDates(dates: string[]): string {
  const sorted = [...new Set(dates.filter(Boolean))].sort();
  if (sorted.length === 0) return '';

  const runs: string[][] = [];
  for (const d of sorted) {
    const last = runs[runs.length - 1];
    const prev = last?.[last.length - 1];
    if (last && prev && dayNumber(d) - dayNumber(prev) === 1) last.push(d);
    else runs.push([d]);
  }

  if (runs.length === 1 && runs[0].length >= 3) {
    return `from ${formatPurposeDate(runs[0][0])} to ${formatPurposeDate(runs[0][runs[0].length - 1])}`;
  }

  const tokens: string[] = [];
  for (const run of runs) {
    if (run.length >= 3) {
      tokens.push(`${formatPurposeDate(run[0])} to ${formatPurposeDate(run[run.length - 1])}`);
    } else {
      run.forEach((d) => tokens.push(formatPurposeDate(d)));
    }
  }
  return `on ${joinWithAnd(tokens)}`;
}

function formatDateSpanBare(dates: string[]): string {
  return formatPurposeDates(dates).replace(/^(on|from)\s+/i, '');
}

/** Recipient + place, e.g. "MI Home Madurai" / "MR Home". */
interface HomeTarget {
  prefix: string;
  place: string;
}

function homeTarget(homeName: string): HomeTarget {
  const category = getHomeFoodCategory(homeName);
  if (category === 'MI') {
    return { prefix: 'to homeless persons with mental illness at', place: miHomeLabel(homeName) };
  }
  if (category === 'MR') {
    return { prefix: 'to intellectually challenged adolescent teens at', place: 'MR Home' };
  }
  return { prefix: 'at', place: homeName?.trim() || 'our project' };
}

/**
 * Occasion clause, e.g. "on the occasion of Ravi's Birthday".
 * `ownerFallback` is used when no person is named ("your" → "on the occasion of your Birthday").
 */
export function buildOccasionClause(params: {
  occasion?: string | null;
  customOccasion?: string | null;
  personName?: string | null;
  ownerFallback?: string;
}): string {
  const raw = (params.occasion || '').trim();
  const occasion =
    raw === 'Others' || raw.toLowerCase() === 'other'
      ? params.customOccasion?.trim() || ''
      : raw;
  if (!occasion) return '';
  const person = params.personName?.trim();
  if (person) return `on the occasion of ${person}'s ${occasion}`;
  if (params.ownerFallback) return `on the occasion of ${params.ownerFallback} ${occasion}`;
  return `on the occasion of ${occasion}`;
}

/**
 * Build a numbered, non-repeating breakdown of slots.
 * - Never repeats the same home/project name across lines.
 * - Hoists shared date(s) when all homes share the exact same date(s), so dates are not repeated.
 * - For a single home across multiple dates, shows the home once and numbers each unique date group.
 */
export function buildPurposeCore(slots: PurposeSlot[], multiline = false): string {
  const homes = new Map<string, { place: string; byDate: Map<string, Set<string>> }>();
  for (const slot of slots) {
    const place = homeTarget(slot.homeName).place;
    if (!homes.has(place)) homes.set(place, { place, byDate: new Map() });
    const byDate = homes.get(place)!.byDate;
    const date = slot.date || '';
    if (!byDate.has(date)) byDate.set(date, new Set());
    byDate.get(date)!.add(purposeMealPhrase(slot.timeSlot, slot.outsideMealType));
  }

  const sep = multiline ? '\n' : '; ';
  const homeList = [...homes.values()];

  const groupDatesForHome = (byDate: Map<string, Set<string>>) => {
    const bySignature = new Map<string, { meals: string[]; dates: string[] }>();
    for (const [date, meals] of byDate) {
      const ordered = orderMeals(meals);
      const sig = ordered.join('|');
      if (!bySignature.has(sig)) bySignature.set(sig, { meals: ordered, dates: [] });
      if (date) bySignature.get(sig)!.dates.push(date);
    }
    return [...bySignature.values()].sort((a, b) =>
      (a.dates.slice().sort()[0] || '').localeCompare(b.dates.slice().sort()[0] || ''),
    );
  };

  // Single home
  if (homeList.length === 1) {
    const onlyHome = homeList[0]!;
    const groups = groupDatesForHome(onlyHome.byDate);
    if (groups.length === 1) {
      const g = groups[0]!;
      const dateStr = formatDateSpanBare(g.dates);
      return dateStr
        ? `1) ${onlyHome.place} (${dateStr}) - ${joinWithAnd(g.meals)}`
        : `1) ${onlyHome.place} - ${joinWithAnd(g.meals)}`;
    }
    const items = groups.map((g, idx) => {
      const dateStr = formatDateSpanBare(g.dates);
      return dateStr
        ? `${idx + 1}) ${dateStr} - ${joinWithAnd(g.meals)}`
        : `${idx + 1}) ${joinWithAnd(g.meals)}`;
    });
    return multiline
      ? `${onlyHome.place}:\n${items.join('\n')}`
      : `${onlyHome.place}: ${items.join('; ')}`;
  }

  // Multiple homes — check if every home has the exact same single date (or same single date-group)
  const perHomeGroups = homeList.map((h) => ({
    place: h.place,
    groups: groupDatesForHome(h.byDate),
  }));

  const allSingleGroup = perHomeGroups.every((h) => h.groups.length === 1);
  if (allSingleGroup) {
    const dateSigs = new Set(
      perHomeGroups.map((h) => h.groups[0]!.dates.slice().sort().join(',')),
    );
    if (dateSigs.size === 1) {
      const sharedDates = perHomeGroups[0]!.groups[0]!.dates;
      const datePhrase = formatPurposeDates(sharedDates);
      const items = perHomeGroups.map(
        (h, idx) => `${idx + 1}) ${h.place} - ${joinWithAnd(h.groups[0]!.meals)}`,
      );
      const header = datePhrase ? `Food sponsorship ${datePhrase}:` : 'Food sponsorship:';
      return multiline ? `${header}\n${items.join('\n')}` : `${header} ${items.join('; ')}`;
    }
  }

  // Multiple homes with differing dates — number each home once, listing each home's unique dates once
  const items = perHomeGroups.map((h, idx) => {
    const parts = h.groups.map((g) => {
      const dates = formatPurposeDates(g.dates);
      return dates ? `${joinWithAnd(g.meals)} ${dates}` : joinWithAnd(g.meals);
    });
    return `${idx + 1}) ${h.place} - ${parts.join(', ')}`;
  });
  return items.join(sep);
}

/** Short form used when the full purpose would be too long. */
export function buildPurposeSummaryCore(slots: PurposeSlot[]): string {
  const meals = joinWithAnd(orderMeals(slots.map((s) => purposeMealPhrase(s.timeSlot, s.outsideMealType))));
  const dates = [...new Set(slots.map((s) => s.date || '').filter(Boolean))].sort();
  const places = [...new Set(slots.map((s) => homeTarget(s.homeName).place))];

  const datePart =
    dates.length === 1
      ? `on ${formatPurposeDate(dates[0])}`
      : dates.length > 1
        ? `on ${dates.length} days (${formatPurposeDate(dates[0])} to ${formatPurposeDate(dates[dates.length - 1])})`
        : '';

  if (places.length <= 3) {
    const numberedPlaces = places.map((p, i) => `${i + 1}) ${p}`).join('; ');
    return `${meals}${datePart ? ` ${datePart}` : ''}: ${numberedPlaces}`;
  }
  return `1) ${meals}${datePart ? ` ${datePart}` : ''} across ${places.length} projects`;
}

/**
 * Full numbered purpose text for one or more slots.
 * Set `multiline: true` for email/HTML/PDF letters; leave `false` (default) for WhatsApp single-line params.
 */
export function buildFoodPurpose(params: {
  slots: PurposeSlot[];
  occasionClause?: string;
  maxLength?: number;
  multiline?: boolean;
}): string {
  if (params.slots.length === 0) return '';
  const max = params.maxLength ?? PURPOSE_SUMMARY_THRESHOLD;
  const multiline = params.multiline === true;
  const occasion = params.occasionClause?.trim();
  const core = buildPurposeCore(params.slots, multiline);

  const full = occasion
    ? multiline
      ? `${core}\n(${occasion})`
      : `${core} (${occasion})`
    : core;

  if (full.length <= max) return full;

  const summaryCore = buildPurposeSummaryCore(params.slots);
  const summary = occasion ? `${summaryCore} (${occasion})` : summaryCore;
  return summary.length <= max ? summary : truncateText(summary, max);
}

function truncateText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, Math.max(0, max - 1));
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;]+$/, '')}…`;
}

/**
 * Make free text safe for a WhatsApp template text parameter:
 * no newlines/tabs, no runs of 4+ spaces (Meta error 132018), capped length.
 */
export function toWhatsAppParam(text: string, max = WHATSAPP_PARAM_MAX): string {
  const flat = (text || '')
    .replace(/\s*[\r\n]+\s*/g, '; ')
    .replace(/\t/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/(; )+/g, '; ')
    .trim()
    .replace(/^;\s*|;\s*$/g, '');
  return truncateText(flat, max);
}
