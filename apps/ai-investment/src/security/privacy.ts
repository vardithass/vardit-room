import type { Instrument } from '../domain/types';

const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,14}$/;
export const isValidSymbol = (s: string) => SYMBOL_RE.test(s);

/**
 * Index funds used for estimates. They name an index, not the security that is held, and full private mode sends none.
 */
export function proxySymbols(instruments: Instrument[], privateMode: boolean): string[] {
  if (privateMode) return [];
  return [...new Set(instruments.map((i) => i.proxy?.symbol).filter((s): s is string => !!s && isValidSymbol(s)))].sort();
}

/**
 * The only function that decides which symbols may leave the device (planning doc v3: symbol list is sensitive).
 * - Full private mode → nothing.
 * - Instruments marked private/manual → excluded.
 * - Holdings and watchlist are requested together, sorted, so the server cannot tell which are owned.
 */
export function symbolsAllowedToLeave(instruments: Instrument[], privateMode: boolean): string[] {
  if (privateMode) return [];
  const out = new Set<string>();
  for (const i of instruments) {
    if (i.privateManual || i.assetClass === 'cash') continue;
    const s = (i.providerSymbols?.default ?? i.symbol).toUpperCase();
    if (isValidSymbol(s)) out.add(s);
  }
  return [...out].sort();
}
