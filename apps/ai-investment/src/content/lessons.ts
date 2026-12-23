import { useEffect, useState } from 'react';
import { getDB } from '../data/db';
import type { Cover, Visual } from './visuals';
import bundledWatch from './watchlist.json';
import { isWatchlist, type Watchlist } from './watchlist';

/**
 * Market lessons. This repo is public: lessons hold general market content only.
 * The link to the user's own holdings is computed on the device from exposure tags.
 */
export type ClaimKind = 'fact' | 'report' | 'assessment';
export interface Claim { title: string; text: string; kind: ClaimKind; sources: number[] }
export interface Lesson {
  id: string; date: string; title: string; minutes: number;
  cover?: Cover;
  visuals?: Visual[];
  short: string[];
  happened: Claim[];
  concept: { title: string; sources?: number[]; paragraphs: string[]; example: { title: string; rows: [string, string, string][]; head: [string, string, string]; conclusion: string } };
  chain: { title: string; sources?: number[]; steps: string[] };
  forCase: Claim[]; againstCase: Claim[];
  unknown: string[];
  exposures: { tag: string; title: string; text: string; sources?: number[] }[];
  lookThrough: { tag: string; weight: number; label: string; text: string; sources: number[] }[];
  watch: { when: string; what: string; why: string; sources?: number[] }[];
  words: { term: string; meaning: string }[];
  quiz: { q: string; options: string[]; answer: number; explain: string }[];
  sources: { name: string; date: string; url: string }[];
}

const files = import.meta.glob<{ default: Lesson }>('./lessons/*.json', { eager: true });
const BUNDLED = Object.values(files).map((m) => m.default);

export const mergeLessons = (...lists: Lesson[][]): Lesson[] =>
  [...new Map(lists.flat().map((l) => [l.id, l])).values()].sort((a, b) => (a.date < b.date ? 1 : -1));

/**
 * New lessons come from the public `lessons` branch, so publishing one needs no Netlify deploy (and no credits).
 * The request carries no personal data. Downloaded lessons are kept on the device for offline reading.
 */
export const FEED = 'https://raw.githubusercontent.com/vardithass/vardit-room/lessons';
const CACHE = 'lessonsCache';
const ID = /^\d{4}-\d{2}-\d{2}$/;

const isList = (v: unknown): v is unknown[] => Array.isArray(v);
export function isLesson(v: unknown, id: string): v is Lesson {
  const l = v as Lesson | null;
  if (!l || l.id !== id || typeof l.title !== 'string' || !ID.test(l.date)) return false;
  if (![l.short, l.happened, l.forCase, l.againstCase, l.unknown, l.exposures, l.lookThrough, l.watch, l.words, l.quiz, l.sources].every(isList)) return false;
  if (!isList(l.concept?.paragraphs) || !isList(l.concept.example?.rows) || !isList(l.concept.example.head) || !isList(l.chain?.steps)) return false;
  if (!l.sources.every((s) => typeof s?.url === 'string' && s.url.startsWith('https://'))) return false;
  if (!l.quiz.every((q) => isList(q?.options))) return false;
  const cited = [...l.happened, ...l.forCase, ...l.againstCase, l.concept, l.chain, ...l.exposures, ...l.watch].flatMap((c) => c.sources ?? []);
  return cited.every((n) => l.sources[n - 1] !== undefined);
}

export async function fetchLessons(have: Lesson[], f: typeof fetch = fetch): Promise<Lesson[]> {
  const r = await f(`${FEED}/index.json`, { cache: 'no-cache' });
  if (!r.ok) return [];
  const ids = ((await r.json()) as unknown[]).filter((x): x is string => typeof x === 'string' && ID.test(x)).sort().reverse();
  const known = new Set(have.map((l) => l.id));
  // The two newest are always re-read, so a correction reaches the app.
  const wanted = ids.filter((id, i) => i < 2 || !known.has(id)).slice(0, 30);
  const got = await Promise.all(wanted.map(async (id) => {
    try {
      const x = await f(`${FEED}/${id}.json`, { cache: 'no-cache' });
      const l = x.ok ? ((await x.json()) as unknown) : null;
      return isLesson(l, id) ? l : null;
    } catch { return null; }
  }));
  return got.filter((l): l is Lesson => l !== null);
}

const WATCH_CACHE = 'watchlistCache';
/** The newest valid list wins: the bundled one, the stored one, or the published one. */
export function useWatchlist(): Watchlist {
  const [w, setW] = useState(bundledWatch as unknown as Watchlist);
  useEffect(() => {
    let live = true;
    const take = (x: unknown) => { if (live && isWatchlist(x)) setW((old) => (x.date >= old.date ? x : old)); };
    void (async () => {
      take((await getDB().settings.get(WATCH_CACHE))?.value);
      const r = await fetch(`${FEED}/watchlist.json`, { cache: 'no-cache' }).catch(() => null);
      const x = r?.ok ? ((await r.json().catch(() => null)) as unknown) : null;
      if (isWatchlist(x)) { await getDB().settings.put({ key: WATCH_CACHE, value: x }); take(x); }
    })();
    return () => { live = false; };
  }, []);
  return w;
}

export function useLessons(): Lesson[] {
  const [list, setList] = useState(() => mergeLessons(BUNDLED));
  useEffect(() => {
    let live = true;
    void (async () => {
      const cached = ((await getDB().settings.get(CACHE))?.value as Lesson[] | undefined) ?? [];
      const have = mergeLessons(BUNDLED, cached.filter((l) => isLesson(l, l?.id)));
      if (live) setList(have);
      const fresh = await fetchLessons(have).catch(() => []); // offline: keep what is stored
      if (!fresh.length) return;
      const all = mergeLessons(have, fresh);
      await getDB().settings.put({ key: CACHE, value: all });
      if (live) setList(all);
    })();
    return () => { live = false; };
  }, []);
  return list;
}
