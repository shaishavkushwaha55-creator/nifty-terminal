// The real market on MAARG's chart (0.57.0): the same questions as the simulated one (sim/market.ts), answered with what a broker sends. Candles of days and of minutes, the
// price of this moment, and the real quotes of the options. Nothing here is made up: a minute that nobody sent is not there.
//
//  - Only what a price implies is worked out here: the forward from calls and puts of one strike, volatility from the premium, the Greeks, and for a patch what a premium would be
//    at another level of the index and at another time (at the volatility it has now).
//  - The minute in progress is built from the live prices. When it is over, the broker's own candle takes its place (put): what a live line has missed is right a few seconds later.
//  - Two accounts in the same form as everywhere: `own` is what he holds at his broker, only to look at; `A` is a paper account on these prices (0.58.0), which fills at the bid and
//    the ask of the exchange. It is there only when the broker allows paper trading with its prices (core/real/RealPaper.ts). No order ever leaves MAARG.
import { NSE_HOLIDAYS } from '../sim/nseHolidays';
import type { Bar, Instrument, Quote } from '../sim/market';
import { cancelOrder, check, closePos, ikey, moveOrder, mtm, newAccount, place as order, setExits, setState, stateOf, type PaperMarket } from '../sim/paper';
import type { ExitChange } from '../exits';
import { halfHour, settledFrom } from '../sim/halfhour';
import { MEAN_FROM, MEAN_MIN, SIM_VOL, averaged, bsFull, modelOf, r05 } from '../sim/pricing';
import { MARKETS, NIFTY_MEAN, foMinutes } from '../markets';
import { MON, WD, clockText, dateText, shownZone, two, utcOf, wallOf } from '../time';
import { IST, NIFTY50, dateIn, type Candle, type Contract, type Live } from '../broker/types';
import { findContract } from '../broker/names';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Minutes of a day on the chart: as many as anything trades here. Since 7 December 2026 NIFTY's futures and options trade until 15:45 (from 3 August until 15:40, before that until
 *  15:30, like the index itself; options that expire on that day end at 15:30). */
export const SLOT = 390, INDEX_DAY = 375, OPEN = 555;
export { foMinutes };
export const tradesOn = (day: string) => { const w = new Date(day + 'T00:00:00Z').getUTCDay(); return w > 0 && w < 6 && !NSE_HOLIDAYS.has(day); };
const nextDay = (day: string) => new Date(Date.parse(day + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10), localDay = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };

/** The volatility that a premium implies. F: the forward. null: the premium has no time value to read it from. */
export function ivOf(p: number, F: number, K: number, T: number, type: 'CE' | 'PE'): number | null {
  if (!(T > 0) || !(p > 0) || p <= (type === 'CE' ? Math.max(0, F - K) : Math.max(0, K - F)) + 0.02) return null; let lo = 0.005, hi = 6; if (bsFull(F, K, T, hi, type).p < p) return null;
  for (let i = 0; i < 48 && hi - lo > 1e-6; i++) { const m = (lo + hi) / 2; if (bsFull(F, K, T, m, type).p < p) lo = m; else hi = m; } return (lo + hi) / 2;
}
/** An average is only taken when so many of its thirty minutes are here. */
const ENOUGH = 25;
/** What a paper account on real prices begins with, ₹. */
export const PAPER_CASH = 500_000;
export interface RealQuote extends Quote { /** open interest, in lots; bid and ask in lots; where it closed yesterday */ oi?: number; bidQ?: number; askQ?: number; prev?: number; /** volatility as others write it: a year of 365 days, nights and weekends too */ ivCal?: number; /** no price has come for it yet: this one is worked out */ made?: boolean }

export function makeReal(o: { name: string; /** the candles of its days, oldest first */ daily: Candle[]; contracts: Contract[]; now: () => number; /** a chart of futures or options: its day is longer than that of the index */ fo?: boolean }) {
  const DAY = SLOT, days: Date[] = [], keys: string[] = [], at = new Map<string, number>(), opens: number[] = [], lens: number[] = [], today = () => dateIn(o.now());
  const add = (k: string) => { at.set(k, days.length); keys.push(k); days.push(localDay(k)); };
  // ---------------------------------------------------------------- days: those that had a candle, then the calendar; a day on which something expires does trade
  for (const c of o.daily) { const k = dateIn(c.t); if (!at.has(k) && k <= today()) add(k); }
  const expDates = [...new Set(o.contracts.filter(c => c.kind === 'CE' || c.kind === 'PE').map(c => c.exp!))].filter(e => e >= today()).sort(), certain = new Set(expDates);
  const grow = (until: (k: string) => boolean) => { let k = keys.length ? nextDay(keys[keys.length - 1]) : today(); for (let i = 0; i < 4000 && until(k); i++, k = nextDay(k)) if (tradesOn(k) || certain.has(k)) add(k); }; const far = expDates.filter(e => (Date.parse(e) - o.now()) / 86_400_000 < 200).pop() ?? today();
  grow(k => k <= far || days.length < o.daily.length + 130);
  function ensureDay(i: number) { grow(() => days.length <= i); }
  /** Minutes of a day: what the rule says, or what its candles say when there were more, or when it was a short or special session. */
  const rule = (d: number) => (o.fo ? foMinutes(keys[d]) : INDEX_DAY), lenOf = (d: number): number => { if (d < 0) return DAY; ensureDay(d); return lens[d] ?? rule(d); };
  const openAt = (d: number) => Date.parse(keys[d] + 'T00:00:00Z') - IST + (opens[d] ?? OPEN) * 60_000;
  function utc(g: number): number { const d = Math.max(0, Math.floor(g / DAY)); ensureDay(d); return openAt(d) + (g - d * DAY) * 60_000; }
  function gAt(ms: number): number { if (days.length && ms > openAt(days.length - 1)) grow(k => k <= dateIn(ms)); let lo = 0, hi = days.length - 1; while (lo < hi) { const k = (lo + hi + 1) >> 1; if (openAt(k) <= ms) lo = k; else hi = k - 1; } const m = Math.ceil((ms - openAt(lo)) / 60_000); return m >= lenOf(lo) ? (lo + 1) * DAY : lo * DAY + Math.max(0, m); }
  const before = (g: number): number => { const d = Math.floor(g / DAY); return g % DAY || d < 1 ? g - 1 : (d - 1) * DAY + lenOf(d - 1) - 1; }, dayOf = (g: number) => { const w = wallOf(shownZone(), utc(g)); return `${w.y}-${two(w.mo)}-${two(w.d)}`; };
  function minuteFrom(iso: string, time: string): number { const pt = (day: string) => { const [y, mo, d] = day.split('-').map(Number), [h, m] = time.split(':').map(Number); return gAt(utcOf(shownZone(), y, mo, d, (h || 0) * 60 + (m || 0))); }, g = pt(iso); return dayOf(g) === iso || (g > 0 && dayOf(before(g)) === iso) ? g : pt(dayOf(g)); }
  function minuteAt(iso: string, time: string): number { const g = minuteFrom(iso, time); return g % DAY === 0 && g > 0 && dayOf(before(g)) === iso && dayOf(g) !== iso ? before(g) : g; }
  const clock = (g: number, after = 0, seconds = false) => clockText(utc(g) + after * 1000, seconds), date = (g: number, year = false) => dateText(utc(g), year);

  // ---------------------------------------------------------------- candles
  const bar = (d: number, m: number, c: Candle, hist = true): Bar => ({ g: d * DAY + m, d, m, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v, hist });
  const hDaily: Bar[] = o.daily.filter(c => at.has(dateIn(c.t))).map(c => bar(at.get(dateIn(c.t))!, 0, c)), M: Bar[] = [], S = { cursor: 0, gen: 0 }, vol = new Map<number, number>(), LOT = o.contracts.find(c => c.kind === 'FUT')?.lot ?? o.contracts.find(c => c.kind !== 'IDX')?.lot ?? 65;
  let last = hDaily.length ? hDaily[hDaily.length - 1].c : 0, prev: number | null = null, running = false, heard = false, ver = 0, vFrom = -1, vCum: number | null = null, hiS = 0, loS = 0;
  const lastG = () => (M.length ? M[M.length - 1].g : hDaily.length ? hDaily[hDaily.length - 1].d * DAY + lenOf(hDaily[hDaily.length - 1].d) - 1 : 0), follow = () => { S.cursor = lastG(); };
  /** Where a list of minutes belongs. A normal session begins at 9:15 (what comes before it is the opening auction); an evening session with its own first minute. */
  function place(l: Candle[]): Bar[] {
    const out: Bar[] = []; for (let i = 0; i < l.length;) {
      const k = dateIn(l[i].t); let j = i; while (j < l.length && dateIn(l[j].t) === k) j++; const d = at.get(k), mins = l.slice(i, j).map(c => Math.round((c.t + IST) % 86_400_000 / 60_000)), a = i; i = j; if (d === undefined) continue;
      const usual = mins.some(m => m >= OPEN && m < OPEN + INDEX_DAY); if (!usual) opens[d] = Math.min(opens[d] ?? 1e9, mins[0]); const from = opens[d] ?? OPEN; let end = 0;
      for (let n = a; n < j; n++) { const m = mins[n - a] - from; if (m < 0 || m >= DAY) continue; const b = bar(d, m, l[n]); b.v = o.fo ? Math.round(b.v / LOT) : vol.get(b.g) ?? 0; out.push(b); end = m + 1; }
      if (end && (keys[d] < today() || end > rule(d))) lens[d] = Math.max(lens[d] ?? 0, usual && end > rule(d) - 20 ? Math.max(end, rule(d)) : end);
    } return out;
  }
  /** Finished minutes from the broker take their place, whatever stood there. Of the minute in progress the live prices know the end, and he knows the beginning. */
  function put(l: Candle[]) {
    const n = place(l); if (!n.length) return; const z = M[M.length - 1], y = n[n.length - 1], first = z ? M[0].g : Infinity; if (running && z?.g === y.g) { y.h = Math.max(y.h, z.h); y.l = Math.min(y.l, z.l); y.c = z.c; y.v = Math.max(y.v, z.v); delete y.hist; }
    const after = [...standing].map(f => f()); const all: Bar[] = []; for (let i = 0, j = 0; i < M.length || j < n.length;) { if (j >= n.length || (i < M.length && M[i].g < n[j].g)) all.push(M[i++]); else { if (i < M.length && M[i].g === n[j].g) i++; all.push(n[j++]); } }
    M.length = 0; for (const b of all) M.push(b); if (n[0].g < first) S.gen++; else touched(idxOfG(n[0].g)); vw.pv.length = vw.v.length = 0; if (!heard) last = M[M.length - 1].c; ver++; follow(); for (const f of after) f();
  }
  /** Whoever stands on a minute by its number in M (Bar Replay) is asked before the numbers change, and does what he gave back after that. */
  const standing = new Set<() => () => void>();
  /** What the futures traded in these minutes: the index itself has no volume. */
  function putVolume(l: Candle[]) { let any = false, g0 = Infinity; for (const c of l) { const d = at.get(dateIn(c.t)); if (d === undefined) continue; const m = Math.round((c.t + IST) % 86_400_000 / 60_000) - (opens[d] ?? OPEN); if (m < 0 || m >= DAY) continue; const g = d * DAY + m; vol.set(g, Math.round(c.v / LOT)); g0 = Math.min(g0, g); any = true; } if (!any || o.fo) return; for (let i = Math.max(0, idxOfG(g0)); i < M.length; i++) { const v = vol.get(M[i].g); if (v !== undefined) M[i].v = v; } vw.pv.length = vw.v.length = 0; S.gen++; ver++; }
  /** The price of this moment. ms: the exchange's time for it. */
  function tick(px: number, ms: number | undefined, cum?: number, close?: number): void {
    if (!(px > 0)) return; last = px; heard = true; ver++; if (close) prev = close; if (ms == null) return; const d = at.get(dateIn(ms)); if (d === undefined) return; const m = Math.floor((ms - openAt(d)) / 60_000), z = M[M.length - 1]; if (m < 0 || m >= lenOf(d)) { running = false; return; }
    const g = d * DAY + m, more = cum == null ? 0 : vCum == null || cum < vCum || vFrom !== d ? 0 : Math.round((cum - vCum) / LOT); if (cum != null) { vCum = cum; vFrom = d; } if (z && g < z.g) return; running = true; hiS = hiS ? Math.max(hiS, px) : px; loS = loS ? Math.min(loS, px) : px;
    if (z && g === z.g) { z.h = Math.max(z.h, px); z.l = Math.min(z.l, px); z.c = px; z.v += more; delete z.hist; touched(M.length - 1); } else { M.push({ g, d, m, o: px, h: px, l: px, c: px, v: more }); follow(); }
  }
  /** The futures' traded quantity, live: it stands below the index. */
  function tickVolume(cum: number, ms: number | undefined): void { if (o.fo || ms == null) return; const d = at.get(dateIn(ms)), z = M[M.length - 1]; if (d === undefined || !z) return; const more = vCum == null || cum < vCum || vFrom !== d ? 0 : Math.round((cum - vCum) / LOT); vCum = cum; vFrom = d; if (more && z.g === d * DAY + Math.floor((ms - openAt(d)) / 60_000)) { z.v += more; vol.set(z.g, z.v); ver++; touched(M.length - 1); } }
  function idxOfG(g: number) { let lo = 0, hi = M.length - 1, r = -1; while (lo <= hi) { const k = (lo + hi) >> 1; if (M[k].g <= g) { r = k; lo = k + 1; } else hi = k - 1; } return r; }
  const curIdx = () => M.length - 1;

  const TF: Record<string, number> = { 1: 1, 5: 5, 15: 15, 60: 60, 240: 240, D: DAY, W: DAY * 5, M: DAY * 21 }, cache: Record<string, { bars: Bar[]; gen: number }> = {};
  function touched(i: number) { for (const k in cache) { const b = cache[k].bars; let n = b.length; while (n && (b[n - 1].i1 as number) >= i) n--; if (n < b.length) cache[k].bars = b.slice(0, n); } vw.pv.length = Math.min(vw.pv.length, Math.max(0, i)); vw.v.length = vw.pv.length; }      // a new list: a chart still holds the old one until it draws again
  function group(key: string, of: (b: Bar) => number) { let C = cache[key]; if (!C || C.gen !== S.gen) C = cache[key] = { bars: [], gen: S.gen }; const L = C.bars; let i = L.length ? (L[L.length - 1].i1 as number) + 1 : 0; for (; i < M.length; i++) { const c = M[i], g = of(c), z = L[L.length - 1]; if (!z || z.g !== g) L.push({ g, d: c.d, m: c.m, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v, i0: i, i1: i, hist: !!c.hist }); else { z.h = Math.max(z.h, c.h); z.l = Math.min(z.l, c.l); z.c = c.c; z.v += c.v; z.i1 = i; } } return L; }
  /** Days: the exchange's own candles; the day in progress, and what its minutes know better, from the minutes. */
  let dl: { ver: number; day: string; l: Bar[] } | null = null;
  function daily(): Bar[] {
    const now = today(); if (dl && dl.ver === ver && dl.day === now) return dl.l; const own = group('D', c => c.d * DAY), l: Bar[] = []; let i = 0, j = 0;
    while (i < hDaily.length || j < own.length) { const a = hDaily[i], b = own[j]; if (!b || (a && a.d < b.d)) { l.push(j ? { ...a, i0: b ? b.i0 : M.length, i1: (b ? (b.i0 as number) : M.length) - 1 } : a); i++; }      // a day without minutes between others that have them: a replay before it must not know it
       else if (!a || b.d < a.d) { l.push(b); j++; } else { l.push(keys[a.d] < now ? { ...a, v: b.v || a.v, i0: b.i0, i1: b.i1 } : b); i++; j++; } } dl = { ver, day: now, l }; return l;
  }
  const weekKey = (d: number) => { const x = new Date(days[d]); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.getFullYear() * 400 + x.getMonth() * 32 + x.getDate(); };
  const by = (l: Bar[], of: (b: Bar) => number) => { const out: Bar[] = []; for (const b of l) { const k = of(b), z = out[out.length - 1]; if (!z || z.k !== k) out.push({ k, g: b.g, d: b.d, m: 0, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, hist: true }); else { z.h = Math.max(z.h, b.h); z.l = Math.min(z.l, b.l); z.c = b.c; z.v += b.v; } } return out; };
  function bars(tf: number | string): { bars: Bar[]; n: number } { if (tf === 1) return { bars: M, n: M.length }; const n = tf as number, b = tf === 'D' ? daily() : tf === 'W' ? by(daily(), x => weekKey(x.d)) : tf === 'M' ? by(daily(), x => days[x.d].getFullYear() * 12 + days[x.d].getMonth()) : group('t' + tf, c => c.d * DAY + Math.floor(c.m / n) * n); return { bars: b, n: b.length }; }
  const vw: { pv: number[]; v: number[] } = { pv: [], v: [] };
  function vwapAt(i: number) { for (let k = Math.max(0, vw.pv.length - 1); k <= i; k++) { const c = M[k], tp = (c.h + c.l + c.c) / 3, fresh = k === 0 || M[k - 1].d !== c.d; vw.pv[k] = (fresh ? 0 : vw.pv[k - 1]) + tp * c.v; vw.v[k] = (fresh ? 0 : vw.v[k - 1]) + c.v; } return vw.v[i] ? vw.pv[i] / vw.v[i] : M[i].c; }

  const spot = () => last, now = () => { const d = Math.floor(S.cursor / DAY); return { d, m: S.cursor - d * DAY, date: days[d] }; };
  function prevClose() { if (prev) return prev; const d = now().d, b = hDaily.filter(x => x.d < d).pop(); return b ? b.c : last; }
  const hhmm = (m: number) => { const t = OPEN + m; return two(Math.floor(t / 60)) + ':' + two(t % 60); }, dlabel = (d: number) => two(days[d].getDate()) + ' ' + MON[days[d].getMonth()];

  // ---------------------------------------------------------------- options: their real quotes, and what these imply
  const quotes = new Map<string, Live>(), named = new Map<string, { c: Contract; i: Instrument } | null>(), book = new Map<string, Contract>(), strikesOf = new Map<number, number[]>(), monthly = (e: string) => !expDates.some(x => x > e && x.slice(0, 7) === e.slice(0, 7)); let beat = 0;
  for (const c of o.contracts) if ((c.kind === 'CE' || c.kind === 'PE') && at.has(c.exp!)) { const d = at.get(c.exp!)!; book.set(`${d}|${c.K}|${c.kind}`, c); if (c.kind === 'CE') { const l = strikesOf.get(d) ?? []; l.push(c.K); strikesOf.set(d, l); } } for (const l of strikesOf.values()) l.sort((a, b) => a - b);
  const futs = o.contracts.filter(c => c.kind === 'FUT' && c.exp! >= today()).sort((a, b) => (a.exp! < b.exp! ? -1 : 1)), fut = futs[0] ?? null;
  const exps = expDates.filter(e => at.has(e)).map((e, i, l) => ({ d: at.get(e)!, monthly: monthly(e), week: i < 5 || l.length < 9 })).filter((x, i) => x.week || (x.monthly && i < 40)).slice(0, 9).map(x => ({ d: x.d, monthly: x.monthly, label: dlabel(x.d) + (x.monthly ? ' (M)' : ' (W)') }));
  /** Those that can still be traded: on its last day an option trades until 15:30. */
  const expiries = () => { const n = o.now(), l = exps.filter(e => openAt(e.d) + INDEX_DAY * 60_000 > n); return l.length ? l : exps.slice(-1); };
  /** The lowest and the highest price each of them traded at since the paper account looked last. */
  const span = new Map<string, [number, number]>();
  /** New quotes. */
  function live(l: Live[]) { for (const q of l) { quotes.set(q.id, { ...quotes.get(q.id), ...q }); if (q.px > 0) { const s = span.get(q.id); if (s) { s[0] = Math.min(s[0], q.px); s[1] = Math.max(s[1], q.px); } else span.set(q.id, [q.px, q.px]); } } beat++; }
  // The exchange settles what expires at the average of the index from 15:00 to 15:30 (0.63.0): from the volume-weighted average prices of its shares, here from its candles. So a premium of the last half hour follows that average.
  /** The expiry of day d is settled like that. */
  const means = (d: number): boolean => { if (o.fo || d < 0) return false; ensureDay(d); return NIFTY_MEAN.mean!(keys[d]); };
  /** What the closing prices of a day add up to from 15:00 up to (without) minute m; null: too little of that half hour is here. */
  const summed = (d: number, m: number): number | null => halfHour(M, idxOfG, d, d * DAY + MEAN_FROM, m), meanSum = (d: number, m: number): number => summed(d, m) ?? Math.max(0, Math.min(MEAN_MIN, m - MEAN_FROM)) * last;
  /** What an option of a day that is over is settled at; null: that is not known here, and the last price of that day has to do. */
  const settles = (e: number): number | null => { if (!means(e)) return null; const g = e * DAY + MEAN_FROM; let n = 0; for (let i = idxOfG(g + MEAN_MIN - 1); i >= 0 && M[i].g >= g; i--) n++; const s = n >= ENOUGH ? summed(e, MEAN_FROM + MEAN_MIN) : null; return s == null ? null : settledFrom(s); };
  const plain = modelOf(SIM_VOL), model = averaged(plain, means, meanSum), timeAt = (e: number, g: number) => { const d = Math.floor(g / DAY); return model.time(e, d, Math.min(INDEX_DAY - 1, g - d * DAY)); }, T = (e: number) => timeAt(e, S.cursor);
  /** Where an expiry would end with the index at Sp in minute g, seen from now, and how much of a move there still counts for it. */
  const ending = (e: number, Sp = last, g = S.cursor) => { const d = Math.floor(g / DAY); return model.end?.(Sp, e, d, g - d * DAY, last, Math.max(0, g - S.cursor)) ?? { F: Sp, w: 1 }; };
  /** What it is worth now: the middle of bid and ask when both are there and close together, else the last trade. */
  const worth = (q: Live | undefined): number | null => (!q ? null : q.bid && q.ask && q.ask >= q.bid && q.ask - q.bid <= Math.max(1, 0.12 * q.ask) ? (q.bid + q.ask) / 2 : q.px > 0 ? q.px : null);
  const of = (d: number, K: number, t: 'CE' | 'PE') => { const c = book.get(`${d}|${K}|${t}`); return c ? quotes.get(c.id) : undefined; }, memo = new Map<string, { beat: number; at: number; v: number | null }>();
  const keep = (k: string, f: () => number | null) => { const h = memo.get(k); if (h && h.beat === beat && h.at === last) return h.v; const v = f(); if (memo.size > 5_000) memo.clear(); memo.set(k, { beat, at: last, v }); return v; };
  /** How far the forward of an expiry stands above the index (or, in its last half hour, above the average it would end with): from the calls and puts of the strikes at the money (a call less a put is the forward less the strike). */
  const lead = (d: number): number => keep('f' + d, () => {
    const l = strikesOf.get(d) ?? [], near = [...l].sort((a, b) => Math.abs(a - last) - Math.abs(b - last)).slice(0, 5), f: number[] = []; for (const K of near) { const c = worth(of(d, K, 'CE')), p = worth(of(d, K, 'PE')); if (c != null && p != null) f.push(K + c - p); }
    if (f.length) { f.sort((a, b) => a - b); const x = f[Math.floor(f.length / 2)] - ending(d).F; if (Math.abs(x) < last * 0.03) return x; } const q = fut && fut.exp === keys[d] ? quotes.get(fut.id) : null; return q && q.px > 0 ? q.px - last : 0;
  }) ?? 0;
  /** Volatility of a strike: from the option that is out of the money there, whose premium is all time value. */
  const ivK = (d: number, K: number): number | null => keep(`v${d}|${K}`, () => { const F = ending(d).F + lead(d), t = T(d), first = K >= F ? 'CE' : 'PE', a = worth(of(d, K, first)), b = worth(of(d, K, first === 'CE' ? 'PE' : 'CE')); return (a != null ? ivOf(a, F, K, t, first) : null) ?? (b != null ? ivOf(b, F, K, t, first === 'CE' ? 'PE' : 'CE') : null); });
  /** … or between its neighbours, where nobody trades it. */
  function iv(K: number, _S: number, d: number): number { const own = ivK(d, K); if (own != null) return own; const l = strikesOf.get(d) ?? []; let a: [number, number] | null = null, b: [number, number] | null = null; for (const k of l) { if (Math.abs(k - K) > 1_500) continue; const v = ivK(d, k); if (v == null) continue; if (k < K) a = [k, v]; else { b = [k, v]; break; } } return a && b ? a[1] + (b[1] - a[1]) * (K - a[0]) / (b[0] - a[0]) : a?.[1] ?? b?.[1] ?? 0.13; }
  const atmOf = (d: number) => { const l = strikesOf.get(d); return l?.length ? l.reduce((a, b) => (Math.abs(b - last) < Math.abs(a - last) ? b : a)) : Math.round(last / 50) * 50; }, ivAtm = () => { const e = expiries()[0]; return e ? iv(atmOf(e.d), last, e.d) : 0.13; };
  /** What an option would be worth with the index at Sp in minute g: at the volatility it has now. At this price and moment it is what it costs now. */
  function premAt(c: { type: 'CE' | 'PE'; K: number; exp: number }, Sp: number, g: number) {
    const t0 = T(c.exp), t = timeAt(c.exp, g), L = lead(c.exp), w = worth(of(c.exp, c.K, c.type)), v = (w != null ? ivOf(w, ending(c.exp).F + L, c.K, t0, c.type) : null) ?? iv(c.K, last, c.exp), E = ending(c.exp, Sp, g), x = bsFull(E.F + L * (t0 > 0 ? Math.min(1.5, t / t0) : 0), c.K, t, v, c.type);
    return { p: x.p, d: x.d * E.w, g: x.g * E.w * E.w, th: x.th * E.w * E.w, vega: x.vega, iv: v };
  }
  /** What it is worth if the index stands at Sp for good: for the margin of a sold one, as in a competition. */
  const worthIf = (c: { type: 'CE' | 'PE'; K: number; exp: number }, Sp: number) => bsFull(Sp + lead(c.exp), c.K, T(c.exp), iv(c.K, last, c.exp), c.type).p;
  function quote(inst: Instrument, atSpot?: number | null): RealQuote {
    if (inst.type === 'FUT') { const q = fut && atSpot == null ? quotes.get(fut.id) : null; if (!q) { const p = atSpot ?? last; return { mid: p, bid: p, ask: p, ltp: p }; } const b = q.bid ?? q.px, a = q.ask ?? q.px; return { mid: (a + b) / 2, bid: b, ask: a, ltp: q.px, v: Math.round((q.v ?? 0) / LOT), oi: Math.round((q.oi ?? 0) / LOT), prev: q.prev }; }
    const q = atSpot == null ? of(inst.exp, inst.K, inst.type) : undefined, t = T(inst.exp), g = premAt(inst, atSpot ?? last, S.cursor), over = t <= 0, perDay = Math.floor(S.cursor / DAY) < inst.exp ? (INDEX_DAY + model.night) / INDEX_DAY : 1, out: RealQuote = { mid: 0, ltp: 0, bid: 0, ask: 0, iv: g.iv, delta: g.d, gamma: g.g, theta: g.th * perDay, vega: g.vega, T: t, expired: over };
    if (!q || !(q.px > 0)) { const p = Math.max(0.05, r05(g.p)); return { ...out, mid: p, ltp: p, bid: p, ask: p, made: true }; }
    const cal = (openAt(inst.exp) + INDEX_DAY * 60_000 - Math.max(o.now(), utc(S.cursor))) / 31_536e6, w = worth(q)!, F = ending(inst.exp).F + lead(inst.exp), otm = (inst.type === 'CE') === (inst.K >= F), p = otm ? w : worth(of(inst.exp, inst.K, inst.type === 'CE' ? 'PE' : 'CE')) ?? w; const c = cal > 0 ? ivOf(p, F, inst.K, cal, otm || p === w ? inst.type : inst.type === 'CE' ? 'PE' : 'CE') : null;
    return { ...out, mid: w, ltp: q.px, bid: q.bid ?? q.px, ask: q.ask ?? q.px, v: Math.round((q.v ?? 0) / LOT), oi: Math.round((q.oi ?? 0) / LOT), prev: q.prev, bidQ: q.bidQ == null ? undefined : Math.round(q.bidQ / LOT), askQ: q.askQ == null ? undefined : Math.round(q.askQ / LOT), ...(c != null ? { ivCal: c } : {}) };
  }
  function chain(d: number, width: number) { const l = strikesOf.get(d) ?? [], K0 = atmOf(d), i = l.indexOf(K0), rows = (i < 0 ? [K0] : l.slice(Math.max(0, i - width), i + width + 1)).map(K => ({ K, ce: quote({ type: 'CE', K, exp: d }), pe: quote({ type: 'PE', K, exp: d }) })); return { atm: K0, rows, spot: last }; }

  // ---------------------------------------------------------------- the past, for Bar Replay: what options cost then is not to be had, so it is worked out
  const vix = new Map<number, number>(); let vixDays: number[] = [];
  /** India VIX by day: how volatile the exchange itself said that NIFTY was. */
  function setVix(l: Candle[]) { for (const c of l) { const d = at.get(dateIn(c.t)); if (d !== undefined && c.o > 0) vix.set(d, c.o); } vixDays = [...vix.keys()].sort((a, b) => a - b); }
  /** Its opening on a day, which is known from the first minute on; on a day without one, the last before. null: none is here. */
  function vixAt(d: number): number | null { const own = vix.get(d); if (own !== undefined) return own; let v: number | null = null; for (const k of vixDays) { if (k > d) break; v = vix.get(k)!; } return v; }
  /** Years to the end of an option, nights and weekends counted, as India VIX counts them. */
  const calTo = (e: number, g: number) => { ensureDay(e); return Math.max(0, (openAt(e) + INDEX_DAY * 60_000 - utc(Math.floor(g))) / 31_536e6); };
  /** An option of a past day with the index at Sp in minute g, seen from minute g0 with the index at S0: at the volatility of that day, with the forward 6% a year above the index. */
  const past = { vol: (g0: number) => (vixAt(Math.floor(g0 / DAY)) ?? ivAtm() * 100) / 100, sure: (g0: number) => vixAt(Math.floor(g0 / DAY)) != null,
    prem(c: { type: 'CE' | 'PE'; K: number; exp: number }, Sp: number, g: number, g0: number, S0 = Sp) {
      const d = Math.floor(g / DAY), m = g - d * DAY, m1 = Math.min(INDEX_DAY - 1, m), p = plain.time(c.exp, d, m1), way = calTo(c.exp, g), t = way * (!means(c.exp) ? 1 : p > 0 ? model.time(c.exp, d, m1) / p : 0), v = past.vol(g0);      // settled at an average, an option has less time value: as much less as in MAARG's own prices
      const E = model.end?.(Sp, c.exp, d, m, S0, Math.max(0, Math.floor(g) - Math.floor(g0))) ?? { F: Sp, w: 1 }, x = bsFull(E.F * (1 + 0.06 * way), c.K, t, v, c.type); return { p: x.p, d: x.d * E.w, g: x.g * E.w * E.w, th: x.th * E.w * E.w, vega: x.vega, iv: v, T: t };
    } };

  // ---------------------------------------------------------------- two accounts: what he holds at his broker (only to look at), and paper on these prices
  const own: any = newAccount(LOT, 0), A: any = newAccount(LOT, PAPER_CASH), iname = (i: any) => (i.type === 'FUT' ? fut?.name ?? 'NIFTY FUT' : `NIFTY ${dlabel(i.exp)} ${i.K} ${i.type}`), busy = () => Object.values(A.pos).some((p: any) => p.q), no = () => 'MAARG does not send orders to your broker.', nothing = () => undefined;
  const quoteOf = (i: Instrument) => { const c = i.type === 'FUT' ? fut : book.get(`${i.exp}|${i.K}|${i.type}`); return c ? quotes.get(c.id) : undefined; };
  /** The five best prices of both sides, in lots, as the exchange has them. */
  function depth(i: Instrument): { b: number[][]; a: number[][] } | null { const q = quoteOf(i), l = (x?: number[][]) => (x ?? []).map(([p, n]) => [p, Math.round(n / LOT)]); return q?.b?.length || q?.a?.length ? { b: l(q.b), a: l(q.a) } : null; }
  /** What a market order of so many units pays on average: it takes the best prices one after the other; what is more than stands there pays the last of them. */
  function dealAt(i: Instrument, side: number, qty: number, best: number): number { const q = quoteOf(i), l = (side > 0 ? q?.a : q?.b) ?? []; let left = qty, sum = 0; for (const [p, n] of l) { const k = Math.min(left, n); sum += k * p; left -= k; if (!(left > 0)) break; } return !l.length || !(qty > 0) ? best : Math.round((sum + left * l[l.length - 1][0]) / qty * 100) / 100; }
  /** The exchange's clock in this session: where it stands on the chart's calendar, also after the index has closed. */
  const clockNow = (): [number, number] => { const t = o.now(), d = at.get(dateIn(t)); if (d === undefined) return [now().d, now().m]; const m = Math.floor((t - openAt(d)) / 60_000); return m < 0 ? [now().d, now().m] : [d, Math.min(m, DAY - 1)]; };
  /** An option's last trade is over: at 15:30 of its last day. */
  const over = (e: number) => o.now() >= openAt(e) + INDEX_DAY * 60_000;
  const pm: PaperMarket = { spot, quote: i => { const q = quote(i); return { ltp: q.ltp, bid: q.bid > 0 ? q.bid : 0.05, ask: q.ask > 0 ? q.ask : q.ltp }; }, T: e => (over(e) ? 0 : Math.max(1e-9, T(e))), over, stamp: () => { const [d, m] = clockNow(); return `${dlabel(d)} ${hhmm(m)}`; }, utc: () => o.now(), cursor: () => S.cursor, iname, deal: dealAt, strict: true, settles, range: i => { const c = quoteOf(i); return (c && span.get(c.id)) ?? [c?.px ?? 0, c?.px ?? 0]; } };
  /** Every order is held against what has been traded since the last look. */
  function look() { check(A, pm, Math.max(hiS, last), loS ? Math.min(loS, last) : last); hiS = loS = 0; span.clear(); for (const p of [...Object.values(A.pos), ...A.orders] as any[]) { const c = quoteOf(p.inst); if (c && c.px > 0) span.set(c.id, [c.px, c.px]); } }
  // what the panels read from the simulator's engine: there is none here
  const eng: any = { get step() { return running ? 1 : 20; }, SPC: 20, ctl: {}, candles: [], cur: null, log: [], stops: null, touch: null, get last() { return last; }, get hiStep() { return last; }, get loStep() { return last; }, fn: { toClose: () => 1, step: nothing, cmd: no, bestBid: () => last, bestAsk: () => last } };
  follow();
  return { def: { ...MARKETS.nifty, minutes: DAY, ...(o.fo ? {} : { mean: NIFTY_MEAN.mean }) }, fx: null, lenOf, before, histInfo: [], S, M, days, keys, DAY, OPEN, ZONE: 'Asia/Kolkata', utc, gAt, dayOf, minuteFrom, minuteAt, clock, date, TF, get HD() { return M.length ? M[0].d : hDaily.length; }, get INTRA0() { return M.length ? M[0].d : hDaily.length; }, get LIVE0() { return at.get(today()) ?? now().d; }, get FIRST_INTRA_G() { return M.length ? M[0].g : 0; }, eng,
    sync: nothing, isLive: () => true, frontierG: lastG, curIdx, idxOfG, liveSteps: nothing, fwdMinute: nothing, backMinute: () => false, setCursor: nothing, goLive: nothing, bars, touched, vwapAt, spot, now, hhmm, dlabel, prevClose, MON, WD,
    bsFull, expiries, T, timeAt, means, meanSum, settles, volIn: () => 0.13, baseOf: () => SIM_VOL, base: () => SIM_VOL, minsLeft: (e: number) => (e - now().d) * INDEX_DAY + INDEX_DAY - 1 - now().m, iv, ivAtm, quote, chain, turnover: () => null, contracts: () => null, depth, dealAt, within: nothing, prints: nothing, moves: () => false, spread: () => false, hear: nothing, optionsFrom: nothing, optSet: nothing, historyFor: nothing, historyPer: nothing, setMoney: no, options: null,
    A, ikey, iname, place: (x: any) => order(A, pm, x), check: look, cancelOrder: (id: number) => cancelOrder(A, id), closePos: (k: string, qty?: number) => closePos(A, pm, k, qty), setExits: (k: string, e: ExitChange) => setExits(A, pm, k, e), moveOrder: (id: number, e: ExitChange & { price?: number }) => moveOrder(A, pm, id, e), mtm: () => mtm(A, pm), busy, paperState: () => stateOf(A), setPaperState: (s: any) => setState(A, s), tidyPaper: nothing,
    // ----- only the real market has these -----
    /** what he holds at his broker */ own, look, over, quoteOf, put, putVolume, tick, tickVolume, live, premAt, worthIf, standing, past, setVix, vixAt, /** the last minute of the first day that has minutes: a replay begins after it */ get firstEnd() { return M.length ? idxOfG(M[0].d * DAY + DAY - 1) : 0; }, lead, worthOf: (i: { type: 'CE' | 'PE'; K: number; exp: number }) => worth(of(i.exp, i.K, i.type)), contractOf: (i: Instrument): Contract | null => (i.type === 'FUT' ? fut : book.get(`${i.exp}|${i.K}|${i.type}`) ?? null), strikesOf: (d: number) => strikesOf.get(d) ?? [], /** every contract that can be held here, with its place on the chart's calendar */ held: (): { c: Contract; i: Instrument }[] => [...(fut ? [{ c: fut, i: { type: 'FUT' } as Instrument }] : []), ...[...book].map(([k, c]) => { const [d, K, t] = k.split('|'); return { c, i: { type: t as 'CE' | 'PE', K: Number(K), exp: Number(d) } as Instrument }; })], fut, /** the contract that a broker's name means, also when another broker wrote it, and its place on the calendar */ find: (name: string): { c: Contract; i: Instrument } | null => { let f = named.get(name); if (f === undefined) { const c = findContract(name, o.contracts, NIFTY50.root); f = !c || c.kind === 'IDX' ? null : c.kind === 'FUT' ? (c === fut ? { c, i: { type: 'FUT' } as Instrument } : null) : at.has(c.exp!) ? { c, i: { type: c.kind, K: c.K, exp: at.get(c.exp!)! } as Instrument } : null; named.set(name, f); } return f; }, openAt, dayIndex: (k: string) => at.get(k), /** the place of a date, also one that the calendar has not reached yet; null: nothing trades on it */ dayOn: (k: string): number | null => { if (!/^\d{4}-\d\d-\d\d$/.test(k)) return null; if (!at.has(k) && keys.length && k > keys[keys.length - 1]) grow(x => x <= k); return at.get(k) ?? null; }, today, lot: LOT, /** a price has come in this session */ get running() { return running; } };
}
export type RealMarket = ReturnType<typeof makeReal>;
