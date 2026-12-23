import { D, ZERO, type Decimal } from '../money';
import type { Account, FxRate, ISODate, PriceRecord, Quality, Transaction } from '../types';
import { buildLedger, fxToILS, type Position } from './holdings';
import { decomposeFx, rateToILS, type FxDecomposition } from '../fx/fx';
import { daysBetween } from '../dates';
import { twr, type TwrResult, type ValuationPoint } from '../returns/twr';
import { xirr, type XirrResult, type CashFlow } from '../returns/xirr';

export interface PricedPosition extends Position {
  price: Decimal | null;
  priceDate: ISODate | null;
  priceQuality: Quality;
  priceSource: string | null;
  fxRate: Decimal | null;
  valueLocal: Decimal | null;
  valueILS: Decimal | null;
  unrealizedILS: Decimal | null;
  fx: FxDecomposition | null;
}

export interface Valuation {
  date: ISODate;
  /** Null when any open position lacks a usable price or exchange rate. */
  totalILS: Decimal | null;
  /** Sum of positions that could be valued (always shown together with `missing`). */
  valuedILS: Decimal;
  cashILS: Decimal;
  positions: PricedPosition[];
  missing: { instrumentId: string; reason: string }[];
  issues: { transactionId: string; message: string }[];
}

/** Latest usable price on or before `date`. Unconfirmed outliers are never used. */
export function priceOn(prices: PriceRecord[], instrumentId: string, date: ISODate): PriceRecord | null {
  let best: PriceRecord | null = null;
  for (const p of prices) {
    if (p.instrumentId !== instrumentId || p.date > date || p.quality === 'outlier') continue;
    if (!best || p.date > best.date || (p.date === best.date && p.retrievedAt > best.retrievedAt)) best = p;
  }
  return best;
}

/**
 * The price of the user's own buy/sell is a real market price on that date. It is used for valuation only when no
 * stored price exists on a later-or-equal date (stored prices win on the same date). Marked source 'trade'.
 */
export const TRADE_PRICE_MAX_AGE_DAYS = 3; // covers a weekend; older trade prices are never used as a current value
export function tradePrices(txs: Transaction[], date: ISODate): PriceRecord[] {
  return txs
    .filter((t) => (t.type === 'buy' || t.type === 'sell') && t.instrumentId && t.price
      && t.date <= date && daysBetween(t.date, date) <= TRADE_PRICE_MAX_AGE_DAYS)
    .map((t) => ({
      instrumentId: t.instrumentId!, date: t.date, close: t.price!, currency: t.currency, source: 'trade',
      retrievedAt: '0000', quality: 'manual' as Quality, infoClass: 'fact' as const,
    }));
}

export function valuePortfolio(
  txs: Transaction[], accounts: Account[], prices: PriceRecord[], rates: FxRate[], date: ISODate,
): Valuation {
  const ledger = buildLedger(txs, date);
  const allPrices = prices.concat(tradePrices(txs, date));
  const missing: Valuation['missing'] = [];
  let valued = ZERO;
  const positions: PricedPosition[] = ledger.positions.map((p) => {
    const base: PricedPosition = {
      ...p, price: null, priceDate: null, priceQuality: 'missing', priceSource: null, fxRate: null,
      valueLocal: null, valueILS: null, unrealizedILS: null, fx: null,
    };
    if (p.quantity.isZero()) return { ...base, valueLocal: ZERO, valueILS: ZERO, unrealizedILS: ZERO };
    const pr = priceOn(allPrices, p.instrumentId, date);
    if (!pr) { missing.push({ instrumentId: p.instrumentId, reason: 'אין מחיר' }); return base; }
    if (pr.currency !== p.currency) { missing.push({ instrumentId: p.instrumentId, reason: 'מטבע המחיר שונה ממטבע הנייר' }); return base; }
    const fx = rateToILS(rates, p.currency, date);
    if (!fx || fx.stale) {
      missing.push({ instrumentId: p.instrumentId, reason: fx ? 'שער המרה ישן' : 'אין שער המרה' });
      return { ...base, price: D(pr.close), priceDate: pr.date, priceQuality: pr.quality, priceSource: pr.source };
    }
    const valueLocal = p.quantity.times(pr.close);
    const valueILS = valueLocal.times(fx.rate);
    valued = valued.plus(valueILS);
    return {
      ...base, price: D(pr.close), priceDate: pr.date, priceQuality: pr.quality, priceSource: pr.source,
      fxRate: fx.rate, valueLocal, valueILS, unrealizedILS: valueILS.minus(p.costILS),
      fx: decomposeFx(valueLocal, p.costLocal, valueILS, p.costILS),
    };
  });

  let cashILS = ZERO;
  for (const acc of accounts.filter((a) => a.trackCash)) {
    for (const [cur, amt] of ledger.cash.get(acc.id) ?? []) {
      const fx = rateToILS(rates, cur, date);
      if (!fx || fx.stale) { missing.push({ instrumentId: `cash:${acc.id}:${cur}`, reason: 'אין שער המרה למזומן' }); continue; }
      cashILS = cashILS.plus(amt.times(fx.rate));
    }
  }
  return {
    date, positions, cashILS, valuedILS: valued.plus(cashILS),
    totalILS: missing.length ? null : valued.plus(cashILS), missing, issues: ledger.issues,
  };
}

/**
 * External flows in ILS by date. Accounts that track cash: deposits/withdrawals.
 * Accounts that don't: money into positions (buys, standalone fees) and money out (sells, dividends).
 */
export function externalFlowsILS(txs: Transaction[], accounts: Account[], from: ISODate, to: ISODate): Map<ISODate, Decimal> {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const out = new Map<ISODate, Decimal>();
  const add = (d: ISODate, v: Decimal) => out.set(d, (out.get(d) ?? ZERO).plus(v));
  for (const t of txs) {
    if (t.date <= from || t.date > to) continue;
    const acc = byId.get(t.accountId);
    const fx = fxToILS(t);
    if (!acc || !fx) continue;
    const fees = D(t.fees);
    // Opening balances enter at market value: gains made before tracking are not a return of the tracked period.
    if (t.type === 'opening') { add(t.date, (t.amount ? D(t.amount) : D(t.quantity).times(D(t.price))).times(fx)); continue; }
    if (acc.trackCash) {
      if (t.type === 'deposit') add(t.date, D(t.amount).times(fx));
      if (t.type === 'withdrawal') add(t.date, D(t.amount).neg().times(fx));
    } else {
      if (t.type === 'buy') add(t.date, D(t.quantity).times(D(t.price)).plus(fees).times(fx));
      if (t.type === 'sell') add(t.date, D(t.quantity).times(D(t.price)).minus(fees).neg().times(fx));
      if (t.type === 'dividend') add(t.date, D(t.amount).minus(fees).neg().times(fx));
      if (t.type === 'fee') add(t.date, D(t.amount).plus(fees).times(fx));
    }
  }
  return out;
}

export interface PeriodReturn {
  from: ISODate;
  to: ISODate;
  twr: TwrResult;
  mwr: XirrResult;
}

export function periodReturn(
  txs: Transaction[], accounts: Account[], prices: PriceRecord[], rates: FxRate[], from: ISODate, to: ISODate,
): PeriodReturn {
  const flows = externalFlowsILS(txs, accounts, from, to);
  const dates = [from, ...[...flows.keys()].sort(), to].filter((d, i, a) => a.indexOf(d) === i);
  const points: ValuationPoint[] = [];
  for (const d of dates) {
    const v = valuePortfolio(txs, accounts, prices, rates, d);
    if (v.totalILS === null) {
      const reason = `חסרים נתונים לתאריך ${d}: ${v.missing.map((m) => m.reason).join(', ')}`;
      return { from, to, twr: { status: 'none', reason }, mwr: { status: 'none', reason } };
    }
    points.push({ date: d, value: v.totalILS.toNumber(), flow: d === from ? 0 : (flows.get(d) ?? ZERO).toNumber() });
  }
  const cf: CashFlow[] = [{ date: from, amount: -points[0]!.value }];
  for (const p of points.slice(1)) if (p.flow) cf.push({ date: p.date, amount: -p.flow });
  cf.push({ date: to, amount: points[points.length - 1]!.value });
  return { from, to, twr: twr(points), mwr: xirr(cf) };
}
