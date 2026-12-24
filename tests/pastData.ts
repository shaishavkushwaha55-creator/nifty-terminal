// Candles for the tests of BACKTEST: made up, day by day, in the trading hours of a market. In steps of 0.01, times in UTC.
import type { Cols } from '../src/core/past/pack';
import { PLANS, noOf, type PlanId } from '../src/core/past/plan';

export const dice = (seed: number) => { let s = seed | 0; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
/** step: NIFTY's prices are whole steps of 0.05. skip(day, minute): this minute is missing. */
export function madeCols(plan: PlanId, from: string, to: string, o: { seed?: number; start?: number; skip?: (day: number, m: number) => boolean; extra?: Record<number, [number, number]>; vol?: boolean; off?: Set<string> } = {}): Cols {
  const P = PLANS[plan], u = dice(o.seed ?? 7), T: number[] = [], O: number[] = [], H: number[] = [], L: number[] = [], C: number[] = [], V: number[] = [], st = plan === 'nifty' ? 5 : 1, r = (x: number) => Math.max(st, Math.round(x / st) * st); let px = (o.start ?? 10_000) * 100;
  for (let d = noOf(from); d <= noOf(to); d++) {
    const own = o.extra?.[d]; if (!own && (!P.trades(d) || o.off?.has(new Date(d * 864e5).toISOString().slice(0, 10)))) continue; const a = own ? own[0] : P.openOf(d), n = own ? own[1] : P.lenOf(d); px *= 1 + (u() - 0.5) * 0.008;
    for (let m = 0; m < n; m++) { const op = r(px), w = px * 0.0004, c = r(px + (u() - 0.5) * 2 * w), h = r(Math.max(op, c) + u() * w), l = r(Math.min(op, c) - u() * w); px = c; if (o.skip?.(d, m)) continue; T.push(a + m); O.push(op); H.push(h); L.push(l); C.push(c); V.push(Math.floor(u() * 1000)); }
  }
  const i32 = (x: number[]) => Int32Array.from(x); return { n: T.length, t: i32(T), o: i32(O), h: i32(H), l: i32(L), c: i32(C), v: o.vol ? Float64Array.from(V) : null };
}
export const sameCols = (a: Cols, b: Cols) => a.n === b.n && (['t', 'o', 'h', 'l', 'c'] as const).every(k => a[k].every((x, i) => x === b[k][i])) && (!a.v === !b.v) && (!a.v || a.v.every((x, i) => x === b.v![i]));
/** As a file of text: "2024-03-01 09:15:00,o,h,l,c" in a zone (minutes east of UTC). */
export function csvOf(x: Cols, zone: number, form: 'iso' | 'hist' | 'mt5' | 'tv' = 'iso', at?: (t: number) => number): string {
  const p = (n: number) => String(n).padStart(2, '0'), q = (v: number) => (v / 100).toFixed(2), out: string[] = form === 'iso' ? ['datetime,open,high,low,close,volume'] : form === 'mt5' ? ['<DATE>\t<TIME>\t<OPEN>\t<HIGH>\t<LOW>\t<CLOSE>\t<TICKVOL>\t<VOL>\t<SPREAD>'] : form === 'tv' ? ['time,open,high,low,close,Volume'] : [];
  for (let i = 0; i < x.n; i++) {
    const d = new Date((x.t[i] + (at ? at(x.t[i]) : zone)) * 60_000), Y = d.getUTCFullYear(), M = p(d.getUTCMonth() + 1), D = p(d.getUTCDate()), h = p(d.getUTCHours()), m = p(d.getUTCMinutes()), v = x.v ? x.v[i] : 0;
    out.push(form === 'iso' ? `${Y}-${M}-${D} ${h}:${m}:00,${q(x.o[i])},${q(x.h[i])},${q(x.l[i])},${q(x.c[i])},${v}` : form === 'hist' ? `${Y}${M}${D} ${h}${m}00;${q(x.o[i])};${q(x.h[i])};${q(x.l[i])};${q(x.c[i])};0` : form === 'mt5' ? `${Y}.${M}.${D}\t${h}:${m}:00\t${q(x.o[i])}\t${q(x.h[i])}\t${q(x.l[i])}\t${q(x.c[i])}\t${v}\t0\t1` : `${Y}-${M}-${D}T${h}:${m}:00+05:30,${q(x.o[i])},${q(x.h[i])},${q(x.l[i])},${q(x.c[i])},${v}`);
  } return out.join('\n') + '\n';
}
export const chosen = (name: string, text: string | Uint8Array) => Object.assign(new Blob([text as BlobPart]), { name }) as unknown as { name: string; size: number; slice(a?: number, b?: number): never; arrayBuffer(): Promise<ArrayBuffer>; stream(): ReadableStream<Uint8Array> };
