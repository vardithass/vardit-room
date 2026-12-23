import { describe, expect, it } from 'vitest';
import { xirr } from '../src/domain/returns/xirr';
import { twr } from '../src/domain/returns/twr';

describe('XIRR', () => {
  it('single buy and sell equals the closed-form annual return', () => {
    const r = xirr([{ date: '2025-01-01', amount: -1000 }, { date: '2027-01-01', amount: 1210 }]);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.rate).toBeCloseTo(0.1, 9);
  });

  it('matches the documented Excel/Google Sheets XIRR example (0.373362535)', () => {
    const r = xirr([
      { date: '2008-01-01', amount: -10000 }, { date: '2008-03-01', amount: 2750 },
      { date: '2008-10-30', amount: 4250 }, { date: '2009-02-15', amount: 3250 }, { date: '2009-04-01', amount: 2750 },
    ]);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.rate).toBeCloseTo(0.373362535, 6);
  });

  it('flows of a single sign have no solution', () => {
    const r = xirr([{ date: '2025-01-01', amount: -100 }, { date: '2026-01-01', amount: -50 }]);
    expect(r.status).toBe('none');
  });

  it('detects two solutions instead of returning one of them', () => {
    const r = xirr([
      { date: '2025-01-01', amount: -100 }, { date: '2026-01-01', amount: 230 }, { date: '2027-01-01', amount: -132 },
    ]);
    expect(r.status).toBe('multiple');
    if (r.status === 'multiple') {
      expect(r.rates).toHaveLength(2);
      expect(r.rates[0]).toBeCloseTo(0.1, 6);
      expect(r.rates[1]).toBeCloseTo(0.2, 6);
    }
  });

  it('solves a steep case where plain Newton overshoots (bisection fallback)', () => {
    const r = xirr([{ date: '2025-01-01', amount: -100 }, { date: '2027-01-01', amount: 10000 }]);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.rate).toBeCloseTo(9, 6); // (100)^(365/730) − 1
  });

  it('a solution outside −99%…+1,000% is reported as not found', () => {
    const r = xirr([{ date: '2025-01-01', amount: -1 }, { date: '2026-01-01', amount: 1000 }]);
    expect(r.status).toBe('none');
  });
});

describe('TWR', () => {
  it('a deposit in the middle of the period does not change TWR', () => {
    const r = twr([
      { date: '2025-01-01', value: 100, flow: 0 },
      { date: '2025-01-02', value: 210, flow: 100 }, // +10% on 100, then 100 deposited
      { date: '2025-01-03', value: 220.5, flow: 0 }, // +5%
    ]);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.twr).toBeCloseTo(0.155, 12);
  });

  it('a period that starts before the first purchase is handled, not divided by zero', () => {
    const r = twr([
      { date: '2025-01-01', value: 0, flow: 0 },
      { date: '2025-01-02', value: 100, flow: 100 },
      { date: '2025-01-03', value: 110, flow: 0 },
    ]);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.twr).toBeCloseTo(0.1, 12);
  });

  it('first purchase with a commission: the commission shows as a loss, not a failure', () => {
    const r = twr([
      { date: '2025-01-01', value: 0, flow: 0 },
      { date: '2025-01-02', value: 1000, flow: 1010 }, // bought 1,000 + 10 commission
      { date: '2025-01-03', value: 1100, flow: 0 },
    ]);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.twr).toBeCloseTo((1000 / 1010) * 1.1 - 1, 12);
  });

  it('value change in an empty portfolio is an explicit failure', () => {
    const r = twr([{ date: '2025-01-01', value: 0, flow: 0 }, { date: '2025-01-02', value: 10, flow: 0 }]);
    expect(r.status).toBe('none');
  });
});
