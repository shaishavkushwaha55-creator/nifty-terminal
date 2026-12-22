// What a player's market order costs and how long it takes, through the competition's own rules (a large role, the first order of the day and later ones).
// Run:  npx vitest run -c lab/vitest.config.ts orders
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { FUT, buy, cup, sell, who } from '../tests/arenaCup';

it('orders', () => {
  const med = (a: number[], q = 0.5) => { const b = a.slice().sort((x, y) => x - y); return Math.round(b[Math.min(b.length - 1, Math.floor(b.length * q))] * 100) / 100; }, out: Record<string, unknown> = {};
  for (const n of [1, 5, 20, 50, 100, 150, 300, 500]) {
    const sec: number[] = [], cost: number[] = [], after: number[] = []; for (let seed = 0; seed < 40; seed++) {
      const c = cup(300 + seed); c.join(1, 'big'); c.go(200 + seed * 40); const mid = c.h.E.middle(), s = seed % 2 ? 1 : -1; c.ask(who(1), s > 0 ? buy(FUT, n) : sell(FUT, n)); let b = 0; while (c.A(1).orders.length && b < 3000) { c.beat(); b++; } sec.push(b * 0.2); cost.push((c.A(1).pos.FUT.avg - mid) * s); c.go(20); after.push((c.h.E.middle() - mid) * s);
    }
    out[n + ' lots'] = { seconds: med(sec) + ' (90%: ' + med(sec, 0.9) + ')', costPoints: med(cost) + ' (90%: ' + med(cost, 0.9) + ')', priceAMinuteLater: med(after) };
  }
  appendFileSync('/tmp/orders.txt', JSON.stringify(out, null, 1) + '\n');
});
