import { isIcon, type IconName } from '../ui/icons';

/** Stocks worth learning about. General and public: what others say, with names and dates. Never advice to the user. */
export interface Opinion { who: string; stance: 'buy' | 'hold' | 'sell'; target?: number; date: string; reason?: string; sources: number[] }
export interface Watched {
  symbol: string; name: string; icon: IconName; role: string;
  what: string; why: string;
  price: { value: number; asOf: string }; targets: { low: number; avg: number; high: number; note: string; sources: number[] };
  opinions: Opinion[]; risks: string[]; check: string; whySources: number[];
  /** Weight in an index the user may hold, so the app can work out indirect ownership on the device. */
  via?: { tag: string; weight?: number; text: string };
}
export interface Watchlist { date: string; intro: string; lesson: string; stocks: Watched[]; sources: { name: string; date: string; url: string }[] }

export function isWatchlist(x: unknown): x is Watchlist {
  const w = x as Watchlist | null;
  if (!w || !/^\d{4}-\d{2}-\d{2}$/.test(w.date) || !Array.isArray(w.stocks) || !Array.isArray(w.sources) || !w.stocks.length) return false;
  if (typeof w.intro !== 'string' || typeof w.lesson !== 'string') return false;
  if (!w.sources.every((s) => typeof s?.name === 'string' && typeof s.url === 'string' && s.url.startsWith('https://'))) return false;
  const cited = (n: unknown) => Array.isArray(n) && n.length > 0 && n.every((i) => w.sources[i - 1] !== undefined);
  return w.stocks.every((s) => isIcon(s?.icon) && [s.symbol, s.name, s.role, s.what, s.why, s.check, s.price?.asOf, s.targets?.note].every((t) => typeof t === 'string' && t)
    && [s.price?.value, s.targets?.low, s.targets?.avg, s.targets?.high].every((n) => typeof n === 'number' && n > 0)
    && s.targets.low <= s.targets.avg && s.targets.avg <= s.targets.high && cited(s.targets.sources) && cited(s.whySources)
    && Array.isArray(s.risks) && s.risks.length > 0 && Array.isArray(s.opinions) && s.opinions.length > 1
    && s.opinions.every((o) => typeof o.who === 'string' && ['buy', 'hold', 'sell'].includes(o.stance) && cited(o.sources)));
}
