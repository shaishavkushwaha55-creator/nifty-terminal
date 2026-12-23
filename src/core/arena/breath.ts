// A price of an order book never keeps its size for long (0.50.0): new orders come and others are taken back all the time, at every price at its own moments, and most often near
// the best one. Before, a size changed only when the price moved, somebody traded, or a new minute began, so in a calm market a book stood still for seconds.
// Only sizes breathe. Prices, trades and the market's chance stay what they are, and a size is on average what it was. The same beat gives the same book: for a server that starts
// again, for two screens, and for an order that takes what the screen shows.

/** A number between 0 and 2³² that looks like chance and is always the same for the same x. */
export const mix = (x: number) => { x = Math.imul(x ^ (x >>> 15), 0x2C1B3C6D); x = Math.imul(x ^ (x >>> 12), 0x297A2D39); return (x ^ (x >>> 15)) >>> 0; };
/** Places from the best price outwards, asks and bids in turn; further out it is as at the last one. */
const PLACES = 24, N = PLACES * 2, EVERY = new Int32Array(N), FIRST = new Int32Array(N), WIDE = new Float64Array(N);
for (let i = 0; i < N; i++) { const l = i >> 1, h = mix(i + 1), n = l < 5 ? 2 + h % 7 : 6 + h % 25; EVERY[i] = n; FIRST[i] = (h >>> 8) % n; WIDE[i] = l === 0 ? 0.42 : l < 3 ? 0.3 : l < 6 ? 0.22 : 0.16; }
/** How the size at the l-th price stands to its usual one: 0.58 to 1.42 at the best price, 0.84 to 1.16 far from it. key: what tells this price of this book from all others; s: 1 for a bid; beat: 0.2 seconds of market. */
export function breath(key: number, l: number, s: number, beat: number): number { const i = (l < PLACES ? l : PLACES - 1) * 2 + (s > 0 ? 1 : 0); return 1 + WIDE[i] * (mix(key ^ Math.imul(Math.floor((beat + FIRST[i]) / EVERY[i]) + 7, 0x9E3779B1)) / 0x80000000 - 1); }
const now: number[] = [];
/** The places whose size is another one than a beat before: twice the place, and one more for a bid. The list is good until the next call. */
export function turning(beat: number): readonly number[] { now.length = 0; for (let i = 0; i < N; i++) if ((beat + FIRST[i]) % EVERY[i] === 0) now.push(i); return now; }
