export interface ThanksLetterData {
  donorName: string;
  title?: string | null;
  amount: number;
  paymentMode?: string;
  paymentDate?: string;
  referenceNumber?: string;
  description?: string;
  homeName?: string;
  letterDate?: string | Date;
  isPartial?: boolean;
  balanceRemaining?: number;
  isInKind?: boolean;
}

function formatDateForLetter(date: string | Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(date));
}

function formatCurrencyForLetter(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function towards(data: ThanksLetterData): string {
  const purpose = data.description?.trim() || 'our cause';
  if (data.homeName?.trim() && !purpose.toLowerCase().includes(data.homeName.trim().toLowerCase())) {
    return `${purpose} at ${data.homeName.trim()}`;
  }
  return purpose;
}

function acknowledgement(data: ThanksLetterData): string {
  const paymentDate = data.paymentDate ? formatDateForLetter(data.paymentDate) : formatDateForLetter(new Date());
  const purpose = towards(data);
  if (data.isInKind) {
    if (data.amount > 0) {
      return `We sincerely acknowledge and thank you for your generous in-kind donation of ${formatCurrencyForLetter(data.amount)} on ${paymentDate} towards ${purpose}.`;
    }
    return `We sincerely acknowledge and thank you for your generous in-kind donation on ${paymentDate} towards ${purpose}.`;
  }
  const paymentMode = data.paymentMode || 'Online';
  return `We sincerely acknowledge and thank you for your generous donation of ${formatCurrencyForLetter(data.amount)} made via ${paymentMode} on ${paymentDate}${data.referenceNumber ? ` (Ref: ${data.referenceNumber})` : ''} towards ${purpose}.`;
}

function partialSentence(data: ThanksLetterData): string | null {
  if (!data.isPartial) return null;
  const balance = Number(data.balanceRemaining || 0);
  if (balance > 0) return `This is a part payment. Balance remaining: ${formatCurrencyForLetter(balance)}.`;
  return 'This is a part payment towards the full sponsorship amount.';
}

export function generateThanksLetterHtml(data: ThanksLetterData): string {
  const today = formatDateForLetter(data.letterDate || new Date());
  const refNo = data.referenceNumber || '';
  const ack = acknowledgement(data);
  const partial = partialSentence(data);

  return `
    <div style="font-family: 'Times New Roman', Georgia, serif; max-width: 700px; margin: 0 auto; padding: 30px 40px; color: #222; background: #fff;">
      <div style="text-align: center; margin-bottom: 10px;">
        <h1 style="font-size: 22px; font-weight: bold; color: #1a237e; letter-spacing: 1px; margin: 0;">
          M.S. CHELLAMUTHU TRUST &amp; RESEARCH FOUNDATION
        </h1>
        <p style="font-size: 11px; color: #1a237e; margin: 2px 0;">Regn.No.400/1992</p>
        <p style="font-size: 12px; color: #1a237e; font-style: italic; margin: 2px 0;">
          Promoting Mental Health – Rebuilding Lives
        </p>
      </div>
      <hr style="border: none; border-top: 2px solid #1a237e; margin: 10px 0;" />
      <div style="display: flex; justify-content: space-between; margin: 16px 0; font-size: 13px;">
        <div>${refNo ? `<strong>Ref No:</strong> ${refNo}` : ''}</div>
        <div><strong>Date:</strong> ${today}</div>
      </div>
      <p style="font-size: 14px; margin: 20px 0 10px;">
        ${(() => {
          const raw = String(data.title || '').replace(/\./g, '').trim();
          const t = raw === 'Mr' || raw === 'Mrs' || raw === 'Ms' ? `${raw}. ` : '';
          return `Dear ${t}<strong>${data.donorName}</strong>`;
        })()},
      </p>
      <p style="font-size: 14px; line-height: 1.8; margin: 10px 0;">
        Warm greetings from M.S. Chellamuthu Trust &amp; Research Foundation!
      </p>
      <p style="font-size: 14px; line-height: 1.8; margin: 10px 0;">${ack}</p>
      ${partial ? `<p style="font-size: 14px; line-height: 1.8; margin: 10px 0;">${partial}</p>` : ''}
      <p style="font-size: 14px; line-height: 1.8; margin: 10px 0;">
        Your kind contribution will go a long way in supporting the welfare and rehabilitation of
        the mentally challenged individuals under our care. Your generosity is deeply valued and
        makes a meaningful difference in their lives.
      </p>
      <p style="font-size: 14px; line-height: 1.8; margin: 10px 0;">
        The donation is eligible for tax exemption under Section 80G(5) of the Income Tax Act, 1961.
      </p>
      <p style="font-size: 14px; line-height: 1.8; margin: 10px 0;">
        We look forward to your continued support and patronage.
      </p>
      <p style="font-size: 14px; margin: 10px 0;">With warm regards,</p>
      <div style="margin-top: 30px;">
        <p style="font-size: 14px; font-weight: bold; margin: 0;">Mrs. R. Rajkumari</p>
        <p style="font-size: 13px; color: #555; margin: 2px 0;">Executive Director</p>
        <p style="font-size: 13px; color: #555; margin: 2px 0;">M.S. Chellamuthu Trust &amp; Research Foundation</p>
      </div>
      <hr style="border: none; border-top: 1px solid #ccc; margin: 20px 0;" />
      <div style="font-size: 11px; color: #666; text-align: center; line-height: 1.6;">
        <p style="margin: 2px 0;">No.5, Ramasubramanian Nagar, K.Pudur, Madurai – 625 007</p>
        <p style="margin: 2px 0;">Ph: 0452-2530851 | Email: mschellamuthutrust@gmail.com</p>
        <p style="margin: 2px 0;">www.mschellamuthutrust.com</p>
        <p style="margin: 6px 0; font-style: italic; color: #1a237e;">
          Exempted u/s 80G(5) of Income Tax Act, 1961 | PAN: AAATM1310P
        </p>
      </div>
    </div>
  `;
}
