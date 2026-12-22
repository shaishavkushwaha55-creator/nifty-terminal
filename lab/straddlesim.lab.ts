// The same question for the private simulator: is an option worth its price? (straddle.lab.ts)   WHAT=deep|old SEEDS=12 npx vitest run -c lab/vitest.config.ts straddlesim
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { makeMarket } from '../src/core/sim/market';
it('straddlesim', () => {
  const g: Record<string, number[]> = {}, dayv: number[] = [], night: number[] = [], ivs: number[] = [];
  for (let seed = 1; seed <= Number(process.env.SEEDS ?? 12); seed++) {
    const mk = makeMarket(seed * 31, { histDays: 60, intraDays: 25, history: 'realistic' }); mk.eng.ctl.smart = true; if ((process.env.WHAT ?? 'deep') === 'deep') mk.eng.ctl.fut = 6500; const open: { at: number; K: number; exp: number; p: number; n: string }[] = []; let o0 = 0, c0 = 0;
    for (let i = 600; i < 7500 * 12; i++) {
      mk.liveSteps(1); const d = Math.floor(i / 7500), m = Math.floor((i % 7500) / 20), S = mk.spot(); if (i % 7500 === 0) { if (c0) night.push(Math.log(S / c0)); o0 = S; } if (i % 7500 === 7499) { if (o0) dayv.push(Math.log(S / o0)); c0 = S; }
      const val = (K: number, exp: number) => mk.quote({ type: 'CE', K, exp }).mid + mk.quote({ type: 'PE', K, exp }).mid;
      if (d > 0 && i % 20 === 10 && m % 25 === 20) { const nd = mk.now().d, e = mk.expiries().find(x => x.d > nd)!, K = Math.round(S / 50) * 50; for (const [n, k] of [['30 min', 30], ['2 hours', 120], ['overnight', 375]] as const) if (n === 'overnight' || m + k < 374) open.push({ at: i + k * 20, K, exp: e.d, p: val(K, e.d), n }); ivs.push(mk.ivAtm()); }
      for (const o of open) if (o.at === i && mk.T(o.exp) > 0) (g[o.n] ??= []).push((val(o.K, o.exp) - o.p) / o.p * 100);
    }
  }
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length, sd = (a: number[]) => { const m = avg(a); return Math.sqrt(avg(a.map(x => (x - m) ** 2))); };
  appendFileSync('/tmp/str/straddle.txt', `SIM ${process.env.WHAT ?? 'deep'} ` + Object.entries(g).map(([k, a]) => `${k}: ${avg(a).toFixed(2)}% of the premium (± ${(2 * sd(a) / Math.sqrt(a.length)).toFixed(2)}, ${a.length} times)`).join(' · ') + ` · volatility in the prices ${(avg(ivs) * 100).toFixed(1)}% · a day moves ${(sd(dayv) * 100).toFixed(2)}%, a night ${(sd(night) * 100).toFixed(2)}%\n`);
});
