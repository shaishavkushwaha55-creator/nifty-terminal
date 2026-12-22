// How much trades now, when, how deep the book is, what 100 lots cost, and how long a day takes to work out (document 5, section 3).
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { ArenaEngine, DAY, DAY_STEPS, BEATS, SPC } from '../src/core/arena/engine';
import { BOT_CAPITAL } from '../src/core/arena/rules';
import { SimSource } from '../src/core/data/SimSource';
const DAYS = Number(process.env.DAYS ?? 10), med = (a: number[]) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)], avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
it('volume and depth', () => {
  const out: string[] = [];
  { // the competition's engine
    const lots: number[] = [], shape = new Array(13).fill(0), depth: number[] = [], five: number[] = [], cost: number[] = [], range: number[] = [], crore: number[] = []; let ms = 0;
    for (let s = 1; s <= DAYS; s++) {
      const E = new ArenaEngine({ seed: 1000 + s, price: 24000, caps: BOT_CAPITAL, lot: 65 }); let v = 0, val = 0, hi = 0, lo = 1e9; const t0 = performance.now();
      for (let i = 0; i < DAY_STEPS; i++) { E.step(); const c = E.d; if (i % SPC === SPC - 1) { const m = Math.floor(i / SPC), last = c.cs[c.cs.length - 1]; v += last[4]; val += last[4] * last[3] * 65; hi = Math.max(hi, last[1]); lo = Math.min(lo, last[2]); shape[Math.min(12, Math.floor(m / 30))] += last[4]; if (m % 5 === 0) { const d = E.depth(20), sum = (x: number[][]) => x.reduce((n, y) => n + y[1], 0); depth.push(sum(d.b), sum(d.a)); five.push(sum(d.a.slice(0, 5))); const e = E.estimate(1, 100); if (e != null) cost.push(e - E.bestAsk()!); } } }
      ms += performance.now() - t0; lots.push(v); crore.push(val / 1e7); range.push((hi - lo) / 240);
    }
    const S = shape.reduce((a, b) => a + b, 0); out.push(`competition: ${avg(lots).toFixed(0)} lots a day, ₹${avg(crore).toFixed(0)} crore · range ${avg(range).toFixed(2)}% · half hours ${shape.map(x => (x / S * 100).toFixed(1)).join(' ')} · 20 levels hold ${med(depth)} lots a side (least ${Math.min(...depth)}) · first five ${med(five)} · 100 lots cost ${avg(cost).toFixed(2)} points above the best ask · ${(ms / DAYS).toFixed(0)} ms a day`);
  }
  { // SIM
    const s = new SimSource(777), m1 = s.getHistory(1), per = 375; const days: number[] = []; for (let i = 0; i + per <= m1.length; i += per) days.push(m1.slice(i, i + per).reduce((n: number, b: any) => n + (b.volume ?? b.v ?? 0), 0)); const sh = new Array(13).fill(0); m1.forEach((b: any, i: number) => { sh[Math.min(12, Math.floor((i % per) / 30))] += b.volume ?? b.v ?? 0; }); const T = sh.reduce((a, b) => a + b, 0);
    out.push(`SIM history: ${days.length} days, median ${med(days).toFixed(0)} lots a day (first ${days[0].toFixed(0)}, last ${days[days.length - 1].toFixed(0)}), half hours ${sh.map(x => (x / T * 100).toFixed(1)).join(' ')}`);
    const t0 = performance.now(), n = 5; s.advance(n * 375 * 20); const ms = (performance.now() - t0) / n, live = (s.mk.bars(1) as any), L = live.bars.slice(live.n - n * 375, live.n), lh = new Array(13).fill(0); L.forEach((b: any, i: number) => { lh[Math.min(12, Math.floor((i % per) / 30))] += b.v; }); const LT = lh.reduce((a, b) => a + b, 0); out.push(`SIM live bots: ${(LT / n).toFixed(0)} lots a day, half hours ${lh.map(x => (x / LT * 100).toFixed(1)).join(' ')} · ${ms.toFixed(0)} ms a day`);
  }
  writeFileSync('/tmp/str/volume.txt', out.join('\n'));
});
