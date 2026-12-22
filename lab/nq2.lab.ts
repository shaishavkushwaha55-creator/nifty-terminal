import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { makeSim } from '../src/core/sim/engine';
import { MARKETS } from '../src/core/markets';
const say = (t: string) => appendFileSync('/tmp/nq/out2.txt', t + '\n');
it('NIFTY digest', () => { for (const smart of [false, true]) { const s = makeSim(4242, { start: 24111 }); Object.assign(s.ctl, { smart }); for (let i = 0; i < 20 * 375 * 4 + 777; i++) s.fn.step(); say(`digest smart=${smart} ${createHash('sha256').update(JSON.stringify(s.candles.map(c => [c.o, c.h, c.l, c.c, c.v, c.buyV, c.fp, c.agg, c.pas, c.stopV]))).digest('hex').slice(0, 16)} last ${s.last}`); } }, 100_000);
it('NAS100 bots', () => {
  const d = MARKETS?.nas100; if (!d) return; for (const vol of [1.15]) { const R: number[] = [], V: number[] = [], s0 = new Array(13).fill(0), t = Date.now(); let sp = 0, spn = 0;
    for (const seed of [11, 22, 33, 44, 55]) { const s = makeSim(seed, { start: 27900, market: { DAY: 390, open: 570, len: k => (k === 3 ? 210 : 390), busy: d.busy, unit: 1, word: 'contracts' } }); Object.assign(s.ctl, { smart: true, vol }); while (s.dayN < 20 || (s.cur!.m < 389)) { s.fn.step(); if (s.step % 97 === 0) { const w = s.askPx[0] - s.bidPx[0]; if (w > 0) { sp += w; spn++; } } }
      for (let k = 0; k < 20; k++) { if (k === 3) { const n = s.candles.filter(c => c.day === 3).length; if (n !== 210) say('short day has ' + n); continue; } const c = s.candles.filter(x => x.day === k); R.push((Math.max(...c.map(x => x.h)) - Math.min(...c.map(x => x.l))) / c[0].o * 100); V.push(c.reduce((a, x) => a + x.v, 0)); c.forEach(x => { s0[Math.floor(x.m / 30)] += x.v; }); } }
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length, tot = s0.reduce((a: number, b: number) => a + b, 0); R.sort((a, b) => a - b); say(`vol ${vol}: range average ${avg(R).toFixed(2)}% middle ${R[R.length >> 1].toFixed(2)} (${R[Math.floor(R.length * .1)].toFixed(2)} to ${R[Math.floor(R.length * .9)].toFixed(2)}), lots a day ${Math.round(avg(V))} (${Math.min(...V)} to ${Math.max(...V)}), per half hour % ${s0.map(x => (x / tot * 100).toFixed(1)).join(' ')}, spread ${(sp / spn).toFixed(2)}, ${Math.round((Date.now() - t) / 100)} ms a day`); }
}, 600_000);
