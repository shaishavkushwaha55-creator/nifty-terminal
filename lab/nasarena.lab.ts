// The market of a NAS100 competition (0.44.0): volume of a day against what is set, range of a day, spread, the shape of the day, whether a move goes on or comes back
// (variance ratio, 1 = no memory), and how long a day takes to work out. DAYS, SEEDS and MARKET can be set.
// Run:  npx vitest run -c lab/vitest.config.ts nasarena
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { ArenaHost, type Conf } from '../src/core/arena/host';
import { arenaBefore } from '../src/core/arena/history';
import { ROLE_LIST, rolesOf, type Role } from '../src/core/arena/rules';
import { MARKETS, fxDefaults, type MarketId } from '../src/core/markets';

const DAYS = Number(process.env.DAYS ?? 20), SEEDS = Number(process.env.SEEDS ?? 3), market = (process.env.MARKET ?? 'nas100') as MarketId, OUT = process.env.OUT ?? '/tmp/nasarena.txt';
it('nasarena', () => {
  if (process.env.CUP) { const [move, legs, walk] = process.env.CUP.split(',').map(Number); MARKETS[market].live!.cup = { move, legs, walk }; } const def = MARKETS[market], inr = def.money === '₹', caps = Object.fromEntries(ROLE_LIST.map(r => [r, rolesOf(market)[r].capital])) as Record<Role, number>, r = (x: number, n = 3) => Math.round(x * 10 ** n) / 10 ** n, mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length, med = (a: number[], q = 0.5) => a.slice().sort((x, y) => x - y)[Math.floor(q * a.length)];
  const V: number[] = [], R: number[] = [], first: number[] = [], G: number[] = [], shape = new Array(13).fill(0), all: { [k: number]: [number, number] } = {}, E: { [k: number]: number[] } = {}, KS = [1, 3, 5, 10, 20, 40]; let t = 0, sp = 0, sn = 0, dep = 0, leak = 0;
  for (let s = 0; s < SEEDS; s++) {
    const conf: Conf = { id: 'c1', name: 'Lab', seed: 1000 + 77 * s, hseed: 7 + s, start: '2026-12-21', price0: def.history.to, lot: inr ? 65 : 1, caps, code: 'T', codeOn: true, ask: true, breakMs: 0, days: 0, created: 0, by: 'a', ...(inr ? {} : { market, fx: fxDefaults(def) }) };
    let now = 0; const h = ArenaHost.create({ conf, before: arenaBefore(conf.hseed, conf.start, conf.price0, 130, conf), now }); h.req({ uid: 'a', name: 'A', lid: 'A', admin: true }, { a: 'start' }, now); let prev = conf.price0;
    for (let d = 0; d < DAYS; d++) {
      const n = h.W.len(d), c: number[] = []; const a = process.cpuUsage(); for (let m = 0; m < n; m++) { now += 60_000; h.tick(now); if (h.s.clock.until == null || m < n - 1) { sp += (h.E.bestAsk() ?? 0) - (h.E.bestBid() ?? 0); sn++; const D = h.E.depth(5); for (const x of [...D.b, ...D.a]) dep += x[1] * h.W.size; } c.push(h.E.d.last); } const b = process.cpuUsage(a); t += (b.user + b.system) / 1000;
      const T = h.s.today!, bars = T.bars, v = bars.reduce((x, y) => x + y[4], 0) * h.W.size, hi = Math.max(...bars.map(x => x[1])), lo = Math.min(...bars.map(x => x[2])); if (inr) V.push(v); else V.push(v / (conf.fx!.volume * n / h.W.DAY)); if (d === 0) first.push(V[V.length - 1]); R.push((hi - lo) / T.open * 100); G.push(Math.abs(T.open / prev - 1) * 100); prev = bars[bars.length - 1][3];
      if (n === h.W.DAY) bars.forEach((x, i) => { shape[Math.min(12, Math.floor(i / 30))] += x[4] * h.W.size; }); for (const k of [2, 5, 15, 40]) for (let i = k; i < c.length; i++) { const z = all[k] ?? (all[k] = [0, 0]); z[0] += (c[i] - c[i - k]) ** 2; z[1]++; } for (let i = 1; i < c.length; i++) { const z = all[1] ?? (all[1] = [0, 0]); z[0] += (c[i] - c[i - 1]) ** 2; z[1]++; }
      for (const k of KS) for (const f of KS) for (let i = k; i + f < c.length; i += f) { const was = Math.sign(c[i] - c[i - k]); if (was) (E[k * 100 + f] ??= []).push(was * (c[i + f] - c[i])); }
    }
    leak = Math.max(leak, Math.abs(h.leak()));
  }
  const v1 = all[1][0] / all[1][1], tot = shape.reduce((a, b) => a + b, 0);
  appendFileSync(OUT, [`${market}, ${SEEDS} markets of ${DAYS} days${process.env.CUP ? ', move, legs, walk ' + process.env.CUP : ''}`, `volume of a day: average ${r(mean(V))}, lowest ${r(Math.min(...V))}, highest ${r(Math.max(...V))}; first days ${first.map(x => r(x)).join(' ')}`, `range of a day %: median ${r(med(R))}, average ${r(mean(R))}, 10% ${r(med(R, 0.1))}, 90% ${r(med(R, 0.9))}; night gap average ${r(mean(G))}`, `spread ${r(sp / sn)} points; ${Math.round(dep / sn / 10)} at each of the first five prices`,
    `shape by half hour (1 = average): ${shape.map(x => r(x / tot * 13, 2)).join(' ')}`, `variance ratio 2 5 15 40 minutes: ${[2, 5, 15, 40].map(k => r(all[k][0] / all[k][1] / v1 / k, 2)).join(' ')}`, `follow the last k minutes for f minutes, points a trade before costs (t):`, ...KS.map(k => `  k ${String(k).padStart(2)}: ` + KS.map(f => { const e = E[k * 100 + f], m = mean(e), sd = Math.sqrt(mean(e.map(x => (x - m) ** 2))); return `${r(m, 1)} (${r(m / sd * Math.sqrt(e.length), 1)})`; }).join('  ')), `a day takes ${Math.round(t / SEEDS / DAYS)} ms; money that appeared or vanished: ₹${r(leak, 2)}`, ''].join('\n') + '\n');
});
