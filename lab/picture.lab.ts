// Writes one-minute candles of some days, to look at the market with one's own eyes (lab/picture.py draws them).
// Run:  ENGINE=/path/engine.ts OUT=/tmp/days.json npx vitest run -c lab/vitest.config.ts picture
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/* eslint-disable @typescript-eslint/no-explicit-any */
const FILE = process.env.ENGINE ?? new URL('../src/core/arena/engine.ts', import.meta.url).pathname, SEED = Number(process.env.SEED ?? 51), N = Number(process.env.N ?? 4), CR = 1e7;
it('picture', async () => {
  const M: any = await import(/* @vite-ignore */ pathToFileURL(FILE).href), out: number[][][] = [], E = new M.ArenaEngine({ seed: SEED, price: 24000, caps: { mm: 50 * CR, hf: 25 * CR, bp: 100 * CR, rt: 50 * CR, nz: 50 * CR, om: 50 * CR }, lot: 65 });
  for (let d = 0; d < N; d++) { const day: number[][] = []; for (let i = 0; i < M.DAY_STEPS; i++) { E.step(); if ((i + 1) % 20 === 0) day.push(E.d.cs[E.d.cs.length - 1].slice()); } out.push(day); }
  writeFileSync(process.env.OUT ?? '/tmp/days.json', JSON.stringify(out));
});
