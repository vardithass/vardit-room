import { describe, expect, it } from 'vitest';
import { periodReturn, valuePortfolio } from '../src/domain/portfolio/valuation';
import { decomposeFx } from '../src/domain/fx/fx';
import { D } from '../src/domain/money';
import { acc, fx, price, tx } from './fixtures';

describe('FX decomposition', () => {
  it('splits asset and currency returns: 1.21 = 1.10 × 1.10', () => {
    const d = decomposeFx(D(1100), D(1000), D(4235), D(3500))!;
    expect(d.assetReturn.toNumber()).toBeCloseTo(0.1, 12);
    expect(d.fxReturn.toNumber()).toBeCloseTo(0.1, 12);
    expect(d.crossTerm.toNumber()).toBeCloseTo(0.01, 12);
    expect(d.totalILS.toNumber()).toBeCloseTo(0.21, 12);
  });
});

describe('valuation', () => {
  const txs = [tx({ type: 'buy', date: '2025-01-02', instrumentId: 'U', quantity: '10', price: '100', currency: 'USD', fxRateToILS: '3.5' })];

  it('values a USD position in ILS with the decomposition', () => {
    const v = valuePortfolio(txs, [acc()], [price('U', '2025-03-03', '110', 'USD')], [fx('USD', '2025-03-03', '3.85')], '2025-03-03');
    expect(v.missing).toEqual([]);
    expect(v.totalILS!.toString()).toBe('4235');
    expect(v.positions[0]!.fx!.fxReturn.toNumber()).toBeCloseTo(0.1, 12);
  });

  it('missing price → total is null, with the reason; never filled in', () => {
    const v = valuePortfolio(txs, [acc()], [], [fx('USD', '2025-03-03', '3.85')], '2025-03-03');
    expect(v.totalILS).toBeNull();
    expect(v.missing[0]!.reason).toBe('אין מחיר');
  });

  it('stale exchange rate is not used', () => {
    const v = valuePortfolio(txs, [acc()], [price('U', '2025-03-03', '110', 'USD')], [fx('USD', '2025-02-01', '3.85')], '2025-03-03');
    expect(v.totalILS).toBeNull();
    expect(v.missing[0]!.reason).toBe('שער המרה ישן');
  });

  it('unconfirmed outlier prices are ignored', () => {
    const v = valuePortfolio(
      [tx({ type: 'buy', date: '2025-01-02', instrumentId: 'X', quantity: '1', price: '100' })], [acc()],
      [price('X', '2025-01-02', '100'), price('X', '2025-01-03', '300', 'ILS', 'outlier')], [], '2025-01-03',
    );
    expect(v.totalILS!.toString()).toBe('100');
  });

  it('period TWR ignores the money added mid-period (account without cash tracking)', () => {
    const t = [
      tx({ type: 'buy', date: '2025-01-01', instrumentId: 'X', quantity: '1', price: '100' }),
      tx({ type: 'buy', date: '2025-01-02', instrumentId: 'X', quantity: '1', price: '110' }),
    ];
    const p = [price('X', '2025-01-01', '100'), price('X', '2025-01-02', '110'), price('X', '2025-01-03', '115.5')];
    const r = periodReturn(t, [acc()], p, [], '2025-01-01', '2025-01-03');
    expect(r.twr.status).toBe('ok');
    if (r.twr.status === 'ok') expect(r.twr.twr).toBeCloseTo(0.155, 10); // 1.10 × 1.05 − 1
  });

  it('cash-tracking account: deposits are the only external flows', () => {
    const a = acc({ trackCash: true });
    const t = [
      tx({ type: 'deposit', date: '2025-01-01', amount: '1000' }),
      tx({ type: 'buy', date: '2025-01-01', instrumentId: 'X', quantity: '10', price: '100' }),
    ];
    const v = valuePortfolio(t, [a], [price('X', '2025-01-05', '105')], [], '2025-01-05');
    expect(v.cashILS.toString()).toBe('0');
    expect(v.totalILS!.toString()).toBe('1050');
  });
});

describe('trade price as a market price', () => {
  it('a buy on a day with no stored price is valued at its execution price, not left missing', () => {
    const t = [tx({ type: 'buy', date: '2025-01-05', instrumentId: 'X', quantity: '2', price: '50' })];
    const v = valuePortfolio(t, [acc()], [], [], '2025-01-05');
    expect(v.totalILS!.toString()).toBe('100');
    expect(v.positions[0]!.priceSource).toBe('trade');
  });
  it('a stored price on the same date wins over the trade price', () => {
    const t = [tx({ type: 'buy', date: '2025-01-05', instrumentId: 'X', quantity: '2', price: '50' })];
    const v = valuePortfolio(t, [acc()], [price('X', '2025-01-05', '51')], [], '2025-01-05');
    expect(v.totalILS!.toString()).toBe('102');
  });
});

describe('trade price is never used as a stale current value', () => {
  it('a January trade price is not used to value the position in March', () => {
    const t = [tx({ type: 'buy', date: '2025-01-05', instrumentId: 'X', quantity: '2', price: '50' })];
    const v = valuePortfolio(t, [acc()], [], [], '2025-03-05');
    expect(v.totalILS).toBeNull();
  });
});
