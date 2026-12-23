import { useEffect, useState } from 'react';
import { Card, Field } from '../../ui/kit';
import { saveSetting, type AppSettings } from '../../data/settings';
import { createBackup, restoreBackup, type BackupFile } from '../../data/backup';
import { authStatus, getToken, registerDevice, signIn, signOut } from '../../services/session';
import { refreshFx, refreshPrices, setManualFx } from '../../services/marketData';
import { clearDemo, loadDemo } from '../../data/demo';
import { parseNumber } from '../../domain/money';
import type { Dataset } from '../../domain/types';

export function Settings({ settings, dataset, currencies }: { settings: AppSettings; dataset: Dataset; currencies: string[] }) {
  return (
    <div className="space-y-3">
      <Privacy settings={settings} />
      <Server dataset={dataset} currencies={currencies} />
      <Backup settings={settings} />
      <DemoData dataset={dataset} />
      <Card title="ספי בקרת איכות">
        <ul className="text-sm text-muted">
          <li>מחיר ישן: יותר מ-{settings.thresholds.maxPriceAgeTradingDays} יום מסחר</li>
          <li>מחיר חריג: שינוי יומי מעל {settings.thresholds.outlierDailyMove * 100}% בלי פיצול</li>
          <li>פער בין ספקים: מעל {settings.thresholds.providerGap * 100}%</li>
          <li>קובץ החזקות קרן ישן: מעל {settings.thresholds.maxHoldingsAgeDays} יום (שלב 2)</li>
        </ul>
      </Card>
    </div>
  );
}

function Privacy({ settings }: { settings: AppSettings }) {
  return (
    <Card title="פרטיות">
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 w-auto" checked={settings.privateMode} onChange={(e) => saveSetting('privateMode', e.target.checked)} />
        <span>מצב פרטי מלא – אף סימול לא יוצא מהמכשיר, וכל המחירים מוזנים ידנית.</span>
      </label>
      <label className="mt-2 flex items-start gap-2 text-sm text-muted">
        <input type="checkbox" className="mt-1 w-auto" checked={false} disabled />
        <span>שליחת נתוני תיק למנוע AI – כבוי. האפשרות תופיע בשלב 3, ותדרוש אישור מפורש.</span>
      </label>
      <p className="mt-2 text-sm text-muted">ניירות שסומנו "פרטי" לא נשלחים לשרת גם כשהמצב הפרטי כבוי. כדי לאמוד אותם נשלח רק שם של קרן מדד כללית, למשל SPY.</p>
    </Card>
  );
}

function Server({ dataset, currencies }: { dataset: Dataset; currencies: string[] }) {
  const [status, setStatus] = useState<string>('בודק...');
  const [signedIn, setSignedIn] = useState(false);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [fxCur, setFxCur] = useState('USD');
  const [fxRate, setFxRate] = useState('');
  const [usage, setUsage] = useState<string>('');

  const check = async () => {
    setSignedIn(!!(await getToken()));
    try { const s = await authStatus(); setStatus(`${s.registered} מתוך ${s.maxDevices} מכשירים רשומים${s.registrationOpen ? ' · הרשמה פתוחה' : ''}`); }
    catch { setStatus('השרת לא זמין (באפליקציה המקומית בלי Netlify זה צפוי)'); }
  };
  useEffect(() => { void check(); }, []);
  const run = async (f: () => Promise<string>) => { setMsg('...'); try { setMsg(await f()); } catch (e) { setMsg(`שגיאה: ${(e as Error).message}`); } await check(); };

  return (
    <Card title="שרת ועדכון נתונים">
      <p className="text-sm">{status} · {signedIn ? <span className="text-up">מחוברת</span> : <span className="text-muted">לא מחוברת</span>}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {!signedIn && <button className="btn btn-primary" onClick={() => run(async () => { await signIn(); return 'נכנסת בהצלחה'; })}>כניסה עם Passkey</button>}
        {signedIn && <button className="btn" onClick={() => run(async () => { await signOut(); return 'יצאת'; })}>יציאה</button>}
        {signedIn && dataset === 'real' && <button className="btn" onClick={() => run(async () => {
          const r = await refreshPrices(dataset);
          return r.error ?? `עודכנו ${r.updated} מחירים${r.unavailable.length ? ` · לא זמינים: ${r.unavailable.join(', ')}` : ''}${r.outliers.length ? ` · חריגים לבדיקה: ${r.outliers.join(', ')}` : ''}`;
        })}>עדכון מחירים</button>}
        {dataset === 'real' && <button className="btn" onClick={() => run(async () => `נוספו ${await refreshFx(currencies)} שערים יציגים`)}>עדכון שערי מטבע (בנק ישראל)</button>}
        {signedIn && <button className="btn" onClick={() => run(async () => {
          const r = await fetch('/api/usage', { headers: { authorization: `Bearer ${await getToken()}` } });
          const u = (await r.json()) as { estimatedCredits: number; budget: number; tier: string; invocations: number };
          setUsage(`הערכת שימוש החודש: ${u.estimatedCredits.toFixed(2)} מתוך ${u.budget} קרדיטים · ${u.invocations} הפעלות · מצב: ${u.tier}`);
          return 'נטען';
        })}>שימוש בקרדיטים</button>}
      </div>
      {usage && <p className="mt-2 text-sm text-muted">{usage} (הערכה – יש להשוות פעם בשבוע ללוח הבקרה של Netlify)</p>}
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted">רישום מכשיר חדש (חד-פעמי)</summary>
        <div className="mt-2 flex gap-2">
          <input placeholder="קוד הגדרה" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="btn" disabled={!code} onClick={() => run(async () => { await registerDevice(code); setCode(''); return 'המכשיר נרשם'; })}>רישום</button>
        </div>
      </details>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-muted">שער מטבע ידני</summary>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <input dir="ltr" value={fxCur} onChange={(e) => setFxCur(e.target.value.toUpperCase())} />
          <input inputMode="decimal" placeholder="שער לשקל" value={fxRate} onChange={(e) => setFxRate(e.target.value)} />
          <button className="btn" onClick={() => run(async () => {
            const d = parseNumber(fxRate); if (!d || d.lte(0) || !/^[A-Z]{3}$/.test(fxCur)) throw new Error('ערך לא תקין');
            await setManualFx(fxCur, d.toString()); setFxRate(''); return 'נשמר שער ידני';
          })}>שמירה</button>
        </div>
      </details>
      {msg && <p className="mt-2 text-sm">{msg}</p>}
    </Card>
  );
}

function Backup({ settings }: { settings: AppSettings }) {
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <Card title="גיבוי מוצפן">
      <p className="text-sm">גיבוי אחרון: {settings.lastBackupAt ? <span className="num">{settings.lastBackupAt.slice(0, 16).replace('T', ' ')}</span> : 'אף פעם'}</p>
      <Field label="סיסמת גיבוי (10 תווים לפחות; בלעדיה אי אפשר לשחזר)"><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field>
      <div className="mt-2 flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={pw.length < 10} onClick={async () => {
          try {
            const file = await createBackup(pw);
            const name = `aii-backup-${file.createdAt.slice(0, 10)}.json`;
            const blob = new File([JSON.stringify(file)], name, { type: 'application/json' });
            if (navigator.canShare?.({ files: [blob] })) await navigator.share({ files: [blob], title: name });
            else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href); }
            await saveSetting('lastBackupAt', file.createdAt);
            setMsg('הגיבוי נוצר. כדאי לשמור אותו ב-iCloud או ב-Google Drive.');
          } catch (e) { setMsg(`שגיאה: ${(e as Error).message}`); }
        }}>יצירת גיבוי</button>
        <label className="btn">שחזור מגיבוי
          <input type="file" accept="application/json" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            if (!confirm('השחזור מחליף את כל הנתונים במכשיר. להמשיך?')) return;
            try {
              const counts = await restoreBackup(JSON.parse(await f.text()) as BackupFile, pw);
              setMsg(`השחזור הושלם ואומת: ${counts.transactions} עסקאות, ${counts.instruments} ניירות`);
            } catch (er) { setMsg(`שגיאה: ${(er as Error).message}`); }
          }} />
        </label>
      </div>
      <Field label="תזכורת גיבוי כל (ימים)">
        <input inputMode="numeric" value={settings.backupReminderDays} onChange={(e) => { const n = Number(e.target.value); if (n > 0) void saveSetting('backupReminderDays', n); }} />
      </Field>
      {msg && <p className="mt-2 text-sm">{msg}</p>}
    </Card>
  );
}

function DemoData({ dataset }: { dataset: Dataset }) {
  return (
    <Card title="תיק הדגמה">
      <p className="text-sm text-muted">נתוני הדגמה בדויים, נשמרים בנפרד ולעולם לא מוצגים יחד עם התיק האמיתי.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {dataset === 'real'
          ? <button className="btn" onClick={async () => { await loadDemo(); await saveSetting('dataset', 'demo'); }}>טעינה ומעבר לתיק הדגמה</button>
          : <>
              <button className="btn btn-primary" onClick={() => saveSetting('dataset', 'real')}>חזרה לתיק האמיתי</button>
              <button className="btn text-down" onClick={async () => { await clearDemo(); await saveSetting('dataset', 'real'); }}>מחיקת ההדגמה</button>
            </>}
      </div>
    </Card>
  );
}
