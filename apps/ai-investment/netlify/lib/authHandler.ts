import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { randomBytes } from 'node:crypto';
import type { KV } from './kv';
import { issueSession, safeEqual } from './session';
import { consume, LIMITS } from './quota';

/**
 * Passkey (WebAuthn) authentication for a single owner, up to 2 devices.
 * Registration needs the one-time SETUP_CODE and is closed once MAX_DEVICES passkeys exist.
 * The server stores only public keys.
 */
export const MAX_DEVICES = 2;
const CHALLENGE_TTL_MS = 5 * 60_000;

export interface StoredCredential { id: string; publicKey: string; counter: number; transports?: string[]; createdAt: string }

export interface AuthDeps {
  kv: KV;
  env: { SESSION_SECRET: string; SETUP_CODE?: string; RP_ID: string; APP_ORIGIN: string };
  ip: string;
  now?: () => number;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const creds = async (kv: KV) => (await kv.get<StoredCredential[]>('auth:credentials')) ?? [];

async function putChallenge(kv: KV, challenge: string, kind: 'reg' | 'auth', now: number): Promise<string> {
  const handle = randomBytes(16).toString('hex');
  await kv.set(`auth:challenge:${handle}`, { challenge, kind, exp: now + CHALLENGE_TTL_MS });
  return handle;
}
async function takeChallenge(kv: KV, handle: unknown, kind: 'reg' | 'auth', now: number): Promise<string | null> {
  if (typeof handle !== 'string' || !/^[a-f0-9]{32}$/.test(handle)) return null;
  const c = await kv.get<{ challenge: string; kind: string; exp: number }>(`auth:challenge:${handle}`);
  await kv.delete(`auth:challenge:${handle}`); // single use
  return c && c.kind === kind && c.exp > now ? c.challenge : null;
}

export async function handleAuth(req: Request, action: string, deps: AuthDeps): Promise<Response> {
  const now = deps.now?.() ?? Date.now();
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const rl = await consume(deps.kv, `auth:${deps.ip}`, LIMITS.authAttemptsPerHour, 3600, 1, now);
  if (!rl.allowed) return json(429, { error: 'rate' });
  let body: Record<string, unknown> = {};
  try { body = (await req.json()) as Record<string, unknown>; } catch { /* empty body allowed for options */ }
  const { RP_ID, APP_ORIGIN } = deps.env;
  const existing = await creds(deps.kv);

  switch (action) {
    case 'status':
      return json(200, { registered: existing.length, maxDevices: MAX_DEVICES, registrationOpen: existing.length < MAX_DEVICES && !!deps.env.SETUP_CODE });

    case 'register-options': {
      if (existing.length >= MAX_DEVICES) return json(403, { error: 'closed' });
      if (!deps.env.SETUP_CODE || typeof body.setupCode !== 'string' || !safeEqual(body.setupCode, deps.env.SETUP_CODE)) {
        return json(403, { error: 'setup_code' });
      }
      const options = await generateRegistrationOptions({
        rpName: 'AI Investment Intelligence', rpID: RP_ID, userName: 'owner', attestationType: 'none',
        excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports as never })),
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      });
      return json(200, { options, handle: await putChallenge(deps.kv, options.challenge, 'reg', now) });
    }

    case 'register-verify': {
      if (existing.length >= MAX_DEVICES) return json(403, { error: 'closed' });
      const challenge = await takeChallenge(deps.kv, body.handle, 'reg', now);
      if (!challenge) return json(400, { error: 'challenge' });
      try {
        const v = await verifyRegistrationResponse({
          response: body.response as RegistrationResponseJSON, expectedChallenge: challenge,
          expectedOrigin: APP_ORIGIN, expectedRPID: RP_ID, requireUserVerification: true,
        });
        if (!v.verified) return json(400, { error: 'verify' });
        const c = v.registrationInfo.credential;
        existing.push({ id: c.id, publicKey: Buffer.from(c.publicKey).toString('base64url'), counter: c.counter, transports: c.transports, createdAt: new Date(now).toISOString() });
        await deps.kv.set('auth:credentials', existing);
        return json(200, { token: issueSession(c.id, deps.env.SESSION_SECRET, now), registered: existing.length });
      } catch {
        return json(400, { error: 'verify' });
      }
    }

    case 'login-options': {
      if (!existing.length) return json(409, { error: 'not_registered' });
      const options = await generateAuthenticationOptions({
        rpID: RP_ID, userVerification: 'required',
        allowCredentials: existing.map((c) => ({ id: c.id, transports: c.transports as never })),
      });
      return json(200, { options, handle: await putChallenge(deps.kv, options.challenge, 'auth', now) });
    }

    case 'login-verify': {
      const challenge = await takeChallenge(deps.kv, body.handle, 'auth', now);
      if (!challenge) return json(400, { error: 'challenge' });
      const response = body.response as AuthenticationResponseJSON | undefined;
      const cred = existing.find((c) => c.id === response?.id);
      if (!response || !cred) return json(401, { error: 'unknown_credential' });
      try {
        const v = await verifyAuthenticationResponse({
          response, expectedChallenge: challenge, expectedOrigin: APP_ORIGIN, expectedRPID: RP_ID, requireUserVerification: true,
          credential: { id: cred.id, publicKey: new Uint8Array(Buffer.from(cred.publicKey, 'base64url')), counter: cred.counter, transports: cred.transports },
        });
        if (!v.verified) return json(401, { error: 'verify' });
        cred.counter = v.authenticationInfo.newCounter;
        await deps.kv.set('auth:credentials', existing);
        return json(200, { token: issueSession(cred.id, deps.env.SESSION_SECRET, now) });
      } catch {
        return json(401, { error: 'verify' });
      }
    }
    default:
      return json(404, { error: 'action' });
  }
}
