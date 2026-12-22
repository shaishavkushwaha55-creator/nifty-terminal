// What a large order costs, for the estimate in the panel of the role players (0.37.0): average price against the middle at the moment of sending, and how
// far NIFTY stands from where the same market without the order would stand when it is done and five minutes later.
// Run:  npx vitest run -c lab/vitest.config.ts impact
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { ArenaHost } from '../src/core/arena/host';
import { FUT, buy, cup, sell, who } from '../tests/arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
it('impact', () => {
  const med = (a: number[], q = 0.5) => { const b = a.slice().sort((x, y) => x - y); return Math.round(b[Math.min(b.length - 1, Math.floor(b.length * q))] * 100) / 100; }, avg = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) / a.length * 100) / 100, out: string[] = [];
  const kinds: [string, (n: number, s: number, px: number) => any][] = [['market', (n, s) => (s > 0 ? buy(FUT, n) : sell(FUT, n))], ['twap 20 min', (n, s) => ({ a: 'adv', k: 'twap', side: s, lots: n, mins: 20 })], ['iceberg at the best price', (n, s, px) => ({ a: 'adv', k: 'ice', side: s, lots: n, show: 20, px: s > 0 ? Math.floor(px) : Math.ceil(px) })]];
  for (const [name, make] of kinds) for (const n of name === 'market' ? [1, 10, 25, 50, 100, 150, 200, 300, 500] : [50, 150, 300]) {
    const cost: number[] = [], atEnd: number[] = [], later: number[] = [], sec: number[] = [], done: number[] = [];
    for (let seed = 0; seed < 60; seed++) {
      const c = cup(300 + seed); c.join(1, 'hedge'); c.go(200 + seed * 40); const twin = new ArenaHost(c.h.dump()), mid = c.h.E.middle(), s = seed % 2 ? 1 : -1; let t = c.now; const r = c.ask(who(1), make(n, s, mid)) as any; if (!r.ok) continue;
      let b = 0; const busy = () => c.A(1).orders.length || c.A(1).adv?.some(x => x.st === 'on'); while (busy() && b < 15 * 20 * 30) { c.beat(); b++; } t = c.now; twin.tick(t); const q = Math.abs(c.A(1).pos.FUT?.q ?? 0) / 65; done.push(q / n); if (!q) continue;
      sec.push(b * 0.2); cost.push((c.A(1).pos.FUT.avg - mid) * s); atEnd.push((c.h.E.d.last - twin.E.d.last) * s); c.go(100); twin.tick(c.now); later.push((c.h.E.d.last - twin.E.d.last) * s);
    }
    out.push(`${name} ${n} lots: ${med(sec)} s, average ${avg(cost)} points worse than the middle (90%: ${med(cost, 0.9)}), NIFTY ${avg(atEnd)} points away at the end, ${avg(later)} five minutes later, done ${Math.round(avg(done) * 100)}%`);
  }
  appendFileSync('/tmp/impact.txt', out.join('\n') + '\n');
}, 900_000);
