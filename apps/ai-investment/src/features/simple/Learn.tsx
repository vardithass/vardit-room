import { useState } from 'react';
import type { PortfolioData } from '../../data/usePortfolio';
import type { Valuation } from '../../domain/portfolio/valuation';
import { exposure } from '../../domain/portfolio/simple';
import { type Claim, type Lesson } from '../../content/lessons';
import { COVERS, isVisual, type Slot } from '../../content/visuals';
import type { Watchlist } from '../../content/watchlist';
import { Picture } from '../../ui/charts';
import { Cover } from '../../ui/Cover';
import { Watch } from './Watch';
import { saveSetting } from '../../data/settings';
import { Money } from '../../ui/kit';
import { heDate } from '../../ui/format';

const KIND: Record<Claim['kind'], string> = { fact: 'עובדה', report: 'דיווח שלא אושר', assessment: 'הערכה' };

export function Learn({ lessons, watchlist, data, valuation, read }: { lessons: Lesson[]; watchlist: Watchlist; data: PortfolioData; valuation: Valuation; read: string[] }) {
  const [view, setView] = useState<'lesson' | 'watch'>('lesson');
  return (
    <div className="space-y-6 pt-3">
      <div className="seg bg-surface">
        <button aria-pressed={view === 'lesson'} onClick={() => setView('lesson')}>שיעור השוק</button>
        <button aria-pressed={view === 'watch'} onClick={() => setView('watch')}>מניות וקרנות</button>
      </div>
      {view === 'lesson' ? <Lessons lessons={lessons} data={data} valuation={valuation} read={read} /> : <Watch w={watchlist} data={data} valuation={valuation} />}
    </div>
  );
}

function Lessons({ lessons, data, valuation, read }: { lessons: Lesson[]; data: PortfolioData; valuation: Valuation; read: string[] }) {
  const [id, setId] = useState<string | null>(null);
  const lesson = lessons.find((l) => l.id === id) ?? lessons[0];
  if (!lesson) return <p>עוד אין שיעורים.</p>;
  const others = lessons.filter((l) => l.id !== lesson.id);
  const open = (next: string) => { setId(next); document.querySelector('main')?.scrollTo(0, 0); };
  return (
    <div className="space-y-8">
      <LessonView key={lesson.id} l={lesson} data={data} valuation={valuation} />
      <button className="btn btn-primary w-full" disabled={read.includes(lesson.id)} onClick={() => saveSetting('lessonsRead', [...read, lesson.id])}>
        {read.includes(lesson.id) ? 'סיימת את השיעור הזה' : 'סיימתי את השיעור'}
      </button>
      {others.length > 0 && (
        <section>
          <H>שיעורים נוספים</H>
          <ul className="divide-y divide-line">{others.map((l) => (
            <li key={l.id}><button className="min-h-14 w-full py-3 text-right" onClick={() => open(l.id)}><span className="block font-semibold">{l.title}</span><span className="text-muted">{heDate(l.date)}{read.includes(l.id) ? ', נקרא' : ''}</span></button></li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

const H = ({ children }: { children: React.ReactNode }) => <h3 className="mb-3 text-xl font-bold">{children}</h3>;

function LessonView({ l, data, valuation }: { l: Lesson; data: PortfolioData; valuation: Valuation }) {
  const mine = l.exposures.map((e) => ({ ...e, ...exposure(valuation, data.instruments, e.tag) })).filter((e) => e.value.gt(0)).sort((a, b) => b.value.cmp(a.value));
  const through = l.lookThrough.map((t) => ({ ...t, value: exposure(valuation, data.instruments, t.tag).value.times(t.weight) })).filter((t) => t.value.gt(0));
  const pics = (after: Slot) => (l.visuals ?? []).filter((v) => isVisual(v) && v.after === after).map((v) => <Picture key={v.title} v={v} source={v.sources?.length ? <Src ns={v.sources} l={l} /> : undefined} />);
  return (
    <article className="space-y-9">
      <header>
        {l.cover && COVERS.includes(l.cover) && <div className="deep -mx-4 mb-5 px-4 py-3"><Cover name={l.cover} /></div>}
        <p className="text-muted">{heDate(l.date)}, {l.minutes} דקות קריאה</p>
        <h2 className="mt-1 text-[1.7rem] font-bold leading-snug">{l.title}</h2>
        <div className="mt-4 space-y-3 border-r-4 border-accent pr-4 text-lg">{l.short.map((s) => <p key={s}>{s}</p>)}</div>
      </header>

      <section><H>מה קרה</H><Claims items={l.happened} l={l} />{pics('happened')}</section>

      <section>
        <H>{l.concept.title}</H>
        <div className="space-y-3">{l.concept.paragraphs.map((p) => <p key={p}>{p}</p>)}</div>
        <p className="mt-1 text-sm text-muted"><Src ns={l.concept.sources} l={l} /></p>
        {pics('concept')}
        <div className="mt-4 rounded-lg border border-line bg-surface p-4">
          <p className="font-semibold">{l.concept.example.title}</p>
          <table className="my-3 w-full text-right [&_td]:pr-3 [&_th]:pr-3 [&_th:first-child]:pr-0">
            <thead><tr className="text-muted">{l.concept.example.head.map((h, i) => <th key={i} scope="col" className="py-1 font-normal">{h}</th>)}</tr></thead>
            <tbody>{l.concept.example.rows.map((r) => <tr key={r[0]} className="border-t border-line"><th scope="row" className="py-2 font-normal">{r[0]}</th><td>{r[1]}</td><td>{r[2]}</td></tr>)}</tbody>
          </table>
          <p>{l.concept.example.conclusion}</p>
        </div>
      </section>

      <section>
        <H>{l.chain.title}</H>
        <ol className="space-y-4">{l.chain.steps.map((s, i) => (
          <li key={s} className="flex gap-3"><span className="num flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent font-semibold text-onaccent">{i + 1}</span><span>{s}</span></li>
        ))}</ol>
        <p className="mt-3 text-sm text-muted"><Src ns={l.chain.sources} l={l} /></p>
        {pics('chain')}
      </section>

      <section><H>מה תומך באופטימיות</H><Claims items={l.forCase} l={l} />{pics('forCase')}</section>
      <section><H>מה מדליק נורה אדומה</H><Claims items={l.againstCase} l={l} />{pics('againstCase')}</section>
      <section><H>מה עוד לא יודעים</H><ul className="list-disc space-y-2 pr-5">{l.unknown.map((u) => <li key={u}>{u}</li>)}</ul></section>

      {mine.length > 0 && (
        <section>
          <H>איך זה קשור לתיק שלך</H>
          <p className="mb-4 text-muted">החישוב נעשה במכשיר שלך. נייר אחד יכול להופיע בכמה סעיפים, ולכן הסכומים לא מתחברים ל-100%.</p>
          <ul className="divide-y divide-line border-y border-line">{mine.map((e) => (
            <li key={e.tag} className="py-4">
              <p className="flex justify-between gap-3 font-semibold"><span>{e.title}</span><span className="shrink-0"><Money v={e.value} /></span></p>
              <p className="text-muted"><span className="num">{(e.share * 100).toFixed(1)}%</span> מהתיק: {e.names.slice(0, 3).join(', ')}{e.names.length > 3 ? ` ועוד ${e.names.length - 3}` : ''}</p>
              <p className="mt-2">{e.text}</p>
              <p className="text-sm text-muted"><Src ns={e.sources} l={l} /></p>
            </li>
          ))}</ul>
          {pics('exposures')}
          {through.length > 0 && (
            <div className="mt-5 space-y-4 rounded-lg bg-surface2 p-4">
              <p className="font-semibold">מה מסתתר בתוך הקרנות</p>
              {through.map((t) => <div key={t.label}><p className="flex justify-between gap-3"><span>{t.label}</span><span className="shrink-0 font-semibold">כ-<Money v={t.value} /></span></p><p className="text-muted">{t.text}</p></div>)}
            </div>
          )}
        </section>
      )}

      <section><H>על מה להסתכל בהמשך</H><ul className="space-y-4">{l.watch.map((w) => <li key={w.what}><p className="text-muted">{w.when}</p><p className="font-semibold">{w.what}</p><p>{w.why}</p><p className="text-sm text-muted"><Src ns={w.sources} l={l} /></p></li>)}</ul></section>
      <Quiz l={l} />
      <section><H>מילים חדשות</H><dl className="space-y-3">{l.words.map((w) => <div key={w.term}><dt className="font-semibold">{w.term}</dt><dd>{w.meaning}</dd></div>)}</dl></section>

      <details>
        <summary className="flex min-h-11 items-center gap-3 font-semibold">כל המקורות ({l.sources.length}) <span className="chev" aria-hidden="true" /></summary>
        <ol className="mt-2 list-decimal space-y-2 pr-6">{l.sources.map((s) => <li key={s.url}><a className="text-accent underline" href={s.url} target="_blank" rel="noreferrer">{s.name}</a>, {heDate(s.date)}</li>)}</ol>
      </details>
      <p className="text-sm text-muted">השיעור נכתב בידי Claude, מודל של Anthropic, שהיא בעצמה חברת AI. הוא נועד ללימוד. הוא לא ייעוץ השקעות, ולא המלצה לקנות או למכור.</p>
    </article>
  );
}

function Src({ ns, l }: { ns?: number[]; l: Lesson }) {
  if (!ns?.length) return null;
  return <>מקור: {ns.map((n, i) => {
    const s = l.sources[n - 1]!;
    return <span key={n}>{i > 0 && ', '}<a className="text-accent underline" href={s.url} target="_blank" rel="noreferrer">{s.name}</a></span>;
  })}</>;
}

function Claims({ items, l }: { items: Claim[]; l: Lesson }) {
  return (
    <ul className="space-y-5">{items.map((c) => (
      <li key={c.title}>
        <p className="font-semibold">{c.title}</p>
        <p>{c.text}</p>
        <p className="mt-1 text-sm text-muted">{KIND[c.kind]}. <Src ns={c.sources} l={l} /></p>
      </li>
    ))}</ul>
  );
}

function Quiz({ l }: { l: Lesson }) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  return (
    <section>
      <H>בודקים שהבנו</H>
      <div className="space-y-7">{l.quiz.map((q, qi) => {
        const p = picked[qi];
        return (
          <fieldset key={q.q}>
            <legend className="mb-2 font-semibold">{q.q}</legend>
            <div className="space-y-2">{q.options.map((o, oi) => {
              const state = p === undefined ? '' : oi === q.answer ? 'border-up! border-2!' : oi === p ? 'border-down! border-2!' : '';
              return <button key={o} className={`btn w-full text-right ${state}`} disabled={p !== undefined && oi !== p && oi !== q.answer} aria-pressed={p === oi} onClick={() => p === undefined && setPicked({ ...picked, [qi]: oi })}>{o}{p !== undefined && oi === q.answer && <strong className="text-up"> (התשובה הנכונה)</strong>}</button>;
            })}</div>
            {p !== undefined && <p className="mt-3" role="status"><strong>{p === q.answer ? 'נכון.' : 'לא בדיוק.'}</strong> {q.explain}</p>}
          </fieldset>
        );
      })}</div>
    </section>
  );
}
