// The five years every player's chart shows before a competition's first day (0.30.0). They come from the public number
// `hseed`, so every device draws the same candles; the server needs only the last minutes (for option prices and the bots).
import { makeMarket } from '../sim/market';
import type { SimState } from '../sim/engine';
import { TapeEngine } from '../mp/TapeEngine';
import { MARKETS, defOfCup, openDayBefore, type MarketId } from '../markets';
import { worldOf, type WorldConf } from './world';

/** Five years of one-minute candles after a year of daily ones: the same length as the private simulator's history. */
export const ARENA_HISTORY = { histDays: 250, intraDays: 1310, history: 'realistic' as const };
export const historyEnd = (start: string, market: MarketId = 'nifty') => { const [y, m, d] = openDayBefore(MARKETS[market], start).split('-').map(Number); return new Date(y, m - 1, d); };
/** The tape of a competition's market: NIFTY's, or (0.44.0) that of another market with its own hours and sizes. */
export const tapeFor = (price0: number, c: WorldConf) => { const W = worldOf(c); return new TapeEngine(price0, { DAY: W.DAY, open: W.def.open, len: W.len, size: W.size }); };
/** What makeMarket has to know of another market than NIFTY. */
export const historyOf = (c: Pick<WorldConf, 'market' | 'fx' | 'gen'>) => { const def = defOfCup(c); return { ...ARENA_HISTORY, ...(def.id === 'nifty' ? (def.index ? { market: def } : {}) : { intraDays: def.history.days ?? ARENA_HISTORY.intraDays, market: def, fx: c.fx }) }; };
/** The last n one-minute candles before the first day: [open, high, low, close, lots, day] (day −1 is the last one before it). */
export function arenaBefore(hseed: number, start: string, price0: number, n = 130, c: Pick<WorldConf, 'market' | 'fx' | 'gen'> = {}): number[][] {
  const mk = makeMarket(hseed, { ...historyOf(c), engine: tapeFor(price0, { ...c, start, lot: 1 }) as unknown as SimState, histEnd: historyEnd(start, c.market), endPrice: price0, remoteFills: true });
  return (mk.M.slice(mk.M.length - n) as { o: number; h: number; l: number; c: number; v: number; d: number }[]).map(b => [b.o, b.h, b.l, b.c, b.v, b.d - mk.LIVE0]);
}
