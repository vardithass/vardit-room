import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { AppDB, getDB, setDB } from '../src/data/db';
import { loadSnapshot, parseSnapshot, type Snapshot } from '../src/data/snapshot';
import { valuePortfolio, externalFlowsILS } from '../src/domain/portfolio/valuation';
import { exposure, groupHoldings, totalGain } from '../src/domain/portfolio/simple';
import { proxySymbols, symbolsAllowedToLeave } from '../src/security/privacy';
import { autoSync, refreshPrices, setManualPrice } from '../src/services/marketData';
import { estimateClose } from '../src/domain/portfolio/estimate';
import { treemap } from '../src/domain/portfolio/treemap';
import { isWatchlist, type Watchlist } from '../src/content/watchlist';
import { COVERS, isVisual } from '../src/content/visuals';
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
    // Pictures: a cover and at least three charts or diagrams, each one drawable, with sources for market data.
    expect(COVERS).toContain(l.cover);
    expect(l.visuals!.length).toBeGreaterThan(2);
    for (const v of l.visuals!) { expect(isVisual(v), v.title).toBe(true); for (const n of v.sources ?? []) expect(l.sources[n - 1]).toBeDefined(); if (v.type === 'bars' || v.type === 'dots') expect(v.sources?.length, v.title).toBeGreaterThan(0); }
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

describe('estimates for prices without a free source', () => {
  const withProxy = () => {
    const s = snap({ estimateBase: { usd: '3.5', closes: { 'SPY@2026-01-02': '100' } } });
    s.holdings[0] = { ...s.holdings[0]!, proxy: { symbol: 'SPY', date: '2026-01-02', fx: true } };
    return s;
  };
  const server = (over: object = {}) => vi.fn(async (_u: string, init?: RequestInit) => {
    void init;
    return new Response(JSON.stringify({ quotes: { SPY: { price: '110', date: '2026-01-06', source: 'finnhub', fetchedAt: '2026-01-06T21:00:00Z' } }, unavailable: ['XYZ'], tier: 'normal', ...over }));
  });
  const ready = async () => {
    await getDB().settings.put({ key: 'session', value: { token: 't', exp: 9e9 } });
    await getDB().fxRates.add({ pair: 'USD/ILS', date: new Date().toISOString().slice(0, 10), rate: '3.85', source: 'boi', retrievedAt: '' });
  };
  afterEach(() => vi.unstubAllGlobals());

  it('moves the last real price with the index and, when unhedged, with the dollar', () => {
    expect(estimateClose('12', '100', '110', null)).toBe('13.2');
    expect(estimateClose('12', '100', '110', { from: '3.5', to: '3.85' })).toBe('14.52');
    expect(estimateClose('12', '100', '200', null)).toBeNull();
    expect(estimateClose('12', '0', '110', null)).toBeNull();
  });
  it('stores a marked estimate, sends the index and not the holding, and reports only own symbols as missing', async () => {
    await loadSnapshot(parseSnapshot(JSON.stringify(withProxy()))); await ready();
    const f = server(); vi.stubGlobal('fetch', f);
    const r = await refreshPrices('real');
    expect(r).toMatchObject({ estimated: 1, unavailable: ['XYZ'] });
    const body = JSON.parse(f.mock.calls[0]![1]!.body as string) as { symbols: string[]; closes?: unknown };
    expect(body.symbols).toEqual(['SPY', 'XYZ']); expect(body.closes).toBeUndefined();
    const { v } = await value('2026-01-06');
    const p = v.positions.find((x) => x.priceQuality === 'estimated')!;
    expect(p.price!.toString()).toBe('14.52'); expect(p.priceSource).toBe('estimate:SPY');
  });
  it('asks for a missing reference close once and keeps it', async () => {
    const s = withProxy(); s.estimateBase!.closes = {};
    await loadSnapshot(s); await ready();
    const f = server({ closes: { 'SPY@2026-01-02': '100' } }); vi.stubGlobal('fetch', f);
    expect((await refreshPrices('real')).estimated).toBe(1);
    await refreshPrices('real');
    const sent = f.mock.calls.map((c) => (JSON.parse(c[1]!.body as string) as { closes?: unknown }).closes);
    expect(sent).toEqual([[{ symbol: 'SPY', date: '2026-01-02' }], undefined]);
  });
  it('a newer file or a price typed by hand beats the estimate', async () => {
    await loadSnapshot(withProxy()); await ready(); vi.stubGlobal('fetch', server());
    await refreshPrices('real');
    const next = withProxy(); next.asOf = '2026-01-06'; next.holdings[0]!.price = '15';
    await loadSnapshot(next);
    expect((await value('2026-01-06')).v.positions.find((p) => p.currency === 'ILS')!.price!.toString()).toBe('15');
    expect(await getDB().prices.filter((p) => p.quality === 'estimated').count()).toBe(0);
    const id = (await getDB().instruments.where('symbol').equals('IL-FUND').first())!.id;
    await setManualPrice(id, '16', '2026-01-07');
    expect((await refreshPrices('real')).estimated).toBe(0);
  });
  it('private mode sends no index name, and an expired sign-in never prompts by itself', async () => {
    await loadSnapshot(withProxy());
    const f = vi.fn(async () => new Response('[]')); vi.stubGlobal('fetch', f);
    expect(await autoSync()).toBe('signin');
    expect(proxySymbols(await getDB().instruments.toArray(), true)).toEqual([]);
    expect(f.mock.calls.every((c) => !String((c as unknown[])[0]).includes('/api/'))).toBe(true);
  });
  it('refuses a file with an index link but no reference data', () => {
    const s = withProxy(); delete s.estimateBase;
    expect(() => parseSnapshot(JSON.stringify(s))).toThrow('נתוני הייחוס');
  });
});

describe('portfolio map', () => {
  it('tiles fill the box, keep area proportional and never overlap', () => {
    const vals = [60, 25, 10, 4, 1]; const box = { x: 0, y: 0, w: 300, h: 200 };
    const r = treemap(vals, box);
    r.forEach((t, i) => {
      expect(t.w * t.h).toBeCloseTo(vals[i]! * 600, 4);
      expect(t.x + t.w).toBeLessThanOrEqual(300.001); expect(t.y + t.h).toBeLessThanOrEqual(200.001);
      r.slice(i + 1).forEach((u) => expect(Math.min(t.x + t.w, u.x + u.w) - Math.max(t.x, u.x) > 0.001 && Math.min(t.y + t.h, u.y + u.h) - Math.max(t.y, u.y) > 0.001).toBe(false));
    });
    expect(treemap([], box)).toEqual([]);
  });
});

describe('watchlist', () => {
  const file = process.env.LESSONS_DIR ? `${process.env.LESSONS_DIR}/watchlist.json` : 'src/content/watchlist.json';
  const w = JSON.parse(readFileSync(file, 'utf8')) as Watchlist;
  it('is complete, sourced and shows disagreement', () => {
    expect(isWatchlist(w)).toBe(true);
    for (const s of w.stocks) {
      // At least one cautious voice; MSFT had none among 58 analysts.
      if (s.symbol !== 'MSFT') expect(s.opinions.some((o) => o.stance !== 'buy'), `${s.symbol}: one-sided`).toBe(true);
      for (const o of s.opinions) expect(o.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    const themes = w.themes!;
    expect(themes.length).toBeGreaterThan(3);
    expect(themes.flatMap((t) => t.etfs).length).toBeGreaterThan(3);
    // Every stock belongs to exactly one subject, and no symbol appears twice.
    expect(themes.flatMap((t) => t.stocks).sort()).toEqual(w.stocks.map((s) => s.symbol).sort());
    const all = themes.flatMap((t) => [...t.stocks, ...t.etfs.map((f) => f.symbol)]);
    expect(new Set(all).size).toBe(all.length);
    const used = new Set([...w.stocks.flatMap((s) => [...s.whySources, ...s.targets.sources, ...s.opinions.flatMap((o) => o.sources)]), ...themes.flatMap((t) => [...t.sources, ...(t.visual?.sources ?? []), ...t.etfs.flatMap((f) => f.sources)])]);
    expect(w.sources.map((_, i) => i + 1).filter((i) => !used.has(i))).toEqual([]);
  });
  it('a list with an unsafe link or a missing source is not shown', () => {
    expect(isWatchlist({ ...w, sources: w.sources.map((s) => ({ ...s, url: 'javascript:1' })) })).toBe(false);
    expect(isWatchlist({ ...w, sources: w.sources.slice(0, 2) })).toBe(false);
    expect(isWatchlist({ ...w, themes: [{ ...w.themes![0]!, stocks: ['NOPE'] }] })).toBe(false);
    expect(isWatchlist({ ...w, themes: undefined })).toBe(true);
  });
});
