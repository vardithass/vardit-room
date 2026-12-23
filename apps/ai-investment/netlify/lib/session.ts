import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';

/** Signed, short-lived session token. Replaces the rejected "static token in the PWA" design. */
export const SESSION_TTL_SECONDS = 12 * 3600;

export interface SessionPayload { sub: 'owner'; cid: string; iat: number; exp: number; jti: string }

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');

function sign(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

export function assertSecret(secret: string | undefined): string {
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET missing or shorter than 32 characters');
  return secret;
}

export function issueSession(credentialId: string, secret: string, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const payload: SessionPayload = { sub: 'owner', cid: credentialId, iat, exp: iat + SESSION_TTL_SECONDS, jti: randomBytes(8).toString('hex') };
  const body = b64u(JSON.stringify(payload));
  return `${body}.${sign(body, secret)}`;
}

export function verifySession(token: string | null | undefined, secret: string, now = Date.now()): SessionPayload | null {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString()) as SessionPayload;
    if (p.sub !== 'owner' || typeof p.exp !== 'number' || p.exp * 1000 <= now) return null;
    return p;
  } catch {
    return null;
  }
}

export function bearer(req: Request): string | null {
  const h = req.headers.get('authorization') ?? '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
