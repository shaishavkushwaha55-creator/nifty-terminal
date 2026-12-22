// Multiplayer (0.21.0): a stand-in for the simulator engine that plays the gatekeeper's tape instead of running bots.
// The market (market.ts), the chart, the option chain and the patches use it exactly like the real engine: it has the
// same candles, step counter, last price and per-step high/low. It only moves when steps have arrived.
import type { Candle, SimState } from '../sim/engine';
import { SMART_DEFAULTS } from '../sim/lab';
import { DAY, DAY_STEPS, SPC, decodeSteps } from './tape';
import { openFoot, openHeat, type Heat } from '../arena/flow';

interface Queued { day: number; inDay: number; last: number; hi: number; lo: number; v: number }

const clockOf = (t: number) => { const m = 555 + (t % DAY); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const emptyCandle = (t: number, day: number, o: number): Candle =>
  ({ t, m: t % DAY, day, time: clockOf(t), o, h: o, l: o, c: o, v: 0, buyV: 0, sellV: 0, fp: null as unknown as Candle['fp'], agg: {}, pas: {}, stopV: 0, ev: [] });      // who bought and who sold is not on the tape: no delta, instead of a delta of 0 (0.30.0)

/* eslint-disable @typescript-eslint/no-explicit-any */
export class TapeEngine {
  SPC = SPC; dayLen = DAY;
  /** Steps played since the first competition day (day k starts at k × 7,500). */
  step = 0;
  last: number; prevClose: number; fair: number; hiStep: number; loStep: number;
  candles: Candle[] = []; cur: Candle | null = null;
  // what the market and the side panels read from a real engine: present, but empty (no bots, no order book here)
  log: any[] = []; prints: any[] = []; stops: any[] = []; rtPos: any[] = [];
  bids = new Map(); asks = new Map(); bidPx: number[] = []; askPx: number[] = []; byId = new Map(); nid = 1;
  P: any = { mm: { q: 0, c: 0 }, hf: { q: 0, c: 0 }, rt: { q: 0, c: 0 }, nz: { q: 0, c: 0 }, you: { q: 0, c: 0 }, bp: { q: 0, c: 0 } };
  volEW = 0; liq = 1; liqLow = false; iv = 0.12; hf: any = { st: 'idle', until: 0 }; dayN = 0; day0: any = {};
  ctl: any = { ...SMART_DEFAULTS }; ended = false; hfPnl0 = 0; flow = 0; pending = null; you = { avg: 0, real: 0 };
  /** Competitions with a live market (0.30.0): see SimState. */
  ivx = 0; touch: [number, number] | null = null;
  private queue: Queued[] = [];
  /** The price after the last step that has arrived (played or not): where the next tape text continues from. */
  private tail: number;
  fn: any;

  constructor(startPrice: number) {
    this.last = this.prevClose = this.fair = this.hiStep = this.loStep = this.tail = startPrice;
    const none = () => null;
    this.fn = {
      step: () => this.playOne(), market: () => 0, limit: none, addStop: () => 0, cancel: none, cancelStop: none, cancelWhere: none,
      bestBid: () => this.last, bestAsk: () => this.last, pnl: () => 0, clock: clockOf,
      bs: () => ({ p: 0, d: 0, g: 0, th: 0 }), fmt: (p: number) => p.toFixed(2), clusters: none, hfLevels: () => [],
      cmd: () => 'The Multiplayer market is the same for everyone: it cannot be changed from here.'
    };
  }

  /** Completed minutes of day k (from minute 0, or after the minutes already here). */
  addBars(day: number, bars: number[][]) {
    this.flushQueue();
    for (const b of bars) {
      const t = this.candles.length;
      if (t < day * DAY || t >= (day + 1) * DAY) throw new Error('tape out of order');
      if (t % DAY === 0) { this.prevClose = this.last; this.dayN = day; }
      const c = emptyCandle(this.candles.length, day, b[0]);
      c.h = b[1]; c.l = b[2]; c.c = b[3]; c.v = b[4];
      this.candles.push(c); this.cur = c;
      this.last = this.tail = this.hiStep = this.loStep = this.fair = b[3];
      this.step = (this.candles.length) * SPC;
    }
  }
  /** Steps of day k from step `from` of that day (`open`: the day's first price, used when from = 0). */
  addSteps(day: number, from: number, open: number, text: string) {
    const have = this.step + this.queue.length, at = day * DAY_STEPS + from;
    if (at !== have) throw new Error(`tape gap: have ${have}, got ${at}`);
    if (from === 0) this.openOf.set(day, open);
    const s = decodeSteps(from === 0 ? open : this.tail, text);
    for (let i = 0; i < s.last.length; i++) this.queue.push({ day, inDay: from + i, last: s.last[i], hi: s.hi[i], lo: s.lo[i], v: s.v[i] });
    if (s.last.length) this.tail = s.last[s.last.length - 1];
    return s.last.length;
  }
  /** Steps that have arrived and not been played yet. */
  get waiting() { return this.queue.length; }
  /** The day and step the next text must start at. */
  get next() { const at = this.step + this.queue.length; return { day: Math.floor(at / DAY_STEPS), step: at % DAY_STEPS }; }

  /** The step in progress (0.36.0) as [price, high, low, lots]: its price is shown at once, the whole step takes its place when it has arrived.
   *  In the first three seconds of a minute its candle is made here; only the first step of a day waits (its opening price comes with it). */
  setPart(p: number[] | null) {
    if (!this.cur || !p || this.queue.length || this.step % DAY_STEPS === 0) return;
    if (this.step % SPC === 0 && !this.early) { this.cur = emptyCandle(this.candles.length, Math.floor(this.step / DAY_STEPS), this.last); this.candles.push(this.cur); this.early = true; }
    const c = this.cur;
    c.v += p[3] - this.half; this.half = p[3]; this.last = this.fair = c.c = p[0]; this.hiStep = p[1]; this.loStep = p[2]; c.h = Math.max(c.h, p[1]); c.l = Math.min(c.l, p[2]);
  }
  private half = 0;
  /** Order flow and the book of single minutes (0.36.0), kept until their candle is there. Gives back the first minute that has changed. */
  setFlow(at: number, foot: string, heat: string) { this.flows.set(at, [foot, heat]); }
  applyFlow(): number | null {
    let first: number | null = null;
    for (const [i, [f, h]] of this.flows) { const c = this.candles[i]; if (!c || (i === this.candles.length - 1 && !this.flowNow)) continue; this.put(c, f); (c as { ht?: Heat | null }).ht = h ? openHeat(h) : null; this.flows.delete(i); first = Math.min(first ?? i, i); }
    const n = this.flowNow; if (n && n.at === this.candles.length - 1 && this.cur) { this.put(this.cur, n.foot); (this.cur as { ht?: Heat | null }).ht = this.book; first = Math.min(first ?? n.at, n.at); } return first;
  }
  /** The minute in progress, and the book at this moment. */
  flowNow: { at: number; foot: string } | null = null; book: Heat | null = null;
  private flows = new Map<number, [string, string]>();
  private put(c: Candle, foot: string) { if (!foot) return; const f = openFoot(foot); let b = 0, s = 0; for (const k in f) { b += f[k][0]; s += f[k][1]; } c.fp = f as unknown as Candle['fp']; c.buyV = b; c.sellV = s; }
  /** The minute in progress has its candle already, before its first step has arrived. */
  early = false;
  private playOne() {
    const q = this.queue.shift();
    if (!q) return; if (this.half && this.cur) { this.cur.v -= this.half; this.half = 0; }
    if (q.inDay % SPC === 0) {
      if (q.inDay === 0) { this.prevClose = this.last; this.dayN = q.day; }
      const o = q.inDay === 0 ? (this.openOf.get(q.day) ?? q.last) : this.last;
      if (!this.early) { this.cur = emptyCandle(this.candles.length, q.day, o); this.candles.push(this.cur); }
    }
    this.early = false;
    const c = this.cur!;
    this.hiStep = q.hi; this.loStep = q.lo; this.last = this.fair = q.last;
    c.h = Math.max(c.h, q.hi); c.l = Math.min(c.l, q.lo); c.c = q.last; c.v += q.v;
    this.step++;
  }
  /** Each day's first price (after the overnight gap): the first candle opens there. */
  private openOf = new Map<number, number>();
  private flushQueue() { while (this.queue.length) this.playOne(); }
}

/** The engine type the market accepts (the real one, or this stand-in). */
export type EngineLike = SimState | TapeEngine;
