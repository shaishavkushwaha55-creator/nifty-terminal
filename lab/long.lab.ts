// Twenty days in a row: who gains, who loses, does the money of a group run out.   npx vitest run -c lab/vitest.config.ts long
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/* eslint-disable @typescript-eslint/no-explicit-any */
const FILE = process.env.ENGINE ?? new URL('../src/core/arena/engine.ts', import.meta.url).pathname, CR = 1e7, CAPS: Record<string, number> = { mm: 50 * CR, hf: 25 * CR, bp: 100 * CR, rt: 50 * CR, nz: 50 * CR, om: 50 * CR, hg: 50 * CR };
it('long', async () => {
  const M: any = await import(/* @vite-ignore */ pathToFileURL(FILE).href), end: Record<string, number[]> = {}, vol: number[] = [], ranges: number[] = [], drift: number[] = [], held: Record<string, number> = {}, DAYS = 20;
  for (let seed = 101; seed <= 106; seed++) { const E = new M.ArenaEngine({ seed, price: 24000, caps: CAPS, lot: 65 }); for (let d = 0; d < DAYS; d++) { let v = 0, hi = -1e9, lo = 1e9; for (let i = 0; i < M.DAY_STEPS; i++) { const r = E.step(); v += r.v; hi = Math.max(hi, r.hi); lo = Math.min(lo, r.lo); if (i % 500 === 0) for (const b of M.BOTS) held[b] = Math.max(held[b] ?? 0, Math.abs(E.lots(b))); } vol.push(v); ranges.push((hi - lo) / E.d.open * 100); } for (const b of M.BOTS) (end[b] ??= []).push(Math.round(E.pnl(b) * 65 / CAPS[b] * 1000) / 10); drift.push(E.d.last - 24000); }
  const med = (a: number[], q = 0.5) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];
  appendFileSync('/tmp/long.txt', JSON.stringify({ engine: FILE.split('/').slice(-2).join('/'), percentOfCapitalAfter20Days: Object.fromEntries(Object.entries(end).map(([k, v]) => [k, v.join('  ')])), mostLotsHeld: held, dayRangePercent: [0.1, 0.5, 0.9, 1].map(q => Math.round(med(ranges, q) * 100) / 100).join(' … '), dayLots: [0, 0.5, 1].map(q => med(vol, q)).join(' … '), priceAfter20Days: drift.join('  ') }, null, 1) + '\n');
});
