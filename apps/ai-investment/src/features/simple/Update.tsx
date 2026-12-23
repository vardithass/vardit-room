import { useState } from 'react';
import type { PortfolioData } from '../../data/usePortfolio';
import type { AppSettings } from '../../data/settings';
import { saveSetting } from '../../data/settings';
import { loadSnapshot, parseSnapshot, type Snapshot } from '../../data/snapshot';
import { refreshFx, refreshPrices } from '../../services/marketData';
import { getToken, signIn } from '../../services/session';
import { proxySymbols, symbolsAllowedToLeave } from '../../security/privacy';
import { heDate } from '../../ui/format';

const latest = (ds: string[]) => ds.sort().at(-1);

export function Update({ data, settings, openMenu }: { data: PortfolioData; settings: AppSettings; openMenu: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<Snapshot | null>(null);
  const demo = settings.dataset === 'demo';
  const autoIds = new Set(data.instruments.filter((i) => !i.privateManual).map((i) => i.id));
  const auto = latest(data.prices.filter((p) => autoIds.has(p.instrumentId)).map((p) => p.date));
  const manual = latest(data.prices.filter((p) => !autoIds.has(p.instrumentId) && p.quality !== 'estimated').map((p) => p.date));
  const hasAuto = symbolsAllowedToLeave(data.instruments, settings.privateMode).length + proxySymbols(data.instruments, settings.privateMode).length > 0;

  async function updateNow() {
    setBusy(true); setMsg(null);
    try {
      if (hasAuto && !(await getToken())) await signIn();
      await refreshFx([...new Set(['USD', ...data.instruments.map((i) => i.currency)])]).catch(() => 0);
      const r = hasAuto ? await refreshPrices(settings.dataset) : null;
      if (r?.error) throw new Error(r.error);
      if (r) await saveSetting('lastSyncAt', new Date().toISOString());
      const text = [r ? `עודכנו ${r.updated} מחירים מארצות הברית.` : 'שער המטבע נבדק.'];
      if (r?.estimated) text.push(`חושב אומדן ל-${r.estimated} ניירות מתל אביב.`);
      if (r?.unavailable.length) text.push(`לא נמצא מחיר עבור ${r.unavailable.join(', ')}.`);
      if (r?.outliers.length) text.push(`ב-${r.outliers.join(', ')} יש קפיצה חריגה. בודקים ומאשרים בתפריט, תחת "אחזקות".`);
      setMsg({ ok: true, text: text.join(' ') });
    } catch (e) {
      const m = (e as Error).message;
      setMsg({ ok: false, text: (e as Error).name === 'NotAllowedError' ? 'הזיהוי עם Face ID בוטל, ולכן המחירים לא עודכנו. אפשר לנסות שוב.' : /fetch|Load failed|network/i.test(m) ? 'אין חיבור לאינטרנט. המחירים השמורים נשארו.' : `העדכון לא הצליח: ${m}. המחירים השמורים נשארו.` });
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-9">
      {data.transactions.length > 0 && !demo && (
        <section>
          <h2 className="text-2xl font-semibold">עדכון מחירים</h2>
          <dl className="my-4 divide-y divide-line border-y border-line">
            <div className="flex justify-between gap-3 py-3"><dt>ניירות מארצות הברית</dt><dd>{auto ? heDate(auto) : 'אין'}</dd></div>
            <div className="flex justify-between gap-3 py-3"><dt>ניירות מתל אביב, מחיר אמיתי</dt><dd>{manual ? heDate(manual) : 'אין'}</dd></div>
          </dl>
          <button className="btn btn-primary min-h-14 w-full text-lg" disabled={busy} onClick={updateNow}>{busy ? 'מעדכן...' : 'עדכון עכשיו'}</button>
          <p className="mt-2 text-muted">המחירים מתעדכנים לבד כשהאפליקציה פתוחה. פעם ב-12 שעות צריך לאשר עם Face ID.</p>
        </section>
      )}

      {!demo && (
        <section>
          <h2 className="text-xl font-semibold">{data.transactions.length ? 'עדכון הניירות מתל אביב' : 'טעינת התיק'}</h2>
          <p className="my-3">{data.transactions.length
            ? 'אין להם מקור מחירים חינמי, ולכן בין קובץ לקובץ מוצג אומדן. פעם בחודש שולחים ל-Claude צילום של התיק, מקבלים קובץ חדש וטוענים אותו כאן.'
            : 'בוחרים את קובץ התיק שקיבלת מ-Claude. הקובץ נקרא במכשיר בלבד ולא נשלח לשום מקום.'}</p>
          <label className={`btn flex w-full items-center justify-center ${data.transactions.length ? '' : 'btn-primary'}`}>בחירת קובץ התיק
            <input type="file" accept=".json,application/json" className="sr-only" onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
              setMsg(null); setPending(null);
              try { setPending(parseSnapshot(await f.text())); } catch (er) { setMsg({ ok: false, text: (er as Error).message }); }
            }} />
          </label>
          {pending && (
            <div className="mt-4 rounded-xl border border-line bg-surface p-4">
              <p className="font-semibold">בקובץ יש {pending.holdings.length} ניירות, נכון ל-{heDate(pending.asOf)}.</p>
              {data.transactions.some((t) => t.type === 'opening') && <p className="mt-1">הוא יחליף את התיק שנטען קודם.</p>}
              <div className="mt-3 flex gap-2">
                <button className="btn btn-primary flex-1" onClick={async () => {
                  try { const n = await loadSnapshot(pending); setMsg({ ok: true, text: `התיק נטען: ${n} ניירות.` }); } catch (er) { setMsg({ ok: false, text: (er as Error).message }); }
                  setPending(null);
                }}>טעינה</button>
                <button className="btn" onClick={() => setPending(null)}>ביטול</button>
              </div>
            </div>
          )}
        </section>
      )}
      {demo && <p>מוצג עכשיו תיק הדגמה עם נתונים בדויים. חוזרים לתיק האמיתי דרך התפריט, תחת "הגדרות".</p>}
      {msg && <p role="status" className={`rounded-xl bg-surface2 p-4 ${msg.ok ? '' : 'text-down'}`}>{msg.text}</p>}

      {data.transactions.length > 0 && !demo && (
        <section>
          <h2 className="text-xl font-semibold">גיבוי</h2>
          <p className="my-3">{settings.lastBackupAt ? `הגיבוי האחרון נעשה ב-${heDate(settings.lastBackupAt)}.` : 'עוד לא נעשה גיבוי. התיק שמור רק במכשיר הזה, ובלי גיבוי הוא יאבד אם האפליקציה תימחק.'}</p>
          <button className="btn w-full" onClick={openMenu}>להגדרות הגיבוי</button>
        </section>
      )}
    </div>
  );
}
