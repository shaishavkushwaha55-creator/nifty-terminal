// A market made of candles from a file (0.59.0): the same questions as the simulated one (sim/market.ts), answered with what the file has. It stands still: nothing here is live, and
// only a Bar Replay moves through it. The minutes of eighteen years do not lie here at once: day candles of the whole time do, and the minutes of the part that is looked at.
//
//  - Nothing is made up about the price: a minute that is missing in the file is missing here, and what a day candle says comes from its minutes.
//  - NIFTY's options are worked out: from the same model as in SIM, at the volatility that the candles before that moment suggest (vol.ts), with the expiries of that time (plan.ts).
//    What expires is settled as the exchange did it on that day (0.63.0): at the average of NIFTY's last half hour, or at its last price where that was another rule.
import type { Bar, Instrument, Quote } from '../sim/market';
import { cancelOrder, check, closePos, ikey, moveOrder, mtm, newAccount, place as order, setExits, setState, stateOf, type PaperMarket } from '../sim/paper';
import type { ExitChange } from '../exits';
import { halfHour, plannedAt, settledFrom } from '../sim/halfhour';
import { MEAN_FROM, MEAN_MIN, SIM_VOL, averaged, bsFull, modelOf, optionQuote, skewIv, stirOf, volAt } from '../sim/pricing';
import { NIFTY_MEAN, fxDefaults, type FxPrefs, type MarketDef } from '../markets';
import { MON, WD, clockText, dateText, shownZone, two, utcOf, wallOf } from '../time';
import type { Cols } from './pack';
import { packed as accountOut, unpacked as accountIn } from '../real/RealPaper';
import { keptBy, type Kept } from '../real/kept';
import { defOf, expiriesFrom, isoOf, noOf, type Plan } from './plan';
import { VIX_TO_MODEL, pastVol, shareAt } from './vol';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Sessions that began or ended at another hour than usual: day → first minute (since 1970) and length. */
export type OddDays = Record<number, [number, number]>;
export interface PastOptions { plan: Plan; /** its name on the chart */ name?: string; /** a candle for every day: t is the day, v how many minutes it has */ days: Cols; /** steps in 1 */ per: number; odd?: OddDays; fx?: FxPrefs; lot?: number }
const isoDate = (day: number) => { const [y, m, d] = isoOf(day).split('-').map(Number); return new Date(y, m - 1, d); };

export function makePast(o: PastOptions) {
  const P = o.plan, def: MarketDef = { ...defOf(P), ...(P.market === 'nifty' ? { mean: NIFTY_MEAN.mean } : {}), ...(o.name ? { name: o.name } : {}) }, DAY = P.DAY, D = o.days, N = D.n, per = o.per, days: Date[] = [], no: number[] = [], keys: string[] = [], at = new Map<number, number>(), odd = o.odd ?? {}, NIFTY = def.options;
  const add = (x: number) => { at.set(x, no.length); no.push(x); keys.push(isoOf(x)); days.push(isoDate(x)); }; for (let i = 0; i < N; i++) add(D.t[i]);
  /** The calendar goes on after the data: a patch or an option may end there. */
  const grow = (until: () => boolean) => { let x = no.length ? no[no.length - 1] + 1 : 0; for (let k = 0; k < 4_000 && until(); k++, x++) if (P.trades(x)) add(x); }; grow(() => no.length < N + 130); const ensureDay = (i: number) => grow(() => no.length <= i);
  const openMin = (d: number) => odd[no[d]]?.[0] ?? P.openOf(no[d]), openAt = (d: number) => openMin(d) * 60_000, lenOf = (d: number): number => { if (d < 0) return DAY; ensureDay(d); return odd[no[d]]?.[1] ?? P.lenOf(no[d]); };
  function utc(g: number): number { const d = Math.max(0, Math.floor(g / DAY)); ensureDay(d); return openAt(d) + (g - d * DAY) * 60_000; }
  function gAt(ms: number): number { while (no.length && ms > openAt(no.length - 1)) { const n = no.length; grow(() => no.length < n + 60); if (no.length === n) break; } let lo = 0, hi = no.length - 1; while (lo < hi) { const k = (lo + hi + 1) >> 1; if (openAt(k) <= ms) lo = k; else hi = k - 1; } const m = Math.ceil((ms - openAt(lo)) / 60_000); return m >= lenOf(lo) ? (lo + 1) * DAY : lo * DAY + Math.max(0, m); }
  const before = (g: number): number => { const d = Math.floor(g / DAY); return g % DAY || d < 1 ? g - 1 : (d - 1) * DAY + lenOf(d - 1) - 1; }, dayOf = (g: number) => { const w = wallOf(shownZone(), utc(g)); return `${w.y}-${two(w.mo)}-${two(w.d)}`; };
  function minuteFrom(iso: string, time: string): number { const pt = (day: string) => { const [y, mo, d] = day.split('-').map(Number), [h, m] = time.split(':').map(Number); return gAt(utcOf(shownZone(), y, mo, d, (h || 0) * 60 + (m || 0))); }, g = pt(iso); return dayOf(g) === iso || (g > 0 && dayOf(before(g)) === iso) ? g : pt(dayOf(g)); }
  function minuteAt(iso: string, time: string): number { const g = minuteFrom(iso, time); return g % DAY === 0 && g > 0 && dayOf(before(g)) === iso && dayOf(g) !== iso ? before(g) : g; }
  const clock = (g: number, after = 0, seconds = false) => clockText(utc(g) + after * 1000, seconds), date = (g: number, year = true) => dateText(utc(g), year);      // the past has many years: a date without one says too little

  // ---------------------------------------------------------------- candles
  const px = (x: number) => x / per, hDaily: Bar[] = Array.from({ length: N }, (_, i) => ({ g: i * DAY, d: i, m: 0, o: px(D.o[i]), h: px(D.h[i]), l: px(D.l[i]), c: px(D.c[i]), v: 0, hist: true })), M: Bar[] = [], S = { cursor: 0, gen: 0 }; let ver = 0, dry = true;
  const follow = () => { S.cursor = M.length ? M[M.length - 1].g : N ? (N - 1) * DAY + lenOf(N - 1) - 1 : 0; }, standing = new Set<() => () => void>();
  /** Minutes of the file as places on the chart; those outside of a session are left out. */
  function rows(x: Cols): Bar[] {
    const out: Bar[] = []; let day = NaN, d: number | undefined, from = 0, len = 0; for (let i = 0; i < x.n; i++) {
      const t = x.t[i], q = P.dayOf(t); if (q !== day) { day = q; d = at.get(q); if (d !== undefined && d >= N) d = undefined; if (d !== undefined) { from = openMin(d); len = Math.min(DAY, lenOf(d)); } } if (d === undefined) continue; const m = t - from; if (m < 0 || m >= len) continue;
      out.push({ g: d * DAY + m, d, m, o: px(x.o[i]), h: px(x.h[i]), l: px(x.l[i]), c: px(x.c[i]), v: x.v ? x.v[i] : 0, hist: true });
    } return out;
  }
  /** Changes the list of minutes; whoever stands on one of them by its number is asked before, and finds it again. */
  function change(next: (l: Bar[]) => Bar[]) { const after = [...standing].map(f => f()), l = next(M.slice()); M.length = 0; for (const b of l) M.push(b); S.gen++; ver++; vw.pv.length = vw.v.length = 0; hold = null; dry = !M.some(b => b.v > 0); follow(); for (const f of after) f(); }
  /** More minutes, piece by piece in their order; of all that are here then, only those of the days a to b stay. Everything changes at once: nobody sees a gap. */
  function put(list: Cols[], a = -Infinity, b = Infinity) {
    const n: Bar[] = []; for (const x of list) for (const r of rows(x)) n.push(r); if (!n.length && (!M.length || (M[0].d >= a && M[M.length - 1].d <= b))) return;
    change(l => { let all = !n.length ? l : !l.length || n[0].g > l[l.length - 1].g ? l.concat(n) : n[n.length - 1].g < l[0].g ? n.concat(l) : [...new Map([...l, ...n].map(b => [b.g, b])).values()].sort((x, y) => x.g - y.g); if (all.length && (all[0].d < a || all[all.length - 1].d > b)) all = all.filter(x => x.d >= a && x.d <= b); return all; });
  }
  function idxOfG(g: number) { let lo = 0, hi = M.length - 1, r = -1; while (lo <= hi) { const k = (lo + hi) >> 1; if (M[k].g <= g) { r = k; lo = k + 1; } else hi = k - 1; } return r; }
  const curIdx = () => M.length - 1, frontierG = () => S.cursor;
  const TF: Record<string, number> = { 1: 1, 5: 5, 15: 15, 60: 60, 240: 240, D: DAY, W: DAY * 5, M: DAY * 21 }, cache: Record<string, { bars: Bar[]; gen: number }> = {};
  function group(n: number) { const had = cache[n]; if (had?.gen === S.gen) return had.bars; const L: Bar[] = []; for (let i = 0; i < M.length; i++) { const c = M[i], g = c.d * DAY + Math.floor(c.m / n) * n, z = L[L.length - 1]; if (!z || z.g !== g) L.push({ g, d: c.d, m: c.m, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v, i0: i, i1: i, hist: true }); else { if (c.h > z.h) z.h = c.h; if (c.l < z.l) z.l = c.l; z.c = c.c; z.v += c.v; z.i1 = i; } } cache[n] = { bars: L, gen: S.gen }; return L; }
  /** Days: one candle for each of them; those whose minutes are here say which. A day after the last minute counts as later than all of them, so a replay never knows it. */
  let dl: { ver: number; l: Bar[] } | null = null; function daily(): Bar[] {
    if (dl?.ver === ver) return dl.l; const l = hDaily.slice(); if (M.length) { let i = 0; while (i < M.length) { const d = M[i].d; let j = i, v = 0; while (j < M.length && M[j].d === d) v += M[j++].v; l[d] = { ...hDaily[d], v, i0: i, i1: j - 1 }; i = j; } const z = M[M.length - 1].d; for (let d = M[0].d; d < N; d++) if (l[d].i0 == null) { let k = d; while (k < N && l[k].i0 == null) k++; const q = d > z || k >= N ? M.length : l[k].i0!; for (; d < Math.min(k, N); d++) l[d] = { ...hDaily[d], i0: q, i1: q - 1 }; } } dl = { ver, l }; return l;
  }
  const weekKey = (d: number) => no[d] - ((no[d] + 3) % 7 + 7) % 7;      // the Monday of its week
  const by = (l: Bar[], of: (b: Bar) => number) => { const out: Bar[] = []; for (const b of l) { const k = of(b), z = out[out.length - 1]; if (!z || z.k !== k) out.push({ k, g: b.g, d: b.d, m: 0, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, hist: true }); else { z.h = Math.max(z.h, b.h); z.l = Math.min(z.l, b.l); z.c = b.c; z.v += b.v; } } return out; };
  function bars(tf: number | string): { bars: Bar[]; n: number } { if (tf === 1) return { bars: M, n: M.length }; const b = tf === 'D' ? daily() : tf === 'W' ? by(daily(), x => weekKey(x.d)) : tf === 'M' ? by(daily(), x => days[x.d].getFullYear() * 12 + days[x.d].getMonth()) : group(tf as number); return { bars: b, n: b.length }; }
  const vw: { pv: number[]; v: number[] } = { pv: [], v: [] };
  function vwapAt(i: number) { for (let k = Math.max(0, vw.pv.length - 1); k <= i; k++) { const c = M[k], tp = (c.h + c.l + c.c) / 3, fresh = k === 0 || M[k - 1].d !== c.d; vw.pv[k] = (fresh ? 0 : vw.pv[k - 1]) + tp * c.v; vw.v[k] = (fresh ? 0 : vw.v[k - 1]) + c.v; } return vw.v[i] ? vw.pv[i] / vw.v[i] : M[i].c; }
  const spot = () => (M.length ? M[M.length - 1].c : N ? hDaily[N - 1].c : 0), now = () => { const d = Math.floor(S.cursor / DAY); return { d, m: S.cursor - d * DAY, date: days[d] }; }, prevClose = () => { const d = now().d - 1; return d >= 0 && d < N ? hDaily[d].c : spot(); };
  const hhmm = (m: number) => { const t = ((P.open + m) % 1440 + 1440) % 1440; return two(Math.floor(t / 60)) + ':' + two(t % 60); }, dlabel = (d: number) => two(days[d].getDate()) + ' ' + MON[days[d].getMonth()];
  /** What the account writes down for a minute: date and clock of the exchange at that moment ("14 Mar '24 10:35"). Days began at other hours in other years, and a session of NAS100 on the evening before. */
  const stampAt = (g: number, after = 0) => { const w = wallOf(P.zone, utc(g) + after * 60_000); return `${two(w.d)} ${MON[w.mo - 1]} '${two(w.y % 100)} ${two(w.h)}:${two(w.mi)}`; };

  // ---------------------------------------------------------------- NIFTY's options, worked out
  const vol = pastVol({ o: D.o, h: D.h, l: D.l, c: D.c }, N); let hold: { d: number; i0: number; h: Float64Array; l: Float64Array } | null = null;
  /** The highest and lowest prices of a day after each of its minutes. */
  function sofar(i: number) { const d = M[i].d; if (hold && hold.d === d && hold.i0 <= i && hold.i0 + hold.h.length > i) return hold; let a = i, b = i; while (a > 0 && M[a - 1].d === d) a--; while (b + 1 < M.length && M[b + 1].d === d) b++; const h = new Float64Array(b - a + 1), l = new Float64Array(b - a + 1); for (let k = a; k <= b; k++) { h[k - a] = k > a ? Math.max(h[k - a - 1], M[k].h) : M[k].h; l[k - a] = k > a ? Math.min(l[k - a - 1], M[k].l) : M[k].l; } return (hold = { d, i0: a, h, l }); }
  /** How far into a usual day of 375 minutes this one is: days were shorter until 2009. The last minute that a day has is its end. */
  const modelMin = (d: number, m: number) => (m >= lastMin(d) ? 374 : Math.min(373, usual(d, m))), usual = (d: number, m: number) => Math.max(0, m + 375 - lenOf(d));
  /** The last minute that the file has of a day: there it ends. The last day of a file may have been written before its close. */
  const ends = { ver: -1, m: new Map<number, number>() }, lastMin = (d: number) => { if (ends.ver !== ver) { ends.ver = ver; ends.m.clear(); } let z = ends.m.get(d); if (z === undefined) { const i = idxOfG((d + 1) * DAY - 1); const L = lenOf(d) - 1; ends.m.set(d, z = i >= 0 && M[i].d === d && (d < N - 1 || M[i].m > L - 16) ? M[i].m : L); } return z; };
  /** The expiry of day d is settled at the average of its last half hour. */
  const means = (d: number): boolean => { if (!def.mean || d < 0) return false; ensureDay(d); return def.mean(keys[d]); };
  /** What the closing prices of a day add up to from 15:00 up to (without) minute m of a usual day. Its last half hour ends with its session, also on the days that were shorter or longer. */
  const sums = { ver: -1, d: -1, l: [] as (number | null)[] }, meanSum = (d: number, m: number): number => {
    const n = Math.max(0, Math.min(MEAN_MIN, m - MEAN_FROM)); if (!n) return 0; if (sums.ver !== ver || sums.d !== d) { sums.ver = ver; sums.d = d; sums.l = []; } return (sums.l[n] ??= halfHour(M, idxOfG, d, d * DAY + MEAN_FROM + lenOf(d) - 375, m)) ?? n * spot();
  };
  /** What an option of a day that is over was settled at; null: at NIFTY's last price. */
  const settles = (e: number): number | null => (means(e) ? settledFrom(meanSum(e, MEAN_FROM + MEAN_MIN)) : null), model = def.mean ? averaged(modelOf(SIM_VOL), means, meanSum) : modelOf(SIM_VOL);
  /** Volatility at the money in minute i, as MAARG's option prices use it. last: the price now, when the minute is still running. */
  function volIn(i: number, last?: number): number { const c = M[i], q = sofar(i), k = i - q.i0, o0 = M[q.i0].o, run = last !== undefined, h = run ? Math.max(k ? q.h[k - 1] : o0, last, c.o) : q.h[k], l = run ? Math.min(k ? q.l[k - 1] : o0, last, c.o) : q.l[k]; return VIX_TO_MODEL * vol.at(c.d, o0 * per, h * per, l * per, (run ? last : c.c) * per, shareAt(modelMin(c.d, c.m) + (run ? 0 : 1))); }
  const lastOn = (x: number) => { let k = at.get(x); while (k === undefined && x > no[0]) { x--; k = at.get(x); } return k ?? 0; }, reach = (day: number) => grow(() => no[no.length - 1] < day + 140);
  /** The expiries that could be traded in minute m of day d. */
  function expiriesOn(d: number, m: number) { if (!NIFTY) return []; reach(no[d]); return expiriesFrom(no[d], x => no[lastOn(x)]).map(e => ({ d: at.get(e.day)!, monthly: e.monthly })).filter((e, i, l) => (e.d > d || m < lastMin(d)) && l.findIndex(y => y.d === e.d) === i).map(e => ({ ...e, label: dlabel(e.d) + (e.monthly ? ' (M)' : ' (W)') })); }
  const expiries = () => { const n = now(); return expiriesOn(n.d, n.m); }, T = (e: number) => { const n = now(); return model.time(e, n.d, modelMin(n.d, n.m)); }, timeAt = (e: number, g: number) => { const d = Math.floor(g / DAY); ensureDay(d); return model.time(e, d, modelMin(d, g - d * DAY)); };
  const ivAtm = () => (M.length ? volIn(M.length - 1) : N ? VIX_TO_MODEL * vol.end(N - 1) : 0.13), iv = (K: number, Sp: number, e: number) => { const n = now(); return skewIv(volAt(ivAtm(), spot(), Sp), K, Sp, e, n.d, modelMin(n.d, n.m), model); };
  function quote(i: Instrument, atSpot?: number | null): Quote { const Sp = atSpot ?? spot(); if (i.type === 'FUT') return { mid: Sp, bid: Sp - 0.5, ask: Sp + 0.5, ltp: Sp }; const n = now(), a = ivAtm(), m = modelMin(n.d, n.m); return optionQuote(i.type, i.K, i.exp, Sp, n.d, m, volAt(a, spot(), Sp), model, stirOf(SIM_VOL, a, m, 0)); }
  /** The premium in minute g with NIFTY at Sp then, for a patch (sim/market.ts: planAt). */
  const planAt = (c: { type: 'CE' | 'PE'; K: number; exp: number }, Sp: number, g: number) => { const n = now(), d = Math.floor(g / DAY), a = modelMin(n.d, n.m), b = modelMin(d, g - d * DAY); return plannedAt(model, c, Sp, { d: n.d, m: a, last: spot(), vol: volAt(ivAtm(), spot(), Sp) }, { d, m: b, ahead: d === n.d ? b - a : g - S.cursor, t: timeAt(c.exp, g) }); };
  function chain(e: number, width: number) { const Sp = spot(), atm = Math.round(Sp / 50) * 50, rows: { K: number; ce: Quote; pe: Quote }[] = []; for (let k = -width; k <= width; k++) { const K = atm + k * 50; rows.push({ K, ce: quote({ type: 'CE', K, exp: e }), pe: quote({ type: 'PE', K, exp: e }) }); } return { atm, rows, spot: Sp }; }

  // ---------------------------------------------------------------- an account that nothing is ever booked in: orders work in a replay, which has its own
  const money = o.fx ?? fxDefaults(def), A: any = NIFTY ? newAccount(o.lot || 65, 0) : newAccount(1, 0, { rate: money.rate, value: money.rate * def.pointValue * money.lot, min: def.minLot, step: def.lotStep, max: 10_000, margin: money.margin / 100, closeOut: def.closeOut, fee: money.fee }), iname = (i: any) => (i.type === 'FUT' ? (NIFTY ? 'NIFTY FUT' : def.name) : `NIFTY ${dlabel(i.exp)} ${i.K} ${i.type}`), nothing = () => undefined, still = () => 'Start a replay first: orders need a moment of the past.';
  const pm: PaperMarket = { spot, quote: (i: any) => quote(i), T, stamp: () => stampAt(S.cursor, 1), utc: () => utc(S.cursor), cursor: () => S.cursor, iname, strict: true };
  // what the panels read from the simulator's engine: there is none here
  const eng: any = { step: 20, SPC: 20, ctl: {}, candles: [], cur: null, log: [], stops: null, touch: null, get last() { return spot(); }, get hiStep() { return spot(); }, get loStep() { return spot(); }, fn: { toClose: () => 1, step: nothing, cmd: still, bestBid: spot, bestAsk: spot } };
  follow();
  /** The place of a date; a day without trading has none. */
  const dayOn = (iso: string): number | null => { if (!/^\d{4}-\d\d-\d\d$/.test(iso)) return null; const x = noOf(iso); reach(x); return at.get(x) ?? null; }, cal = { keys, dayOn, utc, gAt, ikey: (i: any) => ikey(i) };
  /** How drawings and practice accounts are saved: with the time of the exchange and the dates of expiries. A day has another number as soon as a file with older years is added. */
  const kept: Kept = { ...keptBy(cal), paper: { out: s => accountOut(cal, s), in: s => accountIn(cal, s) } };
  return { def, fx: money, lenOf, before, histInfo: [], S, M, days, DAY, OPEN: P.open, ZONE: P.zone, utc, gAt, dayOf, minuteFrom, minuteAt, clock, date, TF, get HD() { return M.length ? M[0].d : N; }, get INTRA0() { return M.length ? M[0].d : N; }, LIVE0: N, get FIRST_INTRA_G() { return M.length ? M[0].g : 0; }, eng,
    sync: nothing, isLive: () => true, frontierG, curIdx, idxOfG, liveSteps: nothing, fwdMinute: nothing, backMinute: () => false, setCursor: nothing, goLive: nothing, bars, touched: nothing, vwapAt, spot, now, hhmm, dlabel, prevClose, MON, WD,
    bsFull, expiries, T, timeAt, means, meanSum, settles, planAt, volIn, baseOf: () => SIM_VOL, base: () => (NIFTY ? SIM_VOL : null), minsLeft: (e: number) => (e - now().d) * 375 + 374 - modelMin(now().d, now().m), iv, ivAtm, quote, chain, turnover: () => null, contracts: () => null, depth: () => null, dealAt: (_i: Instrument, _side: number, _q: number, best: number) => best, within: nothing, prints: nothing, moves: () => NIFTY, spread: () => NIFTY, hear: nothing, optionsFrom: nothing, optSet: nothing, historyFor: nothing, historyPer: nothing, setMoney: still, options: null,
    A, ikey, iname, place: (x: any) => order(A, pm, x), check: () => check(A, pm, spot(), spot()), cancelOrder: (id: number) => cancelOrder(A, id), closePos: (k: string, qty?: number) => closePos(A, pm, k, qty), setExits: (k: string, e: ExitChange) => setExits(A, pm, k, e), moveOrder: (id: number, e: ExitChange & { price?: number }) => moveOrder(A, pm, id, e), mtm: () => mtm(A, pm), busy: () => false, paperState: () => stateOf(A), setPaperState: (s: any) => setState(A, s), tidyPaper: nothing,
    // ----- only a market from a file has these -----
    plan: P, put, standing, keys, dayOn, kept, /** the file has no volume */ dry: () => dry, /** the last price of the file */ lastClose: N ? px(D.c[N - 1]) : 1, expiriesOn, modelMin, usual, stampAt, /** a minute's own way in a replay depends on its real time, not on its number here */ byTime: true, /** the last minute of the first day that is here: a replay begins after it */ get firstEnd() { let i = 0; while (i + 1 < M.length && M[i + 1].d === M[0].d) i++; return i; }, openAt, /** its days: the first and the last of the data, and the place of a date */ days0: N, dayNo: (d: number) => { ensureDay(d); return no[d]; }, /** the place of the first trading day on or after one */ dayFrom: (day: number) => { let lo = 0, hi = N - 1; while (lo < hi) { const k = (lo + hi) >> 1; if (no[k] >= day) hi = k; else lo = k + 1; } return lo; }, vixLike: (d: number) => vol.end(Math.min(N - 1, d)) };
}
export type PastMarket = ReturnType<typeof makePast>;
