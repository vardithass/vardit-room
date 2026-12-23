import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { loadSettings, saveSetting, DEFAULT_SETTINGS, type AppSettings } from './data/settings';
import { useAnalysis, usePortfolioData } from './data/usePortfolio';
import { Overview } from './features/overview/Overview';
import { Holdings } from './features/portfolio/Holdings';
import { Transactions } from './features/portfolio/Transactions';
import { Accounts } from './features/portfolio/Accounts';
import { Import } from './features/portfolio/Import';
import { Settings } from './features/settings/Settings';
import { MyPortfolio } from './features/simple/MyPortfolio';
import { Learn } from './features/simple/Learn';
import { Update } from './features/simple/Update';
import { useLessons, useWatchlist } from './content/lessons';
import { useSync } from './features/simple/useSync';
import { Icon } from './ui/icons';

const TABS = [['portfolio', 'התיק שלי'], ['learn', 'AI והשוק'], ['update', 'עדכון']] as const;
const MENU = [
  ['settings', 'הגדרות', 'גודל הטקסט, גיבוי, פרטיות וכניסה'],
  ['overview', 'ניתוח מפורט', 'תשואות, מטבעות ודברים שדורשים בדיקה'],
  ['holdings', 'אחזקות', 'כל הנתונים על כל נייר ומחיר ידני'],
  ['transactions', 'עסקאות', 'הוספה ותיקון של קנייה או מכירה'],
  ['import', 'ייבוא קובץ', 'עסקאות מקובץ CSV'],
  ['accounts', 'חשבונות', 'ניהול החשבונות'],
] as const;
type Screen = (typeof TABS)[number][0] | (typeof MENU)[number][0] | 'menu';

export default function App() {
  const [screen, setScreen] = useState<Screen>('portfolio');
  const stored = useLiveQuery(() => loadSettings(), []);
  const settings = stored ?? DEFAULT_SETTINGS;
  const dataset = settings.dataset;
  const data = usePortfolioData(dataset);
  const analysis = useAnalysis(data);
  const main = useRef<HTMLElement>(null);
  const go = (s: Screen) => { setScreen(s); main.current?.scrollTo(0, 0); };

  useEffect(() => { document.documentElement.dataset.text = settings.textSize; }, [settings.textSize]);

  const [prevVisit, setPrevVisit] = useState<string | null>(null);
  const ready = stored !== undefined;
  useEffect(() => {
    if (!ready) return;
    setPrevVisit(settings.lastVisitAt);
    const t = setTimeout(() => void saveSetting('lastVisitAt', new Date().toISOString()), 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const currencies = useMemo(() => [...new Set(data?.instruments.map((i) => i.currency) ?? [])], [data?.instruments]);
  const sync = useSync(settings.lastSyncAt, ready && dataset === 'real' && !!data?.instruments.length);

  const nameOf = useMemo(() => {
    const m = new Map(data?.instruments.map((i) => [i.id, i.name]) ?? []);
    return (id: string) => m.get(id) ?? (id.startsWith('cash:') ? 'מזומן' : id);
  }, [data]);
  const lessons = useLessons();
  const watchlist = useWatchlist();
  const isTab = TABS.some(([k]) => k === screen);
  const newLesson = !!lessons[0] && !settings.lessonsRead.includes(lessons[0].id);

  return (
    <div className="mx-auto flex h-full max-w-2xl flex-col">
      <header className="flex items-center justify-between gap-3 bg-deep px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] text-white">
        <h1 className="text-xl font-bold">{isTab ? TABS.find(([k]) => k === screen)![1] : screen === 'menu' ? 'תפריט' : MENU.find(([k]) => k === screen)![1]}</h1>
        {isTab ? <button className="flex min-h-11 items-center gap-2 rounded-lg px-2" onClick={() => go('menu')}>תפריט <Icon name="menu" /></button> : <button className="min-h-11 rounded-lg border border-deepline px-4" onClick={() => go(screen === 'menu' ? 'portfolio' : 'menu')}>חזרה</button>}
      </header>
      {dataset === 'demo' && <p className="mx-4 rounded-lg bg-surface2 px-3 py-2 text-warn">תיק הדגמה, הנתונים בדויים</p>}

      <main ref={main} className="flex-1 overflow-y-auto px-4 pb-10">
        {!data || !analysis || !ready ? <p className="text-muted">טוען...</p> : (
          <>
            {screen === 'portfolio' && !settings.introDone && <Intro />}
            {screen === 'portfolio' && <MyPortfolio data={data} valuation={analysis.valuation} goUpdate={() => go('update')} sync={sync} />}
            {screen === 'learn' && <Learn lessons={lessons} watchlist={watchlist} data={data} valuation={analysis.valuation} read={settings.lessonsRead} />}
            {screen === 'update' && <div className="pt-5"><Update data={data} settings={settings} openMenu={() => go('settings')} /></div>}
            {screen === 'menu' && (
              <ul className="divide-y divide-line">{MENU.map(([k, l, d]) => (
                <li key={k}><button className="min-h-16 w-full py-3 text-right" onClick={() => go(k)}><span className="block text-lg font-semibold">{l}</span><span className="text-muted">{d}</span></button></li>
              ))}</ul>
            )}
            {screen === 'settings' && <div className="space-y-3 pt-4"><TextSize settings={settings} /><Settings settings={settings} dataset={dataset} currencies={currencies} /></div>}
            {screen === 'overview' && <div className="pt-4"><Overview data={data} analysis={analysis} settings={{ ...settings, lastVisitAt: prevVisit }} nameOf={nameOf} /></div>}
            {screen === 'holdings' && <div className="pt-4"><Holdings data={data} valuation={analysis.valuation} /></div>}
            {screen === 'transactions' && <div className="pt-4"><Transactions data={data} dataset={dataset} /></div>}
            {screen === 'import' && <div className="pt-4"><Import data={data} dataset={dataset} /></div>}
            {screen === 'accounts' && <div className="pt-4"><Accounts data={data} dataset={dataset} /></div>}
          </>
        )}
      </main>

      <nav aria-label="ראשי" className="tabbar grid grid-cols-3 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        {TABS.map(([k, l]) => (
          <button key={k} onClick={() => go(k)} aria-current={screen === k ? 'page' : undefined}
            className={`relative min-h-16 border-t-[3px] px-1 py-1.5 ${screen === k ? 'border-accent font-semibold text-accent' : 'border-transparent text-muted'}`}>
            <Icon name={k} className="mx-auto h-6 w-6" /><span className="block leading-tight">{l}</span>{k === 'learn' && newLesson && <span className="absolute right-1/2 top-1.5 h-2.5 w-2.5 -translate-x-3 rounded-full bg-down"><span className="sr-only">שיעור חדש</span></span>}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Intro() {
  return (
    <section className="my-4 rounded-lg bg-surface2 p-4">
      <h2 className="text-lg font-semibold">שלושה מסכים, וזה הכול</h2>
      <ul className="my-3 space-y-2">
        <li><strong>התיק שלי:</strong> כמה יש ובמה. לחיצה על כל שורה מסבירה אותה.</li>
        <li><strong>AI והשוק:</strong> שיעור מעמיק על מה שקורה, ומניות שכדאי להכיר.</li>
        <li><strong>עדכון:</strong> מתי עודכנו המחירים, וטעינת קובץ תיק חדש.</li>
      </ul>
      <button className="btn btn-primary w-full" onClick={() => saveSetting('introDone', true)}>הבנתי</button>
    </section>
  );
}

function TextSize({ settings }: { settings: AppSettings }) {
  return (
    <fieldset className="rounded-xl border border-line bg-surface p-4">
      <legend className="sr-only">גודל הטקסט</legend>
      <p className="mb-3 font-semibold" aria-hidden="true">גודל הטקסט</p>
      <div className="grid grid-cols-3 gap-2">{([['normal', 'רגיל'], ['large', 'גדול'], ['xlarge', 'ענק']] as const).map(([k, l]) => (
        <button key={k} className={`btn px-1 ${settings.textSize === k ? 'btn-primary' : ''}`} aria-pressed={settings.textSize === k} onClick={() => saveSetting('textSize', k)}>{l}</button>
      ))}</div>
    </fieldset>
  );
}
