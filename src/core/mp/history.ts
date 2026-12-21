// Multiplayer (0.21.1): the end of the history every player's chart shows before the first day. The gatekeeper keeps
// its last 120 minutes, because option IV looks back 100 minutes: so even the first fills of day 1 are priced exactly
// as the terminals price them.
import { makeMarket } from '../sim/market';
import type { SimState } from '../sim/engine';
import { TapeEngine } from './TapeEngine';
import { MP_HISTORY, tradingBefore } from './tape';
import type { Tail } from './fills';

export function historyTail(hseed: number, start: string, price0: number, n = 120): Tail {
  const [y, m, d] = tradingBefore(start).split('-').map(Number);
  const mk = makeMarket(hseed, { ...MP_HISTORY, engine: new TapeEngine(price0) as unknown as SimState, histEnd: new Date(y, m - 1, d), endPrice: price0, remoteFills: true });
  const tail = mk.M.slice(mk.M.length - n);
  return { c: tail.map((b: { c: number }) => b.c), d: tail.map((b: { d: number }) => b.d - mk.LIVE0) };
}
