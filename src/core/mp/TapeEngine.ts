// Multiplayer (0.21.0): a stand-in for the simulator engine that plays the gatekeeper's tape instead of running bots.
// The market (market.ts), the chart, the option chain and the patches use it exactly like the real engine: it has the
// same candles, step counter, last price and per-step high/low. It only moves when steps have arrived.
import type { Candle, SimState } from '../sim/engine';
import { SMART_DEFAULTS } from '../sim/lab';
import { DAY, SPC, decodeSteps } from './tape';
import { openFoot, openHeat, type Heat } from '../arena/flow';

/** What the tape has to know of its market (0.44.0): the minutes of a full session and of each day, when it opens, and what one lot on the tape is in the volume
 *  (NAS100: a tenth of a contract). A day that closes early is shorter here too: step numbers go on with the next day's first one. */
export interface TapeMarket { DAY: number; open: number; len(day: number): number; size: number }
const NIFTY: TapeMarket = { DAY, open: 555, len: () => DAY, size: 1 };
interface Queued { day: number; inDay: number; last: number; hi: number; lo: number; v: number }

const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const emptyCandle = (t: number, m: number, day: number, o: number, time: string): Candle =>
  ({ t, m, day, time, o, h: o, l: o, c: o, v: 0, buyV: 0, sellV: 0, fp: null as unknown as Candle['fp'], agg: {}, pas: {}, stopV: 0, ev: [] });      // who bought and who sold is not on the tape: no delta, instead of a delta of 0 (0.30.0)

/* eslint-disable @typescript-eslint/no-explicit-any */
export class TapeEngine {
  SPC = SPC; dayLen: number;
  /** Steps played since the first competition day (day k starts at k × 7,500; NAS100: k × 7,800). */
  step = 0;
  /** The number of the next step that has not arrived yet. */
  private end = 0;
  last: number; prevClose: number; fair: number; hiStep: number; loStep: number;
  candles: Candle[] = []; cur: Candle | null = null;
  // what the market and the side panels read from a real engine: present, but empty (no bots, no order book here)
  log: any[] = []; prints: any[] = []; stops: any[] = []; rtPos: any[] = [];
  bids = new Map(); asks = new Map(); bidPx: number[] = []; askPx: number[] = []; byId = new Map(); nid = 1;
  P: any = { mm: { q: 0, c: 0 }, hf: { q: 0, c: 0 }, rt: { q: 0, c: 0 }, nz: { q: 0, c: 0 }, you: { q: 0, c: 0 }, bp: { q: 0, c: 0 } };
  volEW = 0; liq = 1; liqLow = false; iv = 0.12; hf: any = { st: 'idle', until: 0 }; dayN = 0; day0: any = {};
  ctl: any = { ...SMART_DEFAULTS }; ended = false; hfPnl0 = 0; flow = 0; pending = null; you = { avg: 0, real: 0 };
  /** Competitions with a live market (0.30.0): see SimState. */
  ivx = 0; touch: [number, number] | null = null; vs: [number, number, number, number, number] | null = null;
  private queue: Queued[] = [];
  /** The price after the last step that has arrived (played or not): where the next tape text continues from. */
  private tail: number;
  fn: any;

  constructor(startPrice: number, private X: TapeMarket = NIFTY) {
    this.dayLen = X.DAY; const clockOf = (t: number) => { const c = this.candles[t]; return hhmm(X.open + (c ? c.m : t % X.DAY)); };
    this.last = this.prevClose = this.fair = this.hiStep = this.loStep = this.tail = startPrice;
    const none = () => null;
    this.fn = {
      toClose: () => { const D = X.DAY * SPC, k = Math.floor(this.step / D); return X.len(k) * SPC - this.step % D; },
      step: () => this.playOne(), market: () => 0, limit: none, addStop: () => 0, cancel: none, cancelStop: none, cancelWhere: none,
      bestBid: () => this.last, bestAsk: () => this.last, pnl: () => 0, clock: clockOf,
      bs: () => ({ p: 0, d: 0, g: 0, th: 0 }), fmt: (p: number) => p.toFixed(2), clusters: none, hfLevels: () => [],
      cmd: () => 'The Multiplayer market is the same for everyone: it cannot be changed from here.'
    };
  }

  private starts: number[] = [0];
  /** The place of a day's first candle in the list. */
  private first(day: number): number { while (this.starts.length <= day) { const k = this.starts.length - 1; this.starts.push(this.starts[k] + this.X.len(k)); } return this.starts[day]; }
  /** The step after this one: after the last of a day the first of the next. */
  private after(step: number) { const D = this.X.DAY * SPC, n = step + 1, day = Math.floor(step / D); return n - day * D >= this.X.len(day) * SPC ? (day + 1) * D : n; }
  /** Lots on the tape as this market's volume counts them. */
  private vol(x: number) { return this.X.size === 1 ? x : Math.round(x * this.X.size * 1e4) / 1e4; }
  private more(v: number, x: number) { return this.X.size === 1 ? v + x : Math.round((v + this.vol(x)) * 1e4) / 1e4; }
  private minute(day: number, m: number, o: number) { const c = emptyCandle(this.candles.length, m, day, o, hhmm(this.X.open + m)); this.candles.push(c); this.cur = c; return c; }

  /** Completed minutes of day k (from minute 0, or after the minutes already here). */
  addBars(day: number, bars: number[][]) {
    this.flushQueue(); const a = this.first(day), n = this.X.len(day), D = this.X.DAY * SPC;
    for (const b of bars) {
      // [device: the servers never go back
      if (this.early) { this.again(day, b); continue; }
      // device]
      const m = this.candles.length - a;
      if (m < 0 || m >= n) throw new Error('tape out of order');
      if (m === 0) { this.prevClose = this.last; this.dayN = day; }
      const c = this.minute(day, m, b[0]);
      c.h = b[1]; c.l = b[2]; c.c = b[3]; c.v = this.vol(b[4]);
      this.last = this.tail = this.hiStep = this.loStep = this.fair = b[3];
      this.step = this.end = m + 1 >= n ? (day + 1) * D : day * D + (m + 1) * SPC;
    }
  }
  // [device: a screen that missed something (0.66.2)
  /** Back to the beginning of the minute in progress, so that a whole picture of the market can go on from there: this screen missed something. The candle of that minute stays in its place, empty,
   *  because the chart has it too. Gives the day that is not complete here, how many of its minutes are, and where that candle stands in the list. */
  rewind(): { day: number; minutes: number; at: number } {
    const D = this.X.DAY * SPC, day = Math.floor(this.step / D), inDay = this.step % D, minutes = Math.floor(inDay / SPC), open = this.early || inDay % SPC > 0, before = this.candles[this.candles.length - (open ? 2 : 1)];
    this.queue = []; this.half = 0; this.early = open; this.step = this.end = day * D + minutes * SPC; this.last = this.fair = this.tail = this.hiStep = this.loStep = before ? before.c : this.prevClose;      // before the first minute of all that is the price it began with
    if (open) { const c = this.cur!; c.h = c.l = c.c = c.o; c.v = c.buyV = c.sellV = 0; c.fp = null as unknown as Candle['fp']; (c as { ht?: Heat | null }).ht = null; } return { day, minutes, at: this.candles.length - (open ? 1 : 0) };
  }
  /** The first minute after that: it is worked out like every other one, and its candle keeps its place. */
  private again(day: number, b: number[]) { const c = this.candles.pop()!; this.early = false; this.addBars(day, [b]); Object.assign(c, this.cur); this.cur = this.candles[this.candles.length - 1] = c; }
  // device]
  /** Steps of day k from step `from` of that day (`open`: the day's first price, used when from = 0). */
  addSteps(day: number, from: number, open: number, text: string) {
    const have = this.end, at = day * this.X.DAY * SPC + from;
    if (at !== have) throw new Error(`tape gap: have ${have}, got ${at}`);
    if (from === 0) this.openOf.set(day, open);
    const s = decodeSteps(from === 0 ? open : this.tail, text);
    for (let i = 0; i < s.last.length; i++) this.queue.push({ day, inDay: from + i, last: s.last[i], hi: s.hi[i], lo: s.lo[i], v: s.v[i] }), this.end = this.after(this.end);
    if (s.last.length) this.tail = s.last[s.last.length - 1];
    return s.last.length;
  }
  /** Steps that have arrived and not been played yet. */
  get waiting() { return this.queue.length; }
  /** The day and step the next text must start at. */
  get next() { const D = this.X.DAY * SPC; return { day: Math.floor(this.end / D), step: this.end % D }; }

  /** The step in progress (0.36.0) as [price, high, low, lots]: its price is shown at once, the whole step takes its place when it has arrived.
   *  In the first three seconds of a minute its candle is made here; only the first step of a day waits (its opening price comes with it). */
  setPart(p: number[] | null) {
    const D = this.X.DAY * SPC; if (!this.cur || !p || this.queue.length || this.step % D === 0) return;
    if (this.step % SPC === 0 && !this.early) { this.minute(Math.floor(this.step / D), (this.step % D) / SPC, this.last); this.early = true; }
    const c = this.cur;
    c.v = this.more(c.v, p[3] - this.half); this.half = p[3]; this.last = this.fair = c.c = p[0]; this.hiStep = p[1]; this.loStep = p[2]; c.h = Math.max(c.h, p[1]); c.l = Math.min(c.l, p[2]);
  }
  private half = 0;
  /** Order flow and the book of single minutes (0.36.0), kept until their candle is there. Minutes are counted as the server does: day × minutes of a full
   *  session + the minute of the day. Gives back the first one that has changed. */
  setFlow(at: number, foot: string, heat: string) { this.flows.set(at, [foot, heat]); }
  applyFlow(): number | null {
    let first: number | null = null; const place = (at: number) => this.first(Math.floor(at / this.X.DAY)) + at % this.X.DAY;
    for (const [at, [f, h]] of this.flows) { const i = place(at), c = this.candles[i]; if (!c || (i === this.candles.length - 1 && !this.flowNow)) continue; this.put(c, f); (c as { ht?: Heat | null }).ht = h ? this.heat(openHeat(h)) : null; this.flows.delete(at); first = Math.min(first ?? at, at); }
    const n = this.flowNow; if (n && place(n.at) === this.candles.length - 1 && this.cur) { this.put(this.cur, n.foot); (this.cur as { ht?: Heat | null }).ht = this.book; first = Math.min(first ?? n.at, n.at); } return first;
  }
  /** The minute in progress, and the book at this moment. */
  flowNow: { at: number; foot: string } | null = null; book: Heat | null = null;
  private flows = new Map<number, [string, string]>();
  /** The volume of a candle is exact; what was traded at single prices is written in whole contracts. */
  private put(c: Candle, foot: string) { if (!foot) return; const f = openFoot(foot), whole = (x: number) => (this.X.size === 1 ? x : Math.round(x * this.X.size)); let b = 0, s = 0; for (const k in f) { b += f[k][0]; s += f[k][1]; if (this.X.size !== 1) f[k] = [whole(f[k][0]), whole(f[k][1])]; } c.fp = f as unknown as Candle['fp']; c.buyV = whole(b); c.sellV = whole(s); }
  /** The book in lots of this market. */
  heat(h: Heat | null): Heat | null { if (h && this.X.size !== 1) h.q = Array.from(h.q, x => Math.round(x * this.X.size)); return h; }
  /** The minute in progress has its candle already, before its first step has arrived. */
  early = false;
  private playOne() {
    const q = this.queue.shift();
    if (!q) return; if (this.half && this.cur) { this.cur.v = this.more(this.cur.v, -this.half); this.half = 0; }
    if (q.inDay % SPC === 0) {
      if (q.inDay === 0) { this.prevClose = this.last; this.dayN = q.day; }
      const o = q.inDay === 0 ? (this.openOf.get(q.day) ?? q.last) : this.last;
      if (!this.early) this.minute(q.day, q.inDay / SPC, o);
    }
    this.early = false;
    const c = this.cur!;
    this.hiStep = q.hi; this.loStep = q.lo; this.last = this.fair = q.last;
    c.h = Math.max(c.h, q.hi); c.l = Math.min(c.l, q.lo); c.c = q.last; c.v = this.more(c.v, q.v);
    this.step = this.after(this.step);
  }
  /** Each day's first price (after the overnight gap): the first candle opens there. */
  private openOf = new Map<number, number>();
  private flushQueue() { while (this.queue.length) this.playOne(); }
}

/** The engine type the market accepts (the real one, or this stand-in). */
export type EngineLike = SimState | TapeEngine;
