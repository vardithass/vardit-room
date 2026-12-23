import type { Cover as Name } from '../content/visuals';

/** Lesson illustrations, drawn here. They set the subject; the numbers are in the charts below them. */
export function Cover({ name }: { name: Name }) {
  return <svg viewBox="0 0 360 168" className="block w-full" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">{SCENES[name]}</svg>;
}
const blue = '#338ced', orange = '#f08a4b', aqua = '#19c3a2', pale = '#b3bbe4', line = '#46509a', panel = '#1c2354';

const SCENES: Record<Name, React.ReactNode> = {
  // Profits climb while the price falls.
  scissors: (<>
    {[34, 48, 60, 78, 98, 122].map((h, i) => <rect key={h} x={34 + i * 50} y={146 - h} width="30" height={h} rx="3" fill={blue} opacity={0.45 + i * 0.11} />)}
    <path d="M20 146h320" stroke={line} strokeWidth="2" />
    <path d="M28 46l48-22 46 8 34 26 40 2 46 44 50 8 38 22" stroke={orange} strokeWidth="5" />
    <path d="M316 137l15-3-4-15" stroke={orange} strokeWidth="5" />
  </>),
  chip: (<>
    {[0, 1, 2, 3, 4].map((i) => <g key={i} stroke={line} strokeWidth="3"><path d={`M${148 + i * 16} 42V${i % 2 ? 12 : 22}M${148 + i * 16} 126v${i % 2 ? 30 : 20}`} /><path d={`M138 ${52 + i * 16}H${i % 2 ? 60 : 88}M222 ${52 + i * 16}h${i % 2 ? 78 : 50}`} /><circle cx={i % 2 ? 56 : 84} cy={52 + i * 16} r="4" fill={aqua} stroke="none" /><circle cx={i % 2 ? 304 : 276} cy={52 + i * 16} r="4" fill={orange} stroke="none" /></g>)}
    <rect x="138" y="42" width="84" height="84" rx="8" fill={panel} stroke={blue} strokeWidth="4" />
    <rect x="160" y="64" width="40" height="40" rx="4" fill={blue} />
    <path d="M170 84h20M180 74v20" stroke="#fff" strokeWidth="3" />
  </>),
  datacenter: (<>
    {[0, 1, 2, 3, 4].map((c) => <g key={c}><rect x={30 + c * 62} y="28" width="52" height="118" rx="5" fill={panel} stroke={line} strokeWidth="2" />
      {[0, 1, 2, 3, 4, 5].map((r) => <g key={r}><path d={`M${38 + c * 62} ${42 + r * 18}h22`} stroke={pale} strokeWidth="3" opacity=".5" /><circle cx={72 + c * 62} cy={42 + r * 18} r="3.5" fill={(c * 2 + r) % 5 === 0 ? orange : (c + r) % 3 ? aqua : blue} /></g>)}</g>)}
    <path d="M14 146h332" stroke={line} strokeWidth="2" />
  </>),
  rates: (<>
    <path d="M30 146h300" stroke={line} strokeWidth="2" />
    <path d="M34 128h56v-22h56V80h56V54h56V32h60" stroke={orange} strokeWidth="5" />
    <circle cx="86" cy="58" r="13" stroke="#fff" strokeWidth="5" /><circle cx="122" cy="26" r="0" /><path d="M78 96l44-62" stroke="#fff" strokeWidth="5" /><circle cx="116" cy="78" r="13" stroke="#fff" strokeWidth="5" />
    <path d="M230 128h88M230 112h88" stroke={blue} strokeWidth="5" opacity=".7" />
  </>),
  world: (<>
    <circle cx="180" cy="84" r="66" fill={panel} stroke={blue} strokeWidth="3" />
    <path d="M114 84h132M180 18c36 38 36 94 0 132M180 18c-36 38-36 94 0 132M124 50c36 14 76 14 112 0M124 118c36-14 76-14 112 0" stroke={blue} strokeWidth="2" opacity=".7" />
    <path d="M58 110C80 40 130 60 180 84s96 40 122-34" stroke={orange} strokeWidth="4" strokeDasharray="2 10" />
    <circle cx="58" cy="110" r="9" fill={aqua} /><circle cx="302" cy="50" r="9" fill={orange} /><circle cx="180" cy="84" r="7" fill="#fff" />
  </>),
};
