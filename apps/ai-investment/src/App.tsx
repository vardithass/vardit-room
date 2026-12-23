import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { loadSettings, saveSetting, DEFAULT_SETTINGS } from './data/settings';
import { getDB } from './data/db';
import { useAnalysis, usePortfolioData } from './data/usePortfolio';
import { Overview } from './features/overview/Overview';
import { Holdings } from './features/portfolio/Holdings';
import { Transactions } from './features/portfolio/Transactions';
import { Accounts } from './features/portfolio/Accounts';
import { Import } from './features/portfolio/Import';
import { Settings } from './features/settings/Settings';
import { Upcoming } from './features/placeholders/Upcoming';

type Tab = 'overview' | 'portfolio' | 'ai' | 'research' | 'opps' | 'settings';
const TABS: [Tab, string, string][] = [
  ['overview', 'סקירה', '◎'], ['portfolio', 'התיק שלי', '▤'], ['ai', 'מודיעין AI', '◈'], ['research', 'מחקר', '◇'], ['opps', 'הזדמנויות', '△'],
];

export default function App() {
  const [tab, setTab] = useState<Tab>('overview');
  const [sub, setSub] = useState<'holdings' | 'transactions' | 'import' | 'accounts'>('holdings');
  const settings = useLiveQuery(() => loadSettings(), []) ?? DEFAULT_SETTINGS;
  const dataset = settings.dataset;
  const data = usePortfolioData(dataset);
  const analysis = useAnalysis(data);
  const fxStamp = useLiveQuery(async () => (await getDB().fxRates.orderBy('date').last())?.date ?? null, []);

  // "Since last visit": remember the previous visit, then stamp this one.
  const [prevVisit] = useState(() => settings.lastVisitAt);
  useEffect(() => {
    const t = setTimeout(() => void saveSetting('lastVisitAt', new Date().toISOString()), 5000);
    return () => clearTimeout(t);
  }, []);

  const nameOf = useMemo(() => {
    const m = new Map(data?.instruments.map((i) => [i.id, i.symbol]) ?? []);
    return (id: string) => m.get(id) ?? (id.startsWith('cash:') ? 'מזומן' : id);
  }, [data]);
  const lastPrice = data?.prices.reduce<string | null>((a, p) => (!a || p.retrievedAt > a ? p.retrievedAt : a), null);
  const currencies = [...new Set(data?.instruments.map((i) => i.currency) ?? [])];

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col">
      <header className="sticky top-0 z-10 border-b border-line bg-bg/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="flex items-center justify-between py-2">
          <h1 className="text-base font-semibold">AI Investment Intelligence</h1>
          <button className={`btn ${tab === 'settings' ? 'btn-primary' : ''}`} onClick={() => setTab('settings')} aria-label="הגדרות">⚙</button>
        </div>
        <div className="flex flex-wrap gap-x-3 pb-2 text-[11px] text-muted">
          {dataset === 'demo' && <span className="rounded bg-warn/20 px-1.5 text-warn">תיק הדגמה – נתונים בדויים</span>}
          <span>מחירים: {lastPrice ? <span className="num">{lastPrice.slice(0, 16).replace('T', ' ')}</span> : 'לא עודכנו'}</span>
          <span>שער יציג: {fxStamp ? <span className="num">{fxStamp}</span> : 'אין'}</span>
          {settings.privateMode && <span className="text-accent">מצב פרטי מלא</span>}
          <span>הנתונים שמורים במכשיר</span>
        </div>
      </header>

      <main className="flex-1 space-y-3 overflow-y-auto p-4 pb-24">
        {!data || !analysis ? <p className="text-muted">טוען...</p> : (
          <>
            {tab === 'overview' && <Overview data={data} analysis={analysis} settings={{ ...settings, lastVisitAt: prevVisit }} nameOf={nameOf} />}
            {tab === 'portfolio' && (
              <>
                <div className="flex gap-1 overflow-x-auto">
                  {([['holdings', 'אחזקות'], ['transactions', 'עסקאות'], ['import', 'ייבוא'], ['accounts', 'חשבונות']] as const).map(([k, l]) => (
                    <button key={k} className={`btn whitespace-nowrap ${sub === k ? 'btn-primary' : ''}`} onClick={() => setSub(k)}>{l}</button>
                  ))}
                </div>
                {sub === 'holdings' && <Holdings data={data} valuation={analysis.valuation} />}
                {sub === 'transactions' && <Transactions data={data} dataset={dataset} />}
                {sub === 'import' && <Import data={data} dataset={dataset} />}
                {sub === 'accounts' && <Accounts data={data} dataset={dataset} />}
              </>
            )}
            {tab === 'ai' && <Upcoming title="מודיעין תעשיית AI" phase={3} items={['מפת שרשרת הערך', 'מרשם צווארי בקבוק', 'כרטיסי התפתחות עם ראיות ומקורות']} />}
            {tab === 'research' && <Upcoming title="מחקר והערכת שווי" phase={4} items={['פרופיל חברה', 'DCF בשלושה תרחישים ו-reverse DCF', 'מעקב תזות']} />}
            {tab === 'opps' && <Upcoming title="הזדמנויות" phase={5} items={['גילוי חברות', 'התראות מותאמות לתיק']} />}
            {tab === 'settings' && <Settings settings={settings} dataset={dataset} currencies={currencies} />}
          </>
        )}
      </main>

      <nav className="fixed inset-x-0 bottom-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid max-w-3xl grid-cols-5">
          {TABS.map(([k, l, icon]) => (
            <button key={k} onClick={() => setTab(k)} className={`py-2 text-center text-[11px] ${tab === k ? 'text-accent' : 'text-muted'}`}>
              <div className="text-lg leading-none">{icon}</div>{l}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
