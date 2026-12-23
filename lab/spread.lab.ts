// The live spread of NAS100 and of NIFTY's futures, step by step (for the quote of a replay, 0.43.0).
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { SimSource } from '../src/core/data/SimSource';
import { MARKETS, fxDefaults } from '../src/core/markets';
import { REAL_SIZE, SMART_DEFAULTS } from '../src/core/sim/lab';
it('spread', () => {
  const out: string[] = [];
  for (const nas of [true, false]) for (const seed of [3, 4]) {
    const s = nas ? new SimSource(seed, undefined, null, undefined, { def: MARKETS.nas100, fx: fxDefaults(MARKETS.nas100) }) : new SimSource(seed); s.setControls(nas ? { ...SMART_DEFAULTS } : { ...SMART_DEFAULTS, ...REAL_SIZE });
    const n = new Map<number, number>(); let sum = 0, k = 0, up = 0, dn = 0; for (let i = 0; i < 390 * 20 * 3; i++) { s.mk.liveSteps(1); const q = s.quote({ type: 'FUT' }), w = q.ask - q.bid; n.set(w, (n.get(w) ?? 0) + 1); sum += w; up += q.ask - q.ltp; dn += q.ltp - q.bid; k++; }
    out.push(`${nas ? 'NAS100' : 'NIFTY'} seed ${seed}: average ${(sum / k).toFixed(2)} points; ask − last ${(up / k).toFixed(2)}, last − bid ${(dn / k).toFixed(2)}; ` + [...n].sort((a, b) => a[0] - b[0]).slice(0, 8).map(([w, c]) => `${w}: ${(c / k * 100).toFixed(0)}%`).join(', '));
  }
  writeFileSync('/tmp/str/spread.txt', out.join('\n')); console.log(out.join('\n'));
}, 600_000);
