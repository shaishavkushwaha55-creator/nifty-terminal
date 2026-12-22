// The option market by itself (document 5, section 3): does a day bring the premium that was asked for, when, in which contracts, how deep are the books,
// what do the groups hold and need, how long does it take.   npx vitest run -c lab/vitest.config.ts options
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { ArenaEngine, DAY, DAY_STEPS, SPC } from '../src/core/arena/engine';
import { DESKS, OptionMarket, type OptInst } from '../src/core/arena/optionMarket';
import { Prices } from '../src/core/arena/prices';
import { BOT_CAPITAL } from '../src/core/arena/rules';
const DAYS = Number(process.env.DAYS ?? 8), N = Number(process.env.N ?? 15), r = (x: number, n = 0) => Math.round(x * 10 ** n) / 10 ** n;
it('options', () => {
  const out: string[] = [], E = new ArenaEngine({ seed: 4711, price: 24000, caps: BOT_CAPITAL, lot: 65 }), P = new Prices('2026-12-21', { c: [], d: [], v: [] }); P.last = 24000;
  const O = new OptionMarket({ seed: 99, want: 33_500 }, { spot: () => P.last, quote: i => P.option(i), iv: () => P.atm(), expiries: (m: number) => P.expiries(m) }); let ms = 0, bad = 0, sumL = 0, sumV = 0; const need: Record<string, number> = {};
  O.tap = (b, s, _k, n, t) => { if (b === s || !(n > 0)) bad++; sumL += n; sumV += t; };
  for (let d = 0; d < DAYS; d++) {
    const half: number[] = []; let was = 0; sumL = sumV = 0;
    for (let i = 0; i < DAY_STEPS; i++) {
      const rec = E.step(); if (i % SPC === SPC - 1) P.push(rec.last, d); P.at(d * DAY_STEPS + i + 1, rec.last); const t = performance.now(); if (i === 0) O.begin(d); O.run(15, N); ms += performance.now() - t;
      if (i % 600 === 599 || i === DAY_STEPS - 1) { half.push(O.today.crore - was); was = O.today.crore; }
      if (i % 1500 === 1499) for (const g of DESKS) { let worst = 0; const H = O.positions(g), S = P.last; for (const mv of [-0.1, -0.066, -0.033, 0.033, 0.066, 0.1]) { let v = 0; for (const x of H) v += x.lots * (P.value(x.i, S * (1 + mv)) - P.option(x.i).ltp); worst = Math.min(worst, v); } let sold = 0, paid = 0; for (const x of H) { if (x.lots < 0) sold -= x.lots; else paid += x.lots * P.option(x.i).ltp; } need[g] = Math.max(need[g] ?? 0, (-worst + 0.02 * S * sold + paid) * 65 / 1e7); }
    }
    const top = Object.entries(O.d.c).sort((a, b) => b[1][0] - a[1][0]).slice(0, 6).map(([k, x]) => `${k} ${r(x[0] / 1e5, 1)} lakh lots`), flat = O.positions('nz').reduce((a, x) => a + Math.abs(x.lots), 0), net = Object.values(O.d.c).map(x => x.slice(1).reduce((a, b) => a + b, 0)).filter(Boolean).length;
    out.push(`day ${d + 1}: NIFTY ${P.last} · ₹${r(O.today.crore)} crore (busy ${r(O.d.busy, 2)}), ${r(O.today.lots / 1e7, 2)} crore lots · half hours ${half.map(x => r(x / O.today.crore * 100, 1)).join(' ')} · trades add up: ${sumL === O.d.lots && sumV === O.d.val} · with himself: ${bad} · contracts not zero-sum: ${net} · intraday traders at the close ${flat} lots`); out.push('   ' + top.join(' · '));
    for (const e of P.expiries()) if (e.d === d) { O.expire(d, P.last); out.push('   expiry settled'); }
  }
  const ex = P.expiries(), atm = Math.round(P.last / 50) * 50, D = (i: OptInst) => { const x = O.depth(i, 20), s = (a: [number, number][]) => a.reduce((n, y) => n + y[1], 0); return `${i.K} ${i.type}: ${x.b[0]?.[0]}/${x.a[0]?.[0]} · best ${x.b[0]?.[1]}/${x.a[0]?.[1]} · ${x.b.length}/${x.a.length} prices · ${s(x.b)}/${s(x.a)} lots`; };
  for (const e of ex.slice(0, 3)) for (const k of [0, 200, 500, 1000, -300]) out.push(`   expiry ${e.d}: ${D({ type: 'CE', K: atm + k, exp: e.d })}`);
  out.push(`desks: ${DESKS.map(g => `${g} ${r(O.worth()[g] / 1e7, 1)} crore result, needs up to ₹${r(need[g])} crore`).join(' · ')} · together ${r(DESKS.reduce((a, g) => a + O.worth()[g], 0), 2)}`);
  out.push(`${r(ms / DAYS)} ms a day · state ${r(JSON.stringify(O.d).length / 1024, 1)} KB · contracts ${Object.keys(O.d.c).length}`);
  appendFileSync('/tmp/str/options.txt', out.join('\n') + '\n\n');
});
