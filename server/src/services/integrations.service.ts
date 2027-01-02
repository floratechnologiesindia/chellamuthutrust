import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { toWhatsAppParam } from '../utils/foodPurpose.js';

let cachedGmailAccessToken: string | null = null;
let cachedGmailTokenExpiresAt = 0;

function isGmailOAuthConfigured(): boolean {
  return Boolean(
    env.gmailOAuthClientId &&
      env.gmailOAuthClientSecret &&
      env.gmailOAuthRefreshToken,
  );
}

export function isEmailConfigured(): boolean {
  return isGmailOAuthConfigured() || Boolean(env.gmailUser && env.gmailAppPassword);
}

async function getGmailAccessToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedGmailAccessToken && Date.now() < cachedGmailTokenExpiresAt) {
    return cachedGmailAccessToken;
  }

  const body = new URLSearchParams({
    client_id: env.gmailOAuthClientId,
    client_secret: env.gmailOAuthClientSecret,
    refresh_token: env.gmailOAuthRefreshToken,
    grant_type: 'refresh_token',
  });

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (!response.ok || !data.access_token) {
    const detail = data.error_description || data.error || `HTTP ${response.status}`;
    throw new AppError(`Gmail OAuth token refresh failed: ${detail}`, 502);
  }

  cachedGmailAccessToken = data.access_token;
  const ttlMs = Math.max((Number(data.expires_in) || 3600) - 60, 60) * 1000;
  cachedGmailTokenExpiresAt = Date.now() + ttlMs;
  return cachedGmailAccessToken;
}

async function sendViaGmailApi(mailOptions: {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>;
}) {
  const mimeComposer = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    newline: 'windows',
  });
  const compiled = await mimeComposer.sendMail(mailOptions);
  const rawBuffer = Buffer.isBuffer(compiled.message)
    ? compiled.message
    : Buffer.from(String(compiled.message), 'utf8');
  const raw = rawBuffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const postMessage = async (token: string) =>
    fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });

  let token = await getGmailAccessToken(false);
  let response = await postMessage(token);
  if (response.status === 401) {
    token = await getGmailAccessToken(true);
    response = await postMessage(token);
  }

  if (!response.ok) {
    const errText = await response.text();
    throw new AppError(`Gmail API send failed (${response.status}): ${errText}`, 502);
  }
  return { success: true };
}

function getTransporter() {
  if (!env.gmailUser || !env.gmailAppPassword) return null;
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: env.gmailUser, pass: env.gmailAppPassword },
  });
}

export async function sendDonorEmail(
  to: string,
  subject: string,
  html: string,
  text?: string,
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>,
) {
  const fromAddress = env.gmailUser || 'publicrelations@msctrust.org';
  const mailOptions = {
    from: `MS Chellamuthu Trust <${fromAddress}>`,
    to,
    subject,
    html,
    text: text || html.replace(/<[^>]+>/g, ''),
    attachments,
  };

  if (isGmailOAuthConfigured()) {
    return sendViaGmailApi(mailOptions);
  }

  const transporter = getTransporter();
  if (!transporter) throw new AppError('Email service not configured', 500);
  await transporter.sendMail(mailOptions);
  return { success: true };
}

function cleanWhatsAppPhone(phone: string): string {
  let digits = phone.replace(/[^0-9]/g, '');
  // Donor OTP storage uses 10-digit Indian numbers; WhatsApp needs country code.
  if (digits.length === 10) digits = `91${digits}`;
  return digits;
}

function extractOtpCode(message: string): string | null {
  const match = message.match(/\b(\d{4,8})\b/);
  return match?.[1] ?? null;
}

function isAskEvaOtpTemplate(templateName: string): boolean {
  const configured = (env.askevaOtpTemplate || 'otp_login').toLowerCase();
  return templateName.toLowerCase() === configured || templateName.toLowerCase() === 'otp_login';
}

async function postAskEva(payload: Record<string, unknown>) {
  if (!env.askevaToken) throw new AppError('AskEva WhatsApp is not configured', 500);
  const url = `${env.askevaBaseUrl}?token=${encodeURIComponent(env.askevaToken)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const bodyText = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};
  } catch {
    body = { raw: bodyText };
  }

  if (!response.ok || body.error || body.code) {
    const detail =
      (typeof body.message === 'string' && body.message) ||
      (typeof body.error === 'string' && body.error) ||
      bodyText ||
      `HTTP ${response.status}`;
    throw new AppError(`WhatsApp send failed: ${detail}`, 500);
  }

  return {
    success: true,
    provider: 'askeva' as const,
    message_id: (body.messages as { id?: string }[] | undefined)?.[0]?.id,
    raw: body,
  };
}

async function sendAskEvaOtp(phone: string, otp: string, templateName: string) {
  return postAskEva({
    to: cleanWhatsAppPhone(phone),
    type: 'template',
    template: {
      name: templateName || env.askevaOtpTemplate,
      language: {
        policy: 'deterministic',
        code: env.askevaTemplateLang,
      },
      components: [
        {
          type: 'body',
          parameters: [{ type: 'text', text: otp }],
        },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: otp }],
        },
      ],
    },
  });
}

export async function sendAskEvaThankYouLetter(params: {
  phone: string;
  donorName: string;
  reference: string;
  pdfUrl: string;
  filename?: string;
  templateName?: string;
}) {
  const templateName = params.templateName || env.askevaThankYouTemplate || 'thank_you_letter';
  const filename = params.filename || 'ThankYou_Letter.pdf';
  const donorName = (params.donorName || 'Donor').slice(0, 60);
  const reference = (params.reference || 'Thank-you letter').slice(0, 60);

  return postAskEva({
    to: cleanWhatsAppPhone(params.phone),
    type: 'template',
    template: {
      name: templateName,
      language: {
        policy: 'deterministic',
        code: env.askevaTemplateLang,
      },
      components: [
        {
          type: 'header',
          parameters: [
            {
              type: 'document',
              document: {
                link: params.pdfUrl,
                filename,
              },
            },
          ],
        },
        {
          type: 'body',
          parameters: [
            { type: 'text', text: donorName },
            { type: 'text', text: reference },
          ],
        },
      ],
    },
  });
}

/**
 * AskEva template body (register in AskEva / Meta as `food_payment_link` or ASKEVA_FOOD_PAYMENT_LINK_TEMPLATE):
 *
 * Dear {{1}},
 *
 * Thank you for your food sponsorship with M.S. Chellamuthu Trust.
 *
 * Home: {{2}}
 * Date: {{3}}
 * Amount: ₹{{4}}
 *
 * Please complete payment here:
 * {{5}}
 *
 * Thank you for your support.
 *
 * With ASKEVA_FOOD_PAYMENT_LINK_PURPOSE=true the template must also have {{6}} for the purpose,
 * e.g. a line "Purpose: {{6}}" between Amount and the payment link.
 */
export async function sendAskEvaFoodPaymentLink(params: {
  phone: string;
  donorName: string;
  homeName: string;
  date: string;
  amount: number;
  paymentLink: string;
  purpose?: string;
  templateName?: string;
}) {
  const templateName =
    params.templateName || env.askevaFoodPaymentLinkTemplate || 'food_payment_link';
  const donorName = (params.donorName || 'Donor').slice(0, 60);
  const homeName = (params.homeName || 'Project').slice(0, 60);
  const date = (params.date || '').slice(0, 40);
  const amount = Math.round(params.amount).toLocaleString('en-IN').slice(0, 20);
  const paymentLink = (params.paymentLink || '').slice(0, 2000);

  return postAskEva({
    to: cleanWhatsAppPhone(params.phone),
    type: 'template',
    template: {
      name: templateName,
      language: {
        policy: 'deterministic',
        code: env.askevaTemplateLang,
      },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: donorName },
            { type: 'text', text: homeName },
            { type: 'text', text: date },
            { type: 'text', text: amount },
            { type: 'text', text: paymentLink },
            ...(env.askevaFoodPaymentLinkPurpose
              ? [{ type: 'text', text: toWhatsAppParam(params.purpose || 'Food sponsorship') }]
              : []),
          ],
        },
      ],
    },
  });
}

/**
 * AskEva Utility template (register as `food_sponsorship_ack` or ASKEVA_FOOD_ACK_TEMPLATE):
 *
 * Dear {{1}},
 *
 * Greetings from M.S. Chellamuthu Trust and Research Foundation!
 *
 * Thank you for registering your food sponsorship with us. We are grateful for your generous contribution of ₹{{2}}.
 *
 * Purpose: {{3}}
 *
 * Your kindness will help us serve those in need with dignity and care.
 *
 * With gratitude,
 * M.S. Chellamuthu Trust and Research Foundation
 *
 * {{3}} is one line (no line breaks allowed in parameters) and capped at 1000 characters.
 */
export async function sendAskEvaFoodAcknowledgement(params: {
  phone: string;
  donorName: string;
  amount: number;
  purpose: string;
  templateName?: string;
}) {
  const templateName = params.templateName || env.askevaFoodAckTemplate || 'food_sponsorship_ack';
  return postAskEva({
    to: cleanWhatsAppPhone(params.phone),
    type: 'template',
    template: {
      name: templateName,
      language: {
        policy: 'deterministic',
        code: env.askevaTemplateLang,
      },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: toWhatsAppParam(params.donorName || 'Donor', 60) },
            { type: 'text', text: Math.round(params.amount || 0).toLocaleString('en-IN') },
            { type: 'text', text: toWhatsAppParam(params.purpose || 'Food sponsorship') },
          ],
        },
      ],
    },
  });
}

/**
 * AskEva Utility template `food_post_event_thank_you`:
 *   Dear {{1}}, Thank you for sponsoring {{2}} at {{3}} on {{4}}. ...
 */
export async function sendAskEvaPostEventThankYou(params: {
  phone: string;
  donorName: string;
  meal: string;
  homeName: string;
  date: string;
  templateName?: string;
}) {
  const templateName =
    params.templateName || env.askevaPostEventThankYouTemplate || 'food_post_event_thank_you';
  return postAskEva({
    to: cleanWhatsAppPhone(params.phone),
    type: 'template',
    template: {
      name: templateName,
      language: {
        policy: 'deterministic',
        code: env.askevaTemplateLang,
      },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: toWhatsAppParam(params.donorName || 'Donor', 60) },
            { type: 'text', text: toWhatsAppParam(params.meal || 'meal', 60) },
            { type: 'text', text: toWhatsAppParam(params.homeName || 'our project', 80) },
            { type: 'text', text: toWhatsAppParam(params.date || '', 40) },
          ],
        },
      ],
    },
  });
}

/**
 * AskEva Utility template `staff_food_booking_notify`:
 *   Dear {{1}}, A new food sponsorship has been booked at {{2}}.
 *   Donor: {{3}}, Details: {{4}}, Booked by: {{5}}
 */
export async function sendAskEvaStaffFoodBookingNotify(params: {
  phone: string;
  workerName: string;
  homeName: string;
  donorName: string;
  details: string;
  bookedBy: string;
  templateName?: string;
}) {
  const templateName =
    params.templateName || env.askevaStaffFoodBookingTemplate || 'staff_food_booking_notify';
  return postAskEva({
    to: cleanWhatsAppPhone(params.phone),
    type: 'template',
    template: {
      name: templateName,
      language: {
        policy: 'deterministic',
        code: env.askevaTemplateLang,
      },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: toWhatsAppParam(params.workerName || 'Social Worker', 60) },
            { type: 'text', text: toWhatsAppParam(params.homeName || 'your project', 80) },
            { type: 'text', text: toWhatsAppParam(params.donorName || 'Donor', 80) },
            { type: 'text', text: toWhatsAppParam(params.details || 'Food sponsorship', 900) },
            { type: 'text', text: toWhatsAppParam(params.bookedBy || 'CRM', 60) },
          ],
        },
      ],
    },
  });
}

/**
 * AskEva Utility templates for approved event media:
 * - `event_media_photo` (IMAGE header + body {{1}} donor, {{2}} event/home, {{3}} date, {{4}} gallery URL)
 * - `event_media_link`  (TEXT fallback with same 4 body params for video-only / link-only events)
 */
export async function sendAskEvaEventMedia(params: {
  phone: string;
  donorName: string;
  eventLabel: string;
  date: string;
  galleryUrl: string;
  coverPhotoUrl?: string | null;
}) {
  const bodyParams = [
    { type: 'text', text: toWhatsAppParam(params.donorName || 'Donor', 60) },
    { type: 'text', text: toWhatsAppParam(params.eventLabel || 'your sponsorship', 120) },
    { type: 'text', text: toWhatsAppParam(params.date || '', 40) },
    { type: 'text', text: toWhatsAppParam(params.galleryUrl, 500) },
  ];

  const cover = params.coverPhotoUrl?.trim();
  if (cover && /^https?:\/\//i.test(cover)) {
    try {
      return await postAskEva({
        to: cleanWhatsAppPhone(params.phone),
        type: 'template',
        template: {
          name: env.askevaEventMediaPhotoTemplate || 'event_media_photo',
          language: {
            policy: 'deterministic',
            code: env.askevaTemplateLang,
          },
          components: [
            {
              type: 'header',
              parameters: [
                {
                  type: 'image',
                  image: { link: cover },
                },
              ],
            },
            {
              type: 'body',
              parameters: bodyParams,
            },
          ],
        },
      });
    } catch (err) {
      console.warn('[askeva-event-media] photo header template failed, falling back to link template:', err);
    }
  }

  return postAskEva({
    to: cleanWhatsAppPhone(params.phone),
    type: 'template',
    template: {
      name: env.askevaEventMediaLinkTemplate || 'event_media_link',
      language: {
        policy: 'deterministic',
        code: env.askevaTemplateLang,
      },
      components: [
        {
          type: 'body',
          parameters: bodyParams,
        },
      ],
    },
  });
}

/**
 * Resolve optional CRM CTA URL to Meta Visit Website dynamic suffix.
 * Template button must be registered as: `${TRUST_WEBSITE_BASE_URL}/{{1}}`
 */
export function resolvePromotionCtaSuffix(ctaUrl?: string | null): string {
  const base = env.trustWebsiteBaseUrl.replace(/\/+$/, '');
  const raw = (ctaUrl || '').trim();
  if (!raw) return '';

  if (!/^https?:\/\//i.test(raw)) {
    return raw.replace(/^\/+/, '');
  }

  let parsed: URL;
  let baseParsed: URL;
  try {
    parsed = new URL(raw);
    baseParsed = new URL(base.includes('://') ? base : `https://${base}`);
  } catch {
    throw new AppError('Invalid CTA URL', 400);
  }

  const host = (h: string) => h.replace(/^www\./i, '').toLowerCase();
  if (host(parsed.hostname) !== host(baseParsed.hostname)) {
    throw new AppError(`CTA URL must be on ${baseParsed.hostname}`, 400);
  }

  const path = `${parsed.pathname || '/'}${parsed.search || ''}${parsed.hash || ''}`;
  return path.replace(/^\/+/, '');
}

/**
 * AskEva Marketing template `donor_promotion` (or ASKEVA_PROMOTION_TEMPLATE):
 *
 * Header: IMAGE (dynamic)
 * Body:
 *   Dear {{1}},
 *
 *   {{2}}
 * Button: Visit website → https://<trust-domain>/{{1}} (dynamic suffix)
 */
export async function sendAskEvaPromotion(params: {
  phone: string;
  donorName: string;
  content: string;
  imageUrl: string;
  ctaSuffix?: string;
  templateName?: string;
}) {
  const templateName =
    params.templateName || env.askevaPromotionTemplate || 'donor_promotion';
  const donorName = (params.donorName || 'Donor').slice(0, 60);
  const content = (params.content || '').trim().slice(0, 1024);
  const imageUrl = (params.imageUrl || '').trim();
  const ctaSuffix = (params.ctaSuffix || '').slice(0, 200);

  if (!imageUrl) throw new AppError('Promotion image URL is required', 400);
  if (!content) throw new AppError('Promotion content is required', 400);

  return postAskEva({
    to: cleanWhatsAppPhone(params.phone),
    type: 'template',
    template: {
      name: templateName,
      language: {
        policy: 'deterministic',
        code: env.askevaTemplateLang,
      },
      components: [
        {
          type: 'header',
          parameters: [
            {
              type: 'image',
              image: { link: imageUrl },
            },
          ],
        },
        {
          type: 'body',
          parameters: [
            { type: 'text', text: donorName },
            { type: 'text', text: content },
          ],
        },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: ctaSuffix }],
        },
      ],
    },
  });
}

async function sendWatiWhatsApp(phone: string, message: string, templateName: string) {
  if (!env.watiApiEndpoint || !env.watiAccessToken) {
    throw new AppError('WhatsApp service not configured', 500);
  }
  const cleanPhone = cleanWhatsAppPhone(phone);
  const response = await fetch(
    `${env.watiApiEndpoint}/api/v1/sendTemplateMessage?whatsappNumber=${cleanPhone}`,
    {
      method: 'POST',
      headers: { Authorization: env.watiAccessToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        template_name: templateName,
        broadcast_name: 'chellamuthu',
        parameters: [{ name: 'message', value: message }],
      }),
    },
  );
  if (!response.ok) {
    const err = await response.text();
    throw new AppError(`WhatsApp send failed: ${err}`, 500);
  }
  return { success: true, provider: 'wati' as const };
}

/**
 * Send WhatsApp via AskEva (OTP) or legacy WATI.
 * Thank-you PDFs use sendAskEvaThankYouLetter().
 */
export async function sendWhatsApp(phone: string, message: string, templateName = 'new_template') {
  if (env.askevaToken && isAskEvaOtpTemplate(templateName)) {
    const otp = extractOtpCode(message);
    if (!otp) {
      throw new AppError('AskEva OTP template requires a numeric OTP code in the message', 500);
    }
    return sendAskEvaOtp(phone, otp, env.askevaOtpTemplate || templateName);
  }

  if (env.askevaToken && !env.watiAccessToken) {
    throw new AppError(
      `AskEva template "${templateName}" is not configured for free-text send. Use the thank-you PDF flow or configure WATI fallback.`,
      501,
    );
  }

  return sendWatiWhatsApp(phone, message, templateName);
}

export async function listWatiTemplates() {
  if (!env.watiApiEndpoint || !env.watiAccessToken) return [];
  const response = await fetch(`${env.watiApiEndpoint}/api/v1/getMessageTemplates`, {
    headers: { Authorization: env.watiAccessToken },
  });
  if (!response.ok) return [];
  return response.json();
}
