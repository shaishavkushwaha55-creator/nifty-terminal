// Multiplayer market (0.21.0): one shared simulated NIFTY for every player, run by the gatekeeper.
// This module is used on both sides: the gatekeeper (bundled into server/Code.gs) makes each trading day's tape,
// and the terminal turns the steps it receives into candles. Pure code: no browser or Google services.
//
// Time is the real Indian clock: Monday to Friday, 09:15 to 15:30 IST, closed on NSE holidays. A session has 375
// one-minute candles of 20 engine steps each (one step = 3 seconds), the same engine as the private Sim market.
import { makeSim, type SimState } from '../sim/engine';
import { NSE_HOLIDAYS } from '../sim/nseHolidays';
import { SMART_DEFAULTS } from '../sim/lab';

export const DAY = 375, SPC = 20, DAY_STEPS = DAY * SPC;
/** Multiplayer history before the first day: the same 1 year of daily and 120 days of 1-minute candles for everyone. */
export const MP_HISTORY = { histDays: 250, intraDays: 120, history: 'realistic' as const };
export const OPEN_SEC = (9 * 60 + 15) * 60;          // 09:15 IST, seconds after midnight
const IST_MS = 330 * 60_000;                           // India: UTC+05:30, no daylight saving

// ---------------------------------------------------------------- calendar (dates as 'YYYY-MM-DD')
const pad = (n: number) => String(n).padStart(2, '0');
const keyOfUTC = (d: Date) => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
const utcOfKey = (key: string) => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const addDays = (key: string, n: number) => keyOfUTC(new Date(utcOfKey(key) + n * 86_400_000));
export const dowOf = (key: string) => new Date(utcOfKey(key)).getUTCDay();
export const isTradingDay = (key: string) => { const w = dowOf(key); return w > 0 && w < 6 && !NSE_HOLIDAYS.has(key); };
/** The first trading day on or after a date. */
export function tradingOnOrAfter(key: string) { let k = key; for (let i = 0; i < 30 && !isTradingDay(k); i++) k = addDays(k, 1); return k; }
export const nextTradingDay = (key: string) => tradingOnOrAfter(addDays(key, 1));
/** The last trading day before a date. */
export function tradingBefore(key: string) { let k = addDays(key, -1); for (let i = 0; i < 30 && !isTradingDay(k); i++) k = addDays(k, -1); return k; }
/** Day number of a trading day in the competition (0 = the first day), or of the last trading day before a non-trading date. */
export function dayIndex(startKey: string, key: string): number {
  let n = -1;
  for (let k = startKey; k <= key; k = addDays(k, 1)) if (isTradingDay(k)) n++;
  return n;
}
export function dateOfDay(startKey: string, k: number): string {
  let key = tradingOnOrAfter(startKey);
  for (let i = 0; i < k; i++) key = nextTradingDay(key);
  return key;
}
/** The time in India: date, weekday and seconds after midnight. */
export function istNow(ms: number) {
  const d = new Date(ms + IST_MS);
  return { key: keyOfUTC(d), dow: d.getUTCDay(), sec: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds() + d.getUTCMilliseconds() / 1000 };
}

// ---------------------------------------------------------------- the market clock
export type MpStatus = 'not_started' | 'pre' | 'open' | 'closed' | 'holiday';
export interface MpClock {
  status: MpStatus;
  /** Today's day number when today is a trading day of the competition; otherwise the last day that has traded (-1: none yet). */
  k: number;
  /** Steps of day k that have happened (0 … 7,500). */
  step: number;
  /** Today in India. */
  date: string;
  /** The next session's date (when the market is not open now). */
  next: string | null;
  /** Milliseconds until the next 09:15 (when not open). */
  toOpenMs: number | null;
}
export function mpClock(nowMs: number, startKey: string): MpClock {
  const t = istNow(nowMs), first = tradingOnOrAfter(startKey);
  const toOpen = (key: string) => utcOfKey(key) + OPEN_SEC * 1000 - IST_MS - nowMs;
  if (t.key < first || (t.key === first && t.sec < OPEN_SEC)) return { status: 'not_started', k: -1, step: 0, date: t.key, next: first, toOpenMs: toOpen(first) };
  if (!isTradingDay(t.key)) { const nx = nextTradingDay(t.key); return { status: 'holiday', k: dayIndex(startKey, t.key), step: DAY_STEPS, date: t.key, next: nx, toOpenMs: toOpen(nx) }; }
  const k = dayIndex(startKey, t.key), s = t.sec - OPEN_SEC;
  if (s < 0) return { status: 'pre', k: k - 1, step: DAY_STEPS, date: t.key, next: t.key, toOpenMs: toOpen(t.key) };
  if (s >= DAY * 60) { const nx = nextTradingDay(t.key); return { status: 'closed', k, step: DAY_STEPS, date: t.key, next: nx, toOpenMs: toOpen(nx) }; }
  return { status: 'open', k, step: Math.min(DAY_STEPS, Math.floor(s / 3)), date: t.key, next: null, toOpenMs: null };
}

// ---------------------------------------------------------------- one trading day's tape
/** Every step of one session: the price after it (last), the highest and lowest price traded in it, and its volume.
 *  `open` is the price before the first step (after the overnight gap). */
export interface Steps { last: number[]; hi: number[]; lo: number[]; v: number[] }
export interface DayTape { k: number; date: string; prev: number; open: number; close: number; steps: string }

/** Each day's engine gets its own seed from the competition's secret seed. */
export const daySeed = (seed: number, k: number) => ((seed ^ Math.imul(k + 1, 0x9E3779B1)) >>> 0) || 1;

/** Makes day k: a fresh engine with smart bots trades one unseen day first (so the order book and the bots are in a
 *  natural state), then the real session, which opens with the engine's own overnight gap. Prices are moved by a
 *  constant so that the session's previous close is the competition's previous close. */
export function makeDayTape(seed: number, k: number, date: string, prevClose: number): DayTape {
  const S: SimState = makeSim(daySeed(seed, k), { start: prevClose });
  S.ctl = { ...S.ctl, ...SMART_DEFAULTS };
  for (let i = 0; i < DAY_STEPS; i++) S.fn.step();
  const st: Steps = { last: [], hi: [], lo: [], v: [] };
  let open = 0;
  for (let i = 0; i < DAY_STEPS; i++) {
    const n0 = S.candles.length, v0 = S.cur ? S.cur.v : 0;
    S.fn.step();
    if (i === 0) open = S.cur!.o;
    st.last.push(S.last); st.hi.push(S.hiStep); st.lo.push(S.loStep);
    st.v.push(S.candles.length > n0 ? S.cur!.v : S.cur!.v - v0);
  }
  const shift = Math.round(prevClose - S.prevClose);
  for (const a of [st.last, st.hi, st.lo]) for (let i = 0; i < a.length; i++) a[i] += shift;
  open += shift;
  return { k, date, prev: prevClose, open, close: st.last[DAY_STEPS - 1], steps: encodeSteps(open, st) };
}

// ---------------------------------------------------------------- compact steps: about 4 characters a step
// Per step: price change (zig-zag), high above max(before, after), low below min(before, after), volume.
// A value up to 61 is one character; a larger one is written as (base-36).
const ALPHA = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const tok = (v: number) => { if (!(v >= 0) || v !== Math.floor(v)) throw new Error('bad tape value ' + v); return v < 62 ? ALPHA[v] : '(' + v.toString(36) + ')'; };
export function encodeSteps(open: number, s: Steps, from = 0, to = s.last.length): string {
  let out = '', prev = from === 0 ? open : s.last[from - 1];
  for (let i = from; i < to; i++) {
    const a = s.last[i] - prev, za = a >= 0 ? 2 * a : -2 * a - 1;
    out += tok(za) + tok(s.hi[i] - Math.max(prev, s.last[i])) + tok(Math.min(prev, s.last[i]) - s.lo[i]) + tok(s.v[i]);
    prev = s.last[i];
  }
  return out;
}
/** prev: the price before the first step in the text (the day's open for a whole day). */
export function decodeSteps(prev: number, text: string): Steps {
  const s: Steps = { last: [], hi: [], lo: [], v: [] };
  let i = 0;
  const next = () => {
    const ch = text[i++];
    if (ch !== '(') { const v = ALPHA.indexOf(ch); if (v < 0) throw new Error('bad tape'); return v; }
    const end = text.indexOf(')', i); const v = parseInt(text.slice(i, end), 36); i = end + 1; return v;
  };
  while (i < text.length) {
    const za = next(), b = next(), c = next(), v = next();
    const last = prev + (za % 2 === 0 ? za / 2 : -(za + 1) / 2);
    s.last.push(last); s.hi.push(Math.max(prev, last) + b); s.lo.push(Math.min(prev, last) - c); s.v.push(v);
    prev = last;
  }
  return s;
}

/** One-minute candles [open, high, low, close, volume] from a day's steps (only the minutes that are complete
 *  within the first `n` steps, plus the minute in progress when `partial`). */
export function barsOf(open: number, s: Steps, n = s.last.length, partial = false): number[][] {
  const bars: number[][] = [];
  let prev = open;
  for (let i = 0; i < n; i++) {
    if (i % SPC === 0) bars.push([prev, prev, prev, prev, 0]);
    const b = bars[bars.length - 1];
    b[1] = Math.max(b[1], s.hi[i]); b[2] = Math.min(b[2], s.lo[i]); b[3] = s.last[i]; b[4] += s.v[i];
    prev = s.last[i];
  }
  if (!partial && n % SPC !== 0) bars.pop();
  return bars;
}
