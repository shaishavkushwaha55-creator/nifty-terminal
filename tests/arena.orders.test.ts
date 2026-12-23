// Orders that fill until they are done, and exits (0.36.0; the owner's document of 22 Dec 2026, 17:30, sections 2 and 3).
import { describe, expect, it } from 'vitest';
import { taking } from '../src/core/arena/host';
import { DAY_STEPS } from '../src/core/arena/engine';
import { FUT, R, boss, buy, ce, cup, key, sell, who } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Cup = ReturnType<typeof cup>;
/** A market with little in it: a third of the normal size, the market makers show a third of that, everybody else's waiting orders are gone, and an order
 *  takes three prices at once. */
const thin = (c: Cup) => { c.h.s.conf.range = 3; c.h.E.d.z = 0.35; c.h.E.d.ctl.mm = 0.3; c.h.E.cancelWhere(r => r.o === 'hg'); c.go(1); };
const lots = (c: Cup, n = 1) => (c.A(n).pos.FUT?.q ?? 0) / 65;
const near = (c: Cup, s: 1 | -1) => c.h.E.lotsTo(s, s > 0 ? c.h.E.bestAsk()! + 2 : c.h.E.bestBid()! - 2);
const avgOf = (f: [string, number, number][]) => f.reduce((a, x) => a + x[1] * x[2], 0) / f.reduce((a, x) => a + x[1], 0);

describe('an order fills until it is done', () => {
  it('100 lots when only about 20 are there: part after part, exactly 100 at the right average, within five seconds; one line in the history', () => {
    const c = cup(31); c.join(1, 'big'); thin(c); const there = near(c, 1); expect(there).toBeLessThan(35); const r = c.ask(who(1), buy(FUT, 100)) as any; expect(r.ok).toBe(true); expect(r.msg).toMatch(new RegExp(`^${there} of 100 lots filled at [\\d.]+ so far`)); expect(lots(c)).toBe(there);
    let beats = 0, last = there; while (c.A(1).orders.length && beats < 100) { c.beat(); beats++; expect(lots(c)).toBeGreaterThanOrEqual(last); last = lots(c); } expect(lots(c)).toBe(100); expect(c.h.E.lots('@u1')).toBe(100); expect(beats).toBeLessThanOrEqual(25);
    const t = c.A(1).trades; expect(t).toHaveLength(1); expect(t[0].qty).toBe(6500); expect(t[0].fills!.reduce((a, x) => a + x[1], 0)).toBe(6500); expect(Math.abs(avgOf(t[0].fills!) - c.A(1).pos.FUT.avg)).toBeLessThan(0.02); expect(Math.abs(t[0].px - c.A(1).pos.FUT.avg)).toBeLessThan(0.02); expect(c.A(1).note!.text).toMatch(/^Buy NIFTY FUT: all 100 lots filled at [\d.]+ on average\.$/); expect(c.A(1).note!.bad).toBe(false); c.go(20); expect(lots(c)).toBe(100);
  });
  it('100 lots in a normal market: done in a second or two; one lot: at once at the price shown', () => {
    const c = cup(32); c.join(1, 'hedge'); c.join(2); const ask = c.h.E.bestAsk()!; expect((c.ask(who(2), buy(FUT, 1)) as any).msg).toBe(`Filled at ${ask.toFixed(2)}.`); c.go(1); c.ask(who(1), buy(FUT, 100)); let n = 0; while (c.A(1).orders.length && n < 60) { c.beat(); n++; } expect(lots(c)).toBe(100); expect(n).toBeLessThanOrEqual(12);
  });
  it('its target and stop cover what is filled so far; "Cancel rest" leaves them on what is held', () => {
    const c = cup(33); c.join(1, 'big'); thin(c); const S = c.h.E.d.last; c.ask(who(1), buy(FUT, 100, { tgt: S + 200, sl: S - 200 })); for (let i = 0; i < 4; i++) { const ex = c.A(1).orders.filter(o => o.exit); expect(ex.map(o => o.lots)).toEqual([lots(c), lots(c)]); c.beat(); }
    const o = c.A(1).orders.find(taking)!, have = lots(c); expect(have).toBeLessThan(100); expect(o.lots).toBe(100 - have); expect((c.ask(who(1), { a: 'cancel', id: o.id }) as any).msg).toBe(`The rest is cancelled: ${have} of 100 lots filled.`); c.go(10); expect(lots(c)).toBe(have); expect(c.A(1).orders.map(x => x.lots)).toEqual([have, have]);
  });
  it('first come, first served', () => {
    const c = cup(34); c.join(1, 'big'); c.join(2, 'big'); thin(c); c.ask(who(1), buy(FUT, 80)); c.ask(who(2), buy(FUT, 80)); for (let i = 0; i < 60; i++) c.beat(); expect([lots(c, 1), lots(c, 2)]).toEqual([80, 80]); const f1 = c.A(1).trades[0].fills!, f2 = c.A(2).trades[0].fills!; expect(f1[0][2]).toBeLessThan(f2[0][2]); expect(c.A(1).pos.FUT.avg).toBeLessThan(c.A(2).pos.FUT.avg);      // whoever was first had the better prices in every beat
  });
  it('the money is gone in the middle of it: it stops, keeps what it has and says why', () => {
    const c = cup(35); c.join(1); thin(c); const i = { ...ce(c), K: ce(c).K + 600, exp: c.h.P.expiries()[3].d }, prem = c.h.P.option(i).ask, n = Math.floor(480_000 / prem / 65); expect(n).toBeGreaterThan(40); const r = c.ask(who(1), buy(i, n)) as any; expect(r.ok).toBe(true); const have = c.A(1).pos[key(i)].q / 65; expect(have).toBeLessThan(n); c.A(1).real -= 300_000; c.A(1).cap += 0; c.beat(5);
    expect(c.A(1).orders.filter(taking)).toHaveLength(0); expect(c.A(1).pos[key(i)].q / 65).toBe(have); expect(c.A(1).note!.text).toMatch(new RegExp(`${have} of ${n} lots filled at [\\d.]+ on average\\. The rest was cancelled\\. Not enough balance`));
  });
  it('the market closes: the rest is cancelled, and the player is told', () => {
    const c = cup(36); c.join(1, 'big'); c.go(DAY_STEPS - c.h.step - 2); c.ask(who(1), buy(FUT, 480)); c.go(2); expect(c.h.open).toBe(false); expect(c.A(1).orders).toHaveLength(0); expect(lots(c)).toBeGreaterThan(100); expect(lots(c)).toBeLessThan(480); expect(c.A(1).note!.text).toMatch(/of 480 lots filled at [\d.]+ on average\. The rest was cancelled\. The market closed\./);
  });
  it('a stop order: when its price comes it fills until it is done, like any market order', () => {
    const c = cup(37); c.join(1, 'big'); thin(c); const S = c.h.E.d.last; expect((c.ask(who(1), { a: 'order', o: { inst: FUT, side: 1, lots: 90, type: 'SL', trig: S + 4 } }) as any).ok).toBe(true); for (let i = 0; i < 6; i++) c.h.E.market('bp', 1, 60); c.beat(2); const some = lots(c); expect(some).toBeGreaterThan(0); expect(some).toBeLessThan(90); c.go(4); expect(lots(c)).toBe(90); expect(c.A(1).trades).toHaveLength(1);
  });
});

describe('leaving a trade', () => {
  const held = (seed: number, n: number, more = {}) => { const c = cup(seed); c.join(1, 'big'); c.ask(who(1), buy(FUT, n, more)); c.go(6); expect(lots(c)).toBe(n); return c; };
  it('100 lots in a thin market with one press: down to exactly zero, one closed trade with the right average', () => {
    const c = held(41, 100), avg = c.A(1).pos.FUT.avg; thin(c); const r = c.ask(who(1), { a: 'exit', key: 'FUT' }) as any; expect(r.msg).toMatch(/^Exiting: \d+ of 100 lots closed\. The rest follows\.$/); let n = 0; while (c.A(1).pos.FUT && n++ < 200) { c.beat(); expect(lots(c)).toBeGreaterThanOrEqual(0); } expect(c.A(1).pos.FUT).toBeUndefined(); expect(c.h.E.lots('@u1')).toBe(0); expect(c.A(1).orders).toHaveLength(0); c.go(20); expect(c.h.E.lots('@u1')).toBe(0);
    expect(c.A(1).closed).toHaveLength(1); const t = c.A(1).closed[0], f = c.A(1).trades[0].fills!; expect(t.lots).toBe(100); expect(Math.abs(t.exit - avgOf(f))).toBeLessThan(0.02); expect(Math.abs(t.gross - (avgOf(f) - avg) * 6500)).toBeLessThan(80); expect(c.h.leak()).toBeCloseTo(0, 3);
  });
  it('building a position has a speed limit for large roles, getting out has none', () => {
    const c = cup(50); c.join(1, 'big'); c.ask(who(1), buy(FUT, 300)); c.go(1); expect(lots(c)).toBeGreaterThanOrEqual(R.big.burst!); expect(lots(c)).toBeLessThanOrEqual(R.big.burst! + 3 * R.big.pace + 1); c.go(12); expect(lots(c)).toBe(300); c.ask(who(1), { a: 'exit', key: 'FUT' }); let n = 0; while (c.A(1).pos.FUT && n < 100) { c.beat(); n++; } expect(n).toBeLessThanOrEqual(15);      // 300 lots out within three seconds
  });
  it('a part: the target and stop stay on the rest; more than is held is refused; Stop exit keeps what is left', () => {
    const S0 = 24000, c = held(42, 60, { tgt: S0 + 700, sl: S0 - 700 }); expect((c.ask(who(1), { a: 'exit', key: 'FUT', lots: 61 }) as any).msg).toMatch(/Enter 1 to 60 lots/); c.ask(who(1), { a: 'exit', key: 'FUT', lots: 20 }); c.go(3); expect(lots(c)).toBe(40); expect(c.A(1).orders.map(o => o.lots)).toEqual([40, 40]);
    thin(c); c.ask(who(1), { a: 'exit', key: 'FUT' }); const o = c.A(1).orders.find(taking)!; expect(c.A(1).orders.filter(x => x.exit && !taking(x)).every(x => x.lots === lots(c))).toBe(true); c.ask(who(1), { a: 'cancel', id: o.id }); const left = lots(c); expect(left).toBeGreaterThan(0); c.go(10); expect(lots(c)).toBe(left); expect(c.A(1).orders.map(x => x.lots)).toEqual([left, left]);
  });
  it('the stop is hit while a manual exit is half done: together never more than the position', () => {
    for (const seed of [43, 44, 45]) { const S0 = 24000, c = held(seed, 100, { tgt: S0 + 900, sl: S0 - 900 }); thin(c); const S = c.h.E.d.last; expect((c.ask(who(1), { a: 'exits', key: 'FUT', sl: { v: S - 5 } }) as any).ok).toBe(true); c.ask(who(1), { a: 'exit', key: 'FUT' }); c.beat(1); expect(lots(c)).toBeGreaterThan(0); for (let i = 0; i < 6; i++) c.h.E.market('bp', -1, 80); let n = 0; while (n++ < 150) { c.beat(); expect(lots(c)).toBeGreaterThanOrEqual(0); expect(c.h.E.lots('@u1')).toBe(lots(c)); } expect(c.A(1).pos.FUT).toBeUndefined(); expect(c.A(1).orders).toHaveLength(0); }
  });
  it('Exit while the entry is still filling: nothing more is bought, everything is closed', () => {
    const c = cup(46); c.join(1, 'big'); thin(c); c.ask(who(1), buy(FUT, 100)); c.beat(1); const top = lots(c); expect(top).toBeLessThan(100); c.ask(who(1), { a: 'exit', key: 'FUT' }); let most = 0, n = 0; while (n++ < 200) { c.beat(); most = Math.max(most, lots(c)); } expect(most).toBeLessThanOrEqual(top); expect(c.A(1).pos.FUT).toBeUndefined(); expect(c.h.E.lots('@u1')).toBe(0); expect(c.A(1).orders).toHaveLength(0);
  });
  it('five positions and two waiting orders: Exit all with and without the orders', () => {
    for (const cancel of [true, false]) {
      const c = cup(47); c.join(1, 'big'); const K = Math.round(c.h.E.d.last / 50) * 50; c.ask(who(1), sell(FUT, 30)); for (const i of [ce(c, K), ce(c, K + 100), ce(c, K, 'PE'), ce(c, K - 100, 'PE')]) c.ask(who(1), buy(i, 10)); c.go(3); expect(Object.keys(c.A(1).pos)).toHaveLength(5);
      const S = c.h.E.d.last; c.ask(who(1), { a: 'order', o: { inst: FUT, side: 1, lots: 5, type: 'LMT', px: S - 150 } }); c.ask(who(1), { a: 'order', o: { inst: ce(c, K + 200), side: 1, lots: 5, type: 'LMT', px: 1 } }); const r = c.ask(who(1), { a: 'exitAll', cancel }) as any; expect(r.ok).toBe(true); c.go(4); expect(Object.keys(c.A(1).pos)).toHaveLength(0); expect(c.A(1).orders).toHaveLength(cancel ? 0 : 2); expect(c.h.leak()).toBeCloseTo(0, 3);
    }
  });
  it('the Master sets how far from the price an order takes lots', () => {
    const c = cup(48); c.join(1, 'big'); expect((c.ask(boss, { a: 'conf', range: 0 }) as any).ok).toBe(false); expect((c.ask(boss, { a: 'conf', range: 1 }) as any).ok).toBe(true); const a = c.h.E.bestAsk()!; c.ask(who(1), buy(FUT, 100)); expect(Math.max(...c.A(1).trades[0].fills!.map(f => f[2]))).toBeLessThanOrEqual(a + 1); c.go(5); expect(lots(c)).toBe(100); expect(c.h.view(who(1), { G: -1, ver: -1, fn: 0, bn: -1, mk: 2 }, c.now)!.range).toBe(1);
  });
  it('timer between market days off: the next day opens in the same moment', () => {
    const c = cup(49); expect((c.ask(boss, { a: 'conf', timer: false }) as any).ok).toBe(true); c.go(DAY_STEPS - c.h.step - 1); expect(c.h.step).toBe(DAY_STEPS - 1); c.go(3); expect(c.h.open).toBe(true); expect(c.h.step).toBe(DAY_STEPS + 2); expect(c.h.s.clock.until).toBeNull(); c.ask(boss, { a: 'conf', timer: true }); c.go(DAY_STEPS - 2); expect(c.h.open).toBe(false); c.ask(boss, { a: 'conf', timer: false }); c.go(1); expect(c.h.open).toBe(true);
  });
});
