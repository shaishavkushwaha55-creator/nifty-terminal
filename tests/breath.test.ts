// The sizes in an order book move all the time (0.50.0); prices, trades and the market's chance do not know it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { breath, turning } from '../src/core/arena/breath';
import { ArenaHost } from '../src/core/arena/host';
import { SimSource } from '../src/core/data/SimSource';
import { REAL_PRICES, REAL_SIZE, SMART_DEFAULTS } from '../src/core/sim/lab';
import { FUT, ce, cup, nas } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
afterEach(() => { vi.useRealTimers(); });
const BEATS = 3000, J = JSON.stringify;

describe('one price', () => {
  it('has its usual size on average, moves most at the best price, and the same beat gives the same size', () => {
    for (const l of [0, 1, 2, 4, 6, 12, 23, 40]) for (const s of [1, -1]) { let sum = 0, lo = 9, hi = 0; for (let b = 0; b < 60_000; b++) { const v = breath(24000 * 2 + l, l, s, b); sum += v; lo = Math.min(lo, v); hi = Math.max(hi, v); } expect(sum / 60_000).toBeCloseTo(1, 1); expect(Math.abs(sum / 60_000 - 1)).toBeLessThan(0.02); const w = l === 0 ? 0.42 : l < 3 ? 0.3 : l < 6 ? 0.22 : 0.16; expect(lo).toBeGreaterThanOrEqual(1 - w); expect(hi).toBeLessThanOrEqual(1 + w); expect(hi - lo).toBeGreaterThan(w * 1.9); }
    expect(breath(5, 3, 1, 777)).toBe(breath(5, 3, 1, 777)); expect(breath(5, 3, 1, 777)).not.toBe(breath(6, 3, 1, 777));
  });
  it('changes exactly when it is said to, the first five prices every second or so, the others within six', () => {
    const n = new Array(48).fill(0), gap = new Array(48).fill(0), last = new Array(48).fill(0); for (let b = 1; b < 6000; b++) { const t = new Set(turning(b)); for (let i = 0; i < 48; i++) { const s = i & 1 ? 1 : -1, same = breath(99, i >> 1, s, b) === breath(99, i >> 1, s, b - 1); expect(same).toBe(!t.has(i)); if (!same) { n[i]++; gap[i] = Math.max(gap[i], b - last[i]); last[i] = b; } } }
    for (let i = 0; i < 48; i++) expect(gap[i]).toBeLessThanOrEqual(i < 10 ? 8 : 30); expect(n.slice(0, 10).reduce((a, b) => a + b, 0) / 6000).toBeGreaterThan(1.5); expect(new Set(n.slice(0, 10)).size).toBeGreaterThan(3);      // not all at the same moments
  });
});

describe('the books of a competition', () => {
  const still = (f: () => unknown, go: () => void) => { let was = '', n = 0, most = 0; for (let b = 0; b < BEATS; b++) { go(); const v = J(f()); n = v === was ? n + 1 : 0; most = Math.max(most, n); was = v; } return most; };
  it('no book stands still for half a second at 1x: futures, options at the money and far from it, NAS100', () => {
    const c = cup(3); expect(still(() => c.h.E.depth(20), () => c.beat())).toBeLessThanOrEqual(2); expect(still(() => c.h.O.depth(ce(c), 20), () => c.beat())).toBeLessThanOrEqual(2); const far = ce(c, Math.round(c.h.E.d.last / 50) * 50 + 300); expect(still(() => c.h.O.depth(far, 20), () => c.beat())).toBeLessThanOrEqual(2);
    const N = nas(3); expect(still(() => N.h.E.depth(20), () => N.beat())).toBeLessThanOrEqual(2);
  });
  it('a server that starts again at any moment has the same books, and goes on in the same way', () => {
    const c = cup(4); let B: ArenaHost | null = null; for (let i = 0; i < 2400; i++) { c.beat(); if (B) { B.tick(c.now); expect(J(B.E.depth(20))).toBe(J(c.h.E.depth(20))); expect(J(B.O.depth(ce(c), 20))).toBe(J(c.h.O.depth(ce(c), 20))); } if (i % 149 === 0) { if (B) expect(J(B.dump())).toBe(J(c.h.dump())); B = new ArenaHost(c.h.dump()); } }
  });
  it('whoever only looks changes nothing', () => {
    const a = cup(6), b = cup(6); for (let i = 0; i < 1500; i++) { a.beat(); b.beat(); b.h.E.depth(20); b.h.O.depth(ce(b), 20); b.h.O.estimate(ce(b), 1, 500); } expect(J(a.h.dump())).toBe(J(b.h.dump()));
  });
  it('an order gets what the screen shows in that moment', () => {
    const c = cup(7); c.join(1, 'big'); let n = 0; for (let i = 0; i < 60; i++) {
      c.beat(7); const x = ce(c), d = c.h.O.depth(x, 5), lots = 150, r = c.ask({ uid: 'u1', name: 'Player 1', lid: 'ABCD0001', admin: false }, { a: 'order', o: { inst: x, side: 1, lots, type: 'MKT' } }) as any; let left = lots, v = 0; for (const [p, q] of d.a) { const t = Math.min(left, q); v += t * p; left -= t; if (!left) break; } if (left || !r.ok) continue; n++; expect(Number(/at (\d+\.\d\d)/.exec(r.msg)![1])).toBeCloseTo(v / lots, 1); if (i % 4 === 3) c.ask({ uid: 'u1', name: 'Player 1', lid: 'ABCD0001', admin: false }, { a: 'exitAll' });
    } expect(n).toBeGreaterThan(20);
  });
  it('an option order in the same moment as a futures order knows the price that it left, as after a restart', () => {
    const c = cup(8); c.join(1, 'hedge'); const w = { uid: 'u1', name: 'Player 1', lid: 'ABCD0001', admin: false }; let moved = 0; for (let i = 0; i < 40; i++) { c.beat(3); const was = c.h.E.d.last; c.ask(w, { a: 'order', o: { inst: FUT, side: i % 2 ? 1 : -1, lots: 60, type: 'MKT' } }); const B = new ArenaHost(c.h.dump()), o = { a: 'order', o: { inst: ce(c), side: 1, lots: 1, type: 'MKT' } }; expect(B.req(w, o, c.now)).toEqual(c.ask(w, o)); if (c.h.E.d.last !== was) moved++; } expect(moved).toBeGreaterThan(10);
  });
});

describe('the private market', () => {
  const sim = (seed = 77) => { vi.useFakeTimers(); const c = { now: 0 }, S = new SimSource(seed, () => c.now); S.setControls({ ...SMART_DEFAULTS, ...REAL_SIZE, ...REAL_PRICES } as any); S.advance(40); const go = (ms: number) => { for (let t = 0; t < ms; t += 100) { c.now += 100; vi.advanceTimersByTime(100); } }; return { S, go, c, opt: () => ({ type: 'CE' as const, strike: Math.round(S.mk.spot() / 50) * 50, expiry: S.expiryList()[0].d }) }; };
  it('between two steps of 3 seconds the sizes move, the prices do not; paused, everything stands', () => {
    const { S, go, opt } = sim(); S.play(1); go(200); const step = () => S.mk.eng.step, px = (b: any) => J([b.b.map((x: number[]) => x[0]), b.a.map((x: number[]) => x[0])]); let seen = 0, same = 0;
    for (const inst of [{ type: 'FUT' as const }, opt()]) { let was = S.book20(inst as any)!, at = step(); for (let i = 0; i < 400; i++) { go(200); const b = S.book20(inst as any)!; if (step() === at) { seen++; expect(px(b)).toBe(px(was)); if (J(b) === J(was)) same++; } was = b; at = step(); } } expect(seen).toBeGreaterThan(700); expect(same / seen).toBeLessThan(0.25);
    S.pause(); const b1 = J([S.book20({ type: 'FUT' } as any), S.book20(opt() as any)]), n = S.bookBeat; go(5000); expect(J([S.book20({ type: 'FUT' } as any), S.book20(opt() as any)])).toBe(b1); expect(S.bookBeat).toBe(n);
  });
  it('stays the same market: candles, volume and option trades do not know who looked at a book, and when', () => {
    const a = sim(5), b = sim(5); a.S.play(1); b.S.play(1); for (let i = 0; i < 6000; i++) { for (const x of [a, b]) { x.c.now += 100; x.S.pump(); } if (i % 3 === 0) { b.S.book20({ type: 'FUT' } as any); b.S.book20(b.opt() as any); b.S.dealPrice(b.opt() as any, 1, 40); } }
    expect(b.S.mk.eng.step).toBe(a.S.mk.eng.step); expect(a.S.mk.eng.step).toBeGreaterThan(230); expect(J(b.S.getHistory(1).slice(-60))).toBe(J(a.S.getHistory(1).slice(-60))); expect(J(b.S.mk.turnover())).toBe(J(a.S.mk.turnover())); expect(J(b.S.mk.options!.d)).toBe(J(a.S.mk.options!.d));
  });
  it('what an order took from a book is back within two seconds, also between two steps', () => {
    const { S, go, opt } = sim(9); S.play(1); go(3200); const x = opt(), all = (b: any) => b.a.reduce((n: number, r: number[]) => n + r[1], 0), was = all(S.book20(x as any)), r = S.placeOrder({ instrument: x, side: 1, type: 'MKT', lots: 60 } as any) as any; expect(r.ok, J(r)).toBe(true); const after = all(S.book20(x as any)); go(1600); expect(after).toBeLessThan(was); expect(all(S.book20(x as any))).toBeGreaterThan(after);
  });
});
