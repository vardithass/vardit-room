import { useState } from 'react';
import type { PortfolioData } from '../../data/usePortfolio';
import type { Valuation } from '../../domain/portfolio/valuation';
import { exposure, groupHoldings, GROUP_INFO, totalGain, type Row } from '../../domain/portfolio/simple';
import type { GroupId } from '../../domain/types';
import { Money } from '../../ui/kit';
import { heDate } from '../../ui/format';

const COLORS: Record<GroupId, string> = {
  broad: '#2f7f87', tech: '#c1743a', israel: '#4f6fb0', bonds: '#7a8f4a', bitcoin: '#b08a1e', themes: '#8a5a8c', other: '#7d8a87',
};

export function Gain({ pct, className = '' }: { pct: number | null; className?: string }) {
  if (pct === null) return null;
  const up = pct >= 0;
  return <span className={`${up ? 'text-up' : 'text-down'} ${className}`}>{up ? 'רווח' : 'הפסד'} <span className="num">{Math.abs(pct * 100).toFixed(1)}%</span></span>;
}

export function MyPortfolio({ data, valuation, goUpdate }: { data: PortfolioData; valuation: Valuation; goUpdate: () => void }) {
  const groups = groupHoldings(valuation, data.instruments);
  if (!groups.length) {
    return (
      <section className="space-y-3 pt-4">
        <h2 className="text-2xl font-semibold">התיק עוד ריק</h2>
        <p>כדי לראות אותו כאן, טוענים את קובץ התיק שקיבלת מ-Claude.</p>
        <button className="btn btn-primary w-full" onClick={goUpdate}>לטעינת התיק</button>
      </section>
    );
  }
  const { gain, pct } = totalGain(valuation);
  const missing = valuation.missing.length;
  const estimatedCost = data.transactions.some((t) => t.type === 'opening' && t.currency !== 'ILS');
  const bigFunds = exposure(valuation, data.instruments, 'bigfunds');

  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-muted">כל התיק שווה</h2>
        <p className="text-[min(2.6rem,12vw)] font-semibold leading-tight"><Money v={valuation.valuedILS} /></p>
        <p className={`text-lg ${gain.isNegative() ? 'text-down' : 'text-up'}`}>{gain.isNegative() ? 'הפסד' : 'רווח'} של <Money v={gain.abs()} />{pct !== null && <> (<span className="num">{Math.abs(pct * 100).toFixed(1)}%</span>)</>} מאז הקנייה</p>
        {missing > 0 && <p className="mt-2 text-warn">ל-{missing} ניירות חסר מחיר או שער עדכני, והם לא נכללים בסכום. <button className="underline" onClick={goUpdate}>לעדכון</button></p>}
      </section>

      <section aria-label="ממה התיק מורכב">
        <div className="flex h-4 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
          {groups.map((g) => <div key={g.id} style={{ width: `${g.share * 100}%`, background: COLORS[g.id] }} />)}
        </div>
        {bigFunds.names.length > 1 && bigFunds.share > 0.3 && (
          <p className="mt-3">
            <strong><span className="num">{(bigFunds.share * 100).toFixed(0)}%</span> מהתיק נמצאים ב-{bigFunds.names.length} קרנות רחבות שדומות זו לזו.</strong> השמות שונים, אבל אותן חברות אמריקאיות גדולות מובילות בהן.
          </p>
        )}
      </section>

      <section className="space-y-3">
        {groups.map((g) => (
          <details key={g.id} className="rounded-xl border border-line bg-surface">
            <summary className="flex min-h-16 items-center gap-3 p-4">
              <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: COLORS[g.id] }} aria-hidden="true" />
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
              <span className="min-w-0 flex-[1_1_8rem]">
                <span className="block font-semibold">{GROUP_INFO[g.id].name}</span>
                <span className="text-muted"><span className="num">{(g.share * 100).toFixed(1)}%</span> מהתיק</span>
              </span>
              <span className="font-semibold"><Money v={g.value} /></span>
              </span>
              <span className="chev text-muted" aria-hidden="true" />
            </summary>
            <p className="px-4 pb-2 text-muted">{GROUP_INFO[g.id].about}</p>
            <ul className="divide-y divide-line border-t border-line">{g.rows.map((r) => <Holding key={`${r.pos.accountId}|${r.inst.id}`} r={r} />)}</ul>
          </details>
        ))}
      </section>

      {estimatedCost && <p className="text-sm text-muted">במניות הדולריות הרווח מחושב לפי שער הדולר ביום טעינת התיק, כמו בצילום מהבנק, ולא לפי השער ביום הקנייה.</p>}
    </div>
  );
}

function Holding({ r: { inst, pos, gain } }: { r: Row }) {
  const [open, setOpen] = useState(false);
  const avg = pos.quantity.gt(0) ? pos.costLocal.div(pos.quantity) : null;
  return (
    <li>
      <button className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-right" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="min-w-0 flex-1 break-words">{inst.name}</span>
        <span className="shrink-0 text-left"><Money v={pos.valueILS} /><Gain pct={gain} className="block text-sm" /></span>
        <span className="chev text-muted" aria-hidden="true" />
      </button>
      {open && (
        <div className="space-y-3 bg-surface2 px-4 py-4">
          {inst.about && <p>{inst.about}</p>}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted">כמות</dt><dd className="num text-left">{pos.quantity.toNumber().toLocaleString('he-IL')}</dd>
            <dt className="text-muted">מחיר קנייה ממוצע</dt><dd className="text-left"><Money v={avg} cur={pos.currency} digits={2} /></dd>
            <dt className="text-muted">מחיר אחרון</dt><dd className="text-left"><Money v={pos.price} cur={pos.currency} digits={2} /></dd>
            <dt className="text-muted">נכון ליום</dt><dd className="text-left">{pos.priceDate ? heDate(pos.priceDate) : 'אין מחיר'}</dd>
          </dl>
        </div>
      )}
    </li>
  );
}
