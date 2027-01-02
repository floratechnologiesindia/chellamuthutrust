import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import { env } from '../config/env.js';
import type { ThanksLetterTextData } from './generateThanksLetterText.js';
import {
  formatLetterDate,
  letterAcknowledgementSentence,
  letterPartialSentence,
} from './generateThanksLetterText.js';

const NAVY = rgb(26 / 255, 35 / 255, 126 / 255);
const BODY = rgb(0.13, 0.13, 0.13);
const MUTED = rgb(0.35, 0.35, 0.35);
const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN_X = 54;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

function toWinAnsi(text: string): string {
  return text
    .replace(/₹/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, '');
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = toWinAnsi(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function drawCentered(
  page: PDFPage,
  text: string,
  y: number,
  font: PDFFont,
  size: number,
  color = NAVY,
) {
  const safe = toWinAnsi(text);
  const width = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, {
    x: (PAGE_WIDTH - width) / 2,
    y,
    size,
    font,
    color,
  });
}

/** Designed one-page thank-you letter matching the HTML layout (Times, navy header, 80G footer). */
export async function buildThanksLetterPdfBuffer(data: ThanksLetterTextData): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const times = await pdf.embedFont(StandardFonts.TimesRoman);
  const timesBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const timesItalic = await pdf.embedFont(StandardFonts.TimesRomanItalic);

  const letterDate = formatLetterDate(data.letterDate || new Date());
  const refNo = data.referenceNumber || '';
  const acknowledgement = letterAcknowledgementSentence(data).replace(/₹/g, 'Rs. ');
  const partial = letterPartialSentence(data)?.replace(/₹/g, 'Rs. ') || null;

  let y = PAGE_HEIGHT - 64;

  drawCentered(page, 'M.S. CHELLAMUTHU TRUST & RESEARCH FOUNDATION', y, timesBold, 16, NAVY);
  y -= 16;
  drawCentered(page, 'Regn.No.400/1992', y, times, 9, NAVY);
  y -= 14;
  drawCentered(page, 'Promoting Mental Health – Rebuilding Lives', y, timesItalic, 11, NAVY);

  y -= 16;
  page.drawLine({
    start: { x: MARGIN_X, y },
    end: { x: PAGE_WIDTH - MARGIN_X, y },
    thickness: 1.5,
    color: NAVY,
  });

  y -= 22;
  if (refNo) {
    page.drawText(toWinAnsi(`Ref No: ${refNo}`), { x: MARGIN_X, y, size: 11, font: timesBold, color: BODY });
  }
  const dateLabel = toWinAnsi(`Date: ${letterDate}`);
  page.drawText(dateLabel, {
    x: PAGE_WIDTH - MARGIN_X - times.widthOfTextAtSize(dateLabel, 11),
    y,
    size: 11,
    font: times,
    color: BODY,
  });

  y -= 28;
  page.drawText(toWinAnsi((() => {
    const raw = String(data.title || '').trim();
    const compact = raw.replace(/\./g, '').trim();
    let t = '';
    if (compact === 'Mr' || compact === 'Mrs' || compact === 'Ms') t = `${compact}. `;
    else if (compact.toUpperCase() === 'MS' || /^m\.?s\.?$/i.test(raw)) t = 'M.S. ';
    return `Dear ${t}${data.donorName},`;
  })()), {
    x: MARGIN_X,
    y,
    size: 12,
    font: times,
    color: BODY,
  });

  const show80g = !data.isInKind && Number(data.amount || 0) > 0;
  const paragraphs = [
    'Warm greetings from M.S. Chellamuthu Trust & Research Foundation!',
    acknowledgement,
    ...(partial ? [partial] : []),
    'Your kind contribution will go a long way in supporting the welfare and rehabilitation of the mentally challenged individuals under our care. Your generosity is deeply valued and makes a meaningful difference in their lives.',
    ...(show80g
      ? ['The donation is eligible for tax exemption under Section 80G(5) of the Income Tax Act, 1961.']
      : []),
    'We look forward to your continued support and patronage.',
    'With warm regards,',
  ];

  for (const paragraph of paragraphs) {
    y -= 16;
    const subLines = paragraph.split(/\r?\n/);
    for (const sub of subLines) {
      const lines = wrapText(sub, times, 11, CONTENT_WIDTH);
      for (const line of lines) {
        page.drawText(line, { x: MARGIN_X, y, size: 11, font: times, color: BODY });
        y -= 15;
      }
    }
  }

  y -= 18;
  page.drawText(toWinAnsi('Mrs. R. Rajkumari'), { x: MARGIN_X, y, size: 12, font: timesBold, color: BODY });
  y -= 14;
  page.drawText(toWinAnsi('Executive Director'), { x: MARGIN_X, y, size: 11, font: times, color: MUTED });
  y -= 14;
  page.drawText(toWinAnsi('M.S. Chellamuthu Trust & Research Foundation'), {
    x: MARGIN_X,
    y,
    size: 11,
    font: times,
    color: MUTED,
  });

  y -= 24;
  page.drawLine({
    start: { x: MARGIN_X, y },
    end: { x: PAGE_WIDTH - MARGIN_X, y },
    thickness: 0.6,
    color: rgb(0.8, 0.8, 0.8),
  });

  y -= 16;
  const footer = [
    'No.5, Ramasubramanian Nagar, K.Pudur, Madurai – 625 007',
    'Ph: 0452-2530851 | Email: publicrelations@msctrust.org',
    'www.msctrust.org',
    show80g
      ? 'Exempt u/s 80G(5) of Income Tax Act, 1961 | PAN: AAATM1310P'
      : 'PAN: AAATM1310P',
  ];
  footer.forEach((line, index) => {
    drawCentered(page, line, y, index === 3 ? timesItalic : times, 9, index === 3 ? NAVY : MUTED);
    y -= 12;
  });

  const bytes = await pdf.save();
  return Buffer.from(bytes);
}

export async function saveThanksLetterPdf(
  data: ThanksLetterTextData,
  options?: { filenamePrefix?: string },
): Promise<{ filePath: string; publicUrl: string; filename: string; buffer: Buffer }> {
  const dir = path.join(env.uploadDir, 'thank-you');
  await fs.mkdir(dir, { recursive: true });

  const safeName = (data.donorName || 'Donor').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40);
  const filename = `${options?.filenamePrefix || 'ThankYou'}_${safeName}_${randomUUID().slice(0, 8)}.pdf`;
  const filePath = path.join(dir, filename);
  const buffer = await buildThanksLetterPdfBuffer(data);
  await fs.writeFile(filePath, buffer);

  const base = env.publicUploadUrl.replace(/\/$/, '');
  const publicUrl = `${base}/thank-you/${filename}`;
  return { filePath, publicUrl, filename, buffer };
}
