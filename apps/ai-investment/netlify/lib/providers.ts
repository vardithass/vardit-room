import type { KV } from './kv';

export interface Quote { symbol: string; price: string; date: string; source: string; fetchedAt: string }
type Fetch = typeof fetch;

export class ProviderError extends Error {
  constructor(public provider: string, public status: number) { super(`${provider}:${status}`); }
}

async function finnhub(symbol: string, key: string, f: Fetch): Promise<Quote | null> {
  const r = await f(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}`, { headers: { 'X-Finnhub-Token': key } });
  if (!r.ok) throw new ProviderError('finnhub', r.status);
  const j = (await r.json()) as { c?: number; t?: number };
  if (!j.c || !j.t) return null; // Finnhub returns zeros for unknown symbols
  return { symbol, price: String(j.c), date: new Date(j.t * 1000).toISOString().slice(0, 10), source: 'finnhub', fetchedAt: new Date().toISOString() };
}

async function twelvedata(symbol: string, key: string, f: Fetch): Promise<Quote | null> {
  const r = await f(`https://api.twelvedata.com/quote?symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(key)}`);
  if (!r.ok) throw new ProviderError('twelvedata', r.status);
  const j = (await r.json()) as { close?: string; datetime?: string; status?: string; code?: number };
  if (j.status === 'error') { if (j.code === 429) throw new ProviderError('twelvedata', 429); return null; }
  if (!j.close || !j.datetime) return null;
  return { symbol, price: j.close, date: j.datetime.slice(0, 10), source: 'twelvedata', fetchedAt: new Date().toISOString() };
}

export const PROVIDERS = { finnhub, twelvedata } as const;
export type ProviderName = keyof typeof PROVIDERS;

/** After a 429 the provider is skipped for 15 minutes (circuit breaker), protecting the quota. */
export const BREAKER_MS = 15 * 60_000;
export async function isOpen(kv: KV, p: ProviderName, now = Date.now()) {
  const until = await kv.get<number>(`breaker:${p}`);
  return until !== null && until > now;
}
export async function trip(kv: KV, p: ProviderName, now = Date.now()) {
  await kv.set(`breaker:${p}`, now + BREAKER_MS);
}
