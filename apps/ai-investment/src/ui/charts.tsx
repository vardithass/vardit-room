import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Visual } from '../content/visuals';
import { Icon } from './icons';

/** Horizontal bars. Every value is printed, so nothing depends on colour or touch. */
export function Bars({ items }: { items: { label: string; value: number; show: string; strong?: boolean }[] }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  const min = Math.min(0, ...items.map((i) => i.value));
  const span = max - min;
  const zero = (-min / span) * 100; // distance of the zero line from the left edge; positive bars grow to the left of it in RTL
  const mixed = max > 0 && min < 0;
  const anyStrong = items.some((i) => i.strong);
  return (
    <ul className="space-y-3">
      {items.map((i) => {
        const len = (Math.abs(i.value) / span) * 100;
        const neg = i.value < 0;
        const start = !mixed ? 0 : neg ? 100 - zero : 100 - zero - len;
        return (
          <li key={i.label}>
            <p className="flex items-baseline justify-between gap-3"><span>{i.label}</span><span className="num font-semibold">{i.show}</span></p>
            <div className="relative mt-1 h-3.5" aria-hidden="true">
              {mixed && <span className="absolute inset-y-[-3px] w-px bg-muted" style={{ right: `${100 - zero}%` }} />}
              <span className={`absolute inset-y-0 ${neg ? 'bg-down' : anyStrong && !i.strong ? 'bg-soft' : 'bg-accent'}`}
                style={{ right: `${mixed ? (neg ? 100 - zero : start) : 0}%`, width: `max(3px, ${len}%)`, borderRadius: mixed && !neg ? '0 4px 4px 0' : '4px 0 0 4px' }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const he = (n: number) => n.toLocaleString('he-IL', { maximumFractionDigits: 1 });

function Area({ v }: { v: Extract<Visual, { type: 'area' }> }) {
  const H = 9.5; // rem
  const maxH = Math.max(...v.states.map((s) => s.height)); const maxW = Math.max(...v.states.map((s) => s.width));
  return (
    <div className="flex items-end justify-around gap-2">
      {v.states.map((s, i) => (
        <figure key={s.label} className="text-center">
          <figcaption className="mb-2 font-semibold">{s.label}</figcaption>
          <div className="flex items-center gap-2">
            <div className={`flex flex-col items-center justify-center rounded-sm ${i ? 'bg-accent text-onaccent' : 'bg-soft text-ink'}`} style={{ width: `calc(min(5.6rem, 20vw) * ${s.width / maxW})`, height: `${(s.height / maxH) * H}rem` }}>
              <span className="text-sm">{v.areaName}</span><span className="num text-xl font-bold">{he(s.width * s.height)}</span>
            </div>
            <span className="text-sm leading-tight text-muted">{v.heightName}<br /><span className="num text-base font-semibold text-ink">{he(s.height)}</span></span>
          </div>
          <p className="mt-1 text-right text-sm text-muted">{v.widthName} <span className="num text-base font-semibold text-ink">{he(s.width)}</span></p>
        </figure>
      ))}
    </div>
  );
}

function Dots({ v }: { v: Extract<Visual, { type: 'dots' }> }) {
  return (
    <>
      <div className="grid grid-cols-[repeat(20,1fr)] gap-[3px]" aria-hidden="true">
        {Array.from({ length: 100 }, (_, i) => <span key={i} className={`aspect-square rounded-[2px] ${i < v.count ? 'bg-accent' : 'bg-soft'}`} />)}
      </div>
      <ul className="mt-3 space-y-1">
        <li className="flex items-baseline gap-2"><span className="h-3 w-3 shrink-0 rounded-[2px] bg-accent" aria-hidden="true" /><span><strong className="num">{v.count}</strong> {v.yes}</span></li>
        <li className="flex items-baseline gap-2"><span className="h-3 w-3 shrink-0 rounded-[2px] bg-soft" aria-hidden="true" /><span><strong className="num">{100 - v.count}</strong> {v.no}</span></li>
      </ul>
    </>
  );
}

function Flow({ v }: { v: Extract<Visual, { type: 'flow' }> }) {
  return (
    <ol>
      {v.steps.map((s, i) => (
        <li key={s.title} className="relative flex gap-4 pb-5 last:pb-0">
          {i < v.steps.length - 1 && <span className="absolute bottom-0 right-[1.45rem] top-12 w-0.5 bg-soft" aria-hidden="true" />}
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-accent text-onaccent"><Icon name={s.icon} /></span>
          <span className="pt-0.5"><strong>{s.title}</strong><br />{s.text}</span>
        </li>
      ))}
    </ol>
  );
}

export function Picture({ v, source }: { v: Visual; source?: ReactNode }) {
  return (
    <figure className="mt-5 rounded-lg border border-line bg-surface p-4">
      <figcaption className="mb-4 font-semibold">{v.title}</figcaption>
      {v.type === 'bars' && <Bars items={v.items} />}
      {v.type === 'area' && <Area v={v} />}
      {v.type === 'dots' && <Dots v={v} />}
      {v.type === 'flow' && <Flow v={v} />}
      {v.note && <p className="mt-4">{v.note}</p>}
      {source && <p className="mt-3 text-sm text-muted">{source}</p>}
    </figure>
  );
}

/** Portfolio value by day. Drag or tap to read a day; first and last are printed. */
export function ValueLine({ points, format, date }: { points: { date: string; value: number }[]; format: (n: number) => string; date: (d: string) => string }) {
  const box = useRef<SVGSVGElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const W = 340; const H = 120; const pad = 8;
  const geo = useMemo(() => {
    const vs = points.map((p) => p.value); const lo = Math.min(...vs); const hi = Math.max(...vs); const r = hi - lo || Math.max(hi * 0.01, 1);
    const t0 = Date.parse(points[0]!.date); const t1 = Date.parse(points.at(-1)!.date);
    return points.map((p) => ({ x: pad + ((Date.parse(p.date) - t0) / (t1 - t0 || 1)) * (W - 2 * pad), y: pad + (1 - (p.value - lo) / r) * (H - 2 * pad) }));
  }, [points]);
  const pick = (clientX: number) => {
    const b = box.current!.getBoundingClientRect(); const x = ((clientX - b.left) / b.width) * W;
    setAt(geo.reduce((best, g, i) => (Math.abs(g.x - x) < Math.abs(geo[best]!.x - x) ? i : best), 0));
  };
  const i = at ?? points.length - 1; const g = geo[i]!; const p = points[i]!;
  return (
    <div>
      <p className="mb-1"><span className="text-muted">{date(p.date)}</span> <strong>{format(p.value)}</strong></p>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" role="img" aria-label={`שווי התיק מ-${date(points[0]!.date)}, ${format(points[0]!.value)}, עד ${date(points.at(-1)!.date)}, ${format(points.at(-1)!.value)}`}
        onPointerDown={(e) => pick(e.clientX)} onPointerMove={(e) => pick(e.clientX)} onPointerLeave={() => setAt(null)}>
        <line x1={g.x} x2={g.x} y1="0" y2={H} stroke="var(--color-line)" />
        <polyline points={geo.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke="var(--color-accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={g.x} cy={g.y} r="5" fill="var(--color-accent)" stroke="var(--color-surface)" strokeWidth="2" />
      </svg>
      <p className="flex justify-between text-sm text-muted" dir="ltr"><span>{date(points[0]!.date)}</span><span>{date(points.at(-1)!.date)}</span></p>
    </div>
  );
}
