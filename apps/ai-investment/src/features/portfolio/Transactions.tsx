import { useState } from 'react';
import { Card, Empty, Field } from '../../ui/kit';
import type { PortfolioData } from '../../data/usePortfolio';
import { getDB, newId } from '../../data/db';
import { parseNumber } from '../../domain/money';
import { isValidISODate, toISODate } from '../../domain/dates';
import type { Dataset, Transaction, TransactionType } from '../../domain/types';
import { isValidSymbol } from '../../security/privacy';

const TYPES: [TransactionType, string][] = [
  ['opening', 'יתרת פתיחה'], ['buy', 'קנייה'], ['sell', 'מכירה'], ['dividend', 'דיבידנד'], ['fee', 'עמלה'], ['deposit', 'הפקדה'], ['withdrawal', 'משיכה'], ['split', 'פיצול'],
];
const typeLabel = Object.fromEntries(TYPES) as Record<TransactionType, string>;

interface Form { id?: string; accountId: string; type: TransactionType; date: string; symbol: string; quantity: string; price: string; amount: string; currency: string; fees: string; fx: string }

export function Transactions({ data, dataset }: { data: PortfolioData; dataset: Dataset }) {
  const blank = (): Form => ({ accountId: data.accounts[0]?.id ?? '', type: 'buy', date: toISODate(new Date()), symbol: '', quantity: '', price: '', amount: '', currency: 'ILS', fees: '', fx: '' });
  const [f, setF] = useState<Form | null>(null);
  const [errs, setErrs] = useState<string[]>([]);
  const inst = new Map(data.instruments.map((i) => [i.id, i]));
  const sorted = [...data.transactions].sort((a, b) => (a.date < b.date ? 1 : -1));

  async function save(form: Form) {
    const e: string[] = [];
    const n = (s: string, label: string, req: boolean) => {
      if (!s.trim()) { if (req) e.push(`חסר ${label}`); return undefined; }
      const d = parseNumber(s); if (!d || d.lt(0)) { e.push(`${label} לא תקין`); return undefined; } return d.toString();
    };
    if (!form.accountId) e.push('יש ליצור חשבון קודם');
    if (!isValidISODate(form.date)) e.push('תאריך לא תקין');
    const needsInst = ['opening', 'buy', 'sell', 'dividend', 'split'].includes(form.type);
    const symbol = form.symbol.trim().toUpperCase();
    if (needsInst && !isValidSymbol(symbol)) e.push('סימול לא תקין');
    const trade = form.type === 'opening' || form.type === 'buy' || form.type === 'sell';
    const quantity = n(form.quantity, form.type === 'split' ? 'יחס פיצול' : 'כמות', trade || form.type === 'split');
    const price = n(form.price, 'מחיר', trade);
    const amount = n(form.amount, 'סכום', ['dividend', 'fee', 'deposit', 'withdrawal'].includes(form.type));
    const fees = n(form.fees, 'עמלה', false);
    const fx = n(form.fx, 'שער המרה', form.currency !== 'ILS');
    const currency = form.currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) e.push('מטבע לא תקין');
    if (e.length) { setErrs(e); return; }

    const db = getDB();
    let instrumentId: string | undefined;
    if (symbol) {
      const existing = data.instruments.find((i) => i.symbol === symbol);
      instrumentId = existing?.id ?? newId();
      if (!existing) await db.instruments.add({ id: instrumentId, symbol, name: symbol, exchange: '', currency, assetClass: 'stock', privateManual: false, dataset });
    }
    const t: Transaction = { id: form.id ?? newId(), accountId: form.accountId, instrumentId, type: form.type, date: form.date, quantity, price, amount, currency, fees, fxRateToILS: currency === 'ILS' ? undefined : fx, dataset };
    await db.transactions.put(t);
    setF(null); setErrs([]);
  }

  const edit = (t: Transaction) => setF({
    id: t.id, accountId: t.accountId, type: t.type, date: t.date, symbol: t.instrumentId ? inst.get(t.instrumentId)?.symbol ?? '' : '',
    quantity: t.quantity ?? '', price: t.price ?? '', amount: t.amount ?? '', currency: t.currency, fees: t.fees ?? '', fx: t.fxRateToILS ?? '',
  });

  return (
    <Card title="עסקאות" action={!f && <button className="btn btn-primary" onClick={() => setF(blank())}>+ עסקה</button>}>
      {f && (
        <div className="mb-4 space-y-2 rounded-lg bg-surface2 p-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="חשבון"><select value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
            <Field label="סוג"><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as TransactionType })}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="תאריך"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
            {f.type !== 'deposit' && f.type !== 'withdrawal' && <Field label="סימול"><input dir="ltr" value={f.symbol} onChange={(e) => setF({ ...f, symbol: e.target.value })} /></Field>}
            {(f.type === 'opening' || f.type === 'buy' || f.type === 'sell' || f.type === 'split') && <Field label={f.type === 'split' ? 'יחס (יחידות חדשות לכל ישנה)' : 'כמות'}><input inputMode="decimal" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></Field>}
            {(f.type === 'opening' || f.type === 'buy' || f.type === 'sell') && <Field label="מחיר ליחידה"><input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>}
            {['dividend', 'fee', 'deposit', 'withdrawal'].includes(f.type) && <Field label="סכום"><input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>}
            <Field label="מטבע"><input dir="ltr" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} /></Field>
            {f.type !== 'split' && <Field label={f.type === 'dividend' ? 'מס שנוכה / עמלה' : 'עמלה'}><input inputMode="decimal" value={f.fees} onChange={(e) => setF({ ...f, fees: e.target.value })} /></Field>}
            {f.currency.toUpperCase() !== 'ILS' && <Field label="שער המרה לשקל ביום העסקה"><input inputMode="decimal" value={f.fx} onChange={(e) => setF({ ...f, fx: e.target.value })} /></Field>}
          </div>
          {errs.length > 0 && <ul className="text-sm text-down">{errs.map((x) => <li key={x}>• {x}</li>)}</ul>}
          <div className="flex gap-2"><button className="btn btn-primary" onClick={() => save(f)}>שמירה</button><button className="btn" onClick={() => { setF(null); setErrs([]); }}>ביטול</button></div>
        </div>
      )}
      {!sorted.length ? <Empty>אין עסקאות</Empty> : (
        <ul className="divide-y divide-line text-sm">
          {sorted.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-2 py-2">
              <div>
                <div>{typeLabel[t.type]} <span className="num">{t.instrumentId ? inst.get(t.instrumentId)?.symbol : ''}</span></div>
                <div className="text-sm text-muted"><span className="num">{t.date}</span> · <span className="num">{t.quantity ?? ''}{t.price ? ` × ${t.price}` : ''}{t.type === 'opening' ? '' : t.amount ?? ''} {t.currency}</span></div>
              </div>
              <div className="flex gap-1">
                <button className="btn" onClick={() => edit(t)}>עריכה</button>
                <button className="btn text-down" onClick={() => confirm('למחוק את העסקה?') && getDB().transactions.delete(t.id)}>מחיקה</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
