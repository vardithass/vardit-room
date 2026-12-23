/** Core data model. Decimal values are stored as strings to keep exact precision. */

export type Dataset = 'real' | 'demo';
export type Currency = string; // ISO 4217, e.g. 'ILS', 'USD', 'EUR'
export type ISODate = string; // 'YYYY-MM-DD'

/** Every piece of information is classified (planning doc: "סיווג מידע"). */
export type InfoClass = 'fact' | 'market' | 'assessment';

/** Data-quality status shown next to every external number. */
export type Quality = 'live' | 'cached' | 'stale' | 'manual' | 'missing' | 'outlier' | 'estimated';

export type AssetClass = 'stock' | 'etf' | 'bond' | 'fund' | 'cash' | 'other';

export type GroupId = 'broad' | 'tech' | 'israel' | 'bonds' | 'bitcoin' | 'themes' | 'other';

export interface Account {
  id: string;
  name: string;
  broker: string;
  baseCurrency: Currency;
  /** When true, cash balance is tracked and only deposits/withdrawals are external flows. */
  trackCash: boolean;
  dataset: Dataset;
}

export interface Instrument {
  id: string;
  symbol: string;
  name: string;
  exchange: string;
  currency: Currency;
  assetClass: AssetClass;
  isin?: string;
  /** Provider-specific symbols, e.g. { finnhub: 'AAPL' } */
  providerSymbols?: Record<string, string>;
  /** Privacy: never send this symbol to the server; prices are entered manually. */
  privateManual: boolean;
  /** US-listed fund on the same (or a close) index, used to estimate a price that has no free source. */
  proxy?: { symbol: string; date: ISODate; fx: boolean };
  /** Plain-language grouping, explanation and exposure tags. Loaded from the user's private portfolio file, never from the repo. */
  group?: GroupId;
  about?: string;
  tags?: string[];
  dataset: Dataset;
}

/** 'opening' = holding that existed before the app: quantity + average cost; `amount` holds its market value that day. */
export type TransactionType = 'opening' | 'buy' | 'sell' | 'dividend' | 'fee' | 'deposit' | 'withdrawal' | 'split';

export interface Transaction {
  id: string;
  accountId: string;
  /** Required for buy/sell/dividend/split; optional for fee; absent for deposit/withdrawal. */
  instrumentId?: string;
  type: TransactionType;
  date: ISODate;
  /** buy/sell: units. split: ratio (new units per old unit, e.g. '4'). */
  quantity?: string;
  /** buy/sell: price per unit in `currency`. */
  price?: string;
  /** dividend/fee/deposit/withdrawal: cash amount in `currency` (positive). */
  amount?: string;
  currency: Currency;
  /** Commission paid on this transaction, in `currency`. */
  fees?: string;
  /** Exchange rate currency→ILS on the transaction date. Required when currency ≠ ILS. */
  fxRateToILS?: string;
  note?: string;
  importBatchId?: string;
  dataset: Dataset;
}

export interface PriceRecord {
  id?: number;
  instrumentId: string;
  date: ISODate;
  close: string;
  currency: Currency;
  source: string; // 'finnhub' | 'twelvedata' | 'manual' | ...
  retrievedAt: string; // ISO timestamp
  quality: Quality;
  infoClass: InfoClass;
}

export interface FxRate {
  id?: number;
  pair: string; // 'USD/ILS'
  date: ISODate;
  rate: string;
  source: string; // 'boi' | 'manual'
  retrievedAt: string;
}

export interface SourceMeta {
  id: string;
  provider: string;
  originalUrl?: string;
  retrievedAt: string;
  publishedAt?: string;
  period?: string;
  reliability: 'official' | 'provider' | 'manual' | 'estimate';
  infoClass: InfoClass;
}

export interface ImportBatch {
  id: string;
  fileName: string;
  importedAt: string;
  rowCount: number;
  mappingProfile: string;
  dataset: Dataset;
}

export interface Setting {
  key: string;
  value: unknown;
}
