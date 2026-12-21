import Decimal from 'decimal.js';

Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_EVEN });

export { Decimal };
export const D = (v: Decimal.Value | undefined | null): Decimal => new Decimal(v ?? 0);
export const ZERO = new Decimal(0);

/** Parse a user/CSV number: tolerates thousands separators, spaces, currency signs, (x) negatives. */
export function parseNumber(raw: string): Decimal | null {
  let s = raw.trim();
  if (s === '') return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[₪$€£\s\u200e\u200f]/g, '').replace(/,/g, '');
  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  if (!/^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(s)) return null;
  const d = new Decimal(s);
  return negative ? d.neg() : d;
}

export function formatMoney(v: Decimal | null | undefined, currency: string, digits = 2): string {
  if (v == null) return '—';
  return new Intl.NumberFormat('he-IL', {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(v.toNumber());
}

export function formatPct(v: Decimal | number | null | undefined, digits = 2): string {
  if (v == null) return '—';
  const n = typeof v === 'number' ? v : v.toNumber();
  return `${n >= 0 ? '+' : ''}${(n * 100).toFixed(digits)}%`;
}
