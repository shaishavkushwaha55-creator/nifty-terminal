// What was traded at each price and what stood in the book, minute by minute (0.36.0): the data behind order flow candles and the heatmap.
// Both are short texts, so a competition's server can keep them with the market and send them to the screens. Nobody can see in them whose
// orders they were; of an iceberg only the part that shows is in the book.

/** Lots bought and sold at market, by price. */
export type Foot = Record<number, [number, number]>;
/** Lots that stood at each price, from `lo` upwards. */
export interface Heat { lo: number; q: number[] | Uint16Array; /** q is the sum of so many looks at the book (absent: one) */ n?: number }
/** Minutes that are kept, and how far from the price the book is looked at. */
export const FLOW_MINUTES = 240, HEAT_REACH = 40;

const b36 = (n: number) => Math.round(n).toString(36), n36 = (s: string) => parseInt(s, 36);
/** "first price|bought.sold,bought.sold,…", one entry for each price. */
export function packFoot(f: Foot): string {
  const p = Object.keys(f).map(Number); if (!p.length) return ''; const out: string[] = [], hi = Math.max(...p), lo = Math.min(...p);
  for (let x = lo; x <= hi; x++) { const r = f[x]; out.push(!r ? '' : r[1] ? `${r[0] ? b36(r[0]) : ''}.${b36(r[1])}` : b36(r[0])); } return `${b36(lo)}|${out.join(',')}`;
}
export function openFoot(t: string): Foot {
  const f: Foot = {}, i = t.indexOf('|'); if (i < 0) return f; let p = n36(t.slice(0, i));
  for (const x of t.slice(i + 1).split(',')) { if (x) { const [b, s] = x.split('.'); f[p] = [b ? n36(b) : 0, s ? n36(s) : 0]; } p++; } return f;
}
/** "first price|aabbcc…", two characters for each price: at most 1,295 of `unit` lots (a market where thousands stand at a price writes them in larger steps, and says so
 *  at the end: "…|3c"). */
export function packHeat(h: Heat, unit = 1): string { return `${b36(h.lo)}|${Array.from(h.q, x => b36(Math.max(0, Math.min(1295, x / unit))).padStart(2, '0')).join('')}${unit > 1 ? '|' + b36(unit) : ''}`; }
export function openHeat(t: string): Heat | null { const [lo, x, u] = t.split('|'); if (x == null) return null; const q: number[] = [], unit = u ? n36(u) : 1; for (let k = 0; k + 1 < x.length; k += 2) q.push(n36(x.slice(k, k + 2)) * unit); return { lo: n36(lo), q }; }
