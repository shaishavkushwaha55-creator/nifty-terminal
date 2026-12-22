// The inside of a 1-minute candle (0.34.0). Only its open, high, low, close and volume are recorded, so Bar Replay makes a natural way through
// them: it starts at the open, touches the high and the low, stays inside them all the time and ends exactly at the close. The way belongs to
// the candle (the same every time it is played), and the orders of a replay are filled along this same way, so what the screen shows is what
// the account gets.

export interface Ohlc { g: number; o: number; h: number; l: number; c: number }
/** Ticks in one minute: two in a second of the market's time. */
export const TICKS = 120;
/** p: the price after each tick, v: the share of the minute's volume traded by then (0…1), a and b: the ticks that touch the first and the second extreme. */
export interface MinuteWay { p: Float64Array; v: Float64Array; a: number; b: number }

/** The way price is taken to have moved inside a minute: open, then the nearer extreme, then the other one, then the close (the usual rule of
 *  chart back-testers). Decides whether a target or a stop came first when one minute touched both. */
export function minutePath(b: { o: number; h: number; l: number; c: number }): number[] {
  return b.h - b.o < b.o - b.l ? [b.o, b.h, b.l, b.c] : [b.o, b.l, b.h, b.c];
}

/** A small random generator with the candle as its seed. */
function dice(seed: number) {
  let s = seed | 0; const next = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  let spare: number | null = null;
  return { u: next, n: () => { if (spare != null) { const x = spare; spare = null; return x; } const r = Math.sqrt(-2 * Math.log(next() || 1e-9)), a = 2 * Math.PI * next(); spare = r * Math.sin(a); return r * Math.cos(a); } };
}

/** step: the market's smallest price step. */
export function minuteWay(m: Ohlc, step = 0.05): MinuteWay {
  const N = TICKS, p = new Float64Array(N), v = new Float64Array(N), [o, e1, e2, c] = minutePath(m), R = m.h - m.l;
  const d = dice(Math.imul(m.g + 1, 0x9E3779B1) ^ Math.imul(Math.round(m.o * 20), 0x85EBCA6B) ^ Math.imul(Math.round(m.c * 20), 0xC2B2AE35) ^ Math.round((m.h - m.l) * 20));
  const snap = (x: number) => Math.round(Math.round(x / step) * step * 1e6) / 1e6;
  // when the two extremes are touched; an open or a close that is an extreme itself needs no extra point
  const a = o === e1 ? 0 : Math.round(N * (0.1 + 0.32 * d.u())), b = e2 === c ? N - 1 : Math.min(Math.round(N * 0.9), a + Math.max(6, Math.round(N * (0.14 + 0.38 * d.u()))));
  const edge = Math.min(R * 0.2, Math.max(step, R * 0.03)), hi = m.h - edge, lo = m.l + edge, sd = R / (1.6 * Math.sqrt(N));
  /** From x0 at tick k0 to x1 at tick k1: a random walk that ends where it must, never beyond the edges in between. */
  const leg = (k0: number, x0: number, k1: number, x1: number) => {
    const n = k1 - k0; if (n <= 0) return; const w = new Float64Array(n + 1); for (let j = 1; j <= n; j++) w[j] = w[j - 1] + d.n() * sd;
    for (let j = 1; j < n; j++) {
      const t = j / n; let x = x0 + (x1 - x0) * t + w[j] - t * w[n];
      if (x > hi) x = hi - (x - hi) * 0.6; if (x < lo) x = lo + (lo - x) * 0.6;
      p[k0 + j] = snap(Math.max(lo, Math.min(hi, x)));
    }
    p[k1] = x1;
  };
  if (R <= 0) p.fill(m.c); else { p[0] = o; leg(0, o, a, e1); leg(a, e1, b, e2); leg(b, e2, N - 1, c); p[N - 1] = c; }
  // volume: every tick trades something, a fast tick more
  let sum = 0; for (let k = 0; k < N; k++) { sum += 0.25 - Math.log(d.u() || 1e-9) * (0.6 + (R > 0 && k ? Math.abs(p[k] - p[k - 1]) / R * 12 : 0)); v[k] = sum; } for (let k = 0; k < N; k++) v[k] /= sum; v[N - 1] = 1;
  return { p, v, a, b };
}
