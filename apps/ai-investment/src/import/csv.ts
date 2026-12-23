import Papa from 'papaparse';
import { parseNumber } from '../domain/money';
import { parseDate } from '../domain/dates';
import type { Dataset, ISODate, TransactionType } from '../domain/types';
import { isValidSymbol } from '../security/privacy';

export const FIELDS = ['date', 'type', 'symbol', 'name', 'quantity', 'price', 'amount', 'currency', 'fees', 'fxRate'] as const;
export type Field = (typeof FIELDS)[number];
export type Mapping = Partial<Record<Field, string>>;

export const FIELD_LABELS: Record<Field, string> = {
  date: 'תאריך', type: 'סוג פעולה', symbol: 'סימול', name: 'שם נייר', quantity: 'כמות', price: 'מחיר ליחידה',
  amount: 'סכום', currency: 'מטבע', fees: 'עמלה', fxRate: 'שער המרה לשקל',
};

/** Israeli broker exports are often windows-1255; try strict UTF-8 first. */
export function decodeBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1255').decode(bytes);
  }
}

export interface ParsedCsv { headers: string[]; rows: Record<string, string>[] }

export function parseCsv(text: string): ParsedCsv {
  const r = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim() });
  return { headers: (r.meta.fields ?? []).filter(Boolean), rows: r.data };
}

const HINTS: Record<Field, string[]> = {
  date: ['תאריך', 'date', 'ערך'],
  type: ['סוג', 'פעולה', 'type', 'action'],
  symbol: ['סימול', 'symbol', 'ticker', 'מס נייר', 'מספר נייר'],
  name: ['שם', 'name', 'נייר'],
  quantity: ['כמות', 'quantity', 'qty', 'units', 'יחידות'],
  price: ['שער', 'מחיר', 'price'],
  amount: ['סכום', 'amount', 'תמורה', 'total'],
  currency: ['מטבע', 'currency'],
  fees: ['עמלה', 'fee', 'commission'],
  fxRate: ['שער המרה', 'שער חליפין', 'fx', 'exchange rate'],
};

/** Best-effort suggestion; the user confirms every column in the wizard. */
export function guessMapping(headers: string[]): Mapping {
  const m: Mapping = {};
  const used = new Set<string>();
  // Longer, more specific hints first (e.g. "שער המרה" before "שער").
  const order: Field[] = ['fxRate', 'currency', 'fees', 'quantity', 'symbol', 'type', 'date', 'amount', 'price', 'name'];
  for (const f of order) {
    const h = headers.find((x) => !used.has(x) && HINTS[f].some((k) => x.toLowerCase().includes(k.toLowerCase())));
    if (h) { m[f] = h; used.add(h); }
  }
  return m;
}

const TYPE_WORDS: [TransactionType, string[]][] = [
  ['buy', ['קניה', 'קנייה', 'buy', 'purchase']],
  ['sell', ['מכירה', 'sell', 'sale']],
  ['dividend', ['דיבידנד', 'dividend']],
  ['fee', ['עמלה', 'דמי', 'fee', 'commission']],
  ['deposit', ['הפקדה', 'deposit']],
  ['withdrawal', ['משיכה', 'withdrawal']],
  ['split', ['פיצול', 'split']],
];
export function parseType(raw: string): TransactionType | null {
  const s = raw.trim().toLowerCase();
  for (const [t, words] of TYPE_WORDS) if (words.some((w) => s.includes(w))) return t;
  return null;
}

const CURRENCY_WORDS: Record<string, string> = { '₪': 'ILS', 'ש"ח': 'ILS', 'שח': 'ILS', 'שקל': 'ILS', $: 'USD', 'דולר': 'USD', '€': 'EUR', 'אירו': 'EUR', 'יורו': 'EUR' };
export function parseCurrency(raw: string | undefined, fallback: string): string | null {
  const s = (raw ?? '').trim();
  if (!s) return fallback;
  if (/^[A-Za-z]{3}$/.test(s)) return s.toUpperCase();
  for (const [k, v] of Object.entries(CURRENCY_WORDS)) if (s.includes(k)) return v;
  return null;
}

export interface DraftTransaction {
  row: number;
  type: TransactionType;
  date: ISODate;
  symbol?: string;
  name?: string;
  quantity?: string;
  price?: string;
  amount?: string;
  currency: string;
  fees?: string;
  fxRateToILS?: string;
}

export interface RowError { row: number; messages: string[] }
export interface MapResult { drafts: DraftTransaction[]; errors: RowError[] }

export function mapRows(rows: Record<string, string>[], mapping: Mapping, defaultCurrency = 'ILS'): MapResult {
  const drafts: DraftTransaction[] = [];
  const errors: RowError[] = [];
  const get = (r: Record<string, string>, f: Field) => (mapping[f] ? (r[mapping[f]!] ?? '').trim() : '');

  rows.forEach((r, i) => {
    const row = i + 2; // header is line 1
    const msgs: string[] = [];
    const date = parseDate(get(r, 'date'));
    if (!date) msgs.push('תאריך לא תקין');
    const type = parseType(get(r, 'type'));
    if (!type) msgs.push(`סוג פעולה לא מזוהה: "${get(r, 'type')}"`);
    const currency = parseCurrency(get(r, 'currency'), defaultCurrency);
    if (!currency) msgs.push(`מטבע לא מזוהה: "${get(r, 'currency')}"`);
    const num = (f: Field, label: string, required: boolean, positive = true) => {
      const raw = get(r, f);
      if (!raw) { if (required) msgs.push(`חסר ${label}`); return undefined; }
      const d = parseNumber(raw);
      if (!d) { msgs.push(`${label} לא תקין: "${raw}"`); return undefined; }
      return (positive ? d.abs() : d).toString();
    };
    const symbol = get(r, 'symbol').toUpperCase() || undefined;
    const needsInstrument = type === 'buy' || type === 'sell' || type === 'dividend' || type === 'split';
    if (needsInstrument && !symbol) msgs.push('חסר סימול');
    if (symbol && !isValidSymbol(symbol)) msgs.push(`סימול לא תקין: "${symbol}"`);
    const isTrade = type === 'buy' || type === 'sell';
    const quantity = num('quantity', 'כמות', isTrade || type === 'split');
    const price = num('price', 'מחיר', isTrade);
    const amount = num('amount', 'סכום', type === 'dividend' || type === 'fee' || type === 'deposit' || type === 'withdrawal');
    const fees = num('fees', 'עמלה', false);
    const fxRateToILS = num('fxRate', 'שער המרה', false);
    if (currency && currency !== 'ILS' && !fxRateToILS) msgs.push('עסקה במטבע זר ללא שער המרה לשקל');

    if (msgs.length) { errors.push({ row, messages: msgs }); return; }
    drafts.push({
      row, type: type!, date: date!, currency: currency!, symbol, name: get(r, 'name') || undefined,
      quantity, price, amount, fees, fxRateToILS,
    });
  });
  return { drafts, errors };
}

export interface ImportOptions { accountId: string; fileName: string; profile: string; dataset: Dataset }
