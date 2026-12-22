// NIFTY SIM engine: TypeScript port of v2's engine.js (Phase 1, 20 Dec 2026).
// With ctl.smart off (the default) every calculation and rnd() call runs in v2's order, so one seed gives the
// same market as v2 (tests/engine.parity.test.ts; only the event messages are now in English).
// ctl.smart (Release 3) adds the Big Player bot, realistic event frequencies and the Market Lab commands.

/** mm market maker, hf hedge fund / shark, rt retail, nz noise, you the user, bp Big Player (institution, smart mode) */
export type Owner = 'mm' | 'hf' | 'rt' | 'nz' | 'you' | 'bp';
export type Side = 1 | -1;
export type OwnerMap = Partial<Record<Owner, number>>;

import { HEAT_REACH, type Heat } from '../arena/flow';

export interface Candle {
  t: number; m: number; day: number; time: string;
  o: number; h: number; l: number; c: number; v: number;
  buyV: number; sellV: number;
  fp: Record<number, [number, number]>;
  agg: OwnerMap; pas: OwnerMap; stopV: number; ev: string[];
  d?: number; g?: number; hist?: boolean;
  /** The book of the minute, for the heatmap (0.36.0). */
  ht?: Heat | null;
}

export interface BookOrder { id: number; o: Owner; s: number; p: number; q: number; exp?: number; tag?: string }
export interface StopOrder { id: number; o: Owner; s: number; trig: number; q: number; kind?: string; cb?: (st: StopOrder) => void }
export interface Print { px: number; f: number; s: number; o: Owner; m: Owner; st: boolean; t: number; time: string }
export interface LogEntry { t: number; time: string; k: string; msg: string }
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
}
export interface BPState { st: 'idle' | 'work'; until: number; dir?: number; total?: number; start?: number; end?: number; every?: number; next?: number; q0?: number; lastQ?: number; px0?: number }

export interface SimFns {
  step(): void;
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
  bp?: BPState;
  /** A competition's live market (0.30.0): the option market maker's shift of volatility, and the best bid and ask in the book. */
  ivx?: number; touch?: [number, number] | null;
  fn: SimFns;
}

export function makeSim(seed: number, opts?: { start?: number }): SimState {
  opts = opts || {};
  let rs = (seed >>> 0) || 1;
  const rnd = () => { rs |= 0; rs = rs + 0x6D2B79F5 | 0; let t = Math.imul(rs ^ rs >>> 15, 1 | rs); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const randn = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
  const OWN: Owner[] = ['mm', 'hf', 'rt', 'nz', 'you'];
  const zero = (): OwnerMap => (S.ctl.smart ? { mm: 0, hf: 0, rt: 0, nz: 0, you: 0, bp: 0 } : { mm: 0, hf: 0, rt: 0, nz: 0, you: 0 });
  const start = opts.start || 24000;
  const S = {
    SPC: 20, dayLen: 375, step: 0, last: start, prevClose: start, fair: start, hiStep: start, loStep: start,
    bids: new Map(), asks: new Map(), bidPx: [], askPx: [], byId: new Map(),
    stops: [], nid: 1, prints: [], candles: [], cur: null, log: [],
    P: {}, volEW: 0.8, liq: 1, liqLow: false, iv: 0.12, hf: { st: 'idle', until: 160 },
    rtPos: [], dayN: 0, day0: {}, ctl: { fomo: 1, mm: 1, hfAgg: 1, vol: 1, hfOn: true }, ended: false, hfPnl0: 0, flow: 0, pending: null, you: { avg: 0, real: 0 }
  } as unknown as SimState;
  OWN.forEach(o => S.P[o] = { q: 0, c: 0 });
  const pnl = (o: Owner) => S.P[o].c + S.P[o].q * S.last;
  const clock = (t: number) => { const m = 555 + (t % 375); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const log = (k: string, msg: string) => { const t = S.cur ? S.cur.t : 0; S.log.unshift({ t, time: clock(t), k, msg }); if (S.log.length > 160) S.log.pop(); if (S.cur) S.cur.ev.push(k); };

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
    c.h = Math.max(c.h, px); c.l = Math.min(c.l, px); c.c = px; c.v += f;
    const b = c.fp[px] || (c.fp[px] = [0, 0]); b[s > 0 ? 0 : 1] += f;
    c.agg[taker] = (c.agg[taker] || 0) + f; c.pas[maker] = (c.pas[maker] || 0) + f; if (fromStop) c.stopV += f;
    if (s > 0) c.buyV += f; else c.sellV += f;
    if (taker !== 'mm') S.flow += s * f * 0.1;
    const buyer = s > 0 ? taker : maker, seller = s > 0 ? maker : taker;
    if (buyer === 'you' || seller === 'you') { if (buyer !== seller) youFill(buyer === 'you' ? 1 : -1, f, px); }
    S.P[buyer].q += f; S.P[buyer].c -= f * px; S.P[seller].q -= f; S.P[seller].c += f * px;
    const pr = S.prints[S.prints.length - 1];
    if (pr && pr.px === px && pr.s === s && pr.o === taker && pr.t === S.step && pr.st === fromStop) pr.f += f;
    else { S.prints.push({ px, f, s, o: taker, m: maker, st: fromStop, t: S.step, time: clock(c.t) }); if (S.prints.length > 60) S.prints.shift(); }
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
        const r = qu[0], f = Math.min(rem, r.q);
        trade(px, f, s, owner, r.o, fromStop); r.q -= f; rem -= f;
        if (r.q === 0) { qu.shift(); S.byId.delete(r.id); }
      }
      if (!qu.length) { book.delete(px); pxs.shift(); }
    }
    return rem;
  }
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
      take(st.o, st.s, st.q, null, true); cq += st.q;
      if (st.cb) st.cb(st);
    }
    if (cq >= 60) log('cascade', `${cq} lots of stop orders triggered near ${fmt(first!)}, turned into market orders and ate through the book; price reached ${fmt(S.last)}`);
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
    const t = S.candles.length;
    S.cur = { t, m: t % 375, day: S.dayN, time: clock(t), o: S.last, h: S.last, l: S.last, c: S.last, v: 0, buyV: 0, sellV: 0, fp: {}, agg: zero(), pas: zero(), stopV: 0, ev: [] };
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
    const liq = clamp((1.55 - S.volEW * 0.5) * S.ctl.mm, 0.15, 2.2);
    if (liq < 0.6 && !S.liqLow) { S.liqLow = true; if (S.candles.length - (S.liqT || -99) > 12) { S.liqT = S.candles.length; log('liq', `Volatility rose, so the market maker thinned its quotes and widened the spread. The book is thin: even small orders move the price now`); } }
    if (liq > 0.85) S.liqLow = false;
    S.liq = liq;
    const half = S.volEW / S.ctl.mm < 1.1 ? 0 : Math.round(S.volEW * 0.7 / S.ctl.mm);
    const center = S.last - inv * 0.025 + clamp(S.flow * 0.12, -3, 3) + clamp((S.fair - S.last) * 0.9, -6, 6);
    const b0 = Math.floor(center) - half, a0 = Math.floor(center) + 1 + half;
    const bf = inv > 320 ? 0.15 : inv > 160 ? 0.5 : 1, af = inv < -320 ? 0.15 : inv < -160 ? 0.5 : 1;
    for (let i = 0; i < 14; i++) {
      const base = (5 + 2.6 * i) * liq;
      limit('mm', 1, b0 - i, Math.max(1, Math.round(base * bf * (0.8 + rnd() * 0.4))), null, true);
      limit('mm', -1, a0 + i, Math.max(1, Math.round(base * af * (0.8 + rnd() * 0.4))), null, true);
    }
  }
  function nzStep() {
    cancelWhere(o => o.o === 'nz' && (o.exp as number) <= S.step);
    for (let k = 0; k < 3; k++) if (rnd() < 0.27) {
      const pb = 0.5 + clamp((S.fair - S.last) / 30, -1, 1) * 0.2;
      market('nz', rnd() < pb ? 1 : -1, ri(1, 7));
    }
    if (rnd() < 0.5) { const s = rnd() < 0.5 ? 1 : -1; limit('nz', s, S.last - s * ri(1, 9), ri(2, 14), { exp: S.step + ri(5, 40) }); }
  }
  function rtCandleStart() {
    S.stops = S.stops.filter(st => st.kind !== 'brk');
    if (S.candles.length < 6) return;
    const sw = swing(rnd() < 0.5 ? 12 : 30);
    if (rnd() < 0.75) { const n = ri(2, 4); for (let i = 0; i < n; i++) addStop('rt', 1, sw.h + ri(1, 3), ri(4, 12), { kind: 'brk', cb: rtBreakout }); }
    if (rnd() < 0.75) { const n = ri(2, 4); for (let i = 0; i < n; i++) addStop('rt', -1, sw.l - ri(1, 3), ri(4, 12), { kind: 'brk', cb: rtBreakout }); }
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
      const s = rnd() < 0.5 + clamp(0.32 * mom * Math.min(1.6, S.ctl.fomo), -0.45, 0.45) ? 1 : -1, q = ri(2, 8);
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
    S.hf = { st: "push", dir, target, spent: 0, budget: 260 * S.ctl.hfAgg };
    S.hfPnl0 = pnl('hf');
    log('push', `Hedge fund${forced ? ' (on your command)' : ''}: expects retail stop-losses ${dir < 0 ? 'below' : 'above'} ${fmt(target)} (${why}). Stops are not visible, so the guess comes from obvious levels. Starts aggressive ${dir < 0 ? 'selling' : 'buying'} to push the price there`);
  }
  function newDay() {
    S.dayN++; S.prevClose = S.last;
    let g = randn() * 0.0045 * S.last; if (rnd() < 0.1) g += (rnd() < 0.5 ? -1 : 1) * ri(60, 150);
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
      log('ice', `Hedge fund (on your command): a hidden large ${a > 0 ? 'BUY' : 'SELL'} iceberg at ${fmt(px)}. Only 40 lots show in the book; it refills as soon as it fills`);
      return null;
    }
    if (name === 'newsNow') { const j = a * ri(25, 45); S.fair += j; log('news', `Breaking news: fair value shifts ${j > 0 ? 'up' : 'down'} (~${Math.abs(j)} pts). The market maker moves its quotes at once and informed traders hit with market orders`); return null; }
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
  const tod = (m: number) => 0.75 + 1.1 * Math.exp(-m / 25) + 0.5 * Math.exp(-(375 - m) / 40);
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
        log('ice', `The hedge fund knows something is coming. A hidden large ${dir < 0 ? 'BUY' : 'SELL'} order (iceberg) at ${fmt(px)}: only 40 lots show and it refills as it fills. The price ${dir < 0 ? 'cannot fall' : 'cannot rise'}: absorption`);
        return;
      }
      const lv = hfLevels().find(l => (l.score as number) >= 4 && Math.abs(l.p - S.last) <= 22 && Math.sign(edge) === -l.side && Math.abs(edge) >= 3);
      if (lv && rnd() < 0.3 * Math.min(2, S.ctl.hfAgg)) { startHunt(lv.side, lv.p, lv.why, false); return; }
      H.until = S.step + Math.round(ri(50, 110) / S.ctl.hfAgg);
      return;
    }
    if (H.st === 'push') {
      const sz = Math.round((ri(5, 10) + Math.floor((H.spent as number) / 80)) * S.ctl.hfAgg);
      market('hf', H.dir as number, sz); H.spent = (H.spent as number) + sz;
      if (!H.pre && Math.abs(S.last - (H.target as number)) <= 4) {
        H.pre = true; const per = Math.ceil(((H.spent as number) + 60) / 3);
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
      if (H.st === 'ice') { cancelWhere(o => o.o === 'hf'); limit('hf', s, H.px as number, 40); }
      else if (q * s < 30) { cancelWhere(o => o.o === 'hf' && o.tag === 'abs'); limit('hf', s, S.last + (H.dir as number), 30, { tag: 'abs' }); }
      const net = (q - (H.q0 || 0)) * s;
      if (S.step >= (H.until as number) || net >= 360) {
        cancelWhere(o => o.o === 'hf');
        if (q * s < 15 && (H.newsAt || (S.fair - S.last) * s < 2)) { H.st = 'exit'; H.exitBy = S.step + 30; log('exit', 'Hedge fund: the absorption did not fill enough, closing the small position'); return; }
        H.st = 'markup'; H.px = S.last; H.until = H.newsAt ? H.newsAt + ri(12, 30) : S.step + ri(50, 100);
        log('markup', `The hedge fund now holds ${Math.abs(q)} lots ${s > 0 ? 'long' : 'short'}, filled cheaply. Now it waits: the market maker will pull the price back toward fair value and retail will ${s > 0 ? 'buy' : 'sell'} the breakout`);
      }
      return;
    }
    if (H.st === 'markup') {
      const s = -(H.dir as number);
      if (q * s < 40) market('hf', s, ri(6, 12)); else if (rnd() < 0.2) market('hf', s, ri(2, 5));
      if (H.newsAt ? S.step >= (H.until as number) : ((S.last - S.fair) * s >= -1 || (S.last - (H.px as number)) * s >= 30 || S.step >= (H.until as number))) {
        H.st = 'exit'; H.exitBy = S.step + ri(60, 100);
        log('exit', `Hedge fund: the price came back. It is quietly exiting by ${s > 0 ? 'selling into the asks above' : 'buying from the bids below'}, handing its position to retail FOMO orders`);
      }
      return;
    }
    if (H.st === 'exit') {
      cancelWhere(o => o.o === 'hf');
      if (Math.abs(q) <= 6) {
        if (q) market('hf', -Math.sign(q), Math.abs(q));
        const made = pnl('hf') - S.hfPnl0;
        log('flat', `Hedge fund flat. P&L of this round ≈ ${made >= 0 ? '+' : ''}${fmt(made)} points×lots`);
        S.hf = { st: 'idle', until: S.step + Math.round(ri(60, 160) / S.ctl.hfAgg) }; return;
      }
      const s = -Math.sign(q);
      if (S.step >= (H.exitBy || 0)) { market('hf', s, Math.min(Math.abs(q), ri(6, 12))); return; }
      const px = s < 0 ? Math.max(bestAsk() || S.last + 1, Math.round(S.fair)) : Math.min(bestBid() || S.last - 1, Math.round(S.fair));
      limit('hf', s, px, Math.min(Math.abs(q), 30));
    }
  }

  // ---------------- Release 3: smart mode ----------------
  const DAY_STEPS = () => S.SPC * S.dayLen;
  const sgn = () => (rnd() < 0.5 ? -1 : 1);
  /** Big Player: an institution working a large order over 30–120 minutes (VWAP-style), toward value with some
   *  trend following. Its buying or selling moves fair value a little (permanent impact), which makes trends. */
  function startProgram(dir: number, fast: boolean, forced: boolean) {
    const k = Math.max(0.2, S.ctl.bp ?? 1);
    const total = Math.round(ri(900, 2600) * k * (fast ? 0.6 : 1));
    const mins = fast ? ri(12, 30) : ri(40, 120), dur = mins * S.SPC;
    if (!S.P.bp) S.P.bp = { q: 0, c: 0 };
    S.bp = { st: 'work', until: 0, dir, total, start: S.step, end: S.step + dur, every: Math.max(1, Math.round(dur / (total / 7))), next: S.step, q0: S.P.bp.q, lastQ: S.P.bp.q, px0: S.last };
    log('bp', `Big Player${forced ? ' (on your command)' : ''}: starts a ${dir > 0 ? 'BUY' : 'SELL'} program of about ${total} lots over ~${mins} minutes, in small slices (VWAP-style)${fast ? ' right at the open' : ''}`);
  }
  function bpStep() {
    const k = S.ctl.bp ?? 1;
    if (!S.P.bp) S.P.bp = { q: 0, c: 0 };
    const B = S.bp || (S.bp = { st: 'idle', until: S.step + ri(300, 1500) });
    if (B.st === 'idle') {
      if (k <= 0 || S.step < B.until) return;
      const cs = S.candles.slice(-120), trend = cs.length > 10 ? cs[cs.length - 1].c - cs[0].o : 0;
      startProgram((S.fair - S.last) * 0.8 + trend * 0.1 + randn() * 12 >= 0 ? 1 : -1, false, false);
      return;
    }
    const dir = B.dir as number, q = S.P.bp.q;
    const filledNow = (q - (B.lastQ as number)) * dir; B.lastQ = q;
    if (filledNow > 0) S.fair += dir * filledNow * 0.035;                 // permanent price impact of real demand/supply
    const done = (q - (B.q0 as number)) * dir, total = B.total as number;
    if (done >= total || S.step > (B.end as number) + 600 || k <= 0) {
      cancelWhere(o => o.o === 'bp');
      log('bpdone', `Big Player: ${dir > 0 ? 'BUY' : 'SELL'} program finished (${Math.max(0, done)} of ${total} lots)`);
      S.bp = { st: 'idle', until: S.step + Math.round(ri(1500, 4500) / Math.max(0.2, k)) };
      return;
    }
    if (S.step < (B.next as number)) return;
    B.next = S.step + (B.every as number) + ri(-1, 2);
    const span = (B.end as number) - (B.start as number), plan = total * Math.min(1, (S.step - (B.start as number)) / span);
    const child = Math.min(total - done, ri(4, 10)), ran = (S.last - (B.px0 as number)) * dir;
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
      log('flash', `Flash move: a large player drives the price ${cl.side > 0 ? 'up' : 'down'} into ${cl.q} lots of stops near ${fmt(cl.ext)}`);
      return;
    }
    const d = dir || sgn(), q = ri(60, 140);
    if (!S.P.bp) S.P.bp = { q: 0, c: 0 };
    market('bp', d, q);
    log('flash', `Flash move${forced ? ' (on your command)' : ''}: a ${q}-lot block ${d > 0 ? 'buy' : 'sell'} sweeps the book; price reaches ${fmt(S.last)}`);
  }
  /** Event frequencies (model estimates, not measured NIFTY data): minor news about 1.5 a day, big news about once
   *  every 12 trading days (40 % of it leaks to the hedge fund first), flash moves about once every 8 trading days. */
  function eventsStep() {
    const nf = S.ctl.news ?? 1, ef = S.ctl.events ?? 1, D = DAY_STEPS();
    if (nf > 0 && rnd() < nf * 1.5 / D) { const j = sgn() * ri(8, 22); S.fair += j; log('news', `Minor news: fair value shifts ${j > 0 ? 'up' : 'down'} about ${Math.abs(j)} pts`); }
    if (nf > 0 && !S.pending && rnd() < nf / (12 * D)) bigNews(sgn(), false);
    if (ef > 0 && rnd() < ef / (8 * D)) flash(0, false);
  }
  function bigNews(dir: number, forced: boolean) {
    const j = dir * ri(90, 190);
    if (!forced && S.ctl.hfOn && rnd() < 0.4) {
      S.pending = { at: S.step + ri(80, 130), j }; if (S.hf.st === 'idle') S.hf.until = 0;
      log('leak', `Only the hedge fund knows: big ${j > 0 ? 'good' : 'bad'} news is coming in about 4–6 minutes`);
      return;
    }
    S.fair += j;
    log('bignews', `Big news${forced ? ' (on your command)' : ''}: fair value jumps ${j > 0 ? 'up' : 'down'} about ${Math.abs(j)} pts. Market makers pull quotes, everyone reprices`);
  }
  function candleClose() {
    const cs = S.candles.slice(-31);
    if (cs.length > 5) {
      const d: number[] = []; for (let i = 1; i < cs.length; i++) d.push(Math.log(cs[i].c / cs[i - 1].c));
      const m = d.reduce((a, b) => a + b, 0) / d.length;
      const sd = Math.sqrt(d.reduce((a, b) => a + (b - m) * (b - m), 0) / d.length);
      S.iv = 0.88 * S.iv + 0.12 * Math.max(0.08, sd * Math.sqrt(375 * 252) * 1.1 + 0.01);
    }
  }
  function step() {
    if (S.ended) return;
    if (S.step % S.SPC === 0) {
      const t = S.candles.length;
      if (t > 0 && t % S.dayLen === 0) newDay();
      newCandle(); rtCandleStart();
    }
    const prev = S.last;
    S.hiStep = S.loStep = prev;
    S.fair += randn() * 2.4 * tod(S.cur!.m) * S.ctl.vol + (S.ctl.drift || 0);
    if (S.ctl.smart) eventsStep();
    else if (!S.pending && rnd() < 0.0009) S.pending = { at: S.step + ri(70, 130), j: (rnd() < 0.5 ? -1 : 1) * ri(18, 40) };
    if (S.pending && S.step >= S.pending.at) { const j = S.pending.j; S.pending = null; S.fair += j; log('news', `News is out: fair value shifts ${j > 0 ? 'up' : 'down'} (~${Math.abs(j)} pts). The market maker moves its quotes that way and informed traders hit with market orders`); }
    mmStep(); nzStep(); rtStep(); hfStep(); if (S.ctl.smart) bpStep();
    S.volEW = 0.94 * S.volEW + 0.06 * Math.abs(S.last - prev);
    S.flow *= 0.9;
    S.step++;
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
    const perMin = thY / (252 * 375);
    return type === 'CE' ? { p: c, d: N(d1), g, th: perMin } : { p, d: N(d1) - 1, g, th: perMin };
  }
  S.fn = { step, market, limit, addStop, cancel, cancelStop, cancelWhere, bestBid, bestAsk, pnl, clock, bs, fmt, clusters, hfLevels, cmd };
  (['mm', 'hf', 'rt', 'nz'] as Owner[]).forEach(o => S.day0[o] = 0);
  return S;
}
