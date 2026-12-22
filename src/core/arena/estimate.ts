// What a large futures order will probably cost, before it is sent (0.37.0). Measured with lab/impact.lab.ts: 60 markets, each compared with the same
// market without the order. It is an average of normal markets: news or a trend move NIFTY more than any order here.
import { IMPACT } from './engine';
import type { Heat } from './flow';
import { rungs, type AdvKind } from './advanced';

/** Lots → points that the average price is worse than the middle at the moment of sending (a market order of a large role). */
const COST: [number, number][] = [[1, 0.5], [10, 0.6], [25, 1.1], [50, 1.8], [100, 2.9], [150, 3.2], [200, 4.7], [300, 8.1], [500, 13.2]];
/** Points NIFTY stands away when a market order is done, for each lot; for orders that wait or take their time only the lasting part. */
const PUSH = 0.05;
export interface Forecast { avg: number; /** points worse than the middle now (negative: better) */ cost: number; /** points NIFTY will stand away because of it */ move: number; /** seconds of market time (0: at once) */ secs: number }

const line = (n: number) => { let i = 1; while (i < COST.length - 1 && COST[i][0] < n) i++; const [a, x] = COST[i - 1], [b, y] = COST[i]; return Math.max(0.5, x + (y - x) * (n - a) / (b - a)); };
/** Average price of n lots taken from the book now, best price first; null when the book that is known is too small. */
function walk(side: 1 | -1, n: number, mid: number, b: Heat): number | null {
  let left = n, val = 0; for (let p = side > 0 ? Math.ceil(mid + 0.01) : Math.floor(mid - 0.01), i = p - b.lo; i >= 0 && i < b.q.length; i += side, p += side) { const f = Math.min(left, b.q[i]); val += f * p; left -= f; if (left <= 0) return val / n; } return null;
}
export interface Ask { kind: 'MKT' | 'LMT' | 'SL' | AdvKind; side: 1 | -1; lots: number; mid: number; book?: Heat | null; burst: number | null; pace: number; px?: number; p1?: number; p2?: number; n?: number; mins?: number }
export function forecast(x: Ask): Forecast | null {
  if (!(x.lots > 0) || !(x.mid > 0)) return null; const at = (cost: number, move: number, secs: number): Forecast => ({ avg: x.mid + x.side * cost, cost, move: x.side * move, secs });
  if (x.kind === 'MKT' || x.kind === 'SL') { const from = x.kind === 'SL' && x.px ? x.px : x.mid, fast = Math.min(x.lots, x.burst ?? x.lots), now = x.kind === 'MKT' && x.book ? walk(x.side, fast, x.mid, x.book) : null, cost = Math.max(line(x.lots), now == null ? 0 : (now - x.mid) * x.side * fast / x.lots); return { avg: from + x.side * cost, cost: (from - x.mid) * x.side + cost, move: x.side * PUSH * x.lots, secs: x.burst == null || x.lots <= x.burst ? 0 : (x.lots - x.burst) / x.pace }; }
  if (x.kind === 'twap' || x.kind === 'vwap') return at(0.012 * x.lots, IMPACT * x.lots, (x.mins ?? 0) * 60);
  if (x.kind === 'lad') { const r = x.p1 && x.p2 && x.n ? rungs(x.p1, x.p2, x.n, x.lots) : null; if (!r) return null; return at((r.reduce((a, [p, q]) => a + p * q, 0) / x.lots - x.mid) * x.side, IMPACT * x.lots, 0); }
  return x.px ? at((x.px - x.mid) * x.side, IMPACT * x.lots, 0) : null;      // a limit order or an iceberg: its price or better
}
