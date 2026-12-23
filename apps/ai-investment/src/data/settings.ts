import { getDB } from './db';
import { DEFAULT_THRESHOLDS, type QualityThresholds } from '../domain/quality/quality';
import type { Dataset } from '../domain/types';

export interface AppSettings {
  /** Full private mode: no symbol ever leaves the device; all prices are manual. */
  /** Which dataset is on screen. Demo and real data are never shown together. */
  dataset: Dataset;
  privateMode: boolean;
  displayCurrency: 'ILS' | 'USD';
  thresholds: QualityThresholds;
  lastBackupAt: string | null;
  backupReminderDays: number;
  lastVisitAt: string | null;
  lastSyncAt: string | null;
  /** Explicit opt-in for sending portfolio data to an AI provider (phase 3). Off by default. */
  aiPortfolioSharing: boolean;
  textSize: 'normal' | 'large' | 'xlarge';
  introDone: boolean;
  lessonsRead: string[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  dataset: 'real', privateMode: false, displayCurrency: 'ILS', thresholds: DEFAULT_THRESHOLDS,
  lastBackupAt: null, backupReminderDays: 14, lastVisitAt: null, lastSyncAt: null, aiPortfolioSharing: false,
  textSize: 'normal', introDone: false, lessonsRead: [],
};

export async function loadSettings(): Promise<AppSettings> {
  const rows = await getDB().settings.toArray();
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value;
  return s as unknown as AppSettings;
}

export async function saveSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void> {
  await getDB().settings.put({ key, value });
}
