// What it changes that an option's last price is a trade at the bid or at the ask (0.51.0). The same trades in the same markets, once in a competition of the kind before (the last
// price is the middle of the two) and once in one that begins now: a call or a put at the money is bought every ten minutes with a stop on its premium, and sold after an hour at
// the latest. And how the last price itself moves: how often it changes, and how far.
//   npx vitest run -c lab/vitest.config.ts lasttrade      SEEDS=12   OUT=/tmp/lasttrade.json   GENS=3,4 (0.52.0: before and after the gap between bid and ask was like the real one)
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { buy, ce, cup, key, who } from '../tests/arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const [OLD, NOW] = (process.env.GENS ?? '2,3').split(',').map(Number) as (2 | 3 | 4)[], SEEDS = Number(process.env.SEEDS ?? 12), OUT = process.env.OUT ?? '/tmp/lasttrade.json', res: Record<string, unknown> = {};
interface One { hit: boolean; at: number; px: number; got: number; paid: number; gap: number }
function day(seed: number, gen: 2 | 3 | 4, part: number): One[] {
  const c = cup(seed, { gen, breakMs: 0 }); c.join(1); const out: One[] = [];
  for (let n = 0; n < 30; n++) {
    const x = ce(c, undefined, n % 2 ? 'PE' : 'CE'), k = key(x), r = c.ask(who(1), buy(x, 1)) as any; if (!r.ok) throw new Error(r.msg); const p = c.A(1).pos[k], q = c.h.P.option(x), stop = Math.round(p.avg * (1 - part) * 20) / 20, e = c.ask(who(1), { a: 'exits', key: k, sl: { v: stop, prem: true } }) as any; if (!e.ok) throw new Error(e.msg);
    const from = c.h.step; let i = 0; for (; i < 1200 * 15 && c.A(1).pos[k]; i++) c.beat(); const hit = !c.A(1).pos[k]; if (!hit) c.ask(who(1), { a: 'exit', key: k }); const t = c.A(1).closed[0]; out.push({ hit, at: c.h.step - from, px: t.exit - stop, got: t.exit - t.entry, paid: t.entry, gap: q.ask - q.bid }); const left = 1200 - (c.h.step - from); if (left > 0) c.go(left);      // the next one begins at the same moment in both
  }
  return out;
}
it('lasttrade', () => {
  for (const part of [0.05, 0.1, 0.2]) {
    const A: One[] = [], B: One[] = []; for (let s = 1; s <= SEEDS; s++) { A.push(...day(s, OLD, part)); B.push(...day(s, NOW, part)); } const avg = (L: One[], f: (x: One) => number) => L.reduce((a, x) => a + f(x), 0) / L.length, r = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d, both = A.map((a, i) => [a, B[i]] as const).filter(([a, b]) => a.hit && b.hit), early = both.map(([a, b]) => (a.at - b.at) * 3).sort((x, y) => x - y);
    res[`stop ${part * 100}% below the entry`] = { trades: A.length, 'premium paid': r(avg(A, x => x.paid), 1), 'bid-ask gap': r(avg(A, x => x.gap), 2), 'hit before, now': [r(avg(A, x => (x.hit ? 100 : 0)), 1) + '%', r(avg(B, x => (x.hit ? 100 : 0)), 1) + '%'], 'sold at, against the stop, before, now': [r(avg(A.filter(x => x.hit), x => x.px)), r(avg(B.filter(x => x.hit), x => x.px))], 'result a share, before, now': [r(avg(A, x => x.got)), r(avg(B, x => x.got))], 'seconds earlier: half, 90%': [early[early.length >> 1], early[Math.floor(early.length * 0.9)]] };
  }
  const c = cup(5, { gen: NOW }), K = Math.round(c.h.E.d.last / 50) * 50, move: Record<string, unknown> = {}; for (const [name, d] of [['at the money', 0], ['200 outside', 200], ['500 outside', 500], ['300 inside', -300]] as const) { const x = ce(c, K + d); let n = 0, turns = 0, was = 0, sum = 0, quiet = 0; for (let i = 0; i < 9000; i++) { c.beat(); const q = c.h.P.traded(x); if (was && q.ltp !== was) { turns++; sum += Math.abs(q.ltp - was); } if (q.ltp === q.ask) quiet++; was = q.ltp; n++; } move[name] = { price: was, 'changes a second': Math.round(turns / n * 50) / 10, 'usual change': Math.round(sum / turns * 100) / 100, 'at the ask': Math.round(quiet / n * 100) + '%' }; } res.moves = move;
  writeFileSync(OUT, JSON.stringify(res, null, 1));
}, 1_200_000);
