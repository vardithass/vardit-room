import { isIcon, type IconName } from '../ui/icons';

/** Pictures inside a lesson. All are drawn by the app from numbers, so a lesson never ships an image file. */
export type Slot = 'happened' | 'concept' | 'chain' | 'forCase' | 'againstCase' | 'exposures';
export const SLOTS: Slot[] = ['happened', 'concept', 'chain', 'forCase', 'againstCase', 'exposures'];
interface Base { after: Slot; title: string; note?: string; sources?: number[] }
export type Visual = Base & (
  /** Comparison of 2–6 numbers. `show` is the text beside the bar. Negative values go the other way. */
  | { type: 'bars'; items: { label: string; value: number; show: string; strong?: boolean }[] }
  /** Price as an area: width = profit, height = multiple. */
  | { type: 'area'; widthName: string; heightName: string; areaName: string; states: { label: string; width: number; height: number }[] }
  /** `count` of 100. */
  | { type: 'dots'; count: number; yes: string; no: string }
  /** Who does what, step by step. */
  | { type: 'flow'; steps: { icon: IconName; title: string; text: string }[] }
);
export const COVERS = ['scissors', 'chip', 'datacenter', 'rates', 'world'] as const;
export type Cover = (typeof COVERS)[number];

const str = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const list = (v: unknown, min: number, max: number): v is Record<string, unknown>[] => Array.isArray(v) && v.length >= min && v.length <= max;

export function isVisual(x: unknown): x is Visual {
  const v = x as Record<string, unknown> | null;
  if (!v || !SLOTS.includes(v.after as Slot) || !str(v.title)) return false;
  switch (v.type) {
    case 'bars': return list(v.items, 2, 6) && v.items.every((i) => str(i.label) && num(i.value) && str(i.show)) && v.items.some((i) => i.value !== 0);
    case 'area': return str(v.widthName) && str(v.heightName) && str(v.areaName) && list(v.states, 2, 2) && v.states.every((s) => str(s.label) && num(s.width) && num(s.height) && (s.width as number) > 0 && (s.height as number) > 0);
    case 'dots': return Number.isInteger(v.count) && (v.count as number) > 0 && (v.count as number) < 100 && str(v.yes) && str(v.no);
    case 'flow': return list(v.steps, 2, 6) && v.steps.every((s) => isIcon(s.icon) && str(s.title) && str(s.text));
    default: return false;
  }
}
