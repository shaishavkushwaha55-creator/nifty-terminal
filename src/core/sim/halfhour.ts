// The last half hour of an expiry day in a market whose candles come from somewhere else: a file (core/past) or a broker (core/real), 0.63.0. There minutes can be missing, and prices have two decimals.
// How such an expiry is settled, and what its options are worth until then, stands in pricing.ts.
import { MEAN_FROM, MEAN_MIN, planned, type OptModel } from './pricing';

/** What the closing prices of a day add up to, from 15:00 up to (without) minute m of a usual day. Where a minute is missing, the price before it stands (before the first one of the day its opening).
 *  from: the place of 15:00 in the list of minutes M. null: nothing of that day is here. */
export function halfHour(M: ArrayLike<{ g: number; d: number; o: number; c: number }>, idxOfG: (g: number) => number, d: number, from: number, m: number): number | null {
  let i = idxOfG(from), px = i >= 0 && M[i].d === d ? M[i].c : null, s = 0; if (px == null) { const n = M[i + 1]; if (n?.d !== d) return null; px = n.o; }
  for (let j = 0, n = Math.min(m - MEAN_FROM, MEAN_MIN); j < n; j++) { while (i + 1 < M.length && M[i + 1].d === d && M[i + 1].g <= from + j) px = M[++i].c; s += px; } return s;
}
/** The average to 0.05, from the sum of the thirty prices. Counted in hundredths, so that an average in the middle between two such steps does not depend on how a computer adds them up. */
export const settledFrom = (sum: number) => Math.round(Math.round(sum * 100) / (5 * MEAN_MIN)) / 20;

/** A plan (pricing.ts: planned) in minutes of usual days. now: this moment; then: the other one, `ahead` minutes later, with t left until the expiry. */
export const plannedAt = (P: OptModel, c: { type: 'CE' | 'PE'; K: number; exp: number }, Sp: number, now: { d: number; m: number; last: number; vol: number }, then: { d: number; m: number; ahead: number; t: number }) => {
  const day = 1000, g = then.d * day + then.m; return planned(P, c, Sp, { ...now, g: g - then.ahead, t: then.t }, g, day);      // more places than any day has minutes
};
