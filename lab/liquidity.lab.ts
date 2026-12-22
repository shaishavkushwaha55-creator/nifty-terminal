// How good are the liquidity providers (22 Dec 2026, 17:49)? The same questions to the engine before and after a change:
//   refill: after 20 lots were bought at market, how long until as many lots (90%) stand again within 3 points of the old ask (moved with the market)
//   spread and depth, sampled five times a second; what an order of 1 … 200 lots pays; what the market looks like (day range, volume);
//   what the market makers earn; how much time and memory one second of market takes.
// Run:  ENGINE=/path/engine.ts npx vitest run -c lab/vitest.config.ts liquidity
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/* eslint-disable @typescript-eslint/no-explicit-any */
const FILE = process.env.ENGINE ?? new URL('../src/core/arena/engine.ts', import.meta.url).pathname, DAYS = Number(process.env.DAYS ?? 4), OUT = process.env.OUT ?? '/tmp/liquidity.txt';
const CR = 1e7, CAPS = { mm: 50 * CR, hf: 25 * CR, bp: 100 * CR, rt: 50 * CR, nz: 50 * CR, om: 50 * CR, hg: 50 * CR };
it('liquidity', async () => {
  const M: any = await import(/* @vite-ignore */ pathToFileURL(FILE).href), DS = M.DAY_STEPS as number, BEATS = (M.BEATS as number) ?? 1, sec = 3 / (M.BEATS ?? 15);
  const med = (a: number[], q = 0.5) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(b.length * q))] : NaN; }, avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length), r = (x: number, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
  const make = (seed: number) => new M.ArenaEngine({ seed, price: 24000, caps: CAPS, lot: 65 });
  let s = 1234567; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  /** One fifth of a second. The engine before 0.36.0 does everything at once every 15th time. */
  const beat = (E: any, k: number) => { if (BEATS > 1) E.beat(); else if (k % 15 === 0) E.step(); };
  // ---- quiet life: no players
  const spread: number[] = [], best: number[] = [], in2: number[] = [], in5: number[] = [], range: number[] = [], vol: number[] = [], bar: number[] = [], mm: number[] = [], inv: number[] = [], back: number[] = []; let ms = 0, steps = 0, kb = 0;
  for (let seed = 1; seed <= 3; seed++) {
    const E = make(seed); let k = 0;
    for (let d = 0; d < DAYS; d++) {
      let hi = -1e9, lo = 1e9, v = 0; const p0 = E.pnl('mm');
      for (let i = 0; i < DS; i++) {
        const t0 = process.cpuUsage(); let rec: any = null; if (BEATS > 1) for (let b = 0; b < BEATS; b++) rec = E.beat() ?? rec; else rec = E.step(); const u = process.cpuUsage(t0); ms += (u.user + u.system) / 1000; steps++; k++;
        hi = Math.max(hi, rec.hi); lo = Math.min(lo, rec.lo); v += rec.v;
        if (i % 7 === 3) { const D = E.depth(12), b = D.b[0][0], a = D.a[0][0]; spread.push(a - b); best.push((D.b[0][1] + D.a[0][1]) / 2); in2.push((E.lotsTo(1, a + 1) + E.lotsTo(-1, b - 1)) / 2); in5.push((E.lotsTo(1, a + 4) + E.lotsTo(-1, b - 4)) / 2); inv.push(Math.abs(E.lots('mm'))); }
        if ((i + 1) % 20 === 0) { const c = E.d.cs[E.d.cs.length - 1]; bar.push(c[1] - c[2]); }
      }
      range.push(hi - lo); vol.push(v); mm.push((E.pnl('mm') - p0) * 65 / 1e5);
    }
    kb = Math.max(kb, JSON.stringify(E.dump()).length / 1024); back.push(E.d.last - 24000);
  }
  // ---- a player buys or sells: what it costs, and how fast the book is back
  const cost: Record<number, number[]> = {}, refill: number[] = [], short: Record<number, number> = {}; const sizes = [1, 2, 5, 10, 20, 50, 100, 200];
  for (let seed = 11; seed <= 14; seed++) {
    const E = make(seed); let k = 0; const run = (n: number) => { for (let i = 0; i < n; i++) beat(E, k++); }; run(15 * 400); let side = 1;
    for (let j = 0; j < 160; j++) {
      run(15 * 12 + Math.floor(rnd() * 15)); side = -side; const q = sizes[j % sizes.length], b = E.bestBid(), a = E.bestAsk(), mid = (a + b) / 2, near = side > 0 ? a + 2 : b - 2, had = E.lotsTo(side, near), x = E.market('@p', side, q);
      if (x.f) (cost[q] ??= []).push((x.val / x.f - mid) * side); if (x.f < q) short[q] = (short[q] ?? 0) + 1;
      if (q === 20) { let t = 0; const f0 = E.d.fair; for (; t < 15 * 20; t++) { beat(E, k++); if (E.lotsTo(side, near + side + Math.round(E.d.fair - f0)) >= 0.9 * had) break; } refill.push((t + 1) * sec); }
      run(15 * 3); E.market('@p', -side, q);
    }
  }
  const out = { engine: FILE.split('/').slice(-2).join('/'), spread1: r(spread.filter(x => x <= 1).length / spread.length * 100, 1) + '%', spreadAvg: r(avg(spread)), spreadWorst: Math.max(...spread), lotsBest: r(med(best), 1), lotsIn2: med(in2), lotsIn5: med(in5), lotsIn5Thin: med(in5, 0.05), refillSec: { median: r(med(refill)), p90: r(med(refill, 0.9)), max: r(Math.max(...refill)) },
    costPoints: Object.fromEntries(sizes.map(q => [q, r(avg(cost[q] ?? [])) + ' (worst ' + r(Math.max(...(cost[q] ?? [0])), 1) + ')'])), notFull: short, dayRange: { median: med(range), min: Math.min(...range), max: Math.max(...range) }, dayLots: { median: med(vol), min: Math.min(...vol), max: Math.max(...vol) }, minuteBar: med(bar), mmLakhPerDay: { median: r(med(mm), 1), worst: r(Math.min(...mm), 1), best: r(Math.max(...mm), 1) }, mmInventory: { median: med(inv), p95: med(inv, 0.95), max: Math.max(...inv) }, cpuUsPerSecondOfMarket: r(ms * 1000 / (steps * 3), 1), stateKB: r(kb, 1), after: back };
  appendFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
});
