import type { ISODate } from '../types';
import { daysBetween } from '../dates';

/** Cash flow from the investor's point of view: money paid in is negative, money received is positive. */
export interface CashFlow {
  date: ISODate;
  amount: number;
}

export type XirrResult =
  | { status: 'ok'; rate: number }
  | { status: 'multiple'; rates: number[] }
  | { status: 'none'; reason: string };

const MIN_RATE = -0.99;
const MAX_RATE = 10; // +1,000%
const TOL = 1e-10;

function npvFn(flows: CashFlow[]) {
  const t0 = flows[0]!.date;
  const times = flows.map((f) => daysBetween(t0, f.date) / 365);
  return (r: number) => {
    let s = 0;
    for (let i = 0; i < flows.length; i++) s += flows[i]!.amount / Math.pow(1 + r, times[i]!);
    return s;
  };
}

/** Grid of rates denser near zero, where real portfolio returns live. */
function scanGrid(): number[] {
  const g: number[] = [];
  for (let r = MIN_RATE; r < -0.5; r += 0.01) g.push(r);
  for (let r = -0.5; r < 1; r += 0.0025) g.push(r);
  for (let r = 1; r <= MAX_RATE; r += 0.05) g.push(r);
  return g;
}

/** Newton's method inside a sign-change bracket, falling back to bisection when Newton leaves the bracket. */
function solveInBracket(f: (r: number) => number, lo: number, hi: number): number {
  let flo = f(lo);
  let x = (lo + hi) / 2;
  for (let i = 0; i < 200; i++) {
    const fx = f(x);
    if (Math.abs(fx) < TOL || hi - lo < 1e-12) return x;
    if (Math.sign(fx) === Math.sign(flo)) { lo = x; flo = fx; } else { hi = x; }
    const h = 1e-7;
    const d = (f(x + h) - f(x - h)) / (2 * h);
    let next = d !== 0 ? x - fx / d : NaN;
    if (!Number.isFinite(next) || next <= lo || next >= hi) next = (lo + hi) / 2; // bisection fallback
    x = next;
  }
  return x;
}

/**
 * XIRR with explicit handling of no solution and multiple solutions.
 * Never returns an approximate number in place of a failed calculation.
 */
export function xirr(input: CashFlow[]): XirrResult {
  const flows = [...input].filter((f) => f.amount !== 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (flows.length < 2) return { status: 'none', reason: 'נדרשים לפחות שני תזרימים' };
  const hasNeg = flows.some((f) => f.amount < 0);
  const hasPos = flows.some((f) => f.amount > 0);
  if (!hasNeg || !hasPos) return { status: 'none', reason: 'כל התזרימים באותו סימן – אין פתרון' };
  if (daysBetween(flows[0]!.date, flows[flows.length - 1]!.date) <= 0) {
    return { status: 'none', reason: 'כל התזרימים באותו יום – אין משמעות לתשואה שנתית' };
  }

  const f = npvFn(flows);
  const grid = scanGrid();
  const roots: number[] = [];
  let prevR = grid[0]!;
  let prevV = f(prevR);
  for (let i = 1; i < grid.length; i++) {
    const r = grid[i]!;
    const v = f(r);
    if (!Number.isFinite(v) || !Number.isFinite(prevV)) { prevR = r; prevV = v; continue; }
    if (v === 0) roots.push(r);
    else if (Math.sign(v) !== Math.sign(prevV) && prevV !== 0) roots.push(solveInBracket(f, prevR, r));
    prevR = r;
    prevV = v;
  }
  const unique = roots.filter((r, i) => roots.findIndex((s) => Math.abs(s - r) < 1e-6) === i);
  if (unique.length === 0) return { status: 'none', reason: 'לא נמצא פתרון בטווח 99%- עד 1,000%+' };
  if (unique.length > 1) return { status: 'multiple', rates: unique.sort((a, b) => a - b) };
  return { status: 'ok', rate: unique[0]! };
}
