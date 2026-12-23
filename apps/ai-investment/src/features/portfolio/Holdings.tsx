import { useState } from 'react';
import { Card, Empty, InfoTag, Money, Pct, QualityBadge } from '../../ui/kit';
import type { PortfolioData } from '../../data/usePortfolio';
import type { Valuation } from '../../domain/portfolio/valuation';
import { getDB } from '../../data/db';
import { setManualPrice, confirmOutlier } from '../../services/marketData';
import { parseNumber } from '../../domain/money';

export function Holdings({ data, valuation }: { data: PortfolioData; valuation: Valuation }) {
  const [open, setOpen] = useState<string | null>(null);
  const inst = new Map(data.instruments.map((i) => [i.id, i]));
  const rows = valuation.positions.filter((p) => !p.quantity.isZero()).sort((a, b) => (b.valueILS?.toNumber() ?? 0) - (a.valueILS?.toNumber() ?? 0));
  const total = valuation.valuedILS;
  if (!rows.length) return <Card title="אחזקות"><Empty>אין אחזקות פתוחות</Empty></Card>;

  return (
    <Card title="אחזקות" action={<InfoTag c="market" />}>
      <ul className="divide-y divide-line">
        {rows.map((p) => {
          const i = inst.get(p.instrumentId);
          const key = `${p.accountId}|${p.instrumentId}`;
          const avg = p.quantity.gt(0) ? p.costLocal.div(p.quantity) : null;
          const pl = p.unrealizedILS && p.costILS.gt(0) ? p.unrealizedILS.div(p.costILS) : null;
          return (
            <li key={key} className="py-2">
              <button className="flex w-full items-start justify-between gap-2 text-right" onClick={() => setOpen(open === key ? null : key)}>
                <div>
                  <div className="font-medium">{i?.name}{i && i.name !== i.symbol && !i.symbol.startsWith('IL-') && <span className="num text-sm text-muted"> {i.symbol}</span>}</div>
                  <div className="text-sm text-muted">
                    <span className="num">{p.quantity.toString()}</span> יח' · <QualityBadge q={p.priceQuality} date={p.priceDate} source={p.priceSource} />
                    {i?.privateManual && <span className="mr-1 text-accent">· פרטי</span>}
                  </div>
                </div>
                <div className="text-left">
                  <div><Money v={p.valueILS} /></div>
                  <div className="text-sm"><Pct v={pl} /> · <span className="num text-muted">{total.gt(0) && p.valueILS ? ((p.valueILS.toNumber() / total.toNumber()) * 100).toFixed(1) : '—'}%</span></div>
                </div>
              </button>
              {open === key && i && (
                <div className="mt-2 space-y-2 rounded-lg bg-surface2 p-3 text-sm">
                  <div className="grid grid-cols-2 gap-1">
                    <span className="text-muted">מחיר נוכחי</span><Money v={p.price} cur={p.currency} digits={2} />
                    <span className="text-muted">מחיר קנייה ממוצע</span><Money v={avg} cur={p.currency} digits={2} />
                    <span className="text-muted">עלות ({p.currency})</span><Money v={p.costLocal} cur={p.currency} />
                    <span className="text-muted">עלות בשקלים</span><Money v={p.costILS} />
                    <span className="text-muted">ממומש</span><Money v={p.realizedILS} signed />
                    <span className="text-muted">דיבידנדים נטו</span><Money v={p.dividendsILS} />
                    {p.currency !== 'ILS' && <><span className="text-muted">שער המרה</span><span className="num">{p.fxRate?.toFixed(4) ?? '—'}</span></>}
                  </div>
                  {p.fx && p.currency !== 'ILS' && (
                    <div className="grid grid-cols-4 gap-1 text-center text-sm">
                      <div><div className="text-muted">נכס</div><Pct v={p.fx.assetReturn} /></div>
                      <div><div className="text-muted">מטבע</div><Pct v={p.fx.fxReturn} /></div>
                      <div><div className="text-muted">איבר משותף</div><Pct v={p.fx.crossTerm} /></div>
                      <div><div className="text-muted">כולל בשקלים</div><Pct v={p.fx.totalILS} /></div>
                    </div>
                  )}
                  <ManualPrice instrumentId={i.id} currency={i.currency} />
                  {p.priceQuality === 'outlier' && <OutlierConfirm instrumentId={i.id} />}
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="w-auto" checked={i.privateManual} onChange={(e) => getDB().instruments.update(i.id, { privateManual: e.target.checked })} />
                    פרטי – מחיר ידני בלבד, הסימול לא יישלח לשרת
                  </label>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function ManualPrice({ instrumentId, currency }: { instrumentId: string; currency: string }) {
  const [v, setV] = useState('');
  const [err, setErr] = useState('');
  return (
    <div className="flex gap-2">
      <input inputMode="decimal" placeholder={`מחיר ידני (${currency})`} value={v} onChange={(e) => setV(e.target.value)} />
      <button className="btn" onClick={async () => {
        const d = parseNumber(v);
        if (!d || d.lte(0)) { setErr('מחיר לא תקין'); return; }
        await setManualPrice(instrumentId, d.toString()); setV(''); setErr('');
      }}>שמירה</button>
      {err && <span className="text-sm text-down">{err}</span>}
    </div>
  );
}

function OutlierConfirm({ instrumentId }: { instrumentId: string }) {
  return (
    <button className="btn text-warn" onClick={async () => {
      const p = await getDB().prices.where('instrumentId').equals(instrumentId).filter((x) => x.quality === 'outlier').first();
      if (p?.id !== undefined) await confirmOutlier(p.id);
    }}>בדקתי – המחיר החריג נכון</button>
  );
}
