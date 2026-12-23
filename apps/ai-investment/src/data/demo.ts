import { getDB, newId } from './db';
import { addDays, toISODate } from '../domain/dates';
import type { Instrument, PriceRecord, Transaction } from '../domain/types';

/**
 * Clearly labelled demo portfolio. Stored with dataset='demo' (FX rates with source='demo') and never shown
 * together with real data. All numbers are invented for demonstration.
 */
export async function loadDemo(): Promise<void> {
  const db = getDB();
  await clearDemo();
  const today = toISODate(new Date());
  const acc = { id: newId(), name: 'חשבון הדגמה', broker: 'הדגמה', baseCurrency: 'ILS', trackCash: false, dataset: 'demo' as const };
  const mk = (symbol: string, name: string, currency: string, assetClass: Instrument['assetClass']): Instrument => ({
    id: newId(), symbol, name: `${name} (הדגמה)`, exchange: currency === 'ILS' ? 'TASE' : 'US', currency, assetClass, privateManual: false, dataset: 'demo',
  });
  const nvda = mk('NVDA', 'NVIDIA', 'USD', 'stock');
  const spy = mk('SPY', 'S&P 500 ETF', 'USD', 'etf');
  const tase = mk('TA125', 'קרן מחקה ת"א 125', 'ILS', 'etf');
  tase.privateManual = true;
  let start = addDays(today, -400);
  while ([0, 6].includes(new Date(`${start}T00:00:00Z`).getUTCDay())) start = addDays(start, -1);
  const txs: Transaction[] = [
    { id: newId(), accountId: acc.id, instrumentId: spy.id, type: 'buy', date: start, quantity: '20', price: '480', currency: 'USD', fees: '5', fxRateToILS: '3.70', dataset: 'demo' },
    { id: newId(), accountId: acc.id, instrumentId: nvda.id, type: 'buy', date: addDays(start, 30), quantity: '30', price: '110', currency: 'USD', fees: '5', fxRateToILS: '3.72', dataset: 'demo' },
    { id: newId(), accountId: acc.id, instrumentId: tase.id, type: 'buy', date: addDays(start, 60), quantity: '500', price: '21.5', currency: 'ILS', fees: '10', dataset: 'demo' },
    { id: newId(), accountId: acc.id, instrumentId: nvda.id, type: 'sell', date: addDays(start, 200), quantity: '10', price: '135', currency: 'USD', fees: '5', fxRateToILS: '3.65', dataset: 'demo' },
    { id: newId(), accountId: acc.id, instrumentId: spy.id, type: 'dividend', date: addDays(start, 250), amount: '35', fees: '8.75', currency: 'USD', fxRateToILS: '3.60', dataset: 'demo' },
  ];
  const now = new Date().toISOString();
  const prices: PriceRecord[] = [];
  const fx: { pair: string; date: string; rate: string; source: string; retrievedAt: string }[] = [];
  // Simple deterministic paths for demonstration only.
  for (let d = 0; d <= 400; d += 1) {
    const date = addDays(start, d);
    const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const s = Math.sin(d / 37);
    prices.push({ instrumentId: spy.id, date, close: (480 * (1 + 0.0006 * d + 0.03 * s)).toFixed(2), currency: 'USD', source: 'demo', retrievedAt: now, quality: 'cached', infoClass: 'market' });
    prices.push({ instrumentId: nvda.id, date, close: (110 * (1 + 0.0012 * d + 0.08 * s)).toFixed(2), currency: 'USD', source: 'demo', retrievedAt: now, quality: 'cached', infoClass: 'market' });
    if (wd === 1 || d === 400) prices.push({ instrumentId: tase.id, date, close: (21.5 * (1 + 0.0004 * d)).toFixed(2), currency: 'ILS', source: 'manual', retrievedAt: now, quality: 'manual', infoClass: 'market' });
    fx.push({ pair: 'USD/ILS', date, rate: (3.7 - 0.0004 * d + 0.02 * Math.cos(d / 29)).toFixed(4), source: 'demo', retrievedAt: now });
  }
  await db.transaction('rw', [db.accounts, db.instruments, db.transactions, db.prices, db.fxRates], async () => {
    await db.accounts.add(acc);
    await db.instruments.bulkAdd([nvda, spy, tase]);
    await db.transactions.bulkAdd(txs);
    await db.prices.bulkAdd(prices);
    await db.fxRates.bulkAdd(fx);
  });
}

export async function clearDemo(): Promise<void> {
  const db = getDB();
  await db.transaction('rw', [db.accounts, db.instruments, db.transactions, db.prices, db.fxRates, db.importBatches], async () => {
    const ids = (await db.instruments.where('dataset').equals('demo').toArray()).map((i) => i.id);
    await db.prices.where('instrumentId').anyOf(ids).delete();
    await db.instruments.where('dataset').equals('demo').delete();
    await db.transactions.where('dataset').equals('demo').delete();
    await db.accounts.where('dataset').equals('demo').delete();
    await db.fxRates.filter((r) => r.source === 'demo').delete();
  });
}
