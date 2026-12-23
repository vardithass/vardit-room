import type { KV } from './kv';

/**
 * Netlify credit budget (planning doc v3). Free plan: 300 credits/month, hard limit, no auto-recharge.
 * Internal budget: 200. Compute is estimated at 5 credits per GB-hour with 1 GB functions; this is an ESTIMATE,
 * compared weekly by hand with the Netlify dashboard until a reliable automatic source exists.
 */
export const MONTHLY_BUDGET_CREDITS = 200;
export const CREDITS_PER_GB_HOUR = 5;
export const FUNCTION_MEMORY_GB = 1;

export type Tier = 'normal' | 'info' | 'reduced' | 'essential' | 'cacheOnly';

export function tierFor(usedCredits: number, budget = MONTHLY_BUDGET_CREDITS): Tier {
  const pct = usedCredits / budget;
  if (pct >= 0.95) return 'cacheOnly'; // all collectors stop; proxy serves cache only
  if (pct >= 0.85) return 'essential'; // prices, FX, EDGAR for the universe only
  if (pct >= 0.7) return 'reduced'; // non-essential jobs off
  if (pct >= 0.5) return 'info';
  return 'normal';
}

const monthKey = (now: number) => `usage:${new Date(now).toISOString().slice(0, 7)}`;

export interface Usage { invocations: number; computeMs: number; estimatedCredits: number }

export async function recordInvocation(kv: KV, ms: number, now = Date.now()): Promise<Usage> {
  const k = monthKey(now);
  const u = (await kv.get<Usage>(k)) ?? { invocations: 0, computeMs: 0, estimatedCredits: 0 };
  u.invocations += 1;
  u.computeMs += ms;
  u.estimatedCredits = (u.computeMs / 3_600_000) * FUNCTION_MEMORY_GB * CREDITS_PER_GB_HOUR;
  await kv.set(k, u);
  return u;
}

export async function currentUsage(kv: KV, now = Date.now()) {
  const u = (await kv.get<Usage>(monthKey(now))) ?? { invocations: 0, computeMs: 0, estimatedCredits: 0 };
  const manualOff = (await kv.get<string[]>('jobs:disabled')) ?? [];
  return { ...u, budget: MONTHLY_BUDGET_CREDITS, tier: tierFor(u.estimatedCredits), disabledJobs: manualOff };
}
