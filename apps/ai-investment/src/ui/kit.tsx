import type { ReactNode } from 'react';
import type { InfoClass, Quality } from '../domain/types';
import { formatMoney, formatPct, type Decimal } from '../domain/money';

export function Card({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-4">
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="text-sm font-semibold text-muted">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const QUALITY: Record<Quality, [string, string]> = {
  live: ['עדכני', 'text-up'], cached: ['מהמטמון', 'text-muted'], stale: ['ישן', 'text-warn'],
  manual: ['ידני', 'text-accent'], missing: ['חסר', 'text-down'], estimated: ['אומדן', 'text-warn'], outlier: ['חריג – ממתין לאישור', 'text-down'],
};
export function QualityBadge({ q, date, source }: { q: Quality; date?: string | null; source?: string | null }) {
  const [label, cls] = QUALITY[q];
  return (
    <span className={`text-sm ${cls}`} title={source ?? undefined}>
      {label}{date ? <> · <span className="num">{date}</span></> : null}
    </span>
  );
}

const CLASS: Record<InfoClass, string> = { fact: 'עובדה', market: 'נתון שוק', assessment: 'הערכה' };
export function InfoTag({ c }: { c: InfoClass }) {
  return <span className={`rounded px-1.5 py-0.5 text-sm ${c === 'assessment' ? 'bg-accent/15 text-accent' : 'bg-surface2 text-muted'}`}>{CLASS[c]}</span>;
}

export function Money({ v, cur = 'ILS', digits = 0, signed }: { v: Decimal | null | undefined; cur?: string; digits?: number; signed?: boolean }) {
  if (v == null) return <span className="text-muted">—</span>;
  const cls = signed ? (v.isNegative() ? 'text-down' : v.isZero() ? '' : 'text-up') : '';
  return <span className={`num ${cls}`}>{signed && v.gt(0) ? '+' : ''}{formatMoney(v, cur, digits)}</span>;
}

export function Pct({ v }: { v: number | Decimal | null | undefined }) {
  if (v == null) return <span className="text-muted">—</span>;
  const n = typeof v === 'number' ? v : v.toNumber();
  return <span className={`num ${n < 0 ? 'text-down' : n > 0 ? 'text-up' : ''}`}>{formatPct(n)}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted">{children}</p>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-sm"><span className="mb-1 block text-muted">{label}</span>{children}</label>;
}
