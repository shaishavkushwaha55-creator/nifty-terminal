// The one plug for every broker (0.57.0). A broker is one file that speaks this language (zerodha.ts, upstox.ts), one entry on the server (src/live/brokers.ts) and one in
// BROKERS below. Nothing else in MAARG knows which broker it is. There are only ways to read here.
import type { Pipe } from './BrokerLink';

export type BrokerId = 'zerodha' | 'upstox';
/** An index, a future or an option, as the exchange has it. */
export interface Contract { /** the broker's own key for it */ id: string; /** as the exchange writes it */ name: string; kind: 'IDX' | 'FUT' | 'CE' | 'PE'; /** its last day, yyyy-mm-dd */ exp: string | null; K: number; lot: number }
/** t: when it begins, UTC (ms). A candle of a day begins at midnight in India. */
export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }
/** What the exchange says about something at this moment. */
export interface Live {
  id: string; px: number; /** the exchange's time, ms */ at?: number; /** traded today, in units */ v?: number; /** open interest, in units; its highest and lowest today */ oi?: number; bid?: number; bidQ?: number; ask?: number; askQ?: number;
  /** the day so far, and where the last one closed */ o?: number; h?: number; l?: number; prev?: number; /** the five best prices of both sides: price and quantity */ b?: number[][]; a?: number[][];
}
/** A part of an order that was done today. */
export interface Fill { id: string; order: string; /** as the exchange writes the contract */ name: string; ex: string; side: 1 | -1; qty: number; px: number; /** ms */ at: number; product: string }
export interface RealPosition { name: string; ex: string; product: string; /** in units; less than 0: sold */ qty: number; avg: number; ltp: number; /** booked and open today, ₹ before charges */ pnl: number }
/** The index a market stands on: how each broker calls it, and its options. */
export interface Under { id: string; /** what the options and futures are called */ root: string; name: string }
export const NIFTY50: Under = { id: 'NIFTY 50', root: 'NIFTY', name: 'NIFTY 50' };

/** A line of live prices. */
export interface Line { /** these from now on, and no others */ watch(l: Contract[]): void; close(): void }
export interface LineEvents { live(l: Live[]): void; /** the connection is there, or not; why: the broker wants a new login */ state(on: boolean, why?: 'login'): void; /** one of his orders changed at the broker */ order?(): void; /** the market is open: prices have to come */ open?(): boolean }
export interface Broker {
  id: BrokerId;
  /** The index, its futures and its options that can be traded now. */
  contracts(u: Under): Promise<Contract[]>;
  /** One-minute candles, or those of days, from one date to another (yyyy-mm-dd, both included), oldest first. */
  candles(c: Contract, every: 'minute' | 'day', from: string, to: string): Promise<Candle[]>;
  /** Today's minutes from a moment on (or a few more), with the one in progress. */
  fresh(c: Contract, since: number): Promise<Candle[]>;
  /** India VIX by day, oldest first: how volatile NIFTY was, for Bar Replay on past days. */
  vix?(from: string, to: string): Promise<Candle[]>;
  /** One look at up to 250 of them. */
  look(l: Contract[]): Promise<Live[]>;
  line(on: LineEvents): Line;
  /** His own trades, positions and money there; absent: this connection is for prices only. */
  own?: { fills(): Promise<Fill[]>; positions(): Promise<RealPosition[]>; /** free for new trades, ₹ */ free(): Promise<number | null> };
}
/** What the window about brokers says and asks. */
export interface BrokerInfo { id: BrokerId; name: string; /** what he types in, once */ fields: { id: string; label: string; secret: boolean; hint: string }[]; /** he logs in on the broker's page every trading day */ daily: boolean; /** what it gives */ prices: boolean; trades: boolean; /** how many lines of live prices it opens at the same time (0.57.1) */ lines: number; /** its rules allow paper trading on its prices, for one's own private use (0.58.0) */ paper: boolean; make: (p: Pipe) => Broker }
export const DAY_MS = 86_400_000, IST = 330 * 60_000;
/** The date in India at a moment, and the moment a date begins there. */
export const dateIn = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10), startOf = (day: string) => Date.parse(day + 'T00:00:00Z') - IST, addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
/** Pieces of a time that one question may ask for, the newest first. */
export function pieces(from: string, to: string, days: number): [string, string][] { const out: [string, string][] = []; for (let b = to; b >= from; b = addDays(b, -days)) { const a = addDays(b, 1 - days); out.push([a > from ? a : from, b]); } return out; }
/** A moment as India writes it: "2026-12-24 09:15:00". */
export const istText = (ms: number) => new Date(ms + IST).toISOString().slice(0, 19).replace('T', ' ');
/** "2026-12-24T09:15:00+0530" or "2026-12-24 09:15:00": a moment in India. */
export function istTime(s: string): number { const n = (a: number, b: number) => Number(s.slice(a, b)); return Date.UTC(n(0, 4), n(5, 7) - 1, n(8, 10), n(11, 13), n(14, 16), n(17, 19) || 0) - IST; }
