// Is an option worth its price here? Buys the at-the-money straddle of the nearest expiry and sells it later, at the middle price: on average it must
// neither win nor lose.   npx vitest run -c lab/vitest.config.ts straddle
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { ArenaEngine, DAY_STEPS, SPC } from '../src/core/arena/engine';
import { Prices } from '../src/core/arena/prices';
import { BOT_CAPITAL } from '../src/core/arena/rules';
it('straddle', () => {
  const g: Record<string, number[]> = {}, ivs: number[] = [], real: number[] = [], day: number[] = [], night: number[] = []; let o0 = 0, c0 = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const E = new ArenaEngine({ seed: 5000 + seed, price: 24000, caps: BOT_CAPITAL, lot: 65 }), P = new Prices('2026-12-21', { c: [], d: [], v: [] }); P.last = 24000; const open: { at: number; K: number; exp: number; p: number; n: string }[] = [];
    for (let i = 0; i < DAY_STEPS * 10; i++) {
      const r = E.step(), d = Math.floor(i / DAY_STEPS), m = Math.floor((i % DAY_STEPS) / SPC); if (i % DAY_STEPS === 0) { o0 = E.d.open; if (d) night.push(Math.log(o0 / c0)); } if (i % DAY_STEPS === DAY_STEPS - 1) { c0 = r.last; day.push(Math.log(c0 / o0)); } if (i % SPC === SPC - 1) P.push(r.last, d); P.at(i + 1, r.last);
      const val = (K: number, exp: number) => P.value({ type: 'CE', K, exp }, r.last) + P.value({ type: 'PE', K, exp }, r.last);
      if (d > 0 && i % SPC === 10 && m % 25 === 20) { const e = P.expiries().find(x => x.d > d)!, K = Math.round(r.last / 50) * 50; for (const [n, k] of [['30 min', 30], ['2 hours', 120], ['overnight', 375]] as const) if (n === 'overnight' || m + k < 374) open.push({ at: i + k * SPC, K, exp: e.d, p: val(K, e.d), n }); ivs.push(P.atm()); }
      for (const o of open.filter(x => x.at === i)) if (P.T(o.exp) > 0) (g[o.n] ??= []).push((val(o.K, o.exp) - o.p) / o.p * 100);
      if (i % DAY_STEPS === DAY_STEPS - 1) { const c = E.d.cs.slice(-120).map(x => x[3]); let s = 0; for (let j = 1; j < c.length; j++) s += Math.log(c[j] / c[j - 1]) ** 2; real.push(Math.sqrt(s / (c.length - 1) * 375 * 252)); }
    }
  }
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length, sd = (a: number[]) => { const m = avg(a); return Math.sqrt(avg(a.map(x => (x - m) ** 2))); };
  appendFileSync('/tmp/str/straddle.txt', 'ARENA ' + Object.entries(g).map(([k, a]) => `${k}: ${avg(a).toFixed(2)}% of the premium (± ${(2 * sd(a) / Math.sqrt(a.length)).toFixed(2)}, ${a.length} times)`).join(' · ') + ` · volatility in the prices ${(avg(ivs) * 100).toFixed(1)}%, of the minutes ${(avg(real) * 100).toFixed(1)}% · a day moves ${(sd(day) * 100).toFixed(2)}%, a night ${(sd(night) * 100).toFixed(2)}%\n`);
});
