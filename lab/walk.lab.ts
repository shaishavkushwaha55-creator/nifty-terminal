// Does the simulated NIFTY have a memory that a trader could earn from, and does everything that makes it worth practising still happen (0.42.0)?
//   npx vitest run -c lab/vitest.config.ts walk        WHAT=deep (the private market with the size of the real one) | old (before 0.42.0) | cup (a competition) | nas (NAS100)   DAYS=4 SEEDS=30 S0=1
// "against a random walk": how far the price gets in n steps, against what the 5-minute moves make of a random walk; 1.00 everywhere = no memory.
// "goes on": after a move over that time, how much further it goes in the same time afterwards, in points (± one standard error); 0 = nothing to earn by following it.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { ArenaEngine } from '../src/core/arena/engine';
import { BOT_CAPITAL } from '../src/core/arena/rules';
import { makeSim } from '../src/core/sim/engine';
import { SMART_DEFAULTS } from '../src/core/sim/lab';
import { MARKETS } from '../src/core/markets';

const W = process.env.WHAT ?? 'deep', SEEDS = Number(process.env.SEEDS ?? 30), DAYS = Number(process.env.DAYS ?? 4), S0 = Number(process.env.S0 ?? 1), FUT = Number(process.env.FUT ?? 6500), NAME = (process.env.NAME ?? W).padEnd(24);
const N1 = MARKETS.nas100, NAS = W === 'nas', DAYN = NAS ? N1.minutes * 20 : 7500, sim = (seed: number) => { const S = NAS ? makeSim(seed, { start: N1.history.to, market: { DAY: N1.minutes, open: N1.open, len: () => N1.minutes, busy: N1.busy, unit: 1, word: 'contracts', ...N1.live } }) : makeSim(seed, { start: 24000 }); Object.assign(S.ctl, SMART_DEFAULTS, W === 'deep' ? { fut: FUT } : {}); return S; };
const r = (x: number, n = 1) => (Math.round(x * 10 ** n) / 10 ** n).toFixed(n), sd = (a: number[]) => Math.sqrt(a.reduce((x, y) => x + y * y, 0) / a.length), avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
it('walk', () => {
  const N = [1, 5, 20, 100, 200, 400, 800], v: Record<number, number[]> = {}, f: Record<number, number[]> = {}, range: number[] = [], oc: number[] = []; for (const n of N) { v[n] = []; f[n] = []; } let still = 0, all = 0, lots = 0;
  for (let k = 0; k < SEEDS; k++) {
    const E = W === 'cup' ? new ArenaEngine({ seed: S0 * 1000 + k, price: 24000, caps: BOT_CAPITAL, lot: 65 }) : null, S = E ? null : sim(S0 * 1000 + k);
    const step = () => { if (E) { const x = E.step(); lots += x.v; return x.last; } S!.fn.step(); return S!.last; }; const l0 = lots; for (let i = 0; i < DAYN; i++) step(); lots = l0;
    for (let d = 0; d < DAYS; d++) {
      const P: number[] = [], n0 = S?.candles.length ?? 0; for (let i = 0; i < DAYN; i++) P.push(step()); if (S) for (const c of S.candles.slice(n0)) lots += c.v; range.push((Math.max(...P) - Math.min(...P)) / P[0] * 100); oc.push(Math.log(P[P.length - 1] / P[0]) * 100); for (let i = 1; i < P.length; i++) { all++; if (P[i] === P[i - 1]) still++; }
      for (const n of N) for (let i = 0; i + 2 * n < P.length; i += Math.max(1, Math.floor(n / 4))) { const a = P[i + n] - P[i]; v[n].push(a); if (a) f[n].push((P[i + 2 * n] - P[i + n]) * Math.sign(a)); }
    }
  }
  const base = sd(v[100]) / 10, nm = (n: number) => (n * 3 < 60 ? n * 3 + 's' : n * 3 / 60 + 'm');
  appendFileSync('/tmp/str/walk.txt', `${NAME} ${SEEDS * DAYS} days: no change in ${r(still / all * 100, 0)}% of the 3-second steps · range ${r(avg(range), 2)}% · open to close ${r(sd(oc), 2)}% · ${Math.round(lots / SEEDS / DAYS)} lots a day\n   against a random walk: ${N.map(n => `${nm(n)} ${r(sd(v[n]) / Math.sqrt(n) / base, 2)}`).join(' · ')}\n   goes on: ${N.slice(2).map(n => `${nm(n)} ${r(avg(f[n]))} ±${r(sd(f[n]) / Math.sqrt(f[n].length / 4))}`).join(' · ')}\n`);
}, 1_800_000);
it.skipIf(W === 'cup')('events', () => {
  const n: Record<string, number> = {}, side: number[] = [], slip: number[] = [], res: Record<string, number> = {}; let failed = 0, ms = 0, wick = 0, body = 0, spread = 0, looks = 0;
  for (let k = 0; k < SEEDS; k++) {
    const S = sim(S0 * 2000 + k); for (let i = 0; i < DAYN; i++) S.fn.step(); const c0 = S.candles.length, p0 = Object.fromEntries(Object.keys(S.P).map(o => [o, S.fn.pnl(o as never)])); let last = S.log[0]; const t = performance.now();
    for (let i = 0; i < DAYN * DAYS; i++) {
      S.fn.step(); if (S.log[0] !== last) { for (const l of S.log) { if (l === last) break; n[l.k] = (n[l.k] ?? 0) + 1; if (/push failed/.test(l.msg)) failed++; } last = S.log[0]; }
      if (i % 40 === 7) { const q = (m: typeof S.bids, p: number) => m.get(p)!.reduce((x, y) => x + y.q, 0), sum = (m: typeof S.bids, px: number[]) => px.slice(0, 20).reduce((a, p) => a + q(m, p), 0); side.push(sum(S.bids, S.bidPx), sum(S.asks, S.askPx)); if (S.bidPx.length && S.askPx.length) { spread += S.askPx[0] - S.bidPx[0]; looks++; let left = 100, val = 0; for (const p of S.askPx) { const u = Math.min(left, q(S.asks, p)); val += u * p; left -= u; if (!left) break; } if (!left) slip.push(val / 100 - S.askPx[0]); } }
    }
    ms += performance.now() - t; for (const c of S.candles.slice(c0)) { wick += c.h - c.l - Math.abs(c.c - c.o); body += Math.abs(c.c - c.o); } for (const o of Object.keys(S.P)) res[o] = (res[o] ?? 0) + S.fn.pnl(o as never) - (p0[o] ?? 0);
  }
  const D = SEEDS * DAYS, q = (a: number[], p: number) => a.sort((x, y) => x - y)[Math.floor(a.length * p)], c = (k: string, d = 1) => r((n[k] ?? 0) / D, d);
  appendFileSync('/tmp/str/walk.txt', `${NAME} a day: hunts ${c('push')} (${c('absorb')} hit, ${r(failed / D)} failed) · traps ${c('trap')} · markups ${c('markup')} · cascades ${c('cascade')} · thin book ${c('liq')} · programs ${c('bp')} · wicks/bodies ${r(wick / body, 2)}\n   20 prices ${q(side, 0.5)} lots a side (10%: ${q(side, 0.1)}; 500 and more ${r(side.filter(x => x >= 500).length / side.length * 100, 0)}% of the time) · spread ${r(spread / looks, 2)} · 100 lots ${r(avg(slip), 2)} points above the best ask (95%: ${r(q(slip, 0.95), 2)}) · ${r(ms / D, 0)} ms a day\n   points × lots a day: ${Object.entries(res).map(([o, x]) => `${o} ${r(x / D, 0)}`).join(' · ')}\n`);
}, 1_800_000);
