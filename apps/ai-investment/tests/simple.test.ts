import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { AppDB, getDB, setDB } from '../src/data/db';
import { loadSnapshot, parseSnapshot, type Snapshot } from '../src/data/snapshot';
import { valuePortfolio, externalFlowsILS } from '../src/domain/portfolio/valuation';
import { exposure, groupHoldings, totalGain } from '../src/domain/portfolio/simple';
import { symbolsAllowedToLeave } from '../src/security/privacy';
import { buildLedger } from '../src/domain/portfolio/holdings';
import { acc, tx } from './fixtures';
import { fetchLessons, isLesson, mergeLessons, type Lesson } from '../src/content/lessons';

let n = 0;
beforeEach(async () => { setDB(new AppDB(`simple-${++n}`)); await getDB().open(); });

// Invented numbers.
const snap = (over: Partial<Snapshot> = {}): Snapshot => ({
  format: 'aii-portfolio', version: 1, asOf: '2026-01-05', fx: { USD: '3.5' },
  holdings: [
    { symbol: 'IL-FUND', name: 'קרן', currency: 'ILS', quantity: '100', avgCost: '10', price: '12', group: 'broad', assetClass: 'etf', autoPrice: false, tags: ['sp500'] },
    { symbol: 'XYZ', name: 'חברה', currency: 'USD', quantity: '10', avgCost: '40', price: '20', group: 'tech', assetClass: 'stock', autoPrice: true, tags: ['tech'] },
  ], ...over,
});
const value = async (date = '2026-01-05') => {
  const db = getDB();
  const instruments = await db.instruments.toArray();
  return { instruments, v: valuePortfolio(await db.transactions.toArray(), await db.accounts.toArray(), await db.prices.toArray(), await db.fxRates.toArray(), date) };
};

describe('portfolio file', () => {
  it('values holdings at the market price, not at cost', async () => {
    await loadSnapshot(parseSnapshot(JSON.stringify(snap())));
    const { v, instruments } = await value();
    expect(v.totalILS!.toNumber()).toBe(1200 + 700);
    expect(totalGain(v).gain.toNumber()).toBe(200 - 700);
    expect(groupHoldings(v, instruments).map((g) => [g.id, g.value.toNumber()])).toEqual([['broad', 1200], ['tech', 700]]);
    expect(exposure(v, instruments, 'sp500').value.toNumber()).toBe(1200);
  });
  it('keeps using the existing account and replaces the previous file', async () => {
    await getDB().accounts.add(acc({ id: 'mine', dataset: 'real' }));
    await loadSnapshot(snap());
    const next = snap({ asOf: '2026-02-05' }); next.holdings = [{ ...next.holdings[0]!, quantity: '150', price: '13' }];
    await loadSnapshot(next);
    expect(await getDB().accounts.count()).toBe(1);
    const txs = await getDB().transactions.toArray();
    expect(txs.map((t) => [t.accountId, t.quantity])).toEqual([['mine', '150']]);
    expect((await value('2026-02-05')).v.totalILS!.toNumber()).toBe(1950);
  });
  it('sends only automatic symbols, and never re-exposes one marked private', async () => {
    await loadSnapshot(snap());
    expect(symbolsAllowedToLeave(await getDB().instruments.toArray(), false)).toEqual(['XYZ']);
    await getDB().instruments.toCollection().modify({ privateManual: true });
    await loadSnapshot(snap());
    expect(symbolsAllowedToLeave(await getDB().instruments.toArray(), false)).toEqual([]);
  });
  it('refuses to double count, leaving everything as it was', async () => {
    await loadSnapshot(snap());
    const xyz = (await getDB().instruments.where('symbol').equals('XYZ').first())!;
    await getDB().transactions.add(tx({ type: 'buy', date: '2026-01-06', instrumentId: xyz.id, quantity: '1', price: '20', currency: 'USD', fxRateToILS: '3.5', dataset: 'real' }));
    await expect(loadSnapshot(snap({ asOf: '2026-02-05' }))).rejects.toThrow('כבר יש עסקה');
    expect(await getDB().transactions.count()).toBe(3);
  });
  it('rejects broken files with a clear message', () => {
    expect(() => parseSnapshot('x')).toThrow('קובץ תיק');
    expect(() => parseSnapshot(JSON.stringify(snap({ fx: {} })))).toThrow('חסר שער');
    const dup = snap(); dup.holdings.push(dup.holdings[0]!);
    expect(() => parseSnapshot(JSON.stringify(dup))).toThrow('פעמיים');
  });
});

describe('opening balance', () => {
  const o = tx({ type: 'opening', date: '2026-01-05', instrumentId: 'i', quantity: '10', price: '5', amount: '80' });
  it('enters returns at market value and does not touch tracked cash', () => {
    expect(externalFlowsILS([o], [acc()], '2026-01-01', '2026-01-31').get('2026-01-05')!.toNumber()).toBe(80);
    const l = buildLedger([o]);
    expect(l.positions[0]!.costILS.toNumber()).toBe(50);
    expect(l.cash.size).toBe(0);
  });
});

describe('lessons', () => {
  const dir = process.env.LESSONS_DIR ?? 'src/content/lessons';
  const TAGS = ['sp500', 'global', 'bigfunds', 'tech', 'semis', 'israel', 'bonds', 'bitcoin', 'energy', 'defense', 'fx'];
  for (const f of readdirSync(dir).filter((x) => /^\d.*\.json$/.test(x))) it(`${f} is complete, sourced and general`, () => {
    const l = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as Lesson;
    expect(f).toBe(`${l.id}.json`);
    expect(isLesson(l, l.id)).toBe(true);
    expect(l.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(l.short.length).toBeGreaterThan(1);
    expect(l.concept.paragraphs.length).toBeGreaterThan(1);
    // Depth and balance: both sides, open questions, enough independent sources.
    expect(l.forCase.length).toBeGreaterThan(1);
    expect(l.againstCase.length).toBeGreaterThan(1);
    expect(l.unknown.length).toBeGreaterThan(1);
    expect(new Set(l.sources.map((s) => new URL(s.url).hostname)).size).toBeGreaterThan(4);
    const used = [...l.happened, ...l.forCase, ...l.againstCase, ...l.lookThrough];
    for (const c of used) { expect(c.sources.length).toBeGreaterThan(0); for (const s of c.sources) expect(l.sources[s - 1]).toBeDefined(); }
    for (const c of [l.concept, l.chain, ...l.exposures, ...l.watch]) for (const s of c.sources ?? []) expect(l.sources[s - 1]).toBeDefined();
    for (const c of [...l.happened, ...l.forCase, ...l.againstCase]) expect(['fact', 'report', 'assessment']).toContain(c.kind);
    for (const s of l.sources) expect(s.url).toMatch(/^https:\/\//);
    for (const e of [...l.exposures, ...l.lookThrough]) expect(TAGS).toContain(e.tag);
    for (const t of l.lookThrough) { expect(t.weight).toBeGreaterThan(0); expect(t.weight).toBeLessThanOrEqual(1); }
    for (const q of l.quiz) expect(q.options[q.answer]).toBeDefined();
  });
});

describe('lesson feed', () => {
  const base = JSON.parse(readFileSync('src/content/lessons/2026-12-23.json', 'utf8')) as Lesson;
  const mk = (id: string, over: object = {}) => ({ ...base, id, date: id, ...over });
  const feed = (files: Record<string, unknown>) => (async (u: string) => {
    const k = u.split('/').pop()!;
    return k in files ? new Response(JSON.stringify(files[k])) : new Response('', { status: 404 });
  }) as unknown as typeof fetch;

  it('adds new lessons, and skips broken or unsafe ones', async () => {
    const got = await fetchLessons([base], feed({
      'index.json': ['2026-12-23', '2026-12-27', '2026-12-30', '2027-01-03', '../x'],
      '2026-12-23.json': base, '2026-12-27.json': mk('2026-12-27'), '2026-12-30.json': { id: '2026-12-30' },
      '2027-01-03.json': mk('2027-01-03', { sources: base.sources.map((s) => ({ ...s, url: 'javascript:alert(1)' })) }),
    }));
    expect(mergeLessons([base], got).map((l) => l.id)).toEqual(['2026-12-27', '2026-12-23']);
  });
  it('returns nothing when the feed does not exist', async () => {
    expect(await fetchLessons([base], feed({}))).toEqual([]);
  });
});
