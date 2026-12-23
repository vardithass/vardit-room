import type { ReactNode } from 'react';
import type { PortfolioData } from '../../data/usePortfolio';
import type { Valuation } from '../../domain/portfolio/valuation';
import { exposure } from '../../domain/portfolio/simple';
import { ZERO } from '../../domain/money';
import type { Fund, Watched, Watchlist } from '../../content/watchlist';
import { Icon } from '../../ui/icons';
import { Bars, Picture } from '../../ui/charts';
import { Money } from '../../ui/kit';
import { heDate } from '../../ui/format';

const STANCE = { buy: 'בעד קנייה', hold: 'להחזיק', sell: 'בעד מכירה' } as const;
const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 100 ? 2 : 0 })}`;

export function Watch({ w, data, valuation }: { w: Watchlist; data: PortfolioData; valuation: Valuation }) {
  return (
    <article className="space-y-6">
      <header>
        <p className="text-muted">נכון ל-{heDate(w.date)}</p>
        <h2 className="mt-1 text-[1.7rem] font-bold leading-snug">מניות וקרנות סל במעקב</h2>
        <p className="mt-3">{w.intro}</p>
        <p className="mt-4 border-r-4 border-accent pr-4">{w.lesson}</p>
      </header>
      {w.themes ? (
        <>
          <Glance w={w} />
          {w.themes.map((t) => (
            <section key={t.id} className="pt-4">
              <h3 className="text-xl font-bold">{t.title}</h3>
              <p className="mt-2">{t.now}</p>
              <Src ns={t.sources} w={w} />
              {t.visual && <Picture v={t.visual} source={<SrcText ns={t.visual.sources!} w={w} />} />}
              <div className="mt-4 divide-y divide-line border-y border-line">
                {t.stocks.map((x) => { const s = w.stocks.find((y) => y.symbol === x)!; return <Stock key={x} s={s} w={w} data={data} valuation={valuation} />; })}
                {t.etfs.map((f) => <Etf key={f.symbol} f={f} w={w} data={data} valuation={valuation} />)}
              </div>
            </section>
          ))}
        </>
      ) : (
        <div className="divide-y divide-line border-y border-line">
          {w.stocks.map((s) => <Stock key={s.symbol} s={s} w={w} data={data} valuation={valuation} />)}
        </div>
      )}
      <p className="text-sm text-muted">המידע כללי ונועד ללימוד. הוא לא ייעוץ השקעות ולא המלצה לקנות או למכור, והוא לא מתחשב במצב האישי שלך. לקרנות שנסחרות בארצות הברית יש כללי מס משלהן, ולכן לפני כל החלטה כדאי לבדוק עם הבנק או עם יועץ. יעד מחיר הוא דעה של אנליסט, ולעיתים קרובות הוא טועה. הרשימה נכתבה בידי Claude, מודל של Anthropic, שיש לה קשרים עסקיים עם חלק מהחברות בענף, ובהן מיקרוסופט, גוגל ואנבידיה שהשקיעו בה.</p>
    </article>
  );
}

/** Opens an entry and brings it into view. */
function show(symbol: string) {
  const el = document.getElementById(`w-${symbol}`) as HTMLDetailsElement | null;
  if (el) { el.open = true; el.scrollIntoView({ block: 'start' }); el.querySelector('summary')?.focus({ preventScroll: true }); }
}

function Glance({ w }: { w: Watchlist }) {
  return (
    <section className="deep -mx-4 px-4 py-5">
      <h3 className="mb-4 text-lg font-bold">כל הסימולים במבט אחד</h3>
      <dl className="space-y-4">{w.themes!.map((t) => (
        <div key={t.id}>
          <dt>{t.title}</dt>
          <dd className="mt-1.5 flex flex-wrap gap-2">
            {t.stocks.map((s) => <Chip key={s} symbol={s} name={w.stocks.find((x) => x.symbol === s)!.name} />)}
            {t.etfs.map((f) => <Chip key={f.symbol} symbol={f.symbol} name={f.name} fund />)}
          </dd>
        </div>
      ))}</dl>
      <p className="mt-4 text-sm text-deepmuted">סימול בלבן הוא קרן סל, סימול במסגרת הוא מניה. לחיצה פותחת הסבר.</p>
    </section>
  );
}
const Chip = ({ symbol, name, fund = false }: { symbol: string; name: string; fund?: boolean }) => (
  <button className={`num min-h-11 rounded-lg px-3 font-semibold ${fund ? 'bg-white text-deep' : 'border border-deepmuted'}`} aria-label={`${symbol}, ${name}, ${fund ? 'קרן סל' : 'מניה'}`} onClick={() => show(symbol)}>{symbol}</button>
);

function Etf({ f, w, data, valuation }: { f: Fund; w: Watchlist; data: PortfolioData; valuation: Valuation }) {
  const mine = f.tag ? exposure(valuation, data.instruments, f.tag) : null;
  return (
    <details id={`w-${f.symbol}`} className="scroll-mt-2">
      <summary className="flex min-h-20 items-center gap-4 py-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-accent text-onaccent"><Icon name="basket" /></span>
        <span className="min-w-0 flex-1"><span className="num text-lg font-semibold">{f.symbol}</span> <span className="text-sm text-muted">קרן סל</span><br /><span className="text-muted">{f.name}</span></span>
        <span className="chev text-muted" aria-hidden="true" />
      </summary>
      <div className="space-y-6 pb-7">
        <Part title="מה יש בקרן"><p>{f.what}</p><p className="mt-1">דמי ניהול: <span className="num font-semibold">{f.fee}%</span> בשנה.</p></Part>
        {f.holdings.length > 0 && (
          <figure className="rounded-lg border border-line bg-surface p-4">
            <figcaption className="mb-4 font-semibold">ההחזקות הגדולות, באחוזים מהקרן</figcaption>
            <Bars items={f.holdings.map((h) => ({ label: h.name, value: h.weight, show: `${h.weight.toFixed(1)}%` }))} />
          </figure>
        )}
        <Part title="למה כדאי להכיר אותה"><p>{f.why}</p></Part>
        {mine?.value.gt(0) && <Part title="הקשר לתיק שלך"><p>כבר יש לך <strong><Money v={mine.value} /></strong> בניירות מאותו תחום: {mine.names.slice(0, 3).join(', ')}{mine.names.length > 3 ? ` ועוד ${mine.names.length - 3}` : ''}.</p></Part>}
        <Part title="ממה להיזהר"><p>{f.caution}</p></Part>
        {f.similar && <Part title="קרן דומה להשוואה"><p>{f.similar}</p></Part>}
        <Src ns={f.sources} w={w} />
      </div>
    </details>
  );
}

function Stock({ s, w, data, valuation }: { s: Watched; w: Watchlist; data: PortfolioData; valuation: Valuation }) {
  const ids = new Set(data.instruments.filter((i) => i.symbol === s.symbol || s.also?.includes(i.symbol)).map((i) => i.id));
  const direct = valuation.positions.filter((p) => ids.has(p.instrumentId)).reduce((a, p) => a.plus(p.valueILS ?? ZERO), ZERO);
  const through = s.via ? exposure(valuation, data.instruments, s.via.tag).value : ZERO;
  return (
    <details id={`w-${s.symbol}`} className="scroll-mt-2">
      <summary className="flex min-h-20 items-center gap-4 py-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-deep text-white"><Icon name={s.icon} /></span>
        <span className="min-w-0 flex-1"><span className="text-lg font-semibold">{s.name}</span> <span className="num text-sm text-muted">{s.symbol}</span><br /><span className="text-muted">{s.role}</span></span>
        <span className="chev text-muted" aria-hidden="true" />
      </summary>
      <div className="space-y-6 pb-7">
        <Part title="מה החברה עושה"><p>{s.what}</p></Part>
        <Part title="למה כדאי להכיר אותה"><p>{s.why}</p><Src ns={s.whySources} w={w} /></Part>
        {(direct.gt(0) || s.via) && (
          <Part title="הקשר לתיק שלך">
            {direct.gt(0) && <p>יש לך אותה ישירות: <strong><Money v={direct} /></strong>.</p>}
            {s.via && <p>{s.via.text}{through.gt(0) && s.via.weight && <> דרך הקרנות שלך על המדד יש לך בה כ-<strong><Money v={through.times(s.via.weight)} /></strong>.</>}{through.gt(0) && !s.via.weight && ' לכן יש לך בה חלק קטן דרך הקרנות.'}</p>}
          </Part>
        )}
        <Range s={s} w={w} />
        <Part title="מי אומר מה, ולמה">
          <ul className="space-y-4">{s.opinions.map((o) => (
            <li key={o.who + o.date}>
              <p className="flex flex-wrap items-baseline justify-between gap-x-3"><strong>{o.who}</strong><span className="text-muted">{heDate(o.date)}</span></p>
              <p><span className={`rounded px-2 py-0.5 text-sm font-semibold ${o.stance === 'buy' ? 'bg-accent text-onaccent' : 'bg-surface2'}`}>{STANCE[o.stance]}</span>{o.target && <> יעד <span className="num font-semibold">{usd(o.target)}</span></>}</p>
              {o.reason && <p className="mt-1">{o.reason}</p>}
              <Src ns={o.sources} w={w} />
            </li>
          ))}</ul>
        </Part>
        <Part title="מה יכול להשתבש"><ul className="list-disc space-y-1 pr-5">{s.risks.map((r) => <li key={r}>{r}</li>)}</ul></Part>
        <Part title="מה לבדוק בהמשך"><p>{s.check}</p></Part>
      </div>
    </details>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => <section><h3 className="mb-1 font-semibold">{title}</h3>{children}</section>;

/** Last price against the analysts' targets, on one scale (low on the left, like a ruler). */
function Range({ s, w }: { s: Watched; w: Watchlist }) {
  const t = s.targets; const lo = Math.min(t.low, s.price.value) * 0.92; const hi = Math.max(t.high, s.price.value) * 1.03;
  const at = (n: number) => `${((n - lo) / (hi - lo)) * 100}%`;
  return (
    <figure className="rounded-lg border border-line bg-surface p-4">
      <figcaption className="font-semibold">המחיר מול היעדים של האנליסטים</figcaption>
      <div className="relative mx-1 my-6 h-3" dir="ltr" aria-hidden="true">
        <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
        <span className="absolute inset-y-0 rounded bg-soft" style={{ left: at(t.low), width: `calc(${at(t.high)} - ${at(t.low)})` }} />
        <span className="absolute -inset-y-1 w-1 -translate-x-1/2 rounded bg-ink" style={{ left: at(t.avg) }} />
        <span className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-surface bg-accent" style={{ left: at(s.price.value) }} />
      </div>
      <dl className="space-y-1">
        <Key mark={<span className="h-4 w-4 rounded-full bg-accent" />} k={`מחיר, ${heDate(s.price.asOf)}`} v={usd(s.price.value)} />
        <Key mark={<span className="h-4 w-1 rounded bg-ink" />} k="ממוצע היעדים" v={usd(t.avg)} />
        <Key mark={<span className="h-3 w-4 rounded bg-soft" />} k="מהנמוך לגבוה" v={`${usd(t.low)} – ${usd(t.high)}`} />
      </dl>
      <p className="mt-2 text-sm text-muted">{t.note}.</p>
      <Src ns={t.sources} w={w} />
    </figure>
  );
}
const Key = ({ mark, k, v }: { mark: ReactNode; k: string; v: string }) => <div className="flex items-center gap-2"><span className="flex w-5 justify-center" aria-hidden="true">{mark}</span><dt className="flex-1">{k}</dt><dd className="num font-semibold">{v}</dd></div>;

const Src = (p: { ns: number[]; w: Watchlist }) => <p className="mt-1 text-sm text-muted"><SrcText {...p} /></p>;
function SrcText({ ns, w }: { ns: number[]; w: Watchlist }) {
  return <>מקור: {ns.map((n, i) => { const s = w.sources[n - 1]!; return <span key={n}>{i > 0 && ', '}<a className="text-accent underline" href={s.url} target="_blank" rel="noreferrer">{s.name}</a></span>; })}</>;
}
