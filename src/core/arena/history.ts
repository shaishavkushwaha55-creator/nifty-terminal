// The five years every player's chart shows before a competition's first day (0.30.0). They come from the public number
// `hseed`, so every device draws the same candles; the server needs only the last minutes (for option prices and the bots).
import { makeMarket } from '../sim/market';
import type { SimState } from '../sim/engine';
import { TapeEngine } from '../mp/TapeEngine';
import { tradingBefore } from '../mp/tape';

/** Five years of one-minute candles after a year of daily ones: the same length as the private simulator's history. */
export const ARENA_HISTORY = { histDays: 250, intraDays: 1310, history: 'realistic' as const };
export const historyEnd = (start: string) => { const [y, m, d] = tradingBefore(start).split('-').map(Number); return new Date(y, m - 1, d); };
/** The last n one-minute candles before the first day: [open, high, low, close, lots, day] (day −1 is the last one before it). */
export function arenaBefore(hseed: number, start: string, price0: number, n = 130): number[][] {
  const mk = makeMarket(hseed, { ...ARENA_HISTORY, engine: new TapeEngine(price0) as unknown as SimState, histEnd: historyEnd(start), endPrice: price0, remoteFills: true });
  return (mk.M.slice(mk.M.length - n) as { o: number; h: number; l: number; c: number; v: number; d: number }[]).map(b => [b.o, b.h, b.l, b.c, b.v, b.d - mk.LIVE0]);
}
