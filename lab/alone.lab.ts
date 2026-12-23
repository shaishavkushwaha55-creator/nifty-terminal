// How long the first request takes after an absence, when the market goes on without anybody (0.48.0): five market days at most.
//   npx vitest run -c lab/vitest.config.ts alone
import { it } from 'vitest';
import { appendFileSync, writeFileSync } from 'node:fs';
import { ArenaHost } from '../src/core/arena/host';
import { boss, cup, nas, who, buy, FUT } from '../tests/arenaCup';

const OUT = process.env.OUT ?? '/tmp/alone.txt';
it('five days in one request', () => {
  writeFileSync(OUT, '');
  for (const [name, make] of [['NIFTY', cup], ['NAS100', nas]] as const) for (let seed = 1; seed <= 3; seed++) {
    const c = make(seed, { breakMs: 0, alone: true }); for (let n = 1; n <= 4; n++) { c.join(n); c.ask(who(n), buy(FUT, 1)); } c.go(200); const s = JSON.stringify(c.h.dump()), h = new ArenaHost(JSON.parse(s)), now = c.now + 30 * 86_400_000, from = c.now + 15 * 60_000 + h.alone, n0 = h.step, t = performance.now();
    h.waited(from, now); h.tick(now); const ms = performance.now() - t, size = JSON.stringify(h.dump()).length; appendFileSync(OUT, `${name} ${seed}: ${h.step - n0} steps = ${((h.step - n0) / h.W.steps).toFixed(2)} days in ${Math.round(ms)} ms; the market is ${Math.round(size / 1000)} kB; leak ${h.leak().toFixed(2)}\n`);
  }
  void boss;
}, 600_000);
