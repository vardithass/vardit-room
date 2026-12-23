import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { getDB } from './db';
import type { Dataset } from '../domain/types';
import { periodReturn, valuePortfolio } from '../domain/portfolio/valuation';
import { addDays, toISODate } from '../domain/dates';

export function usePortfolioData(dataset: Dataset) {
  return useLiveQuery(async () => {
    const db = getDB();
    const instruments = await db.instruments.where('dataset').equals(dataset).toArray();
    const ids = instruments.map((i) => i.id);
    return {
      accounts: await db.accounts.where('dataset').equals(dataset).toArray(),
      instruments,
      transactions: await db.transactions.where('dataset').equals(dataset).toArray(),
      prices: await db.prices.where('instrumentId').anyOf(ids).toArray(),
      // Demo FX never mixes with real data and vice versa.
      fxRates: (await db.fxRates.toArray()).filter((r) => (dataset === 'demo' ? r.source === 'demo' : r.source !== 'demo')),
      batches: (await db.importBatches.toArray()).filter((b) => b.dataset === dataset),
    };
  }, [dataset]);
}

export type PortfolioData = NonNullable<ReturnType<typeof usePortfolioData>>;

/** Latest valuation and period returns. Valuation date = latest date with any price, capped at today. */
export function useAnalysis(data: PortfolioData | undefined) {
  return useMemo(() => {
    if (!data) return null;
    const today = toISODate(new Date());
    const valuation = valuePortfolio(data.transactions, data.accounts, data.prices, data.fxRates, today);
    const first = data.transactions.map((t) => t.date).sort()[0];
    const periods = first
      ? {
          day: periodReturn(data.transactions, data.accounts, data.prices, data.fxRates, lastTradingDayBefore(today), today),
          month: periodReturn(data.transactions, data.accounts, data.prices, data.fxRates, addDays(today, -30), today),
          ytd: periodReturn(data.transactions, data.accounts, data.prices, data.fxRates, `${today.slice(0, 4)}-01-01` > first ? addDays(`${today.slice(0, 4)}-01-01`, -1) : addDays(first, -1), today),
          inception: periodReturn(data.transactions, data.accounts, data.prices, data.fxRates, addDays(first, -1), today),
        }
      : null;
    return { today, valuation, periods };
  }, [data]);
}

function lastTradingDayBefore(d: string): string {
  let x = addDays(d, -1);
  while ([0, 6].includes(new Date(`${x}T00:00:00Z`).getUTCDay())) x = addDays(x, -1);
  return x;
}
