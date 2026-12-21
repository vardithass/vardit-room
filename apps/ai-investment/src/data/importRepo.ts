import { getDB, newId } from './db';
import type { DraftTransaction, ImportOptions } from '../import/csv';
import type { Instrument, Transaction } from '../domain/types';

const sig = (t: Pick<Transaction, 'accountId' | 'type' | 'date' | 'quantity' | 'price' | 'amount'>, symbol?: string) =>
  [t.accountId, t.type, t.date, symbol ?? '', t.quantity ?? '', t.price ?? '', t.amount ?? ''].join('|');

export interface ImportPlan {
  toAdd: DraftTransaction[];
  duplicates: DraftTransaction[];
  newSymbols: string[];
}

/** Dry run: what would be added, which rows already exist, which instruments would be created. */
export async function planImport(drafts: DraftTransaction[], opts: ImportOptions): Promise<ImportPlan> {
  const db = getDB();
  const instruments = await db.instruments.where('dataset').equals(opts.dataset).toArray();
  const bySymbol = new Map(instruments.map((i) => [i.symbol, i]));
  const symOf = new Map(instruments.map((i) => [i.id, i.symbol]));
  const existing = new Set(
    (await db.transactions.where('accountId').equals(opts.accountId).toArray()).map((t) => sig(t, t.instrumentId ? symOf.get(t.instrumentId) : undefined)),
  );
  const toAdd: DraftTransaction[] = [];
  const duplicates: DraftTransaction[] = [];
  for (const d of drafts) {
    (existing.has(sig({ ...d, accountId: opts.accountId }, d.symbol)) ? duplicates : toAdd).push(d);
  }
  const newSymbols = [...new Set(toAdd.map((d) => d.symbol).filter((s): s is string => !!s && !bySymbol.has(s)))];
  return { toAdd, duplicates, newSymbols };
}

export async function commitImport(plan: ImportPlan, opts: ImportOptions): Promise<string> {
  const db = getDB();
  const batchId = newId();
  await db.transaction('rw', db.instruments, db.transactions, db.importBatches, async () => {
    const instruments = await db.instruments.where('dataset').equals(opts.dataset).toArray();
    const bySymbol = new Map(instruments.map((i) => [i.symbol, i]));
    for (const s of plan.newSymbols) {
      const first = plan.toAdd.find((d) => d.symbol === s)!;
      const inst: Instrument = {
        id: newId(), symbol: s, name: first.name ?? s, exchange: '', currency: first.currency,
        assetClass: 'stock', privateManual: false, dataset: opts.dataset,
      };
      await db.instruments.add(inst);
      bySymbol.set(s, inst);
    }
    await db.transactions.bulkAdd(plan.toAdd.map((d): Transaction => ({
      id: newId(), accountId: opts.accountId, instrumentId: d.symbol ? bySymbol.get(d.symbol)!.id : undefined,
      type: d.type, date: d.date, quantity: d.quantity, price: d.price, amount: d.amount, currency: d.currency,
      fees: d.fees, fxRateToILS: d.fxRateToILS, importBatchId: batchId, dataset: opts.dataset,
    })));
    await db.importBatches.add({
      id: batchId, fileName: opts.fileName, importedAt: new Date().toISOString(), rowCount: plan.toAdd.length,
      mappingProfile: opts.profile, dataset: opts.dataset,
    });
  });
  return batchId;
}

/** Removes every transaction of a batch, and instruments that no other transaction uses. */
export async function undoImport(batchId: string): Promise<number> {
  const db = getDB();
  return db.transaction('rw', db.instruments, db.transactions, db.importBatches, async () => {
    const txs = await db.transactions.where('importBatchId').equals(batchId).toArray();
    await db.transactions.bulkDelete(txs.map((t) => t.id));
    for (const id of new Set(txs.map((t) => t.instrumentId).filter((x): x is string => !!x))) {
      if ((await db.transactions.where('instrumentId').equals(id).count()) === 0) await db.instruments.delete(id);
    }
    await db.importBatches.delete(batchId);
    return txs.length;
  });
}
