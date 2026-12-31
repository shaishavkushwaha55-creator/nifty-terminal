// NIFTY SIM market: v2 ke market.js ka TypeScript port (Phase 1, 20 Dec 2026).
// Isme: synthetic history, live engine se candles, timeframes, replay cursor,
// option quotes (Black-Scholes) aur paper trading. Kram v2 jaisa, taaki output same rahe.
// History: default (no option) = v2 history (1500 days daily + 20 days 1-min), kept for the v2 parity tests.
// The terminal passes history: "realistic" (5 years of 1-min, see history.ts).
import { genRealisticIntraday, type DayInfo } from './history';
import { MARKETS, fxPrefsOf, type FxPrefs, type MarketDef } from '../markets';
import { LOTS_A_DAY, makeSim, type Candle, type SimState } from './engine';
import { newAccount, ikey as paperIkey, place as paperPlace, check as paperCheck, cancelOrder as paperCancel, closePos as paperClose, setExits as paperExits, moveOrder as paperMove, mtm as paperMtm, stateOf, setState, tidy, type PaperMarket } from './paper';
import type { ExitChange } from '../exits';
import { clockText, dateText, shownZone, two, utcOf, wallOf } from '../time';
import { breath } from '../arena/breath';
import { atAsk, wayOf } from '../arena/prints';
import { OPT_LEVELS, OptionMarket, type OptInst } from '../arena/optionMarket';
import { HISTORY_LOTS } from './history';
import { EVEN, MEAN_FROM, MEAN_MIN, SIM_VOL, TAIL, averaged, bsFull, expiryDays, ivAtMinute, ivAtmAt, lately, minsLeftAt, modelOf, newVol, optionQuote, planned, settledAt, skewIv, stirOf, volAt, volNow, volStep, type OptModel, type Vol, type VolBase } from './pricing';
export { NIGHT_MIN } from './pricing';

export interface Bar {
  g: number; d: number; m: number; o: number; h: number; l: number; c: number; v: number;
  buyV?: number; sellV?: number; stopV?: number; fp?: Record<number, [number, number]> | null;
  agg?: Record<string, number> | null; pas?: Record<string, number> | null; ev?: string[];
  i0?: number; i1?: number; hist?: boolean; k?: string | number;
}
export type Instrument = { type: 'FUT' } | { type: 'CE' | 'PE'; K: number; exp: number };
export interface Quote { /** lots traded today, in the chain (0.42.0) */ v?: number; mid: number; ltp: number; bid: number; ask: number; iv?: number; delta?: number; gamma?: number; theta?: number; vega?: number; T?: number; expired?: boolean }

/* eslint-disable @typescript-eslint/no-explicit-any */
export function makeMarket(seed: number, opt?: { histDays?: number; intraDays?: number; endPrice?: number; lot?: number; history?: 'v2' | 'realistic';
  /** Multiplayer (0.21.0): the live market comes from the gatekeeper's tape (a TapeEngine) instead of the bots. */
  engine?: SimState;
  /** The last history day (default 27 Nov 2026); Multiplayer: the trading day before the competition starts. */
  histEnd?: Date;
  /** Multiplayer: orders are filled by the gatekeeper, never here. */
  remoteFills?: boolean;
  /** Which market (0.40.0): hours, holidays, volume, history… NIFTY unless given. */
  market?: MarketDef;
  /** A competition's own option prices (0.46.0); absent: it began with those from before. */
  prices?: VolBase | null;
  /** A competition with a gap between bid and ask like the real one (0.52.0). */
  spread?: boolean;
  /** On a device: the years before it are left out for now, takeYears() brings them (0.66.1, data/workOut.ts). */
  later?: boolean;
  /** A market in another currency: the rate, the size of a lot, the margin and the contracts a day this world was started with. */
  fx?: FxPrefs }) {
  opt = opt || {}; const def = opt.market ?? MARKETS.nifty, NIFTY = def.id === 'nifty', money = fxPrefsOf(opt.fx, def), perDay = def.volume == null ? null : money.volume;
  let rs = (seed >>> 0) || 1;
  const rnd = () => { rs |= 0; rs = rs + 0x6D2B79F5 | 0; let t = Math.imul(rs ^ rs >>> 15, 1 | rs); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const randn = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  /** INDEX: the minute at which the index closes; a market in which futures and options trade on after it has days of different lengths (0.60.0). */
  const DAY = def.minutes, INDEX = def.index ?? DAY, LATE = INDEX < DAY, OPEN = def.open, ZONE = def.zone, HD = opt.histDays || 1500, HI = opt.intraDays || 20, END_PRICE = opt.endPrice || def.history.to;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  // v2 kept 4 holidays; the terminal (realistic history) uses the real NSE list (nseHolidays.ts)
  const OLD: ReadonlySet<string> | null = opt?.history === 'realistic' ? null : new Set(['2026-12-25', '2027-01-26', '2027-03-04', '2027-03-26']);
  const dkey = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const isTD = (d: Date) => d.getDay() > 0 && d.getDay() < 6 && !(OLD ? OLD.has(dkey(d)) : def.holiday(dkey(d)));

  // ---------- calendar ----------
  const days: Date[] = [];
  { const back: Date[] = []; const d = opt.histEnd ? new Date(opt.histEnd) : new Date(def.history.last + 'T00:00'); while (back.length < HD + HI) { if (isTD(d)) back.push(new Date(d)); d.setDate(d.getDate() - 1); } back.reverse(); days.push(...back); }
  const INTRA0 = HD, LIVE0 = HD + HI;
  function ensureDay(i: number) { while (days.length <= i) { const n = new Date(days[days.length - 1]); do { n.setDate(n.getDate() + 1); } while (!isTD(n)); days.push(n); } }
  ensureDay(LIVE0 + 120);
  /** Minutes of a day's session: some days close early (0.40.0). The minutes after that do not exist: g goes on with the next day. */
  const lens: number[] = [], lenOf = (d: number): number => { if (d < 0) return DAY; const v = lens[d]; if (v !== undefined) return v; ensureDay(d); return lens[d] = def.short(dkey(days[d])) ?? DAY; };
  // ---------- the moment of a minute (0.39.0) ----------
  const opens: number[] = [];
  /** When this minute of the market begins, in UTC (ms). Each day opens by its own zone's clock on its own date. */
  function utc(g: number): number { const d = Math.max(0, Math.floor(g / DAY)); ensureDay(d); let u = opens[d]; if (u === undefined) { const x = days[d]; u = opens[d] = utcOf(ZONE, x.getFullYear(), x.getMonth() + 1, x.getDate(), OPEN); } return u + (g - d * DAY) * 60_000; }
  /** The first minute of the market at or after a moment (a night or a holiday: the next opening). */
  function gAt(ms: number): number { let lo = 0, hi = days.length - 1; while (lo < hi) { const k = (lo + hi + 1) >> 1; if (utc(k * DAY) <= ms) lo = k; else hi = k - 1; } const m = Math.ceil((ms - utc(lo * DAY)) / 60_000); return m >= lenOf(lo) ? (lo + 1) * DAY : lo * DAY + Math.max(0, m); }
  /** The minute of the market before this one: at the opening it is the last of the day before, which may have closed early. */
  const before = (g: number): number => { const d = Math.floor(g / DAY); return g % DAY || d < 1 ? g - 1 : (d - 1) * DAY + lenOf(d - 1) - 1; };
  /** The calendar day of a minute as the player reads it: "2026-11-30". */
  const dayOf = (g: number) => { const w = wallOf(shownZone(), utc(g)); return `${w.y}-${two(w.mo)}-${two(w.d)}`; };
  /** The first minute at or after a date and a time as the player writes them. On a day without trading: the same time on the next day that has some. */
  function minuteFrom(iso: string, time: string): number {
    const at = (day: string) => { const [y, mo, d] = day.split('-').map(Number), [h, m] = time.split(':').map(Number); return gAt(utcOf(shownZone(), y, mo, d, (h || 0) * 60 + (m || 0))); };
    const g = at(iso); return dayOf(g) === iso || (g > 0 && dayOf(before(g)) === iso) ? g : at(dayOf(g));
  }
  /** The same for looking at a chart: after the close it is the last minute of that day, not the next opening. */
  function minuteAt(iso: string, time: string): number { const g = minuteFrom(iso, time); return g % DAY === 0 && g > 0 && dayOf(before(g)) === iso && dayOf(g) !== iso ? before(g) : g; }
  /** Clock and date of a minute as the player reads them (his time zone): "09:15", "22 Dec". after: seconds into the minute. */
  const clock = (g: number, after = 0, seconds = false) => clockText(utc(g) + after * 1000, seconds), date = (g: number, year = false) => dateText(utc(g), year);

  // ---------- synthetic history ----------
  const tod = (m: number) => (m >= INDEX ? TAIL : 0.75 + 1.1 * Math.exp(-m / 25) + 0.5 * Math.exp(-(INDEX - m) / 40));
  let todN = 0; for (let m = 0; m < INDEX; m++) todN += tod(m) ** 2; todN = Math.sqrt(todN / INDEX);
  const rawDaily: { d: number; o: number; h: number; l: number; c: number; v: number }[] = [];
  const rawMin: { d: number; m: number; o: number; h: number; l: number; c: number; v: number }[] = [];
  let lp = 0, vr = 0.0085 ** 2;
  for (let d = 0; d < HD; d++) {
    const sig = Math.sqrt(vr), z = randn() * (rnd() < 0.03 ? 2.4 : 1), r = 0.00038 + sig * z;
    const o = lp + randn() * sig * 0.3, c = lp + r;
    const h = Math.max(o, c) + Math.abs(randn()) * sig * 0.45, l = Math.min(o, c) - Math.abs(randn()) * sig * 0.45;
    rawDaily.push({ d, o, h, l, c, v: Math.round((perDay == null ? INDEX * 95 : perDay * 0.8) * (0.7 + 0.6 * rnd()) * (1 + Math.abs(z) * 0.3)) });
    vr = 0.0000042 + 0.09 * r * r + 0.86 * vr; lp = c;
  }
  let histInfo: DayInfo[] = [];
  // [device: the years before can come later (0.66.1). The bots know nothing of them, they begin at the same price whatever came before
  if (opt.later) rawMin.push({ d: LIVE0 - 1, m: INDEX - 1, o: lp, h: lp, l: lp, c: lp, v: 1 }); else
  // device]
  if (opt?.history === 'realistic') {
    // R3: regimes, day types, gaps, sudden moves, expiry days (see history.ts)
    const g = genRealisticIntraday({ rnd, randn, days, d0: HD, n: HI, DAY: INDEX, tod, todN, lp, vr, isTD, ...(NIFTY ? (LATE ? { len: lenOf } : {}) : { len: lenOf, vol: def.history.vol, expiries: false, busy: def.busy ?? undefined }) });
    if (def.history.from != null) { const N = g.rawMin.length, miss = Math.log(def.history.to / def.history.from) - (g.lp - g.rawMin[0].o); g.rawMin.forEach((b, i) => { const a = miss * i / N, z = miss * (i + 1) / N; b.o += a; b.c += z; b.h += Math.max(a, z); b.l += Math.min(a, z); }); g.lp += miss; }      // both ends of the five years are known: the difference is spread evenly over every minute, far below a day's own movement
    if (perDay != null) { let sum = 0; for (const b of g.rawMin) sum += b.v; const k = perDay * HI / sum; for (const b of g.rawMin) b.v = Math.max(1, Math.round(b.v * k)); }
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
  // [device: what they were made from has done its work (0.66.1)
  rawMin.fill(null as never);
  // device]
  const FIRST_INTRA_G = INTRA0 * DAY;

  // ---------- live engine ----------
  const eng: SimState = opt.engine ?? makeSim(seed * 7 + 3, { start: M[M.length - 1].c, ...(NIFTY ? (LATE ? { market: { DAY, index: INDEX, open: OPEN, len: k => lenOf(LIVE0 + k), busy: null, unit: 1, word: 'lots' } } : {}) : { market: { DAY, open: OPEN, len: k => lenOf(LIVE0 + k), busy: def.busy, unit: perDay == null ? 1 : perDay / LOTS_A_DAY, word: def.unit, ...def.live } }) });
  const starts = [0];
  /** The step with which day k of the private market begins (0.60.0: NIFTY's days have different lengths since August 2026), and how many steps after its day's opening a step comes.
   *  In a competition day k begins at k full days, however long they were. */
  const dayStart = (k: number) => { while (starts.length <= k) starts.push(starts[starts.length - 1] + lenOf(LIVE0 + starts.length - 1) * eng.SPC); return starts[k]; }; let nowK = 0;
  const stepIn = (step: number) => { if (opt!.engine || !LATE) return step % (eng.SPC * DAY); while (dayStart(nowK + 1) <= step) nowK++; while (nowK && dayStart(nowK) > step) nowK--; return step - dayStart(nowK); };
  /** The index has just closed: what expires today is settled at this price, and trades no more. */
  const closed = () => LATE && stepIn(eng.step) >= INDEX * eng.SPC;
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
      if (stops()) hear(14); eng.fn.step(); optStep(); from = to = eng.step * 15; heard = to;
      if (A.orders.length || (A.fx && busy()) || (LATE && stepIn(eng.step) === INDEX * eng.SPC && busy())) { sync(); S.cursor = frontierG(); check(true); }      // a margin account is looked at after every step, so that it does not depend on the speed (0.43.0)
    }
    sync(); S.cursor = frontierG();
  }
  function fwdMinute() {
    if (S.cursor < FIRST_INTRA_G) { const d = Math.floor(S.cursor / DAY) + 1; S.cursor = d * DAY + DAY - 1; if (S.cursor >= FIRST_INTRA_G) S.cursor = FIRST_INTRA_G; return; }
    if (S.cursor < frontierG()) { const i = idxOfG(S.cursor); S.cursor = M[i + 1].g; return; }
    const before = eng.candles.length; let guard = 0;
    while (eng.candles.length === before && guard++ < 200) { eng.fn.step(); optStep(); }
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
  /** Minutes from index i on were filled in later (a competition's order flow): bars that hold them are made again. */
  function touched(i: number) { for (const k in cache) { const b = cache[k].bars; let n = b.length; while (n && (b[n - 1].i1 as number) >= i) n--; if (n === b.length) continue; cache[k].bars = b.slice(0, n); if (!n) cache[k].gen = -1; else cache[k].ci = b[n - 1].i1 as number; } }      // a new list: a chart still holds the old one until it draws again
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
  /** Minute of the session in the market's own time: for what is stored. For the screen: clock(g). */
  const hhmm = (m: number) => { const t = OPEN + m; return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
  const dlabel = (d: number) => { const x = days[d]; return String(x.getDate()).padStart(2, '0') + ' ' + MON[x.getMonth()]; };
  function prevClose() { const n = now(); const d = n.d - 1; if (d < 0) return spot(); if (d < HD) return hDaily[d].c; const i = idxOfG(d * DAY + DAY - 1); return i >= 0 ? M[i].c : spot(); }

  // ---------- options (the model itself is in pricing.ts, shared with the gatekeeper's Multiplayer fills, 0.21.1) ----------
  function expiries() {
    const n = now(); ensureDay(n.d + 80);
    const out: { d: number; monthly: boolean; label?: string }[] = expiryDays(n.d, n.m, i => days[i], isTD);
    out.forEach(e => e.label = dlabel(e.d) + (e.monthly ? ' (M)' : ' (W)'));
    return out;
  }
  function minsLeft(expD: number) { const n = now(); return minsLeftAt(expD, n.d, n.m); }
  // ---------- expiries that are settled at an average (0.62.0: pricing.ts) ----------
  /** The expiry of day d is settled at the average of its last half hour. */
  const meant: boolean[] = [], means = (d: number): boolean => { if (!def.mean || d < INTRA0) return false; ensureDay(d); return meant[d] ??= def.mean(dkey(days[d])); };
  /** What the closing prices of day d add up to from 15:00 up to (without) minute m. */
  let half = { d: -1, i: 0 }; const meanSum = (d: number, m: number): number => { const n = Math.min(m - MEAN_FROM, MEAN_MIN); if (n <= 0) return 0; if (half.d !== d) half = { d, i: idxOfG(d * DAY + MEAN_FROM) }; let s = 0; for (let j = 0; j < n; j++) s += M[half.i + j].c; return s; };
  let kept: [OptModel, OptModel] | null = null; const settled = (P: OptModel): OptModel => { if (!def.mean) return P; if (kept?.[0] !== P) kept = [P, averaged(P, means, meanSum)]; return kept![1]; };
  /** The price at which an expiry that is over was settled; null: at NIFTY's last one. */
  const settles = (expD: number): number | null => (means(expD) ? settledAt(meanSum(expD, MEAN_FROM + MEAN_MIN)) : null);
  /** How options are priced here (0.46.0). A private market changes to the new prices with a setting that is saved with its step, so every device changes at the same moment. */
  const base = (): VolBase | null => (!NIFTY || opt!.history !== 'realistic' ? null : opt!.engine ? opt!.prices ?? null : eng.ctl.iv ? SIM_VOL : null), level = () => (opt!.engine ? eng.vs?.[3] ?? 1 : eng.ctl.vol), model = (): OptModel => { const B = base(); return settled(B ? modelOf(B, level()) : EVEN); };
  function T(expD: number) { const n = now(); return model().time(expD, n.d, n.m); }
  /** Time to expiry at any minute (g, counted like the chart's). */
  const timeAt = (expD: number, g: number) => { const d = Math.floor(g / DAY); return model().time(expD, d, g - d * DAY); };
  // ATM implied volatility (0.15.1): a fixed average, 0.9 per minute over the last 60 minutes, of each minute's
  // 40-minute realised volatility. Before, every read moved the average, so prices depended on how often a screen
  // asked (an open option chain made IV move faster) and two devices could price the same option differently.
  const ivMin = new Map<number, number>();            // completed minutes never change: global minute → its value
  const ivAt = (k: number) => ivAtMinute(k, j => M[j].c, j => M[j].d);
  // Since 0.46.0: what is known after each finished minute (pricing.ts: Vol) is worked out once, from the first candle on, and kept for the first minute of every day.
  // The live market begins with its usual volatility: its bots know nothing of the calm or wild weeks before it. The server of a competition sends what it knows with every answer.
  const known: Vol[] = []; let knew = { i: -1, v: null as Vol | null };
  function volAfter(i: number): Vol {
    if (knew.v && knew.i === i) return knew.v; let j = knew.v && knew.i < i ? knew.i : -1, v = j >= 0 ? knew.v! : null; const k = Math.min(known.length - 1, Math.floor(i / DAY)); if (k >= 0 && k * DAY > j) { j = k * DAY; v = known[k]; }
    while (j < i) { const c = M[++j], p = j && M[j - 1].d === c.d ? M[j - 1].c : null, fresh = !v || (c.d === LIVE0 && p == null); if (fresh) v = newVol(c.o, c.d < LIVE0 ? SIM_VOL : base() ?? SIM_VOL); v = volStep(v!, c.c, p, c.m, c.lv); if (j % DAY === 0) known[j / DAY] = v; }
    knew = { i, v }; return v!;
  }
  /** The base of a day's prices: the years before a competition are those of the private market. */
  const baseOf = (d: number): VolBase => (d < LIVE0 ? SIM_VOL : base() ?? SIM_VOL);
  /** Volatility in minute i. last: the price now, when the minute is still running; undefined: it is over. */
  function volIn(i: number, last?: number, lv?: number): number {
    const c = M[i], B = baseOf(c.d); if (last === undefined) return volNow(volAfter(i), B, c.c, c.c, c.m, c.lv);
    const p = i && M[i - 1].d === c.d ? M[i - 1].c : null; return volNow(i ? volAfter(i - 1) : newVol(c.o, B), B, last, p, c.m, lv ?? c.lv);
  }
  /** Volatility at the last price of the live market. */
  function volLive(): number {
    const i = M.length - 1, B = base()!, s = opt!.engine ? eng.vs : null; if (!s) return volIn(i, eng.last, eng.ctl.vol);
    const c = M[i], p = i && M[i - 1].d === c.d ? M[i - 1].c : null; return volNow({ f: s[0], s: s[1], e: s[2] }, B, eng.last, p, c.m, s[3]);
  }
  function ivAtm() {
    const i = curIdx(); if (base()) return i < 0 ? volNow(newVol(spot(), SIM_VOL), SIM_VOL, spot(), null, 0) : isLive() ? volLive() + (eng.ivx ?? 0) : volIn(i);
    if (i < 0) return ivAt(-1);
    if (ivMin.size > 200000) ivMin.clear();
    const live = isLive(), shift = live ? eng.ivx ?? 0 : 0;
    return shift + ivAtmAt(i, k => {
      const done = k < i || !live; let v = done ? ivMin.get(M[k].g) : undefined;
      if (v === undefined) { v = ivAt(k); if (done) ivMin.set(M[k].g, v); }
      return v;
    });
  }
  /** The volatility of a strike with NIFTY at Sp: since 0.46.0 a lower NIFTY makes options dearer, a higher one cheaper. */
  const ivIf = (Sp: number, a = ivAtm()) => (base() ? volAt(a, spot(), Sp) : a);
  function iv(K: number, Sp: number, expD: number) { const n = now(); return skewIv(ivIf(Sp), K, Sp, expD, n.d, n.m, model()); }
  /** The premium in minute g with NIFTY at Sp then, for a patch. */
  const planAt = (c: { type: 'CE' | 'PE'; K: number; exp: number }, Sp: number, g: number) => { const n = now(); return planned(model(), c, Sp, { d: n.d, m: n.m, g: S.cursor, last: spot(), vol: ivIf(Sp), t: timeAt(c.exp, g) }, g, DAY); };
  function quote(inst: Instrument, atSpot?: number | null): Quote {
    const Sp = atSpot == null ? spot() : atSpot;
    if (inst.type === 'FUT') { const t = !isLive() || atSpot != null ? null : opt!.engine || (NIFTY && !eng.deep) ? eng.touch : [eng.fn.bestBid() ?? Sp - 1, eng.fn.bestAsk() ?? Sp + 1]; return { mid: Sp, bid: t ? t[0] : Sp - 0.5, ask: t ? t[1] : Sp + 0.5, ltp: Sp }; }
    const n = now(), a = ivAtm(), q = optionQuote(inst.type, inst.K, inst.exp, Sp, n.d, n.m, ivIf(Sp, a), model(), !spread() ? undefined : isLive() ? stir(a) : stirOf(baseOf(n.d), a, n.m, 0)); if (atSpot == null && !q.expired && moves() && isLive()) q.ltp = asked(inst, q.T!, beatNow()) ? q.ask : q.bid;
    return q;
  }
  function chain(expD: number, width: number) {
    const Sp = spot(), atm = Math.round(Sp / 50) * 50, rows: { K: number; ce: Quote; pe: Quote }[] = [];
    for (let k = -width; k <= width; k++) { const K = atm + k * 50; const c = quote({ type: 'CE', K, exp: expD }), p = quote({ type: 'PE', K, exp: expD }); if (O && isLive()) { c.v = O.lotsOf({ type: 'CE', K, exp: expD }); p.v = O.lotsOf({ type: 'PE', K, exp: expD }); } rows.push({ K, ce: c, pe: p }); }
    return { atm, rows, spot: Sp };
  }

  // ---------- the size of the real market (0.42.0): options with books of their own, volume in ₹, the depth of a contract ----------
  /** The beats of 0.2 seconds that have gone by since the last step of 3 seconds (0.50.0): the books of that moment are shown, and an order takes from them. The market itself does not know it. */
  let since: () => number = () => 0; const within = (f: () => number) => { since = f; }, look = () => { if (O) O.ahead = since(); return O; };
  /** Where the options traded last (0.51.0, arena/prints.ts): at the bid or at the ask. The private market has it from the step on at which its options trade; a competition when it
   *  began with it: then its screen says which beat it is. null: the last price is the middle of the two. */
  let shown: (() => number) | null = null; const prints = (beat: (() => number) | null) => { shown = beat; };
  const moves = () => (opt!.engine ? !!shown : NIFTY && !!eng.ctl.opt), beatNow = () => (shown ? shown() : eng.step * 15 + since());
  /** The first price of the minute in progress; at its very start the price itself. */
  const first = () => (!eng.cur || (eng.step % eng.SPC === 0 && !(eng as { early?: boolean }).early) ? eng.last : eng.cur.o);
  /** The gap between an option's bid and ask is like the real one (0.52.0): from the step on at which that was set; in a competition when it began with it. */
  const spread = () => (opt!.engine ? !!opt!.spread : NIFTY && !!eng.ctl.spread);
  /** How restless those are who quote options, at this moment of the live market (iv: at-the-money volatility now). The same for all steps of 3 seconds that show the same price. */
  function stir(iv: number): number {
    const at = eng.step % eng.SPC, begun = at !== 0 || !!(eng as { early?: boolean }).early, L = eng.candles, b = Math.floor(stepIn(eng.step) / eng.SPC) ? L[L.length - (begun ? 2 : 1)] : null;
    return stirOf(base() ?? SIM_VOL, iv, eng.cur?.m ?? 0, lately(eng.last - first(), b ? b.c - b.o : 0, at / eng.SPC) / eng.last);
  }
  const asked = (i: OptInst, T: number, beat: number) => atAsk(i.type, i.K, i.exp - LIVE0, eng.last, T, wayOf(eng.last, first()), beat);
  /** The beats that a waiting stop on a premium looks at now, and the last one it has heard. */
  let from = 0, to = 0, heard = 0; const over = () => eng.over ?? stepIn(eng.step) === 0, stops = () => moves() && A.orders.some((o: any) => o.type === 'SL' && o.inst.type !== 'FUT');
  /** The private market's beats up to number b (0 to 14) of the step in progress go by: a stop on a premium hears every trade in them, on a screen that shows ten steps a second
   *  and on one that slept. After the last step of a day nobody trades any more. */
  function hear(b: number) { const at = eng.step * 15 + b; if (at <= heard) return; from = heard + 1; to = at; heard = at; if (stops() && isLive() && !over()) check(); }
  /** The lowest and the highest price of an option in those beats. */
  function range(i: any): [number, number] { const q = quote(i); if (i.type === 'FUT' || !moves() || q.expired) return [q.ltp, q.ltp]; let a = false, b = false; for (let n = from; n <= to && !(a && b); n++) if (asked(i, q.T!, n)) a = true; else b = true; return [b ? q.bid : q.ask, a ? q.ask : q.bid]; }
  let O: OptionMarket | null = null, optFrom = 0, ivNow = { step: -1, last: NaN, v: 0 };
  /** Volatility at the last price of the live market, wherever the chart's cursor stands. */
  const ivLive = () => { if (ivNow.step === eng.step && ivNow.last === eng.last) return ivNow.v; sync(); if (base()) { ivNow = { step: eng.step, last: eng.last, v: volLive() }; return ivNow.v; } const i = M.length - 1, v = ivAtmAt(i, k => { let x = k < i ? ivMin.get(M[k].g) : undefined; if (x === undefined) { x = ivAt(k); if (k < i) ivMin.set(M[k].g, x); } return x; }); ivNow = { step: eng.step, last: eng.last, v }; return v; };
  /** A minute of today that is over, while its option trades are worked out; null: now. */
  let then: { i: number; last: number; m: number; iv: number } | null = null;
  const world = { spot: () => then?.last ?? eng.last, iv: () => then?.iv ?? ivLive(), model, quote: (i: OptInst) => optionQuote(i.type, i.K, i.exp, then?.last ?? eng.last, LIVE0 + eng.cur!.day, then?.m ?? eng.cur!.m, then?.iv ?? ivLive(), model(), !spread() ? undefined : then ? stirOf(base() ?? SIM_VOL, then.iv, then.m, 0) : stir(ivLive())), expiries: (m: number) => { const d = LIVE0 + eng.cur!.day; ensureDay(d + 80); return expiryDays(d, m, i => days[i], isTD); } };
  /** After each step of the live market: what trades in the options. Every day has its own chance, so a market that is opened again works out only the day it is in. */
  function optStep() { const now = optNow(15); if (now) { now.resize(eng.ctl.opt!); now.run(15, 6); now.full(); } }      // full: the player acts between two steps of 3 seconds, so the first price of a book is always the one his ticket shows
  /** The size was set just now: the options trade from this moment on, also while the market is paused. */
  const optSet = () => { ivNow.step = -1; if (!eng.step) return; const now = optNow(0); if (now) { now.resize(eng.ctl.opt!); now.full(); } };
  /** Today's option market. It begins with the day; when the size was set in the middle of one, the minutes before that are worked out first, at their own
   *  prices. ahead: beats of the last step that are still to come. */
  function optNow(ahead: number): OptionMarket | null {
    if (!NIFTY || opt!.engine || !eng.ctl.opt || eng.step <= optFrom) return null; const d = LIVE0 + eng.cur!.day; if (O) O.ahead = 0; if (O && O.d.day === d) return O;
    const at = (stepIn(eng.step - 1) + 1) * 15 - ahead; sync(); const first = M.length - 1 - eng.cur!.m, minute = (i: number) => ({ i, last: M[i].c, m: M[i].m, iv: base() ? volIn(i) : ivAtmAt(i, k => { let x = ivMin.get(M[k].g); if (x === undefined) ivMin.set(M[k].g, x = ivAt(k)); return x; }) });
    if (first < M.length - 1) then = minute(first); O = new OptionMarket({ seed: Math.imul(seed * 31 + d, 0x9E3779B1) >>> 0, want: eng.ctl.opt }, world, A.lot); O.begin(d);
    for (let i = first; i < M.length - 1; i++) { then = minute(i); O.run(300, 120); } then = null; if (at > O.d.bt) O.run(at - O.d.bt, Math.max(1, Math.round((at - O.d.bt) / 2.5))); return O;
  }
  /** The options of the days before this step are not worked out again. */
  const optionsFrom = (step: number) => { optFrom = step; };
  const ft = { day: -1, i: 0, lots: 0, val: 0 }, addFut = (c: Candle) => { let v = 0; for (const p in c.fp) v += (c.fp[p][0] + c.fp[p][1]) * +p; return [c.v, v]; };
  /** Traded today in the live market: futures lots and ₹ crore, option lots and ₹ crore of premium, then what an average day should bring (₹ crore). null: this market has no such size. */
  function turnover(): number[] | null {
    if (!NIFTY || opt!.engine || !eng.ctl.fut || !eng.cur) return null; const n = eng.candles.length - 1, d = eng.cur.day; if (ft.day !== d) { ft.day = d; ft.lots = ft.val = 0; ft.i = n; while (ft.i > 0 && eng.candles[ft.i - 1].day === d) ft.i--; }
    for (; ft.i < n; ft.i++) { const [a, b] = addFut(eng.candles[ft.i]); ft.lots += a; ft.val += b; } const [a, b] = addFut(eng.cur), o = O && O.d.day === LIVE0 + d ? O.today : { lots: 0, crore: 0 };
    return [ft.lots + a, (ft.val + b) * A.lot / 1e7, o.lots, o.crore, eng.ctl.fut, eng.ctl.opt ?? 0];
  }
  /** The order book of a contract: the best n prices of both sides with their lots. null: none is known here. */
  /** Lots, as the player counts them, that one lot of the bots stands for: 1 in NIFTY. */
  const unit = () => (NIFTY ? 1 : (eng.unit ?? 1) / money.lot);
  /** Lots at the l-th price of the futures' book at this moment. s: 1 for a bid. */
  const stands = (s: 1 | -1, p: number, l: number) => Math.max(1, Math.round((s > 0 ? eng.bids : eng.asks).get(p)!.reduce((x, r) => x + r.q, 0) * breath(p, l, s, eng.step * 15 + since())));
  function depth(i: Instrument, n = 20): { b: number[][]; a: number[][] } | null {
    if (!isLive() || opt!.engine) return null; if (i.type !== 'FUT') return look()?.depth(i, n) ?? null; if (!eng.deep) return null;
    const f = (s: 1 | -1) => (s > 0 ? eng.bidPx : eng.askPx).slice(0, n).map((p, l) => { const q = stands(s, p, l); return [p, NIFTY ? q : Math.max(1, Math.round(q * unit()))]; }); return { b: f(1), a: f(-1) };
  }
  /** The average price of a market order of this size in the book as it stands. take: it is done; in the options its lots are gone from the book until the
   *  market makers are back. In the futures nothing moves: the private market must stay the same market when it is worked out again. */
  function dealAt(i: any, side: number, qty: number, best: number, take: boolean): number {
    if (!isLive() || opt!.engine || (i.type === 'FUT' ? !eng.deep : !O)) return best; const lots = qty / A.lot / unit(), s = side > 0 ? 1 as const : -1 as const; let left = lots, val = 0, last = best;
    if (i.type === 'FUT') { let l = 0; for (const p of s > 0 ? eng.askPx : eng.bidPx) { const f = Math.min(left, stands(s > 0 ? -1 : 1, p, l++)); val += f * p; left -= f; last = p; if (left <= 0) break; } }
    else if (look() && O) { for (const [p, x] of O.depth(i, OPT_LEVELS)[s > 0 ? 'a' : 'b']) { const f = Math.min(left, x); val += f * p; left -= f; last = p; if (left <= 0) break; } if (take) O.take('you', i, s, lots); } else return best;
    return lots > 0 ? Math.round((val + left * last) / lots * 1e4) / 1e4 : best;      // a book that is too small: the rest at its last price
  }
  /** Contracts traded today and on an average day, in a market that counts them. null: NIFTY counts lots and ₹ crore (turnover). */
  function contracts(): { n: number; want: number; /** the part of such a day that is over, by its volume */ part: number } | null {
    if (perDay == null || !eng.cur) return null; let n = 0; for (let i = eng.candles.length - 1; i >= 0 && eng.candles[i].day === eng.cur.day; i--) n += eng.candles[i].v;
    const L = lenOf(LIVE0 + eng.cur.day), at = eng.cur.m + ((eng.step - 1) % eng.SPC + 1) / eng.SPC; let a = 0, all = 0; for (let m = 0; m < L; m++) { const w = def.busy?.(m, L) ?? 1; all += w; a += w * Math.max(0, Math.min(1, at - m)); }
    return { n, want: Math.round((eng.ctl.per ?? perDay) * L / DAY), part: a / all };
  }
  // the volume of the simulated years before, on the scale of the live market
  let histV: Uint32Array | null = null, histD: Uint32Array | null = null, histK = 1;
  /** fut: ₹ crore of futures on an average day. The prices stay, only the volume bars change. */
  function historyFor(fut: number) { if (NIFTY) scaleHistory(fut * 1e7 / (M[rawMin.length - 1].c * A.lot) / HISTORY_LOTS); }
  /** The same for a market that counts contracts: so many on an average day. */
  function historyPer(per: number) { if (perDay != null) scaleHistory(per / perDay); }
  function scaleHistory(x: number) {
    const n = rawMin.length, k = Math.round(x * 1000) / 1000; if (!(k > 0) || k === histK) return; histK = k;
    histV ??= Uint32Array.from({ length: n }, (_, i) => M[i].v); histD ??= Uint32Array.from(hDaily, b => b.v); for (let i = 0; i < n; i++) M[i].v = Math.max(1, Math.round(histV[i] * k)); hDaily.forEach((b, i) => { b.v = Math.round(histD![i] * k); }); vw.pv.length = vw.v.length = 0; S.gen++;
  }

  // ---------- paper trading (the account logic is in paper.ts, shared with the gatekeeper's Multiplayer fills, 0.21.1) ----------
  // A.closed: one record per closed (or partly closed) position, for the Paper journal (R4).
  // A.ver goes up on every fill, so the terminal knows when to save.
  const rules = () => ({ rate: money.rate, value: money.rate * def.pointValue * money.lot, min: def.minLot, step: def.lotStep, max: 10_000, margin: money.margin / 100, closeOut: def.closeOut, fee: money.fee });
  const A: any = NIFTY ? newAccount(opt.lot || 65, 500000) : newAccount(1, 500000, rules());
  /** Another rate, lot, margin or commission (0.43.0): only while nothing is open, so that no trade has two (force: another device did it). What is booked stays as it is.
   *  The contracts of a day are not changed here: a market that is opened again begins with those of its start, and later ones are among its recorded changes. */
  function setMoney(p: Partial<FxPrefs>, force = false): string | null { if (!A.fx) return 'This market is in ₹.'; if (!force && busy()) return 'Close your position and cancel your orders first: a trade keeps the rate and the rules it began with.'; Object.assign(money, fxPrefsOf({ ...money, ...p, volume: money.volume }, def)); A.fx = rules(); A.ver++; return null; }
  const ikey = paperIkey;
  const iname = (i: any) => i.type === 'FUT' ? (NIFTY ? 'NIFTY SIM FUT' : def.name) : `NIFTY ${dlabel(i.exp)} ${i.K} ${i.type}`;
  const stamp = () => { const n = now(); return dlabel(n.d) + ' ' + hhmm(n.m); };
  const view: PaperMarket = { spot, quote: (i: any) => quote(i), range, T, stamp, utc: () => utc(S.cursor), cursor: () => S.cursor, iname, strict: true, deal: (i, side, qty, best) => dealAt(i, side, qty, best, true), over: exp => now().d > exp || over() || closed(), settles };
  const place = (o: any): string | null => paperPlace(A, view, o);
  /** `inStep`: right after an engine step, so a NIFTY-level order also triggers on any price traded inside that step
   *  (like a real SL-M order, which triggers on any trade). Elsewhere only the price now counts. */
  function check(inStep = false) {
    if (opt!.remoteFills) return;
    const sp = spot(), hi = inStep ? Math.max(sp, eng.hiStep) : sp, lo = inStep ? Math.min(sp, eng.loStep) : sp;
    paperCheck(A, view, hi, lo);
  }
  const cancelOrder = (id: number) => paperCancel(A, id);
  const closePos = (k: string, qty?: number) => paperClose(A, view, k, qty);
  const setExits = (k: string, e: ExitChange) => paperExits(A, view, k, e), moveOrder = (id: number, e: ExitChange & { price?: number }) => paperMove(A, view, id, e);
  const mtm = () => paperMtm(A, view);
  const busy = () => Object.values(A.pos).some((p: any) => p.q) || A.orders.length > 0;
  /** The paper account as plain data (saved with the market), and putting it back after a reload. */
  const paperState = () => stateOf(A);
  const setPaperState = (st: any) => setState(A, st);
  const tidyPaper = () => tidy(A);

  S.gen = 0;
  // [device: kept.ts (0.66.0)
  /** The engine was just put back to the close of a day that this device kept: its candles take the place of the few that a new market begins with, and what was worked out from those is forgotten. */
  function resumed() {
    M.length = rawMin.length; engN = 0; sync(); S.cursor = frontierG(); O = null; optFrom = eng.step; from = to = heard = eng.step * 15;
    forget(); ivNow.step = ft.day = -1;
  }
  /** What was worked out from the minutes before, by their numbers. */
  function forget() { S.gen++; ivMin.clear(); known.length = 0; knew = { i: -1, v: null }; vw.pv.length = vw.v.length = 0; half = { d: -1, i: 0 }; }
  const yearsOf = () => ({ n: rawMin.length, M, hDaily, histInfo });
  /** The years before it come in front of it (0.66.1). of: a market with the same beginning and with these years, which is of no use any more after this. */
  function takeYears(of: { yearsOf: typeof yearsOf }) {
    const h = of.yearsOf(), live = M.splice(rawMin.length); M.length = 0; for (let i = 0; i < h.n; i++) M.push(h.M[i]); for (const c of live) M.push(c); rawMin.length = h.n; hDaily.splice(0, hDaily.length, ...h.hDaily); histInfo.push(...h.histInfo);
    histV = histD = null; const k = histK; histK = 1; scaleHistory(k); forget();
  }
  // device]
  return { def, fx: money, lenOf, INDEX, stepIn, dayStart, before, histInfo, S, M, days, DAY, OPEN, ZONE, utc, gAt, dayOf, minuteFrom, minuteAt, clock, date, TF, HD, LIVE0, INTRA0, FIRST_INTRA_G, eng, sync, isLive, frontierG, curIdx, idxOfG, liveSteps, fwdMinute, backMinute, setCursor, goLive, bars, touched, vwapAt, spot, now, hhmm, dlabel, prevClose, MON, WD,
    // [device
    resumed, takeYears, yearsOf,
    // device]
    bsFull, expiries, T, timeAt, means, meanSum, settles, planAt, volIn, baseOf, base, minsLeft, iv, ivAtm, quote, chain, turnover, contracts, depth, dealAt, within, prints, moves, spread, hear, optionsFrom, optSet, historyFor, historyPer, setMoney, get options() { return O; }, A, ikey, iname, place, check, cancelOrder, closePos, setExits, moveOrder, mtm, busy, paperState, setPaperState, tidyPaper };
}
export type Market = ReturnType<typeof makeMarket>;
