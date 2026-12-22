// Do the bots have enough money for the volume of the real market (document 5, section 3)? A competition with its default size runs for days; every 25 minutes
// each group's margin (NIFTY 10% either way) and the premium it has paid are compared with its capital.   DAYS=8 SEED=1 npx vitest run -c lab/vitest.config.ts capital
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { BOTS, DAY_STEPS } from '../src/core/arena/engine';
import { DESKS, type Desk } from '../src/core/arena/optionMarket';
import { BOT_CAPITAL, DESK_CAPITAL, SCAN, EXPOSURE } from '../src/core/arena/rules';
import { cup } from '../tests/arenaCup';
const DAYS = Number(process.env.DAYS ?? 8), SEED = Number(process.env.SEED ?? 1), CR = 1e7, r = (x: number, n = 0) => Math.round(x * 10 ** n) / 10 ** n;
it('capital', () => {
  const c = cup(8800 + SEED), h = c.h, fut: Record<string, number> = {}, opt: Record<string, number> = {}, low: Record<string, number> = {}; c.join(1, 'retail');
  for (let i = 0; i < DAYS * DAY_STEPS; i += 500) {
    c.go(500); const S = h.E.d.last, P = h.P, W = h.O.worth();
    for (const b of BOTS) { fut[b] = Math.max(fut[b] ?? 0, Math.abs(h.E.lots(b)) * S * 65 * 0.12 / CR); low[b] = Math.min(low[b] ?? 0, h.E.pnl(b) * 65 / CR); }
    for (const g of DESKS as Desk[]) {
      const H = h.O.positions(g); let worst = 0, sold = 0, paid = 0; for (const mv of SCAN) { let v = 0; for (const x of H) v += x.lots * (P.value(x.i, S * (1 + mv)) - P.option(x.i).ltp); worst = Math.min(worst, v); }
      for (const x of H) { if (x.lots < 0) sold -= x.lots; else paid += x.lots * P.option(x.i).ltp; } opt[g] = Math.max(opt[g] ?? 0, (-worst + EXPOSURE * S * sold + paid) * 65 / CR - W[g] / CR);
    }
  }
  appendFileSync('/tmp/str/capital.txt', `seed ${SEED}, ${DAYS} days · futures (most needed / capital, ₹ crore): ${BOTS.map(b => `${b} ${r(fut[b])}/${BOT_CAPITAL[b] / CR} (lost ${r(low[b])})`).join(' · ')}\n   options (most needed after its results / capital): ${DESKS.map(g => `${g} ${r(opt[g])}/${DESK_CAPITAL[g] / CR}`).join(' · ')} · leak ${r(h.leak(), 2)} · money in the market ${r((h.pot()[0]) / CR)} + ${r((h.pot()[1] ?? 0) / CR, 1)} crore\n`);
}, 1_800_000);
