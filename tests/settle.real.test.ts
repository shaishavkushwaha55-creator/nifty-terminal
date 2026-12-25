// On real prices the exchange settles what expires at the average of NIFTY from 15:00 to 15:30 (0.63.0): what the premiums of that half hour imply, patches, Bar Replay, and the paper account.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeReal } from '../src/core/real/market';
import { RealReplay } from '../src/core/real/RealReplay';
import { RealSource } from '../src/core/real/RealSource';
import { SIM_VOL, bsFull, modelOf } from '../src/core/sim/pricing';
import { istTime, type Candle, type Contract, type Live } from '../src/core/broker/types';
import type { OrderRequest } from '../src/core/data/DataSource';
import { rig as hub } from './hubRig';

/* eslint-disable @typescript-eslint/no-explicit-any */
const T = (s: string) => istTime(s + ':00'), DAY = '2026-12-29', two = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** NIFTY's way through that afternoon: up from 15:00 on. */
const px = (m: number) => 24_000 + 0.3 * Math.round(10 * Math.sin(m / 9)) + (m > 345 ? 2 * (m - 345) : 0), candle = (d: string, m: number): Candle => ({ t: T(d + ' 09:15') + m * 60_000, o: px(m - 1), h: Math.max(px(m - 1), px(m)) + 1, l: Math.min(px(m - 1), px(m)) - 1, c: px(m), v: 0 }), mins = (d: string, n: number, from = 0) => Array.from({ length: n - from }, (_, i) => candle(d, from + i));
const daily = ['2026-07-27', '2026-07-28', '2026-11-30', '2026-12-01', '2026-12-24', '2026-12-28'].map(d => ({ t: T(d + ' 00:00'), o: 24_000, h: 24_100, l: 23_900, c: 24_010, v: 0 })), STR = Array.from({ length: 41 }, (_, i) => 23_000 + i * 50), opt = (exp: string, K: number, kind: 'CE' | 'PE'): Contract => ({ id: `${exp}${K}${kind}`, name: `N${exp}${K}${kind}`, kind, exp, K, lot: 65 }), CON: Contract[] = [{ id: 'I', name: 'NIFTY 50', kind: 'IDX', exp: null, K: 0, lot: 1 }, ...[DAY, '2027-01-05'].flatMap(e => STR.flatMap(K => [opt(e, K, 'CE'), opt(e, K, 'PE')]))];
const M0 = modelOf(SIM_VOL), sum = (to: number) => { let s = 0; for (let j = 345; j < to; j++) s += px(j); return s; }, F = (S: number, m: number) => (sum(m) + Math.min(30, 375 - m) * S) / 30;
/** The market in minute m of its last day, with premiums as whoever knows the rule would pay them (13% a year). */
function at(m: number, sec = 30, vol = 0.13) {
  const clock = { t: T(DAY + ' 09:15') + m * 60_000 + sec * 1000 }, mk = makeReal({ name: 'NIFTY 50', daily, contracts: CON, now: () => clock.t }); mk.put(mins(DAY, m)); mk.tick(px(m), clock.t); const d = mk.dayIndex(DAY)!, e2 = mk.dayIndex('2027-01-05')!, S = px(m), q: Live[] = [];
  for (const K of STR) for (const k of ['CE', 'PE'] as const) { const p = Math.round(bsFull(F(S, m), K, M0.mean!(0, 0, m), vol, k).p * 100) / 100, r = bsFull(S + 40, K, M0.time(e2, d, m) - (M0.time(0, 0, 0) - M0.mean!(0, 0, 0)), vol, k).p; q.push({ id: `${DAY}${K}${k}`, px: p, bid: Math.max(0.05, p - 0.05), ask: p + 0.05 }, { id: `2027-01-05${K}${k}`, px: r, bid: r - 0.1, ask: r + 0.1 }); } mk.live(q); return { mk, clock, d, e2, S, src: new RealSource(mk, 'Test', () => clock.t) };
}

describe('what the premiums of that half hour imply', () => {
  it('the calls and puts say the average, and no premium of a future that is not there', () => {
    for (const m of [200, 345, 352, 365]) { const { mk, d, e2, S } = at(m); expect(Math.abs(mk.lead(d)), String(m)).toBeLessThan(0.11); expect(mk.lead(e2)).toBeCloseTo(40, 0); if (m < 360) expect(mk.iv(Math.round(F(S, m) / 50) * 50, 0, d), String(m)).toBeCloseTo(0.13, 2); }
  });
  it('an option costs what it costs, and a point of NIFTY counts as much as the average still has to come', () => {
    const { mk, d, e2, S } = at(355), g = mk.S.cursor, c = { type: 'CE' as const, K: 24_000, exp: d }, q = mk.quote(c), w = 20 / 30; expect(mk.premAt(c, S, g).p).toBeCloseTo(q.mid, 2); const deep = { ...c, K: 23_800 }; expect(mk.quote(deep).delta).toBeCloseTo(w, 2); expect(mk.premAt(deep, S + 30, g).p - mk.premAt(deep, S, g).p).toBeCloseTo(30 * w, 1); expect(mk.quote({ ...deep, exp: e2 }).delta!).toBeGreaterThan(0.65);
    const later = mk.premAt(deep, S + 30, d * mk.DAY + 374).p; let walk = sum(355); for (let j = 0; j < 20; j++) walk += S + 30 * (j + 1) / 20; expect(later).toBeCloseTo(walk / 30 - 23_800, 0); expect(mk.worthIf(deep, S - 2_000)).toBeCloseTo(0, 6); expect(mk.worthIf({ ...c, type: 'PE' }, S * 0.9)).toBeCloseTo(24_000 - S * 0.9, 0);      // for the margin of a sold one NIFTY's whole way counts
    const x = at(200), y = x.mk.premAt({ ...deep, exp: x.d }, x.S + 30, x.mk.S.cursor).p - x.mk.premAt({ ...deep, exp: x.d }, x.S, x.mk.S.cursor).p; expect(y).toBeGreaterThan(27);
  });
  it('the screens show the average as it grows, and which days have it', () => {
    const { src, d, e2, mk, S } = at(355); const s = src.settling(d)!; expect([s.from, s.to]).toEqual(['15:00', '15:30']); expect(s.avg).toBeCloseTo((sum(355) + S) / 11, 6); expect(src.settling(e2)).toBeNull(); expect(at(344).src.settling(d)).toBeNull(); expect(['2026-07-28', '2026-12-01', DAY].map(k => mk.means(mk.dayIndex(k)!))).toEqual([true, false, true]);
    const fo = makeReal({ name: 'FUT', daily, contracts: CON, now: () => T(DAY + ' 15:10'), fo: true }); expect([fo.means(fo.dayIndex(DAY)!), fo.def.mean]).toEqual([false, undefined]);
  });
  it('the settlement needs the minutes: with too few of them the day’s last price has to do', () => {
    const mk = (l: Candle[]) => { const x = makeReal({ name: 'NIFTY 50', daily, contracts: CON, now: () => T('2026-12-30 08:00') }); x.put(l); return x; }, all = mk(mins(DAY, 375)), d = all.dayIndex(DAY)!, A = Math.round(sum(375) / 30 * 20) / 20; expect(all.settles(d)).toBeCloseTo(A, 9); expect(mk(mins(DAY, 375).filter((_, i) => i < 350 || i > 353)).settles(d)).toBeCloseTo(Math.round((sum(375) + 4 * px(349) - px(350) - px(351) - px(352) - px(353)) / 30 * 20) / 20, 9); expect(mk(mins(DAY, 360)).settles(d)).toBeNull(); expect(mk(mins(DAY, 340)).settles(d)).toBeNull(); expect(all.settles(all.dayIndex('2026-12-01')!)).toBeNull();
  });
});

describe('a Bar Replay of such a day', () => {
  const start = (m: number) => { const mk = makeReal({ name: 'NIFTY 50', daily, contracts: CON, now: () => T('2026-12-30 08:00') }); mk.put([...mins('2026-12-28', 375), ...mins(DAY, 375)]); mk.setVix(['2026-12-28', DAY].map(d => ({ t: T(d + ' 09:15'), o: 13, h: 14, l: 12, c: 13, v: 0 }))); const R = new RealReplay(new RealSource(mk, 'Test', () => T('2026-12-30 08:00'))), d = mk.dayIndex(DAY)!; R.seek(mk.idxOfG(d * mk.DAY + m)); return { mk, R, d }; };
  it('plans with the average, and ends at it', () => {
    const { R, d, mk } = start(354), m = R.patchMarket(), S = px(354), g = R.rm.S.cursor, c = { type: 'CE', K: 23_800, exp: d, side: 'buy' } as never; expect(R.rm.spot()).toBe(S); expect(R.settling(d)!.avg).toBeCloseTo((sum(354) + S) / 10, 6); expect(m.prem(c, S + 30, g) - m.prem(c, S, g)).toBeCloseTo(30 * 21 / 30, 0); let walk = sum(354); for (let j = 0; j < 21; j++) walk += S + 30 * (j + 1) / 21; expect(m.prem(c, S + 30, d * mk.DAY + 374)).toBeCloseTo(walk / 30 - 23_800, 0);
    R.goForward(mk.idxOfG(d * mk.DAY + 374)); expect(R.rm.quote({ type: 'CE', K: 23_800, exp: d } as never).mid).toBeCloseTo(sum(375) / 30 - 23_800, 1); const y = start(100), p = y.R.rm.quote({ type: 'CE', K: 24_000, exp: y.d } as never), t = 275 / 525_600, less = M0.mean!(0, 0, 100) / M0.time(0, 0, 100); expect(less).toBeLessThan(0.95); expect(p.mid).toBeCloseTo(bsFull(px(100) * (1 + 0.06 * (t - 1 / 525_600)), 24_000, (t - 1 / 525_600) * less, 0.13, 'CE').p, 0);
  });
});

describe('the paper account', () => {
  type Rig = ReturnType<typeof hub>; const all: Rig[] = []; beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { for (const r of all.splice(0)) r.stop(); vi.useRealTimers(); });
  const started = async (when: string, o: Parameters<typeof hub>[1] = { upstox: true, key: true }) => { const R = hub(when, o); all.push(R); void R.hub.start(); await R.go(7_000); expect(R.hub.phase).toBe('on'); return R; };
  /** What the exchange's candles of that half hour say. */
  const mean = (R: Rig) => { const mk = R.hub.src!.rk, d = mk.dayIndex(DAY)!, l = mk.M.filter(b => b.d === d && b.m >= 345 && b.m < 375).map(b => b.c); expect(l).toHaveLength(30); return Math.round(Math.round(l.reduce((a, b) => a + b, 0) * 100) / 150) / 20; };
  it('is settled at half past three at the average, says so, and next week’s option stays', async () => {
    const R = await started(`${DAY} 15:05`), src = R.hub.src!, [e, n] = src.rk.expiries(), K = Math.round(src.rk.spot() / 50) * 50 - 300, told: string[] = []; R.hub.onPaper = t => told.push(t); expect(src.rk.keys[e.d]).toBe(DAY); for (const exp of [e.d, n.d]) { R.hub.want(exp, [`${exp}|${K}|CE`]); await R.go(4_000); expect(src.placeOrder({ instrument: { type: 'CE', strike: K, expiry: exp }, side: 1, lots: 1, type: 'MKT' } as OrderRequest)).toEqual({ ok: true, message: null }); }
    await R.go((T(`${DAY} 15:29`) + 50_000 - Date.now())); expect(src.positionsDetailed()).toHaveLength(2); await R.go(14_000); const c = src.rk.A.closed[0], A = mean(R); expect(src.positionsDetailed().map(p => p.exp)).toEqual([n.d]); expect(c.exitWhy).toBe(`Expiry settlement (average ${two(c.exit + K)})`); expect(Math.abs(c.exit + K - A)).toBeLessThan(0.11); expect(c.closedAt).toBe('29 Dec 15:30'); expect(told).toHaveLength(1); expect(told[0]).toMatch(/^Paper: NIFTY 29 Dec \d+ CE closed at [\d.]+, expiry settlement \(average [\d,.]+\)\. /);
    const last = src.rk.M.filter(b => b.d === e.d).at(-1)!.c; expect(Math.abs(last - A)).toBeGreaterThan(0.2); await R.go(70_000); expect(src.rk.A.closed).toHaveLength(1);
  });
  it('and the same when MAARG was closed over it', async () => {
    const R = await started(`${DAY} 14:10`), src = R.hub.src!, e = src.rk.expiries()[0].d, K = Math.round(src.rk.spot() / 50) * 50 + 300; expect(src.placeOrder({ instrument: { type: 'PE', strike: K, expiry: e }, side: 1, lots: 2, type: 'MKT' } as OrderRequest)).toMatchObject({ ok: true }); await vi.advanceTimersByTimeAsync(1); R.stop();
    const B = await started('2026-12-30 11:00', { upstox: true, key: true, store: R.store }), c = B.hub.src!.rk.A.closed[0], A = mean(B); expect(B.hub.src!.positionsDetailed()).toHaveLength(0); expect([c.exitWhy, c.closedAt]).toEqual([`Expiry settlement (average ${two(A)})`, '29 Dec 15:30']); expect(c.exit).toBeCloseTo(Math.max(0, K - A), 2);
  });
  it('a sold option ties up as much margin in that half hour as before it', async () => {
    const R = await started(`${DAY} 14:50`), src = R.hub.src!, e = src.rk.expiries()[0].d, i = { type: 'CE' as const, K: Math.round(src.rk.spot() / 50) * 50, exp: e }, a = src.paper!.unit(i); await R.go(T(`${DAY} 15:25`) - Date.now()); const b = src.paper!.unit(i); expect(b).toBeGreaterThan(a * 0.9); expect(b).toBeLessThan(a * 1.1);
  });
});
