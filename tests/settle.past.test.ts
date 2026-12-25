// BACKTEST settles what expires as the exchange did it on that day (0.63.0): at the average of NIFTY's last half hour, or at its last price where another rule counted. Worked out here a second time from the file itself.
import { describe, expect, it } from 'vitest';
import { makePast } from '../src/core/past/market';
import { sliceCols, unpacked, type Cols } from '../src/core/past/pack';
import { PLANS, noOf, type PlanId } from '../src/core/past/plan';
import { PastReplay, PastSource } from '../src/core/past/source';
import { dayPart, makeSet } from '../src/core/past/sets';
import { halfHour, settledFrom } from '../src/core/sim/halfhour';
import { TICKS } from '../src/core/sim/ticks';
import { madeCols } from './pastData';

/* eslint-disable @typescript-eslint/no-explicit-any */
async function market(x: Cols, plan: PlanId = 'nifty') { const m = await makeSet(PLANS[plan].market, x, { now: 1, rev: 'test', step: 1 }), part = async (k: string) => unpacked(m.parts.get(k)!), mk = makePast({ plan: PLANS[plan], days: await part(dayPart(plan)), per: m.set.per, odd: m.set.odd }); mk.put(await Promise.all(m.set.parts.map(p => p.k).map(part))); return mk; }
/** Minutes since 1970 of a time in India. */
const at = (iso: string, time: string) => Date.parse(`${iso}T${time}:00+05:30`) / 60_000, r05 = (v: number) => Math.round(v * 20) / 20, two = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** The average of NIFTY from 15:00 to 15:30 from the lines of the file: where a minute is missing, the price before it stands. */
const sum = (x: Cols, iso: string, to = 30) => { const from = at(iso, '15:00'), day = at(iso, '00:00'); let s = 0; for (let j = 0; j < to; j++) { let i = x.n - 1; while (i >= 0 && x.t[i] > from + j) i--; s += x.t[i] >= day ? x.c[i] : NaN; } return s; }, mean = (x: Cols, iso: string, to = 30) => sum(x, iso, to) / to / 100, ended = (x: Cols, iso: string) => Math.round(sum(x, iso) / 150) / 20;
const lastOf = (x: Cols, iso: string) => { let i = x.n - 1; while (x.t[i] >= at(iso, '23:59')) i--; return x.c[i] / 100; };
/** A replay that stands on a finished minute: `time` is what the clock shows. */
const start = (mk: Awaited<ReturnType<typeof market>>, iso: string, time: string) => { const R = new PastReplay(new PastSource(mk), 5e5), i = mk.idxOfG(mk.minuteFrom(iso, time) - 1); R.seek(i); return R; };
const buy = (R: PastReplay, type: 'CE' | 'PE', strike: number, expiry: number) => { const r = R.placeOrder({ instrument: { type, strike, expiry }, side: 1, lots: 1, type: 'MKT' }); expect(r.ok, r.message ?? '').toBe(true); }, day = (mk: Awaited<ReturnType<typeof market>>, iso: string) => mk.dayOn(iso)!;

describe('which expiries', () => {
  it('those of days on which the exchange settled at this average: until July 2026, and since 7 December 2026', async () => {
    const mk = await market(madeCols('nifty', '2026-07-20', '2026-12-18')); expect(['2026-07-21', '2026-07-28', '2026-08-04', '2026-12-01', '2026-12-08', '2026-12-29'].map(i => mk.means(day(mk, i)))).toEqual([true, true, false, false, true, true]);
    const n = await market(madeCols('nas100', '2024-07-01', '2024-07-12', { start: 19_000 }), 'nas100'); expect([n.def.mean, n.means(3), n.settles(3)]).toEqual([undefined, false, null]);
  });
});

describe('an option of the day', () => {
  for (const [iso, from, what] of [['2024-08-08', '2024-07-01', 'a usual day'], ['2009-12-31', '2009-11-02', 'a day from 9:55 to 15:30'], ['2010-01-28', '2009-12-01', 'a day from 9:00 to 15:30'], ['2026-07-28', '2026-06-15', 'summer 2026'], ['2026-12-08', '2026-11-02', 'today’s rule']] as const)
    it(`is settled at the average from 15:00 to 15:30: ${what}`, async () => {
      const x = madeCols('nifty', from, iso, { seed: 11 }), mk = await market(madeCols('nifty', from, new Date((noOf(iso) + 8) * 864e5).toISOString().slice(0, 10), { seed: 11 })), d = day(mk, iso), R = start(mk, iso, '14:30'), S = R.rm.spot(), K = Math.round(S / 50) * 50; expect(R.expiryList()[0].d).toBe(d); expect(R.settling(d)).toBeNull();
      buy(R, 'CE', K - 200, d); buy(R, 'PE', K + 200, d); R.goForward(mk.idxOfG(mk.minuteFrom(iso, '15:12') - 1)); const s = R.settling(d)!; expect([s.from, s.to]).toEqual(['15:00', '15:30']); expect(s.avg).toBeCloseTo(mean(x, iso, 12), 6); expect(R.endsAtAverage(d)).toBe(true); expect(R.positionsDetailed()).toHaveLength(2);
      R.goForward(mk.idxOfG((d + 1) * mk.DAY)); const A = ended(x, iso), out = R.closedTrades() as any[]; expect(out).toHaveLength(2); expect(Math.abs(A - lastOf(x, iso))).toBeGreaterThan(0.2); for (const t of out) { expect(t.exit).toBeCloseTo(Math.max(0, t.inst.type === 'CE' ? A - t.inst.K : t.inst.K - A), 2); expect(t.exitWhy).toBe(`Expiry settlement (average ${two(A)})`); expect(t.closedAt.slice(-5)).toBe('15:30'); } expect(R.settling(d)).toBeNull();
    });
  it('in the months of the closing auction at the last price, which is all that a file has of it', async () => {
    const x = madeCols('nifty', '2026-08-03', '2026-09-25', { seed: 5 }), mk = await market(x), iso = '2026-09-15', d = day(mk, iso), R = start(mk, iso, '15:10'), K = Math.round(R.rm.spot() / 50) * 50 - 150; expect([R.settling(d), R.endsAtAverage(d)]).toEqual([null, false]); buy(R, 'CE', K, d); R.goForward(mk.idxOfG(day(mk, '2026-09-16') * mk.DAY)); const l = x.c[[...x.t].indexOf(at(iso, '15:29'))] / 100, t = R.closedTrades()[0] as any; expect([t.exitWhy, t.exit]).toEqual(['Expiry settlement (intrinsic value)', expect.closeTo(l - K, 2)]);
  });
  it('minutes that are missing count with the price before them, also at the end of a day', async () => {
    const iso = '2024-08-08', D = noOf(iso); for (const [skip, name] of [[(m: number) => m >= 350 && m < 358, 'a hole'], [(m: number) => m > 364, 'the file ends at 15:20'], [(m: number) => m > 335, 'nothing after 14:50'], [(m: number) => m >= 340 && m < 349, 'a hole over 15:00']] as const) {
      const x = madeCols('nifty', '2024-07-01', '2024-08-16', { seed: 3, skip: (d, m) => d === D && skip(m) }), mk = await market(x), d = day(mk, iso), R = start(mk, iso, '14:30'), K = Math.round(R.rm.spot() / 50) * 50 - 200; buy(R, 'CE', K, d); R.goForward(mk.idxOfG(day(mk, '2024-08-09') * mk.DAY)); const A = ended(x, iso), t = R.closedTrades()[0] as any; expect(t.exit, name).toBeCloseTo(A - K, 2); expect(t.exitWhy, name).toBe(`Expiry settlement (average ${two(A)})`);
    }
    expect([24_000.125, 24_000.12, 24_000.13].map(v => settledFrom(v * 30))).toEqual([24_000.15, 24_000.1, 24_000.15]); expect(settledFrom([0.1, 0.2, 0.3].reduce((a, b) => a + b, 23_999.25 + 29 * 24_000))).toBe(24_000);
    expect(halfHour([], () => -1, 3, 0, 375)).toBeNull(); const M = [{ g: 90, d: 1, o: 10, c: 11 }, { g: 105, d: 1, o: 12, c: 13 }], i = (g: number) => (g >= 105 ? 1 : g >= 90 ? 0 : -1); expect(halfHour(M, i, 1, 80, 375)).toBe(10 * 10 + 11 * 15 + 13 * 5); expect(halfHour(M, i, 2, 200, 375)).toBeNull(); expect(halfHour(M, i, 1, 80, 345)).toBe(0);      // before the first one of a day its opening
  });
});

describe('its price in that half hour', () => {
  it('goes there without a jump: every change is what its delta says, and the last one is the settlement', async () => {
    const iso = '2024-08-08', x = madeCols('nifty', '2024-07-01', '2024-08-16', { seed: 21 }), mk = await market(x), d = day(mk, iso), R = start(mk, iso, '14:55'), K = Math.round(R.rm.spot() / 50) * 50, all = [K - 100, K, K + 100].flatMap(k => (['CE', 'PE'] as const).map(type => ({ type, K: k, exp: d }))), look = () => all.map(i => R.rm.quote(i as never)); let was = look(), S = R.rm.spot(), most = 0;
    for (let n = 0; n < 34; n++) { R.goForward(R.rm.curIdx() + 1); const q = look(), T = R.rm.spot(); q.forEach((y, j) => { most = Math.max(most, Math.abs(y.mid - was[j].mid - (was[j].delta! + y.delta!) / 2 * (T - S))); }); was = q; S = T; } expect(most).toBeLessThan(2.5); expect(mk.stampAt(R.rm.S.cursor, 1).slice(-5)).toBe('15:29'); R.goForward(R.rm.curIdx() + 1); const A = mean(x, iso), end = look(); all.forEach((i, j) => expect(end[j].mid, `${i.K}${i.type}`).toBeCloseTo(Math.max(0.05, i.type === 'CE' ? A - i.K : i.K - A), 1)); expect(end.every(q => q.expired)).toBe(true);
  });
  it('knows nothing of what comes: the same in a file that ends at that moment, and inside a minute whatever its close will be', async () => {
    const iso = '2024-08-08', x = madeCols('nifty', '2024-06-03', '2024-08-16', { seed: 8 }), mk = await market(x), R = start(mk, iso, '15:10'), cut = await market(sliceCols(x, 0, [...x.t].indexOf(at(iso, '15:09')) + 1)), Q = new PastReplay(new PastSource(cut), 5e5); Q.seek(R.rm.curIdx()); const d = day(mk, iso), K = Math.round(R.rm.spot() / 50) * 50; expect(Q.rm.S.cursor).toBe(R.rm.S.cursor);
    for (const type of ['CE', 'PE'] as const) for (const k of [K - 50, K, K + 100]) { expect(Q.rm.quote({ type, K: k, exp: d } as never)).toEqual(R.rm.quote({ type, K: k, exp: d } as never)); const c = { type, K: k, exp: d, side: 'buy' } as never, g = R.rm.S.cursor; for (const n of [0, 5, 18]) expect(Q.patchMarket().prem(c, K + 40, g + n)).toBe(R.patchMarket().prem(c, K + 40, g + n)); } expect(Q.settling(d)).toEqual(R.settling(d));
    // a day whose file ends at 15:20: inside its last minute only the price that is shown counts
    const D = noOf(iso), short = (more: number) => { const y = madeCols('nifty', '2024-06-03', '2024-08-16', { seed: 8, skip: (n, m) => n === D && m > 364 }), i = [...y.t].indexOf(at(iso, '15:19')); y.c[i] = y.o[i] + more; y.h[i] = Math.max(y.o[i], y.c[i]) + 500; y.l[i] = Math.min(y.o[i], y.c[i]) - 500; return market(y); }, a = await short(3000), b = await short(-3000);
    const quotes = [a, b].map(m => { const r = start(m, iso, '15:19'); r.rm.ticks(1); expect(r.rm.shown()).toBe(1); return [r.rm.spot(), ...[K - 50, K + 50].map(k => r.rm.quote({ type: 'CE', K: k, exp: d } as never).mid)]; }); expect(quotes[0]).toEqual(quotes[1]);
  });
  it('is the same candle by candle, tick by tick, and after it was saved in the middle', async () => {
    const iso = '2024-08-08', x = madeCols('nifty', '2024-07-01', '2024-08-16', { seed: 4 }), mk = await market(x), d = day(mk, iso), end = mk.idxOfG(d * mk.DAY + 374), A = ended(x, iso), all: number[] = [];
    for (const how of ['at once', 'ticks', 'saved'] as const) { let R = start(mk, iso, '15:05'); const K = Math.round(R.rm.spot() / 50) * 50; buy(R, 'PE', K + 150, d); if (how === 'at once') R.goForward(end + 1); else if (how === 'ticks') { while (R.rm.curIdx() < end) R.rm.ticks(7); R.rm.ticks(TICKS); } else { R.goForward(end - 9); const s = JSON.parse(JSON.stringify(R.save())); R = new PastReplay(new PastSource(mk), 5e5); R.load(s); expect(R.positionsDetailed()).toHaveLength(1); R.goForward(end); } expect(R.positionsDetailed()).toHaveLength(0); const t = R.closedTrades()[0] as any; expect(t.exit).toBeCloseTo(Math.max(0, K + 150 - A), 2); all.push(t.exit); } expect(new Set(all).size).toBe(1);
  });
  it('a patch counts with what the average leaves of NIFTY’s way, also on the chart without a replay', async () => {
    const iso = '2024-08-08', x = madeCols('nifty', '2024-07-01', '2024-08-16', { seed: 6 }), mk = await market(x), d = day(mk, iso), R = start(mk, iso, '15:12'), g = R.rm.S.cursor, m = R.patchMarket(), S = R.rm.spot(), K = Math.round(S / 50) * 50, c = { type: 'CE', K, exp: d, side: 'buy' } as never; expect(m.prem(c, S, g)).toBeCloseTo(R.rm.quote({ type: 'CE', K, exp: d } as never).mid, 9);
    let walk = mean(x, iso, 11) * 11; for (let j = 0; j < 19; j++) walk += S + 60 * (j + 1) / 19; expect(m.prem(c, S + 60, d * mk.DAY + 374)).toBeCloseTo(Math.max(0.05, walk / 30 - K), 1); expect(m.greeks(c, S, g).delta).toBeLessThanOrEqual(19 / 30);
    const still = new PastSource(mk).patchMarket(), e = mk.expiries()[0].d; expect(still.prem({ type: 'CE', K, exp: e, side: 'buy' } as never, S, mk.S.cursor)).toBeCloseTo(mk.quote({ type: 'CE', K, exp: e } as never, S).mid, 1); expect(still.prem(c, S, d * mk.DAY + 374)).toBeCloseTo(Math.max(0.05, r05((mean(x, iso, 29) * 29 + S) / 30 - K)), 1);
  });
});
