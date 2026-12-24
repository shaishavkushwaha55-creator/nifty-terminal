// From chosen files to a data set (0.59.0): reads them, says what was found in plain words, and fills candles of 5 to 60 minutes up with minutes, so that a replay has a clock.
import { MARKETS, type MarketId } from '../markets';
import { minutePath } from '../sim/ticks';
import { FILE_ZONES, FileError, joined, marketOf, readText, stepOf, textsOf, toUtc, zoneById, zoneOf, type FileMarket, type FileZone, type Found } from './files';
import type { Cols } from './pack';
import { PLANS, isoOf, plansOf } from './plan';

/** One text with candles. What cannot be told from it, he is asked: which market it is, or its time zone. */
export interface Piece { found: Found; market: FileMarket | null; zone: string | null; late: boolean; /** the zone was found by MAARG */ told: boolean; step: number }
export interface Read { pieces: Piece[]; /** without candles in them */ left: string[] }
type Chosen = Parameters<typeof textsOf>[0];
/** told: how far it is, 0 to 1. */
export async function readFiles(files: Chosen, told?: (x: number, name: string) => void): Promise<Read> {
  const T = await textsOf(files), all = T.reduce((n, e) => n + e.size, 0) || 1, pieces: Piece[] = [], left: string[] = []; let done = 0;
  for (const e of T) { told?.(done / all, e.name); const go = (b: number) => told?.(Math.min(0.999, (done + b) / all), e.name); let found = await readText(e.name, e.open(), go);
    // 01/02/2024: the first lines did not say which one is the month, the later ones do
    if (found && found.bad > found.rows * 0.2 && (found.order === 'dmy' || found.order === 'mdy')) { const other = await readText(e.name, e.open(), go, found.order === 'dmy' ? 'mdy' : 'dmy'); if (other && other.bad < found.bad) found = other; } done += e.size; if (!found) { left.push(e.name); continue; } const market = marketOf(e.name) ?? (files.length === 1 ? marketOf(files[0].name) : null); pieces.push(aimed({ found, market, zone: null, late: false, told: false, step: stepOf(found.cols.t) })); }
  told?.(1, ''); return { pieces, left };
}
/** Its zone, once the market is known. */
export function aimed(p: Piece): Piece { if (p.found.exact) return { ...p, zone: 'utc', late: false, told: true }; const z = p.market ? zoneOf(p.market, p.found.cols.t) : null; return z ? { ...p, zone: z.zone.id, late: z.late, told: true } : { ...p, zone: null, late: false, told: false }; }
export const zoneName = (id: string | null) => (id ? zoneById(id)?.name ?? id : '');
export { FILE_ZONES, type FileZone };

/** What can be made of the files for one market, or why nothing can. */
export interface Report { market: MarketId; cols: Cols; step: number; from: number; to: number; bad: number; volume: boolean; rounded: boolean }
export function reportOf(market: MarketId, l: Piece[]): Report | { why: string } {
  const P = l.filter(p => p.market === market); if (!P.length) return { why: 'No file for it.' }; const name = MARKETS[market].name;
  const step = Math.max(...P.map(p => p.step));
  if (step >= 240) return { why: `These are ${step >= 1440 ? 'daily' : `${Math.round(step / 60)}-hour`} candles. A replay needs smaller ones: 1 minute is best, up to 60 minutes work.` };
  if (P.some(p => !p.zone)) return { why: 'Say in which time zone the file is written.' };
  const cols = filled(joined(P.map(p => { const x = toUtc(p.found.cols, zoneById(p.zone!)!, p.late); return p.step > 1 && step !== p.step ? filled(x, p.step, market) : x; })), step, market), plan = PLANS[market], mid = cols.n ? cols.c[cols.n >> 1] / 100 : 0;
  if (cols.n < 200) return { why: `Too few candles for a chart: ${cols.n}.` }; if (market === 'nifty' ? mid < 1_500 || mid > 90_000 : mid < 1_000 || mid > 90_000) return { why: `The prices do not look like ${name}: ${mid.toLocaleString('en-IN')} in the middle of the file.` };
  let out = 0; const k = Math.max(1, Math.floor(cols.n / 4_000)); let n = 0; for (let i = 0; i < cols.n; i += k, n++) { const d = plan.dayOf(cols.t[i]), m = cols.t[i] - plan.openOf(d); if (m < 0 || m >= plan.DAY) out++; } if (out > n * 0.2) return { why: 'The times do not fit its trading hours. Choose another time zone.' };
  return { market, cols, step, from: plan.dayOf(cols.t[0]), to: plan.dayOf(cols.t[cols.n - 1]), bad: P.reduce((a, p) => a + p.found.bad, 0), volume: !!cols.v, rounded: P.some(p => p.found.rounded) };
}
/** A candle of n minutes as n candles of one minute, along the usual way: the open, the nearer extreme, the other one, the close. Together they are exactly the candle of the file. */
export function filled(x: Cols, step: number, market: MarketId): Cols {
  if (step <= 1) return x; const P = plansOf(market)[0], T: number[] = [], O: number[] = [], H: number[] = [], L: number[] = [], C: number[] = [], V: number[] = [];
  for (let i = 0; i < x.n; i++) {
    const t = x.t[i], d = P.dayOf(t), close = P.openOf(d) + P.lenOf(d), n = Math.max(1, Math.min(step, i + 1 < x.n ? x.t[i + 1] - t : step, t < close ? close - t : 1)), [p0, p1, p2, p3] = minutePath({ o: x.o[i], h: x.h[i], l: x.l[i], c: x.c[i] }), a = n * 0.3, b = n * 0.7, at = (m: number) => Math.round(m <= a ? p0 + (p1 - p0) * m / a : m <= b ? p1 + (p2 - p1) * (m - a) / (b - a) : p2 + (p3 - p2) * (m - b) / (n - b));
    for (let m = 0; m < n; m++) { const o = m ? at(m) : p0, c = m === n - 1 ? p3 : at(m + 1), mid = [...(a >= m && a <= m + 1 ? [p1] : []), ...(b >= m && b <= m + 1 ? [p2] : [])]; T.push(t + m); O.push(o); C.push(c); H.push(Math.max(o, c, ...mid)); L.push(Math.min(o, c, ...mid)); if (x.v) V.push(x.v[i] / n); }
  }
  const i32 = (a: number[]) => Int32Array.from(a); return { n: T.length, t: i32(T), o: i32(O), h: i32(H), l: i32(L), c: i32(C), v: x.v ? Float64Array.from(V) : null };
}
/** "Kept in India (IST)", for the window. */
export const dayWord = (d: number) => { const [y, m, x] = isoOf(d).split('-').map(Number); return `${x} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; };
export { FileError };
