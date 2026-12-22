// The competition's market (0.30.0): one order book with bots and players in it.
import { describe, expect, it } from 'vitest';
import { ArenaEngine, BOTS, DAY_STEPS, SPC, type EngineOpts } from '../src/core/arena/engine';
import { BOT_CAPITAL } from '../src/core/arena/rules';

const opts = (seed: number, price = 24000): EngineOpts => ({ seed, price, caps: BOT_CAPITAL, lot: 65 });
const ledger = (E: ArenaEngine) => Object.values(E.d.P).reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]);

describe('the market of a competition', () => {
  it('money and lots only change hands: after every step all positions add up to zero, and so does all cash', () => {
    const E = new ArenaEngine(opts(5)); let bad = 0;
    for (let i = 0; i < 6000; i++) { E.step(); if (i % 1500 === 700) { E.market('@a', 1, 40); E.limit('@b', -1, E.d.last + 3, 25); } if (i % 1500 === 1200) E.market('@a', -1, 40); const [q, c] = ledger(E); if (q !== 0 || Math.abs(c) > 1e-6) bad++; }
    expect(bad).toBe(0); expect(E.d.P['@a']).toBeDefined();
  });

  it('a saved market goes on exactly where it was (same state in, same prices out)', () => {
    const A = new ArenaEngine(opts(77)); for (let i = 0; i < 3100; i++) A.step();
    const text = JSON.stringify(A.dump()); const B = new ArenaEngine(JSON.parse(text)); expect(JSON.stringify(B.dump())).toBe(text);
    for (let i = 0; i < 4600; i++) expect(B.step()).toEqual(A.step());                       // over the night into the next day too
    expect(JSON.stringify(B.dump())).toBe(JSON.stringify(A.dump()));
  });

  it('looks like a market: always two sides, trades in every minute, a believable day, no freak jumps, busier at the open and the close than at noon', () => {
    const range: number[] = [], jump: number[] = [], vol = new Array(375).fill(0); let empty = 0, oneSided = 0, deadMinutes = 0, wrong = 0, days = 0;
    for (const seed of [1, 2, 3]) {
      const E = new ArenaEngine(opts(seed)); let p = 24000;
      for (let d = 0; d < 3; d++, days++) {
        let hi = -1e9, lo = 1e9, open = 0;
        for (let i = 0; i < DAY_STEPS; i++) {
          const r = E.step(); if (i === 0) open = E.d.open; if (i > 0) jump.push(Math.abs(r.last - p)); p = r.last; hi = Math.max(hi, r.hi); lo = Math.min(lo, r.lo); vol[Math.floor(i / SPC)] += r.v;
          if (r.hi < r.last || r.lo > r.last) wrong++;
          const b = E.bestBid(), a = E.bestAsk(); if (b == null || a == null) oneSided++; else if (b >= a) empty++;
          if (i % 400 === 399 && Math.min(E.lotsTo(1, r.last + 45), E.lotsTo(-1, r.last - 45)) < 60) empty++;
        }
        range.push((hi - lo) / open * 100);
        for (const c of E.d.cs.slice(-120)) if (!(c[4] > 0) || c[1] < Math.max(c[0], c[3]) || c[2] > Math.min(c[0], c[3])) deadMinutes++;
      }
    }
    expect({ oneSided, empty, deadMinutes, wrong }).toEqual({ oneSided: 0, empty: 0, deadMinutes: 0, wrong: 0 });
    range.sort((a, b) => a - b); expect(range[Math.floor(range.length / 2)]).toBeGreaterThan(0.5); expect(range[Math.floor(range.length / 2)]).toBeLessThan(2.5); expect(range[range.length - 1]).toBeLessThan(6);
    jump.sort((a, b) => a - b); expect(jump[Math.floor(jump.length * 0.999)]).toBeLessThan(18); expect(jump[jump.length - 1]).toBeLessThan(45);       // points in 3 seconds
    const seg = (a: number, b: number) => vol.slice(a, b).reduce((x, y) => x + y, 0) / (b - a) / days; expect(seg(0, 15)).toBeGreaterThan(seg(150, 230) * 1.2); expect(seg(360, 375)).toBeGreaterThan(seg(150, 230) * 1.1);
  });

  it('an order moves the price by its size, and buying first to sell higher afterwards does not pay', () => {
    const move: Record<number, number[]> = { 5: [], 100: [] }, pump: number[] = [];
    for (let seed = 3; seed < 43; seed++) {
      const base = new ArenaEngine(opts(seed)); for (let i = 0; i < 1500; i++) base.step(); const snap = JSON.stringify(base.dump());
      for (const q of [5, 100]) { const E = new ArenaEngine(JSON.parse(snap)), F = new ArenaEngine(JSON.parse(snap)); E.market('@x', 1, q); for (let i = 0; i < 20; i++) { E.step(); F.step(); } move[q].push(E.d.last - F.d.last); }
      for (const s of [1, -1] as const) { const E = new ArenaEngine(JSON.parse(snap)), a = E.market('@x', s, 120); for (let i = 0; i < 30; i++) E.step(); const b = E.market('@x', -s as 1 | -1, 120); pump.push((b.val / b.f - a.val / a.f) * s); }      // both ways: where the market was going anyway cancels out
    }
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(avg(move[100])).toBeGreaterThan(avg(move[5]) + 2); expect(avg(move[100])).toBeLessThan(40); expect(avg(pump)).toBeLessThan(1.5);
  });

  it('an order never trades with the same player\'s own waiting order', () => {
    const E = new ArenaEngine(opts(9)); for (let i = 0; i < 200; i++) E.step(); E.fills = [];
    const ask = E.bestAsk()!; E.limit('@a', -1, ask - 0, 5, { ref: 7 }); const own = E.ordersOf('@a'); expect(own.length).toBe(1);
    E.market('@a', 1, 400); expect(E.fills.some(f => !f.taker && f.f > 0)).toBe(false); expect(E.fills.some(f => !f.taker && f.f === 0 && f.ref === 7)).toBe(true);      // it was cancelled instead
    const [q, c] = ledger(E); expect(q).toBe(0); expect(Math.abs(c)).toBeLessThan(1e-6); expect(BOTS.length).toBe(6);
  });

  it('commands of the Market Lab: a hunt and a program start, news changes what NIFTY is worth', () => {
    const E = new ArenaEngine(opts(12)); for (let i = 0; i < 900; i++) E.step(); E.events = [];
    if (E.d.hf.st === 'idle') expect(E.command('hunt', 1)).toBeNull(); else expect(E.command('hunt', 1)).toMatch(/busy/);
    const why = E.command('program', -1); expect(why === null || /already/.test(why)).toBe(true); const fair = E.d.fair; E.fire('bigNews', 1); expect(E.d.fair - fair).toBeGreaterThanOrEqual(90);
    for (let i = 0; i < 200; i++) E.step(); expect(E.events.some(e => e.k === 'bignews')).toBe(true);
  });
});
