import { getDB, newId } from './db';
import { D, parseNumber } from '../domain/money';
import { isValidISODate } from '../domain/dates';
import { ESTIMATE_BASE, type EstimateBase } from '../domain/portfolio/estimate';
import { isValidSymbol } from '../security/privacy';
import type { AssetClass, Dataset, GroupId, Instrument } from '../domain/types';

/**
 * Private portfolio file: the state of the portfolio on one day (opening balances, prices, explanations).
 * It is read on the device only. Loading a newer file replaces the previous opening balances.
 */
const FORMAT = 'aii-portfolio';
const GROUPS: GroupId[] = ['broad', 'tech', 'israel', 'bonds', 'bitcoin', 'themes', 'other'];
const CLASSES: AssetClass[] = ['stock', 'etf', 'bond', 'fund', 'cash', 'other'];

export interface SnapshotHolding {
  symbol: string; name: string; currency: string; quantity: string; avgCost: string; price: string;
  group: GroupId; assetClass: AssetClass; autoPrice: boolean; about?: string; tags?: string[];
  proxy?: { symbol: string; date: string; fx: boolean };
}
export interface Snapshot { format: typeof FORMAT; version: 1; asOf: string; fx: Record<string, string>; holdings: SnapshotHolding[]; estimateBase?: EstimateBase }

export function parseSnapshot(text: string): Snapshot {
  let raw: Partial<Snapshot>;
  try { raw = JSON.parse(text) as Partial<Snapshot>; } catch { throw new Error('זה לא קובץ תיק תקין'); }
  if (raw?.format !== FORMAT || raw.version !== 1) throw new Error('זה לא קובץ תיק תקין');
  if (!raw.asOf || !isValidISODate(raw.asOf)) throw new Error('חסר תאריך בקובץ');
  if (!Array.isArray(raw.holdings) || !raw.holdings.length) throw new Error('אין ניירות בקובץ');
  const fx = raw.fx ?? {};
  const positive = (v: unknown) => typeof v === 'string' && !!parseNumber(v)?.gt(0);
  const seen = new Set<string>();
  for (const h of raw.holdings) {
    const bad = (m: string) => new Error(`${h?.name ?? 'נייר'}: ${m}`);
    if (!h?.symbol || !h.name) throw bad('חסר שם');
    if (seen.has(h.symbol)) throw bad('מופיע פעמיים');
    seen.add(h.symbol);
    if (!positive(h.quantity) || !positive(h.avgCost) || !positive(h.price)) throw bad('כמות או מחיר לא תקינים');
    if (!/^[A-Z]{3}$/.test(h.currency)) throw bad('מטבע לא תקין');
    if (h.currency !== 'ILS' && !positive(fx[h.currency])) throw bad('חסר שער מטבע');
    if (!GROUPS.includes(h.group) || !CLASSES.includes(h.assetClass)) throw bad('סוג לא מוכר');
    if (h.proxy && (!isValidSymbol(h.proxy.symbol) || !isValidISODate(h.proxy.date) || typeof h.proxy.fx !== 'boolean')) throw bad('מדד ייחוס לא תקין');
  }
  const base = raw.estimateBase;
  if (raw.holdings.some((h) => h.proxy) && !(positive(base?.usd) && base?.closes && Object.values(base.closes).every(positive))) throw new Error('חסרים נתוני הייחוס לאומדן');
  return raw as Snapshot;
}

export async function loadSnapshot(s: Snapshot, dataset: Dataset = 'real'): Promise<number> {
  const db = getDB();
  const now = new Date().toISOString();
  return db.transaction('rw', [db.accounts, db.instruments, db.transactions, db.prices, db.fxRates, db.settings], async () => {
    const accounts = await db.accounts.where('dataset').equals(dataset).toArray();
    const all = await db.transactions.where('dataset').equals(dataset).toArray();
    const openings = all.filter((t) => t.type === 'opening');
    let accountId = openings[0]?.accountId ?? accounts[0]?.id;
    if (!accountId) {
      accountId = newId();
      await db.accounts.add({ id: accountId, name: 'התיק שלי', broker: '', baseCurrency: 'ILS', trackCash: false, dataset });
    }
    const bySymbol = new Map((await db.instruments.where('dataset').equals(dataset).toArray()).map((i) => [i.symbol, i]));
    // The file already includes every purchase made so far; counting a separate trade too would double it.
    const traded = new Set(all.filter((t) => t.type !== 'opening' && t.instrumentId && t.date <= s.asOf).map((t) => t.instrumentId));
    const clash = s.holdings.find((h) => traded.has(bySymbol.get(h.symbol)?.id));
    if (clash) throw new Error(`${clash.name}: כבר יש עסקה באפליקציה. כדי שלא ייספר פעמיים, מוחקים אותה קודם ב"תפריט" ← "עסקאות".`);

    await db.transactions.bulkDelete(openings.map((t) => t.id));
    for (const h of s.holdings) {
      const old = bySymbol.get(h.symbol);
      const inst: Instrument = {
        id: old?.id ?? newId(), symbol: h.symbol, name: h.name, exchange: old?.exchange ?? '', currency: h.currency, assetClass: h.assetClass,
        // A choice to keep an instrument private is never undone by a file.
        privateManual: old?.privateManual || !h.autoPrice, group: h.group, about: h.about, tags: h.tags, proxy: h.proxy, dataset,
      };
      await db.instruments.put(inst);
      const fx = h.currency === 'ILS' ? undefined : s.fx[h.currency];
      await db.transactions.add({
        id: newId(), accountId, instrumentId: inst.id, type: 'opening', date: s.asOf, quantity: h.quantity, price: h.avgCost,
        amount: D(h.quantity).times(h.price).toString(), currency: h.currency, fxRateToILS: fx, dataset,
      });
      await db.prices.where('[instrumentId+date]').equals([inst.id, s.asOf]).filter((p) => p.source === 'manual').delete();
      // The new file is the truth from its date on; estimates start again from it.
      await db.prices.where('instrumentId').equals(inst.id).filter((p) => p.quality === 'estimated' && p.date >= s.asOf).delete();
      await db.prices.add({
        instrumentId: inst.id, date: s.asOf, close: h.price, currency: h.currency, source: 'manual', retrievedAt: now, quality: 'manual', infoClass: 'market',
      });
    }
    for (const [cur, rate] of Object.entries(s.fx)) {
      const pair = `${cur}/ILS`;
      if (!(await db.fxRates.where('[pair+date]').equals([pair, s.asOf]).count())) await db.fxRates.add({ pair, date: s.asOf, rate, source: 'snapshot', retrievedAt: now });
    }
    await db.settings.put({ key: ESTIMATE_BASE, value: s.estimateBase ? { ...s.estimateBase, asOf: s.asOf } : null });
    return s.holdings.length;
  });
}
