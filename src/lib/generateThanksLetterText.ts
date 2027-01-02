export interface ThanksLetterTextData {
  donorName: string;
  title?: string | null;
  amount: number;
  paymentMode?: string;
  paymentDate?: string;
  description?: string;
  homeName?: string;
  referenceNumber?: string;
  isPartial?: boolean;
  balanceRemaining?: number;
  isInKind?: boolean;
}

function letterSalutation(data: Pick<ThanksLetterTextData, 'donorName' | 'title'>): string {
  const name = (data.donorName || 'Donor').trim();
  const raw = String(data.title || '').trim();
  const compact = raw.replace(/\./g, '').trim();
  let title = '';
  if (compact === 'Mr' || compact === 'Mrs' || compact === 'Ms') title = `${compact}.`;
  else if (compact.toUpperCase() === 'MS' || /^m\.?s\.?$/i.test(raw)) title = 'M.S.';
  return title ? `Dear ${title} ${name}` : `Dear ${name}`;
}

function formatDateText(date: string | Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(date));
}

function formatCurrencyText(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function towards(data: Pick<ThanksLetterTextData, 'description' | 'homeName'>): string {
  let purpose = (data.description || '').trim().replace(/^towards\s+/i, '').replace(/\.$/, '');
  if (!purpose) purpose = 'our cause';

  const homeName = data.homeName?.trim();
  if (!homeName) return purpose;

  const lowerPurpose = purpose.toLowerCase();
  const alreadyHasNumberedList = /(?:^|\n)\s*1\)/.test(purpose);
  const homeParts = homeName
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const alreadyMentionsHome =
    alreadyHasNumberedList ||
    lowerPurpose.includes(homeName.toLowerCase()) ||
    (homeParts.length > 0 && homeParts.every((part) => lowerPurpose.includes(part)));

  if (!alreadyMentionsHome) {
    return `${purpose} at ${homeName}`;
  }
  return purpose;
}

export function generateThanksLetterText(data: ThanksLetterTextData): string {
  const today = formatDateText(new Date());
  const paymentDate = data.paymentDate ? formatDateText(data.paymentDate) : today;
  const purpose = towards(data);
  const suffix = purpose.includes('\n') ? `:\n${purpose}` : ` ${purpose}.`;
  const ack = data.isInKind
    ? `Thank you for your generous in-kind donation${data.amount > 0 ? ` of ${formatCurrencyText(data.amount)}` : ''} on ${paymentDate} towards${suffix}`
    : `Thank you for your generous donation of ${formatCurrencyText(data.amount)} made via ${data.paymentMode || 'Online'} on ${paymentDate} towards${suffix}`;
  const partial =
    data.isPartial && Number(data.balanceRemaining || 0) > 0
      ? `\nThis is a part payment. Balance remaining: ${formatCurrencyText(data.balanceRemaining || 0)}.\n`
      : data.isPartial
        ? '\nThis is a part payment towards the full sponsorship amount.\n'
        : '';
  const taxLine = data.isInKind
    ? ''
    : '\nExempt u/s 80G(5) of Income Tax Act, 1961.\n';

  return `--- THANKS LETTER ---
M.S. CHELLAMUTHU TRUST & RESEARCH FOUNDATION
Regn.No.400/1992 | PAN: AAATM1310P

${data.referenceNumber ? `Ref No: ${data.referenceNumber}` : ''}
Date: ${today}

${letterSalutation(data)},

${ack}
${partial}
Your kind contribution supports the welfare and rehabilitation of the mentally challenged individuals under our care.
${taxLine}
With warm regards,
Mrs. R. Rajkumari
Executive Director
M.S. Chellamuthu Trust & Research Foundation
Ph: 0452-2530851 | publicrelations@msctrust.org | www.msctrust.org`;
}
