import { D, ZERO, type Decimal } from '../money';
import type { Transaction, ISODate } from '../types';

export interface Position {
  accountId: string;
  instrumentId: string;
  currency: string;
  quantity: Decimal;
  /** Remaining cost basis in the instrument currency (includes purchase fees). */
  costLocal: Decimal;
  /** Remaining cost basis in ILS, at the exchange rates of the purchase dates. */
  costILS: Decimal;
  realizedLocal: Decimal;
  realizedILS: Decimal;
  dividendsLocal: Decimal;
  dividendsILS: Decimal;
  feesILS: Decimal;
}

export interface LedgerIssue {
  transactionId: string;
  message: string;
}

export interface Ledger {
  positions: Position[];
  /** Cash per account and currency (only meaningful for accounts that track cash). */
  cash: Map<string, Map<string, Decimal>>;
  issues: LedgerIssue[];
}

const key = (a: string, i: string) => `${a}|${i}`;

export function fxToILS(t: Transaction): Decimal | null {
  if (t.currency === 'ILS') return D(1);
  return t.fxRateToILS ? D(t.fxRateToILS) : null;
}

/** Stable chronological order; on the same date, splits first, then buys, then sells, then cash events. */
const ORDER: Record<Transaction['type'], number> = {
  opening: -1, split: 0, deposit: 1, buy: 2, sell: 3, dividend: 4, fee: 5, withdrawal: 6,
};
export function sortTransactions(txs: Transaction[]): Transaction[] {
  return [...txs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : ORDER[a.type] - ORDER[b.type]));
}

/**
 * Replays transactions (average-cost method) up to and including `asOf`.
 * Never guesses: a transaction with missing data is reported as an issue and skipped.
 */
export function buildLedger(txs: Transaction[], asOf?: ISODate): Ledger {
  const positions = new Map<string, Position>();
  const cash = new Map<string, Map<string, Decimal>>();
  const issues: LedgerIssue[] = [];

  const addCash = (acc: string, cur: string, v: Decimal) => {
    const m = cash.get(acc) ?? new Map<string, Decimal>();
    m.set(cur, (m.get(cur) ?? ZERO).plus(v));
    cash.set(acc, m);
  };
  const pos = (t: Transaction): Position => {
    const k = key(t.accountId, t.instrumentId!);
    let p = positions.get(k);
    if (!p) {
      p = {
        accountId: t.accountId, instrumentId: t.instrumentId!, currency: t.currency,
        quantity: ZERO, costLocal: ZERO, costILS: ZERO, realizedLocal: ZERO, realizedILS: ZERO,
        dividendsLocal: ZERO, dividendsILS: ZERO, feesILS: ZERO,
      };
      positions.set(k, p);
    }
    return p;
  };

  for (const t of sortTransactions(txs)) {
    if (asOf && t.date > asOf) break;
    const issue = (message: string) => issues.push({ transactionId: t.id, message });
    const fx = fxToILS(t);
    if (fx === null) { issue('חסר שער המרה לשקל לעסקה במטבע זר'); continue; }
    const fees = D(t.fees);

    switch (t.type) {
      case 'opening':
      case 'buy':
      case 'sell': {
        if (!t.instrumentId || !t.quantity || !t.price) { issue('חסרים נייר, כמות או מחיר'); continue; }
        const q = D(t.quantity);
        const price = D(t.price);
        if (q.lte(0) || price.lt(0)) { issue('כמות חייבת להיות חיובית ומחיר לא שלילי'); continue; }
        const p = pos(t);
        if (p.currency !== t.currency) { issue(`מטבע העסקה (${t.currency}) שונה ממטבע הנייר (${p.currency})`); continue; }
        if (t.type !== 'sell') {
          const cost = q.times(price).plus(fees);
          p.quantity = p.quantity.plus(q);
          p.costLocal = p.costLocal.plus(cost);
          p.costILS = p.costILS.plus(cost.times(fx));
          p.feesILS = p.feesILS.plus(fees.times(fx));
          // An opening balance was paid for before tracking began, so it does not touch tracked cash.
          if (t.type === 'buy') addCash(t.accountId, t.currency, cost.neg());
        } else {
          if (q.gt(p.quantity)) { issue('מכירה של יותר יחידות ממה שקיים בתיק'); continue; }
          const share = q.div(p.quantity);
          const removedLocal = p.costLocal.times(share);
          const removedILS = p.costILS.times(share);
          const proceeds = q.times(price).minus(fees);
          p.realizedLocal = p.realizedLocal.plus(proceeds.minus(removedLocal));
          p.realizedILS = p.realizedILS.plus(proceeds.times(fx).minus(removedILS));
          p.quantity = p.quantity.minus(q);
          p.costLocal = p.costLocal.minus(removedLocal);
          p.costILS = p.costILS.minus(removedILS);
          p.feesILS = p.feesILS.plus(fees.times(fx));
          if (p.quantity.isZero()) { p.costLocal = ZERO; p.costILS = ZERO; }
          addCash(t.accountId, t.currency, proceeds);
        }
        break;
      }
      case 'split': {
        if (!t.instrumentId || !t.quantity || D(t.quantity).lte(0)) { issue('יחס פיצול חסר או לא תקין'); continue; }
        const p = positions.get(key(t.accountId, t.instrumentId));
        if (p) p.quantity = p.quantity.times(D(t.quantity));
        break;
      }
      case 'dividend': {
        if (!t.instrumentId || !t.amount) { issue('דיבידנד ללא נייר או סכום'); continue; }
        const net = D(t.amount).minus(fees);
        const p = pos(t);
        p.dividendsLocal = p.dividendsLocal.plus(net);
        p.dividendsILS = p.dividendsILS.plus(net.times(fx));
        addCash(t.accountId, t.currency, net);
        break;
      }
      case 'fee': {
        const amt = D(t.amount).plus(fees);
        if (t.instrumentId) {
          const p = pos(t);
          p.feesILS = p.feesILS.plus(amt.times(fx));
          p.realizedLocal = p.realizedLocal.minus(amt);
          p.realizedILS = p.realizedILS.minus(amt.times(fx));
        }
        addCash(t.accountId, t.currency, amt.neg());
        break;
      }
      case 'deposit':
      case 'withdrawal': {
        if (!t.amount) { issue('הפקדה או משיכה ללא סכום'); continue; }
        addCash(t.accountId, t.currency, t.type === 'deposit' ? D(t.amount) : D(t.amount).neg());
        break;
      }
    }
  }
  return { positions: [...positions.values()], cash, issues };
}
