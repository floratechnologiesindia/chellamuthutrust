/** Donor Type — stored in user.donor_category (category UI removed). */

export const DONOR_TYPE_OPTIONS = [
  { key: 'regular_annual', label: 'Regular Donor (Annual)', frequency: 'ANNUAL' as const },
  { key: 'regular_monthly', label: 'Monthly Regular Donor', frequency: 'MONTHLY' as const },
  { key: 'new_donor', label: 'New Donor', frequency: 'ONE_TIME' as const },
  { key: 'csr_regular', label: 'CSR / Institutions (Regular)', frequency: 'ANNUAL' as const },
  { key: 'csr_new', label: 'CSR / Institutions (New)', frequency: 'ONE_TIME' as const },
  { key: 'corpus', label: 'Corpus', frequency: 'ONE_TIME' as const },
] as const;

export type DonorTypeKey = (typeof DONOR_TYPE_OPTIONS)[number]['key'];

const LEGACY_KEY_MAP: Record<string, DonorTypeKey> = {
  monthly: 'regular_monthly',
  yearly: 'regular_annual',
  public: 'new_donor',
  csr: 'csr_regular',
};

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
  ['regular donor (annual)', 'regular_annual'],
  ['monthly regular donor', 'regular_monthly'],
  ['new donor', 'new_donor'],
  ['csr/institutions (regular)', 'csr_regular'],
  ['csr/institutions (new)', 'csr_new'],
  ['csr/institutions', 'csr_regular'],
  ['csr institutions (regular)', 'csr_regular'],
  ['csr institutions (new)', 'csr_new'],
  ['corpus', 'corpus'],
  ['monthly donor', 'regular_monthly'],
  ['yearly donor', 'regular_annual'],
  ['public donor', 'new_donor'],
  ['csr', 'csr_regular'],
]);

export function normalizeDonorTypeLabel(raw: string | null | undefined): DonorTypeKey | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const lower = canonicalizeDonorTypeText(trimmed);
  if (LEGACY_KEY_MAP[lower]) return LEGACY_KEY_MAP[lower];
  const direct = LABEL_TO_KEY.get(lower);
  if (direct) return direct;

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

export function donorTypeLabel(key: string | null | undefined): string {
  if (!key) return '—';
  const normalized = normalizeDonorTypeLabel(key) || key;
  return DONOR_TYPE_OPTIONS.find((o) => o.key === normalized)?.label || key;
}

export function frequencyForDonorType(key: DonorTypeKey): 'MONTHLY' | 'ANNUAL' | 'ONE_TIME' {
  return DONOR_TYPE_OPTIONS.find((o) => o.key === key)?.frequency || 'ONE_TIME';
}

export const DONOR_TITLE_OPTIONS = ['Mr', 'Mrs', 'Ms', 'M.S'] as const;
export type DonorTitle = (typeof DONOR_TITLE_OPTIONS)[number];

/** Format title for letter/WhatsApp salutation (Mr. / Mrs. / Ms. / M.S.). */
export function formatDonorSalutationTitle(title?: string | null): string {
  const raw = String(title || '').trim();
  if (!raw) return '';
  const compact = raw.replace(/\./g, '').trim();
  if (compact === 'Mr' || compact === 'Mrs' || compact === 'Ms') return `${compact}.`;
  if (compact.toUpperCase() === 'MS' || /^m\.?s\.?$/i.test(raw)) return 'M.S.';
  return '';
}
