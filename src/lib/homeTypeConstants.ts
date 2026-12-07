/** Project (home) categories — keys stored on homes.type / home_types.key */

export const HOME_TYPE_OPTIONS = [
  {
    key: 'special_children',
    label: 'Special Children',
    description: 'Home for special children',
    icon: 'Heart',
    capacityKind: 'child' as const,
  },
  {
    key: 'adolescents_id',
    label: 'Intellectually challenged Adolescent Teens',
    description: 'Home for intellectually challenged adolescent teens',
    icon: 'Users',
    capacityKind: 'child' as const,
  },
  {
    key: 'homeless_mi',
    label: 'Homeless Persons Affected with mental Illness',
    description: 'Care for homeless persons affected with mental illness',
    icon: 'Home',
    capacityKind: 'adult' as const,
  },
  {
    key: 'mi_adult',
    label: 'Persons affected with Mental illness',
    description: 'Residential care for persons affected with mental illness',
    icon: 'Home',
    capacityKind: 'adult' as const,
  },
  {
    key: 'women_suicide_loss',
    label: 'Women affected by Suicide loss',
    description: 'Support for women affected by suicide loss',
    icon: 'Heart',
    capacityKind: 'adult' as const,
  },
  {
    key: 'vocational_mi',
    label: 'Vocational training for persons affected with mental illness',
    description: 'Vocational training for persons affected with mental illness',
    icon: 'Briefcase',
    capacityKind: 'adult' as const,
  },
  {
    key: 'awareness_mh',
    label: 'Awareness on Mental Health & Services',
    description: 'Awareness programmes on mental health and services',
    icon: 'Megaphone',
    capacityKind: 'adult' as const,
  },
] as const;

export type HomeTypeKey = (typeof HOME_TYPE_OPTIONS)[number]['key'];

export const HOME_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  HOME_TYPE_OPTIONS.map((o) => [o.key, o.label]),
);

/** Legacy keys still seen in older records / UI maps */
Object.assign(HOME_TYPE_LABELS, {
  children_home: 'Children Home',
  old_age_home: 'Old Age Home',
  mixed: 'Mixed',
  others: 'Others',
});

export function homeTypeLabel(key: string | null | undefined): string {
  if (!key) return '—';
  return HOME_TYPE_LABELS[key] || key;
}

export function isChildCapacityType(type: string | null | undefined): boolean {
  const opt = HOME_TYPE_OPTIONS.find((o) => o.key === type);
  if (opt) return opt.capacityKind === 'child';
  return type === 'special_children' || type === 'adolescents_id' || type === 'children_home';
}

/** Dropdown values for capacity male/female fields */
export const CAPACITY_NUMBER_OPTIONS = Array.from({ length: 201 }, (_, i) => i);
