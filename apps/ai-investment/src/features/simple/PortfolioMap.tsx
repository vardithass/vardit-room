import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GROUP_INFO, type Group, type Row } from '../../domain/portfolio/simple';
import { treemap, type Rect } from '../../domain/portfolio/treemap';
import type { GroupId } from '../../domain/types';
import { Gain } from './MyPortfolio';

export const COLORS: Record<GroupId, string> = {
  broad: '#338ced', tech: '#e76624', israel: '#00a888', bonds: '#d28e05', bitcoin: '#e24d8b', themes: '#9887ef', other: '#8a93b8',
};
const BANDS = [['הפסד', '#f1857d'], ['רווח עד 10%', '#9db5cf'], ['10% עד 50%', '#58bfae'], ['מעל 50%', '#35e0a6']] as const;
const band = (g: number) => (g < 0 ? 0 : g < 0.1 ? 1 : g < 0.5 ? 2 : 3);

interface Tile extends Rect { key: string; group: Group; rows: Row[]; value: number }

/** The portfolio as a map: every holding is a tile, and its area is its share of the money. */
export function PortfolioMap({ groups, total }: { groups: Group[]; total: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [by, setBy] = useState<'group' | 'gain'>('group');
  const [sel, setSel] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const h = Math.round(Math.min(w * 0.86, 420));

  const tiles = useMemo(() => {
    const sorted = groups.filter((g) => g.value.gt(0)).sort((a, b) => b.value.cmp(a.value));
    const boxes = treemap(sorted.map((g) => g.value.toNumber()), { x: 0, y: 0, w, h });
    const px = (w * h) / (total || 1);
    return sorted.flatMap((group, gi): Tile[] => {
      const rows = group.rows.filter((r) => r.pos.valueILS?.gt(0));
      const big = rows.filter((r) => r.pos.valueILS!.toNumber() * px >= 900);
      const small = rows.slice(big.length);
      const parts = big.map((r) => ({ rows: [r], value: r.pos.valueILS!.toNumber() }));
      if (small.length) parts.push({ rows: small, value: small.reduce((a, r) => a + r.pos.valueILS!.toNumber(), 0) });
      parts.sort((a, b) => b.value - a.value);
      return treemap(parts.map((p) => p.value), boxes[gi]!).map((r, i) => ({ ...r, ...parts[i]!, group, key: `${group.id}-${i}` }));
    });
  }, [groups, total, w, h]);

  const chosen = tiles.find((t) => t.key === sel);
  const gainOf = (t: Tile) => {
    const cost = t.rows.reduce((a, r) => a + r.pos.costILS.toNumber(), 0);
    return cost > 0 ? t.value / cost - 1 : null;
  };
  const nameOf = (t: Tile) => (t.rows.length === 1 ? t.rows[0]!.inst.name : `${t.rows.length} ניירות ${t.group.rows.length === t.rows.length ? '' : 'קטנים '}ב${GROUP_INFO[t.group.id].name}`);

  return (
    <div>
      <div ref={ref} className="relative" style={{ height: h }}>
        {w > 0 && tiles.map((t) => {
          const g = gainOf(t);
          const name = nameOf(t);
          const label = t.rows.length === 1 ? name : GROUP_INFO[t.group.id].name;
          const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
          const fs = rem * 0.78;
          const lines = Math.floor((t.h - 14) / (fs * 1.25));
          const perLine = Math.floor((t.w - 14) / (fs * 0.56));
          const longest = Math.max(...label.split(/\s+/).map((x) => x.length));
          const nameLines = longest <= perLine ? Math.ceil((label.length * 1.15) / perLine) : 99;
          const pct = `${((t.value / total) * 100).toFixed(t.value / total < 0.1 ? 1 : 0)}%`;
          const text = by === 'gain' && g !== null ? `${g >= 0 ? '+' : ''}${(g * 100).toFixed(0)}%` : pct;
          const showName = nameLines <= lines - 1;
          return (
            <button key={t.key} aria-pressed={sel === t.key} aria-label={`${name}, ${pct} מהתיק`} onClick={() => setSel(sel === t.key ? null : t.key)}
              className="absolute overflow-hidden rounded-[3px] text-right leading-tight text-[#0b0f24]"
              style={{ left: t.x + 1, top: t.y + 1, width: Math.max(t.w - 2, 2), height: Math.max(t.h - 2, 2), fontSize: fs, background: by === 'group' ? COLORS[t.group.id] : g === null ? '#8a93b8' : BANDS[band(g)]![1], outline: sel === t.key ? '3px solid #fff' : undefined, outlineOffset: -3 }}>
              {(showName || (lines >= 1 && perLine > text.length)) && <span className="absolute inset-0 p-1.5">{showName && <span className="block font-semibold">{label}</span>}<span className="num">{text}</span></span>}
            </button>
          );
        })}
      </div>

      <div className="mt-3 min-h-14" role="status">
        {chosen ? (
          <p className="flex items-start justify-between gap-3"><span><strong>{nameOf(chosen)}</strong><br /><span className="text-deepmuted">{GROUP_INFO[chosen.group.id].name}</span></span>
            <span className="shrink-0 text-left"><strong>₪{Math.round(chosen.value).toLocaleString('en-US')}</strong><br />{gainOf(chosen) !== null && <Gain pct={gainOf(chosen)} onDeep />}</span></p>
        ) : <p className="text-deepmuted">ככל שהריבוע גדול יותר, יש שם יותר מהכסף שלך. נגיעה בריבוע מציגה פרטים.</p>}
      </div>

      <div className="seg mt-3">
        <button aria-pressed={by === 'group'} onClick={() => setBy('group')}>לפי תחום</button>
        <button aria-pressed={by === 'gain'} onClick={() => setBy('gain')}>לפי רווח</button>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {(by === 'group' ? groups.map((g) => [GROUP_INFO[g.id].name, COLORS[g.id]] as const) : BANDS).map(([l, c]) => <li key={l} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-[2px]" style={{ background: c }} aria-hidden="true" />{l}</li>)}
      </ul>
    </div>
  );
}
