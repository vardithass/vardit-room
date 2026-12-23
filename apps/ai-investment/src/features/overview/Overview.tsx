import { useMemo } from 'react';
import { Card, Empty, Money, Pct } from '../../ui/kit';
import { ZERO, type Decimal } from '../../domain/money';
import type { PortfolioData } from '../../data/usePortfolio';
import type { useAnalysis } from '../../data/usePortfolio';
import type { PeriodReturn } from '../../domain/portfolio/valuation';
import type { AppSettings } from '../../data/settings';
import { daysBetween } from '../../domain/dates';
import { isPriceStale } from '../../domain/quality/quality';

type Analysis = NonNullable<ReturnType<typeof useAnalysis>>;

function ReturnCell({ label, p }: { label: string; p: PeriodReturn | undefined }) {
  if (!p) return null;
  return (
    <div className="rounded-lg bg-surface2 p-2">
      <div className="text-[11px] text-muted">{label}</div>
      {p.twr.status === 'ok' ? <div className="text-base"><Pct v={p.twr.twr} /></div> : <div className="text-xs text-warn" title={p.twr.reason}>לא חושב</div>}
      <div className="text-[11px] text-muted">
        MWR:{' '}
        {p.mwr.status === 'ok' ? <Pct v={p.mwr.rate} /> : p.mwr.status === 'multiple' ? <span className="text-warn" title={p.mwr.rates.map((r) => `${(r * 100).toFixed(2)}%`).join(' / ')}>לא חד-משמעי</span> : <span title={p.mwr.reason}>—</span>}
      </div>
    </div>
  );
}

export function Overview({ data, analysis, settings, nameOf }: { data: PortfolioData; analysis: Analysis; settings: AppSettings; nameOf: (id: string) => string }) {
  const { valuation: v, periods, today } = analysis;
  const open = v.positions.filter((p) => !p.quantity.isZero());

  const totals = useMemo(() => {
    const sum = (f: (p: (typeof v.positions)[number]) => Decimal | null) => v.positions.reduce((a, p) => a.plus(f(p) ?? ZERO), ZERO);
    return {
      cost: sum((p) => p.costILS), unrealized: sum((p) => p.unrealizedILS), realized: sum((p) => p.realizedILS), dividends: sum((p) => p.dividendsILS),
    };
  }, [v]);

  const byCurrency = useMemo(() => groupShare(open, (p) => p.currency, v.valuedILS), [open, v.valuedILS]);
  const byClass = useMemo(() => {
    const cls = new Map(data.instruments.map((i) => [i.id, i.assetClass]));
    return groupShare(open, (p) => ({ stock: 'מניות', etf: 'קרנות סל', bond: 'אג"ח', fund: 'קרנות', cash: 'מזומן', other: 'אחר' })[cls.get(p.instrumentId) ?? 'other'], v.valuedILS);
  }, [open, data.instruments, v.valuedILS]);

  const attention: string[] = [];
  const backupAge = settings.lastBackupAt ? daysBetween(settings.lastBackupAt.slice(0, 10), today) : null;
  if (data.transactions.length && (backupAge === null || backupAge > settings.backupReminderDays)) attention.push(backupAge === null ? 'עדיין לא נוצר גיבוי' : `הגיבוי האחרון לפני ${backupAge} ימים`);
  for (const m of v.missing) attention.push(`${nameOf(m.instrumentId)}: ${m.reason}`);
  for (const p of open) {
    if (p.priceQuality === 'outlier') attention.push(`${nameOf(p.instrumentId)}: מחיר חריג ממתין לאישור`);
    else if (p.priceDate && p.priceQuality !== 'manual' && isPriceStale(p.priceDate, today, settings.thresholds)) attention.push(`${nameOf(p.instrumentId)}: מחיר ישן (${p.priceDate})`);
  }
  for (const i of v.issues) attention.push(`עסקה לא נקלטה: ${i.message}`);

  const since = settings.lastVisitAt;
  const changes = since
    ? { txs: data.transactions.length, newBatches: data.batches.filter((b) => b.importedAt > since).length, newPrices: data.prices.filter((p) => p.retrievedAt > since).length }
    : null;

  if (!data.transactions.length) return <Card><Empty>אין עדיין עסקאות. אפשר לייבא קובץ או להוסיף עסקה במסך "התיק שלי", או לטעון תיק הדגמה בהגדרות.</Empty></Card>;

  return (
    <div className="space-y-3">
      <Card title="מצב התיק">
        <div className="text-3xl font-semibold"><Money v={v.totalILS ?? v.valuedILS} /></div>
        {v.totalILS === null && <p className="mt-1 text-xs text-warn">שווי חלקי – לחלק מהאחזקות חסר מחיר או שער. החלק החסר לא הושלם בהערכה.</p>}
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div><span className="text-muted">עלות: </span><Money v={totals.cost} /></div>
          <div><span className="text-muted">לא ממומש: </span><Money v={totals.unrealized} signed /></div>
          <div><span className="text-muted">ממומש: </span><Money v={totals.realized} signed /></div>
          <div><span className="text-muted">דיבידנדים נטו: </span><Money v={totals.dividends} /></div>
        </div>
        {periods && (
          <div className="mt-3 grid grid-cols-4 gap-2">
            <ReturnCell label="יומי" p={periods.day} />
            <ReturnCell label="30 יום" p={periods.month} />
            <ReturnCell label="מתחילת השנה" p={periods.ytd} />
            <ReturnCell label="מההתחלה" p={periods.inception} />
          </div>
        )}
        {periods && (() => {
          const reasons = [...new Set(Object.values(periods).flatMap((p) => [p.twr, p.mwr]).filter((r) => r.status === 'none').map((r) => (r as { reason: string }).reason))];
          return reasons.length ? <p className="mt-2 text-xs text-warn">לא חושב: {reasons[0]}{reasons.length > 1 ? ` (ועוד ${reasons.length - 1})` : ''}</p> : null;
        })()}
        <p className="mt-2 text-[11px] text-muted">TWR: תשואת בחירת הניירות, בלי השפעת הפקדות. MWR: התשואה בפועל על הכסף שלך. תקופות של מעל שנה מוצגות כשנתיות ב-MWR.</p>
      </Card>

      <Card title="דורש תשומת לב">
        {attention.length ? <ul className="space-y-1 text-sm">{attention.map((a, i) => <li key={i} className="text-warn">• {a}</li>)}</ul> : <p className="text-sm text-muted">אין כרגע משהו שדורש פעולה.</p>}
      </Card>

      {changes && (
        <Card title="מאז הכניסה הקודמת">
          <p className="text-sm">{changes.newPrices} מחירים חדשים · {changes.newBatches} ייבואים חדשים</p>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Card title="חשיפה למטבעות"><Shares rows={byCurrency} /></Card>
        <Card title="סוגי נכסים"><Shares rows={byClass} /></Card>
      </div>
      <p className="text-[11px] text-muted">החשיפה מחושבת לפי מטבע המסחר של כל נייר. פירוק קרנות להחזקות יגיע בשלב 2.</p>
    </div>
  );
}

function groupShare<T extends { valueILS: Decimal | null }>(rows: T[], key: (r: T) => string, total: Decimal) {
  const m = new Map<string, Decimal>();
  for (const r of rows) if (r.valueILS) m.set(key(r), (m.get(key(r)) ?? ZERO).plus(r.valueILS));
  return [...m.entries()].map(([k, val]) => ({ k, share: total.gt(0) ? val.div(total).toNumber() : 0 })).sort((a, b) => b.share - a.share);
}

function Shares({ rows }: { rows: { k: string; share: number }[] }) {
  if (!rows.length) return <Empty>אין נתונים</Empty>;
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map((r) => (
        <li key={r.k}>
          <div className="flex justify-between"><span>{r.k}</span><span className="num">{(r.share * 100).toFixed(1)}%</span></div>
          <div className="h-1 rounded bg-surface2"><div className="h-1 rounded bg-accent" style={{ width: `${Math.max(2, r.share * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

