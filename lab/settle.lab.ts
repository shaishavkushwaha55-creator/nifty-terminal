// Is an option of the day worth its price when it is settled at the average of 15:00 to 15:30 (0.62.0)? Straddles at the money, bought at different minutes of recorded expiry days
// (optdump.lab.ts) and held to the end: with the prices and the settlement of before, and with those of now.
// SETS=cup,ca,cc:cup;sim,sa,sc:sim npx vitest run -c lab/vitest.config.ts settle
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { CUP_VOL, DAY, MEAN_FROM, SIM_VOL, averaged, bsFull, modelOf, newVol, settledAt, skewIv, volNow, volStep, type OptModel, type Vol, type VolBase } from '../src/core/sim/pricing';

interface Day { e: number; o: number; c: number[] }
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length), sd = (a: number[]) => { const m = avg(a); return Math.sqrt(avg(a.map(x => (x - m) ** 2))); };
it('settle', () => {
  let out = '';
  for (const set of (process.env.SETS ?? 'cup:cup;ca:cup;cc:cup;sim:sim;sa:sim;sc:sim;hist:sim').split(';')) {
    const [names, kind] = set.split(':'), B: VolBase = kind === 'cup' ? CUP_VOL : SIM_VOL, files = readdirSync('/tmp/optlab').filter(f => names.split(',').some(n => f.startsWith(n + '-')) && f.endsWith('.json'));
    const at = [5, 105, 225, 285, 315, 330, 340, 345, 350, 355, 360, 365, 370], was: Record<number, number[]> = {}, is: Record<number, number[]> = {}, cost0: Record<number, number[]> = {}, cost1: Record<number, number[]> = {}, odd: number[] = []; let days = 0;
    for (const f of files) {
      const D = JSON.parse(readFileSync('/tmp/optlab/' + f, 'utf8')) as Day[]; let v: Vol = newVol(D[0].o, B);
      D.forEach((x, d) => {
        const iv: number[] = []; for (let m = 0; m < x.c.length; m++) { v = volStep(v, x.c[m], m ? x.c[m - 1] : null, m); iv.push(volNow(v, B, x.c[m], x.c[m], m)); }
        if (x.e !== 0 || d < 2) return; days++; const M0 = modelOf(B), sum = (_d: number, m: number) => { let s = 0; for (let j = MEAN_FROM; j < m; j++) s += x.c[j]; return s; }, M1 = averaged(M0, () => true, sum), S1 = settledAt(sum(0, 375)), S0 = x.c[374]; odd.push(Math.abs(S1 - S0));
        const price = (M: OptModel, m: number, K: number) => { const S = x.c[m], F = M.end?.(S, 0, 0, m)?.F ?? S, t = M.time(0, 0, m), q = skewIv(iv[m], K, F, 0, 0, m, M); return bsFull(F, K, t, q, 'CE').p + bsFull(F, K, t, q, 'PE').p; };
        for (const m of at) { const K = Math.round(x.c[m] / 50) * 50, p0 = price(M0, m, K), p1 = price(M1, m, K); (was[m] ??= []).push(Math.abs(S0 - K) - p0); (is[m] ??= []).push(Math.abs(S1 - K) - p1); (cost0[m] ??= []).push(p0); (cost1[m] ??= []).push(p1); }
      });
    }
    const t = (m: number) => `${String(Math.floor((555 + m) / 60)).padStart(2, '0')}:${String((555 + m) % 60).padStart(2, '0')}`, pc = (g: number[], c: number[]) => `${(avg(g) / avg(c) * 100).toFixed(1).padStart(6)}% ±${(2 * sd(g) / Math.sqrt(g.length) / avg(c) * 100).toFixed(1).padStart(4)}`;
    out += `\n=== ${names} (${kind}), ${days} expiry days; average against last price: ${avg(odd).toFixed(1)} points, most ${Math.max(...odd).toFixed(1)}\n   bought at   straddle before   result before     straddle now    result now\n`;
    for (const m of at) out += `   ${t(m)}      ${avg(cost0[m]).toFixed(1).padStart(7)}         ${pc(was[m], cost0[m])}   ${avg(cost1[m]).toFixed(1).padStart(7)}         ${pc(is[m], cost1[m])}\n`;
  }
  console.log(out); writeFileSync('/tmp/optlab/settle.txt', out);
}, 600_000);
