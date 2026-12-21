import { describe, expect, it } from 'vitest';
import { parseNumber } from '../src/domain/money';
import { parseDate, tradingDaysBetween } from '../src/domain/dates';
import { isOutlier, isPriceStale, providerGap } from '../src/domain/quality/quality';
import { price } from './fixtures';

describe('parsing', () => {
  it.each([
    ['1,234.50', '1234.5'], ['₪ 99', '99'], ['(12.5)', '-12.5'], ['12-', '-12'], ['$1e3', '1000'],
  ])('number %s', (raw, out) => expect(parseNumber(raw)!.toString()).toBe(out));
  it('rejects garbage numbers', () => expect(parseNumber('abc')).toBeNull());
  it.each([
    ['2025-03-01', '2025-03-01'], ['01/03/2025', '2025-03-01'], ['1.3.25', '2025-03-01'], ['31/02/2025', null],
  ])('date %s (day-first)', (raw, out) => expect(parseDate(raw)).toBe(out));
});

describe('data quality', () => {
  it('Friday price is fresh on Monday, stale on Tuesday', () => {
    expect(tradingDaysBetween('2025-01-03', '2025-01-06')).toBe(1);
    expect(isPriceStale('2025-01-03', '2025-01-06')).toBe(false);
    expect(isPriceStale('2025-01-03', '2025-01-07')).toBe(true);
  });
  it('flags a >25% move without a split, not with one', () => {
    expect(isOutlier(price('X', '2025-01-02', '100'), price('X', '2025-01-03', '130'), false)).toBe(true);
    expect(isOutlier(price('X', '2025-01-02', '100'), price('X', '2025-01-03', '25'), true)).toBe(false);
    expect(isOutlier(price('X', '2025-01-02', '100'), price('X', '2025-01-03', '120'), false)).toBe(false);
  });
  it('flags a >1% gap between providers', () => {
    expect(providerGap('100', '100.5').flagged).toBe(false);
    expect(providerGap('100', '101.5').flagged).toBe(true);
  });
});
