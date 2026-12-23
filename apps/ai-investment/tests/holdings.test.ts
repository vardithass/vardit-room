import { describe, expect, it } from 'vitest';
import { buildLedger } from '../src/domain/portfolio/holdings';
import { tx } from './fixtures';

describe('holdings – average cost', () => {
  it('several buys and a partial sell: cost, realized, remaining', () => {
    const l = buildLedger([
      tx({ type: 'buy', date: '2025-01-02', instrumentId: 'X', quantity: '10', price: '100', fees: '10' }),
      tx({ type: 'buy', date: '2025-02-02', instrumentId: 'X', quantity: '10', price: '120' }),
      tx({ type: 'sell', date: '2025-03-02', instrumentId: 'X', quantity: '5', price: '130', fees: '5' }),
    ]);
    const p = l.positions[0]!;
    expect(l.issues).toEqual([]);
    expect(p.quantity.toString()).toBe('15');
    expect(p.costLocal.toString()).toBe('1657.5'); // 2210 − 5 × 110.5
    expect(p.realizedLocal.toString()).toBe('92.5'); // 645 − 552.5
  });

  it('stock split changes quantity, not total cost', () => {
    const l = buildLedger([
      tx({ type: 'buy', date: '2025-01-02', instrumentId: 'X', quantity: '10', price: '400' }),
      tx({ type: 'split', date: '2025-06-01', instrumentId: 'X', quantity: '4' }),
    ]);
    expect(l.positions[0]!.quantity.toString()).toBe('40');
    expect(l.positions[0]!.costLocal.toString()).toBe('4000');
  });

  it('dividends (net of withholding) and fees are tracked without touching cost', () => {
    const l = buildLedger([
      tx({ type: 'buy', date: '2025-01-02', instrumentId: 'X', quantity: '10', price: '100' }),
      tx({ type: 'dividend', date: '2025-04-01', instrumentId: 'X', amount: '50', fees: '12.5' }),
      tx({ type: 'fee', date: '2025-05-01', instrumentId: 'X', amount: '3' }),
    ]);
    const p = l.positions[0]!;
    expect(p.dividendsLocal.toString()).toBe('37.5');
    expect(p.realizedLocal.toString()).toBe('-3');
    expect(p.costLocal.toString()).toBe('1000');
  });

  it('foreign currency: ILS cost uses the rate of the purchase date', () => {
    const l = buildLedger([
      tx({ type: 'buy', date: '2025-01-02', instrumentId: 'U', quantity: '10', price: '100', currency: 'USD', fxRateToILS: '3.5' }),
      tx({ type: 'buy', date: '2025-02-02', instrumentId: 'U', quantity: '10', price: '100', currency: 'USD', fxRateToILS: '3.7' }),
    ]);
    expect(l.positions[0]!.costILS.toString()).toBe('7200');
  });

  it('reports, and does not guess, invalid transactions', () => {
    const l = buildLedger([
      tx({ type: 'buy', date: '2025-01-02', instrumentId: 'X', quantity: '1', price: '10' }),
      tx({ type: 'sell', date: '2025-01-03', instrumentId: 'X', quantity: '2', price: '10' }),
      tx({ type: 'buy', date: '2025-01-04', instrumentId: 'U', quantity: '1', price: '10', currency: 'USD' }),
    ]);
    expect(l.issues.map((i) => i.message)).toEqual([
      'מכירה של יותר יחידות ממה שקיים בתיק',
      'חסר שער המרה לשקל לעסקה במטבע זר',
    ]);
    expect(l.positions.find((p) => p.instrumentId === 'X')!.quantity.toString()).toBe('1');
  });
});
