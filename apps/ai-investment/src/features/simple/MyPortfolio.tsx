import { useMemo, useState } from 'react';
import type { PortfolioData } from '../../data/usePortfolio';
import { valuePortfolio, type Valuation } from '../../domain/portfolio/valuation';
import { exposure, groupHoldings, GROUP_INFO, totalGain, type Row } from '../../domain/portfolio/simple';
import { ZERO } from '../../domain/money';
import { Money } from '../../ui/kit';
import { heDate } from '../../ui/format';
import { ValueLine } from '../../ui/charts';
import { COLORS, PortfolioMap } from './PortfolioMap';
import type { Sync } from './useSync';

export function Gain({ pct, className = '', onDeep = false }: { pct: number | null; className?: string; onDeep?: boolean }) {
  if (pct === null) return null;
  const up = pct >= 0;
  return <span className={`${onDeep ? (up ? 'text-[#7fe3ba]' : 'text-[#ffaba4]') : up ? 'text-up' : 'text-down'} ${className}`}>{up ? 'רווח' : 'הפסד'} <span className="num">{Math.abs(pct * 100).toFixed(1)}%</span></span>;
}

export function MyPortfolio({ data, valuation, goUpdate, sync }: { data: PortfolioData; valuation: Valuation; goUpdate: () => void; sync: Sync }) {
  const groups = useMemo(() => groupHoldings(valuation, data.instruments), [valuation, data.instruments]);
  const history = useMemo(() => {
    const start = data.transactions.map((t) => t.date).sort()[0];
    if (!start) return [];
    const days = [...new Set([...data.prices.map((p) => p.date)])].filter((d) => d >= start && d <= valuation.date).sort().slice(-120);
    return days.flatMap((date) => {
      const v = valuePortfolio(data.transactions, data.accounts, data.prices, data.fxRates, date);
      return v.totalILS?.gt(0) ? [{ date, value: v.totalILS.toNumber() }] : [];
    });
  }, [data, valuation.date]);

  if (!groups.length) {
    return (
      <section className="deep -mx-4 space-y-4 px-4 pb-8 pt-6">
        <h2 className="text-2xl font-bold">התיק עוד ריק</h2>
        <p>כדי לראות אותו כאן, טוענים את קובץ התיק שקיבלת מ-Claude.</p>
        <button className="btn w-full border-0 bg-white font-semibold text-deep" onClick={goUpdate}>לטעינת התיק</button>
      </section>
    );
  }
  const { gain, pct } = totalGain(valuation);
  const missing = valuation.missing.length;
  const estimatedCost = data.transactions.some((t) => t.type === 'opening' && t.currency !== 'ILS');
  const bigFunds = exposure(valuation, data.instruments, 'bigfunds');
  const total = valuation.valuedILS.toNumber();
  const estimated = valuation.positions.filter((p) => p.priceQuality === 'estimated').reduce((a, p) => a.plus(p.valueILS ?? ZERO), ZERO).toNumber() / (total || 1);

  return (
    <div className="space-y-7">
      <section className="deep -mx-4 px-4 pb-6 pt-3">
        <h2 className="text-deepmuted">כל התיק שווה</h2>
        <p className="big text-[min(2.9rem,13vw)] font-bold leading-tight tracking-tight"><Money v={valuation.valuedILS} /></p>
        <p className={`text-lg ${gain.isNegative() ? 'text-[#ffaba4]' : 'text-[#7fe3ba]'}`}>{gain.isNegative() ? 'הפסד' : 'רווח'} של <Money v={gain.abs()} />{pct !== null && <> (<span className="num">{Math.abs(pct * 100).toFixed(1)}%</span>)</>} מאז הקנייה</p>
        <SyncLine sync={sync} />
        {missing > 0 && <p className="mt-2 text-[#f7cf8a]">ל-{missing} ניירות חסר מחיר או שער עדכני, והם לא נכללים בסכום. <button className="underline" onClick={goUpdate}>לעדכון</button></p>}
        <div className="mt-5"><PortfolioMap groups={groups} total={total} /></div>
      </section>

      {estimated > 0 && (
        <details className="rounded-lg border border-line bg-surface">
          <summary className="flex min-h-14 items-center gap-3 px-4 py-3"><span className="flex-1"><strong className="num">{(estimated * 100).toFixed(0)}%</strong> מהסכום הוא אומדן</span><span className="chev text-muted" aria-hidden="true" /></summary>
          <p className="px-4 pb-4">לניירות מתל אביב אין מקור מחירים חינמי. עד לקובץ הבא, האפליקציה מזיזה אותם לפי קרן אמריקאית שעוקבת אחרי אותו מדד או מדד דומה, ולפי שער הדולר. בקרנות S&amp;P 500 האומדן קרוב מאוד, ובמניות ישראליות הוא גס יותר. כל קובץ חדש מתקן אותו.</p>
        </details>
      )}

      {bigFunds.names.length > 1 && bigFunds.share > 0.3 && (
        <p className="border-r-4 border-accent pr-4">
          <strong><span className="num">{(bigFunds.share * 100).toFixed(0)}%</span> מהתיק נמצאים ב-{bigFunds.names.length} קרנות רחבות שדומות זו לזו.</strong> השמות שונים, אבל אותן חברות אמריקאיות גדולות מובילות בהן.
        </p>
      )}

      <section>
        <h3 className="mb-3 text-xl font-bold">השווי לאורך זמן</h3>
        {history.length >= 3
          ? <div className="rounded-lg border border-line bg-surface p-4"><ValueLine points={history} date={heDate} format={(n) => `₪${Math.round(n).toLocaleString('en-US')}`} /></div>
          : <p className="text-muted">הגרף יופיע כאן אחרי שלושה ימים של מחירים.</p>}
      </section>

      <section>
        <h3 className="mb-1 text-xl font-bold">כל הניירות</h3>
        <div className="divide-y divide-line border-b border-line">
          {groups.map((g) => (
            <details key={g.id}>
              <summary className="flex min-h-16 items-center gap-3 py-3">
                <span className="h-9 w-2 shrink-0 rounded-[2px]" style={{ background: COLORS[g.id] }} aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-semibold">{GROUP_INFO[g.id].name}</span>
                  <span><strong><Money v={g.value} /></strong> <span className="num text-muted">{(g.share * 100).toFixed(1)}%</span></span>
                </span>
                <span className="chev text-muted" aria-hidden="true" />
              </summary>
              <p className="pb-2 text-muted">{GROUP_INFO[g.id].about}</p>
              <ul className="mb-4 divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">{g.rows.map((r) => <Holding key={`${r.pos.accountId}|${r.inst.id}`} r={r} />)}</ul>
            </details>
          ))}
        </div>
      </section>

      {estimatedCost && <p className="text-sm text-muted">במניות הדולריות הרווח מחושב לפי שער הדולר ביום טעינת התיק, כמו בצילום מהבנק, ולא לפי השער ביום הקנייה.</p>}
    </div>
  );
}

function SyncLine({ sync }: { sync: Sync }) {
  const time = sync.at ? new Date(sync.at) : null;
  const when = time && `${time.toDateString() === new Date().toDateString() ? 'היום' : heDate(sync.at!)} ב-${time.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`;
  if (sync.state === 'busy') return <p className="mt-2 text-deepmuted" role="status">מעדכנת מחירים...</p>;
  if (sync.state === 'signin') return <button className="btn mt-3 border-0 bg-white font-semibold text-deep" onClick={sync.connect}>לעדכון המחירים עם Face ID</button>;
  if (sync.state === 'failed') return <p className="mt-2 text-deepmuted">העדכון לא הצליח, ולכן מוצגים המחירים השמורים. <button className="underline" onClick={sync.retry}>לנסות שוב</button></p>;
  return when ? <p className="mt-2 text-deepmuted">מתעדכן לבד. עודכן {when}</p> : null;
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
            <dt className="text-muted">{pos.priceQuality === 'estimated' ? 'מחיר משוער' : 'מחיר אחרון'}</dt><dd className="text-left"><Money v={pos.price} cur={pos.currency} digits={2} /></dd>
            <dt className="text-muted">נכון ליום</dt><dd className="text-left">{pos.priceDate ? heDate(pos.priceDate) : 'אין מחיר'}</dd>
          </dl>
        </div>
      )}
    </li>
  );
}
