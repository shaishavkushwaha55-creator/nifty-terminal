// What the market does (events a day, how prices move) and whether pushing it pays: buy q lots, wait, sell them again, in points a lot before charges.
// Run:  ENGINE=/path/engine.ts npx vitest run -c lab/vitest.config.ts behaviour
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/* eslint-disable @typescript-eslint/no-explicit-any */
const FILE = process.env.ENGINE ?? new URL('../src/core/arena/engine.ts', import.meta.url).pathname, OUT = process.env.OUT ?? '/tmp/behaviour.txt';
const CR = 1e7, CAPS = { mm: 50 * CR, hf: 25 * CR, bp: 100 * CR, rt: 50 * CR, nz: 50 * CR, om: 50 * CR, hg: 50 * CR };
it('behaviour', async () => {
  const M: any = await import(/* @vite-ignore */ pathToFileURL(FILE).href), DS = M.DAY_STEPS as number, r = (x: number, n = 2) => Math.round(x * 10 ** n) / 10 ** n, avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length), med = (a: number[], q = 0.5) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];
  const make = (seed: number) => new M.ArenaEngine({ seed, price: 24000, caps: CAPS, lot: 65 });
  const ev: Record<string, number> = {}, days = 4, flips: number[] = [], eff: number[] = [], big: number[] = [], who: Record<string, number[]> = {}, money: Record<string, number[]> = {}; let n = 0;
  for (let seed = 21; seed <= 26; seed++) { const E = make(seed); for (let d = 0; d < days; d++, n++) { let last = 24000; const m1: number[] = [], was = Object.fromEntries(M.BOTS.map((b: string) => [b, E.pnl(b)])); for (let i = 0; i < DS; i++) { const x = E.step(); if ((i + 1) % 20 === 0) m1.push(x.last); big.push(Math.abs(x.last - last)); last = x.last; } for (const e of E.events) ev[e.k] = (ev[e.k] ?? 0) + 1; E.events = [];
    for (const b of M.BOTS) { (who[b] ??= []).push(Math.abs(E.lots(b))); (money[b] ??= []).push((E.pnl(b) - was[b]) * 65 / 1e5); }
    // how much a move of 15 minutes is a move and not a zigzag: distance covered ÷ way walked, minute by minute; and how often a minute turns the one before it
    for (let i = 15; i < m1.length; i += 15) { let way = 0; for (let j = i - 14; j <= i; j++) way += Math.abs(m1[j] - m1[j - 1]); if (way) eff.push(Math.abs(m1[i] - m1[i - 15]) / way); } let t = 0, k = 0; for (let i = 2; i < m1.length; i++) { const a = m1[i] - m1[i - 1], b = m1[i - 1] - m1[i - 2]; if (a && b) { k++; if (Math.sign(a) !== Math.sign(b)) t++; } } flips.push(t / k); } }
  const pump: Record<string, string> = {}; const sizes = [10, 50, 100, 200, 500], waits = [0, 1, 5, 20, 100, 400];
  const snaps: string[] = []; for (let seed = 31; seed <= 40; seed++) { const E = make(seed); for (let i = 0; i < 900; i++) E.step(); for (let j = 0; j < 6; j++) { for (let i = 0; i < 700; i++) E.step(); snaps.push(JSON.stringify(E.dump())); } }
  for (const q of sizes) { const row: string[] = []; for (const w of waits) { const g: number[] = []; for (const snap of snaps) for (const s of [1, -1]) { const E = new M.ArenaEngine(JSON.parse(snap)); let buy = 0, got = 0; for (let left = q; left > 0; left -= 100) { const x = E.market('@x', s, Math.min(100, left)); buy += x.val; got += x.f; if (left > 100) E.step(); } for (let i = 0; i < w; i++) E.step(); let sell = 0, out = 0; for (let left = got; left > 0; left -= 100) { const x = E.market('@x', -s, Math.min(100, left)); sell += x.val; out += x.f; if (left > 100) E.step(); } if (out && got) g.push((sell / out - buy / got) * s); } row.push(r(avg(g), 1).toFixed(1)); } pump[q + ' lots'] = row.join('  '); }
  appendFileSync(OUT, JSON.stringify({ engine: FILE.split('/').slice(-2).join('/'), eventsPerDay: Object.fromEntries(Object.entries(ev).map(([k, v]) => [k, r(v / n, 1)])), step3sMove: { median: med(big), p99: med(big, 0.99), max: Math.max(...big) }, trendiness15m: r(avg(eff)), minuteTurns: r(avg(flips)), heldLots: Object.fromEntries(Object.entries(who).map(([k, v]) => [k, med(v) + ' … ' + Math.max(...v)])), lakhPerDay: Object.fromEntries(Object.entries(money).map(([k, v]) => [k, r(avg(v), 0)])), pushPays_after_0_1_5_20_100_400_steps: pump }, null, 1) + '\n');
});
