import { isVisual, type Visual } from './visuals';
import { isIcon, type IconName } from '../ui/icons';

/** Stocks worth learning about. General and public: what others say, with names and dates. Never advice to the user. */
export interface Opinion { who: string; stance: 'buy' | 'hold' | 'sell'; target?: number; date: string; reason?: string; sources: number[] }
export interface Watched {
  /** Other share classes of the same company. */
  also?: string[];
  symbol: string; name: string; icon: IconName; role: string;
  what: string; why: string;
  price: { value: number; asOf: string }; targets: { low: number; avg: number; high: number; note: string; sources: number[] };
  opinions: Opinion[]; risks: string[]; check: string; whySources: number[];
  /** Weight in an index the user may hold, so the app can work out indirect ownership on the device. */
  via?: { tag: string; weight?: number; text: string };
}
export interface Fund {
  symbol: string; name: string; what: string; why: string; caution: string; similar?: string;
  /** Yearly fee in percent, and the largest holdings in percent of the fund. */
  fee: number; holdings: { name: string; weight: number }[];
  /** Exposure tag for showing how much of the portfolio is already in this subject. */
  tag?: string; sources: number[];
}
/** What moves the market now, and the names that belong to it. */
export interface Theme { id: string; title: string; now: string; sources: number[]; stocks: string[]; etfs: Fund[]; visual?: Visual }
export interface Watchlist { date: string; intro: string; lesson: string; stocks: Watched[]; themes?: Theme[]; sources: { name: string; date: string; url: string }[] }

export function isWatchlist(x: unknown): x is Watchlist {
  const w = x as Watchlist | null;
  if (!w || !/^\d{4}-\d{2}-\d{2}$/.test(w.date) || !Array.isArray(w.stocks) || !Array.isArray(w.sources) || !w.stocks.length) return false;
  if (typeof w.intro !== 'string' || typeof w.lesson !== 'string') return false;
  if (!w.sources.every((s) => typeof s?.name === 'string' && typeof s.url === 'string' && s.url.startsWith('https://'))) return false;
  const cited = (n: unknown) => Array.isArray(n) && n.length > 0 && n.every((i) => w.sources[i - 1] !== undefined);
  const text = (...t: unknown[]) => t.every((x) => typeof x === 'string' && x);
  const symbols = new Set(w.stocks.map((s) => s?.symbol));
  if (w.themes !== undefined && !(Array.isArray(w.themes) && w.themes.every((t) => text(t?.id, t.title, t.now) && cited(t.sources)
    && Array.isArray(t.stocks) && t.stocks.every((s) => symbols.has(s)) && (t.visual === undefined || (isVisual(t.visual) && cited(t.visual.sources)))
    && Array.isArray(t.etfs) && t.etfs.every((f) => text(f?.symbol, f.name, f.what, f.why, f.caution) && cited(f.sources) && f.fee > 0 && f.fee < 5
      && Array.isArray(f.holdings) && f.holdings.every((h) => text(h?.name) && h.weight > 0 && h.weight <= 100))))) return false;
  return w.stocks.every((s) => isIcon(s?.icon) && (s.also === undefined || Array.isArray(s.also)) && [s.symbol, s.name, s.role, s.what, s.why, s.check, s.price?.asOf, s.targets?.note].every((t) => typeof t === 'string' && t)
    && [s.price?.value, s.targets?.low, s.targets?.avg, s.targets?.high].every((n) => typeof n === 'number' && n > 0)
    && s.targets.low <= s.targets.avg && s.targets.avg <= s.targets.high && cited(s.targets.sources) && cited(s.whySources)
    && Array.isArray(s.risks) && s.risks.length > 0 && Array.isArray(s.opinions) && s.opinions.length > 1
    && s.opinions.every((o) => typeof o.who === 'string' && ['buy', 'hold', 'sell'].includes(o.stance) && cited(o.sources)));
}
