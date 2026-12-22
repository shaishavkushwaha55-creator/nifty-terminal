import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { makeMarket } from '../src/core/sim/market';
import { MARKETS } from '../src/core/markets';
const say = (t: string) => appendFileSync('/tmp/nq/out.txt', t + '\n');
it('five years of NAS100', () => {
  for (const seed of [20261220, 5, 777]) for (const vol of [1.25, 1.5]) {
    const t = Date.now(), mk = makeMarket(seed, { histDays: 60, intraDays: 1250, history: 'realistic', market: { ...MARKETS.nas100, history: { ...MARKETS.nas100.history, vol } } }), M = mk.M as { d: number; m: number; o: number; h: number; l: number; c: number; v: number; hist?: boolean }[], H = M.filter(x => x.hist);
    const by = new Map<number, typeof H>(); for (const b of H) by.set(b.d, [...(by.get(b.d) ?? []), b]); const R: number[] = [], V: number[] = []; for (const [, b] of by) { if (b.length < 300) continue; R.push((Math.max(...b.map(x => x.h)) - Math.min(...b.map(x => x.l))) / b[0].o * 100); V.push(b.reduce((s, x) => s + x.v, 0)); } R.sort((a, b) => a - b);
    const q = (p: number) => R[Math.floor(p * R.length)].toFixed(2), years = [0, 250, 500, 750, 1000, 1249].map(k => H.find(x => x.d === mk.INTRA0 + k)!.o); const lo = Math.min(...H.map(x => x.l)), hi = Math.max(...H.map(x => x.h));
    say(`seed ${seed} vol ${vol}: from ${H[0].o} (${mk.days[H[0].d].toDateString()}) to ${H[H.length - 1].c} (${mk.days[H[H.length - 1].d].toDateString()}), years ${years.join(' ')}, lowest ${lo} highest ${hi}; day's range 10% ${q(.1)} 25% ${q(.25)} middle ${q(.5)} 75% ${q(.75)} 90% ${q(.9)} average ${(R.reduce((a, b) => a + b, 0) / R.length).toFixed(2)}; volume ${Math.round(V.reduce((a, b) => a + b, 0) / V.length)} (${Math.min(...V)} to ${Math.max(...V)}); short days ${[...by.values()].filter(b => b.length === 210).length}; ${Date.now() - t} ms`);
    if (vol === 1.25 && seed === 5) { const s = new Array(13).fill(0); for (const b of H) if (b.m < 390) s[Math.floor(b.m / 30)] += b.v; const a = s.reduce((x, y) => x + y, 0); say('  volume per half hour in %: ' + s.map(x => (x / a * 100).toFixed(1)).join(' ')); }
  }
}, 600_000);
