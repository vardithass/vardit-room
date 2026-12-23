import { D } from '../money';
import type { ISODate, PriceRecord } from '../types';
import { daysBetween, tradingDaysBetween } from '../dates';

/** Defaults approved in planning doc v3 (decision 6). Editable in settings. */
export interface QualityThresholds {
  maxPriceAgeTradingDays: number; // older → stale
  outlierDailyMove: number; // 0.25 = 25%
  providerGap: number; // 0.01 = 1%
  maxHoldingsAgeDays: number; // fund holdings file
}
export const DEFAULT_THRESHOLDS: QualityThresholds = {
  maxPriceAgeTradingDays: 1, outlierDailyMove: 0.25, providerGap: 0.01, maxHoldingsAgeDays: 45,
};

export function isPriceStale(priceDate: ISODate, today: ISODate, t = DEFAULT_THRESHOLDS): boolean {
  return tradingDaysBetween(priceDate, today) > t.maxPriceAgeTradingDays;
}

/** A move above the threshold with no split recorded is quarantined until confirmed. */
export function isOutlier(prev: PriceRecord | null, next: PriceRecord, splitBetween: boolean, t = DEFAULT_THRESHOLDS): boolean {
  if (!prev || splitBetween) return false;
  const a = D(prev.close);
  if (a.lte(0)) return false;
  return D(next.close).minus(a).abs().div(a).gt(t.outlierDailyMove);
}

export interface ProviderGap { gap: number; flagged: boolean }
export function providerGap(a: string, b: string, t = DEFAULT_THRESHOLDS): ProviderGap {
  const x = D(a), y = D(b);
  const min = x.lt(y) ? x : y;
  if (min.lte(0)) return { gap: Infinity, flagged: true };
  const gap = x.minus(y).abs().div(min).toNumber();
  return { gap, flagged: gap > t.providerGap };
}

export function isHoldingsFileStale(asOf: ISODate, today: ISODate, t = DEFAULT_THRESHOLDS): boolean {
  return daysBetween(asOf, today) > t.maxHoldingsAgeDays;
}
