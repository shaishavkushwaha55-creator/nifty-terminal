// The market in NIFTY options (0.42.0): who trades them, how much, and the order book of every contract. The private simulator and a
// competition's server use this same code.
//
// Prices stay those of the option model (sim/pricing.ts): the best bid and the best ask are the ones the chain shows. New is what stands and
// what trades there. Five groups of traders keep every contract's book filled and trade with each other:
//   om  option market makers   both sides of every price, about half of all that waits
//   bp  institutions           sell more options than they buy
//   hg  hedgers and investors  buy puts, sell calls
//   nz  intraday traders       in and out within minutes, flat at the close
//   rt  retail crowd           buys more than it sells; one order stands for the orders of many small traders
// A trade is always an order of one group or player that takes lots which another one offers: the buyer pays, the seller gets it, and nobody
// trades with himself. The volume is the sum of these trades and nothing else. How much trades on an average day is one number (`want`, ₹ crore
// of premium). NIFTY itself does not feel the option trades.
//
// Money is counted in ticks of ₹0.05 × lots, in whole numbers: nothing is lost by rounding.
import { TAIL, bsFull, skewIv, type OptModel, type OptQuote } from '../sim/pricing';
import { breath } from './breath';

export type Side = 1 | -1;
export type Desk = 'om' | 'bp' | 'hg' | 'nz' | 'rt';
export const DESKS: Desk[] = ['om', 'bp', 'hg', 'nz', 'rt'];
export interface OptInst { type: 'CE' | 'PE'; K: number; exp: number }
/** What the option market has to know of the market around it, at this moment. */
export interface OptWorld { spot(): number; /** at-the-money volatility, and how options are priced here */ iv(): number; model(): OptModel; quote(i: OptInst): OptQuote; /** the price a contract traded at last (0.51.0); absent: the middle of its bid and ask */ last?(i: OptInst): number; /** the expiries listed at minute m of the day (in its last one, today's is no longer among them) */ expiries(m: number): { d: number; monthly: boolean }[] }

export interface OptData {
  v: 1; rs: number;
  /** The market day the counts belong to, the beats (0.2 s) of it that are over, the one it began with (0: the opening), and how busy this day is (1: an average one). */
  day: number; bt: number; from: number; busy: number;
  /** ₹ crore of premium that trade on an average day; what had been traded when this number was set (in the middle of a day). */
  want: number; base: number;
  /** Traded today: lots, and their premium in ticks × lots. */
  lots: number; val: number;
  /** By contract: lots traded today, then what each desk holds (in the order of DESKS). */
  c: Record<string, number[]>;
  /** What each desk paid and got so far, ticks × lots. */
  cash: Record<Desk, number>;
  /** Lots just taken from a book and not back yet: from the asks, from the bids, at which beat. */
  eat: Record<string, [number, number, number]>;
  /** NIFTY at the last few full minutes. */
  mem: number[];
  /** What the list of contracts was made from: minute of the day, NIFTY, volatility. It is made again when these are old. */
  tb: [number, number, number] | null;
}
/** One trade, for whoever wants to count along (the tests). */
export type Tap = (buyer: string, seller: string, key: string, lots: number, /** ticks × lots */ value: number) => void;

export const OPT_LEVELS = 24;
/** Beats of a market day: 375 minutes of 300. */
const DAY_BEATS = 375 * 300;
const keyOf = (i: OptInst) => `${i.exp}|${i.K}|${i.type}`, open = (k: string): OptInst => { const [e, K, type] = k.split('|'); return { exp: +e, K: +K, type: type as 'CE' | 'PE' }; };
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x)), tick = (px: number) => Math.round(px * 20);
/** How a side of the book is spread over its prices, best one first (1: the contract's normal size). */
const SHAPE = [0.5, 0.75, 0.95, 1.1, 1.2, 1.25, 1.25, 1.2, 1.15, 1.1, 1.05, 1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.45, 0.4];
/** Who offers (asks) and who bids, as parts of what waits, in the order of DESKS. The market makers have what is left. */
const WAITS: [number, number][] = [[0, 0], [0.22, 0.12], [0.07, 0.1], [0.08, 0.1], [0.12, 0.14]];
/** Who sends the orders that take, as parts of all of them (running sum). */
const TAKES: [number, number][] = [[4, 0.35], [3, 0.7], [1, 0.83], [2, 0.89], [0, 1]];
/** How the premium of a day is spread over the expiries: the nearest one, the next months' last ones, the other weeks. */
const NEAREST = 0.8, MONTHS = [0.07, 0.02], WEEKS = [0.09, 0.02, 0.01];
/** The last half hour: intraday traders only close. */
const LATE = DAY_BEATS - 9000;
/** The busy hours: the same curve as in the futures (engine.ts: tod), summed up to minute m. */
const upTo = (m: number) => 0.75 * m + 27.5 * (1 - Math.exp(-m / 25)) + 20 * (Math.exp((m - 375) / 40) - Math.exp(-375 / 40)), ALL = upTo(375);
/** The part of a day's volume that is traded up to this beat. */
export const doneBy = (beat: number) => (upTo(clamp(beat, 0, DAY_BEATS) / 300) + TAIL * Math.max(0, beat - DAY_BEATS) / 300) / ALL;      // after 15:30 (0.60.0) little is traded: pricing.ts
const uneven = (p: number, t: number) => { let x = Math.imul(p ^ (t << 9), 0x45D9F3B); x = Math.imul(x ^ (x >>> 16), 0x45D9F3B); return 0.7 + ((x ^ (x >>> 16)) >>> 0) % 1000 / 1650; };

export interface OptOpts { seed: number; /** ₹ crore a day */ want: number }
/** A contract now. L: lots that trade in 3 seconds of an average day; unit: the normal size of one price of its book. */
interface Line { i: OptInst; k: string; L: number; unit: number }

export class OptionMarket {
  d: OptData;
  /** Beats that have gone by since the last ones that were run (0.50.0): the private market runs 15 at a time, and whoever looks in between sees the book of that moment. */
  ahead = 0;
  tap: Tap | null = null;
  /** The contracts that the groups choose from, with the running sum of their part of the premium; and every contract looked at since then. */
  private list: Line[] = []; private sum: number[] = []; private lines = new Map<string, Line>(); private part = new Map<number, number>();
  /** The expiries of the day. */
  private exps: { at: number; e: { d: number; monthly: boolean }[] } = { at: -1, e: [] };
  constructor(src: OptOpts | OptData, private w: OptWorld, private lot = 65) {
    if ('v' in src) { this.d = src; return; }
    this.d = { v: 1, rs: (src.seed >>> 0) || 1, day: -1, bt: 0, from: 0, busy: 1, want: src.want, base: 0, lots: 0, val: 0, c: {}, cash: { om: 0, bp: 0, hg: 0, nz: 0, rt: 0 }, eat: {}, mem: [], tb: null };
  }
  private rnd() { let r = this.d.rs | 0; r = (r + 0x6D2B79F5) | 0; this.d.rs = r; let t = Math.imul(r ^ (r >>> 15), 1 | r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  private randn() { let u = 0, v = 0; while (!u) u = this.rnd(); while (!v) v = this.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  // ---------------------------------------------------------------- which contracts trade, and how much
  /** Lots of a contract against an at-the-money one of the same expiry: most near the money and a little outside it, few inside; round strikes more
   *  than the ones between them. */
  private share(i: OptInst, S: number, wide: number): number { const z = Math.log(i.K / S) / wide * (i.type === 'CE' ? 1 : -1); return (z >= 0 ? Math.exp(-Math.pow(z / 1.35, 1.5)) : Math.exp(z / 0.4)) * (i.K % 500 === 0 ? 1.4 : i.K % 100 === 0 ? 1.15 : 0.75); }
  private T(exp: number) { return this.w.model().time(exp, this.d.day, this.d.tb![0]); }
  private wide(exp: number) { return Math.max(0.0035, 0.12 * Math.sqrt(this.T(exp))); }
  /** Where the strikes that trade most lie: at NIFTY's price, or at the average that this expiry would end with (0.62.0). */
  private heart(exp: number) { const d = this.d, [m, S] = d.tb!; return this.w.model().end?.(S, exp, d.day, m)?.F ?? S; }
  /** Which contracts trade, how fast, and how deep their books are. Everything comes from `tb`, so a market that was saved goes on with the same list.
   *  Only what moves the market on may renew it: whoever just looks at a book (`look`) changes nothing. */
  private table(look = false) {
    const d = this.d, m = Math.min(374, Math.floor(d.bt / 300)), now = this.w.spot(), b = d.tb, old = !b || (!look && (m >= b[0] + 3 || Math.abs(now - b[1]) > 12 || (m === 374 && b[0] !== 374))); if (!old && this.list.length) return; if (old) d.tb = [m, now, this.w.iv()];
    const [m0, , iv] = d.tb!, at = d.day * 2 + (m0 === 374 ? 1 : 0), step = d.want * 1e7 / this.lot / 7500; if (this.exps.at !== at) this.exps = { at, e: this.w.expiries(m0) };      // step: points × lots of all options in 3 seconds
    this.list = []; this.sum = []; this.lines.clear(); this.part.clear(); let weeks = 0, months = 0, all = 0, n = 0;
    for (const e of this.exps.e) {
      const T = this.T(e.d); if (T <= 0) continue; const S = this.heart(e.d), part = n++ === 0 ? NEAREST : (e.monthly ? MONTHS[months++] : WEEKS[weeks++]) ?? 0.005, wide = this.wide(e.d), by = part > 0.1 ? 50 : part > 0.05 ? 100 : 500, far = Math.ceil(S * wide * (n > 1 ? 2 : 2.7) / by) * by, mid = Math.round(S / by) * by, L: [OptInst, number, number][] = []; let sum = 0;
      for (let K = mid - far; K <= mid + far; K += by) { const vol = skewIv(iv, K, S, e.d, d.day, m0, this.w.model()); for (const type of ['CE', 'PE'] as const) { const i: OptInst = { type, K, exp: e.d }, s = this.share(i, S, wide); if (s < 0.02) continue; const p = Math.max(0.05, bsFull(S, K, T, vol, type).p) * s; sum += p; L.push([i, s, p]); } }
      const per = step * part / Math.max(1e-6, sum); this.part.set(e.d, per);      // lots in 3 seconds of a contract with share 1
      for (const [i, s, p] of L) if (p / sum * part > 0.0006) { const x = this.make(i, s * per); all += p / sum * part; this.list.push(x); this.sum.push(all); }
    }
  }
  private make(i: OptInst, L: number): Line { const k = keyOf(i), x: Line = { i, k, L, unit: Math.max(1, L * 1.6) }; this.lines.set(k, x); return x; }
  private line(i: OptInst, look = false): Line { this.table(look); return this.lines.get(keyOf(i)) ?? this.make(i, (this.part.get(i.exp) ?? 0) * this.share(i, this.heart(i.exp), this.wide(i.exp))); }
  /** Who waits on the asks (n = 0) or on the bids (1) of a contract, as parts of it: whoever holds more than he wants offers more, and bids less. */
  private waits(x: Line, n: 0 | 1): number[] {
    const h = this.d.c[x.k], W = this.W, L = Math.max(0.5, x.L); W[0] = 1; for (let g = 1; g < 5; g++) { this.aim(g, x.i); const over = ((h ? h[1 + g] : 0) / L - this.to) / this.far, w = WAITS[g][n] * clamp(1 + (n ? -over : over), 0.1, 1.8); W[g] = w; W[0] -= w; } return W;
  }
  private W = [1, 0, 0, 0, 0]; private to = 0; private far = 1;
  /** NIFTY's way over the last minutes, −1 to 1. */
  private get mood() { const m = this.d.mem; return m.length ? clamp((this.w.spot() - m[0]) / 25, -1, 1) : 0; }
  /** What a desk wants to hold of a contract (`to`) and how far it lets that go (`far`), both in 3-second portions of its trading. */
  private aim(g: number, i: OptInst) {
    const up = i.type === 'CE' ? 1 : -1;
    if (g === 3) { const late = this.d.bt > LATE; this.to = late ? 0 : 2 * this.mood * up; this.far = late ? 2 : 6; } else if (g === 4) { this.to = 3 + 2 * this.mood * up; this.far = 9; } else if (g === 1) { this.to = -5; this.far = 9; } else if (g === 2) { this.to = up < 0 ? 3 : -2; this.far = 8; } else { this.to = 0; this.far = 6; }
  }

  // ---------------------------------------------------------------- the book of a contract
  /** The beat of the day that it is now. */
  private get beat() { return this.d.bt + this.ahead; }
  /** The lots at one price of the book, the l-th one from the best, as it stands without the last trades. */
  private at(x: Line, s: Side, p: number, l: number, b: number) { const c = x.i.K * 7 + (x.i.type === 'CE' ? 3 : 0), n = p * 2 + (s > 0 ? 1 : 0) + c; return Math.max(1, Math.round(x.unit * SHAPE[l] * uneven(n, Math.floor(b / 300)) * breath(n, l, s, b + c))); }
  private gone(k: string, s: Side) { const e = this.d.eat[k]; return e ? Math.floor(e[s > 0 ? 0 : 1] * Math.pow(0.5, this.beat - e[2])) : 0; }
  /** The best prices of both sides with their lots: [price, lots]. What was just taken is missing until the market makers are back. */
  depth(i: OptInst, n = 20): { b: [number, number][]; a: [number, number][] } {
    const q = this.w.quote(i); if (q.expired || !this.d.tb) return { b: [], a: [] }; const x = this.line(i, true), t = this.beat;
    const f = (s: Side) => { let left = this.gone(x.k, s); const best = tick(s > 0 ? q.ask : q.bid), out: [number, number][] = []; for (let l = 0; l < OPT_LEVELS && out.length < n; l++) { const p = best + s * l; if (p < 1) break; const there = this.at(x, s, p, l, t), e = Math.min(left, there); left -= e; if (there > e) out.push([p / 20, there - e]); } return out; };
    return { b: f(-1), a: f(1) };
  }
  /** Lots that can be bought (s = 1) or sold (s = −1) at once within n prices, and up to the price `lim`. */
  lotsTo(i: OptInst, s: Side, n: number, lim?: number): number { let sum = 0; for (const [p, x] of this.depth(i, n)[s > 0 ? 'a' : 'b']) { if (lim != null && (s > 0 ? p > lim + 1e-9 : p < lim - 1e-9)) break; sum += x; } return sum; }
  /** The average price of so many lots now, without trading; null when the book is too small. */
  estimate(i: OptInst, s: Side, lots: number): number | null { let left = lots, val = 0; for (const [p, x] of this.depth(i, OPT_LEVELS)[s > 0 ? 'a' : 'b']) { const f = Math.min(left, x); val += f * p; left -= f; if (left <= 0) return val / lots; } return null; }

  // ---------------------------------------------------------------- trades
  /** `who` takes up to `lots` from the book: best price first, within n prices and up to `lim`. The lots come from everybody who waits there, only not
   *  from himself. Returns what he got and its value (points × lots). */
  take(who: string, i: OptInst, s: Side, lots: number, n = OPT_LEVELS, lim?: number): { f: number; val: number } {
    const q = this.w.quote(i); if (q.expired || !(lots > 0)) return { f: 0, val: 0 }; return this.walk(who, DESKS.indexOf(who as Desk), this.line(i), q, s, lots, n, lim);
  }
  private walk(who: string, me: number, x: Line, q: OptQuote, s: Side, lots: number, n: number, lim?: number): { f: number; val: number } {
    const d = this.d, W = this.waits(x, s > 0 ? 0 : 1), free = me < 0 ? 1 : 1 - W[me], best = tick(s > 0 ? q.ask : q.bid), end = lim == null ? 0 : tick(lim), t = this.beat, was = this.gone(x.k, s); let left = lots, val = 0, off = was, seen = 0;
    for (let l = 0; l < OPT_LEVELS && left > 0 && seen < n; l++) {
      const p = best + s * l; if (p < 1 || (lim != null && (s > 0 ? p > end : p < end))) break; let there = this.at(x, s, p, l, t); if (off > 0) { const e = Math.min(off, there); off -= e; there -= e; if (!there) continue; }
      seen++; const f = Math.min(left, Math.floor(there * free)); left -= f; val += f * p;
    }
    const f = lots - left; if (!f) return { f: 0, val: 0 };
    // the lots come from everybody who waited there, each at the average price of the order; the market makers have the odd ones
    const R = d.c[x.k] ?? (d.c[x.k] = [0, 0, 0, 0, 0, 0]), main = me === 0 ? 1 : 0; let rest = f, money = val; R[0] += f; d.lots += f; d.val += val;
    for (let g = 1; g < 5; g++) if (g !== me && g !== main) { const y = Math.floor(f * W[g] / free); if (y > 0) { const v = Math.round(val * y / f); rest -= y; money -= v; this.deal(g, x.k, R, who, s, y, v); } }
    if (rest > 0) this.deal(main, x.k, R, who, s, rest, money); if (me >= 0) { R[1 + me] += s * f; d.cash[DESKS[me]] -= s * val; }
    const o = this.gone(x.k, -s as Side); d.eat[x.k] = s > 0 ? [was + f, o, t] : [o, was + f, t]; return { f, val: val / 20 };
  }
  /** y lots for v (ticks × lots) between desk g and the taker. */
  private deal(g: number, k: string, R: number[], who: string, s: Side, y: number, v: number) { R[1 + g] -= s * y; this.d.cash[DESKS[g]] += s * v; if (this.tap) this.tap(s > 0 ? who : DESKS[g], s > 0 ? DESKS[g] : who, k, y, v); }
  /** A desk takes over a position at a price that was not traded in the book (the end of a competition, somebody who leaves after the close). */
  hand(g: Desk, i: OptInst, s: Side, lots: number, px: number) { const k = keyOf(i), R = this.d.c[k] ?? (this.d.c[k] = [0, 0, 0, 0, 0, 0]); R[1 + DESKS.indexOf(g)] += s * lots; this.d.cash[g] -= s * lots * px * 20; }
  /** One order of one of the groups, worth about v (ticks × lots). */
  private order(v: number, most: number) {
    const d = this.d, u = this.rnd(), g = TAKES.find(x => u < x[1])![0], at = this.rnd() * this.sum[this.sum.length - 1]; if (g === 3 && d.bt > LATE) return this.close(at);
    let lo = 0, hi = this.sum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (this.sum[m] < at) lo = m + 1; else hi = m; }
    const x = this.list[lo], h = (d.c[x.k]?.[1 + g] ?? 0) / x.L; this.aim(g, x.i); const s: Side = this.rnd() < clamp(0.5 + 0.5 * (this.to - h) / this.far, 0.06, 0.94) ? 1 : -1, q = this.w.quote(x.i); if (q.expired) return;
    this.walk(DESKS[g], g, x, q, s, Math.min(Math.max(1, Math.round(v / tick(q.mid))), Math.ceil(x.L * most) + 2), Math.ceil(most * 1.3));
  }
  /** Before the close the intraday traders give back what they still hold. */
  private close(at: number) {
    let n = 0; for (const k in this.d.c) if (this.d.c[k][4]) n++; if (!n) return; let j = Math.floor(at / this.sum[this.sum.length - 1] * n) % n, key = ''; for (const k in this.d.c) if (this.d.c[k][4] && j-- === 0) { key = k; break; }
    const h = this.d.c[key][4], i = open(key), q = this.w.quote(i); if (q.expired) return; const x = this.line(i); this.walk('nz', 3, x, q, -Math.sign(h) as Side, Math.min(Math.abs(h), Math.ceil(x.L * 8) + 5), 8);
  }

  // ---------------------------------------------------------------- time
  /** A new market day: the counts start again, positions stay. from: the beat it is now, when the options begin to trade in the middle of a day. */
  begin(day: number, from = 0) { const d = this.d; d.day = day; d.bt = d.from = from; d.lots = d.val = d.base = 0; d.eat = {}; d.mem = []; d.tb = null; for (const k of Object.keys(d.c)) { const r = d.c[k]; r[0] = 0; if (!(r[1] || r[2] || r[3] || r[4] || r[5])) delete d.c[k]; } d.busy = clamp(Math.exp(this.randn() * 0.1) * (this.w.expiries(0)[0]?.d === day ? 1.08 : 1), 0.82, 1.22); this.table(); }
  /** Another size of the market, from this moment on. */
  resize(want: number) { const d = this.d; if (want === d.want) return; d.want = want; d.from = d.bt; d.base = d.val; if (d.tb) { d.tb = null; this.table(); } }
  /** `beats` more of the day, with `n` orders of the groups in them. */
  run(beats: number, n: number) {
    const d = this.d, all = d.want * 1e7 / this.lot * 20 * d.busy, most = 6 * Math.max(1, beats / n);      // fewer orders: each may be larger
    for (let j = 1; j <= n; j++) {
      const was = d.bt; d.bt += Math.round(beats * j / n) - Math.round(beats * (j - 1) / n); if (!was || Math.floor(d.bt / 300) !== Math.floor(was / 300)) { if (d.mem.length > 6) d.mem.shift(); d.mem.push(this.w.spot()); } this.table();
      const due = all * (doneBy(d.bt) - doneBy(d.from)) - (d.val - d.base); if (due > 0) this.order(due * Math.exp(this.randn() * 0.7 - 0.1), most);
    }
    if (d.bt % 40 < beats) for (const k in d.eat) if (d.bt - d.eat[k][2] > 40) delete d.eat[k];      // half of it is back with every beat
  }
  /** Whoever looks now comes a moment after the last trades: the market makers have filled every book again. */
  full() { this.d.eat = {}; }
  /** An expiry is over: everybody gets or pays what the options are worth at S, NIFTY's last price or the average it is settled at. */
  expire(exp: number, S: number) { for (const k of Object.keys(this.d.c)) { const i = open(k); if (i.exp !== exp) continue; const v = Math.round(Math.max(0, i.type === 'CE' ? S - i.K : i.K - S) * 20), r = this.d.c[k]; DESKS.forEach((g, n) => { this.d.cash[g] += r[1 + n] * v; }); delete this.d.c[k]; } }

  // ---------------------------------------------------------------- what the others want to know
  /** Traded today: lots and premium in ₹ crore. */
  get today() { return { lots: this.d.lots, crore: this.d.val / 20 * this.lot / 1e7 }; }
  /** Lots of one contract today. */
  lotsOf(i: OptInst) { return this.d.c[keyOf(i)]?.[0] ?? 0; }
  /** What the options have brought each desk, in ₹, with its positions at the price now. */
  worth(): Record<Desk, number> {
    const v = [0, 0, 0, 0, 0], out = {} as Record<Desk, number>; for (const k in this.d.c) { const r = this.d.c[k]; if (r[1] || r[2] || r[3] || r[4] || r[5]) { const i = open(k), p = this.w.last ? this.w.last(i) : this.w.quote(i).ltp; for (let g = 0; g < 5; g++) v[g] += r[1 + g] * p; } }
    DESKS.forEach((g, n) => { out[g] = (v[n] + this.d.cash[g] / 20) * this.lot; }); return out;
  }
  /** Expiries of which anything is still held. */
  held(): number[] { const e = new Set<number>(); for (const k in this.d.c) e.add(open(k).exp); return [...e]; }
  /** Lots traded today by contract, for one expiry: "24000|CE" → lots. */
  chain(exp: number): Record<string, number> { const out: Record<string, number> = {}, at = exp + '|'; for (const k in this.d.c) if (k.startsWith(at) && this.d.c[k][0]) out[k.slice(at.length)] = this.d.c[k][0]; return out; }
  /** Open positions of a desk. */
  positions(g: Desk): { i: OptInst; lots: number }[] { const n = 1 + DESKS.indexOf(g), out: { i: OptInst; lots: number }[] = []; for (const k in this.d.c) if (this.d.c[k][n]) out.push({ i: open(k), lots: this.d.c[k][n] }); return out; }
}
