// The market of a file and a replay in it (0.59.0): days of other lengths, day candles of all years beside the minutes of some months, option prices of that time, orders, and places in
// time that stay the same when the file grows.
import { afterEach, describe, expect, it } from 'vitest';
import { makePast, type PastMarket } from '../src/core/past/market';
import { sliceCols, unpacked, type Cols } from '../src/core/past/pack';
import { PLANS, isoOf, noOf, type PlanId } from '../src/core/past/plan';
import { PastReplay, PastSource } from '../src/core/past/source';
import { dayPart, makeSet, type PastSet } from '../src/core/past/sets';
import { makeReplay } from '../src/core/sim/replay';
import { vixLike } from './vixCheck';
import type { Drawing } from '../src/chart/drawings';
import { madeCols } from './pastData';
import { HOME_ZONE, showZone } from '../src/core/time';

afterEach(() => showZone(HOME_ZONE));

/* eslint-disable @typescript-eslint/no-explicit-any */
async function market(plan: PlanId, x: Cols, quarters?: string[], more: { lot?: number } = {}): Promise<{ mk: PastMarket; set: PastSet; part: (k: string) => Promise<Cols> }> {
  const id = PLANS[plan].market, m = await makeSet(id, x, { now: 1, rev: 'test', step: 1 }), part = async (k: string) => unpacked(m.parts.get(k)!), mk = makePast({ plan: PLANS[plan], days: await part(dayPart(plan)), per: m.set.per, odd: m.set.odd, ...more });
  mk.put(await Promise.all((quarters ?? m.set.parts.map(p => p.k)).map(part))); return { mk, set: m.set, part };
}
const T = (iso: string) => Date.parse(iso + ':00+05:30');

describe('its days', () => {
  it('have the hours that they had, and the calendar goes on after the file', async () => {
    const { mk } = await market('nifty', madeCols('nifty', '2009-12-28', '2010-01-08')); const d = mk.dayOn('2009-12-30')!, e = mk.dayOn('2010-01-05')!; expect([mk.lenOf(d), mk.lenOf(e)]).toEqual([335, 390]); expect([mk.clock(d * mk.DAY), mk.clock(e * mk.DAY)]).toEqual(['09:55', '09:00']); expect(mk.clock(d * mk.DAY + 334, 60)).toBe('15:30');
    for (const g of [d * mk.DAY, d * mk.DAY + 100, e * mk.DAY + 389]) expect(mk.gAt(mk.utc(g))).toBe(g); expect(mk.gAt(mk.utc(d * mk.DAY + 334) + 3_600_000)).toBe((d + 1) * mk.DAY); expect(mk.before(e * mk.DAY)).toBe((e - 1) * mk.DAY + mk.lenOf(e - 1) - 1);
    expect((await market('nifty', madeCols('nifty', '2026-01-05', '2026-01-20'))).mk.dayOn('2026-01-26')).toBeNull(); const f = mk.dayOn('2010-02-10')!; expect(f).toBeGreaterThan(e); expect(mk.keys[f]).toBe('2010-02-10'); expect(mk.stampAt(mk.minuteFrom('2010-01-05', '10:35'))).toBe("05 Jan '10 10:35");
  });
  it('NAS100 around the clock, and the hours of the exchange alone', async () => {
    const x = madeCols('nas100', '2024-07-01', '2024-07-12', { start: 19_000 }), a = (await market('nas100', x)).mk, b = (await market('nas100us', x)).mk; showZone('America/New_York');
    const d = a.dayOn('2024-07-08')!; expect([a.clock(d * a.DAY), a.date(d * a.DAY), a.lenOf(d)]).toEqual(['18:00', "07 Jul '24", 1380]); const u = b.dayOn('2024-07-08')!; expect([b.clock(u * b.DAY), b.lenOf(u), b.lenOf(b.dayOn('2024-07-03')!)]).toEqual(['09:30', 390, 210]); expect(b.dayOn('2024-07-04')).toBeNull();
    // the same prices at the same moment
    const g = b.minuteFrom('2024-07-09', '11:11'), h = a.minuteFrom('2024-07-09', '11:11'); expect(b.utc(g)).toBe(a.utc(h)); expect(b.M[b.idxOfG(g)].c).toBe(a.M[a.idxOfG(h)].c);
  });
});

describe('its candles', () => {
  it('days, weeks and months are there for all years, minutes for the months that were brought', async () => {
    const x = madeCols('nifty', '2023-11-01', '2024-09-30'), all = await market('nifty', x), some = await market('nifty', x, ['2024Q2']); for (const tf of ['D', 'W', 'M']) { const a = all.mk.bars(tf), b = some.mk.bars(tf); expect(b.n).toBe(a.n); expect(b.bars.map(k => [k.g, k.o, k.h, k.l, k.c])).toEqual(a.bars.map(k => [k.g, k.o, k.h, k.l, k.c])); }
    const D = some.mk.bars('D').bars, f = D.findIndex(b => b.i0 != null); expect(isoOf(some.mk.dayNo(D[f].d))).toBe('2024-04-01'); const five = some.mk.bars(5).bars, one = some.mk.M; for (const b of [five[0], five[777], five[five.length - 1]]) { const l = one.slice(b.i0, b.i1! + 1); expect([b.o, b.h, b.l, b.c]).toEqual([l[0].o, Math.max(...l.map(k => k.h)), Math.min(...l.map(k => k.l)), l[l.length - 1].c]); }
    const day = D[f + 3], l = one.slice(day.i0, day.i1! + 1); expect([day.o, day.h, day.l, day.c]).toEqual([l[0].o, Math.max(...l.map(k => k.h)), Math.min(...l.map(k => k.l)), l[l.length - 1].c]);
    // more months: in front, behind, and all of it changed at once
    some.mk.put([await some.part('2024Q1')]); expect(isoOf(some.mk.dayNo(some.mk.M[0].d))).toBe('2024-01-01'); some.mk.put([await some.part('2024Q3')], some.mk.dayFrom(noOf('2024-04-01'))); expect([some.mk.M[0].d, some.mk.M.length]).toEqual([some.mk.dayOn('2024-04-01'), all.mk.M.filter(b => b.d >= some.mk.dayOn('2024-04-01')!).length]); expect(some.mk.M.every((b, i, m) => !i || b.g > m[i - 1].g)).toBe(true);
  });
  it('a replay never knows a day that is later than its own', async () => {
    const x = madeCols('nifty', '2024-01-01', '2024-12-20'), { mk } = await market('nifty', x, ['2024Q2', '2024Q3']), R = makeReplay(mk as never, { capital: 5e5 }), g = mk.minuteFrom('2024-08-14', '11:07'); R.seek(mk.idxOfG(g - 1)); for (const tf of ['D', 'W', 'M', 60, 5, 1]) { const b = R.bars(tf), z = b.bars[b.n - 1]; expect([tf, z.c]).toEqual([tf, R.spot()]); expect(z.g).toBeLessThanOrEqual(g); }
    const d = mk.dayOn('2024-08-14')!, today = R.bars('D').bars[R.bars('D').n - 1], l = mk.M.filter(b => b.d === d && b.g < g); expect([today.o, today.h, today.l, today.c]).toEqual([l[0].o, Math.max(...l.map(k => k.h)), Math.min(...l.map(k => k.l)), l[l.length - 1].c]); expect(R.bars('D').n).toBe(d + 1); expect(R.prevClose()).toBe(mk.bars('D').bars[d - 1].c);
  });
  it('a missing minute is missing, and a day ends with the last one it has', async () => {
    const x = madeCols('nifty', '2024-08-01', '2024-08-30', { skip: (d, m) => (d === noOf('2024-08-08') && m > 370) || (d === noOf('2024-08-07') && m === 60) }), { mk } = await market('nifty', x), d = mk.dayOn('2024-08-07')!; expect(mk.M.some(b => b.g === d * mk.DAY + 60)).toBe(false);
    const R = new PastReplay(new PastSource(mk), 5e5), e = mk.dayOn('2024-08-08')!, i = mk.idxOfG(e * mk.DAY + 200); R.seek(i); const ex = R.rm.expiries()[0]; expect(mk.keys[ex.d]).toBe('2024-08-08'); const K = Math.round(R.rm.spot() / 50) * 50; expect(R.placeOrder({ instrument: { type: 'CE', strike: K - 200, expiry: ex.d }, side: 1, lots: 1, type: 'MKT' }).ok).toBe(true); R.goForward(mk.idxOfG(e * mk.DAY + 370)); expect(R.getPositions()).toHaveLength(0); expect(R.closedTrades()[0].exitWhy).toContain('xpir');      // the file ends at 15:26 that day: it settles there
  });
});

describe('NIFTY’s options of that time', () => {
  it('have the expiries of that time, and cost more when the market is nervous', async () => {
    const calm = madeCols('nifty', '2018-10-01', '2018-12-31'), { mk } = await market('nifty', calm), R = makeReplay(mk as never, { capital: 5e5 }); R.seek(mk.idxOfG(mk.minuteFrom('2018-12-04', '11:00') - 1)); expect(R.expiries().map(e => e.label)).toEqual(['27 Dec (M)', '31 Jan (M)', '28 Feb (M)']); const q = R.quote({ type: 'CE', K: Math.round(R.spot() / 50) * 50, exp: R.expiries()[0].d } as never); expect(q.ask).toBeGreaterThan(q.bid); expect(q.ltp).toBeGreaterThan(20);
    const wild = { ...calm, h: calm.h.slice(), l: calm.l.slice() }; for (let i = 0; i < wild.n; i += 40) { wild.h[i] = Math.round(wild.h[i] * 1.012 / 5) * 5; wild.l[i] = Math.round(wild.l[i] * 0.988 / 5) * 5; } const W = makeReplay((await market('nifty', wild)).mk as never, { capital: 5e5 }); W.seek(R.curIdx()); expect(W.spot()).toBe(R.spot()); expect(W.ivAtm()).toBeGreaterThan(R.ivAtm() * 1.3);
    const { mk: m26 } = await market('nifty', madeCols('nifty', '2026-02-02', '2026-04-10')), Q = makeReplay(m26 as never, { capital: 5e5 }); Q.seek(m26.idxOfG(m26.minuteFrom('2026-03-10', '15:29') - 1)); expect(Q.expiries()[0].label).toBe('10 Mar (W)'); Q.seek(Q.curIdx() + 1); expect(Q.expiries()[0].label).toBe('17 Mar (W)');
  });
  it('nothing later than the moment is used', async () => {
    const x = madeCols('nifty', '2024-06-03', '2024-09-20'), { mk } = await market('nifty', x), R = makeReplay(mk as never, { capital: 5e5 }), i = mk.idxOfG(mk.minuteFrom('2024-08-13', '12:00') - 1), cut = await market('nifty', sliceCols(x, 0, [...x.t].indexOf(mk.utc(mk.M[i].g) / 60_000) + 1)), Q = makeReplay(cut.mk as never, { capital: 5e5 }); R.seek(i); expect(Q.curIdx()).toBe(i);
    expect(Q.ivAtm()).toBeCloseTo(R.ivAtm(), 10); const k = { type: 'PE', K: Math.round(R.spot() / 50) * 50, exp: R.expiries()[0].d } as never; expect(Q.quote(k)).toEqual(R.quote(k)); expect(vixLike(mk, 10)).toBeGreaterThan(5);
  });
  it('a short day ends at the end of a usual one', async () => { const { mk } = await market('nifty', madeCols('nifty', '2008-06-02', '2008-06-30')); const d = 5; expect([mk.modelMin(d, 0), mk.modelMin(d, 333), mk.modelMin(d, 334)]).toEqual([40, 373, 374]); });
});

describe('a replay with its practice account', () => {
  it('buys at the ask, sells at the bid, and target and stop work along the way of a minute', async () => {
    const { mk } = await market('nifty', madeCols('nifty', '2024-07-01', '2024-09-20')), src = new PastSource(mk); expect(src.placeOrder()).toMatchObject({ ok: false }); expect(src.chartFeed().label).toBe('NIFTY 50 BACKTEST'); const R = src && new PastReplay(src, 5e5), i = mk.idxOfG(mk.minuteFrom('2024-08-13', '10:15') - 1); R.seek(i); expect(R.lotSize).toBe(65); expect(R.getBalance().available).toBe(5e5); expect(R.patchMarket().note).toContain('worked out');
    const spot = R.rm.spot(), K = Math.round(spot / 50) * 50, e = R.expiryList()[1].d, c = { type: 'CE' as const, strike: K, expiry: e }, q = R.quote(c); const o = R.placeOrder({ instrument: c, side: 1, lots: 2, type: 'MKT', bracket: { niftyTarget: spot + 25, niftyStop: spot - 25 } }); expect(o).toMatchObject({ ok: true }); const p = R.positionsDetailed()[0]; expect([p.avg, p.qty, !!p.tp, !!p.sl]).toEqual([q.ask, 130, true, true]);
    while (R.getPositions().length && !R.atEnd) R.step('candle'); const t = R.closedTrades()[0]; expect(t.exitWhy).toMatch(/NIFTY|Nifty/); expect(Math.abs(Math.abs(t.spotOut! - t.spotIn!) - 25)).toBeLessThan(3); expect(t.openedAt).toBe("13 Aug '24 10:15"); expect(t.charges).toBeGreaterThan(20); expect(R.canBack()).toBe(false);
  });
  it('NAS100: lots, margin and money in $', async () => {
    const x = madeCols('nas100', '2024-06-03', '2024-07-12', { start: 19_000 }), { mk } = await market('nas100', x), R = new PastReplay(new PastSource(mk), 5e5); R.seek(mk.idxOfG(mk.gAt(T('2024-06-20T19:30')))); expect(R.fx).not.toBeNull(); expect(R.expiryList()).toEqual([]); expect(R.patchMarket().note).toBeUndefined(); const before = R.rm.spot(); expect(R.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 0.5, type: 'MKT' }).ok).toBe(true); R.goForward(R.rm.curIdx() + 30); const p = R.positionsDetailed()[0]; expect(p.lots).toBeCloseTo(0.5, 6); expect(p.usd!).toBeCloseTo((p.ltp - p.avg) * 0.5 * R.fx!.usd, 4); expect(Math.abs(p.avg - before)).toBeLessThan(2); expect(R.marginAccount()!.used).toBeGreaterThan(0);
  });
});

describe('places in time', () => {
  it('an older year in front changes no drawing, no replay and no contract', async () => {
    const x = madeCols('nifty', '2024-01-01', '2024-09-20'), a = (await market('nifty', sliceCols(x, [...x.t].findIndex(t => t >= noOf('2024-06-01') * 1440), x.n))).mk, b = (await market('nifty', x)).mk; expect(b.dayOn('2024-08-13')).toBeGreaterThan(a.dayOn('2024-08-13')!);
    const R = new PastReplay(new PastSource(a), 5e5); R.seek(a.idxOfG(a.minuteFrom('2024-08-13', '10:15') - 1)); const K = Math.round(R.rm.spot() / 50) * 50, e = R.expiryList()[0].d; R.placeOrder({ instrument: { type: 'CE', strike: K, expiry: e }, side: 1, lots: 1, type: 'MKT', bracket: { niftyStop: R.rm.spot() - 400 } }); R.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' }); R.step('minute'); R.rm.ticks(33); const s = R.save(), now = R.positionsDetailed().map(p => [p.name, p.avg, p.qty, Math.round(p.ltp / 5)]);
    const kept = JSON.parse(JSON.stringify({ g: a.kept.ms(s.g), k: s.k, lockG: a.kept.ms(s.lockG!), paper: a.kept.paper!.out(s.paper) })); expect(JSON.stringify(kept.paper)).toContain('2024-08-15'.slice(0, 7)); const Q = new PastReplay(new PastSource(b), 5e5); Q.load({ g: b.kept.g(kept.g), k: kept.k, lockG: b.kept.g(kept.lockG), paper: b.kept.paper!.in(kept.paper) });
    expect(Q.label()).toBe(R.label()); expect(Q.positionsDetailed().map(p => [p.name, p.avg, p.qty, Math.round(p.ltp / 5)])).toEqual(now);      // more years behind it, and the volatility of that day is a little another one expect(Q.openOrders()).toHaveLength(1); expect(b.utc(Q.rm.lockedAt()!)).toBe(a.utc(R.rm.lockedAt()!));
    const d = { id: 'x', kind: 'long', pts: [{ g: a.minuteFrom('2024-08-13', '10:15'), p: 1 }, { g: a.minuteFrom('2024-08-14', '10:15') + 0.5, p: 2 }, { g: a.minuteFrom('2024-08-13', '10:15'), p: 0 }], patch: { pid: 'P1', contract: { type: 'CE', K, exp: e, side: 'buy' }, pos: { key: `${e}|${K}|CE`, g0: a.minuteFrom('2024-08-13', '10:16') } } } as unknown as Drawing, D = b.kept.in(JSON.parse(JSON.stringify(a.kept.out(d)))); expect(b.keys[(D.patch!.contract as any).exp]).toBe(a.keys[e]); expect(D.pts.map(p => b.utc(Math.floor(p.g)))).toEqual(d.pts.map(p => a.utc(Math.floor(p.g)))); expect(D.patch!.pos!.key).toBe(`${b.dayOn(a.keys[e])}|${K}|CE`);
  });
});
