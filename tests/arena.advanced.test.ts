// The advanced orders of players with a role (0.37.0; the owner's document of 22 Dec 2026, 17:30, section 4 and handover tests 7 to 9).
import { describe, expect, it } from 'vitest';
import { nextPart, planned, rungs, type Adv } from '../src/core/arena/advanced';
import { ArenaHost, taking } from '../src/core/arena/host';
import { DAY_STEPS, SPC } from '../src/core/arena/engine';
import { ROLE_LIST } from '../src/core/arena/rules';
import { FUT, R, boss, buy, ce, cup, key, sell, who } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Cup = ReturnType<typeof cup>;
const lots = (c: Cup, n = 1) => (c.A(n).pos.FUT?.q ?? 0) / 65, adv = (c: Cup, i = 0, n = 1) => c.A(n).adv![i], L = (c: Cup) => c.h.E.d.last, mine = (c: Cup, n = 1) => c.h.E.ordersOf('@u' + n), inBook = (c: Cup, n = 1) => mine(c, n).reduce((a, o) => a + o.q, 0);
const ok = (r: any) => { expect(r.ok, r.msg).toBe(true); return r.msg as string; }, no = (r: any) => { expect(r.ok, r.msg).toBe(false); return r.msg as string; };
/** Everybody sells (or buys) until NIFTY has moved to a price. */
const push = (c: Cup, to: number) => { const s = to > L(c) ? 1 : -1; for (let i = 0; i < 4000 && (to - L(c)) * s > 0; i++) { c.h.E.d.fair = to + s * 4; c.h.E.d.wob = 0; c.h.E.market('rt', s, 6); c.beat(); } };
const quiet = (c: Cup) => { c.h.E.d.ctl.vol = 0.3; c.h.E.d.ctl.news = 0; c.h.E.d.ctl.events = 0; c.h.E.d.ctl.hfAgg = 0.1; c.h.E.d.ctl.hfOn = false; c.h.E.d.ctl.bp = 0; };

describe('iceberg', () => {
  it('500 lots with 50 visible: another player never sees more than 50 of it, nothing marks it, and it ends at exactly 500', () => {
    const c = cup(61); c.join(1, 'hedge'); c.join(2); quiet(c); const px = L(c) - 12, others = () => c.h.E.bookAt(px, 1)[0] - mine(c).filter(o => o.p === px).reduce((a, o) => a + o.q, 0);
    expect(ok(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: 500, show: 50, px }))).toBe(`Iceberg placed: buy 500 lots at ${px.toLocaleString('en-IN')}, showing 50.`); let most = 0, seen = 0, parts = 0;
    for (let i = 0; i < 9000 && adv(c).st === 'on'; i++) { if (L(c) > px - 1) { c.h.E.d.fair = px - 3; c.h.E.market('rt', -1, 7); } c.beat(); const m = inBook(c); most = Math.max(most, m); if (m === 50) parts++; if (i % 40 === 0) { const v = JSON.stringify(c.h.view(who(2), { G: -2, ver: -1, fn: 0, bn: -1, F: -1, mk: 4 }, c.now)); expect(v).not.toMatch(/iceberg|"ice"|"adv"|showing|"show"/i); seen++; } expect(others()).toBeGreaterThanOrEqual(0); }
    expect(most).toBe(50); expect(parts).toBeGreaterThan(5); expect(seen).toBeGreaterThan(1); expect(adv(c)).toMatchObject({ st: 'done', done: 500, lots: 500 }); expect(lots(c)).toBe(500); expect(adv(c).val / 500).toBeLessThanOrEqual(px); expect(c.A(1).pos.FUT.avg).toBeCloseTo(adv(c).val / 500, 3); expect(c.A(1).trades).toHaveLength(1); expect(c.A(1).trades[0]).toMatchObject({ why: 'Iceberg', qty: 32500 }); expect(c.A(1).note!.text).toMatch(/^Iceberg finished: bought 500 lots at /);
  });
  it('the next part comes only when the visible one is gone; with "vary" the parts are 70 to 130% of the shown size, the same after a restart', () => {
    const x = { id: 9, k: 'ice', side: 1, lots: 1000, done: 0, val: 0, st: 'on', why: '', t: '', show: 50, vary: 1 } as Adv, p = Array.from({ length: 200 }, (_, i) => nextPart({ ...x, parts: i })); expect(Math.min(...p)).toBeGreaterThanOrEqual(35); expect(Math.max(...p)).toBeLessThanOrEqual(65); expect(new Set(p).size).toBeGreaterThan(20); expect(Math.abs(p.reduce((a, b) => a + b) / 200 - 50)).toBeLessThan(2); expect(p).toEqual(Array.from({ length: 200 }, (_, i) => nextPart({ ...x, parts: i }))); expect(nextPart({ ...x, done: 990 })).toBe(10); expect(nextPart({ ...x, vary: undefined })).toBe(50);
    const c = cup(62); c.join(1, 'big'); quiet(c); const px = L(c) - 3; ok(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: 60, show: 20, px })); let before = 20; for (let i = 0; i < 3000 && adv(c).st === 'on'; i++) { if (L(c) > px) c.h.E.d.fair = px - 2; c.beat(); const now = inBook(c); if (now > before) expect([before, now === 20 || now === 60 - adv(c).done]).toEqual([before, true]); before = now; } expect(adv(c).done).toBe(60);
  });
  it('change, pause, go on, cancel; a price that would trade at once is refused', () => {
    const c = cup(63); c.join(1, 'hedge'); quiet(c); const px = L(c) - 15; expect(no(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: 100, show: 10, px: L(c) + 5 }))).toMatch(/must be below the market/); ok(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: 100, show: 10, px })); const id = adv(c).id; expect(inBook(c)).toBe(10);
    ok(c.ask(who(1), { a: 'adv', op: 'edit', id, px: px - 5, show: 25, lots: 80 })); expect(mine(c).map(o => [o.p, o.q])).toEqual([[px - 5, 25]]); expect(adv(c)).toMatchObject({ lots: 80, show: 25, px: px - 5 }); expect(ok(c.ask(who(1), { a: 'adv', op: 'pause', id }))).toMatch(/nothing of it stands in the book/); expect(inBook(c)).toBe(0); c.go(5); expect(inBook(c)).toBe(0); expect(no(c.ask(who(1), { a: 'adv', op: 'pause', id }))).toMatch(/paused already/);
    ok(c.ask(who(1), { a: 'adv', op: 'resume', id })); c.beat(); expect(inBook(c)).toBe(25); expect(ok(c.ask(who(1), { a: 'adv', op: 'cancel', id }))).toBe('Iceberg cancelled: 0 of 80 lots done.'); expect(inBook(c)).toBe(0); expect(no(c.ask(who(1), { a: 'adv', op: 'edit', id, lots: 5 }))).toMatch(/over already/);
  });
});

describe('ladder', () => {
  it('evenly spaced prices, all lots, whole numbers; too close together is refused', () => {
    expect(rungs(24000, 23955, 10, 100)).toEqual(Array.from({ length: 10 }, (_, i) => [24000 - i * 5, 10])); expect(rungs(100, 109, 4, 10)).toEqual([[100, 3], [103, 3], [106, 2], [109, 2]]); expect(rungs(100, 105, 10, 50)).toBeNull(); expect(rungs(100, 90, 3, 2)).toBeNull();
  });
  it('a ladder counts what it gets at once, and is over with its last order, also when nobody trades afterwards (0.52.0)', () => {
    const go = (seed: number, exit: boolean, lots: number, d1: number, d2: number, n: number) => { const c = cup(seed); c.join(1, 'big'); quiet(c); if (exit) ok(c.ask(who(1), sell(FUT, lots + 1))); c.go(2); const S = L(c), r = c.ask(who(1), { a: 'adv', k: 'lad', side: 1, lots, p1: S + d1, p2: S + d2, n, ...(exit ? { exit: true } : {}) }) as any; ok(r); const x = c.A(1).adv!.find(y => y.id === r.id)!, wait = c.A(1).orders.filter(o => o.adv === r.id).reduce((m, o) => m + o.lots, 0); return { c, x, wait }; };
    for (const exit of [false, true]) { const a = go(101, exit, 30, 60, 30, 5); expect(a.x).toMatchObject({ st: 'done', lots: 30, done: 30 }); expect(a.wait).toBe(0); expect(lots(a.c)).toBe(exit ? -1 : 30); expect(a.c.A(1).note!.text).toMatch(/^Ladder of 5 finished: bought 30 lots at /); }
    for (const [exit, n] of [[true, 24], [true, 60], [false, 24]] as const) for (let seed = 90; seed < 96; seed++) { const b = go(seed, exit, n, 6, -45, 9); expect(b.x.st).toBe('on'); expect(b.x.done).toBeGreaterThan(0); expect(b.x.lots).toBe(n); expect(b.wait).toBe(n - b.x.done); }
  });
  it('10 orders with one press; one order changed, one cancelled, the whole ladder changed, paused, cancelled', () => {
    const c = cup(64); c.join(1, 'big'); quiet(c); const a = L(c) - 5; expect(ok(c.ask(who(1), { a: 'adv', k: 'lad', side: 1, lots: 100, p1: a, p2: a - 45, n: 10 }))).toBe(`Ladder placed: buy 100 lots in 10 orders from ${a.toLocaleString('en-IN')} to ${(a - 45).toLocaleString('en-IN')}.`);
    const kids = () => c.A(1).orders.filter(o => o.adv === adv(c).id); expect(kids().map(o => [o.px, o.lots])).toEqual(rungs(a, a - 45, 10, 100)); expect(mine(c).map(o => o.p).sort()).toEqual(kids().map(o => o.px).sort()); const k = kids();
    ok(c.ask(who(1), { a: 'ord', op: 'edit', id: k[4].id, lots: 25 })); ok(c.ask(who(1), { a: 'ord', op: 'edit', id: k[5].id, price: a - 60 })); ok(c.ask(who(1), { a: 'cancel', id: k[9].id })); expect(adv(c).lots).toBe(105); expect(inBook(c)).toBe(105); expect(mine(c).find(o => o.ref === k[5].id)!.p).toBe(a - 60);
    ok(c.ask(who(1), { a: 'ord', op: 'pause', id: k[0].id })); expect(inBook(c)).toBe(95); ok(c.ask(who(1), { a: 'ord', op: 'resume', id: k[0].id })); expect(inBook(c)).toBe(105); const id = adv(c).id; ok(c.ask(who(1), { a: 'adv', op: 'pause', id })); expect(inBook(c)).toBe(0); ok(c.ask(who(1), { a: 'adv', op: 'resume', id })); expect(inBook(c)).toBe(105);
    ok(c.ask(who(1), { a: 'adv', op: 'edit', id, lots: 60, n: 6, p2: a - 25 })); expect(kids().map(o => [o.px, o.lots])).toEqual(rungs(a, a - 25, 6, 60)); expect(inBook(c)).toBe(60); push(c, a - 12); expect(adv(c).done).toBeGreaterThanOrEqual(20); expect(adv(c).done).toBe(lots(c)); expect(adv(c).lots).toBe(60); const have = adv(c).done;
    expect(ok(c.ask(who(1), { a: 'adv', op: 'cancel', id }))).toBe(`Ladder of 6 cancelled: ${have} of 60 lots done.`); expect(inBook(c)).toBe(0); expect(kids()).toHaveLength(0); expect(lots(c)).toBe(have);
  });
  it('to leave a position: each step closes its lots, the single target gives way, the stop still closes all that is left', () => {
    const c = cup(65); c.join(1, 'big'); quiet(c); const S = L(c); c.ask(who(1), buy(FUT, 100, { tgt: S + 200, sl: S - 60 })); c.go(4); expect(lots(c)).toBe(100); const tp = () => c.A(1).orders.find(o => o.exit && o.type === 'LMT' && !o.adv), sl = () => c.A(1).orders.find(o => o.type === 'SL')!; expect(tp()!.lots).toBe(100);
    expect(no(c.ask(who(1), { a: 'adv', k: 'lad', side: -1, exit: true, lots: 120, p1: S + 15, p2: S + 45, n: 4 }))).toMatch(/at most 100 lots/); ok(c.ask(who(1), { a: 'adv', k: 'lad', side: -1, exit: true, lots: 60, p1: S + 12, p2: S + 27, n: 4 })); expect(tp()!.lots).toBe(40); expect(sl().lots).toBe(100); expect(inBook(c)).toBe(100);
    push(c, S + 19); expect(adv(c).done).toBe(30); expect(lots(c)).toBe(70); expect(sl().lots).toBe(70); expect(tp()!.lots).toBe(40); push(c, S - 66); c.go(3); expect(c.A(1).pos.FUT).toBeUndefined(); expect(inBook(c)).toBe(0); expect(c.A(1).orders).toHaveLength(0); expect(adv(c).st).not.toBe('on'); expect(Math.abs(c.h.leak())).toBeLessThan(0.01);
  });
});

describe('orders over time', () => {
  it('TWAP: evenly over the time, close to the plan, one line in the history', () => {
    const c = cup(66); c.join(1, 'big'); quiet(c); expect(ok(c.ask(who(1), { a: 'adv', k: 'twap', side: 1, lots: 60, mins: 20 }))).toBe('TWAP started: buy 60 lots over 20 minutes.'); const at: number[] = []; for (let i = 0; i < 4; i++) { c.go(100); at.push(adv(c).done); } at.slice(0, 3).forEach((d, i) => expect(Math.abs(d - 15 * (i + 1))).toBeLessThanOrEqual(6)); c.go(30); expect(adv(c)).toMatchObject({ st: 'done', done: 60 }); expect(lots(c)).toBe(60); expect(c.A(1).trades).toHaveLength(1); expect(c.A(1).trades[0].why).toBe('TWAP'); expect(c.A(1).note!.text).toMatch(/^TWAP finished: bought 60 lots at [\d.]+ on average\.$/);
  });
  it('VWAP: follows the market\'s volume: more in the busy first minutes, less in the quiet ones after', () => {
    const c = cup(67); c.join(1, 'big'); quiet(c); c.go(300); const x = { from: c.h.step, to: c.h.step + 120 * SPC, k: 'vwap' } as Adv; expect(planned(x, x.from! + 1199, 5000)).toBeLessThan(1); expect(planned(x, x.to!, 1)).toBe(1); expect(planned({ ...x, k: 'twap' } as Adv, x.from! + 1199, 0)).toBe(0.5);
    ok(c.ask(who(1), { a: 'adv', k: 'vwap', side: 1, lots: 200, mins: 120 })); const T: [number, number][] = [], v0 = adv(c).v0!; for (let i = 0; i < 12; i++) { c.go(200); T.push([adv(c).done, (c.h as any).dayVol() - v0]); } const all = T.at(-1)![1]; for (const [d, v] of T.slice(1, 10)) expect(Math.abs(d / 200 - v / all)).toBeLessThan(0.13); expect(adv(c).done).toBeGreaterThanOrEqual(198);
  });
  it('a worst price: it waits beyond it and goes on when the price is back; the pause does not count; the market closes: over', () => {
    const c = cup(68); c.join(1, 'hedge'); quiet(c); const w = L(c) + 6; ok(c.ask(who(1), { a: 'adv', k: 'twap', side: 1, lots: 40, mins: 30, worst: w })); push(c, w + 15); const d = adv(c).done; for (let i = 0; i < 20; i++) { c.h.E.d.fair = w + 15; c.go(1); } expect(adv(c).done).toBe(d); expect(adv(c).why).toMatch(/beyond your worst price/); push(c, w - 8); for (let i = 0; i < 100; i++) { c.h.E.d.fair = w - 8; c.go(1); } expect(adv(c).done).toBeGreaterThan(d); expect(adv(c).why).toBe(''); expect(adv(c).val / adv(c).done).toBeLessThanOrEqual(w);
    const id = adv(c).id, end = adv(c).to!, n = adv(c).done; ok(c.ask(who(1), { a: 'adv', op: 'pause', id })); c.go(60); expect(adv(c).done).toBe(n); ok(c.ask(who(1), { a: 'adv', op: 'resume', id })); expect(adv(c).to).toBe(end + 60);
    const e = cup(69); e.join(1, 'big'); e.go(DAY_STEPS - e.h.step - 5 * SPC); expect(no(e.ask(who(1), { a: 'adv', k: 'twap', side: 1, lots: 40, mins: 30 }))).toMatch(/Only [45] market minutes are left today/); ok(e.ask(who(1), { a: 'adv', k: 'twap', side: 1, lots: 40, mins: 4, worst: L(e) - 60 })); e.go(DAY_STEPS - e.h.step); expect(e.h.open).toBe(false); expect(adv(e).st).toBe('off'); expect(e.A(1).note!.text).toMatch(/^TWAP stopped with \d+ of 40 lots done\. The market closed\.$/); expect(inBook(e)).toBe(0);
  });
});

describe('ordinary orders in the panel', () => {
  it('a market order with a worst price: pauses beyond it, goes on when the price is back, never pays more', () => {
    const c = cup(70); c.join(1, 'big'); quiet(c); const w = c.h.E.bestAsk()! - 3; expect(ok(c.ask(who(1), buy(FUT, 30, { worst: w })))).toMatch(/It waits: the price is beyond your worst price/); c.go(3); if (L(c) > w) expect(lots(c)).toBe(0); push(c, w - 4); for (let i = 0; i < 40 && c.A(1).orders.length; i++) c.beat(); expect(lots(c)).toBe(30); expect(c.A(1).pos.FUT.avg).toBeLessThanOrEqual(w);
    const d = cup(71); d.join(1, 'big'); const i = ce(d), q = d.h.P.option(i); ok(d.ask(who(1), buy(i, 5, { worst: q.ask - 4 }))); expect(d.A(1).pos[key(i)]).toBeUndefined(); push(d, L(d) - 25); d.go(3); expect(d.A(1).pos[key(i)].avg).toBeLessThanOrEqual(q.ask - 4);
  });
  it('pause, go on, change lots and price; an order that is filling can be paused too', () => {
    const c = cup(72); c.join(1, 'big'); quiet(c); const p = L(c) - 20; ok(c.ask(who(1), { a: 'order', o: { inst: FUT, side: 1, lots: 10, type: 'LMT', px: p } })); const id = c.A(1).orders[0].id; ok(c.ask(who(1), { a: 'ord', op: 'pause', id })); expect(inBook(c)).toBe(0); push(c, p - 3); expect(lots(c)).toBe(0); push(c, p + 6); ok(c.ask(who(1), { a: 'ord', op: 'resume', id })); expect(inBook(c)).toBe(10); ok(c.ask(who(1), { a: 'ord', op: 'edit', id, price: p - 4, lots: 14 })); expect(mine(c).map(o => [o.p, o.q])).toEqual([[p - 4, 14]]); push(c, p - 6); expect(lots(c)).toBe(14);
    c.ask(who(1), buy(FUT, 480)); const o = c.A(1).orders.find(taking)!; ok(c.ask(who(1), { a: 'ord', op: 'pause', id: o.id })); const have = lots(c); c.go(4); expect(lots(c)).toBe(have); ok(c.ask(who(1), { a: 'ord', op: 'edit', id: o.id, lots: have - 14 + 20 })); ok(c.ask(who(1), { a: 'ord', op: 'resume', id: o.id })); c.go(20); expect(lots(c)).toBe(have + 20); expect(c.A(1).orders).toHaveLength(0);
  });
  it('cancel all buys, all sells, everything: targets and stops of open positions stay', () => {
    const c = cup(73); c.join(1, 'hedge'); quiet(c); const S = L(c); c.ask(who(1), buy(FUT, 50, { tgt: S + 300, sl: S - 300 })); c.go(3); const lim = (side: 1 | -1, d: number) => ok(c.ask(who(1), { a: 'order', o: { inst: FUT, side, lots: 5, type: 'LMT', px: S - side * d } })); lim(1, 30); lim(1, 35); lim(-1, 40); ok(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: 60, show: 10, px: S - 25 })); ok(c.ask(who(1), { a: 'adv', k: 'lad', side: -1, lots: 40, p1: S + 50, p2: S + 80, n: 4 }));
    expect(ok(c.ask(who(1), { a: 'cancelAll', side: 1 }))).toBe('3 orders cancelled. Targets and stops of open positions stay.'); expect(mine(c).every(o => o.s < 0)).toBe(true); expect(ok(c.ask(who(1), { a: 'cancelAll' }))).toMatch(/^2 orders cancelled/); expect(c.A(1).orders.map(o => [o.type, o.lots])).toEqual(expect.arrayContaining([['LMT', 50], ['SL', 50]])); expect(c.A(1).orders).toHaveLength(2); expect(no(c.ask(who(1), { a: 'cancelAll' }))).toBe('No order is waiting.');
  });
  it('reverse: long 40 becomes short 40 with one press; the old target and stop are gone', () => {
    const c = cup(74); c.join(1, 'big'); const S = L(c); c.ask(who(1), buy(FUT, 40, { tgt: S + 300, sl: S - 300 })); c.go(3); ok(c.ask(who(1), { a: 'reverse' })); c.go(8); expect(lots(c)).toBe(-40); expect(c.A(1).orders).toHaveLength(0); expect(c.A(1).closed[0].lots).toBe(40); expect(Math.abs(c.h.leak())).toBeLessThan(0.01);
  });
  it('a trailing stop follows the best price and never goes back; it closes the position; by hand it gets a new distance; also for a PE', () => {
    const c = cup(75); c.join(1, 'big'); quiet(c); const S = L(c); c.ask(who(1), buy(FUT, 20)); c.go(1); ok(c.ask(who(1), { a: 'trail', key: 'FUT', dist: 25 })); const sl = () => c.A(1).orders.find(o => o.type === 'SL')!, first = sl().trig!; push(c, S + 40); const up = sl().trig!; expect(up).toBeGreaterThan(first + 25); expect(up).toBe(sl().trail!.top - 25); push(c, S + 25); expect(sl().trig).toBe(up); ok(c.ask(who(1), { a: 'exits', key: 'FUT', sl: { v: L(c) - 8 } })); expect(sl().trail!.d).toBe(8); push(c, L(c) + 12); expect(sl().trig).toBe(sl().trail!.top - 8); push(c, sl().trig! - 3); c.go(2); expect(c.A(1).pos.FUT).toBeUndefined(); expect(c.A(1).closed[0].exitWhy).toMatch(/Stop-loss/);
    const d = cup(76); d.join(1, 'big'); quiet(d); const i = ce(d, undefined, 'PE'); ok(d.ask(who(1), buy(i, 5))); ok(d.ask(who(1), { a: 'trail', key: key(i), dist: 20 })); const u = () => d.A(1).orders.find(o => o.type === 'ULX')!; expect(u().lvl! > L(d)).toBe(true); push(d, L(d) - 40); const low = u().lvl!; expect(low).toBe(u().trail!.top + 20); expect(ok(d.ask(who(1), { a: 'trail', key: key(i), dist: null }))).toMatch(/stays where it is/); push(d, L(d) - 20); expect(u().lvl).toBe(low);
  });
  it('an exit iceberg beside a target and a stop: together they never close more than is held; the full exit stops it', () => {
    const c = cup(77); c.join(1, 'big'); quiet(c); const S = L(c); c.ask(who(1), buy(FUT, 90, { tgt: S + 90, sl: S - 90 })); c.go(3); ok(c.ask(who(1), { a: 'adv', k: 'ice', side: -1, exit: true, lots: 90, show: 15, px: S + 14 })); expect(no(c.ask(who(1), { a: 'exits', key: 'FUT', tp: { v: S + 60 } }))).toMatch(/already covers all lots/); push(c, S + 15); expect(adv(c).done).toBeGreaterThan(0); expect(lots(c)).toBe(90 - adv(c).done); c.ask(who(1), { a: 'exit', key: 'FUT', lots: 20 }); c.go(2); expect(adv(c).lots - adv(c).done).toBeLessThanOrEqual(lots(c)); c.ask(who(1), { a: 'exit', key: 'FUT' }); c.go(3); expect(c.A(1).pos.FUT).toBeUndefined(); expect(['on', 'paused']).not.toContain(adv(c).st); expect(inBook(c)).toBe(0); c.go(200); expect(c.A(1).pos.FUT).toBeUndefined();
  });
});

describe('who may', () => {
  it('a retail trader: every advanced request sent to the server is refused and nothing happens; every role may', () => {
    const c = cup(78); c.join(1); c.ask(who(1), buy(FUT, 1)); const S = L(c), was = JSON.stringify([c.A(1), mine(c)]);
    for (const m of [{ a: 'adv', k: 'ice', side: 1, lots: 10, show: 2, px: S - 9 }, { a: 'adv', k: 'lad', side: 1, lots: 10, p1: S - 5, p2: S - 30, n: 5 }, { a: 'adv', k: 'twap', side: 1, lots: 10, mins: 5 }, { a: 'adv', k: 'vwap', side: 1, lots: 10, mins: 5 }, { a: 'trail', key: 'FUT', dist: 10 }, { a: 'reverse' }, { a: 'cancelAll' }, { a: 'ord', op: 'pause', id: 1 }, { a: 'adv', op: 'cancel', id: 1 }, { a: 'tool', t: 'iceberg', side: 1, lots: 10, show: 2, px: S - 9 }, { a: 'tool', t: 'quotes', gap: 1, size: 1, levels: 1, max: 5 }]) expect(no(c.ask(who(1), m)), JSON.stringify(m)).toMatch(/A Retail trader does not have (advanced orders|this tool)/);
    expect(no(c.ask(who(1), buy(FUT, 1, { worst: S - 5 })))).toMatch(/does not have advanced orders/); expect(JSON.stringify([c.A(1), mine(c)])).toBe(was); expect(JSON.stringify(c.h.view(who(1), { G: -2, ver: -1, fn: 0, bn: -1, mk: 4 }, c.now))).not.toMatch(/"adv"/);
    for (const [n, r] of ROLE_LIST.entries()) if (r !== 'retail') { c.join(n + 3, r); ok(c.ask(who(n + 3), { a: 'adv', k: 'ice', side: 1, lots: 10, show: 2, px: S - 30 })); }
  });
  it('within the limits of the role: lots and money of everything that waits count together', () => {
    const most = R.vol.maxLots!, n = most * 0.6, full = new RegExp(`at most ${most} lots|Not enough margin`), c = cup(79); c.join(1, 'vol'); const S = L(c); expect(no(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: most * 1.5, show: 10, px: S - 20 }))).toMatch(full); ok(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: n, show: 10, px: S - 20 })); expect(no(c.ask(who(1), { a: 'adv', k: 'lad', side: 1, lots: n, p1: S - 25, p2: S - 60, n: 6 }))).toMatch(full); expect(no(c.ask(who(1), { a: 'adv', k: 'twap', side: 1, lots: n, mins: 2 }))).toBeTruthy(); expect(c.A(1).adv!.filter(x => x.st === 'on')).toHaveLength(1);
  });
  it('the Master takes the role back: the panel and its orders go, positions stay and can only be closed, then the Retail account starts', () => {
    const c = cup(80); c.join(1, 'hedge'); quiet(c); const S = L(c); c.ask(who(1), buy(FUT, 50, { sl: S - 200 })); c.go(3); ok(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: 60, show: 10, px: S - 25 })); ok(c.ask(who(1), { a: 'adv', k: 'lad', side: 1, lots: 40, p1: S - 50, p2: S - 80, n: 4 }));
    expect(ok(c.ask(boss, { a: 'assign', uid: 'u1', role: 'retail' }))).toMatch(/has no role any more\. Open positions stay/); expect(lots(c)).toBe(50); expect(inBook(c)).toBe(0); expect(c.A(1).adv!.every(x => x.st === 'off')).toBe(true); expect(c.A(1).orders.map(o => o.type)).toEqual(['SL']); const v = c.h.view(who(1), { G: -2, ver: -1, fn: 0, bn: -1, mk: 4 }, c.now) as any; expect(v.acct.role).toBe('retail'); expect(v.acct.adv).toBeUndefined(); expect(c.h.hello(who(1))!.me!.role).toBe('retail');
    expect(no(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: 60, show: 10, px: S - 25 }))).toMatch(/took your role back/); expect(no(c.ask(who(1), buy(FUT, 1)))).toMatch(/took your role back/); expect(no(c.ask(who(1), buy(ce(c), 1)))).toMatch(/took your role back/); c.go(20); expect(lots(c)).toBe(50); ok(c.ask(who(1), sell(FUT, 20))); c.go(2); expect(lots(c)).toBe(30); expect(c.A(1).role).toBe('hedge'); ok(c.ask(who(1), { a: 'exit', key: 'FUT' })); c.go(6);
    expect(c.A(1)).toMatchObject({ role: 'retail', cap: 500000 }); expect(c.A(1).wind).toBeUndefined(); expect(c.h.money(c.A(1)).equity).toBeCloseTo(500000, 1); expect(c.A(1).note!.text).toMatch(/You are a Retail trader with ₹5,00,000 now/); ok(c.ask(who(1), buy(ce(c), 1))); expect(Math.abs(c.h.leak())).toBeLessThan(0.01);
    const d = cup(81); d.join(1, 'hedge'); expect(ok(d.ask(boss, { a: 'assign', uid: 'u1', role: 'retail' }))).toMatch(/is a Retail trader with ₹5,00,000/); expect(d.A(1).role).toBe('retail');
  });
  it('a server that restarts in the middle goes on with every advanced order exactly as if nothing had happened', () => {
    const c = cup(82); c.join(1, 'hedge'); c.join(2, 'big'); const S = L(c); ok(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: 80, show: 12, px: S - 6, vary: true })); ok(c.ask(who(1), { a: 'adv', k: 'lad', side: -1, lots: 50, p1: S + 6, p2: S + 40, n: 8 })); ok(c.ask(who(2), { a: 'adv', k: 'vwap', side: 1, lots: 60, mins: 15 })); ok(c.ask(who(2), buy(FUT, 5))); ok(c.ask(who(2), { a: 'trail', key: 'FUT', dist: 15 }));
    const twin = new ArenaHost(c.h.dump()); let t = c.now; for (let i = 0; i < 400; i++) { t += 3000; c.h.tick(t); twin.tick(t); if (i % 37 === 0) Object.assign(twin, new ArenaHost(twin.dump())); } expect(JSON.stringify(twin.dump())).toBe(JSON.stringify(c.h.dump()));
  });
});
