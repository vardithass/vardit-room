import type { Account, FxRate, PriceRecord, Transaction } from '../src/domain/types';

let n = 0;
export const tx = (p: Partial<Transaction> & Pick<Transaction, 'type' | 'date'>): Transaction => ({
  id: `t${++n}`, accountId: 'a1', currency: 'ILS', dataset: 'demo', ...p,
});
export const acc = (p: Partial<Account> = {}): Account => ({
  id: 'a1', name: 'test', broker: 'test', baseCurrency: 'ILS', trackCash: false, dataset: 'demo', ...p,
});
export const price = (instrumentId: string, date: string, close: string, currency = 'ILS', quality: PriceRecord['quality'] = 'cached'): PriceRecord => ({
  instrumentId, date, close, currency, source: 'test', retrievedAt: `${date}T20:00:00Z`, quality, infoClass: 'market',
});
export const fx = (currency: string, date: string, rate: string): FxRate => ({
  pair: `${currency}/ILS`, date, rate, source: 'test', retrievedAt: `${date}T16:00:00Z`,
});
