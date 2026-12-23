export interface Rect { x: number; y: number; w: number; h: number }

/** Squarified treemap: rectangle area is proportional to value. Values must be positive and sorted descending. */
export function treemap(values: number[], box: Rect): Rect[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (!(total > 0) || box.w <= 0 || box.h <= 0) return values.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 }));
  const areas = values.map((v) => (v / total) * box.w * box.h);
  const out: Rect[] = [];
  let { x, y, w, h } = box;
  let i = 0;
  while (i < areas.length) {
    const side = Math.min(w, h);
    let n = 1;
    let sum = areas[i]!;
    const worst = (s: number, max: number, min: number) => Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
    while (i + n < areas.length && worst(sum + areas[i + n]!, areas[i]!, areas[i + n]!) <= worst(sum, areas[i]!, areas[i + n - 1]!)) sum += areas[i + n++]!;
    const thick = side > 0 ? sum / side : 0;
    let at = 0;
    for (let k = i; k < i + n; k++) {
      const len = thick > 0 ? areas[k]! / thick : 0;
      out.push(w >= h ? { x, y: y + at, w: thick, h: len } : { x: x + at, y, w: len, h: thick });
      at += len;
    }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    i += n;
  }
  return out;
}
