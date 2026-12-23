import { describe, expect, it, vi } from 'vitest';
import { MemoryKV } from '../netlify/lib/kv';
import { issueSession, verifySession, SESSION_TTL_SECONDS } from '../netlify/lib/session';
import { handlePrices, type Deps } from '../netlify/lib/pricesHandler';
import { handleAuth, MAX_DEVICES, type AuthDeps } from '../netlify/lib/authHandler';
import { currentUsage, recordInvocation, tierFor } from '../netlify/lib/budget';

const SECRET = 'x'.repeat(48);
const NOW = Date.parse('2026-12-21T12:00:00Z');

describe('session tokens', () => {
  it('valid token verifies; tampered, wrong-secret and expired do not', () => {
    const t = issueSession('cred1', SECRET, NOW);
    expect(verifySession(t, SECRET, NOW)?.cid).toBe('cred1');
    expect(verifySession(t.slice(0, -2) + 'aa', SECRET, NOW)).toBeNull();
    expect(verifySession(t, 'y'.repeat(48), NOW)).toBeNull();
    expect(verifySession(t, SECRET, NOW + (SESSION_TTL_SECONDS + 1) * 1000)).toBeNull();
    expect(verifySession('garbage', SECRET, NOW)).toBeNull();
  });
});

function deps(fetchImpl: typeof fetch, kv = new MemoryKV()): Deps {
  return { kv, env: { SESSION_SECRET: SECRET, FINNHUB_API_KEY: 'fk', TWELVEDATA_API_KEY: 'tk', APP_ORIGIN: 'https://app.example' }, fetch: fetchImpl, now: () => NOW };
}
const req = (body: unknown, token: string | null = issueSession('c', SECRET, NOW)) =>
  new Request('https://app.example/api/prices', {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
const finnhubOk = vi.fn(async (url: string | URL | Request) => {
  if (String(url).includes('finnhub')) return new Response(JSON.stringify({ c: 123.45, t: NOW / 1000 }));
  return new Response('{}', { status: 500 });
}) as unknown as typeof fetch;

describe('price proxy', () => {
  it('rejects requests without a valid session before calling any provider', async () => {
    const f = vi.fn() as unknown as typeof fetch;
    expect((await handlePrices(req({ symbols: ['NVDA'] }, null), deps(f))).status).toBe(401);
    expect((await handlePrices(req({ symbols: ['NVDA'] }, 'forged.token'), deps(f))).status).toBe(401);
    expect(f).not.toHaveBeenCalled();
  });

  it('rejects malformed symbols, URLs as symbols and oversized lists (no open proxy)', async () => {
    const d = deps(finnhubOk);
    for (const symbols of [['nvda'], ['https://evil.example'], [], Array.from({ length: 61 }, (_, i) => `S${i}`), 'NVDA']) {
      expect((await handlePrices(req({ symbols }), d)).status).toBe(400);
    }
  });

  it('returns quotes, then serves the cache without calling the provider again', async () => {
    const f = vi.fn(finnhubOk);
    const d = deps(f as unknown as typeof fetch);
    const r1 = (await (await handlePrices(req({ symbols: ['NVDA'] }), d)).json()) as { quotes: Record<string, { price: string; source: string }> };
    expect(r1.quotes.NVDA).toMatchObject({ price: '123.45', source: 'finnhub' });
    const r2 = (await (await handlePrices(req({ symbols: ['NVDA'] }), d)).json()) as typeof r1;
    expect(r2.quotes.NVDA!.source).toBe('finnhub:cache');
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('the API key goes in a header for Finnhub, never in a URL the client sees', async () => {
    const f = vi.fn(finnhubOk);
    await handlePrices(req({ symbols: ['MU'] }), deps(f as unknown as typeof fetch));
    const [url, init] = f.mock.calls[0]! as [string, RequestInit];
    expect(url).not.toContain('fk');
    expect((init.headers as Record<string, string>)['X-Finnhub-Token']).toBe('fk');
  });

  it('falls back to Twelve Data on a Finnhub 429 and trips the circuit breaker', async () => {
    const f = vi.fn(async (url: string | URL | Request) =>
      String(url).includes('finnhub')
        ? new Response('', { status: 429 })
        : new Response(JSON.stringify({ close: '99.5', datetime: '2026-12-18' }))) as unknown as typeof fetch;
    const kv = new MemoryKV();
    const r = (await (await handlePrices(req({ symbols: ['AMD'] }), deps(f, kv))).json()) as { quotes: Record<string, { source: string }> };
    expect(r.quotes.AMD!.source).toBe('twelvedata');
    expect(await kv.get<number>('breaker:finnhub')).toBeGreaterThan(NOW);
  });

  it('per-session quota: request 31 within the hour is refused', async () => {
    const d = deps(finnhubOk);
    const token = issueSession('c', SECRET, NOW);
    for (let i = 0; i < 30; i++) expect((await handlePrices(req({ symbols: ['NVDA'] }, token), d)).status).toBe(200);
    expect((await handlePrices(req({ symbols: ['NVDA'] }, token), d)).status).toBe(429);
  });

  it('at 95% of the credit budget the proxy serves cache only and makes no provider calls', async () => {
    const kv = new MemoryKV();
    await kv.set('px:NVDA', { symbol: 'NVDA', price: '100', date: '2026-12-18', source: 'finnhub', fetchedAt: '2026-12-01T00:00:00Z' });
    await kv.set(`usage:${new Date(NOW).toISOString().slice(0, 7)}`, { invocations: 1, computeMs: 0, estimatedCredits: 195 });
    const f = vi.fn() as unknown as typeof fetch;
    const r = (await (await handlePrices(req({ symbols: ['NVDA', 'MU'] }), deps(f, kv))).json()) as { quotes: Record<string, unknown>; unavailable: string[]; tier: string };
    expect(r.tier).toBe('cacheOnly');
    expect(Object.keys(r.quotes)).toEqual(['NVDA']);
    expect(r.unavailable).toEqual(['MU']);
    expect(f).not.toHaveBeenCalled();
  });

  it('never writes symbols to logs, even on errors', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const f = vi.fn(async () => { throw new TypeError('network'); }) as unknown as typeof fetch;
    await handlePrices(req({ symbols: ['SECRETCO'] }), deps(f));
    const all = JSON.stringify([...spy.mock.calls, ...log.mock.calls]);
    expect(all).not.toContain('SECRETCO');
    spy.mockRestore(); log.mockRestore();
  });

  it('returns the last close on or before a date, once per symbol and date', async () => {
    const f = vi.fn(async (url: string | URL | Request) => String(url).includes('time_series')
      ? new Response(JSON.stringify({ status: 'ok', values: [{ datetime: '2026-12-21', close: '9' }, { datetime: '2026-12-18', close: '7.5' }, { datetime: '2026-12-17', close: '7' }] }))
      : new Response(JSON.stringify({ c: 10, t: NOW / 1000 }))) as unknown as typeof fetch;
    const d = deps(f);
    const ask = async () => ((await (await handlePrices(req({ symbols: ['SPY'], closes: [{ symbol: 'SPY', date: '2026-12-19' }] }), d)).json()) as { closes: Record<string, string> }).closes;
    expect(await ask()).toEqual({ 'SPY@2026-12-19': '7.5' });
    expect(await ask()).toEqual({ 'SPY@2026-12-19': '7.5' });
    expect((f as unknown as ReturnType<typeof vi.fn>).mock.calls.filter((c) => String(c[0]).includes('time_series'))).toHaveLength(1);
  });

  it('rejects malformed, future or too many history requests, and survives a provider error', async () => {
    const d = deps(finnhubOk);
    for (const closes of ['x', [null], [{ symbol: 'spy', date: '2026-12-01' }], [{ symbol: 'SPY', date: '2026-13-40' }], [{ symbol: 'SPY', date: '2026-12-21' }], Array(9).fill({ symbol: 'SPY', date: '2026-12-01' })]) {
      expect((await handlePrices(req({ symbols: ['SPY'], closes }), d)).status).toBe(400);
    }
    const r = await handlePrices(req({ symbols: ['SPY'], closes: [{ symbol: 'SPY', date: '2026-12-01' }] }), d);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { closes: object }).closes).toEqual({});
  });

  it('the cache stores no session, user or IP information next to symbols', async () => {
    const kv = new MemoryKV();
    await handlePrices(req({ symbols: ['NVDA'] }), deps(finnhubOk, kv));
    const cached = JSON.stringify(await kv.get('px:NVDA'));
    expect(cached).not.toMatch(/jti|cid|owner|ip/i);
  });
});

describe('credit budget', () => {
  it('tiers at 50 / 70 / 85 / 95 % of 200 credits', () => {
    expect([0, 100, 140, 170, 190].map((c) => tierFor(c))).toEqual(['normal', 'info', 'reduced', 'essential', 'cacheOnly']);
  });
  it('records invocations and estimates credits (5 per GB-hour)', async () => {
    const kv = new MemoryKV();
    await recordInvocation(kv, 3_600_000, NOW); // one GB-hour
    const u = await currentUsage(kv, NOW);
    expect(u.estimatedCredits).toBeCloseTo(5, 9);
    expect(u.invocations).toBe(1);
  });
});

describe('passkey auth endpoints', () => {
  const ad = (kv = new MemoryKV(), setup = 'setup-code-123'): AuthDeps => ({
    kv, ip: '1.2.3.4', now: () => NOW,
    env: { SESSION_SECRET: SECRET, SETUP_CODE: setup, RP_ID: 'app.example', APP_ORIGIN: 'https://app.example' },
  });
  const post = (action: string, body: unknown = {}) =>
    new Request(`https://app.example/api/auth/${action}`, { method: 'POST', body: JSON.stringify(body) });

  it('registration requires the one-time setup code', async () => {
    expect((await handleAuth(post('register-options', { setupCode: 'wrong' }), 'register-options', ad())).status).toBe(403);
    const ok = await handleAuth(post('register-options', { setupCode: 'setup-code-123' }), 'register-options', ad());
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { options: { challenge: string; authenticatorSelection: { userVerification: string } }; handle: string };
    expect(body.options.authenticatorSelection.userVerification).toBe('required');
    expect(body.handle).toMatch(/^[a-f0-9]{32}$/);
  });

  it(`registration closes after ${MAX_DEVICES} devices, even with the setup code`, async () => {
    const kv = new MemoryKV();
    await kv.set('auth:credentials', [{ id: 'a', publicKey: 'x', counter: 0, createdAt: '' }, { id: 'b', publicKey: 'x', counter: 0, createdAt: '' }]);
    expect((await handleAuth(post('register-options', { setupCode: 'setup-code-123' }), 'register-options', ad(kv))).status).toBe(403);
  });

  it('challenges are single use and a forged handle is refused', async () => {
    const kv = new MemoryKV();
    const r = (await (await handleAuth(post('register-options', { setupCode: 'setup-code-123' }), 'register-options', ad(kv))).json()) as { handle: string };
    const first = await handleAuth(post('register-verify', { handle: r.handle, response: {} }), 'register-verify', ad(kv));
    expect(first.status).toBe(400); // invalid attestation
    const second = await handleAuth(post('register-verify', { handle: r.handle, response: {} }), 'register-verify', ad(kv));
    expect(((await second.json()) as { error: string }).error).toBe('challenge');
    expect((await handleAuth(post('login-verify', { handle: '../etc', response: {} }), 'login-verify', ad(kv))).status).toBe(400);
  });

  it('login is refused for an unknown credential', async () => {
    const kv = new MemoryKV();
    await kv.set('auth:credentials', [{ id: 'known', publicKey: 'x', counter: 0, createdAt: '' }]);
    const o = (await (await handleAuth(post('login-options'), 'login-options', ad(kv))).json()) as { handle: string };
    const r = await handleAuth(post('login-verify', { handle: o.handle, response: { id: 'other' } }), 'login-verify', ad(kv));
    expect(r.status).toBe(401);
  });

  it('auth attempts are rate limited per IP (20/hour)', async () => {
    const kv = new MemoryKV();
    for (let i = 0; i < 20; i++) await handleAuth(post('status'), 'status', ad(kv));
    expect((await handleAuth(post('status'), 'status', ad(kv))).status).toBe(429);
  });
});
