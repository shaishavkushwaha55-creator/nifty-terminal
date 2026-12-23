// Advanced orders of players with a role (0.37.0): iceberg, ladder, and orders worked over time (TWAP, VWAP). This file knows the rules and the
// plans; host.ts puts the orders into the book and the fills into the account. The trailing stop, the worst price of a market order, and pausing
// or editing single orders belong to ordinary orders and are in host.ts.
// Nothing here ever reaches another player: he sees the lots that stand in the book, without a name and without a mark.
import { LOTS_A_STEP, NIFTY_WORLD, SPC, TOD_AVG, type EngineWorld, type Side } from './engine';

export type AdvKind = 'ice' | 'lad' | 'twap' | 'vwap';
export const ADV_NAMES: Record<AdvKind, string> = { ice: 'Iceberg', lad: 'Ladder', twap: 'TWAP', vwap: 'VWAP' };
export interface Adv {
  id: number; k: AdvKind; side: Side; /** in all */ lots: number; done: number; /** lots × price so far, for the average */ val: number;
  st: 'on' | 'paused' | 'done' | 'off'; /** why it is over or cannot go on */ why: string; t: string;
  /** Only makes a position smaller; it never opens one. */
  exit?: 1;
  /** Iceberg: its price, the lots that show, a little more or less in every part, parts so far. */
  px?: number; show?: number; vary?: 1; parts?: number; /** only on the player's screen: what of it stands in the book now */ now?: number;
  /** Ladder: first and last price, number of orders. The orders themselves are ordinary limit orders with this ladder's number. */
  p1?: number; p2?: number; n?: number;
  /** Over time: first and last step; the market's volume when it began; when it was paused, and the volume then; the worst price it pays. */
  from?: number; to?: number; v0?: number; at?: number; vp?: number; worst?: number; /** lots that were done when the plan was made (or changed) */ base?: number;
}
export const live = (x: Adv) => x.st === 'on' || x.st === 'paused';
/** Most advanced orders at a time, orders of a ladder, lots that an iceberg shows, waiting orders of one player. */
export const MOST = { adv: 12, rungs: 20, show: 100, orders: 80 };

/** The next part of an iceberg. With `vary` 70 to 130% of the shown size, always the same for the same part, so a saved market goes on exactly. */
export function nextPart(x: Adv): number {
  const left = x.lots - x.done; let n = x.show!;
  if (x.vary) { let h = Math.imul(x.id * 7919 + (x.parts ?? 0) * 104729 + 17, 0x9e3779b1) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0; n = Math.round(n * (0.7 + 0.6 * ((h >>> 8) / 0x1000000))); }
  return Math.max(1, Math.min(left, n));
}
/** The orders of a ladder: evenly spaced prices, the lots divided as evenly as whole lots allow (the first ones get what is left over). null: the
 *  prices are too close together for so many orders. */
export function rungs(a: number, b: number, n: number, lots: number): [number, number][] | null {
  if (n < 1 || lots < n || Math.abs(b - a) < n - 1) return null; const base = Math.floor(lots / n), more = lots % n;
  return Array.from({ length: n }, (_, i) => [Math.round(n === 1 ? a : a + (b - a) * i / (n - 1)), base + (i < more ? 1 : 0)] as [number, number]);
}
/** The market such an order runs in: its hours and busy times, and the size of its volume against the normal one (NIFTY: judged without it). */
export type Pace = Pick<EngineWorld, 'steps' | 'len' | 'tod'> & { z: number };
const NIFTY: Pace = { ...NIFTY_WORLD, z: 1 };
/** Lots that usually trade from one step to another of a day (without the last). */
const usual = (from: number, to: number, W: Pace) => { let v = 0; for (let s = from; s < to;) { const m = Math.floor((s % W.steps) / SPC), end = Math.min(to, s + SPC - (s % SPC)); v += (end - s) * LOTS_A_STEP * W.z * W.tod(m, W.len(Math.floor(s / W.steps))) / TOD_AVG; s = end; } return v; };
/** The part of the order that should be done at the end of this step. TWAP: evenly over the time. VWAP: in line with the market's volume, what
 *  has traded since the start (`traded`) against what is still to come, judged by the usual day and by how busy it has been so far. */
export function planned(x: Adv, step: number, traded: number, W: Pace = NIFTY): number {
  const all = Math.max(1, x.to! - x.from!), gone = Math.min(all, Math.max(0, step + 1 - x.from!)); if (gone >= all) return 1; if (x.k === 'twap') return gone / all;
  const cut = x.from! + gone, some = usual(x.from!, Math.min(x.to!, x.from! + 5 * SPC), W), was = usual(x.from!, cut, W), rest = usual(cut, x.to!, W) * (traded + some) / Math.max(1, was + some), v = Math.max(0, traded); return v + rest > 0 ? v / (v + rest) : gone / all;
}
/** What stands in the list of orders: "Iceberg", "Ladder of 10", "TWAP". */
export const advName = (x: Adv) => (x.k === 'lad' ? `Ladder of ${x.n}` : ADV_NAMES[x.k]);
