// The estimate that stands before a large order (0.37.0), against what the same order really does in the market.
import { describe, expect, it } from 'vitest';
import { forecast } from '../src/core/arena/estimate';
import { FUT, buy, cup, sell, who } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const base = { side: 1 as const, mid: 24000, burst: 150, pace: 5, size: 1 };
describe('estimate of an order', () => {
  it('by hand: more lots cost more, the time beyond the first 150 lots, limits at their price, a ladder at its average', () => {
    const m = (n: number) => forecast({ ...base, kind: 'MKT', lots: n })!; expect(m(1).cost).toBeCloseTo(0.5); expect(m(100).cost).toBeCloseTo(2.2); expect(m(100).avg).toBeCloseTo(24002.2); expect(m(500).cost).toBeCloseTo(8.5); expect(m(700).cost).toBeGreaterThan(m(500).cost); for (let n = 2; n < 800; n += 7) expect(m(n).cost).toBeGreaterThanOrEqual(m(n - 1).cost);
    expect(m(150).secs).toBe(0); expect(m(250).secs).toBe(20); expect(forecast({ ...base, kind: 'MKT', lots: 100, side: -1 })).toMatchObject({ avg: 24000 - 2.2, move: expect.closeTo(-3.4) }); expect(forecast({ ...base, size: null, kind: 'MKT', lots: 100 })).toMatchObject({ avg: 24002.9, move: 5 }); expect(forecast({ ...base, size: 2, kind: 'MKT', lots: 200 })!.cost).toBeCloseTo(2.2);      // a server from before 0.42.0; a market twice as large
    expect(forecast({ ...base, kind: 'ice', lots: 500, px: 23990 })).toMatchObject({ avg: 23990, cost: -10, move: expect.closeTo(14) }); expect(forecast({ ...base, kind: 'lad', lots: 100, p1: 23990, p2: 23972, n: 10 })!.avg).toBeCloseTo(23981); expect(forecast({ ...base, kind: 'lad', lots: 100, p1: 23990, p2: 23985, n: 10 })).toBeNull(); expect(forecast({ ...base, kind: 'twap', lots: 300, mins: 20 })).toMatchObject({ secs: 1200 }); expect(forecast({ ...base, kind: 'MKT', lots: 0 })).toBeNull();
  });
  it('a thin book costs more than the average says', () => {
    const q = new Array(81).fill(0); for (let i = 41; i < 81; i++) q[i] = 4; expect(forecast({ ...base, kind: 'MKT', lots: 40, book: { lo: 23960, q } })!.cost).toBeCloseTo(5.5, 5);
  });
  it('against the market: over 40 orders the average price is within 1.5 points of the estimate', () => {
    for (const n of [50, 120]) { let real = 0, said = 0; for (let k = 0; k < 40; k++) { const c = cup(500 + k); c.join(1, 'hedge'); c.go(120 + k * 20); const side = k % 2 ? 1 : -1, mid = c.h.E.middle(), lo = c.h.E.d.last - 40; said += forecast({ ...base, kind: 'MKT', lots: n, side, mid, book: { lo, q: c.h.E.bookAt(lo, 81) } })!.cost; c.ask(who(1), side > 0 ? buy(FUT, n) : sell(FUT, n)); c.go(3); real += (c.A(1).pos.FUT.avg - mid) * side; } expect(Math.abs(real - said) / 40).toBeLessThan(1.5); }
  });
});
