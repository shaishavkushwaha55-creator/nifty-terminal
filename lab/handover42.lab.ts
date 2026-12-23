// Handover tests 5 and 6 of document 5: one whole market day of a competition with three players and the bots. Every single trade is counted here a second time, apart from
// what the market says about itself; and a 100-lot order in NIFTY futures with the order book before and after it.   npx vitest run -c lab/vitest.config.ts handover42
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { DAY_STEPS } from '../src/core/arena/engine';
import { FUT, buy, ce, cup, sell, who } from '../tests/arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const OUT = process.env.OUT ?? '/tmp/str/handover42.txt', out: string[] = [], n = (x: number, d = 0) => x.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });
it('handover42', () => {
  const c = cup(4200), h = c.h, E = h.E as any; c.join(1); c.join(2, 'big'); c.join(3, 'hedge');
  // ---- 5. a whole day: from the opening of the next one to its close
  c.go(DAY_STEPS - h.step); const lag = h.step;      // the last step of the first day: the market is closed, nothing of the new day has been traded
   let fl = 0, fv = 0, self = 0, ol = 0, ov = 0, oself = 0, fn = 0, on = 0; const by: Record<string, number> = {}, sizes: number[] = [];
  const t0 = E.trade.bind(E); E.trade = (px: number, f: number, s: number, taker: string, m: any, ref: number, tag: string) => { if (taker === m.o) self++; fl += f; fv += f * px; fn++; sizes.push(f); by[taker] = (by[taker] ?? 0) + f; by[m.o] = (by[m.o] ?? 0) + f; return t0(px, f, s, taker, m, ref, tag); }; h.O.tap = (b, s, _k, q, v) => { if (b === s) oself++; ol += q; ov += v; on++; };
  c.now += 60_000; h.tick(c.now); if (h.E.d.bt || h.step % DAY_STEPS) throw new Error('the new day has begun already'); const w0 = [0, 0, 0, 0], marks: string[] = []; let ms = 0, worst = 0, last: number[] = w0; const hours = [0, 0, 0, 0, 0, 0, 0]; const end = DAY_STEPS * Math.ceil((h.step + 1) / DAY_STEPS);
  while (h.step < end - 1) {
    const s = h.step % DAY_STEPS; if (s > 200 && s % 900 < 1) { const k = Math.floor(s / 900); c.ask(who(1), k % 2 ? buy(ce(c), 5) : { a: 'exitAll' }); c.ask(who(2), k % 2 ? buy(FUT, 120) : { a: 'exitAll' }); c.ask(who(3), k % 2 ? sell(FUT, 200) : { a: 'exitAll' }); }
    const t = performance.now(); c.go(1); const d = performance.now() - t; ms += d; worst = Math.max(worst, d); if ((h.step % DAY_STEPS) % 1200 === 0) { const x = h.turnover(), k = Math.floor(((h.step - 1) % DAY_STEPS) / 1200); hours[k] = x[1] + x[3] - last[1] - last[3]; last = x; }
  }
  const x = h.turnover(), k = Math.floor((DAY_STEPS - 1) / 1200); hours[k] = x[1] + x[3] - last[1] - last[3]; const bars = h.s.today!.bars.reduce((a, b) => a + b[4], 0) + h.s.cur.reduce((a, b) => a + b[3], 0), state = JSON.stringify(h.dump()).length;
  out.push(`One market day, 3 players and the bots (day ${Math.floor(h.step / DAY_STEPS) + 1}, counted from its first trade on):`);
  out.push(`  futures  ₹${n(x[1], 0)} crore in ${n(x[0])} lots · options ₹${n(x[3], 0)} crore premium in ${n(x[2])} lots (${n(x[2] / 1e7, 2)} crore lots) · together ₹${n(x[1] + x[3])} crore`);
  out.push(`  counted trade by trade: futures ${n(fl)} lots in ${n(fn)} trades, ₹${n(fv * 65 / 1e7)} crore · options ${n(ol)} lots in ${n(on)} trades, ₹${n(ov / 20 * 65 / 1e7)} crore · volume of the candles ${n(bars)} lots`);
  out.push(`  the market says the same: futures ${x[0] - w0[0] === fl} · options ${x[2] - w0[2] === ol} · candles ${bars === x[0]} · trades of somebody with himself: ${self + oself} · money that appeared or got lost: ₹${n(Math.abs(h.leak()), 2)}`);
  out.push(`  by hour, ₹ crore: ${hours.map((v, i) => `${['9:15', '10:15', '11:15', '12:15', '1:15', '2:15', '3:15'][i]} ${n(v)}`).join(' · ')}`);
  out.push(`  who traded futures: ${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([o, v]) => `${o} ${n(v / fl / 2 * 100, 1)}%`).join(' · ')} · trade sizes: median ${sizes.sort((a, b) => a - b)[sizes.length >> 1]}, 95% ${sizes[Math.floor(sizes.length * 0.95)]}, largest ${sizes[sizes.length - 1]} lots`);
  out.push(`  time: ${n(ms, 0)} ms for the day, ${n(ms / DAY_STEPS, 3)} ms for 3 seconds of market (slowest ${n(worst, 1)} ms) · saved state ${n(state / 1024, 0)} KB`); void marks;
  // ---- 6. 100 lots at market
  const d = cup(4206), H = d.h; d.join(1, 'hedge'); d.go(1200); const book = (b: any) => b.a.slice(0, 7).map((r: number[], i: number) => `  ${n(b.b[i][1]).padStart(5)}  ${n(b.b[i][0])} | ${n(r[0])}  ${n(r[1])}`), sum = (a: number[][]) => a.reduce((q, r) => q + r[1], 0); const b0 = H.E.depth(20), t1 = performance.now(), r = d.ask(who(1), buy(FUT, 100)) as any, took = performance.now() - t1, b1 = H.E.depth(20); d.beat(1); const b2 = H.E.depth(20);
  out.push('', `Buy 100 lots NIFTY futures at market: ${r.msg}`, `  best ask before ${n(b0.a[0][0])}, average ${n(d.A(1).pos.FUT.avg, 2)} = ${n(d.A(1).pos.FUT.avg - b0.a[0][0], 2)} points above it · filled at once, ${n(took, 1)} ms on the server · orders still waiting: ${d.A(1).orders.length}`, `  before (20 prices: ${sum(b0.b)} bid, ${sum(b0.a)} ask):   lots  bid | ask  lots`, ...book(b0), `  right after (${sum(b1.b)} / ${sum(b1.a)}):`, ...book(b1), `  0.2 seconds later (${sum(b2.b)} / ${sum(b2.a)}):`, ...book(b2));
  appendFileSync(OUT, out.join('\n') + '\n\n');
}, 600_000);
