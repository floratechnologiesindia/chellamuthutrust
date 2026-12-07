export interface ThanksLetterTextData {
  donorName: string;
  /** Mr | Mrs | Ms — only the selected title is used in the salutation */
  title?: string | null;
  amount: number;
  paymentMode?: string;
  paymentDate?: string;
  description?: string;
  homeName?: string;
  /** Stable letter reference, e.g. TY-2026-000142 */
  referenceNumber?: string;
  letterDate?: string | Date;
  isPartial?: boolean;
  balanceRemaining?: number;
  isInKind?: boolean;
}

export function letterSalutation(data: Pick<ThanksLetterTextData, 'donorName' | 'title'>): string {
  const name = (data.donorName || 'Donor').trim();
  const raw = String(data.title || '').trim();
  const compact = raw.replace(/\./g, '').trim();
  let title = '';
  if (compact === 'Mr' || compact === 'Mrs' || compact === 'Ms') title = `${compact}.`;
  else if (compact.toUpperCase() === 'MS' || /^m\.?s\.?$/i.test(raw)) title = 'M.S.';
  return title ? `Dear ${title} ${name}` : `Dear ${name}`;
}

export function formatLetterDate(date: string | Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(date));
}

export function formatLetterCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatLetterCurrencyPlain(amount: number): string {
  return `Rs. ${Math.round(amount).toLocaleString('en-IN')}`;
}

export function letterTowards(data: Pick<ThanksLetterTextData, 'description' | 'homeName'>): string {
  const purpose = data.description?.trim() || 'our cause';
  if (data.homeName?.trim() && !purpose.toLowerCase().includes(data.homeName.trim().toLowerCase())) {
    return `${purpose} at ${data.homeName.trim()}`;
  }
  return purpose;
}

export function letterAcknowledgementSentence(data: ThanksLetterTextData): string {
  const paymentDate = data.paymentDate ? formatLetterDate(data.paymentDate) : formatLetterDate(new Date());
  const towards = letterTowards(data);

  if (data.isInKind) {
    if (data.amount > 0) {
      return `We sincerely acknowledge and thank you for your generous in-kind donation of ${formatLetterCurrency(data.amount)} on ${paymentDate} towards ${towards}.`;
    }
    return `We sincerely acknowledge and thank you for your generous in-kind donation on ${paymentDate} towards ${towards}.`;
  }

  const paymentMode = data.paymentMode || 'Online';
  return `We sincerely acknowledge and thank you for your generous donation of ${formatLetterCurrency(data.amount)} made via ${paymentMode} on ${paymentDate} towards ${towards}.`;
}

export function letterPartialSentence(data: ThanksLetterTextData): string | null {
  if (!data.isPartial) return null;
  const balance = Number(data.balanceRemaining || 0);
  if (balance > 0) {
    return `This is a part payment. Balance remaining: ${formatLetterCurrency(balance)}.`;
  }
  return 'This is a part payment towards the full sponsorship amount.';
}

export function generateThanksLetterText(data: ThanksLetterTextData): string {
  const today = formatLetterDate(data.letterDate || new Date());
  const refNo = data.referenceNumber || '';
  const partial = letterPartialSentence(data);

  return `M.S. CHELLAMUTHU TRUST & RESEARCH FOUNDATION
Regn.No.400/1992 | PAN: AAATM1310P

${refNo ? `Ref No: ${refNo}` : ''}
Date: ${today}

${letterSalutation(data)},

Warm greetings from M.S. Chellamuthu Trust & Research Foundation!

${letterAcknowledgementSentence(data)}
${partial ? `\n${partial}\n` : ''}
Your kind contribution will go a long way in supporting the welfare and rehabilitation of the mentally challenged individuals under our care. Your generosity is deeply valued and makes a meaningful difference in their lives.

The donation is eligible for tax exemption under Section 80G(5) of the Income Tax Act, 1961.

We look forward to your continued support and patronage.

With warm regards,
Mrs. R. Rajkumari
Executive Director
M.S. Chellamuthu Trust & Research Foundation
Ph: 0452-2530851 | mschellamuthutrust@gmail.com`;
}
