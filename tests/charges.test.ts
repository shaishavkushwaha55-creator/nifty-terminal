// Charges (0.41.0, document 5, section 4): the user's two examples, brokerage once per order, who pays, and rates that the Master sets.
import { describe, expect, it } from 'vitest';
import { FEE_NAMES, NSE_RATES, brokerage, fillFees, futuresCharges, readRates, roundTripCharges, sameRates, sumFees, type ChargeRates } from '../src/core/calc/charges';
import { SimSource } from '../src/core/data/SimSource';
import { freeCash } from '../src/core/sim/paper';
import { openPnl } from '../src/core/calc/pnl';
import { ArenaHost } from '../src/core/arena/host';
import { FUT, boss, buy, ce, cup, futCh, leg, optCh, sell, who } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const r2 = (x: number) => Math.round(x * 100) / 100, me = who(1);
describe('the numbers of the document', () => {
  it('futures: 1 lot bought at 25,500 and sold at 25,550: charges about ₹986, net about ₹2,264', () => {
    const c = futuresCharges(25500, 25550, 65); expect(Math.round(c.total)).toBe(986); expect(Math.round(50 * 65 - c.total)).toBe(2264); expect([c.brokerage, c.stt, r2(c.exchange), r2(c.sebi), r2(c.stamp), r2(c.gst)]).toEqual([40, 830, 60.72, 3.32, 33.15, 18.73]);
  });
  it('options: 1 lot bought at ₹100 and sold at ₹110: charges about ₹64, net about ₹586', () => {
    const c = roundTripCharges(100, 110, 65); expect(Math.round(c.total)).toBe(64); expect(Math.round(10 * 65 - c.total)).toBe(586); expect([c.brokerage, c.stt, r2(c.exchange), r2(c.sebi), r2(c.stamp), r2(c.gst)]).toEqual([40, 11, 4.85, 0.01, 0.2, 8.08]);
  });
  it('each rate on its own side and its own value: STT only on the sale, stamp duty only on the purchase, GST only on brokerage + exchange + SEBI', () => {
    for (const [k, v] of [['FUT', 1_657_500], ['CE', 6_500]] as const) { const b = fillFees(k, 1, v), s = fillFees(k, -1, v), R = k === 'FUT' ? NSE_RATES.fut : NSE_RATES.opt; expect(b[1]).toBe(0); expect(s[4]).toBe(0); expect(s[1]).toBe(Math.round(v * R.stt)); expect(b[4]).toBeCloseTo(v * R.stamp, 8); for (const f of [b, s]) expect(f[5]).toBeCloseTo(0.18 * (f[0] + f[2] + f[3]), 8); }
    expect(brokerage(50_000, NSE_RATES.fut)).toBeCloseTo(15, 8); expect(brokerage(70_000, NSE_RATES.fut)).toBe(20); expect(brokerage(500, NSE_RATES.opt)).toBe(20);
  });
  it('one order in many parts costs exactly what it costs in one', () => {
    for (const k of ['FUT', 'CE']) for (const side of [1, -1]) for (const n of [1, 2, 7, 100, 333]) { const v = k === 'FUT' ? 24_000 * 65 : 100 * 65, all = fillFees(k, side, v * n); let sum = [0, 0, 0, 0, 0, 0], was = 0; for (let i = 0; i < n; i++) { sum = sum.map((x, j) => x + fillFees(k, side, v, was)[j]); was += v; } sum.forEach((x, j) => expect(x, FEE_NAMES[j]).toBeCloseTo(all[j], 5)); expect(sum[0]).toBe(20); }
  });
});

describe('SIM', () => {
  /** What is there in cash; since 0.65.0 the balance is less than that by the margin of what is open. */
  const cash = (s: SimSource) => Math.round(freeCash(s.mk.A));
  const live = () => { const s = new SimSource(777); s.setCapital(5_000_000); s.advance(20 * 375 + 20 * 60); return s; }, go = (s: SimSource, side: 1 | -1, lots: number) => expect(s.placeOrder({ instrument: { type: 'FUT' }, side, lots, type: 'MKT' }).ok).toBe(true);
  it('paid when the order fills; an open position is worth what is left after closing it; the closed trade has every part', () => {
    const s = live(), b0 = s.getBalance().available; go(s, 1, 2); const p = s.positionsDetailed()[0]; expect(p.paid).toBeCloseTo(leg('FUT', 1, p.avg, 130), 2); expect(b0 - cash(s)).toBe(Math.round(p.paid)); expect(cash(s) - s.getBalance().available).toBeGreaterThan(3e5); expect(openPnl(p, true)).toBeCloseTo(p.pnl - futCh(p.avg, p.ltp, 130), 1); expect(openPnl(p, false)).toBe(p.pnl);
    s.advance(40); s.exitPosition('FUT'); const c = s.closedTrades()[0]; expect(c.charges).toBeCloseTo(futCh(c.entry, c.exit, 130), 1); expect(c.fees).toHaveLength(6); expect(sumFees(c.fees!)).toBeCloseTo(c.charges!, 1); expect(c.fees![0]).toBe(40); expect(s.getBalance().available).toBe(Math.round(b0 + c.gross - c.charges!)); expect(s.orderHistory()[0].ch).toBeCloseTo(leg('FUT', -1, c.exit, 130), 1);
  });
  it('a part sold pays its share of the entry and its own order; turned round: the new position starts with its own part', () => {
    const s = live(); go(s, 1, 4); const e = s.positionsDetailed()[0].paid; go(s, -1, 1); const a = s.closedTrades()[0]; expect(a.charges).toBeCloseTo(e / 4 + leg('FUT', -1, a.exit, 65), 1); expect(s.positionsDetailed()[0].paid).toBeCloseTo(e * 3 / 4, 4);
    go(s, -1, 5); const x = s.closedTrades()[0], full = leg('FUT', -1, x.exit, 325); expect(x.charges).toBeCloseTo(e * 3 / 4 + full * 3 / 5, 1); const p = s.positionsDetailed()[0]; expect(p.qty).toBe(-130); expect(p.paid).toBeCloseTo(full * 2 / 5, 1);
  });
  it('a position from before 0.41.0: its entry is counted once, when it is closed', () => {
    const s = live(), b0 = s.getBalance().available; go(s, 1, 3); const snap: any = JSON.parse(JSON.stringify(s.paperSnapshot())), e = s.positionsDetailed()[0].paid; snap.state.ch -= e; delete snap.state.pos.FUT.fee; const t = live(); t.restorePaper(snap); expect(cash(t)).toBe(b0); expect(t.positionsDetailed()[0].paid).toBeCloseTo(e, 2);
    go(t, -1, 1); go(t, -1, 2); const all = t.closedTrades(); expect(all.reduce((n, c) => n + c.charges!, 0)).toBeCloseTo(e + leg('FUT', -1, all[1].exit, 65) + leg('FUT', -1, all[0].exit, 130), 1); expect(t.getBalance().available).toBe(Math.round(b0 + all.reduce((n, c) => n + c.gross - c.charges!, 0)));
  });
});

describe('a competition', () => {
  const flat = (c: ReturnType<typeof cup>) => { for (let i = 0; i < 1500 && c.A(1).pos.FUT?.q; i++) c.go(5); }, paid = (c: ReturnType<typeof cup>) => c.A(1).closed.reduce((n, x) => n + x.charges, 0), right = (c: ReturnType<typeof cup>) => { const L = c.A(1).closed, q = L.reduce((n, x) => n + x.qty, 0); return futCh(L.reduce((n, x) => n + x.entry * x.qty, 0) / q, L.reduce((n, x) => n + x.exit * x.qty, 0) / q, q); };
  it('a 100-lot order that fills in many parts pays ₹20 brokerage, once', () => {
    const c = cup(5); c.join(1, 'hedge'); c.go(60); c.ask(me, buy(FUT, 100)); c.go(100); const p = c.A(1).pos.FUT; expect(p.q).toBe(6500); expect(p.fee![0]).toBe(20);
    c.ask(me, sell(FUT, 100, { type: 'LMT', px: Math.round(c.h.E.d.last) + 6 })); flat(c); const x = c.A(1).closed[0], line = c.A(1).trades[0]; expect(line.fills!.length).toBeGreaterThan(3); expect(x.fees![0]).toBeCloseTo(40, 6); expect(paid(c)).toBeCloseTo(right(c), 0); expect(line.ch).toBeCloseTo(leg('FUT', -1, x.exit, 6500), 0); expect(c.h.leak()).toBeCloseTo(0, 4);
  });
  it('so does an order over time, an iceberg, and an exit at market; a ladder pays for each of its orders', () => {
    const close = (m: (c: ReturnType<typeof cup>) => any) => { const c = cup(5); c.join(1, 'hedge'); c.go(60); c.ask(me, buy(FUT, 300)); c.go(100); expect(c.ask(me, m(c)).ok).toBe(true); flat(c); expect(c.A(1).pos.FUT).toBeUndefined(); expect(c.h.leak()).toBeCloseTo(0, 3); return [Math.round(c.A(1).closed.reduce((n, x) => n + x.fees![0], 0) * 100) / 100, Math.abs(paid(c) - right(c))]; };
    for (const m of [() => ({ a: 'adv', k: 'twap', side: -1, lots: 300, mins: 20, exit: true }), (c: any) => ({ a: 'adv', k: 'ice', side: -1, lots: 300, px: Math.round(c.h.E.d.last) + 1, show: 10, exit: true }), () => ({ a: 'exit', key: 'FUT' })]) { const [b, off] = close(m as any); expect(b).toBe(40); expect(off).toBeLessThan(3); }
    expect(close((c: any) => ({ a: 'adv', k: 'lad', side: -1, lots: 300, p1: Math.round(c.h.E.d.last) + 1, p2: Math.round(c.h.E.d.last) + 10, n: 10, exit: true }))[0]).toBe(20 + 10 * 20);
  });
  it('options too; an order beside another one never shares its brokerage', () => {
    const c = cup(4); c.join(1, 'big'); c.go(60); const i = ce(c); c.ask(me, buy(i, 300)); c.go(120); c.ask(me, sell(i, 100)); c.ask(me, sell(i, 200)); c.go(200); const L = c.A(1).closed; expect(L.reduce((n, x) => n + x.qty, 0)).toBe(300 * 65); expect(L.reduce((n, x) => n + x.fees![0], 0)).toBeCloseTo(60, 6); expect(c.h.leak()).toBeCloseTo(0, 3);
  });
  it('one lot in and out is what the document says, and equity counts the entry from the start', () => {
    const c = cup(1); c.join(1); const i = ce(c); c.ask(me, buy(i, 1)); const p = Object.values(c.A(1).pos)[0]; expect(500000 - c.h.money(c.A(1)).cash).toBeCloseTo(p.avg * 65 + leg('OPT', 1, p.avg, 65), 1); c.go(30); c.ask(me, sell(i, 1)); const x = c.A(1).closed[0]; expect(x.charges).toBeCloseTo(optCh(x.entry, x.exit, 65), 1);
  });
  it('bots pay nothing; the exchange gets exactly what the players pay', () => {
    const c = cup(2); c.join(1); c.join(2, 'hedge'); c.go(200); expect(c.h.s.fees).toBe(0); c.ask(me, buy(FUT, 1)); c.ask(who(2), sell(FUT, 60)); c.go(60); expect(c.h.s.fees).toBeCloseTo(c.A(1).ch + c.A(2).ch, 6); expect(c.h.leak()).toBeCloseTo(0, 4);
  });
  it('the Master changes every rate, switches charges off and back on; players are told; only the Master may', () => {
    const c = cup(3); c.join(1); const mine: ChargeRates = JSON.parse(JSON.stringify(NSE_RATES)); mine.opt.flat = 10; mine.opt.stt = 0.001; expect((c.ask(me, { a: 'conf', rates: mine }) as any).ok).toBe(false); expect(c.ask(boss, { a: 'conf', rates: mine }).ok).toBe(true); expect(c.h.s.conf.rates).toEqual(mine); expect(c.h.s.feed.at(-1)!.text).toMatch(/changed the charges/);
    const i = ce(c); c.ask(me, buy(i, 1)); c.ask(me, sell(i, 1)); const a = c.A(1).closed[0]; expect(a.fees![0]).toBe(20); expect(a.fees![1]).toBe(Math.round(a.exit * 65 * 0.001));
    expect(c.ask(boss, { a: 'conf', rates: { ...mine, off: true } }).ok).toBe(true); expect(c.h.s.feed.at(-1)!.text).toMatch(/switched charges off/); const f0 = c.h.s.fees; c.ask(me, buy(i, 1)); c.ask(me, sell(i, 1)); expect(c.A(1).closed[0].charges).toBe(0); expect(c.h.s.fees).toBe(f0);
    expect(c.ask(boss, { a: 'conf', rates: null }).ok).toBe(true); expect(c.h.s.conf.rates).toBeUndefined(); expect(c.h.s.feed.at(-1)!.text).toMatch(/on again/); c.ask(me, buy(i, 1)); c.ask(me, sell(i, 1)); expect(c.A(1).closed[0].fees![0]).toBe(40);
    for (const bad of [{ fut: mine.fut }, { ...mine, fut: { ...mine.fut, stt: -1 } }, { ...mine, opt: { ...mine.opt, gst: 5 } }, { ...mine, opt: { ...mine.opt, flat: '20' } }, 'x', 7]) expect(c.ask(boss, { a: 'conf', rates: bad }).ok).toBe(false);
  });
  it('a competition that runs since before 0.41.0 goes on: open positions pay their entry when they are closed, not twice', () => {
    const c = cup(6); c.join(1); c.ask(me, buy(FUT, 2)); const e = c.A(1).ch, old: any = c.h.dump(); old.accts.u1.ch = 0; old.fees -= e; delete old.accts.u1.pos.FUT.fee; delete old.accts.u1.brk;
    c.h = new ArenaHost(old); expect(c.h.leak()).toBeCloseTo(0, 4); expect(c.A(1).ch).toBe(0); c.ask(me, sell(FUT, 1)); c.ask(me, sell(FUT, 1)); const L = c.A(1).closed; expect(L.reduce((n, x) => n + x.fees![0], 0)).toBeCloseTo(60, 6); expect(c.A(1).ch).toBeCloseTo(L.reduce((n, x) => n + x.charges, 0), 1); expect(c.h.leak()).toBeCloseTo(0, 4);
  });
});

describe('rates from a screen', () => {
  it('are read and compared', () => { expect(readRates(JSON.parse(JSON.stringify(NSE_RATES)))).toEqual(NSE_RATES); expect(sameRates(NSE_RATES, { ...NSE_RATES, off: true })).toBe(false); expect(readRates(null)).toBeNull(); });
});
