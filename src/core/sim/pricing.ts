// The option model, as plain functions (0.21.1). The terminal's market (market.ts) and the gatekeeper's Multiplayer
// fills use this same code, so a Multiplayer order fills at the price the chain shows. Moved here unchanged from
// market.ts; the Sim market's numbers are exactly as before (tests: engine parity, paper trading).
export const DAY = 375;
/** Trading minutes that one night (or weekend) before expiry counts as: 0.18 of a 375-minute day (0.19.1). */
export const NIGHT_MIN = 67;

export interface OptQuote { mid: number; ltp: number; bid: number; ask: number; iv?: number; delta?: number; gamma?: number; theta?: number; vega?: number; T?: number; expired?: boolean }

function N(x: number) { const t = 1 / (1 + 0.2316419 * Math.abs(x)), dd = 0.3989423 * Math.exp(-x * x / 2); const p = dd * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; }
export function bsFull(Sp: number, K: number, T: number, iv: number, type: 'CE' | 'PE') {
  if (T <= 0) { const intr = type === 'CE' ? Math.max(0, Sp - K) : Math.max(0, K - Sp); return { p: intr, d: type === 'CE' ? (Sp > K ? 1 : 0) : (Sp < K ? -1 : 0), g: 0, th: 0, vega: 0 }; }
  const v = iv * Math.sqrt(T), d1 = (Math.log(Sp / K) + iv * iv * T / 2) / v, d2 = d1 - v, nd = Math.exp(-d1 * d1 / 2) / 2.5066283;
  const c = Sp * N(d1) - K * N(d2), p = c - Sp + K;
  return { p: Math.max(0, type === 'CE' ? c : p), d: type === 'CE' ? N(d1) : N(d1) - 1, g: nd / (Sp * v), th: -Sp * nd * iv / (2 * Math.sqrt(T)) / 252, vega: Sp * nd * Math.sqrt(T) / 100 };
}
/** Trading minutes left to the end of expiry day `expD`, now being minute m of day d. */
export const minsLeftAt = (expD: number, d: number, m: number) => (expD - d) * DAY + (DAY - 1 - m);
// Time to expiry (0.19.1): trading minutes left plus, for every night or weekend still ahead, the share of a day's
// movement that the sim's own gaps carry (measured on 5 years + 12 sessions: 0.18 of a day a night, 0.19 a weekend).
export function timeToExpiry(expD: number, d: number, m: number) { const left = minsLeftAt(expD, d, m); return left <= 0 ? 0 : (left + Math.max(0, expD - d) * NIGHT_MIN) / (DAY * 252); }

/** Minute k's 40-minute realised volatility as an IV (c: closes, dd: day of each minute; minutes ≤ k). */
export function ivAtMinute(k: number, c: (j: number) => number, dd: (j: number) => number) {
  let sd = 0.0085 / Math.sqrt(DAY);
  if (k > 40) { const r: number[] = []; for (let j = k - 39; j <= k; j++) if (dd(j) === dd(j - 1)) r.push(Math.log(c(j) / c(j - 1))); if (r.length > 10) { const mu = r.reduce((a, b) => a + b, 0) / r.length; sd = Math.sqrt(r.reduce((a, b) => a + (b - mu) ** 2, 0) / r.length); } }
  return Math.min(0.6, Math.max(0.09, sd * Math.sqrt(DAY * 252) * 0.72 + 0.02));
}
/** ATM IV at minute i (0.15.1): a fixed average, 0.9 per minute over the last 60 minutes, of each minute's value. */
export function ivAtmAt(i: number, ivAt: (k: number) => number) {
  let num = 0, den = 0, w = 1;
  for (let k = i; k >= 0 && k > i - 60; k--, w *= 0.9) { num += w * ivAt(k); den += w; }
  return num / den;
}
/** How options are priced: the time that is left, how much dearer the last sessions before an expiry are, and the minutes that a night counts as. */
export interface OptModel { time(expD: number, d: number, m: number): number; near: number; night: number;
  /** The time left when the expiry is settled at an average (`averaged`). */ mean?: OptModel['time'];
  /** … and, on its last day from 15:00 on, where it would end if NIFTY stood at S from minute m on (0.62.0). For a plan, m lies `ahead` trading minutes after now, when NIFTY is at
   *  `last`: it goes to S in a straight line. Absent or null: it ends where NIFTY does. */ end?(S: number, expD: number, d: number, m: number, last?: number, ahead?: number): Ending | null }
/** F: the average with which the expiry ends. w: how much of a point that NIFTY moves at that moment still counts for it, 0 to 1. */
export interface Ending { F: number; w: number }
/** Until 0.45.0: every minute of the session counts the same. Competitions that began with it keep it. */
export const EVEN: OptModel = { time: timeToExpiry, near: 0.1, night: NIGHT_MIN };
/** IV for a strike: ATM IV with the sim's term structure and skew. */
export function skewIv(atm: number, K: number, Sp: number, expD: number, d: number, m: number, M: OptModel = EVEN) {
  const k = Math.log(K / Sp), td = Math.max(0.3, minsLeftAt(expD, d, m) / DAY);
  return Math.max(0.05, atm * (1 + M.near * Math.exp(-td / 2)) - 0.6 * k + 4 * k * k);
}

// ---------- the model since 0.46.0: prices like the real NIFTY options ----------
// Before, volatility was read off the last 40 minutes alone: in a competition it stood at its lowest value three quarters of the time, in SIM it rose and
// fell by half within a day (India VIX moves by 6 to 9%), and a call and a put held together for one day brought 11% of their price on average, for nothing.
// Now (held against real days and real prices, lab/optmodel.lab.ts):
//   time   a minute counts by how much NIFTY usually moves in it: the first quarter of an hour about three times as much as one at noon
//   level  from how much the market moved over the last hours and days, so that an option costs on average a little more than it brings
//   price  a fall makes options dearer and a rise cheaper, as in the real market
/** What a minute of the session counts against an average one: how much NIFTY moves in it (the curve of the history, squared; average 1). */
const COUNTS = (() => { const x = Array.from({ length: DAY }, (_, m) => (0.75 + 1.1 * Math.exp(-m / 25) + 0.5 * Math.exp((m - DAY) / 40)) ** 2), a = x.reduce((p, q) => p + q, 0) / DAY; return x.map(v => v / a); })();
const inDay = (m: number) => Math.max(0, Math.min(DAY - 1, m));
/** After 15:30, when only futures and later options trade (0.60.0): how much a minute moves the price against an average one of the day. Nobody has published it yet; the shares have
 *  closed, so it is taken as calm: 0.4 of what a minute at noon moves. */
export const TAIL = 0.3;
const countOf = (m: number) => (m >= DAY ? TAIL * TAIL / 0.8087 : COUNTS[inDay(m)]);
/** A market's own numbers. one: how much an average minute moves the price (squared); k: how far its days go against what the single minutes make of them; late: how
 *  much less than those say it still goes when little of a day is left (large moves take hours). */
export interface VolBase { one: number; k: number; late: number }
/** The private market and the years before it; a competition. */
export const SIM_VOL: VolBase = { one: 0.00797 ** 2 / DAY, k: 1.12, late: 0.25 }, CUP_VOL: VolBase = { one: 0.00528 ** 2 / DAY, k: 1.38, late: 0.5 };
/** Where volatility comes from, after a finished minute: how much an average minute moved the price (squared) over the last hour (f) and over the last days (s), and
 *  the level the price came from (e, as a logarithm; it follows the market within days). */
export interface Vol { f: number; s: number; e: number }
/** fast, slow: how much a new minute counts (half of it is forgotten after 60 minutes and after 4 days); part: the part of the last hour; fall: how many percent dearer
 *  after a fall of one; low, high: the limits. */
export const VOL = { fast: 1 - 2 ** (-1 / 60), slow: 1 - 2 ** (-1 / 1500), part: 0.25, fall: 4, low: 0.05, high: 0.9 };
export const newVol = (price: number, B: VolBase): Vol => ({ f: B.one, s: B.one, e: Math.log(price) });
/** A minute is over: it closed at c, the one before at p (null: it was the first one of its day; the night itself only moves the price). lv: how much the market was set to
 *  move, against normal (Market Lab, Volatility Manager): what is remembered is the normal market. */
export function volStep(v: Vol, c: number, p: number | null, m: number, lv = 1): Vol {
  const x = p == null ? null : (Math.log(c / p) / lv) ** 2 / countOf(m);
  return { f: x == null ? v.f : v.f + VOL.fast * (x - v.f), s: x == null ? v.s : v.s + VOL.slow * (x - v.s), e: v.e + VOL.slow * (Math.log(c) - v.e) };
}
/** At-the-money volatility now: from the finished minutes and, inside a minute, from the price now (p: where the last one closed; null: none in this day). A jump counts at
 *  once and not at the end of its minute; so does another setting of the market (lv). */
export function volNow(v: Vol, B: VolBase, last: number, p: number | null, m: number, lv = 1): number {
  let f = v.f, s = v.s; if (p != null && last !== p) { const x = (Math.log(last / p) / lv) ** 2 / countOf(m); if (x > f) f += VOL.fast * (x - f); if (x > s) s += VOL.slow * (x - s); }
  return Math.min(VOL.high, Math.max(VOL.low, lv * B.k * Math.sqrt((VOL.part * f + (1 - VOL.part) * s) * DAY * 252) * Math.exp(-VOL.fall * (Math.log(last) - v.e))));
}
/** The same volatility if NIFTY stood at another price at this moment. */
export const volAt = (atm: number, last: number, S: number) => (S === last ? atm : Math.min(VOL.high, Math.max(VOL.low, atm * Math.pow(last / S, VOL.fall))));
const models = new Map<VolBase, Map<number, OptModel>>();
/** The prices of a market: what is left of a day after each of its minutes, in average minutes; whole days; and nights. The nights do not move more or less with the
 *  setting of the market (lv), so against the minutes of a calm market they count more. */
export function modelOf(B: VolBase, lv = 1): OptModel {
  let of = models.get(B); if (!of) models.set(B, of = new Map()); const had = of.get(lv); if (had) return had;
  const left = new Array<number>(DAY), mean = new Array<number>(DAY), night = NIGHT_MIN / Math.max(0.2, lv) ** 2; let sum = 0, part = 0;
  for (let m = DAY - 1; m >= 0; m--) { const f = 1 - B.late * (1 - sum / DAY) ** 2; left[m] = sum * f; mean[m] = part * f; sum += COUNTS[m]; part += COUNTS[m] * countsAt(m) ** 2; } const lost = DAY - part;
  const at = (m: number) => inDay(Math.floor(m)), over = (expD: number, d: number, m: number) => minsLeftAt(expD, d, m) <= 0, year = DAY * 252;
  const M: OptModel = { near: 0.03, night, time: (expD, d, m) => (over(expD, d, m) ? 0 : ((expD - d) * (DAY + night) + left[at(m)]) / year), mean: (expD, d, m) => (over(expD, d, m) ? 0 : (expD > d ? (expD - d) * (DAY + night) + left[at(m)] - lost : mean[at(m)]) / year) };
  if (of.size > 60) of.clear(); of.set(lv, M); return M;
}

// ---------- an expiry that is settled at an average (0.62.0) ----------
// The exchange does not settle an option at NIFTY's last price but at its average from 15:00 to 15:30 (from the volume-weighted average prices of its shares in this half hour). What has gone by
// of the half hour cannot change any more, so an option of the day feels less and less of what NIFTY does: all of it at 15:00, half at 15:15, nothing at 15:30. Its time value is smaller
// too, from the morning on. The simulation has no shares: here the average is that of NIFTY's closing prices of the 30 minutes, each of which counts the same.
/** The half hour: the minute of the session with which it begins (15:00), and how many minutes it has. */
export const MEAN_FROM = 345, MEAN_MIN = 30;
/** How much of a move in minute m the average still feels: it changes the closing prices of this minute and of those after it. */
const countsAt = (m: number) => Math.max(0, Math.min(1, (MEAN_FROM + MEAN_MIN - m) / MEAN_MIN));
/** The prices of a market whose expiries are settled at this average. on: the one of day d is; sum: what the closing prices of day d add up to from 15:00 up to (without) minute m. */
export function averaged(M: OptModel, on: (d: number) => boolean, sum: (d: number, m: number) => number): OptModel {
  const END = MEAN_FROM + MEAN_MIN;
  return { ...M, time: (e, d, m) => (M.mean && on(e) ? M.mean : M.time)(e, d, m), end: (S, e, d, m, last = S, ahead = 0) => {
    const at = d > e ? END : d === e ? Math.min(END, Math.floor(m)) : -1; if (at < MEAN_FROM || !on(e)) return null;
    const known = ahead > 0 ? Math.max(MEAN_FROM, Math.min(at, at - ahead)) : at, left = END - at; let s = sum(e, known) + left * S; for (let j = known; j < at; j++) s += last + (S - last) * (ahead - at + j + 1) / (ahead + 1);
    return { F: s / MEAN_MIN, w: left / MEAN_MIN };
  } };
}
/** The price at which it is settled: the average, to 0.05. */
export const settledAt = (sum: number) => r05(sum / MEAN_MIN);
/** What an option is worth when its expiry is over. avg: the average it is settled at, null: NIFTY's last price. */
export const settledValue = (i: { type: 'CE' | 'PE'; K: number }, avg: number | null, last: number) => { const S = avg ?? last, v = Math.max(0, i.type === 'CE' ? S - i.K : i.K - S); return avg == null ? v : r05(v); };
/** Such an average in words: 23,941.35. */
export const meanText = (avg: number) => avg.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Why a position ended with its expiry; avg: the average it was settled at, null: NIFTY's last price. */
export const settledWhy = (avg: number | null) => (avg == null ? 'Expiry settlement (intrinsic value)' : `Expiry settlement (average ${meanText(avg)})`);
export const r05 = (x: number) => Math.round(x * 20) / 20;

// ---------- the gap between bid and ask since 0.52.0 ----------
// Before, it was 0.4% of the premium, for every strike and at every moment: ₹0.50 for an option of ₹125. In the real market it is a few paise at the money of the nearest expiry. It is
// wider for what fewer people trade (deep in the money, later expiries), in the first minutes of a day, when the market is wild, and while NIFTY runs.
// Held against what others have measured and published: at the money 5 to 28 paise (Tradetron, the last minutes of the expiry of 8 September 2026); ₹12 a lot for whoever waits at the bid
// and the ask, half of the gap, over 36 NIFTY options (Kethan S E, SSRN 7667778, September and October 2026), so 37 paise on average. How much wider it gets, and when, is a judgement.
/** How restless those are who quote options: 1 in a calm hour of a usual market. atm: at-the-money volatility now; m: minute of the session; move: NIFTY's way in this minute and the one
 *  before it, as a part of its price. */
export function stirOf(B: VolBase, atm: number, m: number, move: number): number {
  const level = Math.min(5, Math.max(0.5, atm / (B.k * Math.sqrt(B.one * DAY * 252)))), usual = 0.8 * Math.sqrt(B.one * countOf(m)) * level;
  return (1 + 2 * Math.exp(-inDay(m) / 6)) * Math.pow(level, 0.7) * (1 + 0.6 * Math.min(3, Math.max(0, Math.abs(move) / usual - 1)));
}
/** The way that counts for it: what NIFTY has moved in the minute in progress, or in the one before it, which is forgotten while this one goes by (part: how much of it has gone by). */
export const lately = (now: number, before: number, part: number) => Math.max(Math.abs(now), Math.abs(before) * (1 - part));
/** The gap of one option in ₹, a multiple of 0.05. S: NIFTY; delta; T: time to expiry in years. */
export function gapOf(type: 'CE' | 'PE', K: number, S: number, delta: number, T: number, stir: number): number {
  if (T <= 0) return 0.05; const far = Math.max(1, T * 84), inside = (type === 'CE' ? S - K : K - S) / S * 100, w = inside > 0 ? Math.min(20, Math.exp(1.29 * inside / Math.sqrt(far))) : Math.min(1, Math.abs(delta) * 2);
  return Math.max(0.05, r05((0.04 + 0.11 * w * Math.pow(far, 0.6)) * stir));
}
/** An option's quote: mid (rounded to 0.05), bid and ask, the Greeks; theta per day = a session and the night after it. stir: how restless the market is (`stirOf`); without it the gap is
 *  0.4% of the premium, as everywhere before 0.52.0 and in competitions that began then. */
export function optionQuote(type: 'CE' | 'PE', K: number, expD: number, Sp: number, d: number, m: number, atm: number, M: OptModel = EVEN, stir?: number): OptQuote {
  const e = M.end?.(Sp, expD, d, m), F = e ? e.F : Sp, w = e ? e.w : 1, t = M.time(expD, d, m), vol = skewIv(atm, K, F, expD, d, m, M), g = bsFull(F, K, t, vol, type);
  const mid = Math.max(0.05, r05(g.p)), sp = stir == null ? Math.max(0.05, r05(mid * 0.004)) : gapOf(type, K, F, g.d, t, stir), low = Math.max(0.05, r05((stir == null ? mid : g.p) - sp / 2));
  const perDay = expD > d ? (DAY + M.night) / DAY : 1;
  return { mid, ltp: mid, bid: low, ask: stir == null ? r05(mid + sp / 2) : r05(low + sp), iv: vol, delta: g.d * w, gamma: g.g * w * w, theta: g.th * perDay * w * w, vega: g.vega, T: t, expired: t <= 0 };
}

/** What an option would cost in minute g with NIFTY at Sp then, for a patch, which looks ahead. now: this moment (day, minute of the session, minute of the market), NIFTY's price, the volatility at the money
 *  if it stood at Sp, and the time that is left in minute g. When the expiry is settled at an average, NIFTY goes there in a straight line. day: minutes of a day of this market. */
export function planned(P: OptModel, c: { type: 'CE' | 'PE'; K: number; exp: number }, Sp: number, now: { d: number; m: number; g: number; last: number; vol: number; t: number }, g: number, day: number) {
  const d = Math.floor(g / day), e = P.end?.(Sp, c.exp, d, g - d * day, now.last, g - now.g), F = e ? e.F : Sp, w = e ? e.w : 1, v = skewIv(now.vol, c.K, F, c.exp, now.d, now.m, P), x = bsFull(F, c.K, now.t, v, c.type);
  return { p: x.p, d: x.d * w, g: x.g * w * w, th: x.th * w * w, vega: x.vega, iv: v };
}

/** The expiries listed from day d, minute m: the next 4 weeklies (Tuesday, or Monday when Tuesday is a holiday) and
 *  the next 2 monthlies (the month's last one). date(i): the date of day i; isTD: a trading day. */
export function expiryDays(d: number, m: number, date: (i: number) => Date, isTD: (x: Date) => boolean) {
  const out: { d: number; monthly: boolean }[] = [];
  const tues: number[] = []; for (let i = d; i < d + 75; i++) { const x = date(i); if (x.getDay() === 2 || (x.getDay() === 1 && !isTD(new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1)))) { if (i > d || m < DAY - 1) tues.push(i); } }
  const lastTue = (i: number) => { const x = date(i); return !tues.some(t => t > i && date(t).getMonth() === x.getMonth()); };
  tues.slice(0, 4).forEach(i => out.push({ d: i, monthly: lastTue(i) }));
  let months = 0; for (const i of tues) { if (lastTue(i) && !out.some(e => e.d === i)) { out.push({ d: i, monthly: true }); } if (lastTue(i) && ++months >= 2) break; }
  out.sort((a, b) => a.d - b.d);
  return out;
}
