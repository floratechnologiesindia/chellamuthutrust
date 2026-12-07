/** Donor Type — stored in user.donor_category (category UI removed). */

export const DONOR_TYPE_KEYS = [
  'regular_annual',
  'regular_monthly',
  'new_donor',
  'csr_regular',
  'csr_new',
  'corpus',
] as const;

export type DonorTypeKey = (typeof DONOR_TYPE_KEYS)[number];

export const DONOR_TYPE_OPTIONS: Array<{ key: DonorTypeKey; label: string; frequency: 'MONTHLY' | 'ANNUAL' | 'ONE_TIME' }> = [
  { key: 'regular_annual', label: 'Regular Donor (Annual)', frequency: 'ANNUAL' },
  { key: 'regular_monthly', label: 'Monthly Regular Donor', frequency: 'MONTHLY' },
  { key: 'new_donor', label: 'New Donor', frequency: 'ONE_TIME' },
  { key: 'csr_regular', label: 'CSR / Institutions (Regular)', frequency: 'ANNUAL' },
  { key: 'csr_new', label: 'CSR / Institutions (New)', frequency: 'ONE_TIME' },
  { key: 'corpus', label: 'Corpus', frequency: 'ONE_TIME' },
];

const LEGACY_KEY_MAP: Record<string, DonorTypeKey> = {
  monthly: 'regular_monthly',
  yearly: 'regular_annual',
  public: 'new_donor',
  csr: 'csr_regular',
};

/** Normalize Excel / UI quirks (NBSP, slash spacing, punctuation). */
function canonicalizeDonorTypeText(raw: string): string {
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const LABEL_TO_KEY = new Map<string, DonorTypeKey>([
  ...DONOR_TYPE_OPTIONS.map((o) => [canonicalizeDonorTypeText(o.label), o.key] as const),
  ...DONOR_TYPE_OPTIONS.map((o) => [o.key.toLowerCase(), o.key] as const),
  ['monthly donor', 'regular_monthly'],
  ['yearly donor', 'regular_annual'],
  ['public donor', 'new_donor'],
  ['csr', 'csr_regular'],
  ['csr/institutions', 'csr_regular'],
  ['csr/institutions (regular)', 'csr_regular'],
  ['csr/institutions (new)', 'csr_new'],
  ['csr institutions (regular)', 'csr_regular'],
  ['csr institutions (new)', 'csr_new'],
]);

export function normalizeDonorTypeLabel(raw: string | null | undefined): DonorTypeKey | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const lower = canonicalizeDonorTypeText(trimmed);
  if (LEGACY_KEY_MAP[lower]) return LEGACY_KEY_MAP[lower];
  const direct = LABEL_TO_KEY.get(lower);
  if (direct) return direct;

  // Fuzzy CSR / Institutions variants from Excel
  if (lower.includes('csr')) {
    if (lower.includes('new')) return 'csr_new';
    return 'csr_regular';
  }
  if (lower.includes('corpus')) return 'corpus';
  if (lower.includes('monthly') && lower.includes('regular')) return 'regular_monthly';
  if (lower.includes('annual') && lower.includes('regular')) return 'regular_annual';
  if (lower.includes('new donor') || lower === 'new') return 'new_donor';

  return null;
}

export function frequencyForDonorType(key: DonorTypeKey): 'MONTHLY' | 'ANNUAL' | 'ONE_TIME' {
  return DONOR_TYPE_OPTIONS.find((o) => o.key === key)?.frequency || 'ONE_TIME';
}

export const DONOR_TITLE_OPTIONS = ['Mr', 'Mrs', 'Ms', 'M.S'] as const;
export type DonorTitle = (typeof DONOR_TITLE_OPTIONS)[number];

export function formatDonorSalutationTitle(title?: string | null): string {
  const raw = String(title || '').trim();
  if (!raw) return '';
  const compact = raw.replace(/\./g, '').trim();
  if (compact === 'Mr' || compact === 'Mrs' || compact === 'Ms') return `${compact}.`;
  if (compact.toUpperCase() === 'MS' || /^m\.?s\.?$/i.test(raw)) return 'M.S.';
  return '';
}
