// The private simulator before and with the deep market (0.42.0): volume, its shape, range of a day, events, depth, what 100 lots cost, time.
//   npx vitest run -c lab/vitest.config.ts simdeep
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { makeSim } from '../src/core/sim/engine';
const q = (a: number[], p: number) => { const b = a.slice().sort((x, y) => x - y); return b.length ? Math.round(b[Math.min(b.length - 1, Math.floor(b.length * p))] * 100) / 100 : NaN; }, avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
it('simdeep', () => {
  const out: string[] = [];
  for (const fut of [0, 6500, 8000, 4000]) {
    const day: number[] = [], cr: number[] = [], shape = new Array(13).fill(0), range: number[] = [], twenty: number[] = [], five: number[] = [], levels: number[] = [], cost: number[] = [], dayMove: number[] = [], night: number[] = [], bar: number[] = [], ev: Record<string, number> = {}; let ms = 0, self = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const S = makeSim(seed * 977, { start: 24000 }); S.ctl.smart = true; if (fut) S.ctl.fut = fut; let close = 0;
      for (let d = 0; d < 10; d++) {
        const t = performance.now(); let hi = 0, lo = 1e9;
        for (let i = 0; i < 7500; i++) {
          S.fn.step(); for (const p of S.prints) if (p.t === S.step - 1 && p.o === p.m) self++;
          if (i % 50 === 25) for (const [m, px] of [[S.bids, S.bidPx], [S.asks, S.askPx]] as const) { let n = 0, f = 0; px.slice(0, 20).forEach((p, j) => { const x = m.get(p)!.reduce((a, r) => a + r.q, 0); n += x; if (j < 5) f += x; }); twenty.push(n); five.push(f); let left = 100, v = 0, l = 0; for (const p of px) { const x = Math.min(left, m.get(p)!.reduce((a, r) => a + r.q, 0)); v += x * Math.abs(p - px[0]); left -= x; l++; if (!left) break; } levels.push(l); cost.push(v / 100); }
        }
        ms += performance.now() - t; const cs = S.candles.slice(-375); let v = 0, val = 0; cs.forEach((c, i) => { v += c.v; val += c.v * c.c; shape[Math.min(12, Math.floor(i / 30))] += c.v; hi = Math.max(hi, c.h); lo = Math.min(lo, c.l); bar.push(c.h - c.l); for (const e of c.ev) ev[e] = (ev[e] ?? 0) + 1; }); day.push(v); cr.push(val * 65 / 1e7); range.push((hi - lo) / cs[0].o * 100); dayMove.push(cs[374].c / cs[0].o - 1); if (close) night.push(cs[0].o / close - 1); close = cs[374].c;
      }
    }
    const T = shape.reduce((a, b) => a + b, 0), sd = (a: number[]) => Math.sqrt(avg(a.map(x => x * x))) * 100;
    out.push(`${fut ? '₹' + fut + ' crore wanted' : 'before'}: ${Math.round(avg(day))} lots (${Math.min(...day)} to ${Math.max(...day)}), ₹${Math.round(avg(cr))} crore · half hours ${shape.map(x => (x / T * 100).toFixed(1)).join(' ')} · range ${q(range, 0.5)}% (avg ${avg(range).toFixed(2)}) · a day ${sd(dayMove).toFixed(2)}%, a night ${sd(night).toFixed(2)}% · minute bar ${q(bar, 0.5)} (95% ${q(bar, 0.95)}) · 20 prices ${q(twenty, 0.5)} lots (5%: ${q(twenty, 0.05)}, ≥500 ${(twenty.filter(x => x >= 500).length / twenty.length * 100).toFixed(0)}%), five ${q(five, 0.5)} · 100 lots: ${q(levels, 0.5)} prices (95%: ${q(levels, 0.95)}), ${q(cost, 0.5)} points above the best · with himself ${self} · ${Math.round(ms / 60)} ms a day`);
    out.push('    ' + ['push', 'trap', 'absorb', 'markup', 'cascade', 'exit', 'news', 'bignews', 'flash', 'bp', 'liq'].map(k => `${k} ${((ev[k] ?? 0) / 60).toFixed(1)}`).join(' · '));
  }
  appendFileSync('/tmp/str/simdeep.txt', out.join('\n') + '\n\n');
});
