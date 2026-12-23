// Where an option traded last (0.51.0): at the ask, when somebody bought at once, or at the bid, when somebody sold. Before, its last price stood in the middle of the two, where
// nobody offers anything. Now it jumps from one side to the other with the trades, as on a real screen, and a stop on the premium hears it.
//
// One order in optionMarket.ts stands for those of many small traders, so a contract trades more often than that market has orders. How often follows from its strike and its
// expiry, as in the real chain: at the money in every fifth of a second, deep in the money once in seconds. Which side follows from who is at work: for two seconds or so
// mostly buyers or mostly sellers, and while NIFTY rises more often buyers of calls and sellers of puts.
//
// Nothing is remembered and nobody's chance is used up: the same contract at the same beat (0.2 seconds of market) has the same last trade, for a server that starts again,
// for two screens, and for the stop that waits. Bid, ask, volume and what an order pays stay what they are.
import { mix } from './breath';

const part = (key: number, n: number, salt: number) => mix(key ^ Math.imul(n + 11, salt)) / 4294967296;
/** The part of the beats in which a contract trades, 0.05 at least. S: NIFTY; T: time to expiry in years. Held against the real chain (NSE, 23 Dec 2026, lots of the day): at the
 *  money 160 lots a second, 500 points outside 70, 1,000 points outside 20, 500 points inside 3. */
export function busyOf(type: 'CE' | 'PE', K: number, S: number, T: number): number {
  const z = Math.log(K / S) / Math.max(0.0035, 0.12 * Math.sqrt(T)) * (type === 'CE' ? 1 : -1), share = z >= 0 ? Math.exp(-Math.pow(z / 1.35, 1.5)) : Math.exp(z / 0.4);
  return Math.max(0.05, 1 - Math.exp(-10 * share * Math.min(1, Math.pow(5 / Math.max(0.01, T * 252), 1.2))));
}
/** NIFTY's way in the minute so far, −1 to 1: from its first price to the price now. */
export const wayOf = (last: number, first: number) => { const m = last - first; return m / (Math.abs(m) + 6); };
/** Beats that one side is at work for. */
const RUN = 12, BACK = 60;
/** Whether the last trade of a contract was at the ask (true) or at the bid. day: its expiry, counted from the market's first live day; beat: 0.2 seconds of market since then;
 *  way: `wayOf` now. */
export function atAsk(type: 'CE' | 'PE', K: number, day: number, S: number, T: number, way: number, beat: number): boolean {
  const call = type === 'CE', key = mix(Math.imul(K * 2 + (call ? 1 : 0), 0x9E3779B1) ^ Math.imul(day + 3, 0x5BD1E995)), busy = busyOf(type, K, S, T);
  let t = beat; for (let n = 0; n < BACK && part(key, t, 0x27D4EB2F) >= busy; n++) t--;      // the beat of the last trade
  const buyers = part(key, Math.floor((t + key % RUN) / RUN), 0x165667B1) < 0.5 + 0.35 * way * (call ? 1 : -1);
  return part(key, t, 0x3C6EF372) < (buyers ? 0.83 : 0.17);
}
