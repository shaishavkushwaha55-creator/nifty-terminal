// NIFTY SIM engine: TypeScript port of v2's engine.js (Phase 1, 20 Dec 2026).
// With ctl.smart off (the default) every calculation and rnd() call runs in v2's order, so one seed gives the
// same market as v2 (tests/engine.parity.test.ts; only the event messages are now in English).
// ctl.smart (Release 3) adds the Big Player bot, realistic event frequencies and the Market Lab commands.

/** mm market maker, hf hedge fund / shark, rt retail, nz intraday traders, you the user, bp Big Player (institution, smart mode), hg hedgers and investors
 *  whose orders wait in the book (since the market has the size of the real one, 0.42.0) */
export type Owner = 'mm' | 'hf' | 'rt' | 'nz' | 'you' | 'bp' | 'hg';
export type Side = 1 | -1;
export type OwnerMap = Partial<Record<Owner, number>>;

import { HEAT_REACH, type Heat } from '../arena/flow';
import { TAIL } from './pricing';

export interface Candle {
  t: number; m: number; day: number; time: string;
  o: number; h: number; l: number; c: number; v: number;
  buyV: number; sellV: number;
  fp: Record<number, [number, number]>;
  agg: OwnerMap; pas: OwnerMap; stopV: number; ev: string[];
  d?: number; g?: number; hist?: boolean;
  /** The book of the minute, for the heatmap (0.36.0). */
  ht?: Heat | null;
  /** How much the market was set to move in this minute, when that was not the normal strength (0.46.0: option prices). */
  lv?: number;
}

export interface BookOrder { id: number; o: Owner; s: number; p: number; q: number; exp?: number; tag?: string }
export interface StopOrder { id: number; o: Owner; s: number; trig: number; q: number; kind?: string; cb?: (st: StopOrder) => void }
export interface Print { px: number; f: number; s: number; o: Owner; m: Owner; st: boolean; t: number; time: string }
export interface LogEntry { t: number; /** minute since the live market began: day × minutes of a full session + minute */ g: number; time: string; k: string; msg: string }
export interface RtPos { s: number; q: number; open: boolean; tp: number; exp: number; sl?: number }
export interface HFState {
  st: 'idle' | 'push' | 'absorb' | 'ice' | 'markup' | 'exit';
  until?: number; dir?: number; target?: number; spent?: number; budget?: number; pre?: boolean;
  px?: number; q0?: number; exitBy?: number; newsAt?: number;
}
export interface Controls {
  fomo: number; mm: number; hfAgg: number; vol: number; hfOn: boolean; drift?: number;
  /** Release 3 (all optional; off = v2 behaviour) */
  smart?: boolean;   // Big Player bot + realistic event frequencies
  bp?: number;       // Big Player intensity (0 = off, 1 = normal, 2 = double)
  news?: number;     // news frequency multiplier (0 = off, 1 = real-like)
  events?: number;   // flash-move frequency multiplier (0 = off, 1 = real-like)
  /** 0.42.0: ₹ crore that trade on an average day in futures and in options. With `fut` the market has a deep book, busy hours, and nobody trades with
   *  himself; a market saved before goes on as it was up to the step at which it was set. */
  fut?: number; opt?: number;
  /** 0.43.0, a market that counts contracts (NAS100): how many trade on an average day. It changes the size of the orders, never a price. */
  per?: number;
  /** 0.46.0, NIFTY: 2 = option prices like the real ones (pricing.ts). No bot looks at it: the candles stay the same. A market saved before gets it from the step on at
   *  which it is first opened with it. */
  iv?: 2;
  /** 0.52.0, NIFTY: 1 = the gap between an option's bid and ask is like the real one (pricing.ts: gapOf). From the step on at which a market is first opened with it. */
  spread?: 1;
}
export interface BPState { st: 'idle' | 'work'; until: number; dir?: number; total?: number; start?: number; end?: number; every?: number; next?: number; q0?: number; lastQ?: number; px0?: number }

export interface SimFns {
  step(): void;
  /** Steps until this session closes; right after a close: until the next one does (0.43.0). */
  toClose?(): number;
  market(owner: Owner, s: number, q: number): number;
  limit(owner: Owner, s: number, p: number, q: number, extra?: Partial<BookOrder> | null, postOnly?: boolean): number | null;
  addStop(owner: Owner, s: number, trig: number, q: number, extra?: Partial<StopOrder>): number;
  cancel(id: number): void;
  cancelStop(id: number): void;
  cancelWhere(fn: (o: BookOrder) => boolean): void;
  bestBid(): number | null;
  bestAsk(): number | null;
  pnl(o: Owner): number;
  clock(t: number): string;
  bs(Sp: number, K: number, T: number, iv: number, type: 'CE' | 'PE'): { p: number; d: number; g: number; th: number };
  fmt(p: number): string;
  clusters(range: number): { side: number; q: number; ext: number } | null;
  hfLevels(): { p: number; side: number; why: string; score?: number }[];
  cmd(name: string, a: number): string | null;
  // [device: kept.ts (0.66.0)
  /** What the engine knows beside this state: to be read when a day has closed, and put back when the market is opened again. brk: what a stop of a breakout trader does when it is hit. */
  inside?: { get(): number[]; set(v: number[]): void; brk(st: StopOrder): void };
  // device]
}

export interface SimState {
  SPC: number; dayLen: number; step: number; last: number; prevClose: number; fair: number;
  /** Highest and lowest traded price in the current step (0.15.1: paper NIFTY-level stops see every trade, not only the step's last). */
  hiStep: number; loStep: number;
  bids: Map<number, BookOrder[]>; asks: Map<number, BookOrder[]>; bidPx: number[]; askPx: number[]; byId: Map<number, BookOrder>;
  stops: StopOrder[]; nid: number; prints: Print[]; candles: Candle[]; cur: Candle | null; log: LogEntry[];
  P: Record<Owner, { q: number; c: number }>; volEW: number; liq: number; liqLow: boolean; liqT?: number; iv: number; hf: HFState;
  rtPos: RtPos[]; dayN: number; day0: Partial<OwnerMap>; ctl: Controls; ended: boolean; hfPnl0: number; flow: number;
  pending: { at: number; j: number } | null; you: { avg: number; real: number };
  /** The size of the deep market (0.42.0); absent or 0: the one before it. */
  deep?: number;
  /** The session is over, the next step opens the next one (0.43.0: some sessions are shorter than others). */
  over?: boolean;
  /** Contracts that one lot of the bots stands for, in a market that counts contracts. */
  unit?: number;
  bp?: BPState;
  /** A competition's live market (0.30.0): the option market maker's shift of volatility, and the best bid and ask in the book. */
  ivx?: number; touch?: [number, number] | null;
  /** … and what its server knows of the volatility (0.46.0; arena/prices.ts: VolNews). */
  vs?: [number, number, number, number, number] | null;
  fn: SimFns;
}

/** Lots a day in the deep NIFTY market at size 1, measured over 340 days (lab/walk.lab.ts). The usual ₹6,500 crore a day are USUAL times that. */
const DEEP_LOTS = 67_500, USUAL = 0.617;
/** Its market maker's ladder at size 1. */
const DEEP = [32, 41, 49, 53, 57, 58, 58, 58, 57, 55, 53, 50, 47, 44, 41, 37, 34, 31, 29, 28, 26, 24, 23, 21];
/** Lots the bots trade on an average full day in a market with its own hours, such as NAS100 (measured over 400 days, lab/walk.lab.ts): so many contracts stand
 *  for each of them that the day brings what the market's settings say. */
export const LOTS_A_DAY = 44_400;
/** What the engine has to know of a market (0.40.0): the minutes of a full session and of each live day, the opening, how the size of the bots' orders goes through
 *  the day (null: always the same), and how many contracts one lot of the bots is. vol, news, night: how much it moves in a minute, at news and from one session to the
 *  next, against NIFTY (nights: in parts of the price). */
export interface EngineMarket { DAY: number; open: number; /** the minute at which the index closes, when futures and options trade on after it (NIFTY since August 2026, 0.60.0) */ index?: number; len(day: number): number; busy: ((m: number, n: number) => number) | null; unit: number; word: string; vol?: number; news?: number; night?: number }
const NIFTY_DAY: EngineMarket = { DAY: 375, open: 555, len: () => 375, busy: null, unit: 1, word: 'lots' };
export function makeSim(seed: number, opts?: { start?: number; market?: EngineMarket }): SimState {
  opts = opts || {}; const X = opts.market ?? NIFTY_DAY, VOL = X.vol ?? 1, NEWS = X.news ?? 1; let U = X.unit, sold = 0, due = 0, shove = 0, B = 1, minute = 0, today = 1, hot = 0, size = 0, sized = -1;      // size: of the deep market (0: the one before 0.42.0), and the ₹ crore it was worked out for. shove: how far pushes and stops hold the price away from fair value just now (deep market). B: how busy this minute is: the shape of a day, this day against others, and news that came just now
  let rs = (seed >>> 0) || 1;
  const rnd = () => { rs |= 0; rs = rs + 0x6D2B79F5 | 0; let t = Math.imul(rs ^ rs >>> 15, 1 | rs); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const randn = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
  const OWN: Owner[] = ['mm', 'hf', 'rt', 'nz', 'you'];
  const zero = (): OwnerMap => (S.ctl.smart ? { mm: 0, hf: 0, rt: 0, nz: 0, you: 0, bp: 0 } : { mm: 0, hf: 0, rt: 0, nz: 0, you: 0 });
  const start = opts.start || 24000;
  const S = {
    SPC: 20, dayLen: X.DAY, step: 0, last: start, prevClose: start, fair: start, hiStep: start, loStep: start,
    bids: new Map(), asks: new Map(), bidPx: [], askPx: [], byId: new Map(),
    stops: [], nid: 1, prints: [], candles: [], cur: null, log: [],
    P: {}, volEW: 0.8, liq: 1, liqLow: false, iv: 0.12, hf: { st: 'idle', until: 160 },
    rtPos: [], dayN: 0, day0: {}, ctl: { fomo: 1, mm: 1, hfAgg: 1, vol: 1, hfOn: true }, ended: false, hfPnl0: 0, flow: 0, pending: null, you: { avg: 0, real: 0 }
  } as unknown as SimState;
  OWN.forEach(o => S.P[o] = { q: 0, c: 0 });
  const pnl = (o: Owner) => S.P[o].c + S.P[o].q * S.last;
  const hm = (m: number) => { m += X.open; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }, clock = (t: number) => hm(S.candles[t]?.m ?? t % X.DAY);
  /** The size of a bot's order in this minute; and a number of lots in words, as contracts where the market counts those. */
  const Z = (q: number) => (B === 1 ? q : Math.max(1, Math.round(q * B))), amount = (q: number) => (U === 1 ? `${q} lots` : `${Math.round(q * U).toLocaleString('en-IN')} ${X.word}`);
  const log = (k: string, msg: string) => { const t = S.cur ? S.cur.t : 0; S.log.unshift({ t, g: S.cur ? S.cur.day * X.DAY + S.cur.m : 0, time: clock(t), k, msg }); if (S.log.length > 160) S.log.pop(); if (S.cur) S.cur.ev.push(k); };

  function insPx(arr: number[], p: number, desc: boolean) { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (desc ? arr[m] > p : arr[m] < p) lo = m + 1; else hi = m; } if (arr[lo] !== p) arr.splice(lo, 0, p); }
  function rmPx(arr: number[], p: number) { const i = arr.indexOf(p); if (i >= 0) arr.splice(i, 1); }
  const bestBid = () => S.bidPx.length ? S.bidPx[0] : null;
  const bestAsk = () => S.askPx.length ? S.askPx[0] : null;

  function rest(o: BookOrder) {
    const book = o.s > 0 ? S.bids : S.asks;
    if (!book.has(o.p)) { book.set(o.p, []); insPx(o.s > 0 ? S.bidPx : S.askPx, o.p, o.s > 0); }
    book.get(o.p)!.push(o); S.byId.set(o.id, o);
  }
  function cancel(id: number) {
    const o = S.byId.get(id); if (!o) return;
    const book = o.s > 0 ? S.bids : S.asks, q = book.get(o.p);
    if (q) { const i = q.indexOf(o); if (i >= 0) q.splice(i, 1); if (!q.length) { book.delete(o.p); rmPx(o.s > 0 ? S.bidPx : S.askPx, o.p); } }
    S.byId.delete(id);
  }
  function cancelWhere(fn: (o: BookOrder) => boolean) { const ids: number[] = []; S.byId.forEach(o => { if (fn(o)) ids.push(o.id); }); ids.forEach(cancel); }

  function trade(px: number, f: number, s: number, taker: Owner, maker: Owner, fromStop: boolean) {
    S.last = px; const c = S.cur!;
    if (px > S.hiStep) S.hiStep = px; if (px < S.loStep) S.loStep = px;
    const n = U === 1 ? f : Math.max(1, Math.round(f * U)); sold += f; c.h = Math.max(c.h, px); c.l = Math.min(c.l, px); c.c = px; c.v += n;      // the size of this trade in lots or contracts
    const b = c.fp[px] || (c.fp[px] = [0, 0]); b[s > 0 ? 0 : 1] += n;
    c.agg[taker] = (c.agg[taker] || 0) + n; c.pas[maker] = (c.pas[maker] || 0) + n; if (fromStop) c.stopV += n;
    if (s > 0) c.buyV += n; else c.sellV += n;
    if (taker !== 'mm') S.flow += s * f * 0.1 / B;
    const buyer = s > 0 ? taker : maker, seller = s > 0 ? maker : taker;
    if (buyer === 'you' || seller === 'you') { if (buyer !== seller) youFill(buyer === 'you' ? 1 : -1, f, px); }
    S.P[buyer].q += f; S.P[buyer].c -= f * px; S.P[seller].q -= f; S.P[seller].c += f * px;
    const pr = S.prints[S.prints.length - 1];
    if (pr && pr.px === px && pr.s === s && pr.o === taker && pr.t === S.step && pr.st === fromStop) pr.f += n;
    else { S.prints.push({ px, f: n, s, o: taker, m: maker, st: fromStop, t: S.step, time: clock(c.t) }); if (S.prints.length > 60) S.prints.shift(); }
  }
  function youFill(d: number, f: number, px: number) {
    const Y = S.you, q = S.P.you.q;
    if (q === 0 || Math.sign(q) === d) { Y.avg = (Y.avg * Math.abs(q) + px * f) / (Math.abs(q) + f); }
    else { const close = Math.min(f, Math.abs(q)); Y.real += (px - Y.avg) * close * Math.sign(q); if (f > Math.abs(q)) Y.avg = px; }
  }
  function take(owner: Owner, s: number, q: number, lim: number | null, fromStop: boolean) {
    let rem = q; const book = s > 0 ? S.asks : S.bids, pxs = s > 0 ? S.askPx : S.bidPx;
    while (rem > 0 && pxs.length) {
      const px = pxs[0];
      if (lim != null && (s > 0 ? px > lim : px < lim)) break;
      const qu = book.get(px)!;
      while (rem > 0 && qu.length) {
        const r = qu[0], f = Math.min(rem, r.q); if (size && r.o === owner) return rem;      // nobody trades with himself: his order ends there
        trade(px, f, s, owner, r.o, fromStop); r.q -= f; rem -= f;
        if (r.q === 0) { qu.shift(); S.byId.delete(r.id); }
      }
      if (!qu.length) { book.delete(px); pxs.shift(); }
    }
    return rem;
  }
  const push = (x: number) => { shove = clamp(shove + x, -30, 30); };
  function runStops() {
    let guard = 0, cq = 0, first: number | null = null;
    while (guard++ < 300) {
      const L = S.last;
      const i = S.stops.findIndex(st => st.s > 0 ? L >= st.trig : L <= st.trig);
      if (i < 0) break;
      const st = S.stops.splice(i, 1)[0];
      if (first == null) first = st.trig;
      const H = S.hf;
      if ((H.st === 'push' || H.st === 'absorb') && st.o !== 'hf' && st.s === H.dir) {
        const px = S.last + st.s, opp = st.s < 0 ? bestAsk() : bestBid();
        if (opp == null || (st.s < 0 ? px < opp : px > opp)) rest({ id: S.nid++, o: 'hf', s: -st.s, p: px, q: Math.max(1, st.q) });
      }
      take(st.o, st.s, st.q, null, true); cq += st.q; if (size) push(st.s * st.q / B * 0.03);
      if (st.cb) st.cb(st);
    }
    if (cq >= (size ? 100 : 60) * B) log('cascade', `${amount(cq)} of stop orders triggered near ${fmt(first!)}, turned into market orders and ate through the book; price reached ${fmt(S.last)}`);
  }
  const fmt = (p: number) => Math.round(p).toLocaleString('en-IN');
  function market(owner: Owner, s: number, q: number) { if (q <= 0) return 0; const r = take(owner, s, q, null, false); runStops(); return r; }
  function limit(owner: Owner, s: number, p: number, q: number, extra?: Partial<BookOrder> | null, postOnly?: boolean) {
    p = Math.round(p); if (q <= 0) return null;
    if (postOnly) { const opp = s > 0 ? bestAsk() : bestBid(); if (opp != null && (s > 0 ? p >= opp : p <= opp)) return null; }
    const rem = take(owner, s, q, p, false);
    let id: number | null = null;
    if (rem > 0) { id = S.nid++; rest(Object.assign({ id, o: owner, s, p, q: rem }, extra || {})); }
    if (rem < q) runStops();
    return id;
  }
  function addStop(owner: Owner, s: number, trig: number, q: number, extra?: Partial<StopOrder>) { const st: StopOrder = Object.assign({ id: S.nid++, o: owner, s, trig: Math.round(trig), q }, extra || {}); S.stops.push(st); return st.id; }
  function cancelStop(id: number) { const i = S.stops.findIndex(s => s.id === id); if (i >= 0) S.stops.splice(i, 1); }

  function newCandle() {
    const t = S.candles.length, m = minute++; if (X.busy) {                                            // a market of its own (NAS100): always the deep one, the shape of its day, louder right after news
      if (m === 0) { today = Math.exp(randn() * 0.16 - 0.0128) * (due ? clamp(1 - (sold / due - 1) * 0.8, 0.75, 1.3) : 1); due += LOTS_A_DAY * X.len(S.dayN) / X.DAY; }      // after busy days quieter ones, so the average stays what it should be
      hot *= 0.8; size = S.deep = USUAL; if (!S.P.hg) S.P.hg = { q: 0, c: 0 }; if (S.ctl.per) U = S.ctl.per / LOTS_A_DAY; S.unit = U;
      B = size * X.busy(m, X.len(S.dayN)) * today * (1 + Math.min(2.2, hot));
    }
    else if (S.ctl.fut) {
      if (m === 0 || sized !== S.ctl.fut) { size = clamp(S.ctl.fut * 1e7 / (S.last * 65) / DEEP_LOTS, 0.1, 6); if (m === 0 || sized < 0) today = Math.exp(randn() * 0.1 - 0.005); sized = S.ctl.fut; S.deep = size; if (!S.P.hg) S.P.hg = { q: 0, c: 0 }; }
      B = size * today * tod(m) / 0.877;
    }
    S.cur = { t, m, day: S.dayN, time: hm(m), o: S.last, h: S.last, l: S.last, c: S.last, v: 0, buyV: 0, sellV: 0, fp: {}, agg: zero(), pas: zero(), stopV: 0, ev: [] }; if (S.ctl.iv && S.ctl.vol !== 1) S.cur.lv = S.ctl.vol;
    S.candles.push(S.cur);
  }
  const done = (k: number) => S.candles.slice(Math.max(0, S.candles.length - 1 - k), S.candles.length - 1);
  function swing(k: number) {
    const cs = S.candles.slice(-k); let h = -Infinity, l = Infinity;
    cs.forEach(c => { h = Math.max(h, c.h); l = Math.min(l, c.l); });
    return { h, l };
  }
  function momentum() { const cs = done(4); if (cs.length < 2) return 0; return clamp((cs[cs.length - 1].c - cs[0].o) / 22, -1, 1); }

  function mmStep() {
    cancelWhere(o => o.o === 'mm');
    const inv = S.P.mm.q;
    const liq = clamp((1.55 - S.volEW * (size ? 0.65 : 1) * 0.5) * S.ctl.mm, 0.15, 2.2);      // the deep market moves in every step: a step of the same size alarms its market maker less
    if (liq < 0.6 && !S.liqLow) { S.liqLow = true; if (S.candles.length - (S.liqT || -99) > 12) { S.liqT = S.candles.length; log('liq', `Volatility rose, so the market maker thinned its quotes and widened the spread. The book is thin: even small orders move the price now`); } }
    if (liq > 0.85) S.liqLow = false;
    S.liq = liq; if (size) return deepQuotes(inv / size, liq);
    const half = S.volEW / S.ctl.mm < 1.1 ? 0 : Math.round(S.volEW * 0.7 / S.ctl.mm);
    const center = S.last - inv / B * 0.025 + clamp(S.flow * 0.12, -3, 3) + clamp((S.fair - S.last) * 0.9, -6, 6);
    const b0 = Math.floor(center) - half, a0 = Math.floor(center) + 1 + half;
    const at = inv / B, bf = at > 320 ? 0.15 : at > 160 ? 0.5 : 1, af = at < -320 ? 0.15 : at < -160 ? 0.5 : 1;
    for (let i = 0; i < 14; i++) {
      const base = (5 + 2.6 * i) * liq * B;
      limit('mm', 1, b0 - i, Math.max(1, Math.round(base * bf * (0.8 + rnd() * 0.4))), null, true);
      limit('mm', -1, a0 + i, Math.max(1, Math.round(base * af * (0.8 + rnd() * 0.4))), null, true);
    }
  }
  /** The deep book: 24 prices a side around the fair value, less what the market maker holds and as far as pushes hold it (at most 6 points a step). Before,
   *  the quotes followed the last price: 500 lots on the market maker's side could hold NIFTY 100 points away from its value for an hour, and its way back was a
   *  trend that anybody could follow. Now the price has no memory at any scale from 15 seconds to 40 minutes (lab/walk.lab.ts). */
  function deepQuotes(inv: number, liq: number) {
    const vw = S.volEW * 0.65, half = vw / S.ctl.mm < 1.1 ? 0 : Math.round(vw * 0.7 / S.ctl.mm), to = S.fair + shove - clamp(inv * 0.0075, -8, 8) + clamp(S.flow * 0.037, -3, 3), center = S.last + clamp((to - S.last) * 0.9, -6, 6);
    const b0 = Math.floor(center) - half, a0 = Math.floor(center) + 1 + half, bf = inv > 1600 ? 0.3 : inv > 800 ? 0.6 : 1, af = inv < -1600 ? 0.3 : inv < -800 ? 0.6 : 1, D = liq * (0.75 * size + 0.25 * B);
    stale(1, b0); stale(-1, a0);
    for (let i = 0; i < DEEP.length; i++) { limit('mm', 1, b0 - i, Math.max(1, Math.round(DEEP[i] * D * bf * (0.8 + rnd() * 0.4))), null, true); limit('mm', -1, a0 + i, Math.max(1, Math.round(DEEP[i] * D * af * (0.8 + rnd() * 0.4))), null, true); }
  }
  /** Orders of the patient traders that the market has left behind (hg; nz: from before the size was set): the market maker takes them, best price first, as far
   *  as he would quote himself now. An order of somebody else (an iceberg of the hedge fund) still holds the price. */
  function stale(s: 1 | -1, lim: number) {
    const book = s > 0 ? S.asks : S.bids, pxs = s > 0 ? S.askPx : S.bidPx;
    while (pxs.length && (s > 0 ? pxs[0] <= lim : pxs[0] >= lim)) { const px = pxs[0], qu = book.get(px)!; if (qu.some(r => r.o !== 'hg' && r.o !== 'nz')) return; for (const r of qu) { trade(px, r.q, s, 'mm', r.o, false); S.byId.delete(r.id); } book.delete(px); pxs.shift(); }
  }
  function nzStep() {
    const wait: Owner = size ? 'hg' : 'nz'; cancelWhere(o => (o.o === 'nz' || o.o === 'hg') && (o.exp as number) <= S.step);
    for (let k = 0; k < 3; k++) if (rnd() < 0.27) {
      const pb = size ? 0.5 + clamp((S.fair - S.last) / 12, -1, 1) * 0.25 : 0.5 + clamp((S.fair - S.last) / 30, -1, 1) * 0.2;
      market('nz', rnd() < pb ? 1 : -1, Z(ri(1, 7)));
    }
    if (rnd() < 0.5) { const s = rnd() < 0.5 ? 1 : -1; limit(wait, s, S.last - s * ri(1, 9), Z(ri(2, 14)), { exp: S.step + ri(5, 40) }, !!size); }
    if (size && rnd() < 0.1) { const s = rnd() < 0.5 ? 1 : -1; limit('hg', s, S.last - s * ri(8, 60), Z(ri(6, 24)), { exp: S.step + ri(200, 1600) }, true); }
    if (size) { const q = S.P.hg.q; if (rnd() < Math.abs(q) / (15_000 * size)) market('hg', -Math.sign(q), Math.min(Math.abs(q), Z(ri(6, 24)))); }      // what the waiting orders brought, they slowly give back
  }
  function rtCandleStart() {
    S.stops = S.stops.filter(st => st.kind !== 'brk');
    if (S.candles.length < 6) return;
    const sw = swing(rnd() < 0.5 ? 12 : 30), crowd = size ? 2 : 1;      // in the deep market an order of the crowd stands for twice as many traders
    if (rnd() < 0.75) { const n = ri(2, 4); for (let i = 0; i < n; i++) addStop('rt', 1, sw.h + ri(1, 3), Z(ri(4, 12) * crowd), { kind: 'brk', cb: rtBreakout }); }
    if (rnd() < 0.75) { const n = ri(2, 4); for (let i = 0; i < n; i++) addStop('rt', -1, sw.l - ri(1, 3), Z(ri(4, 12) * crowd), { kind: 'brk', cb: rtBreakout }); }
  }
  function rtOpen(s: number, q: number, slTrig: number) {
    const pos: RtPos = { s, q, open: true, tp: S.last + s * ri(10, 28), exp: S.step + ri(60, 260) };
    pos.sl = addStop('rt', -s, slTrig, q, { kind: 'sl', cb: () => { pos.open = false; } });
    S.rtPos.push(pos);
  }
  function rtBreakout(st: StopOrder) { rtOpen(st.s, st.q, st.trig - st.s * ri(9, 14)); }
  function rtStep() {
    const mom = momentum();
    if (rnd() < (0.05 + 0.06 * Math.abs(mom)) * S.ctl.fomo) {
      const s = rnd() < 0.5 + clamp(0.32 * mom * Math.min(1.6, S.ctl.fomo), -0.45, 0.45) ? 1 : -1, q = Z(ri(2, 8) * (size ? 2 : 1));
      market('rt', s, q);
      const sw = swing(ri(4, 14));
      let trig = s > 0 ? sw.l - ri(1, 3) : sw.h + ri(1, 3);
      if (rnd() < 0.5) { const r = s > 0 ? Math.floor(S.last / 50) * 50 : Math.ceil(S.last / 50) * 50; if (Math.abs(S.last - r) <= 30) trig = r - s * ri(1, 2); }
      trig = s > 0 ? Math.min(trig, S.last - 3) : Math.max(trig, S.last + 3);
      rtOpen(s, q, trig);
    }
    for (const p of S.rtPos) {
      if (!p.open) continue;
      if ((p.s > 0 ? S.last >= p.tp : S.last <= p.tp) || S.step >= p.exp) { p.open = false; cancelStop(p.sl as number); market('rt', -p.s, p.q); }
    }
    if (S.rtPos.length > 300) S.rtPos = S.rtPos.filter(p => p.open);
  }
  function clusters(range: number) {
    const L = S.last, bands: Record<number, { side: number; q: number; ext: number }> = {};
    S.stops.forEach(st => {
      if (st.o !== 'rt' || Math.abs(st.trig - L) > range || Math.abs(st.trig - L) < 4) return;
      const side = st.trig < L ? -1 : 1; if ((side < 0 && st.s > 0) || (side > 0 && st.s < 0)) return;
      const k = side * Math.floor(Math.abs(st.trig - L) / 6);
      const b = bands[k] || (bands[k] = { side, q: 0, ext: st.trig }); b.q += st.q;
      b.ext = side < 0 ? Math.min(b.ext, st.trig) : Math.max(b.ext, st.trig);
    });
    let best: { side: number; q: number; ext: number } | null = null; Object.values(bands).forEach(b => { if (!best || b.q > best.q) best = b; });
    return best;
  }
  function hfLevels() {
    const L = S.last, out: { p: number; side: number; why: string; score?: number }[] = [], sw = swing(12), sw2 = swing(30), recent = S.candles.slice(-30);
    const add = (p: number, side: number, why: string) => { p = Math.round(p); const d = Math.abs(p - L); if (d >= 4 && d <= 40 && (side < 0 ? p < L : p > L) && !out.some(o => o.p === p)) out.push({ p, side, why }); };
    add(sw.l - 2, -1, 'low of the last 12 minutes'); add(sw.h + 2, 1, 'high of the last 12 minutes');
    add(sw2.l - 2, -1, 'low of the last 30 minutes'); add(sw2.h + 2, 1, 'high of the last 30 minutes');
    add(Math.floor(L / 50) * 50 - 2, -1, 'round number'); add(Math.ceil(L / 50) * 50 + 2, 1, 'round number');
    out.forEach(o => { const lvl = o.p + o.side * 2; o.score = recent.filter(c => Math.abs((o.side < 0 ? c.l : c.h) - lvl) <= 3).length + (o.why === 'round number' ? 2 : 0); });
    return out.sort((a, b) => (b.score as number) - (a.score as number));
  }
  function startHunt(dir: number, target: number, why: string, forced: boolean) {
    S.hf = { st: "push", dir, target, spent: 0, budget: (size ? 3 : 1) * 260 * S.ctl.hfAgg * B };
    S.hfPnl0 = pnl('hf');
    log('push', `Hedge fund${forced ? ' (on your command)' : ''}: expects retail stop-losses ${dir < 0 ? 'below' : 'above'} ${fmt(target)} (${why}). Stops are not visible, so the guess comes from obvious levels. Starts aggressive ${dir < 0 ? 'selling' : 'buying'} to push the price there`);
  }
  function newDay() {
    S.dayN++; S.prevClose = S.last;
    let g = randn() * (X.night ?? (size ? 0.0032 : 0.0045)) * S.last;      // 0.42.0: a night moves the price by as much as the option prices count for it (arena/engine.ts: GAP)
    if (rnd() < 0.1) g += (rnd() < 0.5 ? -1 : 1) * ri(60, 150);
    g = Math.round(g); S.fair += g;
    cancelWhere(() => true); S.stops = S.stops.filter(st => st.kind === 'sl');
    if (S.hf.st !== 'idle') S.hf = { st: 'exit', exitBy: S.step + 10 };
    S.last = Math.round(S.fair);
    (['mm', 'hf', 'rt', 'nz'] as Owner[]).forEach(o => S.day0[o] = pnl(o));
    log('open', `New trading day. The pre-open auction opened the market ${g >= 0 ? 'gap up' : 'gap down'} by ${Math.abs(g)} pts (${fmt(S.prevClose)} → ${fmt(S.last)}). Stop-losses left overnight can trigger now`);
    if (S.ctl.smart && (S.ctl.bp ?? 1) > 0 && (!S.bp || S.bp.st !== 'work') && rnd() < 0.25 * Math.min(2, S.ctl.bp ?? 1))
      startProgram(rnd() < 0.6 ? (g >= 0 ? 1 : -1) : -(g >= 0 ? 1 : -1), true, false);   // opening block: usually with the gap
  }
  function cmd(name: string, a: number): string | null {
    const H = S.hf;
    if (name === 'hunt') {
      if (H.st !== 'idle') return 'The hedge fund is busy with another move. Wait a little, or make it exit first.';
      const lv = hfLevels().filter(l => l.side === a);
      if (lv.length) startHunt(a, lv[0].p, lv[0].why, true); else startHunt(a, Math.round(S.last + a * 12), 'no obvious level, 12 pts away', true);
      return null;
    }
    if (name === 'ice') {
      if (H.st !== 'idle') return 'The hedge fund is busy with another move.';
      const px = Math.round(S.last - a * ri(1, 3));
      S.hf = { st: 'ice', dir: -a, px, q0: 0, until: S.step + ri(80, 120) }; S.hfPnl0 = pnl('hf');
      log('ice', `Hedge fund (on your command): a hidden large ${a > 0 ? 'BUY' : 'SELL'} iceberg at ${fmt(px)}. Only ${amount(Z(40))} show in the book; it refills as soon as it fills`);
      return null;
    }
    if (name === 'newsNow') { const j = a * ri(25, 45); S.fair += j; hot += 1.2; log('news', `Breaking news: fair value shifts ${j > 0 ? 'up' : 'down'} (~${Math.abs(j)} pts). The market maker moves its quotes at once and informed traders hit with market orders`); return null; }
    if (name === 'leak') {
      if (S.pending) return 'A news item is already on its way.';
      S.pending = { at: S.step + ri(80, 110), j: a * ri(25, 45) };
      if (H.st === 'idle') H.until = 0;
      log('leak', `Only the hedge fund knows: ${a > 0 ? 'good' : 'bad'} news is coming in about 4–5 minutes. Watch how it builds a position before that`);
      return null;
    }
    if (name === 'exit') { if (H.st === 'idle') return 'The hedge fund is already flat.'; cancelWhere(o => o.o === 'hf'); S.hf = { st: 'exit', exitBy: S.step + 5 }; log('exit', 'Hedge fund (on your command): drops everything and exits'); return null; }
    if (name === 'bigNews') { bigNews(a, true); return null; }
    if (name === 'flash') { flash(a, true); return null; }
    if (name === 'bpProgram') {
      if (S.bp && S.bp.st === 'work') return 'The Big Player is already working a program.';
      startProgram(a, false, true); return null;
    }
    return 'unknown';
  }
  const END = X.index ?? X.DAY, tod = (m: number) => (m >= END && END < X.DAY ? TAIL : 0.75 + 1.1 * Math.exp(-m / 25) + 0.5 * Math.exp(-(END - m) / 40));      // after 15:30 it is calm (pricing.ts)
  function hfStep() {
    const H = S.hf, q = S.P.hf.q;
    if (H.st === 'idle') {
      if (S.step < (H.until as number) || !S.ctl.hfOn) return;
      const edge = S.fair - S.last, pn = S.pending;
      if (pn && pn.at - S.step > 35) {
        const dir = pn.j > 0 ? -1 : 1;
        const px = Math.round(S.last + dir * ri(1, 3));
        S.hf = { st: 'ice', dir, px, q0: 0, until: pn.at - 4, newsAt: pn.at };
        S.hfPnl0 = pnl('hf');
        log('ice', `The hedge fund knows something is coming. A hidden large ${dir < 0 ? 'BUY' : 'SELL'} order (iceberg) at ${fmt(px)}: only ${amount(Z(40))} show and it refills as it fills. The price ${dir < 0 ? 'cannot fall' : 'cannot rise'}: absorption`);
        return;
      }
      const lv = hfLevels().find(l => (l.score as number) >= 4 && Math.abs(l.p - S.last) <= 22 && Math.sign(edge) === -l.side && Math.abs(edge) >= (size ? 2 : 3));
      if (lv && rnd() < (size ? 0.4 : 0.3) * Math.min(2, S.ctl.hfAgg)) { startHunt(lv.side, lv.p, lv.why, false); return; }
      H.until = S.step + Math.round(ri(50, 110) / S.ctl.hfAgg);
      return;
    }
    if (H.st === 'push') {
      const sz = Z(Math.round((ri(5, 10) + Math.floor((H.spent as number) / 80 / B)) * (size ? 1.6 : 1) * S.ctl.hfAgg));
      market('hf', H.dir as number, sz); H.spent = (H.spent as number) + sz; if (size) push((H.dir as number) * sz / B * 0.07);
      if (!H.pre && Math.abs(S.last - (H.target as number)) <= 4) {
        H.pre = true; const per = Math.ceil(((H.spent as number) + 60 * B) / 3);
        for (let k = 1; k <= 3; k++) limit('hf', -(H.dir as number), (H.target as number) + (H.dir as number) * k, per);
        log('trap', `The hedge fund quietly placed large ${(H.dir as number) < 0 ? 'BUY' : 'SELL'} limit orders just ${(H.dir as number) < 0 ? 'below' : 'above'} the stops (${fmt((H.target as number) + (H.dir as number))} to ${fmt((H.target as number) + (H.dir as number) * 3)}). When the stops trigger, their orders fill straight into the hedge fund`);
      }
      if ((H.dir as number) < 0 ? S.last <= (H.target as number) - 1 : S.last >= (H.target as number) + 1) {
        H.st = 'absorb'; H.px = S.last; H.q0 = q; H.until = S.step + ri(20, 34);
        log('absorb', `Stop-losses triggered. Retail panic ${(H.dir as number) < 0 ? 'sell' : 'buy'} orders are filling into the hedge fund's resting orders (absorption). This makes the long ${(H.dir as number) < 0 ? 'lower' : 'upper'} wick`);
      } else if ((H.spent as number) > (H.budget as number)) { cancelWhere(o => o.o === 'hf'); H.st = 'exit'; H.exitBy = S.step + 20; log('exit', 'Hedge fund: the push failed and did not reach the stops. Cutting the position'); }
      return;
    }
    if (H.st === 'absorb' || H.st === 'ice') {
      const s = -(H.dir as number);
      if (H.st === 'ice') { cancelWhere(o => o.o === 'hf'); limit('hf', s, H.px as number, Z(40)); }
      else if (q * s < 30 * B) { cancelWhere(o => o.o === 'hf' && o.tag === 'abs'); limit('hf', s, S.last + (H.dir as number), Z(30), { tag: 'abs' }); }
      const net = (q - (H.q0 || 0)) * s;
      if (S.step >= (H.until as number) || net >= 360 * B) {
        cancelWhere(o => o.o === 'hf');
        if (q * s < 15 * B && (H.newsAt || (S.fair - S.last) * s < 2)) { H.st = 'exit'; H.exitBy = S.step + 30; log('exit', 'Hedge fund: the absorption did not fill enough, closing the small position'); return; }
        H.st = 'markup'; H.px = S.last; H.until = H.newsAt ? H.newsAt + ri(12, 30) : S.step + ri(50, 100);
        log('markup', `The hedge fund now holds ${amount(Math.abs(q))} ${s > 0 ? 'long' : 'short'}, filled cheaply. Now it waits: the market maker will pull the price back toward fair value and retail will ${s > 0 ? 'buy' : 'sell'} the breakout`);
      }
      return;
    }
    if (H.st === 'markup') {
      const s = -(H.dir as number);
      if (q * s < 40 * B) market('hf', s, Z(ri(6, 12))); else if (rnd() < 0.2) market('hf', s, Z(ri(2, 5)));
      if (H.newsAt ? S.step >= (H.until as number) : ((S.last - S.fair) * s >= -1 || (S.last - (H.px as number)) * s >= 30 || S.step >= (H.until as number))) {
        H.st = 'exit'; H.exitBy = S.step + ri(60, 100);
        log('exit', `Hedge fund: the price came back. It is quietly exiting by ${s > 0 ? 'selling into the asks above' : 'buying from the bids below'}, handing its position to retail FOMO orders`);
      }
      return;
    }
    if (H.st === 'exit') {
      cancelWhere(o => o.o === 'hf');
      if (Math.abs(q) <= 6 * Math.max(1, B)) {
        if (q) market('hf', -Math.sign(q), Math.abs(q));
        const made = pnl('hf') - S.hfPnl0;
        log('flat', `Hedge fund flat. P&L of this round ≈ ${made >= 0 ? '+' : ''}${fmt(made)} points×lots`);
        S.hf = { st: 'idle', until: S.step + Math.round(ri(60, 160) / S.ctl.hfAgg) }; return;
      }
      const s = -Math.sign(q);
      if (S.step >= (H.exitBy || 0)) { market('hf', s, Math.min(Math.abs(q), Z(ri(6, 12)))); return; }
      const px = s < 0 ? Math.max(bestAsk() || S.last + 1, Math.round(S.fair)) : Math.min(bestBid() || S.last - 1, Math.round(S.fair));
      limit('hf', s, px, Math.min(Math.abs(q), Z(30)));
    }
  }

  // ---------------- Release 3: smart mode ----------------
  const DAY_STEPS = () => S.SPC * S.dayLen;
  const sgn = () => (rnd() < 0.5 ? -1 : 1);
  /** Big Player: an institution working a large order over 30–120 minutes (VWAP-style), toward value with some
   *  trend following. Its buying or selling moves fair value a little (permanent impact), which makes trends. */
  function startProgram(dir: number, fast: boolean, forced: boolean) {
    const k = Math.max(0.2, S.ctl.bp ?? 1);
    const total = Math.round(ri(900, 2600) * k * (fast ? 0.6 : 1) * (size ? size / USUAL : 1));
    const mins = fast ? ri(12, 30) : ri(40, 120), dur = mins * S.SPC;
    if (!S.P.bp) S.P.bp = { q: 0, c: 0 };
    S.bp = { st: 'work', until: 0, dir, total, start: S.step, end: S.step + dur, every: Math.max(1, Math.round(dur / (total / 7))), next: S.step, q0: S.P.bp.q, lastQ: S.P.bp.q, px0: S.last };
    log('bp', `Big Player${forced ? ' (on your command)' : ''}: starts a ${dir > 0 ? 'BUY' : 'SELL'} program of about ${amount(total)} over ~${mins} minutes, in small slices (VWAP-style)${fast ? ' right at the open' : ''}`);
  }
  function bpStep() {
    const k = S.ctl.bp ?? 1;
    if (!S.P.bp) S.P.bp = { q: 0, c: 0 };
    const J = S.bp || (S.bp = { st: 'idle', until: S.step + ri(300, 1500) });
    if (J.st === 'idle') {
      if (k <= 0 || S.step < J.until) return;
      const cs = S.candles.slice(-120), trend = cs.length > 10 ? cs[cs.length - 1].c - cs[0].o : 0;
      startProgram((S.fair - S.last) * 0.8 + trend * 0.1 + randn() * 12 >= 0 ? 1 : -1, false, false);
      return;
    }
    const dir = J.dir as number, q = S.P.bp.q;
    const filledNow = (q - (J.lastQ as number)) * dir; J.lastQ = q;
    if (filledNow > 0) S.fair += dir * filledNow / B * (size ? 0.0216 : 0.035);                 // permanent price impact of real demand/supply
    const done = (q - (J.q0 as number)) * dir, total = J.total as number;
    if (done >= total || S.step > (J.end as number) + 600 || k <= 0) {
      cancelWhere(o => o.o === 'bp');
      log('bpdone', `Big Player: ${dir > 0 ? 'BUY' : 'SELL'} program finished (${Math.max(0, Math.round(done * U)).toLocaleString('en-IN')} of ${amount(total)})`);
      S.bp = { st: 'idle', until: S.step + Math.round(ri(1500, 4500) / Math.max(0.2, k)) };
      return;
    }
    if (S.step < (J.next as number)) return;
    J.next = S.step + (J.every as number) + ri(-1, 2);
    const span = (J.end as number) - (J.start as number), plan = total * Math.min(1, (S.step - (J.start as number)) / span);
    const child = Math.min(total - done, Z(ri(4, 10))), ran = (S.last - (J.px0 as number)) * dir;
    cancelWhere(o => o.o === 'bp');
    if (ran > 90 && done > plan * 0.6) {                                   // price ran away: do not chase, wait passively
      limit('bp', dir, dir > 0 ? (bestBid() ?? S.last - 1) - 1 : (bestAsk() ?? S.last + 1) + 1, child);
    } else if (done < plan * 0.85 || rnd() < 0.3) market('bp', dir, child); // behind schedule: take liquidity
    else limit('bp', dir, dir > 0 ? (bestBid() ?? S.last - 1) : (bestAsk() ?? S.last + 1), child);   // join the queue
  }
  /** A sudden move: a stop cascade toward the biggest stop cluster, or a large block sweeping the book. */
  function flash(dir: number, forced: boolean) {
    const cl = clusters(45) as { side: number; q: number; ext: number } | null;
    if (cl && S.hf.st === 'idle' && S.ctl.hfOn && (!dir || cl.side === dir)) {
      startHunt(cl.side, cl.ext, 'flash move toward the biggest stop cluster', forced);
      S.hf.budget = (S.hf.budget as number) * 2.5;
      log('flash', `Flash move: a large player drives the price ${cl.side > 0 ? 'up' : 'down'} into ${amount(cl.q)} of stops near ${fmt(cl.ext)}`);
      return;
    }
    const d = dir || sgn(), q = Z(ri(60, 140));
    if (!S.P.bp) S.P.bp = { q: 0, c: 0 };
    market('bp', d, q); hot += 1.2;
    log('flash', `Flash move${forced ? ' (on your command)' : ''}: a block of ${amount(q)} ${d > 0 ? 'buy' : 'sell'} sweeps the book; price reaches ${fmt(S.last)}`);
  }
  /** Event frequencies (model estimates, not measured NIFTY data): minor news about 1.5 a day, big news about once
   *  every 12 trading days (40 % of it leaks to the hedge fund first), flash moves about once every 8 trading days. */
  function eventsStep() {
    const nf = S.ctl.news ?? 1, ef = S.ctl.events ?? 1, D = DAY_STEPS();
    if (nf > 0 && rnd() < nf * 1.5 / D) { const j = Math.round(sgn() * ri(8, 22) * NEWS); S.fair += j; hot += 0.9; log('news', `Minor news: fair value shifts ${j > 0 ? 'up' : 'down'} about ${Math.abs(j)} pts`); }
    if (nf > 0 && !S.pending && rnd() < nf / (12 * D)) bigNews(sgn(), false);
    if (ef > 0 && rnd() < ef / (8 * D)) flash(0, false);
  }
  function bigNews(dir: number, forced: boolean) {
    const j = Math.round(dir * ri(90, 190) * NEWS);
    if (!forced && S.ctl.hfOn && rnd() < 0.4) {
      S.pending = { at: S.step + ri(80, 130), j }; if (S.hf.st === 'idle') S.hf.until = 0;
      log('leak', `Only the hedge fund knows: big ${j > 0 ? 'good' : 'bad'} news is coming in about 4–6 minutes`);
      return;
    }
    S.fair += j; hot += 2.2;
    log('bignews', `Big news${forced ? ' (on your command)' : ''}: fair value jumps ${j > 0 ? 'up' : 'down'} about ${Math.abs(j)} pts. Market makers pull quotes, everyone reprices`);
  }
  function candleClose() {
    const cs = S.candles.slice(-31);
    if (cs.length > 5) {
      const d: number[] = []; for (let i = 1; i < cs.length; i++) d.push(Math.log(cs[i].c / cs[i - 1].c));
      const m = d.reduce((a, b) => a + b, 0) / d.length;
      const sd = Math.sqrt(d.reduce((a, b) => a + (b - m) * (b - m), 0) / d.length);
      S.iv = 0.88 * S.iv + 0.12 * Math.max(0.08, sd * Math.sqrt(X.DAY * 252) * 1.1 + 0.01);
    }
  }
  function step() {
    if (S.ended) return;
    if (S.step % S.SPC === 0) {
      const t = S.candles.length;
      if (t > 0 && minute >= X.len(S.dayN)) { newDay(); minute = 0; }
      newCandle(); rtCandleStart();
    }
    const prev = S.last;
    S.hiStep = S.loStep = prev;
    S.fair += randn() * 2.4 * VOL * tod(S.cur!.m) * S.ctl.vol + (S.ctl.drift || 0);
    if (S.ctl.smart) eventsStep();
    else if (!S.pending && rnd() < 0.0009) S.pending = { at: S.step + ri(70, 130), j: (rnd() < 0.5 ? -1 : 1) * ri(18, 40) };
    if (S.pending && S.step >= S.pending.at) { const j = S.pending.j; S.pending = null; S.fair += j; hot += Math.abs(j) > 60 ? 2.2 : 1; log('news', `News is out: fair value shifts ${j > 0 ? 'up' : 'down'} (~${Math.abs(j)} pts). The market maker moves its quotes that way and informed traders hit with market orders`); }
    mmStep(); nzStep(); rtStep(); hfStep(); if (S.ctl.smart) bpStep();
    S.volEW = 0.94 * S.volEW + 0.06 * Math.abs(S.last - prev);
    S.flow *= 0.9; shove *= 0.97;
    S.step++; S.over = S.step % S.SPC === 0 && minute >= X.len(S.dayN);
    if (S.step % 5 === 0) lookAtBook();
    if (S.step % S.SPC === 0) candleClose();
  }
  /** Four times a minute: the lots that stand within 40 points of the price, for the heatmap (0.36.0). Looking changes nothing in the market. */
  function lookAtBook() {
    const c = S.cur!, n = 2 * HEAT_REACH + 1, h = c.ht ?? (c.ht = { lo: S.last - HEAT_REACH, q: new Uint16Array(n), n: 0 }); h.n!++;
    for (const [m, px] of [[S.bids, S.bidPx], [S.asks, S.askPx]] as const) for (const p of px) { const i = p - h.lo; if (i < 0 || i >= n) { if (Math.abs(p - S.last) > 2 * n) break; continue; } let q = 0; for (const r of m.get(p)!) q += r.q; h.q[i] = Math.min(65535, h.q[i] + q); }
  }
  function N(x: number) { const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989423 * Math.exp(-x * x / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; }
  function bs(Sp: number, K: number, T: number, iv: number, type: 'CE' | 'PE') {
    T = Math.max(T, 1e-7);
    const v = iv * Math.sqrt(T), d1 = (Math.log(Sp / K) + iv * iv * T / 2) / v, d2 = d1 - v, nd = Math.exp(-d1 * d1 / 2) / 2.5066283;
    const c = Sp * N(d1) - K * N(d2), p = c - Sp + K;
    const g = nd / (Sp * v), thY = -Sp * nd * iv / (2 * Math.sqrt(T));
    const perMin = thY / (252 * X.DAY);
    return type === 'CE' ? { p: c, d: N(d1), g, th: perMin } : { p, d: N(d1) - 1, g, th: perMin };
  }
  const toClose = () => { const r = S.step % S.SPC; return S.over || !S.step ? X.len(S.step ? S.dayN + 1 : 0) * S.SPC : (X.len(S.dayN) - minute) * S.SPC + (r ? S.SPC - r : 0); };
  S.fn = { step, toClose, market, limit, addStop, cancel, cancelStop, cancelWhere, bestBid, bestAsk, pnl, clock, bs, fmt, clusters, hfLevels, cmd };
  // [device: kept.ts (0.66.0). A new number that the engine carries from step to step belongs in this list (tests/kept.test.ts finds one that is missing)
  S.fn.inside = { get: () => [rs, U, sold, due, shove, B, minute, today, hot, size, sized], set: v => { [rs, U, sold, due, shove, B, minute, today, hot, size, sized] = v; }, brk: rtBreakout };
  // device]
  (['mm', 'hf', 'rt', 'nz'] as Owner[]).forEach(o => S.day0[o] = 0);
  return S;
}
