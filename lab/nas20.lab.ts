// NAS100: the average of 20 days against the 3 million contracts it aims at, for many markets (document 2, handover test 6).   npx vitest run -c lab/vitest.config.ts nas20
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { MARKETS } from '../src/core/markets';
import { LOTS_A_DAY, makeSim } from '../src/core/sim/engine';
import { SMART_DEFAULTS } from '../src/core/sim/lab';
it('nas20', () => {
  const N = MARKETS.nas100, A: number[] = [], one: number[] = []; for (let k = 0; k < 24; k++) { const S = makeSim(900 + k, { start: 27900, market: { DAY: 390, open: 570, len: d => (d === 7 ? 210 : 390), busy: N.busy, unit: 3e6 / LOTS_A_DAY, word: 'contracts', ...N.live } }); Object.assign(S.ctl, SMART_DEFAULTS); for (let d = 0; d < 20; d++) { const n = S.fn.toClose!(); for (let i = 0; i < n; i++) S.fn.step(); } const v = new Array(20).fill(0); for (const c of S.candles) v[c.day] += c.v; const full = v.filter((_, d) => d !== 7); A.push(full.reduce((x, y) => x + y, 0) / full.length / 3e6); one.push(...full.map(x => x / 3e6)); }
  A.sort((x, y) => x - y); one.sort((x, y) => x - y); appendFileSync('/tmp/str/nas20.txt', `20-day averages of ${A.length} markets against 3 million: ${A[0].toFixed(3)} to ${A.at(-1)!.toFixed(3)}, middle ${A[A.length >> 1].toFixed(3)} · single days ${one[0].toFixed(2)} to ${one.at(-1)!.toFixed(2)}\n`);
}, 600_000);
