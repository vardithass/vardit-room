import Dexie, { type Table } from 'dexie';
import type { Account, FxRate, ImportBatch, Instrument, PriceRecord, Setting, SourceMeta, Transaction } from '../domain/types';

/** Local database (IndexedDB). Personal data never leaves the device except in an encrypted backup the user exports. */
export class AppDB extends Dexie {
  accounts!: Table<Account, string>;
  instruments!: Table<Instrument, string>;
  transactions!: Table<Transaction, string>;
  prices!: Table<PriceRecord, number>;
  fxRates!: Table<FxRate, number>;
  sourceMeta!: Table<SourceMeta, string>;
  importBatches!: Table<ImportBatch, string>;
  settings!: Table<Setting, string>;

  constructor(name = 'ai-investment') {
    super(name);
    this.version(1).stores({
      accounts: 'id, dataset',
      instruments: 'id, symbol, dataset',
      transactions: 'id, accountId, instrumentId, date, type, importBatchId, dataset',
      prices: '++id, [instrumentId+date], instrumentId, date, source',
      fxRates: '++id, [pair+date], pair, date',
      sourceMeta: 'id',
      importBatches: 'id, importedAt',
      settings: 'key',
    });
  }
}

export const TABLES = ['accounts', 'instruments', 'transactions', 'prices', 'fxRates', 'sourceMeta', 'importBatches', 'settings'] as const;
export type TableName = (typeof TABLES)[number];

let _db: AppDB | null = null;
export const getDB = (): AppDB => (_db ??= new AppDB());
/** Tests inject a fresh database. */
export const setDB = (db: AppDB) => { _db = db; };

export const newId = (): string => crypto.randomUUID();
