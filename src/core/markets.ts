// Everything that belongs to one market (0.40.0; the owner's document of 22 Dec 2026, 16:01, sections 3, 4 and 6): hours, time zone, holidays, currency, size of
// a lot, price step, volume and how it moves. The engines, the chart and the accounts read it from here. A new market is one more entry at the end of this file.
import { NSE_HOLIDAYS } from './sim/nseHolidays';
import { offsetAt } from './time';

export type MarketId = 'nifty' | 'nas100';
export interface MarketDef {
  id: MarketId; /** as the chart and the lists write it */ name: string; full: string;
  /** The zone its exchange lives in, the opening (minutes after midnight there) and the minutes of a full session. */
  zone: string; open: number; minutes: number;
  /** NIFTY since 3 August 2026 (0.60.0): the minute at which the index closes and the options of that day end (375: 15:30), while everything else trades on. Absent: all end together. */
  index?: number;
  /** What expires on this date is settled at the average of the index over its last half hour (0.62.0, sim/pricing.ts: averaged). Absent: at its last price. */
  mean?(day: string): boolean;
  /** A date in the market's zone, yyyy-mm-dd. holiday: closed all day. short: the minutes of a session that ends early, or null. */
  holiday(day: string): boolean; short(day: string): number | null;
  /** The money its prices are in; ₹ needs no rate. */
  money: '₹' | '$';
  /** One lot: what a point is worth in that money, the smallest order and its step. */
  pointValue: number; minLot: number; lotStep: number; /** what the volume counts */ unit: string;
  /** The smallest price step in points. */
  step: number;
  /** Has an option chain (NIFTY: weekly and monthly options). */
  options: boolean;
  /** Margin as a part of the position's value (null: as the Indian exchange asks for it, arena/margin.ts), and the part of it below which everything is closed. */
  margin: number | null; closeOut: number;
  /** The usual commission for one lot and one side, in its own money; the owner can set another one. null: the Indian futures charges. */
  fee: number | null;
  /** Contracts traded on an average day (null: what the bots happen to trade). It decides how large the bots' orders are, it is never drawn by itself. */
  volume: number | null;
  /** Volume through the day against its average: m minutes after the opening of a session of n minutes. */
  busy: ((m: number, n: number) => number) | null;
  /** Five years of history: price at its start (null: as it comes) and at its end, its last day, volatility of a day against NIFTY's. */
  history: { from: number | null; to: number; last: string; vol: number; /** trading days of one-minute candles; absent: as many as NIFTY has */ days?: number };
  /** Points that a new patch puts its stop away from the entry. */
  stop: number;
  /** How the live market moves (sim/engine.ts: EngineMarket); absent: as NIFTY does. cup: the same for a competition, whose engine is another one
   *  (arena/engine.ts: vol, legs, walk), measured with lab/nasarena.lab.ts. */
  live?: { vol: number; news: number; night: number; cup: { move: number; legs: number; walk: number } };
}

// ---------------------------------------------------------------- the calendar of the US exchanges
const two = (n: number) => String(n).padStart(2, '0'), iso = (y: number, m: number, d: number) => `${y}-${two(m)}-${two(d)}`, wd = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
/** The nth (1, 2, …) or last (0) given weekday of a month. */
const nth = (y: number, m: number, day: number, n: number) => { if (n) return 1 + (day - wd(y, m, 1) + 7) % 7 + 7 * (n - 1); const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return last - (wd(y, m, last) - day + 7) % 7; };
/** Good Friday: two days before Easter (Gregorian calendar). */
function goodFriday(y: number): string { const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30, l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114, d = new Date(Date.UTC(y, Math.floor(n / 31) - 1, n % 31 + 1) - 2 * 86_400_000); return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
/** Closed for a day of mourning or the like: not to be had from a rule. */
const US_EXTRA = new Set(['2018-12-05', '2025-01-09']);
const usYears = new Map<number, { off: Set<string>; early: Set<string> }>();
/** The rules of the exchanges: a holiday on a Sunday is kept on Monday, on a Saturday on Friday (New Year's Day on a Saturday is not kept). 13:00 is the close
 *  on the day after Thanksgiving, and on 3 July and 24 December when they are trading days before the holiday itself. */
function us(y: number) {
  let r = usYears.get(y); if (r) return r; const off = new Set<string>(), early = new Set<string>(), keep = (m: number, d: number, saturday = true) => { const w = wd(y, m, d); if (w === 6 && !saturday) return; const x = new Date(Date.UTC(y, m - 1, d + (w === 6 ? -1 : w === 0 ? 1 : 0))); off.add(iso(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate())); };
  keep(1, 1, false); off.add(iso(y, 1, nth(y, 1, 1, 3))); off.add(iso(y, 2, nth(y, 2, 1, 3))); off.add(goodFriday(y)); off.add(iso(y, 5, nth(y, 5, 1, 0))); if (y >= 2022) keep(6, 19); keep(7, 4); off.add(iso(y, 9, nth(y, 9, 1, 1))); const t = nth(y, 11, 4, 4); off.add(iso(y, 11, t)); keep(12, 25);
  early.add(iso(y, 11, t + 1)); for (const [m, d] of [[7, 3], [12, 24]]) { const w = wd(y, m, d); if (w >= 1 && w <= 4 && !off.has(iso(y, m, d))) early.add(iso(y, m, d)); }
  r = { off, early }; usYears.set(y, r); return r;
}
export const usHoliday = (day: string) => US_EXTRA.has(day) || us(Number(day.slice(0, 4))).off.has(day);
export const usEarly = (day: string) => us(Number(day.slice(0, 4))).early.has(day);

// ---------------------------------------------------------------- the trading days of a market, and when they open
export const addDay = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
export const isOpenDay = (d: MarketDef, day: string) => { const w = new Date(day + 'T00:00:00Z').getUTCDay(); return w > 0 && w < 6 && !d.holiday(day); };
/** The first trading day on or after a date, and the last one before it. */
export function openDayFrom(d: MarketDef, day: string): string { for (let i = 0; i < 30 && !isOpenDay(d, day); i++) day = addDay(day, 1); return day; }
export function openDayBefore(d: MarketDef, day: string): string { day = addDay(day, -1); for (let i = 0; i < 30 && !isOpenDay(d, day); i++) day = addDay(day, -1); return day; }
/** Minutes of the session of a day. */
export const sessionOf = (d: MarketDef, day: string) => d.short(day) ?? d.minutes;
/** Minutes east of UTC on a trading day, at its midday in London (clocks change at night, outside every session). The clock changes come from a time zone
 *  database, for past and future years: on a screen the browser's (time.ts), on the server Google's (zoneSource, set by gatekeeper.gs). Only where neither can be
 *  asked the rule that holds since 2007 stands in: New York from the second Sunday of March to the first Sunday of November. A test compares the three. */
const RULES: Record<string, (day: string) => number> = {
  'Asia/Kolkata': () => 330,
  'America/New_York': day => { const y = Number(day.slice(0, 4)); return day >= iso(y, 3, nth(y, 3, 0, 2)) && day < iso(y, 11, nth(y, 11, 0, 1)) ? -240 : -300; }
};
export const ruleOffset = (d: MarketDef, day: string) => RULES[d.zone](day);
type ZoneSource = (zone: string, ms: number) => number;
let ask: ZoneSource | null = typeof Intl === 'undefined' ? null : offsetAt; const found = new Map<string, number>();
/** Another time zone database than the browser's. */
export function zoneSource(f: ZoneSource | null) { ask = f; found.clear(); }
export function offsetOf(d: MarketDef, day: string): number {
  const key = d.zone + day; let v = found.get(key); if (v !== undefined) return v;
  try { v = ask ? ask(d.zone, Date.parse(day + 'T12:00:00Z')) : NaN; } catch { v = NaN; } if (!(Math.abs(v) <= 900)) v = ruleOffset(d, day); found.set(key, v); return v;
}
/** The moment (UTC, ms) when a trading day opens. */
export const openMs = (d: MarketDef, day: string) => Date.parse(day + 'T00:00:00Z') + (d.open - offsetOf(d, day)) * 60_000;
/** The date in the market's own zone at a moment. */
export function dayAt(d: MarketDef, ms: number): string { const day = new Date(ms + offsetOf(d, new Date(ms).toISOString().slice(0, 10)) * 60_000).toISOString().slice(0, 10); return new Date(ms + offsetOf(d, day) * 60_000).toISOString().slice(0, 10); }
/** The session that is running at a moment, or the next one: its day, and when it opens and closes. */
export function sessionAt(d: MarketDef, ms: number): { day: string; open: number; close: number } { let day = openDayFrom(d, dayAt(d, ms)); for (;;) { const open = openMs(d, day), close = open + sessionOf(d, day) * 60_000; if (ms < close) return { day, open, close }; day = openDayFrom(d, addDay(day, 1)); } }

/** The real market is open at this moment. */
export const openNow = (d: MarketDef, ms: number) => sessionAt(d, ms).open <= ms;

// ---------------------------------------------------------------- the markets
/** Heavy after the opening and before the close, light around midday: the shape of a US index future's day session. On average 1. */
const usShape = (x: number) => 0.6 + 1.75 * Math.exp(-x * 390 / 32) + 1.15 * Math.exp(-(1 - x) * 390 / 24), usMean = (() => { let s = 0; for (let m = 0; m < 390; m++) s += usShape((m + 0.5) / 390); return s / 390; })();
export const MARKETS: Record<MarketId, MarketDef> = {
  nifty: { id: 'nifty', name: 'NIFTY', full: 'NIFTY 50', zone: 'Asia/Kolkata', open: 555, minutes: 375, holiday: d => NSE_HOLIDAYS.has(d), short: () => null, money: '₹', pointValue: 65, minLot: 1, lotStep: 1, unit: 'lots', step: 1, options: true, margin: null, closeOut: 0.5, fee: null, volume: null, busy: null, history: { from: null, to: 24000, last: '2026-11-27', vol: 1 }, stop: 30 },
  nas100: { id: 'nas100', name: 'NAS100', full: 'Nasdaq-100 (Micro E-mini)', zone: 'America/New_York', open: 570, minutes: 390, holiday: usHoliday, short: d => (usEarly(d) ? 210 : null), money: '$', pointValue: 1, minLot: 0.1, lotStep: 0.1, unit: 'contracts', step: 1, options: false, margin: 0.05, closeOut: 0.5, fee: 0, volume: 3_000_000, busy: (m, n) => usShape((m + 0.5) / n) / usMean, history: { from: 16000, to: 27900, last: '2026-12-21', vol: 1.25, days: 1256 }, stop: 40, live: { vol: 1.1, news: 1.25, night: 0.0055, cup: { move: 1.35, legs: 0.55, walk: 2 } } }
};
/** Until when NIFTY's futures and options trade, in minutes after 9:15: 15:30 like the index, 15:40 from 3 August 2026, 15:45 from 7 December 2026. What expires on a day ends at 15:30 on it. */
export const foMinutes = (day: string) => (day < '2026-08-03' ? 375 : day < '2026-12-07' ? 385 : 390);
/** NIFTY with these hours, for markets that begin with 0.60.0 or later: each day has the hours that it had in the real market, and a new SIM market begins on 7 December 2026, the first day with those of today.
 *  A market that runs keeps those it began with. */
export const NIFTY_LATE: MarketDef = { ...MARKETS.nifty, minutes: 390, index: 375, history: { ...MARKETS.nifty.history, last: '2026-12-04' }, short: d => { const n = foMinutes(d); return n < 390 ? n : null; } };
/** … and with the settlement of the exchange, for markets that begin with 0.62.0 or later: an expiry ends at the average of NIFTY from 15:00 to 15:30 (the exchange: from the volume-weighted average prices of its
 *  shares in this half hour). So it was until July 2026, and so it is since 7 December 2026; in between the price of the closing auction counted, and here the last one. */
export const NIFTY_MEAN: MarketDef = { ...NIFTY_LATE, mean: d => d < '2026-08-03' || d >= '2026-12-07' };
export const defOf = (m: MarketId | null | undefined, late?: boolean | 1, mean?: boolean): MarketDef => ((m ?? 'nifty') !== 'nifty' ? MARKETS[m!] : mean ? NIFTY_MEAN : late ? NIFTY_LATE : MARKETS.nifty);
/** The market of a competition: from its fifth kind on NIFTY has these hours, from its sixth on this settlement. */
export const defOfCup = (c: { market?: MarketId | null; gen?: number | null }): MarketDef => defOf(c.market, (c.gen ?? 0) >= 5, (c.gen ?? 0) >= 6);
/** ₹ for one $: the interbank close of 18 December 2026. It can be changed; a market keeps the rate it started with. */
export const USD_INR = 92.35;
/** What the owner can change (Master Control, and the Lab of a private market): a new market or competition starts with it. */
export interface FxPrefs { rate: number; /** contracts one lot is: a point of one lot is worth so many dollars */ lot: number; /** % of the position's value */ margin: number; /** $ of commission for one lot and one side */ fee: number; /** contracts a day */ volume: number }
export const FX_KEYS = ['rate', 'lot', 'margin', 'fee', 'volume'] as const;
export const fxDefaults = (d: MarketDef): FxPrefs => ({ rate: USD_INR, lot: 1, margin: (d.margin ?? 0.05) * 100, fee: d.fee ?? 0, volume: d.volume ?? 1_000_000 });
export const fxLimits = (d: MarketDef): Record<keyof FxPrefs, [number, number]> => { const v = d.volume ?? 1_000_000; return { rate: [20, 300], lot: [0.1, 100], margin: [1, 50], fee: [0, 100], volume: [Math.round(v / 15), Math.round(v * 20 / 3)] }; };
/** What was saved, each value inside its limits, else as it is usual in this market. */
export function fxPrefsOf(saved: unknown, d: MarketDef): FxPrefs { const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<FxPrefs>, out = fxDefaults(d), lim = fxLimits(d); for (const k of FX_KEYS) { const v = Number(s[k]), [a, b] = lim[k]; if (s[k] != null && v >= a && v <= b) out[k] = v; } return out; }
