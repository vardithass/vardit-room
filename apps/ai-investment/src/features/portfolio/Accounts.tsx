import { useState } from 'react';
import { Card, Empty, Field } from '../../ui/kit';
import { getDB, newId } from '../../data/db';
import type { PortfolioData } from '../../data/usePortfolio';
import type { Dataset } from '../../domain/types';

export function Accounts({ data, dataset }: { data: PortfolioData; dataset: Dataset }) {
  const [name, setName] = useState('');
  const [broker, setBroker] = useState('לאומי טרייד');
  const [trackCash, setTrackCash] = useState(false);
  return (
    <Card title="חשבונות">
      {data.accounts.length ? (
        <ul className="mb-3 space-y-1 text-sm">
          {data.accounts.map((a) => (
            <li key={a.id} className="flex justify-between"><span>{a.name} <span className="text-xs text-muted">({a.broker}{a.trackCash ? ' · כולל מזומן' : ''})</span></span>
              <button className="text-xs text-down" onClick={async () => {
                if ((await getDB().transactions.where('accountId').equals(a.id).count()) > 0) { alert('יש עסקאות בחשבון. יש למחוק אותן קודם.'); return; }
                await getDB().accounts.delete(a.id);
              }}>מחיקה</button></li>
          ))}
        </ul>
      ) : <Empty>צריך ליצור לפחות חשבון אחד</Empty>}
      <div className="grid grid-cols-2 gap-2">
        <Field label="שם החשבון"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="למשל: תיק דולרי" /></Field>
        <Field label="ברוקר"><input value={broker} onChange={(e) => setBroker(e.target.value)} /></Field>
      </div>
      <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" className="w-auto" checked={trackCash} onChange={(e) => setTrackCash(e.target.checked)} />
        לעקוב אחרי יתרת מזומן (אז רק הפקדות ומשיכות נחשבות תזרים חיצוני)</label>
      <button className="btn btn-primary mt-2" disabled={!name.trim()} onClick={async () => {
        await getDB().accounts.add({ id: newId(), name: name.trim(), broker: broker.trim(), baseCurrency: 'ILS', trackCash, dataset });
        setName('');
      }}>הוספת חשבון</button>
    </Card>
  );
}
