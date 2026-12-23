import { D } from '../money';

/** Reference levels that belong to the real prices in the portfolio file. `closes` is keyed 'SYMBOL@date'. */
export interface EstimateBase { usd: string; closes: Record<string, string> }
export interface StoredBase extends EstimateBase { asOf: string }
export const ESTIMATE_BASE = 'estimateBase';
export const closeKey = (p: { symbol: string; date: string }) => `${p.symbol}@${p.date}`;

/** A larger move than this since the last real price is more likely bad data than a market move. */
export const MAX_ESTIMATE_MOVE = 0.35;

/** close × index move × (for unhedged funds) dollar move. Returns null rather than an unreasonable number. */
export function estimateClose(close: string, indexFrom: string, indexTo: string, usd: { from: string; to: string } | null): string | null {
  if ([close, indexFrom, indexTo, usd?.from ?? '1', usd?.to ?? '1'].some((x) => !D(x).gt(0))) return null;
  const move = D(indexTo).div(indexFrom).times(usd ? D(usd.to).div(usd.from) : 1);
  if (move.minus(1).abs().gt(MAX_ESTIMATE_MOVE)) return null;
  return D(close).times(move).toDecimalPlaces(6).toString();
}
