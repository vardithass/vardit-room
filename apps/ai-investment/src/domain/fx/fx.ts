import { D, type Decimal } from '../money';
import type { FxRate, ISODate } from '../types';
import { daysBetween } from '../dates';

/** Max calendar-day age of an exchange rate before it is considered unusable for valuation. */
export const FX_MAX_AGE_DAYS = 5;

export interface RateLookup {
  rate: Decimal;
  date: ISODate;
  source: string;
  stale: boolean;
}

/** Latest rate on or before `date` for currency→ILS. ILS→ILS is 1. Returns null if none exists. */
export function rateToILS(rates: FxRate[], currency: string, date: ISODate): RateLookup | null {
  if (currency === 'ILS') return { rate: D(1), date, source: 'identity', stale: false };
  const pair = `${currency}/ILS`;
  let best: FxRate | undefined;
  for (const r of rates) {
    if (r.pair !== pair || r.date > date) continue;
    if (!best || r.date > best.date) best = r;
  }
  if (!best) return null;
  return { rate: D(best.rate), date: best.date, source: best.source, stale: daysBetween(best.date, date) > FX_MAX_AGE_DAYS };
}

export interface FxDecomposition {
  /** Return of the asset in its own currency. */
  assetReturn: Decimal;
  /** Return from the exchange-rate move alone. */
  fxReturn: Decimal;
  /** Cross term (assetReturn × fxReturn), shown separately, never hidden. */
  crossTerm: Decimal;
  /** Total return in ILS. */
  totalILS: Decimal;
}

/**
 * 1 + R_ILS = (1 + R_asset)(1 + R_fx).
 * Uses value and cost in local currency and in ILS (cost in ILS at historical purchase rates).
 */
export function decomposeFx(valueLocal: Decimal, costLocal: Decimal, valueILS: Decimal, costILS: Decimal): FxDecomposition | null {
  if (costLocal.lte(0) || costILS.lte(0) || valueLocal.lte(0)) return null;
  const assetReturn = valueLocal.div(costLocal).minus(1);
  const totalILS = valueILS.div(costILS).minus(1);
  const fxReturn = totalILS.plus(1).div(assetReturn.plus(1)).minus(1);
  return { assetReturn, fxReturn, crossTerm: assetReturn.times(fxReturn), totalILS };
}
