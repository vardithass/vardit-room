import type { KV } from './kv';

/** Fixed-window counter in the KV store. Second layer after Netlify's per-IP rate limiting. */
export async function consume(kv: KV, key: string, limit: number, windowSeconds: number, cost = 1, now = Date.now()) {
  const window = Math.floor(now / 1000 / windowSeconds);
  const k = `quota:${key}:${window}`;
  const used = (await kv.get<number>(k)) ?? 0;
  if (used + cost > limit) return { allowed: false, used, remaining: Math.max(0, limit - used) };
  await kv.set(k, used + cost);
  return { allowed: true, used: used + cost, remaining: limit - used - cost };
}

/** Phase-1 limits (planning doc v3, "אבטחת השרת"). */
export const LIMITS = {
  pricesPerSessionPerHour: 30,
  symbolsPerRequest: 60,
  providerDaily: { finnhub: 2000, twelvedata: 600 } as Record<string, number>,
  authAttemptsPerHour: 20,
};
