import { getDB } from '../data/db';
import { loadSettings, saveSetting } from '../data/settings';
import { proxySymbols, symbolsAllowedToLeave } from '../security/privacy';
import { getToken } from './session';
import { isOutlier } from '../domain/quality/quality';
import { toISODate } from '../domain/dates';
import { rateToILS } from '../domain/fx/fx';
import { closeKey, estimateClose, ESTIMATE_BASE, type StoredBase } from '../domain/portfolio/estimate';
import type { Dataset, Instrument, PriceRecord } from '../domain/types';

export interface RefreshResult { updated: number; estimated?: number; unavailable: string[]; outliers: string[]; tier?: string; error?: string }

/** Fetches prices through the authenticated proxy for the symbols the privacy filter allows. */
export async function refreshPrices(dataset: Dataset): Promise<RefreshResult> {
  const db = getDB();
  const settings = await loadSettings();
  const instruments = await db.instruments.where('dataset').equals(dataset).toArray();
  const proxies = proxySymbols(instruments, settings.privateMode);
  const symbols = [...new Set([...symbolsAllowedToLeave(instruments, settings.privateMode), ...proxies])].sort();
  const base = ((await db.settings.get(ESTIMATE_BASE))?.value as StoredBase | null | undefined) ?? null;
  const missing = new Map<string, { symbol: string; date: string }>();
  if (base && proxies.length) for (const i of instruments) if (i.proxy && !base.closes[closeKey(i.proxy)]) missing.set(closeKey(i.proxy), { symbol: i.proxy.symbol, date: i.proxy.date });
  if (!symbols.length) return { updated: 0, unavailable: [], outliers: [], error: settings.privateMode ? 'מצב פרטי מלא – מחירים מוזנים ידנית' : 'אין ניירות לעדכון' };
  const token = await getToken();
  if (!token) return { updated: 0, unavailable: [], outliers: [], error: 'נדרשת כניסה עם Passkey בהגדרות' };

  const r = await fetch('/api/prices', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ symbols, ...(missing.size ? { closes: [...missing.values()].slice(0, 8) } : {}) }),
  });
  if (!r.ok) return { updated: 0, unavailable: [], outliers: [], error: r.status === 401 ? 'פג תוקף הכניסה' : r.status === 429 ? 'חריגה ממכסת הבקשות' : `שגיאת שרת ${r.status}` };
  const body = (await r.json()) as { quotes: Record<string, { price: string; date: string; source: string; fetchedAt: string }>; unavailable: string[]; closes?: Record<string, string>; tier: string };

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
  const own = new Set(instruments.filter((i) => !i.privateManual).map((i) => i.symbol));
  const estimated = base ? await saveEstimates(instruments, { ...base, closes: { ...base.closes, ...body.closes } }, body.quotes) : 0;
  return { updated, estimated, unavailable: body.unavailable.filter((s) => own.has(s)), outliers, tier: body.tier };
}

/** Prices without a free source move with a fund on the same index, from the last real price. Always marked as an estimate. */
async function saveEstimates(instruments: Instrument[], base: StoredBase, quotes: Record<string, { price: string; date: string }>): Promise<number> {
  const db = getDB();
  await db.settings.put({ key: ESTIMATE_BASE, value: base });
  const rates = await db.fxRates.toArray();
  let n = 0;
  for (const inst of instruments) {
    const q = inst.proxy && quotes[inst.proxy.symbol];
    const from = inst.proxy && base.closes[closeKey(inst.proxy)];
    if (!inst.proxy || !q || !from || q.date <= inst.proxy.date) continue;
    const real = (await db.prices.where('instrumentId').equals(inst.id).filter((p) => p.source === 'manual').toArray()).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    // A price typed in by hand after the file has no matching index level, so it is left alone.
    if (!real || real.date !== base.asOf) continue;
    const usd = inst.proxy.fx ? rateToILS(rates.filter((r) => r.source !== 'demo'), 'USD', toISODate(new Date())) : null;
    if (inst.proxy.fx && (!usd || usd.stale)) continue;
    const close = estimateClose(real.close, from, q.price, usd ? { from: base.usd, to: usd.rate.toString() } : null);
    if (!close) continue;
    const date = q.date > base.asOf ? q.date : base.asOf;
    await db.prices.where('[instrumentId+date]').equals([inst.id, date]).filter((p) => p.quality === 'estimated').delete();
    await db.prices.add({ instrumentId: inst.id, date, close, currency: inst.currency, source: `estimate:${inst.proxy.symbol}`, retrievedAt: new Date().toISOString(), quality: 'estimated', infoClass: 'assessment' });
    n++;
  }
  return n;
}

const SYNC_EVERY_MS = 10 * 60_000;
export type SyncState = 'idle' | 'busy' | 'signin' | 'failed';
/** Runs when the app opens or returns to the screen. Never opens a sign-in prompt by itself. */
export async function autoSync(force = false): Promise<SyncState> {
  const db = getDB();
  const s = await loadSettings();
  if (s.dataset !== 'real') return 'idle';
  const instruments = await db.instruments.where('dataset').equals('real').toArray();
  if (!instruments.length) return 'idle';
  if (!force && s.lastSyncAt && Date.now() - Date.parse(s.lastSyncAt) < SYNC_EVERY_MS) return 'idle';
  try {
    await refreshFx([...new Set(['USD', ...instruments.map((i) => i.currency)])]).catch(() => 0);
    if (s.privateMode || !(symbolsAllowedToLeave(instruments, false).length + proxySymbols(instruments, false).length)) return 'idle';
    if (!(await getToken())) return 'signin';
    const r = await refreshPrices('real');
    if (r.error) return 'failed';
    await saveSetting('lastSyncAt', new Date().toISOString());
    return 'idle';
  } catch { return 'failed'; }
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
