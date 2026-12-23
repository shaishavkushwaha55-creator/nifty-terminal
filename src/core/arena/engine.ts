// The live market of a competition (0.30.0): one order book of a future in which every player and every bot trades. NIFTY, or since 0.44.0 any market of
// core/markets.ts: what is different there comes from outside (EngineWorld), and sizes are counted in the smallest order that market allows.
// The ideas are those of the private simulator (core/sim/engine.ts). It is written again so that
//  - a player is a trader in the book like any other: the price moves only when one order meets another;
//  - all of its state is plain data: a server saves it after any step and goes on from there
//    (same state + same orders = same market);
//  - the bots adapt to volume, to order flow and to their own results. They never see whose order it is.
// One step is 3 seconds of market, in 15 beats of 0.2 seconds (0.36.0): in every beat the market makers look at the book and fill it up
// again; everybody else acts when it suits him, at most a few times a step. Prices are whole points, sizes are lots.
// 0.42.0: as much trades as in the real NIFTY futures, in a deeper book. How much is a number that can be set (`z`: the size of every order
// against the normal one). Every lot is a trade between two different traders: nobody trades with himself.

import { breath, turning } from './breath';
import { packFoot, type Foot } from './flow';

export const SPC = 20, DAY = 375, DAY_STEPS = DAY * SPC, BEATS = 15;
export type Side = 1 | -1;
/** mm market makers, hf hedge fund (the large, patient one), bp big institution, hg hedgers and investors (their orders wait in the book), rt retail crowd
 *  (chasers, pullbacks, ranges, breakouts), nz intraday traders, om option market makers. */
export type Bot = 'mm' | 'hf' | 'bp' | 'hg' | 'rt' | 'nz' | 'om';
export const BOTS: Bot[] = ['mm', 'hf', 'bp', 'hg', 'rt', 'nz', 'om'];
/** How much larger a stop hunt is since the book is deeper (0.42.0). */
const HUNT = 1.6;
/** Every lot bought (or sold) by an institution or a player shifts what the market thinks NIFTY is worth by this many
 *  points, whoever trades it: the lasting part of a large order's effect. 1 lot does nothing visible, 500 lots 14 points in the normal market, half as much
 *  in one twice as large. (Until 0.41.0: 17 points, in a market of 35,800 lots a day.) */
export const IMPACT = 0.028;

export interface Controls { mm: number; hfAgg: number; hfOn: boolean; bp: number; fomo: number; vol: number; news: number; events: number }
export const NORMAL: Controls = { mm: 1, hfAgg: 1, hfOn: true, bp: 1, fomo: 1, vol: 1, news: 1, events: 1 };

export interface Order { id: number; o: string; s: Side; p: number; q: number; exp?: number; tag?: string; ref?: number }
interface Stop { id: number; s: Side; trig: number; q: number; pid: number }            // the retail crowd's; pid 0: a breakout entry
interface Held { id: number; s: Side; q: number; tp: number; exp: number; sl: number }   // one position inside the retail crowd
interface Hf { st: 'idle' | 'push' | 'absorb' | 'ice' | 'markup' | 'exit' | 'join'; until: number; dir: Side; target: number; spent: number; budget: number; pre: boolean; px: number; q0: number; exitBy: number; newsAt: number; pnl0: number }
interface Bp { st: 'idle' | 'work'; until: number; dir: Side; total: number; start: number; end: number; every: number; next: number; q0: number; px0: number }
/** One fill of a player's order. taker: the order crossed the spread; ref and tag are the player's own marks on it.
 *  f = 0: a resting order was cancelled because it would have traded with the same player. */
export interface Fill { o: string; s: Side; f: number; px: number; ref: number; tag: string; id: number; taker: boolean }
export interface StepRec { last: number; hi: number; lo: number; v: number; /** what was paid for them: points × lots */ val: number }
export interface MarketEvent { step: number; k: string; msg: string }

/** One leg of the day: `go` points in the `left` beats that remain. push: 1 a push of a trend, 2 a breakout, 0 a pullback or a move inside a range.
 *  n: pushes (or moves) still to come; size: of the last push; hi, lo: a range's top and bottom; bias: a day that trends (1 up, -1 down) or not (0). */
interface Leg { mode: 'trend' | 'range' | 'calm'; dir: Side; n: number; go: number; left: number; push: 0 | 1 | 2; size: number; hi: number; lo: number; bias: Side | 0 }
export interface EngineData {
  v: 1; rs: number; nid: number; step: number;
  last: number; prevClose: number; open: number; fair: number;
  /** Since the last finished step: the highest and lowest trade, and the lots traded. */
  hi: number; lo: number; vol: number; /** … and what was paid for them, points × lots (0.42.0) */ val: number;
  /** The size of everybody's orders and of the book against the normal market (0.42.0). 1: BASE_LOTS a day. */
  z: number;
  /** Beats done in the step in progress; the highest and lowest trade since the last beat. */
  bt: number; bh: number; bl: number;
  /** The market makers: the middle of their prices, the whole point and the distance they quoted last, and whether the book has changed since. */
  mk: { mid: number; at: number; half: number; stir: 0 | 1; /** the usual size of their bids and asks now, and the minute (0.50.0) */ w?: [number, number, number] };
  /** Lots bought and sold at market in the minute in progress, by price, and the last finished minute as a text (flow.ts). */
  fp: Foot; fpo: string;
  /** The price before the step in progress. */
  was: number;
  /** Where NIFTY's worth is going now (see worth()), and the small swing around that way. */
  leg: Leg; wob: number;
  /** The minute in progress and the last 130 finished ones: [open, high, low, close, lots]. */
  cur: number[]; cs: number[][];
  book: (string | number | null)[][];                    // resting orders in time order (filled in by dump)
  stops: Stop[]; held: Held[];
  P: Record<string, [number, number]>;                   // everyone's futures: [lots, cash in points × lots]
  cap: Record<string, number>;                           // the bots' capital in points × lots
  ew: number; flow: number; imb: number; act: number; vEw: number; tEw: number; thin: number;
  hf: Hf; bp: Bp; pend: { at: number; j: number } | null;
  sched: { at: number; kind: 'news' | 'bigNews' | 'flash' }[];
  ctl: Controls; mood: { hf: number; rt: number }; rtBase: number;
  /** A market with so many contracts a day (0.44.0): what was to trade since the start and what did, and how much today aims at for it. */
  due?: number; sold?: number; aim?: number;
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export const fmt = (p: number) => Math.round(p).toLocaleString('en-IN');
/** Activity through the day: busiest at the open, calm at noon, busier again before the close. */
export const tod = (m: number) => 0.75 + 1.1 * Math.exp(-m / 25) + 0.5 * Math.exp(-(DAY - m) / 40);
export const TOD_AVG = 0.877;
/** Lots that trade on an average day in the normal market (z = 1): the middle of 30,000 to 48,000 in the real NIFTY futures (0.42.0; before: 35,800). */
export const BASE_LOTS = 41_700;
/** What the background aims at in a step. A little less than the average: the busy minutes overshoot more than the quiet ones fall short. */
export const LOTS_A_STEP = BASE_LOTS / DAY_STEPS * 0.92;
/** The market makers' ladder: lots at the best price and at the 23 behind it. Most stand a few points away, far out it thins (0.42.0: deeper). */
const LADDER = [20, 25, 30, 33, 35, 36, 36, 36, 35, 34, 33, 31, 29, 27, 25, 23, 21, 19, 18, 17, 16, 15, 14, 13], DEEP = LADDER.length;
/** When players offer this many lots near the price, the market makers offer less there. */
const NEAR = 800;
/** Sizes that differ from price to price and from minute to minute (0.8 to 1.2), the same for whoever looks: nothing is drawn by chance for it. */
const uneven = (p: number, t: number) => { let x = Math.imul(p ^ (t << 9), 0x45D9F3B); x = Math.imul(x ^ (x >>> 16), 0x45D9F3B); return 0.8 + ((x ^ (x >>> 16)) >>> 0) % 1000 / 2500; };
/** How far the price usually jumps over a night, as a part of itself. The option prices count a night as 0.18 of a day (sim/pricing.ts), so the jump must
 *  not be larger than that: until 0.41.0 it was 0.0045, and whoever held options over a night gained 17% of the premium on average, for nothing. */
const GAP = 0.0024;
/** What the engine has to know of a market (0.44.0). */
export interface EngineWorld {
  name: string;
  /** Minutes and steps of a full session. Day k begins at step k × `steps`, also when the day before closed early (`len`: the minutes of a day). */
  DAY: number; steps: number; len(day: number): number;
  /** How busy minute m of a session of n is; TOD_AVG on average. rush: so many times the usual number of background orders in it (NIFTY: 1, its volume is only
   *  steered back when it drifts away). */
  tod(m: number, n: number): number; rush(m: number, n: number): number;
  /** How much the price moves, and at news, against NIFTY; the usual jump over a night as a part of the price; the part of the days that trend from morning to evening. */
  vol: number; news: number; gap: number; trends: number;
  /** What the movement is made of, against NIFTY: pushes and pullbacks (legs), and steps without any memory (walk). Where a trade costs next to nothing, long legs would pay
   *  whoever just follows the last minutes. */
  legs: number; walk: number;
  /** The volume of the days is held at what is set: the part of it that a day aims at (a little less than all, because busy minutes overshoot more than quiet ones
   *  fall short; measured with lab/nasarena.lab.ts). 0: not held. */
  steady: number;
  /** A size in words: "120 lots", "8,400 contracts". */
  words(q: number): string;
}
export const NIFTY_WORLD: EngineWorld = { name: 'NIFTY', DAY, steps: DAY_STEPS, len: () => DAY, tod: m => tod(m), rush: () => 1, vol: 1, news: 1, gap: GAP, trends: 0.34, legs: 1, walk: 1, steady: 0, words: q => `${q} lots` };
const FIRST: Leg = { mode: 'calm', dir: 1, n: 0, go: 0, left: 0, push: 0, size: 0, hi: 0, lo: 0, bias: 0 };
const IDLE: Hf = { st: 'idle', until: 160, dir: 1, target: 0, spent: 0, budget: 0, pre: false, px: 0, q0: 0, exitBy: 0, newsAt: 0, pnl0: 0 };

export interface EngineOpts { seed: number; price: number; /** bots' capital in ₹ */ caps: Record<Bot, number>; lot: number; /** size of the market (0.42.0) */ z?: number; /** the last one-minute candles before the first day, so the bots know the levels players see */ before?: number[][] }

export class ArenaEngine {
  d: EngineData;
  /** Players' fills and the market's events since they were last taken away. */
  fills: Fill[] = [];
  events: MarketEvent[] = [];
  private bids = new Map<number, Order[]>(); private asks = new Map<number, Order[]>();
  private bidPx: number[] = []; private askPx: number[] = [];
  private byId = new Map<number, Order>();
  /** The market makers' own quotes by price: one on each price, so they only change what is different. */
  private mmB = new Map<number, Order>(); private mmA = new Map<number, Order>();
  private inRun = false;

  constructor(src: EngineOpts | EngineData, readonly X: EngineWorld = NIFTY_WORLD) {
    if ('v' in src) {
      const d = this.d = JSON.parse(JSON.stringify(src)) as EngineData;
      d.z ??= 1; d.val ??= 0; for (const b of BOTS) { d.P[b] ??= [0, 0]; d.cap[b] ??= d.cap.nz; }                                          // saved before 0.42.0
      if (d.mk == null) { d.mk = { mid: d.last, at: 0, half: 0, stir: 1 }; d.bt = 0; d.bh = d.bl = d.was = d.last; d.leg = { ...FIRST }; d.wob = 0; d.fp = {}; d.fpo = ''; }                       // saved before 0.36.0
      const stir = d.mk.stir;
      for (const a of this.d.book) { const [id, o, s, p, q, exp, tag, ref] = a as [number, string, Side, number, number, number | null, string | null, number | null]; this.rest({ id, o, s, p, q, ...(exp != null ? { exp } : {}), ...(tag ? { tag } : {}), ...(ref != null ? { ref } : {}) }); }
      d.book = [];
      for (const r of this.byId.values()) if (r.o === 'mm') { const m = r.s > 0 ? this.mmB : this.mmA; if (m.has(r.p)) this.drop(r); else m.set(r.p, r); }
      d.mk.stir = stir; return;
    }
    const P: EngineData['P'] = {}, cap: Record<string, number> = {};
    for (const b of BOTS) { P[b] = [0, 0]; cap[b] = src.caps[b] / src.lot; }
    const x = src.price;
    this.d = { v: 1, rs: (src.seed >>> 0) || 1, nid: 1, step: 0, last: x, prevClose: x, open: x, fair: x, hi: x, lo: x, vol: 0, val: 0, z: src.z ?? 1, bt: 0, bh: x, bl: x, was: x, leg: { ...FIRST }, wob: 0, fp: {}, fpo: '', mk: { mid: x, at: 0, half: 0, stir: 1 }, cur: [x, x, x, x, 0], cs: (src.before ?? []).slice(-130).map(c => c.slice(0, 5)),
      book: [], stops: [], held: [], P, cap, ew: 0.8, flow: 0, imb: 0, act: 1, vEw: LOTS_A_STEP * (src.z ?? 1), tEw: LOTS_A_STEP * (src.z ?? 1), thin: -999, hf: { ...IDLE }, bp: { st: 'idle', until: 300, dir: 1, total: 0, start: 0, end: 0, every: 1, next: 0, q0: 0, px0: 0 },
      pend: null, sched: [], ctl: { ...NORMAL }, mood: { hf: 1, rt: 1 }, rtBase: 0 };
  }
  /** Everything needed to go on from here, as plain data. */
  dump(): EngineData {
    const book: EngineData['book'] = [], add = (m: Map<number, Order[]>, px: number[]) => { for (const p of px) for (const r of m.get(p)!) book.push([r.id, r.o, r.s, r.p, r.q, r.exp ?? null, r.tag ?? null, r.ref ?? null]); };
    add(this.bids, this.bidPx); add(this.asks, this.askPx);
    return JSON.parse(JSON.stringify({ ...this.d, book })) as EngineData;
  }

  // ---------------------------------------------------------------- chance (kept in the state, so a saved market goes on exactly)
  private rnd() { let r = this.d.rs | 0; r = (r + 0x6D2B79F5) | 0; this.d.rs = r; let t = Math.imul(r ^ (r >>> 15), 1 | r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  private randn() { let u = 0, v = 0; while (!u) u = this.rnd(); while (!v) v = this.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  private ri(a: number, b: number) { return a + Math.floor(this.rnd() * (b - a + 1)); }
  private sgn(): Side { return this.rnd() < 0.5 ? -1 : 1; }
  /** A bot's order in a market of this size. */
  private Z(q: number) { const z = this.d.z; return z === 1 ? q : Math.max(1, Math.round(q * z)); }

  // ---------------------------------------------------------------- the book
  bestBid() { return this.bidPx.length ? this.bidPx[0] : null; }
  bestAsk() { return this.askPx.length ? this.askPx[0] : null; }
  /** The best n price levels of both sides: [price, lots]. */
  depth(n = 5) { const f = (m: Map<number, Order[]>, px: number[]) => px.slice(0, n).map(p => [p, m.get(p)!.reduce((a, r) => a + r.q, 0)]); return { b: f(this.bids, this.bidPx), a: f(this.asks, this.askPx) }; }
  /** Lots that stand at n prices from `lo` upwards, on either side. */
  bookAt(lo: number, n: number) { const q = new Array<number>(n).fill(0); for (const [m, px] of [[this.bids, this.bidPx], [this.asks, this.askPx]] as const) for (const p of px) { const i = p - lo; if (i >= 0 && i < n) for (const r of m.get(p)!) q[i] += r.q; } return q; }
  /** Lots that can be bought (s = 1) or sold (s = −1) up to a price. */
  lotsTo(s: Side, p: number) { let n = 0; const m = s > 0 ? this.asks : this.bids; for (const x of s > 0 ? this.askPx : this.bidPx) { if (s > 0 ? x > p : x < p) break; for (const r of m.get(x)!) n += r.q; } return n; }
  /** The average price a market order would get now, without sending it (null: the book is too small). */
  estimate(s: Side, q: number): number | null { let left = q, val = 0; const m = s > 0 ? this.asks : this.bids; for (const x of s > 0 ? this.askPx : this.bidPx) { for (const r of m.get(x)!) { const f = Math.min(left, r.q); val += f * x; left -= f; if (!left) return val / q; } } return null; }
  /** The middle of the market as one trader sees it: between the best prices of everybody else. */
  midFor(o: string) {
    const best = (m: Map<number, Order[]>, px: number[]) => { for (const p of px) if (m.get(p)!.some(r => r.o !== o)) return p; return null; }, b = best(this.bids, this.bidPx), a = best(this.asks, this.askPx);
    return b != null && a != null ? (b + a) / 2 : this.d.last;
  }
  ordersOf(o: string) { return [...this.byId.values()].filter(r => r.o === o); }
  lots(o: string) { return this.d.P[o]?.[0] ?? 0; }
  /** A trader's futures result so far, in points × lots, at the price now. */
  pnl(o: string) { const p = this.d.P[o]; return p ? p[1] + p[0] * this.d.last : 0; }

  private rest(r: Order) {
    const m = r.s > 0 ? this.bids : this.asks, px = r.s > 0 ? this.bidPx : this.askPx;
    let q = m.get(r.p);
    if (!q) { m.set(r.p, q = []); let lo = 0, hi = px.length; while (lo < hi) { const k = (lo + hi) >> 1; if (r.s > 0 ? px[k] > r.p : px[k] < r.p) lo = k + 1; else hi = k; } px.splice(lo, 0, r.p); }
    q.push(r); this.byId.set(r.id, r); if (r.o !== 'mm') this.d.mk.stir = 1;
  }
  private drop(r: Order) {
    const m = r.s > 0 ? this.bids : this.asks, q = m.get(r.p);
    if (q) { const i = q.indexOf(r); if (i >= 0) q.splice(i, 1); if (!q.length) { m.delete(r.p); const px = r.s > 0 ? this.bidPx : this.askPx, k = px.indexOf(r.p); if (k >= 0) px.splice(k, 1); } }
    this.byId.delete(r.id); if (r.o === 'mm') { const own = r.s > 0 ? this.mmB : this.mmA; if (own.get(r.p) === r) own.delete(r.p); } this.d.mk.stir = 1;
  }
  cancel(id: number) { const r = this.byId.get(id); if (r) this.drop(r); return !!r; }
  cancelWhere(f: (r: Order) => boolean) { const out: Order[] = []; for (const r of this.byId.values()) if (f(r)) out.push(r); for (const r of out) this.drop(r); return out; }

  private trade(px: number, f: number, s: Side, taker: string, m: Order, ref: number, tag: string) {
    const d = this.d; d.last = px;
    if (px > d.hi) d.hi = px; if (px < d.lo) d.lo = px; if (px > d.bh) d.bh = px; if (px < d.bl) d.bl = px; d.vol += f; d.val += f * px; d.mk.stir = 1;
    const b = d.fp[px] ?? (d.fp[px] = [0, 0]); b[s > 0 ? 0 : 1] += f;
    const c = d.cur; if (px > c[1]) c[1] = px; if (px < c[2]) c[2] = px; c[3] = px; c[4] += f;
    if (taker !== 'mm') { d.flow += s * f * 0.1; d.imb += s * f; }
    const T = d.P[taker] ?? (d.P[taker] = [0, 0]), M = d.P[m.o] ?? (d.P[m.o] = [0, 0]);
    T[0] += s * f; T[1] -= s * f * px; M[0] -= s * f; M[1] += s * f * px;
    if (moves(taker)) d.fair += s * f * IMPACT / d.z; if (moves(m.o)) d.fair -= s * f * IMPACT / d.z;
    if (taker[0] === '@') this.fills.push({ o: taker, s, f, px, ref, tag, id: 0, taker: true });
    if (m.o[0] === '@') this.fills.push({ o: m.o, s: -s as Side, f, px, ref: m.ref ?? 0, tag: m.tag ?? '', id: m.id, taker: false });
  }
  /** Takes what rests on the other side, best price first. Nobody trades with himself: of a player the resting order is cancelled, a bot's order
   *  ends there (0.42.0). Returns the lots filled and their value (points × lots). */
  private take(o: string, s: Side, q: number, lim: number | null, ref = 0, tag = '') {
    const m = s > 0 ? this.asks : this.bids, pxs = s > 0 ? this.askPx : this.bidPx;
    let left = q, val = 0;
    while (left > 0 && pxs.length) {
      const px = pxs[0];
      if (lim != null && (s > 0 ? px > lim : px < lim)) break;
      const r = m.get(px)![0];
      if (r.o === o) { if (o[0] !== '@') break; this.drop(r); this.fills.push({ o, s: r.s, f: 0, px, ref: r.ref ?? 0, tag: r.tag ?? '', id: r.id, taker: false }); continue; }
      const f = Math.min(left, r.q);
      r.q -= f; left -= f; val += f * px;
      this.trade(px, f, s, o, r, ref, tag);
      if (r.q <= 0) this.drop(r);
    }
    return { f: q - left, val };
  }
  /** A market order. Players' and institutions' orders stop 1% away from the price they started at (what is left is cancelled). */
  market(o: string, s: Side, q: number, ref = 0, tag = '', band = 0.01) {
    q = Math.floor(q); if (!(q > 0)) return { f: 0, val: 0 };
    const lim = moves(o) ? Math.round(this.d.last * (1 + s * band)) : null;
    const r = this.take(o, s, q, lim, ref, tag); this.runStops(); return r;
  }
  /** Takes up to q lots that rest at `lim` or better, now; what is not there is not waited for. */
  sweep(o: string, s: Side, q: number, lim: number, ref = 0, tag = '') { q = Math.floor(q); if (!(q > 0)) return { f: 0, val: 0 }; const r = this.take(o, s, q, lim, ref, tag); this.runStops(); return r; }
  /** The middle between the best bid and the best ask. */
  middle() { const b = this.bestBid(), a = this.bestAsk(); return b != null && a != null ? (b + a) / 2 : this.d.last; }
  /** A limit order: takes what it can up to its price, the rest waits in the book. post: only if it does not cross. */
  limit(o: string, s: Side, p: number, q: number, x: { exp?: number; tag?: string; ref?: number; post?: boolean } = {}): number | null {
    p = Math.round(p); q = Math.floor(q); if (!(q > 0) || !(p > 0)) return null;
    if (x.post) { const opp = s > 0 ? this.bestAsk() : this.bestBid(); if (opp != null && (s > 0 ? p >= opp : p <= opp)) return null; }
    const r = this.take(o, s, q, p, x.ref ?? 0, x.tag ?? ''); let id: number | null = null;
    if (r.f < q) { id = this.d.nid++; this.rest({ id, o, s, p, q: q - r.f, ...(x.exp != null ? { exp: x.exp } : {}), ...(x.tag ? { tag: x.tag } : {}), ...(x.ref != null ? { ref: x.ref } : {}) }); }
    if (r.f > 0) this.runStops();
    return id;
  }

  // ---------------------------------------------------------------- the retail crowd's stops
  private addStop(s: Side, trig: number, q: number, pid: number) { const id = this.d.nid++; this.d.stops.push({ id, s, trig: Math.round(trig), q, pid }); return id; }
  private runStops() {
    if (this.inRun) return; this.inRun = true;
    const d = this.d; let n = 0, lots = 0, first: number | null = null;
    while (n++ < 300) {
      const L = d.last, i = d.stops.findIndex(x => x.s > 0 ? L >= x.trig : L <= x.trig); if (i < 0) break;
      const st = d.stops.splice(i, 1)[0]; first ??= st.trig;
      const H = d.hf;
      if ((H.st === 'push' || H.st === 'absorb') && st.s === H.dir) {      // the hunter's orders wait where the stops fill
        const px = d.last + st.s, opp = st.s < 0 ? this.bestAsk() : this.bestBid();
        if (opp == null || (st.s < 0 ? px < opp : px > opp)) this.rest({ id: d.nid++, o: 'hf', s: -st.s as Side, p: px, q: Math.max(1, st.q) });
      }
      this.take('rt', st.s, st.q, null); lots += st.q;
      if (st.pid) d.held = d.held.filter(h => h.id !== st.pid); else this.hold(st.s, st.q, st.trig - st.s * this.ri(9, 14));
    }
    this.inRun = false;
    if (lots >= 60 * d.z) this.say('cascade', `${this.X.words(lots)} of stop orders triggered near ${fmt(first!)} and ran through the book; ${this.X.name} reached ${fmt(d.last)}`);
  }
  private hold(s: Side, q: number, stop: number) {
    const d = this.d, id = d.nid++;
    d.held.push({ id, s, q, tp: d.last + s * this.ri(10, 28), exp: d.step + this.ri(60, 260), sl: this.addStop(-s as Side, stop, q, id) });
  }
  private say(k: string, msg: string) { this.events.push({ step: this.d.step, k, msg }); }

  // ---------------------------------------------------------------- what the bots look at (the same chart players see)
  private swing(k: number) { const cs = this.d.cs.slice(-(k - 1)); let h = this.d.cur[1], l = this.d.cur[2]; for (const c of cs) { h = Math.max(h, c[1]); l = Math.min(l, c[2]); } return { h, l }; }
  private momentum() { const cs = this.d.cs.slice(-4); return cs.length < 2 ? 0 : clamp((cs[cs.length - 1][3] - cs[0][0]) / 22, -1, 1); }
  /** How large a bot trades: its capital left, with its gains or losses so far. */
  private size(o: Bot) { return clamp(1 + this.pnl(o) / (this.d.cap[o] * this.d.z), 0.1, 1.5); }

  // ---------------------------------------------------------------- what NIFTY is worth: trends with pullbacks, ranges that hold and break, a quiet noon
  /** The worth moves in legs, like the traders of the real index make it move: pushes and pullbacks, from one side of a range to the other, a
   *  breakout that holds or fails. No bot is told about it. Trades of large traders and news move it on top of that. */
  private worth(m: number, n: number) {
    const d = this.d, L = d.leg; if (L.left <= 0) this.nextLeg(m, n);
    const g = L.go / L.left, z = this.randn() * Math.sqrt(this.X.tod(m, n)) * d.ctl.vol * this.X.vol, x = d.wob * 0.995 + z * 0.24; L.go -= g; L.left--; d.fair += g + x - d.wob + z * 0.2 * this.X.walk; d.wob = x;
  }
  private nextLeg(m: number, n: number) {
    const d = this.d, L = d.leg, a = (0.8 + 0.8 * Math.exp(-m / 25) + 0.3 * Math.exp(-(n - m) / 40)) * d.ctl.vol * this.X.vol * this.X.legs, u = (x: number, y: number) => x + this.rnd() * (y - x);
    const go = (points: number, minutes: number, push: 0 | 1 | 2) => { L.go = points; L.left = Math.round(Math.max(1, minutes) * SPC * BEATS); L.push = push; };
    const trend = (dir: Side, n: number, size: number, minutes: number, push: 1 | 2) => { L.mode = 'trend'; L.dir = dir; L.n = n; L.size = size; go(dir * size, minutes, push); };
    if (L.mode === 'trend') {
      if (L.push) { go(-L.dir * L.size * u(0.34, 0.6), u(3, 8), 0); return; }
      if (--L.n > 0) { L.size = u(24, 50) * a; go(L.dir * L.size, u(4, 11), 1); return; }
    } else if (L.hi > L.lo) {
      const W = L.hi - L.lo, out = d.fair > L.hi + 0.6 * W ? 1 : d.fair < L.lo - 0.6 * W ? -1 : 0, high = d.fair > (L.hi + L.lo) / 2;
      if (out) { trend(out, this.ri(1, 3), W * u(0.4, 0.8), u(3, 7), 2); return; }                          // somebody large has already broken it
      if (--L.n > 0) { const to = high ? L.lo + u(-3, 0.18 * W) : L.hi - u(-3, 0.18 * W), gap = to - d.fair; go(gap, Math.abs(gap) / (u(2, 4.4) * a), 0); return; }
      const dir: Side = high ? 1 : -1, edge = high ? L.hi : L.lo;
      if (L.mode === 'range' && this.rnd() < 0.28) { L.n = 2; go(edge + dir * W * u(0.15, 0.32) - d.fair, u(2, 4), 1); return; }      // a breakout that fails: it turns back into the range
      if (L.mode === 'range' || this.rnd() < 0.5) { trend(dir, this.ri(1, 3), Math.abs(edge - d.fair) + W * u(0.7, 1.2), u(3, 7), 2); return; }
    }
    // something new
    const noon = m > n / 3 && m < n * 235 / DAY, far = d.fair - d.open, turn: Side = far > 0 ? -1 : 1, r = this.rnd();
    if (noon ? r < 0.3 : r < (L.bias ? 0.7 : 0.45)) { trend(L.bias ? (this.rnd() < 0.82 ? L.bias : -L.bias as Side) : this.rnd() < 0.5 + clamp(Math.abs(far) / 900, 0, 0.25) ? turn : -turn as Side, L.bias ? this.ri(3, 5) : this.ri(2, 4), u(24, 50) * a, u(4, 11), 1); return; }
    const calm = noon && r < 0.8, W = (calm ? u(14, 28) : u(28, 58)) * a, at = u(0.2, 0.8); L.mode = calm ? 'calm' : 'range'; L.lo = d.fair - W * at; L.hi = L.lo + W; L.n = this.ri(3, 6);
    const to = at > 0.5 ? L.lo : L.hi; go(to - d.fair, Math.abs(to - d.fair) / (u(2, 4.4) * a), 0);
  }

  // ---------------------------------------------------------------- market makers: always both sides, one point apart, full again within 0.2 seconds
  // How far they follow the flow and lean against what they hold is set together with IMPACT and the ladder (0.42.0): to buy, wait and sell again must
  // not pay for anybody, not even without charges (lab/behaviour.lab.ts).
  /** Every beat: they move their prices with the value, the flow and what they already hold, take what stands far from it, and bring every
   *  price of their ladder back to its size. Nothing has changed since the last beat: nothing to do. */
  private makers() {
    const d = this.d, k = d.mk, z = d.z, inv = this.lots('mm') / z, m = d.ctl.mm;
    const v = this.X.vol, gap = d.fair + clamp(d.flow / z * 0.04, -7, 7) - clamp(inv * 0.006, -8, 8) - k.mid; k.mid += clamp(gap * 0.2, -0.5 * v, 0.5 * v);
    const at = Math.floor(k.mid), half = (Math.abs(gap) > 40 * v ? 2 : Math.abs(gap) > 14 * v ? 1 : 0) + (m < 1 ? Math.round((1 / Math.max(0.2, m) - 1) * 1.2) : 0);
    if (!k.stir && at === k.at && half === k.half) { this.breathe(); return; } k.at = at; k.half = half; k.stir = 0;
    const liq = clamp((1.2 - d.ew / v * 0.06) * m * this.size('mm'), 0.35 * Math.min(1, m), 2.2), low = at - half, high = at + 1 + half;
    if (liq < 0.62 && d.step - d.thin > 240) { d.thin = d.step; this.say('liq', 'Volatility rose: market makers quote less and wider. Small orders move the price more now'); }
    for (const r of [...this.mmB.values()]) if (r.p > low || r.p <= low - DEEP) this.drop(r); for (const r of [...this.mmA.values()]) if (r.p < high || r.p >= high + DEEP) this.drop(r);
    // a quote that somebody left far from its value is taken, like arbitrage desks do: standing orders must be looked after
    const edge = 3 + half, bb = this.bestBid(), ba = this.bestAsk(), bite = this.Z(Math.round(24 * liq));
    if (bb != null && bb >= k.mid + edge) this.take('mm', -1, bite, Math.ceil(k.mid + edge)); else if (ba != null && ba <= k.mid - edge) this.take('mm', 1, bite, Math.floor(k.mid - edge));
    // when players supply liquidity near the price, the bots leave part of it to them (and fill in when nobody does)
    let own = 0; for (let i = 0; i < 5; i++) own += (this.mmB.get(low - i)?.q ?? 0) + (this.mmA.get(high + i)?.q ?? 0);
    const others = (this.lotsTo(-1, low - 4) + this.lotsTo(1, high + 4) - own) / 2, share = clamp(1.15 - others / (NEAR * liq * z), 0.6, 1);
    const bf = inv > 1000 ? 0.5 : inv > 500 ? 0.75 : 1, af = inv < -1000 ? 0.5 : inv < -500 ? 0.75 : 1, t = Math.floor(d.step / SPC), W = k.w = [liq * share * z * bf, liq * share * z * af, t], beat = d.step * BEATS + d.bt;
    for (let i = 0; i < DEEP; i++) { this.quote(1, low - i, this.usual(W, i, 1, low - i, beat)); this.quote(-1, high + i, this.usual(W, i, -1, high + i, beat)); }
    k.stir = 0;
  }
  /** What stands at the i-th price of their ladder at this beat. */
  private usual(w: [number, number, number], i: number, s: Side, p: number, beat: number) { return LADDER[i] * (s > 0 ? w[0] : w[1]) * uneven(p, w[2]) * breath(p, i, s, beat); }
  /** Nothing else has changed: at some of their prices another size stands all the same, as in every real book (0.50.0). Their place in the line stays. */
  private breathe() {
    const k = this.d.mk, w = k.w; if (!w) return; const beat = this.d.step * BEATS + this.d.bt, low = k.at - k.half, high = k.at + 1 + k.half;
    for (const x of turning(beat)) { const i = x >> 1, s = x & 1 ? 1 : -1, p = s > 0 ? low - i : high + i, r = i < DEEP ? (s > 0 ? this.mmB : this.mmA).get(p) : undefined; if (r) r.q = Math.max(1, Math.round(this.usual(w, i, s, p, beat))); }
  }
  /** One price of the ladder. At the same price everybody else is served first: a market maker's quote goes behind him. */
  private quote(s: Side, p: number, size: number) {
    const own = s > 0 ? this.mmB : this.mmA, r = own.get(p), opp = s > 0 ? this.bestAsk() : this.bestBid(), q = Math.max(1, Math.round(size));
    if (opp != null && (s > 0 ? p >= opp : p <= opp)) { if (r) this.drop(r); return; }
    if (!r) { const n: Order = { id: this.d.nid++, o: 'mm', s, p, q }; own.set(p, n); this.rest(n); return; }
    const line = (s > 0 ? this.bids : this.asks).get(p)!; if (line[line.length - 1] !== r) { line.splice(line.indexOf(r), 1); line.push(r); } r.q = q;
  }
  // ---------------------------------------------------------------- intraday traders and hedgers: they keep the market trading; more of them when it is quiet
  /** The intraday traders take what is offered, all day, and slowly close what they carry. The hedgers and investors are the patient side (0.42.0):
   *  their orders wait near the price, behind it and at round numbers. So the two trade with each other, and none of them with himself. */
  private noise(rush: number) {
    const d = this.d, L = d.leg, p = Math.min(0.9, 0.27 * d.act * rush * (L.push === 2 ? 1.9 : L.push ? 1.3 : L.mode === 'trend' ? 0.8 : L.mode === 'calm' ? 0.7 : 0.95) * clamp(this.size('nz'), 0.5, 1)) * 3 / BEATS, u = this.rnd();                   // one chance a beat, for one of these things
    if (u < p) { const back = clamp(this.lots('nz') / (3000 * d.z), -1, 1) * 0.12, pb = 0.5 + clamp((d.fair - d.last) / 14, -1, 1) * 0.2 + (L.go > 0 ? 1 : -1) * (L.push ? 0.05 : 0.02) - back; this.market('nz', this.rnd() < pb ? 1 : -1, this.Z(this.ri(1, 8))); }      // they do not hold for ever: what they carry, they slowly close
    else if (u < p + 0.5 / BEATS) { const s = this.sgn(); this.limit('hg', s, d.last - s * this.ri(1, 9), this.Z(this.ri(2, 14)), { exp: d.step + this.ri(5, 40), post: true }); }
    else if (u < p + 0.55 / BEATS) {                                          // patient orders further away: the depth behind the first prices
      const s = this.sgn(), at = d.last - s * this.ri(8, 70); this.limit('hg', s, at, this.Z(this.ri(4, 22)), { exp: d.step + this.ri(200, 1600), post: true });
    } else if (u < p + 0.564 / BEATS) {                                       // large ones wait at round numbers, for an hour or two: levels that everybody sees in the book
      const s = this.sgn(), at = (s > 0 ? Math.floor((d.last - 6) / 50) : Math.ceil((d.last + 6) / 50)) * 50 + s * this.ri(0, 2); if (Math.abs(at - d.last) >= 5) this.limit('hg', s, at, this.Z(this.ri(12, 45)), { exp: d.step + this.ri(600, 2600), post: true });
    } else if (u < p + 0.6 / BEATS) {                                         // and now and then they bring what they hold back to what they want to hold
      const q = this.lots('hg'), much = Math.abs(q) / (900 * d.z); if (this.rnd() < much) this.market('hg', -Math.sign(q) as Side, Math.min(Math.abs(q), this.Z(this.ri(6, 24))));
    }
  }
  /** Patient buyers and sellers further from the price. There are always some within 20 and within 45 points: when a sweep has taken them, new
   *  ones come within seconds. Without them a few dozen lots could run 50 points through an empty book, which NIFTY futures do not do. */
  private patient(s: Side, from: number, to: number) { this.limit('hg', s, this.d.last - s * this.ri(from, to), this.Z(this.ri(6, 24)), { exp: this.d.step + this.ri(200, 1600), post: true }); }
  private depthStep() {
    const d = this.d, k = clamp(d.ctl.mm, 0.5, 1) * d.z;
    for (const s of [1, -1] as Side[]) { if (this.lotsTo(-s as Side, d.last - s * 20) < 260 * k) { this.patient(s, 5, 20); this.patient(s, 5, 20); } if (this.lotsTo(-s as Side, d.last - s * 45) < 640 * k) { this.patient(s, 15, 45); this.patient(s, 15, 45); } }
  }
  // ---------------------------------------------------------------- the retail crowd: breakouts, chasing, stops where everybody puts them
  private rtMinute() {
    const d = this.d; d.stops = d.stops.filter(x => x.pid);
    if (d.cs.length < 6) return;
    const sw = this.swing(this.rnd() < 0.5 ? 12 : 30);
    for (const s of [1, -1] as Side[]) if (this.rnd() < 0.75) { const n = this.ri(2, 4); for (let i = 0; i < n; i++) this.addStop(s, (s > 0 ? sw.h : sw.l) + s * this.ri(1, 3), this.Z(this.ri(4, 12)), 0); }
  }
  /** What a retail trader does now, in one of four styles. Everybody sees the same candles and nothing else. */
  private rtStep() {
    const d = this.d, mom = this.momentum(), fomo = d.ctl.fomo * d.mood.rt * Math.min(1, this.size('rt')), u = this.rnd();
    if (u < (0.05 + 0.06 * Math.abs(mom)) * fomo) this.chase(mom);
    else if (u < 0.2 * fomo && d.cs.length > 45) { const S = this.setup(); if (S && this.rnd() < 0.5) this.enter(S.s, this.Z(this.ri(2, 7)), S.sl, S.tp, S.min); }
    for (const h of d.held.slice()) if ((h.s > 0 ? d.last >= h.tp : d.last <= h.tp) || d.step >= h.exp) {
      if (!d.held.includes(h)) continue;
      d.held = d.held.filter(x => x !== h); d.stops = d.stops.filter(x => x.id !== h.sl); this.market('rt', -h.s as Side, h.q);
    }
  }
  /** Late and in a hurry: buys because the price rises. The stop stands where everybody puts it. */
  private chase(mom: number) {
    const d = this.d, s: Side = this.rnd() < 0.5 + clamp(0.32 * mom * Math.min(1.6, d.ctl.fomo), -0.45, 0.45) ? 1 : -1, q = this.Z(this.ri(2, 8)), sw = this.swing(this.ri(4, 14));
    this.market('rt', s, q); let trig = s > 0 ? sw.l - this.ri(1, 3) : sw.h + this.ri(1, 3);
    if (this.rnd() < 0.5) { const r = s > 0 ? Math.floor(d.last / 50) * 50 : Math.ceil(d.last / 50) * 50; if (Math.abs(d.last - r) <= 30) trig = r - s * this.ri(1, 2); }
    this.hold(s, q, s > 0 ? Math.min(trig, d.last - 3) : Math.max(trig, d.last + 3));
  }
  private enter(s: Side, q: number, sl: number, tp: number, min: number) {
    const d = this.d; this.market('rt', s, q); if ((d.last - sl) * s < 3 || (tp - d.last) * s < 4) { sl = d.last - s * 8; tp = d.last + s * 12; }
    const id = d.nid++; d.held.push({ id, s, q, tp: Math.round(tp), exp: d.step + min * SPC, sl: this.addStop(-s as Side, sl, q, id) });
  }
  /** What the last 45 minutes offer: a pullback in a trend, or the edge of a range. */
  private setup(): { s: Side; sl: number; tp: number; min: number } | null {
    const d = this.d, c = d.cs.slice(-45), L = d.last; let f = c[0][3], g = f; for (const x of c) { f += (x[3] - f) * 2 / 13; g += (x[3] - g) * 2 / 35; }
    const h = Math.max(...c.map(x => x[1])), l = Math.min(...c.map(x => x[2])), w = h - l, s: Side = f > g ? 1 : -1, near = this.swing(8);
    if (Math.abs(f - g) > 5 && Math.abs(L - f) <= 4) return { s, sl: (s > 0 ? near.l : near.h) - s * this.ri(2, 4), tp: (s > 0 ? h : l) + s * this.ri(0, 8), min: this.ri(8, 30) };
    if (Math.abs(f - g) < 4 && w >= 18 && w <= 60 && (h - L <= 4 || L - l <= 4)) { const e: Side = h - L <= 4 ? -1 : 1; return { s: e, sl: (e > 0 ? l : h) - e * this.ri(4, 8), tp: (e > 0 ? l : h) + e * w * (0.5 + this.rnd() * 0.4), min: this.ri(10, 35) }; }
    return null;
  }
  /** The largest group of crowd stops within `range` points. */
  private clusters(range: number) {
    const L = this.d.last, bands: Record<number, { side: Side; q: number; ext: number }> = {};
    for (const st of this.d.stops) {
      const a = Math.abs(st.trig - L); if (a > range || a < 4) continue;
      const side: Side = st.trig < L ? -1 : 1; if (side !== st.s) continue;
      const k = side * Math.floor(a / 6), b = bands[k] || (bands[k] = { side, q: 0, ext: st.trig }); b.q += st.q; b.ext = side < 0 ? Math.min(b.ext, st.trig) : Math.max(b.ext, st.trig);
    }
    let best: { side: Side; q: number; ext: number } | null = null; for (const b of Object.values(bands)) if (!best || b.q > best.q) best = b; return best;
  }

  // ---------------------------------------------------------------- hedge fund: it guesses stops from obvious levels, follows large flow, leans against excess
  private levels() {
    const L = this.d.last, out: { p: number; side: Side; why: string; score: number }[] = [], a = this.swing(12), b = this.swing(30), recent = [...this.d.cs.slice(-29), this.d.cur];
    const add = (p: number, side: Side, why: string) => { p = Math.round(p); const g = Math.abs(p - L); if (g >= 4 && g <= 40 && (side < 0 ? p < L : p > L) && !out.some(o => o.p === p)) out.push({ p, side, why, score: 0 }); };
    add(a.l - 2, -1, 'low of the last 12 minutes'); add(a.h + 2, 1, 'high of the last 12 minutes'); add(b.l - 2, -1, 'low of the last 30 minutes'); add(b.h + 2, 1, 'high of the last 30 minutes');
    add(Math.floor(L / 50) * 50 - 2, -1, 'round number'); add(Math.ceil(L / 50) * 50 + 2, 1, 'round number');
    for (const o of out) { const lvl = o.p + o.side * 2; o.score = recent.filter(c => Math.abs((o.side < 0 ? c[2] : c[1]) - lvl) <= 3).length + (o.why === 'round number' ? 2 : 0); }
    return out.sort((x, y) => y.score - x.score);
  }
  private hunt(dir: Side, target: number, why: string) {
    const d = this.d; d.hf = { ...IDLE, st: 'push', dir, target, budget: HUNT * 420 * d.z * d.ctl.hfAgg * Math.min(1.2, this.size('hf')), pnl0: this.pnl('hf') };
    this.say('push', `Hedge fund: expects stop-losses ${dir < 0 ? 'below' : 'above'} ${fmt(target)} (${why}) and pushes the price there`);
  }
  private hfStep() {
    const d = this.d, H = d.hf, z = d.z, q = this.lots('hf'), agg = d.ctl.hfAgg * d.mood.hf;
    const away = (s: Side) => this.cancelWhere(r => r.o === 'hf' && r.s === s);
    if (H.st === 'idle') {
      if (d.step < H.until || !d.ctl.hfOn) return;
      const edge = d.fair - d.last, pn = d.pend;
      if (pn && pn.at - d.step > 35) {                                       // it knows that news is coming: collects quietly
        const dir: Side = pn.j > 0 ? -1 : 1, px = Math.round(d.last + dir * this.ri(1, 3));
        d.hf = { ...IDLE, st: 'ice', dir, px, until: pn.at - 4, newsAt: pn.at, pnl0: this.pnl('hf') };
        this.say('ice', `Hedge fund: a large hidden ${dir < 0 ? 'BUY' : 'SELL'} order at ${fmt(px)}; only ${this.X.words(this.Z(40))} show and it refills`); return;
      }
      if (Math.abs(edge) >= 14 && this.rnd() < 0.3) { this.join(edge > 0 ? 1 : -1, 'the price is far from its value'); return; }
      const mom = this.momentum(), wide = this.swing(30), pace = d.cs.slice(-20).reduce((a, c) => a + c[4], 0) / 20, now = d.cs[d.cs.length - 1]?.[4] ?? 0;
      if (Math.abs(d.imb) >= 70 * z && Math.sign(d.imb) === Math.sign(mom) && this.rnd() < 0.25) { this.join(d.imb > 0 ? 1 : -1, 'one side has been trading heavily'); return; }
      if (now > pace * 1.35 && Math.abs(mom) > 0.4 && (mom > 0 ? wide.h - d.last <= 3 : d.last - wide.l <= 3) && this.rnd() < 0.2) { this.join(mom > 0 ? 1 : -1, 'the price leaves its last 30 minutes with heavy volume'); return; }
      const lv = this.levels().find(l => l.score >= 4 && Math.abs(l.p - d.last) <= 14 && Math.abs(mom) < 0.6);
      if (lv && this.rnd() < 0.3 * Math.min(2, agg)) { this.hunt(lv.side, lv.p, lv.why); return; }
      H.until = d.step + Math.round(this.ri(50, 110) / Math.max(0.1, agg)); return;
    }
    if (H.st === 'join') {
      if (Math.abs(q) < H.budget && d.step < H.until - 60) this.market('hf', H.dir, this.Z(this.ri(4, 9)));
      const gain = (d.last - H.px) * H.dir;
      if (d.step >= H.until || gain <= -14 || gain >= 26 || (H.newsAt === -1 ? Math.abs(d.fair - d.last) < 3 : Math.abs(d.imb) < 25 * z && d.step > H.exitBy)) { H.st = 'exit'; H.exitBy = d.step + 40; }
      return;
    }
    if (H.st === 'push') {
      const n = this.Z(Math.round((this.ri(10, 18) + Math.floor(H.spent / (40 * HUNT * z))) * HUNT * agg)); this.market('hf', H.dir, n); H.spent += n;
      if (!H.pre && Math.abs(d.last - H.target) <= 4) {
        H.pre = true; const per = Math.ceil((H.spent + 60 * z) / 3); for (let k = 1; k <= 3; k++) this.limit('hf', -H.dir as Side, H.target + H.dir * k, per);
        this.say('trap', `Hedge fund: large ${H.dir < 0 ? 'BUY' : 'SELL'} orders wait just ${H.dir < 0 ? 'below' : 'above'} the stops (${fmt(H.target + H.dir)} to ${fmt(H.target + H.dir * 3)})`);
      }
      if (H.dir < 0 ? d.last <= H.target - 1 : d.last >= H.target + 1) { H.st = 'absorb'; H.px = d.last; H.q0 = q; H.until = d.step + this.ri(20, 34); this.say('absorb', `Stops triggered: the hedge fund's waiting orders take the panic ${H.dir < 0 ? 'selling' : 'buying'}`); }
      else if (H.spent > H.budget) { away(1); away(-1); H.st = 'exit'; H.exitBy = d.step + 20; this.say('exit', 'Hedge fund: the push did not reach the stops, it cuts the position'); }
      return;
    }
    if (H.st === 'absorb' || H.st === 'ice') {
      const s = -H.dir as Side;
      if (H.st === 'ice') { away(1); away(-1); this.limit('hf', s, H.px, this.Z(40)); }
      else if (q * s < 30 * z) { this.cancelWhere(r => r.o === 'hf' && r.tag === 'abs'); this.limit('hf', s, d.last + H.dir, this.Z(30), { tag: 'abs' }); }
      const net = (q - H.q0) * s;
      if (d.step >= H.until || net >= 360 * z) {
        away(1); away(-1);
        if (q * s < 15 * z && (H.newsAt || (d.fair - d.last) * s < 2)) { H.st = 'exit'; H.exitBy = d.step + 30; this.say('exit', 'Hedge fund: too little was filled, it closes the small position'); return; }
        H.st = 'markup'; H.px = d.last; H.until = H.newsAt ? H.newsAt + this.ri(12, 30) : d.step + this.ri(50, 100);
        this.say('markup', `Hedge fund: now holds ${this.X.words(Math.abs(q))} ${s > 0 ? 'long' : 'short'} and waits for the price to come back`);
      }
      return;
    }
    if (H.st === 'markup') {
      const s = -H.dir as Side;
      if (q * s < 40 * z) this.market('hf', s, this.Z(this.ri(6, 12))); else if (this.rnd() < 0.2) this.market('hf', s, this.Z(this.ri(2, 5)));
      if (H.newsAt ? d.step >= H.until : (d.last - d.fair) * s >= -1 || (d.last - H.px) * s >= 30 || d.step >= H.until) { H.st = 'exit'; H.exitBy = d.step + this.ri(60, 100); this.say('exit', `Hedge fund: the price came back; it leaves quietly by ${s > 0 ? 'selling into the asks' : 'buying from the bids'}`); }
      return;
    }
    away(1); away(-1);                                                       // leaving
    if (Math.abs(q) <= 6 * z) {
      if (q) this.market('hf', -Math.sign(q) as Side, Math.abs(q));
      const made = this.pnl('hf') - H.pnl0; d.mood.hf = clamp(d.mood.hf * (made >= 0 ? 1.08 : 0.86), 0.5, 1.4);     // it learns: bolder after a gain, careful after a loss
      this.say('flat', `Hedge fund: flat, ${made >= 0 ? '+' : ''}${fmt(made)} points × lots in this round`);
      d.hf = { ...IDLE, until: d.step + Math.round(this.ri(60, 160) / Math.max(0.1, agg)) }; return;
    }
    const s = -Math.sign(q) as Side;
    if (d.step >= H.exitBy) { this.market('hf', s, Math.min(Math.abs(q), this.Z(this.ri(6, 12)))); return; }
    this.limit('hf', s, s < 0 ? Math.max(this.bestAsk() ?? d.last + 1, Math.round(d.fair)) : Math.min(this.bestBid() ?? d.last - 1, Math.round(d.fair)), Math.min(Math.abs(q), this.Z(30)));
  }
  private join(dir: Side, why: string) {
    const d = this.d, fade = why.startsWith('the price');
    d.hf = { ...IDLE, st: 'join', dir, px: d.last, budget: this.Z(Math.round(this.ri(40, 90) * d.ctl.hfAgg * d.mood.hf)), until: d.step + this.ri(140, 260), exitBy: d.step + 40, newsAt: fade ? -1 : 0, pnl0: this.pnl('hf') };
    this.say('join', `Hedge fund: ${dir > 0 ? 'buys' : 'sells'} because ${why}`);
  }

  // ---------------------------------------------------------------- big institution: one large order over 30 to 120 minutes, in slices
  private program(dir: Side, fast: boolean) {
    const d = this.d, k = Math.max(0.2, d.ctl.bp) * Math.min(1.2, this.size('bp')), total = this.Z(Math.round(this.ri(600, 1700) * k * (fast ? 0.5 : 1))), mins = fast ? this.ri(15, 35) : this.ri(45, 130), dur = mins * SPC;
    d.bp = { st: 'work', until: 0, dir, total, start: d.step, end: d.step + dur, every: Math.max(1, Math.round(dur / (total / (7 * d.z)))), next: d.step, q0: this.lots('bp'), px0: d.last };
    this.say('bp', `Big institution: starts to ${dir > 0 ? 'BUY' : 'SELL'} about ${this.X.words(total)} over ${mins} minutes, in small pieces`);
  }
  private bpStep() {
    const d = this.d, B = d.bp, k = d.ctl.bp;
    if (B.st === 'idle') {
      if (k <= 0 || d.step < B.until) return;
      const cs = d.cs.slice(-120), trend = cs.length > 10 ? cs[cs.length - 1][3] - cs[0][0] : 0;
      const carry = this.lots('bp');                                         // the more it already holds, the more likely it trades back
      this.program(Math.abs(carry) > 3000 * d.z ? (carry > 0 ? -1 : 1) : (d.fair - d.last) * 0.8 + trend * 0.1 + this.randn() * 12 - carry / d.z * 0.012 >= 0 ? 1 : -1, false); return;
    }
    const done = (this.lots('bp') - B.q0) * B.dir;
    if (done >= B.total || d.step > B.end + 600 || k <= 0) {
      this.cancelWhere(r => r.o === 'bp'); this.say('bpdone', `Big institution: finished ${B.dir > 0 ? 'buying' : 'selling'} (${this.done(Math.max(0, done), B.total)})`);
      d.bp = { ...B, st: 'idle', until: d.step + Math.round(this.ri(1500, 4500) / Math.max(0.2, k)) }; return;
    }
    if (d.step < B.next) return;
    B.next = d.step + B.every + this.ri(-1, 2);
    const plan = B.total * Math.min(1, (d.step - B.start) / (B.end - B.start)), child = Math.min(B.total - done, this.Z(this.ri(4, 10))), ran = (d.last - B.px0) * B.dir;
    this.cancelWhere(r => r.o === 'bp');
    const near = B.dir > 0 ? (this.bestBid() ?? d.last - 1) : (this.bestAsk() ?? d.last + 1);
    if (ran > 90 && done > plan * 0.6) this.limit('bp', B.dir, near - B.dir, child);                        // the price ran away: it does not chase
    else if (done < plan * 0.85 || this.rnd() < 0.3) this.market('bp', B.dir, child);
    else this.limit('bp', B.dir, near, child);
  }

  /** "820 of 900 lots" */
  private done(n: number, all: number) { const w = this.X.words(all); return `${this.X.words(n).replace(/ \w+$/, '')} of ${w}`; }
  // ---------------------------------------------------------------- news and sudden moves
  /** Minor news about 1.5 a day, big news once in about 12 days, a sudden move once in about 8 days (model estimates). */
  private eventsStep() {
    const d = this.d, c = d.ctl;
    if (c.news > 0 && this.rnd() < c.news * 1.5 / this.X.steps) this.fire('news', 0);
    if (c.news > 0 && !d.pend && this.rnd() < c.news / (12 * this.X.steps)) {
      const dir = this.sgn();
      if (c.hfOn && this.rnd() < 0.4) { d.pend = { at: d.step + this.ri(80, 130), j: dir * this.far(90, 190) }; if (d.hf.st === 'idle') d.hf.until = 0; this.say('leak', `Only the hedge fund knows: big ${dir > 0 ? 'good' : 'bad'} news is on its way`); }
      else this.fire('bigNews', dir);
    }
    if (c.events > 0 && this.rnd() < c.events / (8 * this.X.steps)) this.fire('flash', 0);
    if (d.pend && d.step >= d.pend.at) { const j = d.pend.j; d.pend = null; d.fair += j; this.say('bignews', `Big news: ${this.X.name} is worth about ${Math.abs(j)} points ${j > 0 ? 'more' : 'less'} now`); }
    for (const x of d.sched.slice()) if (d.step >= x.at) { d.sched = d.sched.filter(y => y !== x); this.fire(x.kind, 0); }
  }
  /** How far news moves this market: between a and b points in NIFTY. */
  private far(a: number, b: number) { return Math.round(this.ri(a, b) * this.X.news); }
  /** News or a sudden move now. dir 0: the market draws the direction itself. */
  fire(kind: 'news' | 'bigNews' | 'flash', dir: Side | 0) {
    const d = this.d, s: Side = dir || this.sgn();
    const L = d.leg, then = (n: number, size: number) => { Object.assign(L, { mode: 'trend', dir: s, n, size, push: 1, go: 0, left: 1 }); };      // what comes after news: a pullback, then further
    if (kind === 'news') { const j = s * this.far(8, 22); d.fair += j; if (this.rnd() < 0.5) then(this.ri(2, 3), Math.abs(j) + 10); this.say('news', `Minor news: ${this.X.name} is worth about ${Math.abs(j)} points ${j > 0 ? 'more' : 'less'} now`); return; }
    if (kind === 'bigNews') { const j = s * this.far(90, 190); d.fair += j; then(this.ri(2, 4), Math.abs(j) * 0.6); this.say('bignews', `Big news: ${this.X.name} is worth about ${Math.abs(j)} points ${j > 0 ? 'more' : 'less'} now. Market makers pull back, everybody reprices`); return; }
    const cl = this.clusters(45);
    if (cl && d.hf.st === 'idle' && d.ctl.hfOn && (!dir || cl.side === dir)) { this.hunt(cl.side, cl.ext, 'a sudden move toward the largest group of stops'); d.hf.budget *= 2.5; this.say('flash', `Sudden move ${cl.side > 0 ? 'up' : 'down'}: someone large drives the price toward ${fmt(cl.ext)}`); return; }
    const q = this.Z(this.ri(100, 230)); this.market('bp', s, q); this.say('flash', `Sudden move: one ${s > 0 ? 'buy' : 'sell'} order of ${this.X.words(q)} sweeps the book; ${this.X.name} ${fmt(d.last)}`);
  }
  /** Market Lab commands that need the hedge fund or the big institution. Returns why it cannot, or null. */
  command(name: 'hunt' | 'program', dir: Side): string | null {
    const d = this.d;
    if (name === 'program') { if (d.bp.st === 'work') return 'The big institution is already working on an order.'; this.program(dir, false); return null; }
    if (d.hf.st !== 'idle') return 'The hedge fund is busy with another move. Try again in a few minutes.';
    const lv = this.levels().find(l => l.side === dir); this.hunt(dir, lv ? lv.p : Math.round(d.last + dir * 12), lv ? lv.why : 'the nearest side'); return null;
  }

  // ---------------------------------------------------------------- time
  /** The night: a new day opens with a gap. Every resting order is cancelled (the host puts players' orders back). */
  private newDay(n: number) {
    const d = this.d, X = this.X; d.prevClose = d.last;
    if (X.steady) { d.aim = X.steady * (d.due ? clamp(1 - (d.sold! / d.due - 1) * 0.8, 0.75, 1.3) : 1); d.due = (d.due ?? 0) + BASE_LOTS * d.z * n / X.DAY; d.sold ??= 0; }      // after busy days quieter ones, so the average stays what was set
    let g = this.randn() * X.gap * d.last; if (this.rnd() < 0.1) g += this.sgn() * this.far(50, 130);
    g = Math.round(g); d.fair = Math.round(d.fair + g); d.wob = 0; d.leg = { ...FIRST, bias: this.rnd() < X.trends ? this.sgn() : 0 }; this.cancelWhere(() => true); d.stops = d.stops.filter(x => x.pid);
    if (d.hf.st !== 'idle') d.hf = { ...d.hf, st: 'exit', exitBy: d.step + 10 };
    d.last = d.open = d.hi = d.lo = d.bh = d.bl = Math.max(100, d.fair); d.mk.mid = d.last + 0.5; d.vol = d.val = 0; d.cur = [d.last, d.last, d.last, d.last, 0]; d.fp = {}; d.flow = d.imb = 0;
    this.say('open', `Market open: ${d.last >= d.prevClose ? 'up' : 'down'} ${Math.abs(d.last - d.prevClose)} points on yesterday's close (${fmt(d.prevClose)} → ${fmt(d.last)})`);
    if (d.ctl.bp > 0 && d.bp.st !== 'work' && this.rnd() < 0.25 * Math.min(2, d.ctl.bp)) this.program(((this.rnd() < 0.6 ? 1 : -1) * (g >= 0 ? 1 : -1)) as Side, true);
  }
  /** One beat (0.2 seconds of market); gives back the step when it is finished. `players`: what the players' own orders and tools do in it:
   *  `start` before everybody else, `quote` right after the market makers have set their prices, so a player's quotes are as fresh as theirs. */
  beat(players?: { start(): void; quote(): void }): StepRec | null {
    const d = this.d, X = this.X, b = d.bt, m = Math.floor((d.step % X.steps) / SPC), n = X.len(Math.floor(d.step / X.steps));
    if (b === 0) {
      if (d.step % X.steps === 0) { this.newDay(n); for (const s of [1, -1] as Side[]) for (let i = 0; i < 26; i++) this.patient(s, 6, 90); }      // the book collected before the open
      if (d.step % SPC === 0) this.rtMinute();
      d.was = d.last; d.mk.stir = 1; this.cancelWhere(r => r.exp != null && r.exp <= d.step); this.eventsStep();
    }
    this.worth(m, n);
    players?.start();
    this.makers(); players?.quote(); this.noise(X.rush(m, n) * (d.aim ?? 1));
    if (b === 2) this.depthStep(); else if (b === 5) this.rtStep(); else if (b === 8) this.hfStep(); else if (b === 12) this.bpStep();
    for (const s of [1, -1] as Side[]) if (!(s > 0 ? this.bidPx : this.askPx).length) for (let i = 1; i <= 5; i++) this.quote(s, d.last - s * (2 * i + 1), 6 * d.z);      // never a one-sided market
    if (++d.bt < BEATS) return null;
    d.bt = 0; d.ew = 0.94 * d.ew + 0.06 * Math.abs(d.last - d.was); d.flow *= 0.9; d.imb *= 0.97;
    // how much the background trades follows how much the market has traded: quiet → more, busy → less
    d.vEw += (d.vol - d.vEw) / 200; d.tEw += (LOTS_A_STEP * d.z * X.tod(m, n) / TOD_AVG * (d.aim ?? 1) - d.tEw) / 200;
    d.act = clamp(d.act * Math.exp(0.012 * clamp(Math.log(d.tEw / Math.max(0.3 * d.z, d.vEw)), -1, 1)), 0.45, 2.6);
    const rec: StepRec = { last: d.last, hi: d.hi, lo: d.lo, v: d.vol, val: d.val };
    if (d.sold != null) d.sold += d.vol; d.step++; d.hi = d.lo = d.last; d.vol = d.val = 0; if (d.step % X.steps === n * SPC) d.step += X.steps - n * SPC;      // a day that closes early: the next one still begins at its own number
    if (d.step % SPC === 0) {
      d.cs.push(d.cur.slice()); if (d.cs.length > 130) d.cs.shift(); d.cur = [d.last, d.last, d.last, d.last, 0]; d.fpo = packFoot(d.fp); d.fp = {};
      if (d.step % (60 * SPC) === 0) { const p = this.pnl('rt'); d.mood.rt = clamp(d.mood.rt * (p >= d.rtBase ? 1.1 : 0.94), 0.65, 1.35); d.rtBase = p; }     // an hour's gains make the crowd bolder, losses quieter
    }
    return rec;
  }
  /** The beats up to the end of the step in progress. */
  step(players?: { start(): void; quote(): void }): StepRec { for (;;) { this.d.bh = this.d.bl = this.d.last; const r = this.beat(players); if (r) return r; } }
}
/** Traders whose orders carry weight beyond the moment: players and institutions, not the crowds and market makers. */
const moves = (o: string) => o[0] === '@' || o === 'bp' || o === 'om';
