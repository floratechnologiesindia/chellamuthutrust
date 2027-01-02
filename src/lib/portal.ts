export type Portal = 'donor' | 'app';

const DONOR_PATH_PREFIXES = [
  '/register',
  '/sponsor',
  '/food-calendar',
  '/pay',
  '/privacy',
  '/memories',
  '/dashboard',
  '/donations',
  '/profile',
  '/notifications',
];

function isDonorPath(pathname: string): boolean {
  return DONOR_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function currentHostname(): string {
  return window.location.hostname.toLowerCase();
}

function originForHost(host: string): string {
  const { protocol, port } = window.location;
  const portSuffix = port && port !== '80' && port !== '443' ? `:${port}` : '';
  return `${protocol}//${host}${portSuffix}`;
}

/** Staff hosts: crm.* (canonical) and app.* (legacy). Donor hosts: donor.*. */
export function getPortal(): Portal | null {
  const host = currentHostname();
  if (host.startsWith('donor.')) return 'donor';
  if (host.startsWith('app.') || host.startsWith('crm.')) return 'app';
  return null;
}

function siblingHost(kind: 'donor' | 'staff'): string | null {
  if (typeof window === 'undefined') return null;
  const host = currentHostname();
  const isLocal = host === 'localhost' || host.endsWith('.localhost');

  if (isLocal) {
    return kind === 'donor' ? 'donor.localhost' : 'app.localhost';
  }
  if (host === 'msctrustcrm.com' || host.endsWith('.msctrustcrm.com')) {
    return kind === 'donor' ? 'donor.msctrustcrm.com' : 'app.msctrustcrm.com';
  }
  if (host === 'msctrust.org' || host.endsWith('.msctrust.org')) {
    return kind === 'donor' ? 'donor.msctrust.org' : 'crm.msctrust.org';
  }
  return null;
}

function resolvePortalUrl(kind: 'donor' | 'staff'): string {
  const sibling = siblingHost(kind);
  if (sibling) return originForHost(sibling);
  if (kind === 'donor') {
    return import.meta.env.VITE_DONOR_PORTAL_URL || 'https://donor.msctrust.org';
  }
  return import.meta.env.VITE_APP_PORTAL_URL || 'https://crm.msctrust.org';
}

export const WEBSITE_URL = import.meta.env.VITE_WEBSITE_URL || 'https://msctrust.org';
export const DONOR_PORTAL_URL = resolvePortalUrl('donor');
export const APP_PORTAL_URL = resolvePortalUrl('staff');

export function isDonorPortal() {
  return getPortal() === 'donor';
}

export function isAppPortal() {
  return getPortal() === 'app';
}

/** Donor or staff CRM — both use MSC brand (msctrust.org) styling. */
export function isMscBrandedPortal() {
  const portal = getPortal();
  return portal === 'donor' || portal === 'app';
}

export function getLoginPath() {
  return '/';
}

export function getDonorDashboardPath() {
  return '/?tab=account';
}

/** Canonical portal URL when accessed without a subdomain (e.g. plain localhost:8080). */
export function getCanonicalPortalUrl(): string {
  const { pathname, search, hash } = window.location;
  const base = isDonorPath(pathname) ? DONOR_PORTAL_URL : APP_PORTAL_URL;
  return `${base}${pathname}${search}${hash}`;
}
