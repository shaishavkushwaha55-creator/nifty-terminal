// The real market on MAARG's chart (0.57.0): days, candles, live prices, and what the options' real premiums imply.
import { describe, expect, it } from 'vitest';
import { INDEX_DAY, SLOT, foMinutes, ivOf, makeReal, tradesOn } from '../src/core/real/market';
import { bsFull } from '../src/core/sim/pricing';
import { istTime, type Candle, type Contract, type Live } from '../src/core/broker/types';

/* eslint-disable @typescript-eslint/no-explicit-any */
const T = (s: string) => istTime(s.length === 10 ? s + ' 00:00:00' : s + ':00'), day = (d: string, o: number, h: number, l: number, c: number): Candle => ({ t: T(d), o, h, l, c, v: 0 });
/** Minutes of a day from one time on: each opens where the last one closed and goes up one point. */
const mins = (d: string, n: number, from = '09:15', p = 24_000, v = 0): Candle[] => Array.from({ length: n }, (_, i) => ({ t: T(d + ' ' + from) + i * 60_000, o: p + i, h: p + i + 2, l: p + i - 1, c: p + i + 1, v }));
const DAYS = [day('2026-12-21', 23_900, 24_050, 23_880, 24_010), day('2026-12-22', 24_010, 24_100, 23_950, 24_000), day('2026-12-23', 24_000, 24_120, 23_990, 24_080), day('2026-12-24', 24_080, 24_400, 24_000, 24_375)];
const CE = (exp: string, K: number, kind: 'CE' | 'PE' = 'CE'): Contract => ({ id: `${exp}${K}${kind}`, name: `N${K}${kind}`, kind, exp, K, lot: 65 }), STR = Array.from({ length: 41 }, (_, i) => 23_000 + i * 50);
const list = (...e: string[]): Contract[] => [{ id: 'I', name: 'NIFTY 50', kind: 'IDX', exp: null, K: 0, lot: 1 }, { id: 'F', name: 'NIFTY26DECFUT', kind: 'FUT', exp: '2026-12-29', K: 0, lot: 65 }, ...e.flatMap(x => STR.flatMap(K => [CE(x, K), CE(x, K, 'PE')]))];
const rig = (now: string, o: Partial<Parameters<typeof makeReal>[0]> = {}) => { const S = { t: T(now) }; return { S, mk: makeReal({ name: 'NIFTY 50', daily: DAYS, contracts: list('2026-12-29', '2027-01-05', '2027-01-12', '2027-01-19', '2027-01-25'), now: () => S.t, ...o }) }; };

describe('days', () => {
  it('are those that had candles, then the calendar of the exchange', () => {
    const { mk } = rig('2026-12-28 10:00'), i = mk.dayIndex('2026-12-24')!; expect(mk.keys.slice(0, 7)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30']); expect(mk.keys).toContain('2027-01-25'); expect(mk.keys).not.toContain('2027-01-26'); expect(tradesOn('2026-12-25')).toBe(false); expect(tradesOn('2026-12-27')).toBe(false); expect(i).toBe(3);
    expect(mk.DAY).toBe(SLOT); expect(mk.lenOf(0)).toBe(INDEX_DAY); expect(mk.utc(4 * SLOT)).toBe(T('2026-12-28 09:15')); expect(mk.gAt(T('2026-12-24 15:29'))).toBe(3 * SLOT + 374); expect(mk.gAt(T('2026-12-24 15:30'))).toBe(4 * SLOT); expect(mk.gAt(T('2026-12-26 12:00'))).toBe(4 * SLOT); expect(mk.before(4 * SLOT)).toBe(3 * SLOT + 374); expect(mk.clock(4 * SLOT + 5)).toBe('09:20'); expect(mk.dayOf(3 * SLOT)).toBe('2026-12-24');
    expect(mk.minuteAt('2026-12-24', '15:45')).toBe(3 * SLOT + 374); expect(mk.minuteAt('2026-12-24', '10:00')).toBe(3 * SLOT + 45);
  });
  it('a day on which something expires does trade, whatever the calendar says', () => { const { mk } = rig('2026-12-28 10:00', { contracts: list('2026-12-29', '2027-01-26') }); expect(mk.keys).toContain('2027-01-26'); });
  it('futures and options trade longer than the index since August and December 2026', () => { expect([foMinutes('2026-07-31'), foMinutes('2026-08-03'), foMinutes('2026-12-04'), foMinutes('2026-12-07')]).toEqual([375, 385, 385, 390]); });
  it('special sessions: an evening of its own, and a Saturday in two parts', () => {
    const D = [...DAYS.slice(0, 2), day('2026-12-26', 1, 1, 1, 1), day('2026-12-27', 1, 1, 1, 1)], { mk } = rig('2026-12-28 09:00', { daily: D }); mk.put([...mins('2026-12-26', 45), ...mins('2026-12-26', 60, '11:30'), ...mins('2026-12-27', 60, '18:15')]); const s = mk.dayIndex('2026-12-26')!, e = mk.dayIndex('2026-12-27')!;
    expect(mk.lenOf(s)).toBe(195); expect(mk.lenOf(e)).toBe(60); expect(mk.utc(e * SLOT)).toBe(T('2026-12-27 18:15')); expect(mk.bars(1).n).toBe(165); expect(mk.M[45].g).toBe(s * SLOT + 135); expect(mk.gAt(T('2026-12-27 19:15'))).toBe((e + 1) * SLOT);
  });
});

describe('candles', () => {
  it('older ones come later, and nothing is there twice', () => {
    const { mk } = rig('2026-12-28 10:00'); mk.put(mins('2026-12-24', 375)); expect(mk.spot()).toBe(24_375); expect(mk.now()).toMatchObject({ d: 3, m: 374 }); const five = mk.bars(5); expect(five.n).toBe(75); expect(five.bars[0]).toMatchObject({ g: 3 * SLOT, o: 24_000, h: 24_006, l: 23_999, c: 24_005, i0: 0, i1: 4 });
    mk.put(mins('2026-12-23', 375)); mk.put(mins('2026-12-24', 10)); expect(mk.bars(1).n).toBe(750); expect(mk.bars(5).n).toBe(150); expect(mk.bars(5).bars[75].g).toBe(3 * SLOT); expect(mk.M.every((b, i) => !i || b.g > mk.M[i - 1].g)).toBe(true); expect(mk.bars(60).bars.filter(b => b.d === 3).length).toBe(7); expect(mk.bars(5).bars[149]).toMatchObject({ i0: 745, i1: 749 });
  });
  it('days, weeks and months are the exchange’s own candles; the day in progress is made from its minutes', () => {
    const { mk } = rig('2026-12-28 10:00'); mk.put(mins('2026-12-24', 375, '09:15', 24_000, 6500)); expect(mk.bars('D').n).toBe(4); expect(mk.bars('D').bars[3]).toMatchObject({ o: 24_080, h: 24_400, c: 24_375 }); mk.tick(24_500, T('2026-12-28 09:15') + 1_000); mk.tick(24_450, T('2026-12-28 09:16') + 1_000);
    const d = mk.bars('D'); expect(d.n).toBe(5); expect(d.bars[4]).toMatchObject({ g: 4 * SLOT, o: 24_500, h: 24_500, l: 24_450, c: 24_450 }); const w = mk.bars('W'); expect(w.n).toBe(2); expect(w.bars[0]).toMatchObject({ o: 23_900, h: 24_400, l: 23_880, c: 24_375 }); expect(mk.bars('M').n).toBe(1); mk.tick(24_520, T('2026-12-28 09:17')); expect(mk.bars('D').bars[4].h).toBe(24_520); expect(mk.bars('M').bars[0].c).toBe(24_520);
  });
  it('the minute in progress is built from live prices, and the broker’s candle takes its place', () => {
    const { mk, S } = rig('2026-12-28 09:15'); mk.put(mins('2026-12-24', 375)); expect(mk.eng.step % 20).toBe(0); const at = (t: string, s: number) => T('2026-12-28 ' + t) + s * 1000;
    mk.tick(24_400, at('09:15', 2), undefined, 24_375); mk.tick(24_410, at('09:15', 20)); mk.tick(24_395, at('09:15', 40)); expect(mk.prevClose()).toBe(24_375); expect(mk.eng.step % 20).toBe(1); expect(mk.M[375]).toMatchObject({ g: 4 * SLOT, o: 24_400, h: 24_410, l: 24_395, c: 24_395 }); expect(mk.bars(5).bars[75]).toMatchObject({ h: 24_410, c: 24_395 });
    S.t = at('09:16', 5); mk.tick(24_397, at('09:16', 1)); mk.put([{ t: at('09:15', 0), o: 24_399, h: 24_415, l: 24_390, c: 24_396, v: 0 }, { t: at('09:16', 0), o: 24_396, h: 24_398, l: 24_396, c: 24_398, v: 0 }]);
    expect(mk.M[375]).toMatchObject({ o: 24_399, h: 24_415, l: 24_390, c: 24_396, hist: true }); expect(mk.M[376]).toMatchObject({ o: 24_396, h: 24_398, l: 24_396, c: 24_397 }); expect(mk.spot()).toBe(24_397); expect(mk.bars(5).bars[75]).toMatchObject({ o: 24_399, h: 24_415, l: 24_390, c: 24_397 }); expect(mk.bars(1).n).toBe(377);
  });
  it('a price from outside a session makes no candle', () => { const { mk } = rig('2026-12-26 12:00'); mk.put(mins('2026-12-24', 375)); mk.tick(24_371.5, T('2026-12-24 15:30') + 5_000, undefined, 24_080); expect(mk.bars(1).n).toBe(375); expect(mk.spot()).toBe(24_371.5); expect(mk.running).toBe(false); mk.tick(24_371.5, T('2026-12-26 12:00')); mk.tick(24_371.5, undefined); expect(mk.bars(1).n).toBe(375); mk.put(mins('2026-12-24', 375)); expect(mk.spot()).toBe(24_371.5); });
  it('the volume below the index is that of the futures', () => {
    const { mk } = rig('2026-12-28 09:15'); mk.putVolume(mins('2026-12-24', 375, '09:15', 1, 6500)); mk.put(mins('2026-12-24', 375)); expect(mk.M[0].v).toBe(100); expect(mk.bars('D').bars[3].v).toBe(37_500); expect(mk.vwapAt(1)).toBeCloseTo((24_000.667 + 24_001.667) / 2, 2); mk.put(mins('2026-12-23', 375)); expect(mk.M[0].v).toBe(0); mk.putVolume(mins('2026-12-23', 375, '09:15', 1, 650)); expect(mk.M[0].v).toBe(10);
    const at = (s: number) => T('2026-12-28 09:15') + s * 1000; mk.tick(24_400, at(1)); mk.tickVolume(65_000, at(1)); expect(mk.M[750].v).toBe(0); mk.tickVolume(78_000, at(3)); mk.tickVolume(78_000, at(4)); mk.tickVolume(84_500, at(5)); expect(mk.M[750].v).toBe(300); expect(mk.bars(5).bars[150].v).toBe(300);
  });
  it('a chart of the future has its own, longer day', () => { const { mk } = rig('2026-12-28 15:50', { fo: true }); mk.put(mins('2026-12-28', 390, '09:15', 24_000, 650)); expect(mk.lenOf(4)).toBe(390); expect(mk.lenOf(3)).toBe(390); expect(mk.bars(1).n).toBe(390); expect(mk.bars(15).n).toBe(26); expect(mk.M[389].v).toBe(10); });
});

describe('options', () => {
  /** A market whose options cost what one volatility and a forward 60 points above the index say. */
  const priced = (now: string, vol = 0.14, lead = 60) => {
    const r = rig(now), { mk } = r; mk.put(mins('2026-12-24', 375)); mk.tick(24_110, r.S.t, undefined, 24_375); const q: Live[] = []; for (const e of mk.expiries()) for (const K of mk.strikesOf(e.d)) for (const t of ['CE', 'PE'] as const) { const p = bsFull(24_110 + lead, K, mk.T(e.d), vol + (24_110 - K) / 1e5, t).p, c = mk.contractOf({ type: t, K, exp: e.d })!; q.push({ id: c.id, px: Math.round(p * 20) / 20, bid: Math.max(0.05, p - 0.05), ask: p + 0.05, v: 650_000, oi: 1_300_000 }); } mk.live(q); return r;
  };
  it('expiries, strikes and the chain are those that the exchange has', () => {
    const { mk, S } = priced('2026-12-28 10:00'); expect(mk.expiries().map(e => e.label)).toEqual(['29 Dec (M)', '05 Jan (W)', '12 Jan (W)', '19 Jan (W)', '25 Jan (M)']); const c = mk.chain(mk.expiries()[0].d, 6); expect(c.atm).toBe(24_100); expect(c.rows.map(r => r.K)).toEqual(Array.from({ length: 13 }, (_, i) => 23_800 + i * 50)); expect(c.rows[6].ce).toMatchObject({ v: 10_000, oi: 20_000 }); expect(mk.iname({ type: 'CE', K: 24_100, exp: mk.expiries()[0].d })).toBe('NIFTY 29 Dec 24100 CE');
    S.t = T('2026-12-29 15:31'); expect(mk.expiries()[0].label).toBe('05 Jan (W)');
  });
  it('the forward comes from calls and puts, volatility from the premium, and both give the premium back', () => {
    const { mk } = priced('2026-12-28 10:00'), e = mk.expiries()[1].d; expect(mk.lead(e)).toBeCloseTo(60, 1); for (const K of [23_600, 24_100, 24_600]) expect(mk.iv(K, 24_110, e)).toBeCloseTo(0.14 + (24_110 - K) / 1e5, 3);
    for (const [K, t] of [[24_100, 'CE'], [24_100, 'PE'], [24_400, 'CE'], [23_800, 'CE']] as [number, 'CE' | 'PE'][]) { const w = mk.worthOf({ type: t, K, exp: e })!; expect(mk.premAt({ type: t, K, exp: e }, 24_110, mk.S.cursor).p).toBeCloseTo(w, 2); }
    const q = mk.quote({ type: 'CE', K: 24_100, exp: e }); expect(q.delta!).toBeGreaterThan(0.5); expect(q.delta!).toBeLessThan(0.62); expect(q.theta!).toBeLessThan(0); expect(q.made).toBeUndefined(); expect(q.ivCal!).toBeGreaterThan(0.08); expect(q.ivCal!).toBeLessThan(0.2);
    const up = mk.premAt({ type: 'CE', K: 24_100, exp: e }, 24_210, mk.S.cursor).p, late = mk.premAt({ type: 'CE', K: 24_100, exp: e }, 24_110, mk.S.cursor + 200).p, w = mk.worthOf({ type: 'CE', K: 24_100, exp: e })!; expect(up - w).toBeGreaterThan(50); expect(up - w).toBeLessThan(70); expect(late).toBeLessThan(w);
  });
  it('a wide gap or a missing side is not taken for a price, and a strike without a price is worked out and says so', () => {
    const { mk } = priced('2026-12-28 10:00'), e = mk.expiries()[0].d, id = mk.contractOf({ type: 'CE', K: 24_500, exp: e })!.id, was = mk.worthOf({ type: 'CE', K: 24_500, exp: e })!; mk.live([{ id, px: was, bid: 0.05, ask: was * 3 }]); expect(mk.worthOf({ type: 'CE', K: 24_500, exp: e })).toBe(was); mk.live([{ id, px: 0, bid: 0, ask: 0 }]); const q = mk.quote({ type: 'CE', K: 24_500, exp: e }); expect(q.made).toBe(true); expect(Math.abs(q.ltp - was)).toBeLessThan(0.6);
  });
  it('the volatility of a premium, both ways', () => { for (const [F, K, t, v, y] of [[24_100, 24_500, 'CE', 0.12, 0.01], [24_100, 23_000, 'PE', 0.2, 0.05], [24_100, 24_100, 'CE', 0.5, 0.002]] as [number, number, 'CE' | 'PE', number, number][]) expect(ivOf(bsFull(F, K, y, v, t).p, F, K, y, t)).toBeCloseTo(v, 4); expect(ivOf(100, 24_100, 24_000, 0.01, 'CE')).toBeNull(); expect(ivOf(5, 24_100, 24_000, 0, 'CE')).toBeNull(); });
  it('has two accounts: what he holds at his broker is never touched by an order', () => { const { mk } = priced('2026-12-28 10:00'), e = mk.expiries()[0].d, i = { type: 'CE' as const, K: 24_100, exp: e }, q = mk.quote(i); expect(mk.place({ inst: i, side: 1, lots: 2, type: 'MKT' })).toBeNull(); expect(mk.A.pos[mk.ikey(i)]).toMatchObject({ q: 130, avg: q.ask }); expect(Object.keys(mk.own.pos)).toHaveLength(0); mk.closePos(mk.ikey(i)); expect(mk.A.closed[0]).toMatchObject({ exit: q.bid, lots: 2 }); expect(mk.A.closed[0].entry).toBeCloseTo(q.ask, 1); });
});
