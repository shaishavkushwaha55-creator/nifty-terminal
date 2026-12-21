// NIFTY SIM market: v2 ke market.js ka TypeScript port (Phase 1, 20 Dec 2026).
// Isme: synthetic history, live engine se candles, timeframes, replay cursor,
// option quotes (Black-Scholes) aur paper trading. Kram v2 jaisa, taaki output same rahe.
// History: default (no option) = v2 history (1500 days daily + 20 days 1-min), kept for the v2 parity tests.
// The terminal passes history: "realistic" (5 years of 1-min, see history.ts).
import { genRealisticIntraday, type DayInfo } from './history';
import { NSE_HOLIDAYS } from './nseHolidays';
import { makeSim, type Candle, type SimState } from './engine';
import { roundTripCharges } from '../calc/charges';

export interface Bar {
  g: number; d: number; m: number; o: number; h: number; l: number; c: number; v: number;
  buyV?: number; sellV?: number; stopV?: number; fp?: Record<number, [number, number]> | null;
  agg?: Record<string, number> | null; pas?: Record<string, number> | null; ev?: string[];
  i0?: number; i1?: number; hist?: boolean; k?: string | number;
}
export type Instrument = { type: 'FUT' } | { type: 'CE' | 'PE'; K: number; exp: number };
export interface Quote { mid: number; ltp: number; bid: number; ask: number; iv?: number; delta?: number; gamma?: number; theta?: number; vega?: number; T?: number; expired?: boolean }

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Trading minutes that one night (or weekend) before expiry counts as: 0.18 of a 375-minute day (0.19.1). */
export const NIGHT_MIN = 67;
export function makeMarket(seed: number, opt?: { histDays?: number; intraDays?: number; endPrice?: number; lot?: number; history?: 'v2' | 'realistic';
  /** Multiplayer (0.21.0): the live market comes from the gatekeeper's tape (a TapeEngine) instead of the bots. */
  engine?: SimState;
  /** The last history day (default 27 Nov 2026); Multiplayer: the trading day before the competition starts. */
  histEnd?: Date;
  /** Multiplayer: orders are filled by the gatekeeper, never here. */
  remoteFills?: boolean }) {
  opt = opt || {};
  let rs = (seed >>> 0) || 1;
  const rnd = () => { rs |= 0; rs = rs + 0x6D2B79F5 | 0; let t = Math.imul(rs ^ rs >>> 15, 1 | rs); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const randn = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const DAY = 375, HD = opt.histDays || 1500, HI = opt.intraDays || 20, END_PRICE = opt.endPrice || 24000;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  // v2 kept 4 holidays; the terminal (realistic history) uses the real NSE list (nseHolidays.ts)
  const HOL: ReadonlySet<string> = opt?.history === 'realistic' ? NSE_HOLIDAYS : new Set(['2026-12-25', '2027-01-26', '2027-03-04', '2027-03-26']);
  const dkey = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const isTD = (d: Date) => d.getDay() > 0 && d.getDay() < 6 && !HOL.has(dkey(d));

  // ---------- calendar ----------
  const days: Date[] = [];
  { const back: Date[] = []; const d = opt.histEnd ? new Date(opt.histEnd) : new Date(2026, 10, 27); while (back.length < HD + HI) { if (isTD(d)) back.push(new Date(d)); d.setDate(d.getDate() - 1); } back.reverse(); days.push(...back); }
  const INTRA0 = HD, LIVE0 = HD + HI;
  function ensureDay(i: number) { while (days.length <= i) { const n = new Date(days[days.length - 1]); do { n.setDate(n.getDate() + 1); } while (!isTD(n)); days.push(n); } }
  ensureDay(LIVE0 + 120);

  // ---------- synthetic history ----------
  const tod = (m: number) => 0.75 + 1.1 * Math.exp(-m / 25) + 0.5 * Math.exp(-(375 - m) / 40);
  let todN = 0; for (let m = 0; m < DAY; m++) todN += tod(m) ** 2; todN = Math.sqrt(todN / DAY);
  const rawDaily: { d: number; o: number; h: number; l: number; c: number; v: number }[] = [];
  const rawMin: { d: number; m: number; o: number; h: number; l: number; c: number; v: number }[] = [];
  let lp = 0, vr = 0.0085 ** 2;
  for (let d = 0; d < HD; d++) {
    const sig = Math.sqrt(vr), z = randn() * (rnd() < 0.03 ? 2.4 : 1), r = 0.00038 + sig * z;
    const o = lp + randn() * sig * 0.3, c = lp + r;
    const h = Math.max(o, c) + Math.abs(randn()) * sig * 0.45, l = Math.min(o, c) - Math.abs(randn()) * sig * 0.45;
    rawDaily.push({ d, o, h, l, c, v: Math.round(DAY * 95 * (0.7 + 0.6 * rnd()) * (1 + Math.abs(z) * 0.3)) });
    vr = 0.0000042 + 0.09 * r * r + 0.86 * vr; lp = c;
  }
  let histInfo: DayInfo[] = [];
  if (opt?.history === 'realistic') {
    // R3: regimes, day types, gaps, sudden moves, expiry days (see history.ts)
    const g = genRealisticIntraday({ rnd, randn, days, d0: HD, n: HI, DAY, tod, todN, lp, vr, isTD });
    for (const b of g.rawMin) rawMin.push(b);
    histInfo = g.info; lp = g.lp; vr = g.vr;
  }
  else for (let k = 0; k < HI; k++) {
    const d = HD + k, sig = Math.sqrt(vr), sm = sig / Math.sqrt(DAY);
    let x = lp + randn() * sig * 0.3;
    for (let m = 0; m < DAY; m++) {
      const f = tod(m) / todN, z = randn() * (rnd() < 0.01 ? 2.5 : 1), r = sm * f * z + 0.00038 / DAY;
      const o = x, c = x + r, h = Math.max(o, c) + Math.abs(randn()) * sm * f * 0.55, l = Math.min(o, c) - Math.abs(randn()) * sm * f * 0.55;
      rawMin.push({ d, m, o, h, l, c, v: Math.round(90 * tod(m) * (0.7 + 0.6 * rnd()) * (1 + Math.abs(z) * 0.4)) });
      x = c;
    }
    const r = x - lp; vr = 0.0000042 + 0.09 * r * r + 0.86 * vr; lp = x;
  }
  const scale = (v: number) => Math.round(END_PRICE * Math.exp(v - lp));
  const hDaily: Bar[] = rawDaily.map(b => ({ g: b.d * DAY, d: b.d, m: 0, o: scale(b.o), h: scale(b.h), l: scale(b.l), c: scale(b.c), v: b.v, hist: true }));
  const M: any[] = rawMin.map(b => { const o = scale(b.o), c = scale(b.c); return { g: b.d * DAY + b.m, d: b.d, m: b.m, o, c, h: Math.max(scale(b.h), o, c), l: Math.min(scale(b.l), o, c), v: b.v, hist: true }; });
  const FIRST_INTRA_G = INTRA0 * DAY;

  // ---------- live engine ----------
  const eng: SimState = opt.engine ?? makeSim(seed * 7 + 3, { start: M[M.length - 1].c });
  let engN = 0;
  function sync() { while (engN < eng.candles.length) { const c: Candle = eng.candles[engN]; c.d = LIVE0 + c.day; c.g = c.d * DAY + c.m; M.push(c); engN++; } }
  if (!opt.engine) for (let i = 0; i < 30 * eng.SPC; i++) eng.fn.step();
  sync();
  const S: { cursor: number; gen: number } = { cursor: M[M.length - 1].g, gen: 0 };
  const frontierG = () => M[M.length - 1].g as number;
  const isLive = () => S.cursor >= frontierG();
  function idxOfG(g: number) { let lo = 0, hi = M.length - 1, r = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (M[mid].g <= g) { r = mid; lo = mid + 1; } else hi = mid - 1; } return r; }
  const curIdx = () => S.cursor < FIRST_INTRA_G ? -1 : idxOfG(S.cursor);

  // ---------- time movement ----------
  /** Runs the live market n steps. With paper orders waiting, they are checked after every step against every price
   *  traded in it (0.15.1): before, they saw only the last price of a whole batch, so at high speed a stop could be
   *  crossed and missed. */
  function liveSteps(n: number) {
    for (let i = 0; i < n; i++) {
      eng.fn.step();
      if (A.orders.length) { sync(); S.cursor = frontierG(); check(true); }
    }
    sync(); S.cursor = frontierG();
  }
  function fwdMinute() {
    if (S.cursor < FIRST_INTRA_G) { const d = Math.floor(S.cursor / DAY) + 1; S.cursor = d * DAY + DAY - 1; if (S.cursor >= FIRST_INTRA_G) S.cursor = FIRST_INTRA_G; return; }
    if (S.cursor < frontierG()) { const i = idxOfG(S.cursor); S.cursor = M[i + 1].g; return; }
    const before = eng.candles.length; let guard = 0;
    while (eng.candles.length === before && guard++ < 200) eng.fn.step();
    sync(); S.cursor = frontierG();
  }
  const MIN_G = 60 * DAY - 1;
  function backMinute() {
    if (S.cursor <= MIN_G) return false;
    if (S.cursor < FIRST_INTRA_G + 0.5 && S.cursor >= FIRST_INTRA_G) { S.cursor = FIRST_INTRA_G - 1; return true; }
    if (S.cursor < FIRST_INTRA_G) { S.cursor = (Math.floor(S.cursor / DAY) - 1) * DAY + DAY - 1; return true; }
    const i = idxOfG(S.cursor); if (i > 0) S.cursor = M[i - 1].g; else S.cursor = FIRST_INTRA_G - 1;
    return true;
  }
  function setCursor(g: number) {
    g = Math.max(MIN_G, Math.min(frontierG(), g));
    if (g < FIRST_INTRA_G) S.cursor = Math.floor(g / DAY) * DAY + DAY - 1; else S.cursor = M[idxOfG(g)].g;
  }
  function goLive() { S.cursor = frontierG(); }

  // ---------- bars per timeframe ----------
  const TF: Record<string, number> = { 1: 1, 5: 5, 15: 15, 60: 60, 240: 240, D: DAY, W: DAY * 5, M: DAY * 21 };
  const cache: Record<string, { bars: Bar[]; ci: number; gen: number }> = {};
  function newBar(c: any, g: number, i: number): Bar {
    return { g, d: c.d, m: c.m, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v, buyV: c.buyV || 0, sellV: c.sellV || 0, stopV: c.stopV || 0,
      fp: c.fp ? Object.assign({}, ...Object.keys(c.fp).map(k => ({ [k]: c.fp[k].slice() }))) : null,
      agg: c.agg ? Object.assign({}, c.agg) : null, pas: c.pas ? Object.assign({}, c.pas) : null, ev: c.ev ? c.ev.slice() : [], i0: i, i1: i, hist: !!c.hist };
  }
  function merge(b: any, c: any, i: number) {
    b.h = Math.max(b.h, c.h); b.l = Math.min(b.l, c.l); b.c = c.c; b.v += c.v; b.i1 = i;
    if (c.fp) { b.buyV += c.buyV; b.sellV += c.sellV; b.stopV += c.stopV; if (!b.fp) b.fp = {}; for (const k in c.fp) { const t = b.fp[k] || (b.fp[k] = [0, 0]); t[0] += c.fp[k][0]; t[1] += c.fp[k][1]; }
      if (c.agg) { if (!b.agg) { b.agg = {}; b.pas = {}; } for (const k in c.agg) { b.agg[k] = (b.agg[k] || 0) + c.agg[k]; b.pas[k] = (b.pas[k] || 0) + c.pas[k]; } } }
    if (c.ev && c.ev.length) b.ev.push(...c.ev);
  }
  function aggIntra(key: string, bucket: (c: any) => number) {
    const ci = curIdx(); let C = cache[key];
    if (!C || ci < C.ci || C.gen !== S.gen) C = cache[key] = { bars: [], ci: -1, gen: S.gen };
    if (ci < 0) { C.bars = []; C.ci = ci; return C.bars; }
    let from = 0;
    if (C.bars.length) { const last = C.bars.pop()!; from = last.i0 as number; }
    for (let i = from; i <= ci; i++) {
      const c = M[i], g = bucket(c), last = C.bars[C.bars.length - 1];
      if (!last || last.g !== g) C.bars.push(newBar(c, g, i)); else merge(last, c, i);
    }
    C.ci = ci; return C.bars;
  }
  function daily(): Bar[] {
    const lastFull = Math.floor((S.cursor + 1) / DAY) - 1;
    const hist = hDaily.slice(0, Math.max(0, Math.min(HD, lastFull + 1)));
    const intra = S.cursor >= FIRST_INTRA_G ? aggIntra('D', c => c.d * DAY) : [];
    return hist.concat(intra);
  }
  function groupBy(bars: Bar[], keyFn: (b: Bar) => string | number) {
    const out: Bar[] = [];
    for (const b of bars) { const k = keyFn(b), last = out[out.length - 1];
      if (!last || last.k !== k) out.push({ k, g: b.g, d: b.d, m: 0, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, buyV: 0, sellV: 0, fp: null, ev: [], hist: true });
      else { last.h = Math.max(last.h, b.h); last.l = Math.min(last.l, b.l); last.c = b.c; last.v += b.v; } }
    return out;
  }
  function weekKey(d: number) { const dt = days[d], mon = new Date(dt); mon.setDate(dt.getDate() - ((dt.getDay() + 6) % 7)); return dkey(mon); }
  function bars(tf: number | string): { bars: Bar[]; n: number } {
    if (tf === 1) { const ci = curIdx(); return { bars: M, n: ci + 1 }; }
    let b: Bar[];
    if (tf === 'D') b = daily();
    else if (tf === 'W') b = groupBy(daily(), x => weekKey(x.d));
    else if (tf === 'M') b = groupBy(daily(), x => days[x.d].getFullYear() * 12 + days[x.d].getMonth());
    else { const n = tf as number; b = aggIntra('t' + tf, c => c.d * DAY + Math.floor(c.m / n) * n); }
    return { bars: b, n: b.length };
  }
  // VWAP (session) for minute bars
  const vw: { pv: number[]; v: number[] } = { pv: [], v: [] };
  function vwapAt(i: number) {
    for (let k = Math.max(0, vw.pv.length - 1); k <= i; k++) {
      const c = M[k], tp = (c.h + c.l + c.c) / 3, newDay = k === 0 || M[k - 1].d !== c.d;
      vw.pv[k] = (newDay ? 0 : vw.pv[k - 1]) + tp * c.v; vw.v[k] = (newDay ? 0 : vw.v[k - 1]) + c.v;
    }
    return vw.v[i] ? vw.pv[i] / vw.v[i] : M[i].c;
  }

  // ---------- clock / price ----------
  function spot(): number { if (isLive()) return eng.last; const i = curIdx(); if (i >= 0) return M[i].c; const d = Math.floor(S.cursor / DAY); return hDaily[Math.min(d, HD - 1)].c; }
  function now() { const d = Math.floor(S.cursor / DAY), m = S.cursor % DAY; return { d, m, date: days[d] }; }
  const hhmm = (m: number) => { const t = 555 + m; return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
  const dlabel = (d: number) => { const x = days[d]; return String(x.getDate()).padStart(2, '0') + ' ' + MON[x.getMonth()]; };
  function prevClose() { const n = now(); const d = n.d - 1; if (d < 0) return spot(); if (d < HD) return hDaily[d].c; const i = idxOfG(d * DAY + DAY - 1); return i >= 0 ? M[i].c : spot(); }

  // ---------- options ----------
  function N(x: number) { const t = 1 / (1 + 0.2316419 * Math.abs(x)), dd = 0.3989423 * Math.exp(-x * x / 2); const p = dd * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; }
  function bsFull(Sp: number, K: number, T: number, iv: number, type: 'CE' | 'PE') {
    if (T <= 0) { const intr = type === 'CE' ? Math.max(0, Sp - K) : Math.max(0, K - Sp); return { p: intr, d: type === 'CE' ? (Sp > K ? 1 : 0) : (Sp < K ? -1 : 0), g: 0, th: 0, vega: 0 }; }
    const v = iv * Math.sqrt(T), d1 = (Math.log(Sp / K) + iv * iv * T / 2) / v, d2 = d1 - v, nd = Math.exp(-d1 * d1 / 2) / 2.5066283;
    const c = Sp * N(d1) - K * N(d2), p = c - Sp + K;
    return { p: Math.max(0, type === 'CE' ? c : p), d: type === 'CE' ? N(d1) : N(d1) - 1, g: nd / (Sp * v), th: -Sp * nd * iv / (2 * Math.sqrt(T)) / 252, vega: Sp * nd * Math.sqrt(T) / 100 };
  }
  function expiries() {
    const n = now(), out: { d: number; monthly: boolean; label?: string }[] = []; ensureDay(n.d + 80);
    const tues: number[] = []; for (let d = n.d; d < n.d + 75; d++) { const x = days[d]; if (x.getDay() === 2 || (x.getDay() === 1 && !isTD(new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1)))) { if (d > n.d || n.m < DAY - 1) tues.push(d); } }
    const lastTue = (d: number) => { const x = days[d]; return !tues.some(t => t > d && days[t].getMonth() === x.getMonth()); };
    tues.slice(0, 4).forEach(d => out.push({ d, monthly: lastTue(d) }));
    let months = 0; for (const d of tues) { if (lastTue(d) && !out.some(e => e.d === d)) { out.push({ d, monthly: true }); } if (lastTue(d) && ++months >= 2) break; }
    out.sort((a, b) => a.d - b.d);
    out.forEach(e => e.label = dlabel(e.d) + (e.monthly ? ' (M)' : ' (W)'));
    return out;
  }
  function minsLeft(expD: number) { const n = now(); return (expD - n.d) * DAY + (DAY - 1 - n.m); }
  // Time to expiry (0.19.1): trading minutes left plus, for every night or weekend still ahead, the share of a day's
  // movement that the sim's own gaps carry (measured on 5 years + 12 sessions: 0.18 of a day a night, 0.19 a weekend).
  // So an option loses some value overnight (it opens lower with NIFTY unchanged); within a session nothing changes.
  function T(expD: number) { const left = minsLeft(expD); return left <= 0 ? 0 : (left + Math.max(0, expD - now().d) * NIGHT_MIN) / (DAY * 252); }
  // ATM implied volatility (0.15.1): a fixed average, 0.9 per minute over the last 60 minutes, of each minute's
  // 40-minute realised volatility. Before, every read moved the average, so prices depended on how often a screen
  // asked (an open option chain made IV move faster) and two devices could price the same option differently.
  const ivMin = new Map<number, number>();            // completed minutes never change: global minute → its value
  function ivAt(k: number) {
    let sd = 0.0085 / Math.sqrt(DAY);
    if (k > 40) { const r: number[] = []; for (let j = k - 39; j <= k; j++) if (M[j].d === M[j - 1].d) r.push(Math.log(M[j].c / M[j - 1].c)); if (r.length > 10) { const mu = r.reduce((a, b) => a + b, 0) / r.length; sd = Math.sqrt(r.reduce((a, b) => a + (b - mu) ** 2, 0) / r.length); } }
    return Math.min(0.6, Math.max(0.09, sd * Math.sqrt(DAY * 252) * 0.72 + 0.02));
  }
  function ivAtm() {
    const i = curIdx();
    if (i < 0) return ivAt(-1);
    if (ivMin.size > 200000) ivMin.clear();
    const live = isLive(); let num = 0, den = 0, w = 1;
    for (let k = i; k >= 0 && k > i - 60; k--, w *= 0.9) {
      const done = k < i || !live; let v = done ? ivMin.get(M[k].g) : undefined;
      if (v === undefined) { v = ivAt(k); if (done) ivMin.set(M[k].g, v); }
      num += w * v; den += w;
    }
    return num / den;
  }
  function iv(K: number, Sp: number, expD: number) { const k = Math.log(K / Sp), td = Math.max(0.3, minsLeft(expD) / DAY); return Math.max(0.05, ivAtm() * (1 + 0.1 * Math.exp(-td / 2)) - 0.6 * k + 4 * k * k); }
  const r05 = (x: number) => Math.round(x * 20) / 20;
  function quote(inst: Instrument, atSpot?: number | null): Quote {
    const Sp = atSpot == null ? spot() : atSpot;
    if (inst.type === 'FUT') { const half = isLive() && atSpot == null ? 0.5 : 0.5; return { mid: Sp, bid: Sp - half, ask: Sp + half, ltp: Sp }; }
    const t = T(inst.exp), vol = iv(inst.K, Sp, inst.exp), g = bsFull(Sp, inst.K, t, vol, inst.type);
    const mid = Math.max(0.05, r05(g.p)), sp = Math.max(0.05, r05(mid * 0.004));
    // theta per day = one session and the night after it (0.19.1), like the patch's Theta/day; on expiry day no night is left
    const perDay = inst.exp > now().d ? (DAY + NIGHT_MIN) / DAY : 1;
    return { mid, ltp: mid, bid: Math.max(0.05, r05(mid - sp / 2)), ask: r05(mid + sp / 2), iv: vol, delta: g.d, gamma: g.g, theta: g.th * perDay, vega: g.vega, T: t, expired: t <= 0 };
  }
  function chain(expD: number, width: number) {
    const Sp = spot(), atm = Math.round(Sp / 50) * 50, rows: { K: number; ce: Quote; pe: Quote }[] = [];
    for (let k = -width; k <= width; k++) { const K = atm + k * 50; rows.push({ K, ce: quote({ type: 'CE', K, exp: expD }), pe: quote({ type: 'PE', K, exp: expD }) }); }
    return { atm, rows, spot: Sp };
  }

  // ---------- paper trading ----------
  // A.closed: one record per closed (or partly closed) position, for the Paper journal (R4).
  // A.ver goes up on every fill, so the terminal knows when to save.
  const A: any = { lot: opt.lot || 65, cash0: 500000, real: 0, pos: {}, orders: [], trades: [], closed: [], nid: 1, cid: 1, ver: 0, log: [] };
  const ikey = (i: any) => i.type === 'FUT' ? 'FUT' : `${i.exp}|${i.K}|${i.type}`;
  const iname = (i: any) => i.type === 'FUT' ? 'NIFTY SIM FUT' : `NIFTY ${dlabel(i.exp)} ${i.K} ${i.type}`;
  const stamp = () => { const n = now(); return dlabel(n.d) + ' ' + hhmm(n.m); };
  /** Zerodha option charges for one closed piece (buy + sell orders). Futures: not counted yet (null). */
  function closeCharges(inst: any, dir: number, entry: number, exit: number, qty: number): number | null {
    if (inst.type === 'FUT') return null;
    const c = dir > 0 ? roundTripCharges(entry, exit, qty) : roundTripCharges(exit, entry, qty);
    return Math.round(c.total * 100) / 100;
  }
  function fill(inst: any, side: number, qty: number, px: number, why?: string) {
    const k = ikey(inst), p = A.pos[k] || (A.pos[k] = { inst, q: 0, avg: 0, real: 0 }), q = p.q;
    if (q === 0 || Math.sign(q) === side) { if (q === 0) { p.t0 = stamp(); p.why0 = why || ''; p.s0 = spot(); p.g0 = S.cursor; p.sAvg = spot(); } else p.sAvg = ((p.sAvg ?? p.s0 ?? spot()) * Math.abs(q) + spot() * qty) / (Math.abs(q) + qty); p.avg = (p.avg * Math.abs(q) + px * qty) / (Math.abs(q) + qty); }
    else {
      const cl = Math.min(qty, Math.abs(q)), dir = Math.sign(q), r = (px - p.avg) * cl * dir; p.real += r; A.real += r;
      A.closed.unshift({ id: A.cid++, name: iname(inst), inst, dir, qty: cl, lots: cl / A.lot, entry: Math.round(p.avg * 100) / 100, exit: px,
        pts: Math.round((px - p.avg) * dir * 100) / 100, gross: Math.round(r * 100) / 100, charges: closeCharges(inst, dir, p.avg, px, cl),
        openedAt: p.t0 || '', closedAt: stamp(), entryWhy: p.why0 || '', exitWhy: why || '', spotIn: p.s0 ?? null, spotOut: spot() });
      if (A.closed.length > 5000) A.closed.pop();
      if (qty > Math.abs(q)) { p.avg = px; p.t0 = stamp(); p.why0 = why || ''; p.s0 = spot(); p.g0 = S.cursor; p.sAvg = spot(); }
    }
    p.q += side * qty; if (p.q === 0) p.avg = 0;
    A.ver++;
    A.trades.unshift({ t: stamp(), name: iname(inst), side, qty, px, why: why || '' }); if (A.trades.length > 200) A.trades.pop();
    if (p.q === 0) A.orders = A.orders.filter((o: any) => !(o.exit && ikey(o.inst) === k));
  }
  function place(o: any): string | null {
    const lots = Math.floor(+o.lots);
    if (!(lots >= 1 && lots <= 200)) return 'Enter 1 to 200 lots.';
    if (o.inst.type !== 'FUT' && T(o.inst.exp) <= 0) return 'This expiry is over. Choose another one.';
    const q = quote(o.inst), qty = lots * A.lot;
    if (o.type === 'LMT' && !(o.px > 0)) return 'Enter a limit price.';
    if (o.type === 'SL') { if (!(o.trig > 0)) return 'Enter a trigger price.'; if (o.side > 0 ? o.trig <= q.ltp : o.trig >= q.ltp) return o.side > 0 ? 'A buy stop order needs a trigger above the LTP.' : 'A sell stop order needs a trigger below the LTP.'; }
    const ord = { id: A.nid++, inst: o.inst, side: o.side, qty, lots, type: o.type, px: o.px, trig: o.trig, tgt: o.tgt || null, sl: o.sl || null, ulTP: o.ulTP || null, ulSL: o.ulSL || null, t: stamp(), src: o.src || '' };
    if (o.type === 'MKT') { exec(ord, o.side > 0 ? q.ask : q.bid); return null; }
    A.orders.push(ord); A.ver++; return null;
  }
  function exec(ord: any, px: number) {
    fill(ord.inst, ord.side, ord.qty, px, ord.exit ? ord.why : ord.src);
    if (ord.exit) { A.orders = A.orders.filter((o: any) => o.grp !== ord.grp); return; }
    const sp = spot(), grp = 'g' + ord.id, base = { inst: ord.inst, side: -ord.side, qty: ord.qty, exit: true, grp, t: stamp() };
    if (ord.tgt) A.orders.push(Object.assign({ id: A.nid++, type: 'LMT', px: ord.tgt, why: 'Target hit' }, base));
    if (ord.sl) A.orders.push(Object.assign({ id: A.nid++, type: 'SL', trig: ord.sl, why: 'Stop-loss hit' }, base));
    if (ord.ulTP) A.orders.push(Object.assign({ id: A.nid++, type: 'ULX', lvl: ord.ulTP, dir: Math.sign(ord.ulTP - sp) || 1, why: 'Nifty target level hit' }, base));
    if (ord.ulSL) A.orders.push(Object.assign({ id: A.nid++, type: 'ULX', lvl: ord.ulSL, dir: Math.sign(ord.ulSL - sp) || -1, why: 'Nifty stop level hit' }, base));
  }
  /** `inStep`: right after an engine step, so a NIFTY-level order also triggers on any price traded inside that step
   *  (like a real SL-M order, which triggers on any trade). Elsewhere only the price now counts. */
  function check(inStep = false) {
    if (opt!.remoteFills) return;
    const sp = spot(), hi = inStep ? Math.max(sp, eng.hiStep) : sp, lo = inStep ? Math.min(sp, eng.loStep) : sp;
    for (const k in A.pos) { const p = A.pos[k]; if (p.q && p.inst.type !== 'FUT' && T(p.inst.exp) <= 0) { const intr = p.inst.type === 'CE' ? Math.max(0, sp - p.inst.K) : Math.max(0, p.inst.K - sp); fill(p.inst, -Math.sign(p.q), Math.abs(p.q), intr, 'Expiry settlement (intrinsic value)'); } }
    for (const o of A.orders.slice()) {
      if (!A.orders.includes(o)) continue;
      if (o.inst.type !== 'FUT' && T(o.inst.exp) <= 0) { A.orders = A.orders.filter((x: any) => x !== o); A.ver++; continue; }
      if (o.type === 'ULX') {
        if (o.dir > 0 ? hi >= o.lvl : lo <= o.lvl) { const q = quote(o.inst); A.orders = A.orders.filter((x: any) => x !== o); exec(o, o.side > 0 ? q.ask : q.bid); }
        continue;
      }
      const q = quote(o.inst);
      if (o.type === 'LMT') { if (o.side > 0 ? q.ask <= o.px : q.bid >= o.px) { A.orders = A.orders.filter((x: any) => x !== o); exec(o, o.side > 0 ? Math.min(q.ask, o.px) : Math.max(q.bid, o.px)); } }
      else if (o.type === 'SL') { if (o.side > 0 ? q.ltp >= o.trig : q.ltp <= o.trig) { A.orders = A.orders.filter((x: any) => x !== o); exec(o, o.side > 0 ? q.ask : q.bid); } }
    }
  }
  function cancelOrder(id: number) { const o = A.orders.find((x: any) => x.id === id); if (!o) return; A.orders = A.orders.filter((x: any) => x !== o && !(o.grp && x.grp === o.grp && o.exit)); A.ver++; }
  function closePos(k: string) { const p = A.pos[k]; if (!p || !p.q) return; const q = quote(p.inst); A.orders = A.orders.filter((o: any) => ikey(o.inst) !== k); fill(p.inst, -Math.sign(p.q), Math.abs(p.q), p.q > 0 ? q.bid : q.ask, 'Manual exit'); }
  function mtm() { let u = 0; for (const k in A.pos) { const p = A.pos[k]; if (p.q) { const q = quote(p.inst); u += (q.ltp - p.avg) * p.q; } } return { real: A.real, unreal: u, total: A.real + u }; }
  const busy = () => Object.values(A.pos).some((p: any) => p.q) || A.orders.length > 0;
  /** The paper account as plain data (saved with the market), and putting it back after a reload. */
  function paperState() { return JSON.parse(JSON.stringify({ real: A.real, pos: A.pos, orders: A.orders, trades: A.trades, closed: A.closed, nid: A.nid, cid: A.cid })); }
  function setPaperState(s: any) {
    if (!s) return;
    const c = JSON.parse(JSON.stringify(s));
    A.real = +c.real || 0; A.pos = c.pos || {}; A.orders = c.orders || []; A.trades = c.trades || []; A.closed = c.closed || [];
    A.nid = c.nid || 1; A.cid = c.cid || 1; A.ver++;
  }

  S.gen = 0;
  return { histInfo, S, M, days, DAY, TF, HD, LIVE0, INTRA0, FIRST_INTRA_G, eng, sync, isLive, frontierG, curIdx, idxOfG, liveSteps, fwdMinute, backMinute, setCursor, goLive, bars, vwapAt, spot, now, hhmm, dlabel, prevClose, MON, WD,
    bsFull, expiries, T, minsLeft, iv, ivAtm, quote, chain, A, ikey, iname, place, check, cancelOrder, closePos, mtm, busy, paperState, setPaperState };
}
export type Market = ReturnType<typeof makeMarket>;
