import { useState } from 'react';
import { Card, Empty, Field } from '../../ui/kit';
import type { PortfolioData } from '../../data/usePortfolio';
import { decodeBytes, FIELD_LABELS, FIELDS, guessMapping, mapRows, parseCsv, type Mapping, type MapResult, type ParsedCsv } from '../../import/csv';
import { commitImport, planImport, undoImport, type ImportPlan } from '../../data/importRepo';
import type { Dataset } from '../../domain/types';

export function Import({ data, dataset }: { data: PortfolioData; dataset: Dataset }) {
  const [file, setFile] = useState<{ name: string; csv: ParsedCsv } | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [accountId, setAccountId] = useState('');
  const [result, setResult] = useState<MapResult | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [msg, setMsg] = useState('');
  const acc = accountId || data.accounts[0]?.id || '';
  const opts = { accountId: acc, fileName: file?.name ?? '', profile: 'generic', dataset };

  async function onFile(f: File) {
    const csv = parseCsv(decodeBytes(new Uint8Array(await f.arrayBuffer())));
    setFile({ name: f.name, csv }); setMapping(guessMapping(csv.headers)); setResult(null); setPlan(null); setMsg('');
  }
  async function preview() {
    if (!file) return;
    const r = mapRows(file.csv.rows, mapping);
    setResult(r); setPlan(await planImport(r.drafts, opts));
  }

  return (
    <div className="space-y-3">
      <Card title="ייבוא קובץ CSV">
        {!data.accounts.length ? <Empty>צריך ליצור חשבון לפני ייבוא</Empty> : (
          <div className="space-y-3">
            <p className="text-sm text-muted">הקובץ מעובד רק במכשיר ולא נשלח לשום מקום. פרופיל ייעודי ללאומי טרייד ייבנה כשיתקבל קובץ לדוגמה; עד אז מתאימים את העמודות ידנית.</p>
            <Field label="חשבון יעד"><select value={acc} onChange={(e) => setAccountId(e.target.value)}>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
            <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            {file && (
              <>
                <p className="text-sm">{file.csv.rows.length} שורות · {file.csv.headers.length} עמודות</p>
                <div className="grid grid-cols-2 gap-2">
                  {FIELDS.map((fl) => (
                    <Field key={fl} label={FIELD_LABELS[fl]}>
                      <select value={mapping[fl] ?? ''} onChange={(e) => setMapping({ ...mapping, [fl]: e.target.value || undefined })}>
                        <option value="">—</option>
                        {file.csv.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </Field>
                  ))}
                </div>
                <button className="btn btn-primary" onClick={preview}>תצוגה מקדימה</button>
              </>
            )}
            {result && plan && (
              <div className="space-y-2 rounded-lg bg-surface2 p-3 text-sm">
                <p>{plan.toAdd.length} עסקאות ייקלטו · {plan.duplicates.length} כפולות ידולגו · {result.errors.length} שורות עם שגיאה</p>
                {plan.newSymbols.length > 0 && <p className="text-sm text-muted">ניירות חדשים: <span className="num">{plan.newSymbols.join(', ')}</span></p>}
                {result.errors.length > 0 && (
                  <ul className="max-h-40 overflow-auto text-sm text-down">{result.errors.map((e) => <li key={e.row}>שורה {e.row}: {e.messages.join('; ')}</li>)}</ul>
                )}
                <button className="btn btn-primary" disabled={!plan.toAdd.length} onClick={async () => {
                  await commitImport(plan, opts);
                  setMsg(`נקלטו ${plan.toAdd.length} עסקאות`); setFile(null); setResult(null); setPlan(null);
                }}>ייבוא</button>
              </div>
            )}
            {msg && <p className="text-sm text-up">{msg}</p>}
          </div>
        )}
      </Card>
      <Card title="ייבואים קודמים">
        {!data.batches.length ? <Empty>אין</Empty> : (
          <ul className="divide-y divide-line text-sm">
            {[...data.batches].sort((a, b) => (a.importedAt < b.importedAt ? 1 : -1)).map((b) => (
              <li key={b.id} className="flex items-center justify-between py-2">
                <span>{b.fileName} · {b.rowCount} עסקאות · <span className="num text-sm text-muted">{b.importedAt.slice(0, 16).replace('T', ' ')}</span></span>
                <button className="btn text-down" onClick={async () => confirm('לבטל את כל הייבוא הזה?') && setMsg(`בוטלו ${await undoImport(b.id)} עסקאות`)}>ביטול ייבוא</button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
