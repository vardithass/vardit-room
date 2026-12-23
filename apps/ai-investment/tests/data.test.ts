import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppDB, setDB, getDB } from '../src/data/db';
import { createBackup, restoreBackup } from '../src/data/backup';
import { commitImport, planImport, undoImport } from '../src/data/importRepo';
import { decodeBytes, guessMapping, mapRows, parseCsv } from '../src/import/csv';
import { symbolsAllowedToLeave } from '../src/security/privacy';
import type { Instrument } from '../src/domain/types';

let dbn = 0;
beforeEach(async () => { setDB(new AppDB(`test-${++dbn}`)); await getDB().open(); });

const CSV = `תאריך,סוג פעולה,סימול,שם נייר,כמות,שער,סכום,מטבע,עמלה,שער המרה
02/01/2025,קנייה,NVDA,NVIDIA,10,"1,000.50",,USD,5,3.65
15/03/2025,דיבידנד,NVDA,NVIDIA,,,12,USD,1.8,3.62
20/03/2025,מכירה,NVDA,NVIDIA,4,1100,,USD,5,3.60
21/03/2025,קנייה,TEVA,טבע,100,60,,ש"ח,,
22/03/2025,העברה,XXX,,1,1,,ILS,,
23/03/2025,קנייה,AAPL,,5,200,,USD,,`;

describe('CSV import', () => {
  it('decodes windows-1255 (Hebrew broker exports) and UTF-8 with BOM', () => {
    const w1255 = new Uint8Array([0xf7, 0xf0, 0xe9, 0xe4]); // "קניה"
    expect(decodeBytes(w1255)).toBe('קניה');
    expect(decodeBytes(new TextEncoder().encode('\uFEFFabc'))).toBe('abc');
  });

  it('guesses Hebrew column mapping, including fx-rate vs price', () => {
    const { headers } = parseCsv(CSV);
    const m = guessMapping(headers);
    expect(m).toMatchObject({ date: 'תאריך', type: 'סוג פעולה', symbol: 'סימול', quantity: 'כמות', price: 'שער', fxRate: 'שער המרה', currency: 'מטבע', fees: 'עמלה' });
  });

  it('maps valid rows and reports invalid ones with line numbers', () => {
    const { headers, rows } = parseCsv(CSV);
    const r = mapRows(rows, guessMapping(headers));
    expect(r.drafts).toHaveLength(4);
    expect(r.drafts[0]).toMatchObject({ type: 'buy', date: '2025-01-02', symbol: 'NVDA', quantity: '10', price: '1000.5', fees: '5', fxRateToILS: '3.65', currency: 'USD' });
    expect(r.drafts[3]).toMatchObject({ symbol: 'TEVA', currency: 'ILS' });
    expect(r.errors).toEqual([
      { row: 6, messages: ['סוג פעולה לא מזוהה: "העברה"'] },
      { row: 7, messages: ['עסקה במטבע זר ללא שער המרה לשקל'] },
    ]);
  });

  it('commit → duplicates detected on re-import → undo removes batch and orphan instruments', async () => {
    const db = getDB();
    await db.accounts.add({ id: 'acc', name: 'לאומי טרייד', broker: 'Leumi', baseCurrency: 'ILS', trackCash: false, dataset: 'real' });
    const { headers, rows } = parseCsv(CSV);
    const { drafts } = mapRows(rows, guessMapping(headers));
    const opts = { accountId: 'acc', fileName: 'x.csv', profile: 'generic', dataset: 'real' as const };

    const plan = await planImport(drafts, opts);
    expect(plan.newSymbols.sort()).toEqual(['NVDA', 'TEVA']);
    const batch = await commitImport(plan, opts);
    expect(await db.transactions.count()).toBe(4);

    const again = await planImport(drafts, opts);
    expect(again.toAdd).toHaveLength(0);
    expect(again.duplicates).toHaveLength(4);

    expect(await undoImport(batch)).toBe(4);
    expect(await db.transactions.count()).toBe(0);
    expect(await db.instruments.count()).toBe(0);
  });
});

describe('encrypted backup', () => {
  it('round-trips all tables exactly and rejects a wrong password', async () => {
    const db = getDB();
    await db.accounts.add({ id: 'a', name: 'n', broker: 'b', baseCurrency: 'ILS', trackCash: true, dataset: 'real' });
    await db.transactions.add({ id: 't', accountId: 'a', type: 'deposit', date: '2025-01-01', amount: '1000', currency: 'ILS', dataset: 'real' });
    await db.settings.put({ key: 'privateMode', value: true });
    const file = await createBackup('correct horse battery');
    expect(file.data).not.toContain('deposit'); // encrypted, not readable

    await db.transactions.clear();
    await expect(restoreBackup(file, 'wrong password!!')).rejects.toThrow('סיסמה שגויה או קובץ פגום');
    const counts = await restoreBackup(file, 'correct horse battery');
    expect(counts).toMatchObject({ accounts: 1, transactions: 1, settings: 1 });
    expect((await db.transactions.get('t'))!.amount).toBe('1000');
  });

  it('refuses short passwords', async () => {
    await expect(createBackup('short')).rejects.toThrow();
  });

  it('detects a tampered file', async () => {
    const file = await createBackup('correct horse battery');
    const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
    bytes[5] = bytes[5]! ^ 0xff;
    await expect(restoreBackup({ ...file, data: btoa(String.fromCharCode(...bytes)) }, 'correct horse battery')).rejects.toThrow();
  });
});

describe('privacy: which symbols may leave the device', () => {
  const inst = (symbol: string, p: Partial<Instrument> = {}): Instrument => ({
    id: symbol, symbol, name: symbol, exchange: '', currency: 'USD', assetClass: 'stock', privateManual: false, dataset: 'real', ...p,
  });
  const list = [inst('NVDA'), inst('MU'), inst('SECRET', { privateManual: true }), inst('CASH', { assetClass: 'cash' }), inst('bad sym!')];

  it('excludes private/manual instruments, cash and invalid symbols; output is sorted (no holding order leaks)', () => {
    expect(symbolsAllowedToLeave(list, false)).toEqual(['MU', 'NVDA']);
  });
  it('full private mode sends nothing', () => {
    expect(symbolsAllowedToLeave(list, true)).toEqual([]);
  });
});
