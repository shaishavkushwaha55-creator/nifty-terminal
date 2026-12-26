// A private SIM market goes on from where this device kept it (0.66.0). Before, a market was worked out again from its very first step whenever it was opened: after 50 market
// days that took four to five seconds, and every further day made it longer. Now this device keeps what the market was at the close of a day, with the candles of the days until
// then, and only the day that runs is worked out again. The result is the same market, down to the last order in its book (tests/kept.test.ts compares the two).
//
// Google Drive still has what it always had: the seed, the number of steps and what the user changed. A device without a kept market, or one that does not fit, works everything
// out again as before. Nothing of the account is in here: positions and trades are saved with the market in Google Drive.
import type { WorldAction } from './lab';
import type { BookOrder, Candle, Owner, OwnerMap, RtPos, SimState, StopOrder } from './engine';
import type { Market } from './market';

/** Goes up when the engine or this file changes so that a kept state no longer leads to the same market; older ones are then left alone. */
export const KEPT = 1;

/** The market at the close of a day: right after the last step of a session, before the first one of the next. */
export interface KeptState {
  v: number; step: number;
  /** what the user had changed until then: how many changes, and all of them, to see that it is the same market */ n: number; acts: string;
  /** days that are over, their candles, the last price */ days: number; candles: number; last: number;
  /** what happened in the last minute until the close: the opening of the next day is written there too (engine.ts: log), after this moment */ ev: string[];
  /** what the engine knows beside its state (engine.ts: inside) */ own: number[];
  /** everything else, with the orders in the book (best price first, then who came first), the stops and the traders of the crowd */
  s: Record<string, unknown>; bids: BookOrder[][]; asks: BookOrder[][]; stops: Omit<StopOrder, 'cb'>[]; crowd: RtPos[];
}
/** The minutes of one day that is over, as numbers side by side: a small part of the room that the candles take, and read in a moment. */
export interface KeptDay { day: number; from: number; n: number; i: Int32Array; book: Uint16Array; ev: [number, string[]][]; lv: [number, number][] }

const WHO: Owner[] = ['mm', 'hf', 'rt', 'nz', 'you', 'bp', 'hg'], N = WHO.length, FIXED = 12 + 2 * N, NONE = -1;

/** The candles from index `from` to `to` (without it), all of one day. */
export function packDay(c: Candle[], from: number, to: number): KeptDay {
  const n = to - from, wide = c[from].ht?.q.length ?? 0; let size = n * FIXED; for (let k = from; k < to; k++) size += 3 * Object.keys(c[k].fp).length;
  const i = new Int32Array(size), book = new Uint16Array(n * wide), ev: [number, string[]][] = [], lv: [number, number][] = []; let at = 0;
  for (let k = 0; k < n; k++) {
    const x = c[from + k], levels = Object.keys(x.fp), h = x.ht; if (x.day !== c[from].day || x.t !== from + k || (h ? h.q.length : 0) !== wide) throw new Error('not one day of candles');
    i.set([x.m, x.o, x.h, x.l, x.c, x.v, x.buyV, x.sellV, x.stopV, levels.length, h ? h.lo : 0, h ? h.n ?? 0 : 0], at); at += 12;
    for (const o of [x.agg, x.pas]) { for (let w = 0; w < N; w++) { const q = o[WHO[w]]; i[at + w] = q === undefined ? NONE : q; } at += N; }
    for (const p of levels) { const f = x.fp[+p]; i[at++] = +p; i[at++] = f[0]; i[at++] = f[1]; }
    if (h) book.set(h.q as Uint16Array, k * wide); if (x.ev.length) ev.push([k, x.ev.slice()]); if (x.lv !== undefined) lv.push([k, x.lv]);
  }
  return { day: c[from].day, from, n, i, book, ev, lv };
}
/** The same candles again. clock: how the market writes a minute of its session. */
export function openDay(d: KeptDay, clock: (m: number) => string): Candle[] {
  const out: Candle[] = [], I = d.i, wide = d.n ? d.book.length / d.n : 0; let at = 0;
  const share = (): OwnerMap => { const o: OwnerMap = {}; for (let w = 0; w < N; w++) { const q = I[at + w]; if (q !== NONE) o[WHO[w]] = q; } at += N; return o; };
  for (let k = 0; k < d.n; k++) {
    const m = I[at], o = I[at + 1], h = I[at + 2], l = I[at + 3], c = I[at + 4], v = I[at + 5], buyV = I[at + 6], sellV = I[at + 7], stopV = I[at + 8], levels = I[at + 9], lo = I[at + 10], seen = I[at + 11]; at += 12;
    const agg = share(), pas = share(), fp: Record<number, [number, number]> = {}; for (let j = 0; j < levels; j++, at += 3) fp[I[at]] = [I[at + 1], I[at + 2]];
    out.push({ t: d.from + k, m, day: d.day, time: clock(m), o, h, l, c, v, buyV, sellV, fp, agg, pas, stopV, ev: [], ...(wide ? { ht: { lo, q: d.book.subarray(k * wide, (k + 1) * wide) as Uint16Array, n: seen } } : {}) });
  }
  for (const [k, e] of d.ev) out[k].ev = e.slice(); for (const [k, x] of d.lv) out[k].lv = x; return out;
}
/** Where each day of the candles ends (the index after its last one), for the days that are over. */
export function dayEnds(c: Candle[], days: number, from = 0): number[] { const out: number[] = []; for (let k = from; k < c.length; k++) if (c[k].day < days && (k + 1 === c.length || c[k + 1].day !== c[k].day)) out.push(k + 1); return out; }

/** What is worked with elsewhere in this file, or cannot be written down. */
const APART = ['fn', 'bids', 'asks', 'bidPx', 'askPx', 'byId', 'stops', 'rtPos', 'candles', 'cur'];
/** The market as it is now, or null when no session has just closed: only then nothing is half done. */
export function takeState(eng: SimState, actions: WorldAction[]): KeptState | null {
  if (!eng.over || !eng.fn.inside || !eng.step || eng.step % eng.SPC) return null; const s: Record<string, unknown> = {}; for (const k of Object.keys(eng)) if (!APART.includes(k)) s[k] = (eng as unknown as Record<string, unknown>)[k];
  const book = (px: number[], m: Map<number, BookOrder[]>) => px.map(p => m.get(p)!), stops = eng.stops.map(({ cb, ...x }) => { void cb; return x; });
  // copied at once: the market goes on, and this may be written a few seconds later
  return structuredClone({ v: KEPT, step: eng.step, n: actions.length, acts: JSON.stringify(actions), days: eng.dayN + 1, candles: eng.candles.length, last: eng.last, ev: eng.cur!.ev, own: eng.fn.inside.get(), s, bids: book(eng.bidPx, eng.bids), asks: book(eng.askPx, eng.asks), stops, crowd: eng.rtPos });
}
/** It belongs to a market with these changes, at this step or before it. */
export const fits = (k: KeptState, steps: number, actions: WorldAction[]): boolean => k.v === KEPT && k.step <= steps && actions.length >= k.n && JSON.stringify(actions.slice(0, k.n)) === k.acts && actions.slice(k.n).every(a => a.step >= k.step);

/** Puts a market that was just made to the close of that day. Throws when something is missing: the market is then of no use any more, and a new one has to be worked out. */
export function putBack(mk: Market, k: KeptState, days: KeptDay[]) {
  const eng = mk.eng, inside = eng.fn.inside!, s = structuredClone(k), E = eng as unknown as Record<string, unknown>, candles: Candle[] = [];
  days.forEach((d, i) => { if (d.day !== i || d.from !== candles.length) throw new Error('a day is missing'); for (const c of openDay(d, mk.hhmm)) candles.push(c); });
  // the first half hour is worked out for every new market: when it is not the same there, this is another market, or another version of its engine
  const begun = eng.candles.slice(0, -1), other = begun.some((c, i) => { const x = candles[i]; return !x || c.o !== x.o || c.h !== x.h || c.l !== x.l || c.c !== x.c || c.v !== x.v; });
  if (other || days.length !== k.days || candles.length !== k.candles || candles[candles.length - 1].c !== k.last || s.s.SPC !== eng.SPC || s.s.dayLen !== eng.dayLen) throw new Error('another market');
  for (const x of Object.keys(E)) if (!APART.includes(x) && !(x in s.s)) delete E[x]; Object.assign(E, s.s); inside.set(s.own);
  eng.candles = candles; eng.cur = candles[candles.length - 1]; eng.cur.ev = s.ev;
  const orders: BookOrder[] = [], book = (l: BookOrder[][]) => new Map(l.map(q => { orders.push(...q); return [q[0].p, q]; })); eng.bids = book(s.bids); eng.asks = book(s.asks); eng.bidPx = s.bids.map(q => q[0].p); eng.askPx = s.asks.map(q => q[0].p);
  eng.byId = new Map(orders.sort((a, b) => a.id - b.id).map(o => [o.id, o]));      // as they came
  eng.rtPos = s.crowd; const holds = new Map(s.crowd.filter(p => p.open).map(p => [p.sl, p]));
  eng.stops = s.stops.map(x => ({ ...x, cb: x.kind === 'brk' ? inside.brk : () => { const p = holds.get(x.id); if (p) p.open = false; } }));
  mk.resumed();
}
