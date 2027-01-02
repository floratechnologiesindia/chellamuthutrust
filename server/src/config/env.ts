import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Project root .env (when running `npm run dev:api` from repo root)
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
// server/.env fallback
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const razorpayConfigured = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

export const env = {
  nodeEnv,
  port: parseInt(process.env.PORT || '3001', 10),
  mongodbUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/chellamuthu',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:8080',
  uploadDir: process.env.UPLOAD_DIR || path.resolve(__dirname, '../../uploads'),
  publicUploadUrl: process.env.PUBLIC_UPLOAD_URL || 'http://localhost:3001/uploads',
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  razorpayConfigured,
  gmailUser: process.env.GMAIL_USER || '',
  gmailAppPassword: process.env.GMAIL_APP_PASSWORD || '',
  gmailOAuthClientId: process.env.GMAIL_OAUTH_CLIENT_ID || '',
  gmailOAuthClientSecret: process.env.GMAIL_OAUTH_CLIENT_SECRET || '',
  gmailOAuthRefreshToken: process.env.GMAIL_OAUTH_REFRESH_TOKEN || '',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  watiApiEndpoint: process.env.WATI_API_ENDPOINT || '',
  watiAccessToken: process.env.WATI_ACCESS_TOKEN || '',
  /** AskEva WhatsApp Business API (preferred over WATI when set) */
  askevaToken: process.env.ASKEVA_TOKEN || '',
  askevaBaseUrl:
    process.env.ASKEVA_BASE_URL || 'https://backend.askeva.io/v1/message/send-message',
  askevaOtpTemplate: process.env.ASKEVA_OTP_TEMPLATE || 'otp_login',
  askevaThankYouTemplate: process.env.ASKEVA_THANK_YOU_TEMPLATE || 'thank_you_letter',
  /**
   * AskEva template for food sponsorship payment links (Pay Later / balance).
   * Body params: {{1}} donor name, {{2}} home, {{3}} date, {{4}} amount, {{5}} payment link
   */
  askevaFoodPaymentLinkTemplate:
    process.env.ASKEVA_FOOD_PAYMENT_LINK_TEMPLATE || 'food_payment_link',
  /**
   * AskEva Utility template for food sponsorship acknowledgements.
   * Body params: {{1}} donor name, {{2}} amount, {{3}} purpose (one line, ≤ 1000 chars).
   */
  askevaFoodAckTemplate: process.env.ASKEVA_FOOD_ACK_TEMPLATE || 'food_sponsorship_ack',
  /**
   * AskEva Utility template for post-event food thank-you (after meal is served).
   * Body params: {{1}} donor name, {{2}} meal, {{3}} home/project, {{4}} date
   */
  askevaPostEventThankYouTemplate:
    process.env.ASKEVA_POST_EVENT_THANK_YOU_TEMPLATE || 'food_post_event_thank_you',
  /**
   * AskEva Utility template for notifying assigned social workers of food bookings.
   * Body params: {{1}} worker name, {{2}} home/project, {{3}} donor name, {{4}} slot details, {{5}} booked by
   */
  askevaStaffFoodBookingTemplate:
    process.env.ASKEVA_STAFF_FOOD_BOOKING_TEMPLATE || 'staff_food_booking_notify',
  /**
   * AskEva Utility templates for sharing approved event photos/videos with donors.
   * Body params: {{1}} donor name, {{2}} event/project, {{3}} date, {{4}} public gallery link
   */
  askevaEventMediaPhotoTemplate:
    process.env.ASKEVA_EVENT_MEDIA_PHOTO_TEMPLATE || 'event_media_photo',
  askevaEventMediaLinkTemplate:
    process.env.ASKEVA_EVENT_MEDIA_LINK_TEMPLATE || 'event_media_link',
  /**
   * Set to true once the payment-link template has a 6th body variable {{6}} for the purpose.
   * Leave false while the approved template only has 5 variables.
   */
  askevaFoodPaymentLinkPurpose: process.env.ASKEVA_FOOD_PAYMENT_LINK_PURPOSE === 'true',
  /**
   * Marketing promo: header IMAGE, body {{1}} name {{2}} content, Visit Website button dynamic suffix.
   */
  askevaPromotionTemplate: process.env.ASKEVA_PROMOTION_TEMPLATE || 'donor_promotion',
  askevaTemplateLang: process.env.ASKEVA_TEMPLATE_LANG || 'en',
  /** Base URL for promo CTA Visit Website button (suffix appended). */
  trustWebsiteBaseUrl: (process.env.TRUST_WEBSITE_BASE_URL || 'https://msctrust.org').replace(
    /\/+$/,
    '',
  ),
  showDevOtp: nodeEnv === 'development' || process.env.SHOW_DEV_OTP === 'true',
  /** Enabled in dev, when MANUAL_PAYMENTS=true, or until Razorpay keys are configured */
  manualPaymentsEnabled:
    process.env.MANUAL_PAYMENTS === 'true' ||
    (process.env.MANUAL_PAYMENTS !== 'false' && (nodeEnv === 'development' || !razorpayConfigured)),
};
