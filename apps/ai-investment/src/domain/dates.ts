import type { ISODate } from './types';

export const toISODate = (d: Date): ISODate => d.toISOString().slice(0, 10);

export function isValidISODate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && toISODate(d) === s;
}

export function daysBetween(a: ISODate, b: ISODate): number {
  return (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
}

export function addDays(d: ISODate, n: number): ISODate {
  return toISODate(new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000));
}

/** Mon–Fri trading days strictly after `from` up to and including `to`. Holidays are not modelled. */
export function tradingDaysBetween(from: ISODate, to: ISODate): number {
  let count = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) count++;
  }
  return count;
}

/** Parse common CSV date formats: YYYY-MM-DD, DD/MM/YYYY, DD.MM.YYYY, DD-MM-YYYY (Israeli day-first). */
export function parseDate(raw: string): ISODate | null {
  const s = raw.trim();
  if (isValidISODate(s)) return s;
  const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})$/.exec(s);
  if (!m) return null;
  const [, dd, mm, yy] = m as unknown as [string, string, string, string];
  const year = yy.length === 2 ? `20${yy}` : yy;
  const iso = `${year}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  return isValidISODate(iso) ? iso : null;
}
