import { env } from '../config/env.js';

function clientUrls(): string[] {
  return env.clientUrl
    .split(',')
    .map((url) => url.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function donorPortalBaseUrl(): string {
  const urls = clientUrls();
  return (
    urls.find((url) => /\/\/donor\.msctrust\.org$/i.test(url)) ||
    urls.find((url) => /\/\/donor\./i.test(url)) ||
    'https://donor.msctrust.org'
  );
}

export function staffPortalBaseUrl(): string {
  const urls = clientUrls();
  return (
    urls.find((url) => /\/\/crm\.msctrust\.org$/i.test(url)) ||
    urls.find((url) => /\/\/app\./i.test(url)) ||
    'https://crm.msctrust.org'
  );
}

export const PRODUCTION_PORTAL_ORIGINS = [
  'https://crm.msctrust.org',
  'https://donor.msctrust.org',
  'https://app.msctrustcrm.com',
  'https://donor.msctrustcrm.com',
];
