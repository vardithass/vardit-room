import type { ISODate } from '../types';

/**
 * One valuation point. `value` is the portfolio value at the end of `date`, after that day's flows.
 * `flow` is the external flow on that date (money in > 0, money out < 0), treated as arriving at the END of the day,
 * because trades are executed at that day's price:  r_i = (V_i − CF_i) / V_{i−1} − 1,  TWR = Π(1 + r_i) − 1.
 * Exception: from an empty portfolio, the day's return is V_i / CF_i − 1 (the first money in is the base).
 */
export interface ValuationPoint {
  date: ISODate;
  value: number;
  flow: number;
}

export type TwrResult = { status: 'ok'; twr: number } | { status: 'none'; reason: string };

export function twr(points: ValuationPoint[]): TwrResult {
  if (points.length < 2) return { status: 'none', reason: 'נדרשות לפחות שתי נקודות הערכה' };
  const sorted = [...points].sort((a, b) => (a.date < b.date ? -1 : 1));
  let growth = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    const before = cur.value - cur.flow;
    if (prev.value === 0) {
      // Empty portfolio before this point (the period starts before the first purchase).
      // The first money in is the base for that day, so a purchase commission counts as a loss.
      if (cur.flow > 0) { growth *= cur.value / cur.flow; continue; }
      if (Math.abs(before) < 1e-9) continue;
      return { status: 'none', reason: `שינוי שווי בתיק ריק בתאריך ${cur.date}` };
    }
    if (prev.value < 0) return { status: 'none', reason: `שווי שלילי בתאריך ${prev.date}` };
    growth *= before / prev.value;
  }
  return { status: 'ok', twr: growth - 1 };
}
