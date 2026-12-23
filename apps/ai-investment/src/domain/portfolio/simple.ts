import { ZERO, type Decimal } from '../money';
import type { GroupId, Instrument } from '../types';
import type { PricedPosition, Valuation } from './valuation';

export const GROUP_INFO: Record<GroupId, { name: string; about: string }> = {
  broad: { name: 'קרנות מדד רחבות', about: 'כל קרן מחזיקה מאות או אלפי חברות, בעיקר מארצות הברית ומשאר העולם.' },
  tech: { name: 'טכנולוגיה', about: 'חברות טכנולוגיה וקרנות שמתמקדות בהן. עולות ויורדות חזק יותר מהשוק הכללי.' },
  israel: { name: 'מניות ישראליות', about: 'חברות שנסחרות בבורסה בתל אביב.' },
  bonds: { name: 'איגרות חוב', about: 'הלוואות לחברות. מקבלים ריבית, ובדרך כלל התנודות קטנות יותר מאשר במניות.' },
  bitcoin: { name: 'ביטקוין', about: 'השקעות שהמחיר שלהן תלוי בעיקר במחיר הביטקוין. תנודתיות מאוד.' },
  themes: { name: 'ענפים מיוחדים', about: 'קרנות שמתמקדות בענף אחד, למשל ביטחון או אנרגיה.' },
  other: { name: 'שאר ההשקעות', about: 'ניירות שעוד לא שויכו לקבוצה.' },
};
const ORDER = Object.keys(GROUP_INFO) as GroupId[];

export interface Row { inst: Instrument; pos: PricedPosition; gain: number | null }
export interface Group { id: GroupId; value: Decimal; share: number; rows: Row[] }

const fallback = (i: Instrument): GroupId => i.group ?? (i.assetClass === 'bond' ? 'bonds' : 'other');

export function groupHoldings(v: Valuation, instruments: Instrument[]): Group[] {
  const byId = new Map(instruments.map((i) => [i.id, i]));
  const groups = new Map<GroupId, Row[]>();
  for (const pos of v.positions) {
    const inst = byId.get(pos.instrumentId);
    if (!inst || pos.quantity.isZero()) continue;
    const gain = pos.unrealizedILS && pos.costILS.gt(0) ? pos.unrealizedILS.div(pos.costILS).toNumber() : null;
    const g = fallback(inst);
    groups.set(g, [...(groups.get(g) ?? []), { inst, pos, gain }]);
  }
  return ORDER.filter((id) => groups.has(id)).map((id) => {
    const rows = groups.get(id)!.sort((a, b) => (b.pos.valueILS ?? ZERO).cmp(a.pos.valueILS ?? ZERO));
    const value = rows.reduce((a, r) => a.plus(r.pos.valueILS ?? ZERO), ZERO);
    return { id, value, share: v.valuedILS.gt(0) ? value.div(v.valuedILS).toNumber() : 0, rows };
  });
}

/** Gain only over positions that have a value; never mixes in the cost of unpriced ones. */
export function totalGain(v: Valuation): { gain: Decimal; pct: number | null } {
  const priced = v.positions.filter((p) => p.unrealizedILS && !p.quantity.isZero());
  const gain = priced.reduce((a, p) => a.plus(p.unrealizedILS!), ZERO);
  const cost = priced.reduce((a, p) => a.plus(p.costILS), ZERO);
  return { gain, pct: cost.gt(0) ? gain.div(cost).toNumber() : null };
}

/** How much of the portfolio carries an exposure tag. Computed on the device only. */
export function exposure(v: Valuation, instruments: Instrument[], tag: string): { value: Decimal; share: number; names: string[] } {
  const tagged = new Map(instruments.filter((i) => i.tags?.includes(tag)).map((i) => [i.id, i.name]));
  const hit = v.positions.filter((p) => tagged.has(p.instrumentId) && p.valueILS?.gt(0)).sort((a, b) => b.valueILS!.cmp(a.valueILS!));
  const value = hit.reduce((a, p) => a.plus(p.valueILS!), ZERO);
  return { value, share: v.valuedILS.gt(0) ? value.div(v.valuedILS).toNumber() : 0, names: hit.map((p) => tagged.get(p.instrumentId)!) };
}
