import { getDB } from '../data/db';
import { loadSettings } from '../data/settings';
import { symbolsAllowedToLeave } from '../security/privacy';
import { getToken } from './session';
import { isOutlier } from '../domain/quality/quality';
import { toISODate } from '../domain/dates';
import type { Dataset, PriceRecord } from '../domain/types';

export interface RefreshResult { updated: number; unavailable: string[]; outliers: string[]; tier?: string; error?: string }

/** Fetches prices through the authenticated proxy for the symbols the privacy filter allows. */
export async function refreshPrices(dataset: Dataset): Promise<RefreshResult> {
  const db = getDB();
  const settings = await loadSettings();
  const instruments = await db.instruments.where('dataset').equals(dataset).toArray();
  const symbols = symbolsAllowedToLeave(instruments, settings.privateMode);
  if (!symbols.length) return { updated: 0, unavailable: [], outliers: [], error: settings.privateMode ? 'מצב פרטי מלא – מחירים מוזנים ידנית' : 'אין ניירות לעדכון' };
  const token = await getToken();
  if (!token) return { updated: 0, unavailable: [], outliers: [], error: 'נדרשת כניסה עם Passkey בהגדרות' };

  const r = await fetch('/api/prices', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ symbols }),
  });
  if (!r.ok) return { updated: 0, unavailable: [], outliers: [], error: r.status === 401 ? 'פג תוקף הכניסה' : r.status === 429 ? 'חריגה ממכסת הבקשות' : `שגיאת שרת ${r.status}` };
  const body = (await r.json()) as { quotes: Record<string, { price: string; date: string; source: string; fetchedAt: string }>; unavailable: string[]; tier: string };

  let updated = 0;
  const outliers: string[] = [];
  for (const inst of instruments) {
    const q = body.quotes[(inst.providerSymbols?.default ?? inst.symbol).toUpperCase()];
    if (!q) continue;
    const prev = await db.prices.where('instrumentId').equals(inst.id).filter((p) => p.date < q.date && p.quality !== 'outlier').reverse().sortBy('date').then((a) => a[0] ?? null);
    const splitBetween = prev ? (await db.transactions.where('instrumentId').equals(inst.id).filter((t) => t.type === 'split' && t.date > prev.date && t.date <= q.date).count()) > 0 : false;
    const rec: PriceRecord = {
      instrumentId: inst.id, date: q.date, close: q.price, currency: inst.currency, source: q.source,
      retrievedAt: q.fetchedAt, quality: q.source.endsWith(':cache') ? 'cached' : 'live', infoClass: 'market',
    };
    if (isOutlier(prev, rec, splitBetween, settings.thresholds)) { rec.quality = 'outlier'; outliers.push(inst.symbol); }
    await db.prices.where('[instrumentId+date]').equals([inst.id, q.date]).filter((p) => p.source !== 'manual').delete();
    await db.prices.add(rec);
    updated++;
  }
  return { updated, unavailable: body.unavailable, outliers, tier: body.tier };
}

/** Manual price (private instruments, TASE securities, or any override). Marked 'manual' with its date. */
export async function setManualPrice(instrumentId: string, close: string, date = toISODate(new Date())) {
  const db = getDB();
  const inst = await db.instruments.get(instrumentId);
  if (!inst) throw new Error('נייר לא נמצא');
  await db.prices.where('[instrumentId+date]').equals([instrumentId, date]).filter((p) => p.source === 'manual').delete();
  await db.prices.add({ instrumentId, date, close, currency: inst.currency, source: 'manual', retrievedAt: new Date().toISOString(), quality: 'manual', infoClass: 'market' });
}

/** Confirms a quarantined outlier after the user checked it. */
export async function confirmOutlier(priceId: number) {
  await getDB().prices.update(priceId, { quality: 'cached' });
}

/**
 * Bank of Israel representative rates via Frankfurter (public, no key, no personal data – called directly).
 * https://api.frankfurter.dev/v2/providers/boi/rates
 */
export async function refreshFx(currencies: string[], from?: string): Promise<number> {
  const db = getDB();
  let n = 0;
  for (const cur of currencies.filter((c) => c !== 'ILS')) {
    const qs = new URLSearchParams({ base: cur, quotes: 'ILS', ...(from ? { from } : {}) });
    const r = await fetch(`https://api.frankfurter.dev/v2/providers/boi/rates?${qs}`);
    if (!r.ok) continue;
    const j = (await r.json()) as unknown;
    const items = (Array.isArray(j) ? j : ((j as { rates?: unknown[] }).rates ?? [])) as { date: string; base: string; quote: string; rate: number }[];
    for (const it of items) {
      if (it.quote !== 'ILS' || !(it.rate > 0)) continue;
      const pair = `${it.base}/ILS`;
      // An official rate replaces the broker rate that came with a portfolio file.
      await db.fxRates.where('[pair+date]').equals([pair, it.date]).filter((x) => x.source === 'snapshot').delete();
      if ((await db.fxRates.where('[pair+date]').equals([pair, it.date]).count()) > 0) continue;
      await db.fxRates.add({ pair, date: it.date, rate: String(it.rate), source: 'boi', retrievedAt: new Date().toISOString() });
      n++;
    }
  }
  return n;
}

export async function setManualFx(currency: string, rate: string, date = toISODate(new Date())) {
  const db = getDB();
  const pair = `${currency}/ILS`;
  await db.fxRates.where('[pair+date]').equals([pair, date]).delete();
  await db.fxRates.add({ pair, date, rate, source: 'manual', retrievedAt: new Date().toISOString() });
}
