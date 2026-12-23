// How much trades in the options of a competition, before 0.46.0 and since: lots and ₹ crore of premium a day, by days to the expiry; what the groups hold against their capital.
//   SEEDS=4 DAYS=6 npx vitest run -c lab/vitest.config.ts optvolume
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { ArenaHost } from '../src/core/arena/host';
import { arenaBefore } from '../src/core/arena/history';
import { DESK_CAPITAL, EXPOSURE, ROLE_LIST, SCAN, TURNOVER_1, rolesOf } from '../src/core/arena/rules';
import { DESKS } from '../src/core/arena/optionMarket';

/* eslint-disable @typescript-eslint/no-explicit-any */
it('optvolume', () => {
  const SEEDS = Number(process.env.SEEDS ?? 3), DAYS = Number(process.env.DAYS ?? 6), avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const gen of [undefined, 2] as const) {
    const lots: Record<number, number[]> = {}, cr: Record<number, number[]> = {}, fut: number[] = [], futCr: number[] = []; let tight = 0, leak = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const caps = Object.fromEntries(ROLE_LIST.map(r => [r, rolesOf('nifty', 1, gen)[r].capital])) as any, conf: any = { id: 'c1', name: 'Lab', seed: 700 + seed, hseed: 7, start: '2026-12-22', price0: 25500, lot: 65, caps, code: 'TEST-1', codeOn: true, ask: true, breakMs: 0, days: 0, created: 0, by: 'boss', ...(gen ? { gen } : {}) };
      let now = 1_000_000; const h = ArenaHost.create({ conf, before: arenaBefore(7, '2026-12-22', 25500), now }); h.req({ uid: 'boss', name: 'Boss', lid: 'B', admin: true }, { a: 'start' }, now);
      for (let d = 0; d < DAYS; d++) for (let i = 0; i < 25; i++) {
        now += 300 * 3000; if (i === 24) { now -= 3000; h.tick(now); const t = h.turnover(), e = h.P.expiries(0)[0].d - d; (lots[e] ??= []).push(t[2]); (cr[e] ??= []).push(t[3]); fut.push(t[0]); futCr.push(t[1]); now += 3000; } h.tick(now); leak = Math.max(leak, Math.abs(h.leak())); if (i % 6) continue;
        const S = h.E.d.last, W = h.O.worth(); for (const g of DESKS) { const H = h.O.positions(g); let worst = 0, sold = 0, paid = 0; for (const mv of SCAN) worst = Math.min(worst, H.reduce((a, x) => a + x.lots * (h.P.value(x.i, S * (1 + mv)) - h.P.option(x.i).ltp), 0)); for (const x of H) { if (x.lots < 0) sold -= x.lots; else paid += x.lots * h.P.option(x.i).ltp; } tight = Math.max(tight, (-worst + EXPOSURE * S * sold + paid) * 65 / (DESK_CAPITAL[g] * h.vol.opt / TURNOVER_1.opt + W[g])); }
      }
    }
    appendFileSync(process.env.OUT ?? '/tmp/str/optvolume.txt', `${gen ? 'since 0.46.0' : 'before'}: options ${Math.round(avg(Object.values(cr).flat())).toLocaleString('en-IN')} crore, ${(avg(Object.values(lots).flat()) / 1e7).toFixed(2)} crore lots a day (${Object.keys(cr).map(e => `${e} days left: ${Math.round(avg(cr[+e])).toLocaleString('en-IN')} cr, ${(avg(lots[+e]) / 1e7).toFixed(2)}`).join(' · ')}); futures ${Math.round(avg(fut)).toLocaleString('en-IN')} lots, ${Math.round(avg(futCr)).toLocaleString('en-IN')} crore; a group needs at most ${(tight * 100).toFixed(0)}% of its money; leak ${leak.toFixed(3)}\n`);
  }
}, 1_800_000);
