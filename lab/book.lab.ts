// The futures book (document 5, section 3): lots on 20 prices a side through the day, how many prices a 100-lot order takes and what it costs, how
// fast the lots are back, and whether the volume follows the size that was set.   npx vitest run -c lab/vitest.config.ts book
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { ArenaEngine, BASE_LOTS, DAY_STEPS, SPC } from '../src/core/arena/engine';
import { BOT_CAPITAL } from '../src/core/arena/rules';
const q = (a: number[], p: number) => { const b = a.slice().sort((x, y) => x - y); return Math.round(b[Math.min(b.length - 1, Math.floor(b.length * p))] * 100) / 100; }, avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
it('book', () => {
  const out: string[] = [];
  for (const z of [0.6, 1, 1.25, 2]) {
    const day: number[] = [], cr: number[] = [], twenty: number[] = [], five: number[] = [], levels: number[] = [], cost: number[] = [], back: number[] = [], full: number[] = [], spread: number[] = []; let ms = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const E = new ArenaEngine({ seed: 700 + seed, price: 24000, caps: BOT_CAPITAL, lot: 65, z }); let v = 0, val = 0; const t = performance.now();
      for (let i = 0; i < DAY_STEPS; i++) {
        const r = E.step(); v += r.v; val += r.val; if (i % 10 !== 5) continue;
        const D = E.depth(20), sum = (x: number[][], n: number) => x.slice(0, n).reduce((a, y) => a + y[1], 0); twenty.push(sum(D.b, 20), sum(D.a, 20)); five.push(sum(D.b, 5), sum(D.a, 5)); spread.push(D.a[0][0] - D.b[0][0]);
      }
      ms += performance.now() - t; day.push(v); cr.push(val * 65 / 1e7);
      const F = new ArenaEngine({ seed: 900 + seed, price: 24000, caps: BOT_CAPITAL, lot: 65, z }); for (let i = 0; i < 40 * SPC; i++) F.step();
      for (let i = 0; i < 100; i++) { for (let k = 0; k < 60; k++) F.step(); const s = i % 2 ? 1 : -1, best = (s > 0 ? F.bestAsk() : F.bestBid())!, had = F.lotsTo(s, best + s * 19), r = F.market('@x', s, 100), far = (F.d.last - best) * s; levels.push(far + 1); cost.push((r.val / r.f - best) * s); full.push(r.f === 100 ? 1 : 0); let n = 0; while (n < 75) { F.beat(); n++; const b2 = (s > 0 ? F.bestAsk() : F.bestBid())!; if (F.lotsTo(s, b2 + s * 19) >= had * 0.9) break; } back.push(n * 0.2); }
    }
    out.push(`size ${z}: ${Math.round(avg(day))} lots a day (${Math.min(...day)} to ${Math.max(...day)}, wanted ${BASE_LOTS * z}), ₹${Math.round(avg(cr))} crore · 20 prices hold ${q(twenty, 0.5)} lots a side (5% of the time under ${q(twenty, 0.05)}, 500 or more ${Math.round(twenty.filter(x => x >= 500 * Math.min(1, z)).length / twenty.length * 1000) / 10}%) · best five ${q(five, 0.5)} (5%: ${q(five, 0.05)}) · spread ${q(spread, 0.5)} (95%: ${q(spread, 0.95)}) · 100 lots: ${q(levels, 0.5)} prices (95%: ${q(levels, 0.95)}, most ${q(levels, 1)}), ${q(cost, 0.5)} points above the best price (95%: ${q(cost, 0.95)}), full at once ${Math.round(avg(full) * 100)}%, book back after ${q(back, 0.5)} s (95%: ${q(back, 0.95)}) · ${Math.round(ms / 6)} ms a day`);
  }
  appendFileSync('/tmp/str/book.txt', out.join('\n') + '\n\n');
});
