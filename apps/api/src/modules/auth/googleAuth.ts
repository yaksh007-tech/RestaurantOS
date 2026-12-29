import https from 'node:https';
import { env } from '../../config/env.js';
import { AppError, UnauthorizedError } from '../../utils/errors.js';

export interface GoogleProfile {
  email: string;
  name: string;
  sub: string;
}

interface TokenInfoResponse {
  aud?: string;
  iss?: string;
  exp?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  sub?: string;
  error?: string;
  error_description?: string;
}

function fetchTokenInfo(idToken: string): Promise<TokenInfoResponse> {
  const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as TokenInfoResponse);
        } catch {
          reject(new UnauthorizedError('Google sign-in could not be verified'));
        }
      });
    });
    req.setTimeout(10000, () => {
      req.destroy(new Error('Google token verification timed out'));
    });
    req.on('error', reject);
  });
}

/**
 * Verifies a Google Identity Services ID token server-side via Google's
 * tokeninfo endpoint: audience must match our OAuth client ID, issuer must
 * be Google, token must be unexpired, and the email must be verified.
 * This is what prevents fake/typed emails: the email comes from Google,
 * never from user input.
 */
export async function verifyGoogleIdToken(credential: string): Promise<GoogleProfile> {
  const allowedClientIds = (env.GOOGLE_CLIENT_ID || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (allowedClientIds.length === 0) {
    throw new AppError(
      503,
      'GOOGLE_NOT_CONFIGURED',
      'Google sign-in is not configured yet. Set GOOGLE_CLIENT_ID on the server.',
    );
  }

  let info: TokenInfoResponse;
  try {
    info = await fetchTokenInfo(credential);
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new UnauthorizedError('Google sign-in could not be verified');
  }

  if (!info || info.error || !info.email || !info.sub) {
    throw new UnauthorizedError('Invalid Google sign-in token');
  }
  if (!info.aud || !allowedClientIds.includes(info.aud)) {
    throw new UnauthorizedError('Google sign-in token was issued for a different app');
  }
  if (info.iss !== 'accounts.google.com' && info.iss !== 'https://accounts.google.com') {
    throw new UnauthorizedError('Invalid Google sign-in token issuer');
  }
  const expSeconds = Number(info.exp);
  if (!Number.isFinite(expSeconds) || expSeconds * 1000 <= Date.now()) {
    throw new UnauthorizedError('Google sign-in token has expired. Please try again.');
  }
  if (info.email_verified !== true && info.email_verified !== 'true') {
    throw new UnauthorizedError('Your Google email is not verified');
  }

  return {
    email: info.email.trim().toLowerCase(),
    name: (info.name || '').trim(),
    sub: info.sub,
  };
}
