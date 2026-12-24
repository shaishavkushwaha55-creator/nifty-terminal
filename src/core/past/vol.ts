// What NIFTY's options cost in the past is not in a file of candles (0.59.0). Here the candles themselves say how nervous the market was: how far NIFTY moved over the last days, weeks and
// months, and whether it is falling. The four numbers below were fitted to India VIX from 2011 to 2025: the average of a year comes out at most 9% away from it, in most years less than 5%. What candles
// cannot know is fear of something that is still to come: before the elections of 2014 and 2019 India VIX stood about twice as high as this.
export interface DayBars { o: ArrayLike<number>; h: ArrayLike<number>; l: ArrayLike<number>; c: ArrayLike<number> }
const FAST = 0.7, SLOW = 0.975, LONG = 0.995, LEVEL = 2 ** (-1 / 6), FALL = 2, C = [1.637, 0.312, 0.696, 0.069] as const, LOW = 0.07, HIGH = 0.95, /** in a crash India VIX rises less than the candles: above 40 it goes 0.65 as far (its highest close was 83.6, on 24 March 2020) */ BEND = 0.4;
const bend = (v: number) => (v > BEND ? BEND + 0.65 * (v - BEND) : v);
/** India VIX counts calendar days, MAARG's option prices count trading minutes with a part of each night: the same premium has this much less volatility there. */
export const VIX_TO_MODEL = 0.905;
/** How much of a day's way is usually behind after m of 375 minutes: the first quarter of an hour moves about three times as much as one at noon. */
const SHARE = (() => { let s = 0; const a = Array.from({ length: 376 }, (_, m) => { const v = s; if (m < 375) s += (0.75 + 1.1 * Math.exp(-m / 25) + 0.5 * Math.exp((m - 375) / 40)) ** 2; return v; }); return a.map(x => x / s); })();
export const shareAt = (m: number) => SHARE[Math.max(0, Math.min(375, Math.round(m)))];
/** The way of a day, squared: the night before it, and its range. */
const way = (o: number, h: number, l: number, c: number, prev: number) => Math.log(o / prev) ** 2 + Math.max(0, 0.5 * Math.log(h / l) ** 2 - (2 * Math.LN2 - 1) * Math.log(c / o) ** 2);
/** A price that nobody could trade at (5 October 2012: 900 points down and up again within minutes, by one broker's mistake) is no fear: a range that the day itself has taken back counts only up to so many usual days. */
const TAME = 10, tamed = (v: number, c: number, prev: number, usual: number) => Math.min(v, Math.max(TAME * usual, 3 * Math.log(c / prev) ** 2));
export function pastVol(D: DayBars, n: number) {
  const F = new Float64Array(n), S = new Float64Array(n), L = new Float64Array(n), E = new Float64Array(n), first = Math.min(20, n); let a = 0; for (let i = 0; i < first; i++) a += way(D.o[i], D.h[i], D.l[i], D.c[i], i ? D.c[i - 1] : D.o[i]) / first; const at0 = a || 1e-4; let f = at0, s = at0, l = at0, e = n ? Math.log(D.c[0]) : 0;
  for (let i = 0; i < n; i++) { const v = tamed(way(D.o[i], D.h[i], D.l[i], D.c[i], i ? D.c[i - 1] : D.o[i]), D.c[i], i ? D.c[i - 1] : D.o[i], s); f = FAST * f + (1 - FAST) * v; s = SLOW * s + (1 - SLOW) * v; l = LONG * l + (1 - LONG) * v; e = LEVEL * e + (1 - LEVEL) * Math.log(D.c[i]); F[i] = f; S[i] = s; L[i] = l; E[i] = e; }
  const say = (f: number, s: number, l: number, e: number, px: number) => { const y = (x: number) => 100 * Math.sqrt(252 * x); return Math.min(HIGH, Math.max(LOW, bend((C[0] + C[1] * y(f) + C[2] * y(s) + C[3] * y(l)) / 100 * Math.exp(-FALL * (Math.log(px) - e))))); };
  return {
    /** As India VIX would say it, in the middle of day i: its opening, its highest and lowest price so far, the price now, and how much of a usual day's way is behind (0 to 1). Nothing later is used. */
    at(i: number, o: number, h: number, l: number, px: number, part: number): number {
      const f0 = i > 0 ? F[i - 1] : at0, s0 = i > 0 ? S[i - 1] : at0, l0 = i > 0 ? L[i - 1] : at0, v = tamed(way(o, h, l, px, i > 0 ? D.c[i - 1] : o), px, i > 0 ? D.c[i - 1] : o, s0) + 0.8 * (1 - part) * f0; return say(FAST * f0 + (1 - FAST) * v, SLOW * s0 + (1 - SLOW) * v, LONG * l0 + (1 - LONG) * v, i > 0 ? E[i - 1] : Math.log(o), px);
    },
    /** At the end of day i. */
    end: (i: number) => say(F[i], S[i], L[i], E[i], D.c[i])
  };
}
