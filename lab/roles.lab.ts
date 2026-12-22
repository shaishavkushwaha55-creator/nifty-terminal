// How much can a role still move NIFTY (document 5, section 3)? Each role buys or sells all the lots it may hold with one market order; the same market
// without that order goes on beside it.   SET=now|new npx vitest run -c lab/vitest.config.ts roles
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { ArenaHost } from '../src/core/arena/host';
import { ROLES, type Role } from '../src/core/arena/rules';
import { FUT, buy, cup, sell, who } from '../tests/arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const N = Number(process.env.N ?? 120), OUT = process.env.OUT ?? '/tmp/str/roles.txt', NEW: Partial<Record<Role, [number, number, number]>> = { big: [750, 225, 8], hedge: [1200, 225, 8], maker: [450, 150, 6], vol: [150, 100, 3] };
it('roles', () => {
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length, r = (x: number, n = 1) => Math.round(x * 10 ** n) / 10 ** n, se = (a: number[]) => { const m = avg(a); return Math.sqrt(avg(a.map(x => (x - m) ** 2)) / a.length); };
  for (const role of ['big', 'hedge', 'maker', 'vol'] as Role[]) {
    const R = ROLES[role] as any; if (process.env.SET === 'new') { const [a, b, c] = NEW[role]!; R.maxLots = a; R.burst = b; R.pace = c; } const n = R.maxLots!, end: number[] = [], later: number[] = [], cost: number[] = [], sec: number[] = [];
    for (let seed = 0; seed < N; seed++) {
      const c = cup(1300 + seed); c.join(1, role); c.A(1).cap *= 4; c.go(300 + (seed % 40) * 20); const twin = new ArenaHost(c.h.dump()), mid = c.h.E.middle(), s = seed % 2 ? 1 : -1, parts = n > 1000 ? [1000, n - 1000] : [n]; for (const k of parts) { const x = c.ask(who(1), s > 0 ? buy(FUT, k) : sell(FUT, k)) as any; if (!x.ok) throw new Error(x.msg); }
      let b = 0; while (c.A(1).orders.length && b < 15 * 20 * 30) { c.beat(); b++; } twin.tick(c.now); sec.push(b * 0.2); cost.push((c.A(1).pos.FUT.avg - mid) * s); end.push((c.h.E.d.last - twin.E.d.last) * s); c.go(100); twin.tick(c.now); later.push((c.h.E.d.last - twin.E.d.last) * s);
    }
    appendFileSync(OUT, `${process.env.NAME ?? ''} ${role}: ${n} lots, ${R.burst} at once and ${R.pace} a second → ${r(avg(sec), 0)} s, ${r(avg(cost))} points worse than the middle, NIFTY ${r(avg(end))} (±${r(se(end))}) points away when it is done, ${r(avg(later))} (±${r(se(later))}) five minutes later\n`);
  }
}, 1_200_000);
