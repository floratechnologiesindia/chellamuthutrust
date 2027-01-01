import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const VALID_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

interface GoogleJwk extends crypto.JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface GoogleIdTokenPayload {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  picture?: string;
  aud: string;
  iss: string;
  exp: number;
}

let cachedKeys: GoogleJwk[] = [];
let cacheExpiresAt = 0;

async function fetchGoogleKeys(forceRefresh = false): Promise<GoogleJwk[]> {
  if (!forceRefresh && cachedKeys.length > 0 && Date.now() < cacheExpiresAt) {
    return cachedKeys;
  }

  const response = await fetch(GOOGLE_JWKS_URL);
  if (!response.ok) {
    throw new AppError('Could not verify Google sign-in right now. Please try again.', 502);
  }

  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSeconds = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 86400) : 3600;

  const body = (await response.json()) as { keys?: GoogleJwk[] };
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw new AppError('Invalid Google signing keys response', 502);
  }

  cachedKeys = body.keys;
  cacheExpiresAt = Date.now() + maxAgeSeconds * 1000;
  return cachedKeys;
}

export async function verifyGoogleIdToken(credential: string): Promise<{
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}> {
  if (!env.googleClientId) {
    throw new AppError('Google sign-in is not configured on this server', 503);
  }

  const trimmed = credential?.trim();
  if (!trimmed) {
    throw new AppError('Missing Google credential token', 400);
  }

  const decoded = jwt.decode(trimmed, { complete: true });
  const kid = decoded && typeof decoded === 'object' ? decoded.header?.kid : undefined;
  if (!kid) {
    throw new AppError('Invalid Google credential', 401);
  }

  let keys = await fetchGoogleKeys(false);
  let jwk = keys.find((k) => k.kid === kid);
  if (!jwk) {
    keys = await fetchGoogleKeys(true);
    jwk = keys.find((k) => k.kid === kid);
  }
  if (!jwk) {
    throw new AppError('Unable to verify Google token signature', 401);
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });

  let payload: GoogleIdTokenPayload;
  try {
    payload = jwt.verify(trimmed, publicKey, {
      algorithms: ['RS256'],
      audience: env.googleClientId,
    }) as GoogleIdTokenPayload;
  } catch {
    throw new AppError('Google sign-in token is invalid or expired. Please try again.', 401);
  }

  if (!VALID_ISSUERS.has(payload.iss)) {
    throw new AppError('Invalid Google token issuer', 401);
  }
  if (!payload.sub || !payload.email) {
    throw new AppError('Google account did not provide an email address', 400);
  }
  if (payload.email_verified !== true) {
    throw new AppError('Your Google email address must be verified to sign in', 403);
  }

  return {
    sub: payload.sub,
    email: payload.email.toLowerCase().trim(),
    name: payload.name?.trim() || undefined,
    picture: payload.picture?.trim() || undefined,
  };
}
