// BACKTEST on real candles: is an option of the day worth its price when it is settled at the average of the last half hour (0.63.0)? Straddles at the money on every expiry day of a file, bought at
// different minutes and held to the end: with the prices and the settlement of before, and with those of now.
// FILE=/path/NIFTY_1min.csv npx vitest run -c lab/vitest.config.ts settlepast
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { makePast } from '../src/core/past/market';
import { unpacked, type Cols } from '../src/core/past/pack';
import { PLANS, isoOf } from '../src/core/past/plan';
import { dayPart, makeSet } from '../src/core/past/sets';
import { settledFrom } from '../src/core/sim/halfhour';
import { SIM_VOL, averaged, bsFull, modelOf, skewIv, type OptModel } from '../src/core/sim/pricing';

const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length), sd = (a: number[]) => { const m = avg(a); return Math.sqrt(avg(a.map(x => (x - m) ** 2))); };
it('settlepast', async () => {
  const lines = readFileSync(process.env.FILE!, 'utf8').split('\n').slice(1).filter(Boolean), n = lines.length, c = { n, t: new Int32Array(n), o: new Int32Array(n), h: new Int32Array(n), l: new Int32Array(n), c: new Int32Array(n), v: null } as Cols; lines.forEach((s, i) => { const [d, o, h, l, z] = s.split(','); c.t[i] = Date.parse(d.replace(' ', 'T') + ':00+05:30') / 60_000; c.o[i] = Math.round(+o * 100); c.h[i] = Math.round(+h * 100); c.l[i] = Math.round(+l * 100); c.c[i] = Math.round(+z * 100); });
  const m = await makeSet('nifty', c, { now: 1, rev: 'lab', step: 1 }), part = async (k: string) => unpacked(m.parts.get(k)!), mk = makePast({ plan: PLANS.nifty, days: await part(dayPart('nifty')), per: m.set.per, odd: m.set.odd }); mk.put(await Promise.all(m.set.parts.map(p => p.k).map(part))); let out = `${mk.M.length} minutes, ${isoOf(mk.dayNo(mk.M[0].d))} to ${isoOf(mk.dayNo(mk.M[mk.M.length - 1].d))}\n`;
  const at = [5, 105, 225, 285, 315, 330, 340, 345, 350, 355, 360, 365, 370], M0 = modelOf(SIM_VOL), M1 = averaged(M0, () => true, mk.meanSum), sets: Record<string, { was: Record<number, number[]>; is: Record<number, number[]>; c0: Record<number, number[]>; c1: Record<number, number[]>; odd: number[]; days: number }> = {};
  for (let d = mk.M[0].d + 1; d <= mk.M[mk.M.length - 1].d; d++) {
    if (mk.expiriesOn(d, 0)[0]?.d !== d) continue; const iso = isoOf(mk.dayNo(d)), key = iso < '2019-02-11' ? '2008 to Feb 2019, monthly' : iso < '2023-01-01' ? 'Feb 2019 to 2022, weekly' : '2023 to 2026, weekly', X = (sets[key] ??= { was: {}, is: {}, c0: {}, c1: {}, odd: [], days: 0 }), L = mk.lenOf(d), i1 = mk.idxOfG((d + 1) * mk.DAY - 1), S0 = mk.M[i1].c, S1 = settledFrom(mk.meanSum(d, 375)); if (mk.M[i1].d !== d || mk.M[i1].m < L - 5) continue; X.days++; X.odd.push(Math.abs(S1 - S0));
    for (const u of at) { const i = mk.idxOfG(d * mk.DAY + u - 375 + L), b = mk.M[i]; if (b.d !== d) continue; const S = b.c, scale = 24_000 / S, K = Math.round(S / 50) * 50, iv = mk.volIn(i), price = (M: OptModel) => { const F = M.end?.(S, d, d, u)?.F ?? S, t = M.time(d, d, u), q = skewIv(iv, K, F, d, d, u, M); return (bsFull(F, K, t, q, 'CE').p + bsFull(F, K, t, q, 'PE').p) * scale; }, p0 = price(M0), p1 = price(M1); (X.was[u] ??= []).push(Math.abs(S0 - K) * scale - p0); (X.is[u] ??= []).push(Math.abs(S1 - K) * scale - p1); (X.c0[u] ??= []).push(p0); (X.c1[u] ??= []).push(p1); }
  }
  const t = (x: number) => `${String(Math.floor((555 + x) / 60)).padStart(2, '0')}:${String((555 + x) % 60).padStart(2, '0')}`, pc = (g: number[], c: number[]) => `${(avg(g) / avg(c) * 100).toFixed(1).padStart(6)}% ±${(2 * sd(g) / Math.sqrt(g.length) / avg(c) * 100).toFixed(1).padStart(4)}`;
  for (const k in sets) { const X = sets[k]; out += `\n=== ${k}: ${X.days} expiry days; average against last price: ${avg(X.odd).toFixed(1)} points on average, most ${Math.max(...X.odd).toFixed(1)}. Premiums as if NIFTY stood at 24,000\n   bought at   straddle before   result before     straddle now    result now\n`; for (const u of at) out += `   ${t(u)}      ${avg(X.c0[u]).toFixed(1).padStart(7)}         ${pc(X.was[u], X.c0[u])}   ${avg(X.c1[u]).toFixed(1).padStart(7)}         ${pc(X.is[u], X.c1[u])}\n`; }
  console.log(out); writeFileSync('/tmp/settlepast.txt', out);
}, 900_000);
