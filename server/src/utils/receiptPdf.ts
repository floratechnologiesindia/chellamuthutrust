import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import { env } from '../config/env.js';

function toWinAnsi(text: string): string {
  return text
    .replace(/₹/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, '');
}

/** Simple MSCTRF-style receipt PDF for WhatsApp document header. */
export async function saveReceiptPdf(params: {
  receiptNumber: string;
  donorName: string;
  amount: number;
  paymentMode?: string;
  paymentDate?: string;
  description?: string;
  homeName?: string;
}): Promise<{ filePath: string; publicUrl: string; filename: string; buffer: Buffer }> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([612, 792]);
  const times = await pdf.embedFont(StandardFonts.TimesRoman);
  const timesBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const navy = rgb(26 / 255, 35 / 255, 126 / 255);

  let y = 740;
  const draw = (text: string, size = 12, bold = false) => {
    page.drawText(toWinAnsi(text), {
      x: 54,
      y,
      size,
      font: bold ? timesBold : times,
      color: navy,
    });
    y -= size + 8;
  };

  draw('M.S. CHELLAMUTHU TRUST & RESEARCH FOUNDATION', 14, true);
  draw('Donation Receipt', 13, true);
  draw(`Receipt No: ${params.receiptNumber}`, 11);
  draw(`Date: ${params.paymentDate || new Date().toISOString().slice(0, 10)}`, 11);
  y -= 8;
  draw(`Received with thanks from: ${params.donorName}`, 12);
  draw(`Amount: Rs. ${Math.round(params.amount).toLocaleString('en-IN')}`, 12, true);
  if (params.paymentMode) draw(`Payment Mode: ${params.paymentMode}`, 11);
  if (params.homeName) draw(`Project: ${params.homeName}`, 11);
  if (params.description) draw(`Towards: ${params.description}`, 11);
  y -= 12;
  draw('Exempt u/s 80G(5) of Income Tax Act, 1961 | PAN: AAATM1310P', 9);

  const bytes = await pdf.save();
  const buffer = Buffer.from(bytes);
  const dir = path.join(env.uploadDir, 'receipts');
  await fs.mkdir(dir, { recursive: true });
  const filename = `Receipt_${params.receiptNumber.replace(/[^a-zA-Z0-9_-]+/g, '_')}_${randomUUID().slice(0, 8)}.pdf`;
  const filePath = path.join(dir, filename);
  await fs.writeFile(filePath, buffer);
  const publicUrl = `${env.publicUploadUrl.replace(/\/$/, '')}/receipts/${filename}`;
  return { filePath, publicUrl, filename, buffer };
}
