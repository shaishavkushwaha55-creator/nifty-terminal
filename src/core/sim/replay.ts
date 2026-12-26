// Bar Replay (0.27.0): the past of a market, candle by candle, with nothing after the replay's own moment.
// It reads the market's 1-minute candles (shared, never copied or changed) and keeps its own clock, option prices and
// practice account, so the live market, the live paper account and a competition are never touched.
// It needs only 1-minute candles and a list of trading days: SIM and MULTI today, REAL once Kite delivers them.
// Prices use the same option model and account code as everywhere else (pricing.ts, paper.ts).
// Since 0.34.0 it can stand inside a minute, tick by tick (ticks.ts): the minute in progress and the candle around it on every timeframe
// are as unfinished as a live market's, and a finished one is the market's own candle again.
import type { Bar, Instrument, Market, Quote } from './market';
import type { ExitChange } from '../exits';
import { TICKS, minuteWay, type MinuteWay } from './ticks';
export { TICKS, minutePath } from './ticks';
import { EVEN, MEAN_FROM, averaged, expiryDays, ivAtMinute, ivAtmAt, lately, minsLeftAt, modelOf, optionQuote, skewIv, stirOf, volAt, type OptModel } from './pricing';
import { plannedAt } from './halfhour';
import { atAsk, wayOf } from '../arena/prints';
import { cancelOrder, check, closePos, moveOrder, mtm, newAccount, place, setExits, setState, stateOf, tidy, type PaperMarket } from './paper';
import { keepOld, marginCall, needsMargin } from '../margin';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type ReplayTf = number | 'D' | 'W' | 'M';
/** What a saved replay needs to go on: its minute (and how many of its ticks were shown, when it is not finished), the last minute its account changed, and the account. */
export interface ReplayState { g: number; k?: number; lockG: number | null; paper: unknown }

export function makeReplay(mk: Market, o: { capital: number; lot?: number }) {
  const { M, days, DAY, HD, hhmm, dlabel } = mk;
  /** The last finished minute of the market (the minute in progress is not a candle yet). */
  const last = () => { const e = mk.eng, n = M.length - 1; return e.step > 0 && e.step % e.SPC !== 0 ? n - 1 : n; };
  /** Real prices (core/real/market.ts, 0.57.0): what options cost in the past is worked out there, and older candles can come in front while a replay stands. */
  const R = mk as unknown as { /** a market from a file (core/past/market.ts, 0.59.0): its own expiries, stamps and hours, and a way inside a minute that depends on its real time */ byTime?: boolean; expiriesOn?(d: number, m: number): { d: number; monthly: boolean; label?: string }[]; modelMin?(d: number, m: number): number; /** the same without the rule that the last minute of a day is its end */ usual?(d: number, m: number): number; stampAt?(g: number, after?: number): string; /** a day as days since 1970 */ dayNo?(d: number): number; past?: { prem(c: { type: 'CE' | 'PE'; K: number; exp: number }, S: number, g: number, g0: number): ReturnType<Market['bsFull']> & { iv: number; T: number } }; firstEnd?: number; standing?: Set<() => () => void> }, real = R.past;
  /** The first minute a replay can stand on: the end of the first day that has 1-minute candles. */
  const first = () => R.firstEnd ?? DAY - 1;
  let i = Math.max(first(), last());               // the last minute shown
  let k = TICKS, way: MinuteWay | null = null;   // how much of it: all its ticks, or the first k of its way
  let part: Bar | null = null, seen = 0;         // minute i as far as it is shown (its first `seen` ticks); null when it is finished
  let px: number | null = null;                  // the price inside minute i
  let lockI = -1, lockG: number | null = null;   // the account changed at this minute: the replay never goes back before it. Its place in time counts: a minute of a file may not be here now (0.59.0)
  const mark = () => { lockI = i; lockG = M[i].g as number; };
  const clamp = (j: number) => Math.max(first(), Math.min(last(), j));

  const now = () => ({ d: M[i].d as number, m: M[i].m as number, date: days[M[i].d] });
  const spot = (): number => px ?? M[i].c;

  // ---------- candles ----------
  /** One candle from the minutes a..b (the same fields and sums as the market's own candles). */
  const bar = (j: number): any => (j === i && part ? part : M[j]);
  function candle(a: number, b: number, g: number): Bar {
    const c0 = bar(a);
    const r: any = { g, d: c0.d, m: c0.m, o: c0.o, h: c0.h, l: c0.l, c: c0.c, v: c0.v, buyV: c0.buyV || 0, sellV: c0.sellV || 0, stopV: c0.stopV || 0,
      fp: c0.fp ? Object.fromEntries(Object.keys(c0.fp).map(k => [k, c0.fp[k].slice()])) : null,
      agg: c0.agg ? { ...c0.agg } : null, pas: c0.pas ? { ...c0.pas } : null, ev: c0.ev ? c0.ev.slice() : [], i0: a, i1: a, hist: !!c0.hist };
    for (let j = a + 1; j <= b; j++) {
      const c = bar(j);
      r.h = Math.max(r.h, c.h); r.l = Math.min(r.l, c.l); r.c = c.c; r.v += c.v; r.i1 = j;
      if (c.fp) {
        r.buyV += c.buyV; r.sellV += c.sellV; r.stopV += c.stopV; if (!r.fp) r.fp = {};
        for (const k in c.fp) { const t = r.fp[k] || (r.fp[k] = [0, 0]); t[0] += c.fp[k][0]; t[1] += c.fp[k][1]; }
        if (c.agg) { if (!r.agg) { r.agg = {}; r.pas = {}; } for (const k in c.agg) { r.agg[k] = (r.agg[k] || 0) + c.agg[k]; r.pas[k] = (r.pas[k] || 0) + c.pas[k]; } }
      }
      if (c.ev && c.ev.length) r.ev.push(...c.ev);
    }
    return r;
  }
  const dkey = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const weekKey = (d: number) => { const dt = days[d], mon = new Date(dt); mon.setDate(dt.getDate() - ((dt.getDay() + 6) % 7)); return dkey(mon); };
  const monthKey = (d: number) => days[d].getFullYear() * 12 + days[d].getMonth();
  function groupBy(bars: Bar[], keyFn: (b: Bar) => string | number) {
    const out: Bar[] = [];
    for (const b of bars) {
      const k = keyFn(b), l = out[out.length - 1];
      if (!l || l.k !== k) out.push({ k, g: b.g, d: b.d, m: 0, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, buyV: 0, sellV: 0, fp: null, ev: [], hist: true });
      else { l.h = Math.max(l.h, b.h); l.l = Math.min(l.l, b.l); l.c = b.c; l.v += b.v; }
    }
    return out;
  }
  // One list of candles per timeframe, kept while time goes on: only its last candle is made again with every tick.
  const lists = new Map<string, Bar[]>();
  /** The list for `key` with the first n candles of `all` (the market's own, shared) and then `now`, the candle in progress (null: none). */
  function listOf(key: string, all: Bar[], n: number, now: Bar | null): Bar[] {
    let l = lists.get(key);
    if (!l || l.length > n + 1 || (l.length > 1 && l[0] !== all[0])) { l = all.slice(0, n); lists.set(key, l); }
    else { const from = Math.max(0, l.length - 1); l.length = from; for (let j = from; j < n; j++) l.push(all[j]); }
    if (now) l.push(now); return l;
  }
  /** The market's own finished candles up to the replay's moment, and the candle the replay stands in built from what is shown of it. */
  function cut(tf: string, all: Bar[]): Bar[] {
    let lo = 0, hi = all.length - 1, at = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1, b = all[mid]; if (b.i0 == null || b.i0 <= i) { at = mid; lo = mid + 1; } else hi = mid - 1; }
    const b = all[at];
    return b.i1 === i && !part ? listOf(tf, all, at + 1, null) : listOf(tf, all, at, candle(b.i0 as number, i, b.g));
  }
  const cache = new Map<string, { i: number; k: number; n: number; bars: Bar[] }>();
  function bars(tf: number | string): { bars: Bar[]; n: number } {
    if (tf === 1) return part ? { bars: listOf('1', M as Bar[], i, part), n: i + 1 } : { bars: M, n: i + 1 };
    const c = cache.get(String(tf)); if (c && c.i === i && c.k === k) return { bars: c.bars, n: c.n };
    const b = tf === 'W' ? groupBy(bars('D').bars, x => weekKey(x.d)) : tf === 'M' ? groupBy(bars('D').bars, x => monthKey(x.d)) : cut(String(tf), mk.bars(tf).bars);
    cache.set(String(tf), { i, k, n: b.length, bars: b });
    return { bars: b, n: b.length };
  }
  /** The session's average price by volume up to minute j; inside the minute in progress with what is shown of it. */
  function vwapAt(j: number): number {
    if (j !== i || !part) return mk.vwapAt(j);
    const tp = (part.h + part.l + part.c) / 3; let v = 0; for (let q = j - 1; q >= 0 && M[q].d === M[j].d; q--) v += M[q].v;
    return v + part.v ? ((v ? mk.vwapAt(j - 1) * v : 0) + tp * part.v) / (v + part.v) : part.c;
  }
  function prevClose(): number {
    const d = now().d - 1;
    if (d >= mk.INTRA0) return M[mk.idxOfG(d * DAY + DAY - 1)].c;
    return d >= 0 && d < HD ? mk.bars('D').bars[d].c : spot();
  }

  // ---------- options (pricing.ts) ----------
  let tdN = 0; const td = new Set<string>();
  const isTD = (x: Date) => { for (; tdN < days.length; tdN++) td.add(dkey(days[tdN])); return td.has(dkey(x)); };
  function expiries() {
    const n = now(); if (R.expiriesOn) return R.expiriesOn(n.d, n.m); const out: { d: number; monthly: boolean; label?: string }[] = expiryDays(n.d, n.m, k => days[k], isTD);
    out.forEach(e => { e.label = dlabel(e.d) + (e.monthly ? ' (M)' : ' (W)'); });
    return out;
  }
  /** The minute of a usual day of 375 minutes, for the option prices. */
  const mm = R.modelMin ?? ((_d: number, m: number) => m);
  const minsLeft = (expD: number) => { const n = now(); return minsLeftAt(expD, n.d, mm(n.d, n.m)); };
  /** Options cost here what they cost in the market that is replayed (0.46.0). */
  const model = (d: number): OptModel => settled(mk.base() ? modelOf(mk.baseOf(d), M[i].lv) : EVEN);
  /** An expiry that is settled at the average of its last half hour (0.62.0): the same candles as in the market, up to the minute shown. */
  let kept: [OptModel, OptModel] | null = null; const settled = (P: OptModel): OptModel => { if (!mk.def.mean) return P; if (kept?.[0] !== P) kept = [P, averaged(P, mk.means, sumTo)]; return kept![1]; };
  /** What is behind of it: the closing prices of the minutes before the one that is shown. A day of a file can end before its last minute (0.63.0): for those that are missing its price stands, not the one at which this minute is going to close. */
  const sumTo = (d: number, m: number) => { const c = M[i], u = c.d === d && R.usual ? R.usual(d, c.m) : m; return u >= m ? mk.meanSum(d, m) : mk.meanSum(d, u) + Math.max(0, m - Math.max(u, MEAN_FROM)) * spot(); };
  const T = (expD: number) => { const n = now(); return model(n.d).time(expD, n.d, mm(n.d, n.m)); };
  const timeAt = (expD: number, g: number) => { const d = Math.floor(g / DAY); return model(now().d).time(expD, d, mm(d, g - d * DAY)); };
  const ivMin = new Map<number, number>();
  const close = (j: number) => (j === i && px != null ? px : M[j].c), dayOf = (j: number) => M[j].d;
  let atm: { i: number; px: number | null; b: unknown; v: number } | null = null;
  function ivAtm(): number {
    if (atm && atm.i === i && atm.px === px && atm.b === mk.base()) return atm.v; if (mk.base()) { atm = { i, px, b: mk.base(), v: px == null ? mk.volIn(i) : mk.volIn(i, px) }; return atm.v; }
    if (ivMin.size > 200_000) ivMin.clear();
    const v = ivAtmAt(i, k => {
      const done = k < i || px == null; let x = done ? ivMin.get(k) : undefined;
      if (x === undefined) { x = ivAtMinute(k, close, dayOf); if (done) ivMin.set(k, x); }
      return x;
    });
    atm = { i, px, b: null, v };
    return v;
  }
  const ivIf = (Sp: number, a = ivAtm()) => (mk.base() ? volAt(a, spot(), Sp) : a);
  const iv = (K: number, Sp: number, expD: number) => { const n = now(); return skewIv(ivIf(Sp), K, Sp, expD, n.d, mm(n.d, n.m), model(n.d)); };
  /** The premium in minute g with NIFTY at Sp then, for a patch (market.ts: planAt). */
  const planAt = (c: { type: 'CE' | 'PE'; K: number; exp: number }, Sp: number, g: number) => { const n = now(), d = Math.floor(g / DAY), a = mm(n.d, n.m), b = mm(d, g - d * DAY); return plannedAt(model(n.d), c, Sp, { d: n.d, m: a, last: spot(), vol: ivIf(Sp) }, { d, m: b, ahead: d === n.d ? b - a : g - M[i].g, t: timeAt(c.exp, g) }); };
  function quote(inst: Instrument, atSpot?: number | null): Quote {
    const Sp = atSpot == null ? spot() : atSpot;
    if (inst.type === 'FUT') return { mid: Sp, bid: Sp - 0.5, ask: Sp + 0.5, ltp: Sp };
    if (real) { const x = real.prem(inst, Sp, M[i].g + (px == null ? 1 : 0), M[i].g), p = Math.max(0.05, Math.round(x.p * 20) / 20); return { mid: p, bid: p, ask: p, ltp: p, iv: x.iv, delta: x.d, gamma: x.g, theta: x.th * 252 / 365, vega: x.vega, T: x.T, expired: x.T <= 0 }; }
    const n = now(), a = ivAtm(), q = optionQuote(inst.type, inst.K, inst.exp, Sp, n.d, mm(n.d, n.m), ivIf(Sp, a), model(n.d), mk.spread() ? stir(a) : undefined); if (atSpot == null && !q.expired && mk.moves()) q.ltp = asked(inst, q.T!, tick()) ? q.ask : q.bid;
    return q;
  }
  /** How restless those were who quoted options then (0.52.0). */
  const stir = (iv: number) => { const c = M[i], b = i && M[i - 1].d === c.d ? M[i - 1] : null, S = spot(); return stirOf(mk.baseOf(c.d), iv, mm(c.d, c.m), lately(S - c.o, b ? b.c - b.o : 0, k / TICKS) / S); };
  /** Where an option traded last (0.51.0), as in the market that is replayed: at the bid or at the ask. Here its trades are counted by the ticks of a minute. */
  const tick = () => (R.byTime ? mk.utc(M[i].g) / 60_000 : M[i].g as number) * TICKS + Math.max(0, k - 1), asked = (x: { type: 'CE' | 'PE'; K: number; exp: number }, t: number, n: number) => atAsk(x.type, x.K, R.byTime && R.dayNo ? R.dayNo(x.exp) : x.exp - mk.LIVE0, spot(), t, wayOf(spot(), M[i].o), n);
  /** The lowest and the highest price of an option since a waiting stop looked last: it looks at least at every fourth tick. */
  let ear = 0; const range = (x: any): [number, number] => { const q = quote(x); if (x.type === 'FUT' || q.expired || !mk.moves()) return [q.ltp, q.ltp]; const to = tick(); let a = false, b = false; for (let n = Math.min(to, Math.max(ear + 1, to - 3)); n <= to && !(a && b); n++) if (asked(x, q.T!, n)) a = true; else b = true; return [b ? q.bid : q.ask, a ? q.ask : q.bid]; };
  /** The account looks at the price. edge: the highest or the lowest one of a minute, or its last: there it is seen whether equity still covers the margin (0.65.0), so a margin call depends on the way alone. */
  const heed = (hi: number, lo: number, edge = false) => { check(A, view, hi, lo); if (edge && !A.fx) marginCall(A, { spot, quote, now }, () => check(A, view, spot(), spot())); ear = tick(); };
  function chain(expD: number, width: number) {
    const Sp = spot(), at = Math.round(Sp / 50) * 50, rows: { K: number; ce: Quote; pe: Quote }[] = [];
    for (let k = -width; k <= width; k++) { const K = at + k * 50; rows.push({ K, ce: quote({ type: 'CE', K, exp: expD }), pe: quote({ type: 'PE', K, exp: expD }) }); }
    return { atm: at, rows, spot: Sp };
  }

  // ---------- the practice account (paper.ts) ----------
  const A: any = newAccount(o.lot || mk.A.lot || 65, o.capital, mk.A.fx ? { ...mk.A.fx } : undefined);
  /** The replay's trading day, with the year: replays of different years never mix. */
  const dayStamp = () => { if (R.stampAt) return R.stampAt(M[i].g).slice(0, -6); const d = now().date; return `${dlabel(now().d)} '${String(d.getFullYear()).slice(2)}`; };
  /** The minute with which the options of a day end: its last one, or the one before 15:30 where futures and later options trade on (0.60.0). */
  const INDEX = mk.INDEX ?? DAY, ends = (j: number) => end(j) || M[j].m === INDEX - 1;
  /** An order placed between candles is stamped with the clock (10:35 after the 10:34 minute); a fill inside a minute with that minute. */
  const stamp = () => (R.stampAt ? R.stampAt(M[i].g, px == null ? 1 : 0) : dayStamp() + ' ' + hhmm(now().m + (px == null ? 1 : 0)));
  const view: PaperMarket = { spot, quote: (x: any) => quote(x), range, T, stamp, utc: () => mk.utc(M[i].g) + (px == null ? 60_000 : 0), cursor: () => M[i].g, iname: mk.iname, strict: true, over: exp => { const n = now(); return n.d > exp || n.m >= INDEX || (px == null && ends(i)); }, ...(mk.def.mean ? { settles: mk.settles } : {}) };
  const lock = <R>(f: () => R): R => { const v = A.ver, r = f(); if (A.ver !== v) mark(); return r; };
  const holds = () => Object.keys(A.pos).some(k => A.pos[k].q);
  const busy = () => holds() || A.orders.length > 0;
  /** Something depends on the way inside a minute: a waiting order, or an open position that needs margin (0.43.0: NAS100, 0.65.0: futures and sold options). */
  const watch = () => A.orders.length > 0 || (A.fx ? holds() : needsMargin(A));
  const way1 = (b: Bar) => minuteWay((real || R.byTime ? { ...b, g: mk.utc(b.g) / 60_000 } : b) as any, A.fx ? mk.def.step : undefined), /** the last minute of a day: also when the ones after it are missing in a file */ end = (j: number) => M[j].m === mk.lenOf(M[j].d) - 1 || (j + 1 < M.length && M[j + 1].d !== M[j].d);

  // ---------- time ----------
  const share = (o: Record<string, number> | null | undefined, f: number) => (o ? Object.fromEntries(Object.entries(o).map(([q, x]) => [q, x * f])) : null);
  /** Minute i as it looks after k of its ticks: the price, the high and low so far and the volume so far. */
  function show() {
    const w = way!, c = M[i], P = w.p, f = w.v[k - 1], was = part && part.g === c.g ? part : null; let h = was ? was.h : P[0], l = was ? was.l : P[0];
    for (let q = was ? seen : 0; q < k; q++) { if (P[q] > h) h = P[q]; if (P[q] < l) l = P[q]; } seen = k;
    const fp: any = c.fp ? {} : null; if (fp) for (const q in c.fp) if (+q >= l && +q <= h) fp[q] = [Math.round(c.fp[q][0] * f), Math.round(c.fp[q][1] * f)];
    part = { g: c.g, d: c.d, m: c.m, o: c.o, h, l, c: P[k - 1], v: Math.floor(c.v * f), buyV: Math.floor((c.buyV || 0) * f), sellV: Math.floor((c.sellV || 0) * f), stopV: Math.floor((c.stopV || 0) * f),
      fp, agg: share(c.agg, f) as Bar['agg'], pas: share(c.pas, f) as Bar['pas'], ev: [], hist: !!c.hist };
    px = P[k - 1];
  }
  /** Minute i is over: it is the market's own candle from now on. */
  function finish() { k = TICKS; way = null; part = null; px = null; }
  let halt = false;                              // stop at once when the market closes a position by itself
  /** Where on the chart an order waits: a NIFTY level, or the price of a futures order; null for a premium. */
  const levelOf = (x: any): number | null => (x.type === 'ULX' ? x.lvl : x.inst.type === 'FUT' ? (x.type === 'SL' ? x.trig : x.px) : null);
  const autoExits = () => (A.closed as any[]).filter(t => t.exitWhy !== 'Manual exit').length;
  /** Plays minute i up to tick `to` for the open orders: along its way, exactly on every NIFTY-level exit it crosses, at both extremes and at
   *  every fourth tick. Which moments are looked at depends on the way alone, never on how fast it is played. False: stopped by an exit. */
  function play(to: number): boolean {
    const w = way ?? (way = way1(M[i])), P = w.p, was = halt ? autoExits() : 0;
    const at = (p: number, edge = false) => { px = p; const v = A.ver; heed(p, p, edge); if (A.ver === v) return true; mark(); return !halt || autoExits() === was; };
    while (k < to) {
      if (!watch()) { k = to; break; }
      const p = P[k];
      if (k > 0) {
        const q = P[k - 1], dir = Math.sign(p - q), hit = (A.orders as any[]).map(levelOf).filter((x): x is number => x != null && (x - q) * dir > 0 && (p - x) * dir > 0).sort((x, y) => (x - y) * dir);
        for (const lvl of hit) if (!at(lvl)) { k++; return false; }
      }
      const edge = k === w.a || k === w.b, look = edge || ((!!A.fx || A.orders.length > 0) && (k === 0 || (k + 1) % 4 === 0 || (A.orders as any[]).some(x => levelOf(x) === p))); k++;
      if (look && watch() && !at(p, edge)) return false;
    }
    return true;
  }
  /** The end of minute i: its close, and expiry at the end of a day. */
  function close_() { finish(); const v = A.ver; if (watch() || (ends(i) && holds())) heed(M[i].c, M[i].c, true); if (A.ver !== v) mark(); }
  /** Shows the minutes up to index j (never past the market's last finished minute), playing every order and expiry on the way. */
  function forward(j: number): number {
    j = clamp(j); halt = false;
    if (part && j >= i) { play(TICKS); close_(); }
    while (i < j) {
      if (!A.orders.length && !holds()) { i = j; break; }
      i++; k = 0; way = null; if (watch()) play(TICKS);
      close_();
    }
    finish(); return i;
  }
  /** Goes on by n ticks (0.34.0), minute after minute, like a live market. stop: ends at once where the market closes a position by itself.
   *  Gives how many ticks were played: fewer than n at such an exit, and at the last finished minute of the market. */
  function ticks(n: number, stop = false): number {
    const L = last(); let left = Math.floor(n); halt = stop;
    while (left > 0) {
      if (!part) {
        if (i >= L) break;
        if (left >= TICKS && !A.orders.length && !holds()) { const m = Math.min(Math.floor(left / TICKS), L - i); i += m; left -= m * TICKS; finish(); continue; }      // nobody waits for a price: whole minutes at once
        i++; k = 0; way = null;
      }
      const from = k, to = Math.min(TICKS, k + left), ok = play(to); left -= k - from; way ??= way1(M[i]);
      if (k >= TICKS) { const was = autoExits(); close_(); if (!ok || (stop && autoExits() !== was)) break; } else { show(); if (!ok) break; }
    }
    halt = false; return Math.floor(n) - left;
  }
  const sameCandle = (tf: ReplayTf, a: number, b: number) => {
    const x = M[a], y = M[b];
    if (tf === 'W') return weekKey(x.d) === weekKey(y.d);
    if (tf === 'M') return monthKey(x.d) === monthKey(y.d);
    return x.d === y.d && (tf === 'D' || Math.floor(x.m / tf) === Math.floor(y.m / tf));
  };
  /** The last and the first minute of the candle of this timeframe that holds minute j. */
  function candleEnd(tf: ReplayTf, j: number) { const L = last(); let k = Math.min(j, L); while (k < L && sameCandle(tf, k, k + 1)) k++; return k; }
  function candleStart(tf: ReplayTf, j: number) { let k = j; while (k > 0 && sameCandle(tf, k - 1, j)) k--; return k; }
  /** Where one candle back ends; null when the replay cannot go there (the first day, or a trade or order in between). */
  function backTarget(tf: ReplayTf): number | null { const j = candleStart(tf, i) - 1; return j < first() || j < lockI ? null : j; }
  /** Puts the replay on minute j without playing anything (only with no position and no order). */
  function seek(j: number) { if (busy()) throw new Error('replay: a position or an order is open'); i = clamp(j); finish(); }

  const off = () => { throw new Error('Not in a replay.'); };
  // older candles come in front of the others: the replay stands on the same minute, which has another number now. Other months of a file take the place of these (0.59.0): then it stands on the minute that is nearest.
  let shifted: (n: number) => void = () => undefined; const stand = () => { const g = M[i]?.g as number | undefined, was = i; return () => { if (g === undefined || !M.length) return; i = clamp(mk.idxOfG(g)); if (M[i].g !== g) finish(); lockI = lockG == null ? -1 : mk.idxOfG(lockG); lists.clear(); cache.clear(); ivMin.clear(); atm = null; if (i !== was) shifted(i - was); }; }; R.standing?.add(stand);
  return {
    ...mk,
    S: { get cursor() { return M[i].g as number; }, gen: 0 },
    isLive: () => true, frontierG: () => M[i].g as number, curIdx: () => i,
    sync: off, liveSteps: off, fwdMinute: off, backMinute: off as () => boolean, setCursor: off, goLive: off,
    bars, spot, now, vwapAt, prevClose, expiries, T, timeAt, planAt, minsLeft, iv, ivAtm, quote, chain, A,
    place: (x: any): string | null => lock(() => place(A, view, x)),
    check: () => lock(() => heed(spot(), spot())),
    cancelOrder: (id: number) => lock(() => cancelOrder(A, id)),
    closePos: (k: string, qty?: number) => lock(() => closePos(A, view, k, qty)),
    setExits: (k: string, e: ExitChange) => lock(() => setExits(A, view, k, e)), moveOrder: (id: number, e: ExitChange & { price?: number }) => lock(() => moveOrder(A, view, id, e)),
    mtm: () => mtm(A, view), busy,
    paperState: () => stateOf(A), setPaperState: (st: any) => setState(A, st),
    // ----- only a replay has these -----
    get FIRST() { return first(); }, /** the minutes got other numbers */ onShift(f: (n: number) => void) { shifted = f; }, /** closed for good */ leave() { R.standing?.delete(stand); }, last, forward, ticks, seek, candleEnd, candleStart, backTarget, dayStamp,
    /** How many ticks of the last minute are shown (TICKS: it is finished). */
    shown: () => k,
    /** The minute the account last changed (−1: never), and its place in time (null: never). */
    lockIndex: () => lockI, lockedAt: () => lockG,
    state: (): ReplayState => ({ g: M[i].g, ...(part ? { k } : {}), lockG, paper: { ...stateOf(A), ...(A.fx ? {} : { mg: 1 }) } }),      // mg: margin was blocked when it was saved (0.65.0)
    restore(s: ReplayState) { i = clamp(mk.idxOfG(s.g)); finish(); if (s.k && s.k > 0 && s.k < TICKS && M[i].g === s.g) { k = Math.floor(s.k); way = way1(M[i]); show(); } lockG = s.lockG ?? null; lockI = lockG == null ? -1 : mk.idxOfG(lockG); if (s.paper) { setState(A, s.paper); tidy(A); if (!A.fx && !(s.paper as { mg?: number }).mg) keepOld(A, { spot, quote, now }); } }
  };
}
export type ReplayMarket = ReturnType<typeof makeReplay>;
