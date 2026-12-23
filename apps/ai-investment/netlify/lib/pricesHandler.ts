import type { KV } from './kv';
import { bearer, verifySession } from './session';
import { consume, LIMITS } from './quota';
import { currentUsage, recordInvocation } from './budget';
import { closeOn, PROVIDERS, ProviderError, isOpen, trip, type ProviderName, type Quote } from './providers';

export interface Deps {
  kv: KV;
  env: { SESSION_SECRET: string; FINNHUB_API_KEY?: string; TWELVEDATA_API_KEY?: string; APP_ORIGIN?: string };
  fetch: typeof fetch;
  now?: () => number;
}

const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,14}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CLOSES = 8; // the free plan allows 8 calls a minute
const CACHE_MS = 10 * 60_000;

const json = (status: number, body: unknown, origin?: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json', 'cache-control': 'no-store',
      ...(origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}),
    },
  });

/**
 * POST /api/prices  { symbols: string[] }  (symbols in the body, never in the URL)
 * Privacy: no symbol is logged; the cache is keyed by symbol only, with no user, session or IP.
 */
export async function handlePrices(req: Request, deps: Deps): Promise<Response> {
  const started = Date.now();
  const now = deps.now?.() ?? Date.now();
  const origin = deps.env.APP_ORIGIN;
  try {
    if (req.method !== 'POST') return json(405, { error: 'method' }, origin);
    if (origin && req.headers.get('origin') && req.headers.get('origin') !== origin) return json(403, { error: 'origin' });

    // 1. Authentication before any work that costs quota.
    const session = verifySession(bearer(req), deps.env.SESSION_SECRET, now);
    if (!session) return json(401, { error: 'auth' }, origin);

    // 2. Validate input strictly.
    const text = await req.text();
    if (text.length > 4000) return json(413, { error: 'too_large' }, origin);
    let symbols: unknown;
    let closes: unknown;
    try { ({ symbols, closes } = JSON.parse(text) as { symbols?: unknown; closes?: unknown }); } catch { return json(400, { error: 'json' }, origin); }
    if (!Array.isArray(symbols) || symbols.length === 0 || symbols.length > LIMITS.symbolsPerRequest
      || !symbols.every((s) => typeof s === 'string' && SYMBOL_RE.test(s))) {
      return json(400, { error: 'symbols' }, origin);
    }
    const wantCloses = closes ?? [];
    const today = new Date(now).toISOString().slice(0, 10);
    if (!Array.isArray(wantCloses) || wantCloses.length > MAX_CLOSES || !wantCloses.every((c: { symbol?: unknown; date?: unknown } | null) =>
      typeof c?.symbol === 'string' && SYMBOL_RE.test(c.symbol) && typeof c.date === 'string' && DATE_RE.test(c.date)
      && !Number.isNaN(Date.parse(c.date)) && c.date < today)) {
      return json(400, { error: 'closes' }, origin);
    }
    const unique = [...new Set(symbols as string[])];

    // 3. Per-session quota.
    const q = await consume(deps.kv, `prices:${session.jti}`, LIMITS.pricesPerSessionPerHour, 3600, 1, now);
    if (!q.allowed) return json(429, { error: 'session_quota' }, origin);

    // 4. Budget tier: at 95% the proxy serves cache only.
    const usage = await currentUsage(deps.kv, now);
    const cacheOnly = usage.tier === 'cacheOnly';

    const quotes: Record<string, Quote> = {};
    const unavailable: string[] = [];
    for (const s of unique) {
      const cached = await deps.kv.get<Quote>(`px:${s}`);
      if (cached && (cacheOnly || now - Date.parse(cached.fetchedAt) < CACHE_MS)) { quotes[s] = { ...cached, source: `${cached.source}:cache` }; continue; }
      if (cacheOnly) { unavailable.push(s); continue; }
      const got = await fetchWithFallback(s, deps, now);
      if (got) { quotes[s] = got; await deps.kv.set(`px:${s}`, got); }
      else if (cached) quotes[s] = { ...cached, source: `${cached.source}:cache` };
      else unavailable.push(s);
    }
    const history: Record<string, string> = {};
    for (const { symbol, date } of wantCloses as { symbol: string; date: string }[]) {
      const k = `${symbol}@${date}`;
      const got = (await deps.kv.get<string>(`close:${k}`)) ?? (cacheOnly ? null : await fetchClose(symbol, date, deps, now));
      if (got) { history[k] = got; await deps.kv.set(`close:${k}`, got); }
    }
    return json(200, { quotes, unavailable, closes: history, tier: usage.tier }, origin);
  } catch (e) {
    // Error log carries the error type only — never symbols.
    console.error('prices_error', e instanceof ProviderError ? e.message : (e as Error).name);
    return json(500, { error: 'internal' }, origin);
  } finally {
    await recordInvocation(deps.kv, Date.now() - started, now).catch(() => undefined);
  }
}

async function fetchClose(symbol: string, date: string, deps: Deps, now: number): Promise<string | null> {
  const key = deps.env.TWELVEDATA_API_KEY;
  if (!key || (await isOpen(deps.kv, 'twelvedata', now))) return null;
  if (!(await consume(deps.kv, 'provider:twelvedata', LIMITS.providerDaily.twelvedata ?? 0, 86_400, 1, now)).allowed) return null;
  try { return await closeOn(symbol, date, key, deps.fetch); } catch (e) {
    if (e instanceof ProviderError && e.status === 429) await trip(deps.kv, 'twelvedata', now);
    return null;
  }
}

async function fetchWithFallback(symbol: string, deps: Deps, now: number): Promise<Quote | null> {
  const order: [ProviderName, string | undefined][] = [['finnhub', deps.env.FINNHUB_API_KEY], ['twelvedata', deps.env.TWELVEDATA_API_KEY]];
  for (const [name, key] of order) {
    if (!key || (await isOpen(deps.kv, name, now))) continue;
    const daily = await consume(deps.kv, `provider:${name}`, LIMITS.providerDaily[name] ?? 0, 86_400, 1, now);
    if (!daily.allowed) continue;
    try {
      const qte = await PROVIDERS[name](symbol, key, deps.fetch);
      if (qte) return qte;
    } catch (e) {
      if (e instanceof ProviderError && e.status === 429) await trip(deps.kv, name, now);
    }
  }
  return null;
}
