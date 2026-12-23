/* eslint-disable @typescript-eslint/no-explicit-any */
// Minute closes of many market days, to try option price models on (optmodel.py / optmodel.lab.ts): the private simulator, a competition, and the simulated history.
//   WHAT=sim|cup|hist SEEDS=1-8 DAYS=12 [GEN=2 (the market and the option prices since 0.46.0) LEVEL=1.6 (set to move more) NAME=file] npx vitest run -c lab/vitest.config.ts optdump
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { ArenaEngine, DAY_STEPS, SPC } from '../src/core/arena/engine';
import { Prices } from '../src/core/arena/prices';
import { BOT_CAPITAL } from '../src/core/arena/rules';
import { worldOf } from '../src/core/arena/world';
import { makeMarket } from '../src/core/sim/market';

const WHAT = process.env.WHAT ?? 'sim', [A, B] = (process.env.SEEDS ?? '1-4').split('-').map(Number), DAYS = Number(process.env.DAYS ?? 12), r2 = (x: number) => Math.round(x * 100) / 100;
it('dump', () => {
  for (let seed = A; seed <= B; seed++) {
    const days: { date: string; /** sessions after this one until the nearest expiry */ e: number; o: number; c: number[]; iv: number[] }[] = [];
    if (WHAT === 'cup') {
      const L = Number(process.env.LEVEL ?? 1), W = worldOf({ start: '2026-12-21', lot: 65, ...(process.env.GEN ? { gen: 2 as const } : {}) }), E = new ArenaEngine({ seed: 5000 + seed, price: 24000, caps: BOT_CAPITAL, lot: 65 }, W), P = new Prices(W, { c: [], d: [], v: [] }); P.last = 24000; if (L !== 1) { E.d.ctl.vol = L; P.mins.lv = L; }
      for (let i = 0; i < DAY_STEPS * DAYS; i++) { const r = E.step(), d = Math.floor(i / DAY_STEPS); if (i % DAY_STEPS === 0) { P.at(i + 1, r.last); days.push({ date: P.date(d), e: P.expiries()[0].d - d, o: r2(E.d.open), c: [], iv: [] }); } if (i % SPC === SPC - 1) { P.push(r.last, d, L); P.at(i + 1, r.last); days[d].c.push(r2(r.last)); days[d].iv.push(Math.round(P.atm() * 1e5) / 1e5); } }
    } else if (WHAT === 'sim') {
      const mk = makeMarket(seed * 31, { histDays: 250, intraDays: 60, history: 'realistic' }); mk.eng.ctl.smart = true; mk.eng.ctl.fut = 6500; if (process.env.GEN) mk.eng.ctl.iv = 2; if (process.env.LEVEL) mk.eng.ctl.vol = Number(process.env.LEVEL); if ('opt' in mk.eng.ctl) (mk.eng.ctl as any).opt = 0; mk.liveSteps(7500 - 600);      // the terminal opens at 09:45 of its first day
      for (let d = 0; d < DAYS; d++) { const row = { date: '', e: 0, o: 0, c: [] as number[], iv: [] as number[] }; for (let m = 0; m < 375; m++) { mk.liveSteps(1); if (!m) { row.o = r2(mk.eng.cur!.o); row.date = String(mk.now().d); row.e = mk.expiries()[0].d - mk.now().d; } mk.liveSteps(19); row.c.push(r2(mk.spot())); row.iv.push(Math.round(mk.ivAtm() * 1e5) / 1e5); } days.push(row); }
    } else {
      const mk = makeMarket(seed * 31, { histDays: 250, intraDays: 1310, history: 'realistic' }); let cur = -1, row = { date: '', e: 0, o: 0, c: [] as number[], iv: [] as number[] };
      for (const x of mk.M) { if (x.d >= mk.LIVE0) break; if (x.d !== cur) { if (cur >= 0) days.push(row); cur = x.d; row = { date: String(mk.date(x.d)), e: 4 - x.d % 5, o: r2(x.o), c: [], iv: [] }; } row.c.push(r2(x.c)); } days.push(row);
    }
    writeFileSync(`/tmp/optlab/${process.env.NAME ?? WHAT}-${seed}.json`, JSON.stringify(days)); console.log(WHAT, seed, days.length, days[0].date, days[0].c.length, days[days.length - 1].c.length);
  }
}, 3_600_000);
