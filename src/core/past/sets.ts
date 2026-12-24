// A data set (0.59.0): the minutes of one market, cut into quarters of a year, its day candles, and a page that says what is in it. There is one set for each market; a newer file for the
// same market goes into the set that is there, and where both have a minute the new one counts.
import type { MarketId } from '../markets';
import { emptyCols, mergeCols, packed, sliceCols, unpacked, type Cols } from './pack';
import type { OddDays } from './market';
import { PLANS, isoOf, plansOf, quarterOf, type Plan, type PlanId } from './plan';

export interface PastPart { /** "2024Q1" */ k: string; /** the revision it was made in: a part that did not change keeps it */ r: string; /** candles */ n: number; /** bytes */ b: number; /** its first and last day (since 1970) */ a: number; z: number }
export interface PastSet {
  v: 1; id: MarketId; /** a new one with every change. The bytes of a part and a revision never change, so a device may keep them */ rev: string; /** steps in 1: 20 or 100 */ per: number;
  n: number; a: number; z: number; parts: PastPart[]; /** bytes of the day candles, by the hours of the day */ days: Partial<Record<PlanId, number>>; odd: OddDays; /** trading days with fewer minutes than their session */ short: number;
  /** minutes of one candle in the file */ step: number; at: number; by?: string; /** where it comes from, in his words */ note?: string; /** everybody who signs in may use it */ shared?: boolean;
}
export type Parts = Map<string, Uint8Array>;
export const dayPart = (p: PlanId) => 'days-' + p, PART = /^(\d{4}Q[1-4]|days-(nifty|nas100|nas100us))$/, REV = /^[\w-]{4,40}$/;
/** Where the days that everybody may see end: the regulator lets prices of Indian exchanges be shared for learning when they are 30 days old. */
export const LAG_DAYS = 30;

const scaled = (x: Cols, by: number): Cols => { if (by === 1) return x; const f = (a: Int32Array) => a.map(y => y / by); return { ...x, o: f(x.o), h: f(x.h), l: f(x.l), c: f(x.c) }; };
/** NIFTY's prices are whole steps of 0.05; whatever is not is kept in steps of 0.01. */
const perOf = (x: Cols) => { for (let i = 0; i < x.n; i++) if (x.o[i] % 5 || x.h[i] % 5 || x.l[i] % 5 || x.c[i] % 5) return 100; return 20; };

/** The day candles of a list of minutes, by the hours of a plan. odd: sessions at unusual hours are found here (NIFTY). */
export function daysOf(x: Cols, P: Plan, odd: OddDays): Cols {
  const r = { t: [] as number[], o: [] as number[], h: [] as number[], l: [] as number[], c: [] as number[], v: [] as number[] };
  for (let i = 0; i < x.n;) {
    const day = P.dayOf(x.t[i]); let j = i; while (j < x.n && P.dayOf(x.t[j]) === day) j++; let from = P.openOf(day), len = P.lenOf(day); const a = i; i = j; if (P.id === 'nas100us' && !P.trades(day)) continue;      // brokers trade the index on some holidays of the exchange: it had no session then
    if (P.id === 'nifty') { let p = a; while (p < j && x.t[p] < from) p++; if (p < j) { const last = x.t[j - 1] - from + 1; if (x.t[p] - from >= len) { from = x.t[p]; len = Math.min(P.DAY, x.t[j - 1] - from + 1); odd[day] = [from, len]; } else if (last > len + 15) { len = Math.min(P.DAY, last); odd[day] = [from, len]; } else delete odd[day]; } else if (j - a > 15) { from = x.t[a]; len = x.t[j - 1] - from + 1; odd[day] = [from, len]; } }
    let k = -1; for (let q = a; q < j; q++) { const m = x.t[q] - from; if (m < 0 || m >= len) continue; if (k < 0) { k = r.t.length; r.t.push(day); r.o.push(x.o[q]); r.h.push(x.h[q]); r.l.push(x.l[q]); r.c.push(x.c[q]); r.v.push(1); } else { if (x.h[q] > r.h[k]) r.h[k] = x.h[q]; if (x.l[q] < r.l[k]) r.l[k] = x.l[q]; r.c[k] = x.c[q]; r.v[k]++; } }
  }
  const i32 = (a: number[]) => Int32Array.from(a); return { n: r.t.length, t: i32(r.t), o: i32(r.o), h: i32(r.h), l: i32(r.l), c: i32(r.c), v: Float64Array.from(r.v) };
}
/** Trading days on which more than a fiftieth of the minutes is missing. */
export const shortDays = (d: Cols, P: Plan, odd: OddDays, step: number, usual?: number) => { let n = 0; for (let i = 0; i < d.n; i++) { const want = (usual ?? odd[d.t[i]]?.[1] ?? P.lenOf(d.t[i])) / step; if (d.v![i] < want * 0.98 - 1) n++; } return n; };

export interface Made { set: PastSet; /** the parts that are new or different */ parts: Parts }
/** Makes a set from the candles of a file (UTC, in steps of 0.01), or adds them to the set that is there. had: reads a part of it. */
export async function makeSet(id: MarketId, file: Cols, o: { now: number; rev: string; step: number; by?: string; note?: string; shared?: boolean; /** no candle after this day */ until?: number; old?: { set: PastSet; part(k: string): Promise<Cols> } | null; told?: (part: number) => void }): Promise<Made> {
  const plans = plansOf(id), P = plans[0], old = o.old?.set ?? null, per = Math.max(perOf(file), old?.per ?? 0), x = scaled(file, 100 / per), parts: Parts = new Map(), list: PastPart[] = [], odd: OddDays = { ...(old?.odd ?? {}) };
  // the new candles by quarters of whole days
  const cut = new Map<string, [number, number]>(); let day = NaN, q = ''; for (let i = 0; i < x.n; i++) { const d = P.dayOf(x.t[i]); if (o.until != null && d > o.until) break; if (d !== day) { day = d; q = quarterOf(d); if (!cut.has(q)) cut.set(q, [i, i]); } cut.get(q)![1] = i + 1; }
  if (!cut.size) throw new Error('There is no candle in it that can be used.'); const was = new Map((old?.parts ?? []).map(p => [p.k, p])), keys = [...new Set([...was.keys(), ...cut.keys()])].sort(), D = Object.fromEntries(plans.map(p => [p.id, [] as Cols[]])) as Record<PlanId, Cols[]>; let done = 0;
  const kept = Object.fromEntries(await Promise.all(plans.map(async p => [p.id, old?.days[p.id] ? await o.old!.part(dayPart(p.id)) : null]))) as Record<PlanId, Cols | null>, blow = old ? per / old.per : 1, up = (y: Cols) => (blow === 1 ? y : { ...y, o: y.o.map(v => v * blow), h: y.h.map(v => v * blow), l: y.l.map(v => v * blow), c: y.c.map(v => v * blow) });
  for (const k of keys) {
    const c = cut.get(k), w = was.get(k); if (!c && w && blow === 1) { list.push(w); for (const p of plans) { const d = kept[p.id]; if (d) { let a = 0, z = d.n; while (a < z && quarterOf(d.t[a]) < k) a++; let b = a; while (b < z && quarterOf(d.t[b]) === k) b++; D[p.id].push(sliceCols(d, a, b)); } } o.told?.(++done / keys.length); continue; }
    const now = c ? sliceCols(x, c[0], c[1]) : emptyCols(), all = w ? mergeCols(up(await o.old!.part(k)), now) : now, bytes = await packed(all); parts.set(k, bytes); list.push({ k, r: o.rev, n: all.n, b: bytes.length, a: P.dayOf(all.t[0]), z: P.dayOf(all.t[all.n - 1]) }); for (const p of plans) D[p.id].push(daysOf(all, p, odd)); o.told?.(++done / keys.length);
  }
  const days: PastSet['days'] = {}, whole: Partial<Record<PlanId, Cols>> = {}; for (const p of plans) { const d = D[p.id].reduce((a, b) => joinDays(a, b), emptyCols()), bytes = await packed(d); whole[p.id] = d; parts.set(dayPart(p.id), bytes); days[p.id] = bytes.length; }
  const d0 = whole[P.id]!, us = whole.nas100us; return { parts, set: { v: 1, id, rev: o.rev, per, n: list.reduce((n, p) => n + p.n, 0), a: d0.t[0], z: d0.t[d0.n - 1], parts: list, days, odd, short: us ? shortDays(us, PLANS.nas100us, {}, o.step) : shortDays(d0, P, odd, o.step), step: Math.max(o.step, old?.step ?? 0), at: o.now, ...(o.by ? { by: o.by } : {}), ...(o.note ?? old?.note ? { note: o.note ?? old?.note } : {}), ...(o.shared ?? old?.shared ? { shared: true } : {}) } };
}
const joinDays = (a: Cols, b: Cols): Cols => { if (!a.n) return b; if (!b.n) return a; const f = (x: Int32Array, y: Int32Array) => { const r = new Int32Array(x.length + y.length); r.set(x); r.set(y, x.length); return r; }, v = new Float64Array(a.n + b.n); v.set(a.v!); v.set(b.v!, a.n); return { n: a.n + b.n, t: f(a.t, b.t), o: f(a.o, b.o), h: f(a.h, b.h), l: f(a.l, b.l), c: f(a.c, b.c), v }; };
/** The parts that hold the days a to z, in their order. */
export const partsFor = (s: PastSet, a: number, z: number) => s.parts.filter(p => p.z >= a && p.a <= z);
/** Every part of a set with its revision and its size: the quarters, then the day candles. */
export const allParts = (s: PastSet): { k: string; r: string; b: number }[] => [...s.parts.map(p => ({ k: p.k, r: p.r, b: p.b })), ...Object.entries(s.days).map(([p, b]) => ({ k: dayPart(p as PlanId), r: s.rev, b: b! }))];
export const setBytes = (s: PastSet) => s.parts.reduce((n, p) => n + p.b, 0) + Object.values(s.days).reduce((n, b) => n + (b ?? 0), 0);
/** Something that came from a server or an older version: only what looks like a set is one. */
export function readSet(x: unknown): PastSet | null {
  const s = x as PastSet | null; return s && s.v === 1 && (s.id === 'nifty' || s.id === 'nas100') && REV.test(s.rev) && Array.isArray(s.parts) && s.parts.length > 0 && s.parts.length < 400 && s.parts.every(p => PART.test(p.k) && REV.test(p.r) && p.n > 0 && p.b > 0 && p.z >= p.a) && s.days && typeof s.days === 'object' && s.per > 0 && s.z >= s.a ? s : null;
}
export const spanText = (s: Pick<PastSet, 'a' | 'z'>) => { const t = (d: number) => { const [y, m, x] = isoOf(d).split('-').map(Number); return `${x} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; }; return `${t(s.a)} to ${t(s.z)}`; };
export { unpacked };
