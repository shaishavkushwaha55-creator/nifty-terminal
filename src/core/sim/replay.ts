// Bar Replay (0.27.0): the past of a market, candle by candle, with nothing after the replay's own moment.
// It reads the market's 1-minute candles (shared, never copied or changed) and keeps its own clock, option prices and
// practice account, so the live market, the live paper account and a competition are never touched.
// It needs only 1-minute candles and a list of trading days: SIM and MULTI today, REAL once Kite delivers them.
// Prices use the same option model and account code as everywhere else (pricing.ts, paper.ts).
import type { Bar, Instrument, Market, Quote } from './market';
import { expiryDays, ivAtMinute, ivAtmAt, minsLeftAt, optionQuote, skewIv, timeToExpiry } from './pricing';
import { cancelOrder, check, closePos, mtm, newAccount, place, setState, stateOf, tidy, type PaperMarket } from './paper';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type ReplayTf = number | 'D' | 'W' | 'M';
/** What a saved replay needs to go on: its minute, the last minute its account changed, and the account. */
export interface ReplayState { g: number; lockG: number | null; paper: unknown }

/** The way price is taken to have moved inside a 1-minute candle, whose inside is not recorded: open, then the nearer
 *  extreme, then the other one, then the close (the usual rule of chart back-testers). Decides whether a target or a
 *  stop came first when one minute touched both. */
export function minutePath(b: { o: number; h: number; l: number; c: number }): number[] {
  return b.h - b.o < b.o - b.l ? [b.o, b.h, b.l, b.c] : [b.o, b.l, b.h, b.c];
}

export function makeReplay(mk: Market, o: { capital: number; lot?: number }) {
  const { M, days, DAY, HD, hhmm, dlabel } = mk;
  /** The last finished minute of the market (the minute in progress is not a candle yet). */
  const last = () => { const e = mk.eng, n = M.length - 1; return e.step > 0 && e.step % e.SPC !== 0 ? n - 1 : n; };
  /** The first minute a replay can stand on: the end of the first day that has 1-minute candles. */
  const FIRST = DAY - 1;
  let i = Math.max(FIRST, last());               // the last minute shown
  let px: number | null = null;                  // the price inside minute i while its orders are played
  let lockI = -1;                                // the account changed at this minute: the replay never goes back before it
  const clamp = (j: number) => Math.max(FIRST, Math.min(last(), j));

  const now = () => ({ d: M[i].d as number, m: M[i].m as number, date: days[M[i].d] });
  const spot = (): number => px ?? M[i].c;

  // ---------- candles ----------
  /** One candle from the minutes a..b (the same fields and sums as the market's own candles). */
  function candle(a: number, b: number, g: number): Bar {
    const c0 = M[a];
    const r: any = { g, d: c0.d, m: c0.m, o: c0.o, h: c0.h, l: c0.l, c: c0.c, v: c0.v, buyV: c0.buyV || 0, sellV: c0.sellV || 0, stopV: c0.stopV || 0,
      fp: c0.fp ? Object.fromEntries(Object.keys(c0.fp).map(k => [k, c0.fp[k].slice()])) : null,
      agg: c0.agg ? { ...c0.agg } : null, pas: c0.pas ? { ...c0.pas } : null, ev: c0.ev ? c0.ev.slice() : [], i0: a, i1: a, hist: !!c0.hist };
    for (let j = a + 1; j <= b; j++) {
      const c = M[j];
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
  /** The market's own finished candles up to the replay's moment (shared, so this costs a copy of references), and the
   *  candle the replay stands in built from its minutes so far. */
  function cut(all: Bar[]): Bar[] {
    let lo = 0, hi = all.length - 1, k = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1, b = all[mid]; if (b.i0 == null || b.i0 <= i) { k = mid; lo = mid + 1; } else hi = mid - 1; }
    const b = all[k];
    return b.i1 === i ? all.slice(0, k + 1) : [...all.slice(0, k), candle(b.i0 as number, i, b.g)];
  }
  const cache = new Map<string, { i: number; bars: Bar[] }>();
  function bars(tf: number | string): { bars: Bar[]; n: number } {
    if (tf === 1) return { bars: M, n: i + 1 };
    const c = cache.get(String(tf)); if (c && c.i === i) return { bars: c.bars, n: c.bars.length };
    const b = tf === 'W' ? groupBy(bars('D').bars, x => weekKey(x.d)) : tf === 'M' ? groupBy(bars('D').bars, x => monthKey(x.d)) : cut(mk.bars(tf).bars);
    cache.set(String(tf), { i, bars: b });
    return { bars: b, n: b.length };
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
    const n = now(), out: { d: number; monthly: boolean; label?: string }[] = expiryDays(n.d, n.m, k => days[k], isTD);
    out.forEach(e => { e.label = dlabel(e.d) + (e.monthly ? ' (M)' : ' (W)'); });
    return out;
  }
  const minsLeft = (expD: number) => { const n = now(); return minsLeftAt(expD, n.d, n.m); };
  const T = (expD: number) => { const n = now(); return timeToExpiry(expD, n.d, n.m); };
  const ivMin = new Map<number, number>();
  const close = (j: number) => (j === i && px != null ? px : M[j].c), dayOf = (j: number) => M[j].d;
  let atm: { i: number; px: number | null; v: number } | null = null;
  function ivAtm(): number {
    if (atm && atm.i === i && atm.px === px) return atm.v;
    if (ivMin.size > 200_000) ivMin.clear();
    const v = ivAtmAt(i, k => {
      const done = k < i || px == null; let x = done ? ivMin.get(k) : undefined;
      if (x === undefined) { x = ivAtMinute(k, close, dayOf); if (done) ivMin.set(k, x); }
      return x;
    });
    atm = { i, px, v };
    return v;
  }
  const iv = (K: number, Sp: number, expD: number) => { const n = now(); return skewIv(ivAtm(), K, Sp, expD, n.d, n.m); };
  function quote(inst: Instrument, atSpot?: number | null): Quote {
    const Sp = atSpot == null ? spot() : atSpot;
    if (inst.type === 'FUT') return { mid: Sp, bid: Sp - 0.5, ask: Sp + 0.5, ltp: Sp };
    const n = now();
    return optionQuote(inst.type, inst.K, inst.exp, Sp, n.d, n.m, ivAtm());
  }
  function chain(expD: number, width: number) {
    const Sp = spot(), at = Math.round(Sp / 50) * 50, rows: { K: number; ce: Quote; pe: Quote }[] = [];
    for (let k = -width; k <= width; k++) { const K = at + k * 50; rows.push({ K, ce: quote({ type: 'CE', K, exp: expD }), pe: quote({ type: 'PE', K, exp: expD }) }); }
    return { atm: at, rows, spot: Sp };
  }

  // ---------- the practice account (paper.ts) ----------
  const A: any = newAccount(o.lot || mk.A.lot || 65, o.capital);
  /** The replay's trading day, with the year: replays of different years never mix. */
  const dayStamp = () => { const d = now().date; return `${dlabel(now().d)} '${String(d.getFullYear()).slice(2)}`; };
  /** An order placed between candles is stamped with the clock (10:35 after the 10:34 minute); a fill inside a minute with that minute. */
  const stamp = () => dayStamp() + ' ' + hhmm(now().m + (px == null ? 1 : 0));
  const view: PaperMarket = { spot, quote: (x: any) => quote(x), T, stamp, cursor: () => M[i].g, iname: mk.iname, strict: true };
  const lock = <R>(f: () => R): R => { const v = A.ver, r = f(); if (A.ver !== v) lockI = i; return r; };
  const holds = () => Object.keys(A.pos).some(k => A.pos[k].q);
  const busy = () => holds() || A.orders.length > 0;

  // ---------- time ----------
  /** Plays the inside of minute i for the open orders: along minutePath, stopping exactly on every NIFTY-level exit and at
   *  least every 2 points, so an exit fills at its level and not at the minute's close. */
  function playMinute() {
    const pts = minutePath(M[i]);
    const at = (p: number) => { px = p; check(A, view, p, p); };
    at(pts[0]);
    for (let s = 1; s < pts.length && A.orders.length; s++) {
      const a = pts[s - 1], b = pts[s], n = Math.ceil(Math.abs(b - a) / 2), dir = Math.sign(b - a);
      const levels = (A.orders as any[]).filter(x => x.type === 'ULX' && (x.lvl - a) * dir > 0 && (b - x.lvl) * dir > 0).map(x => x.lvl as number);
      const way = [...levels, ...Array.from({ length: n }, (_, k) => a + (b - a) * (k + 1) / n)].sort((x, y) => (x - y) * dir);
      for (const p of way) { if (!A.orders.length) break; at(p); }
    }
    px = null;
  }
  /** Shows the minutes up to index j (never past the market's last finished minute), playing every order and expiry on the way. */
  function forward(j: number): number {
    j = clamp(j);
    while (i < j) {
      if (!A.orders.length && !holds()) { i = j; break; }
      i++;
      const v = A.ver;
      if (A.orders.length) playMinute();
      if (A.orders.length || (M[i].m === DAY - 1 && holds())) check(A, view, M[i].c, M[i].c);     // the close, and expiry at the end of a day
      if (A.ver !== v) lockI = i;
    }
    return i;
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
  function backTarget(tf: ReplayTf): number | null { const j = candleStart(tf, i) - 1; return j < FIRST || j < lockI ? null : j; }
  /** Puts the replay on minute j without playing anything (only with no position and no order). */
  function seek(j: number) { if (busy()) throw new Error('replay: a position or an order is open'); i = clamp(j); px = null; }

  const off = () => { throw new Error('Not in a replay.'); };
  return {
    ...mk,
    S: { get cursor() { return M[i].g as number; }, gen: 0 },
    isLive: () => true, frontierG: () => M[i].g as number, curIdx: () => i,
    sync: off, liveSteps: off, fwdMinute: off, backMinute: off as () => boolean, setCursor: off, goLive: off,
    bars, spot, now, prevClose, expiries, T, minsLeft, iv, ivAtm, quote, chain, A,
    place: (x: any): string | null => lock(() => place(A, view, x)),
    check: () => lock(() => check(A, view, spot(), spot())),
    cancelOrder: (id: number) => lock(() => cancelOrder(A, id)),
    closePos: (k: string) => lock(() => closePos(A, view, k)),
    mtm: () => mtm(A, view), busy,
    paperState: () => stateOf(A), setPaperState: (st: any) => setState(A, st),
    // ----- only a replay has these -----
    FIRST, last, forward, seek, candleEnd, candleStart, backTarget, dayStamp,
    /** The minute the account last changed (−1: never). */
    lockIndex: () => lockI,
    state: (): ReplayState => ({ g: M[i].g, lockG: lockI < 0 ? null : M[lockI].g, paper: stateOf(A) }),
    restore(s: ReplayState) { i = clamp(mk.idxOfG(s.g)); px = null; lockI = s.lockG == null ? -1 : mk.idxOfG(s.lockG); if (s.paper) { setState(A, s.paper); tidy(A); } }
  };
}
export type ReplayMarket = ReturnType<typeof makeReplay>;
