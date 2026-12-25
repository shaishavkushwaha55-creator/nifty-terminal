// Bar Replay on real candles (0.57.0): nothing after its own moment is shown, older candles that come in front do not move it, it is saved with real times, and it takes no order.
import { describe, expect, it, vi } from 'vitest';
import { DrawingSet, type Drawing } from '../src/chart/drawings';
import { RealReplay } from '../src/core/real/RealReplay';
import { RealSource } from '../src/core/real/RealSource';
import { keptBy } from '../src/core/real/kept';
import { INDEX_DAY, makeReal } from '../src/core/real/market';
import { TICKS } from '../src/core/sim/replay';
import { SIM_VOL, bsFull, modelOf } from '../src/core/sim/pricing';
import { geoOf, planPatch } from '../src/core/patch';
import { istTime, type Candle, type Contract } from '../src/core/broker/types';

/* eslint-disable @typescript-eslint/no-explicit-any */
const T = (s: string) => istTime(s.length === 10 ? s + ' 00:00:00' : s + ':00'), D = ['2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
const at = (d: string, m: number) => 24_000 + D.indexOf(d) * 20 + Math.sin(m / 9 + D.indexOf(d)) * 30, mins = (d: string, n = 375): Candle[] => Array.from({ length: n }, (_, m) => { const o = at(d, m), c = at(d, m + 1); return { t: T(d + ' 09:15') + m * 60_000, o, h: Math.max(o, c) + 3, l: Math.min(o, c) - 2, c, v: 0 }; });
const day = (d: string): Candle => { const l = mins(d); return { t: T(d), o: l[0].o, h: Math.max(...l.map(x => x.h)), l: Math.min(...l.map(x => x.l)), c: l[l.length - 1].c, v: 0 }; }, opt = (exp: string, K: number, kind: 'CE' | 'PE'): Contract => ({ id: exp + K + kind, name: exp + K + kind, kind, exp, K, lot: 65 });
/** Real NIFTY at noon on 24 December; the minutes of the days from `from` on are here. */
function rig(from: string, extra: string[] = []) {
  const now = T('2026-12-24 12:00'), C: Contract[] = [{ id: 'I', name: 'NIFTY 50', kind: 'IDX', exp: null, K: 0, lot: 1 }, ...['2026-12-29', '2027-01-05'].flatMap(e => [24_000, 24_050, 24_100, 24_200].flatMap(K => [opt(e, K, 'CE'), opt(e, K, 'PE')]))], mk = makeReal({ name: 'NIFTY 50', daily: [...extra.map(d => ({ t: T(d), o: 1, h: 1, l: 1, c: 1, v: 0 })), ...D.map(day)], contracts: C, now: () => now });
  mk.put(D.filter(d => d >= from).flatMap(d => mins(d, d === '2026-12-24' ? 165 : 375))); mk.setVix(D.map((d, i) => ({ t: T(d), o: 11 + i / 10, h: 20, l: 5, c: 19, v: 0 }))); return { mk, src: new RealSource(mk, 'Test', () => now) };
}
const start = (r: ReturnType<typeof rig>, when: string) => { const x = new RealReplay(r.src); x.rm.seek(r.mk.idxOfG(r.mk.gAt(T(when)))); return x; }, time = (x: RealReplay) => new Date(x.real.rk.utc(x.rm.S.cursor) + 19_800_000).toISOString().slice(0, 16).replace('T', ' ');

describe('a replay of real NIFTY', () => {
  it('shows nothing after its own minute, on any timeframe', () => {
    const r = rig('2026-12-14'), x = start(r, '2026-12-17 11:07'), g = x.rm.S.cursor; expect(time(x)).toBe('2026-12-17 11:07');
    for (const tf of [1, 5, 15, 60, 'D', 'W', 'M'] as const) { const b = x.rm.bars(tf), l = b.bars[b.n - 1] as any; expect(l.g, String(tf)).toBeLessThanOrEqual(g); expect(l.c, String(tf)).toBeCloseTo(at('2026-12-17', 113), 6); }
    const d = x.rm.bars('D'), all = mins('2026-12-17', 113); expect(d.n).toBe(6); expect(d.bars[5]).toMatchObject({ o: all[0].o, h: Math.max(...all.map(c => c.h)), l: Math.min(...all.map(c => c.l)) }); expect(d.bars[0].c).toBeCloseTo(day('2026-12-10').c, 6); expect(x.rm.prevClose()).toBeCloseTo(day('2026-12-16').c, 6);
  });
  it('a day without minutes in between is not known before its time', () => { const r = rig('2026-12-18'); r.mk.put(mins('2026-12-15')); const x = start(r, '2026-12-15 14:00'); expect(x.rm.bars('D').n).toBe(4); x.rm.seek(r.mk.idxOfG(r.mk.gAt(T('2026-12-18 10:00')))); expect(x.rm.bars('D').n).toBe(7); });
  it('begins after the first day that has minutes, and ends at the last finished minute', () => { const r = rig('2026-12-14'), x = start(r, '2026-12-14 10:00'); expect(time(x)).toBe('2026-12-14 15:29'); expect(x.rm.FIRST).toBe(INDEX_DAY - 1); x.rm.seek(1e9); expect(time(x)).toBe('2026-12-24 11:59'); });
  it('older candles come in front: it stands where it stood, also in the middle of a minute and of a step', () => {
    const r = rig('2026-12-21'), x = start(r, '2026-12-22 10:00'), i = x.rm.curIdx(); x.rm.ticks(10); const px = x.rm.spot(), n5 = x.rm.bars(5).n; expect(x.rm.shown()).toBe(10); r.mk.put([...mins('2026-12-17'), ...mins('2026-12-18')]); expect(x.rm.curIdx()).toBe(i + 1 + 750); expect(time(x)).toBe('2026-12-22 10:01'); expect(x.rm.spot()).toBe(px); expect(x.rm.bars(5).n).toBe(n5 + 150); expect(x.rm.bars(1).n).toBe(x.rm.curIdx() + 1);
    vi.useFakeTimers(); try { x.tf = () => 5; x.stepSmooth(); vi.advanceTimersByTime(100); r.mk.put([...mins('2026-12-15'), ...mins('2026-12-16')]); vi.advanceTimersByTime(1_000); expect(time(x)).toBe('2026-12-22 10:04'); expect(x.rm.shown()).toBe(TICKS); } finally { vi.useRealTimers(); x.pause(); }
    x.rm.leave(); r.mk.put(mins('2026-12-14')); expect(r.mk.standing.size).toBe(0);
  });
  it('is saved with real times, and goes on under another calendar', () => {
    const a = rig('2026-12-14'), x = start(a, '2026-12-17 11:07'); x.rm.ticks(7); const k = keptBy(a.mk), s = x.save(), doc = JSON.parse(JSON.stringify({ g: k.ms(s.g), k: s.k, lockG: s.lockG })); expect(doc.g).toBe(T('2026-12-17 11:08'));
    const b = rig('2026-12-15', ['2026-12-07', '2026-12-08', '2026-12-09']), y = new RealReplay(b.src); y.load({ g: keptBy(b.mk).g(doc.g), k: doc.k, lockG: null, paper: null }); expect(time(y)).toBe('2026-12-17 11:08'); expect(y.rm.shown()).toBe(7); expect(y.rm.spot()).toBe(x.rm.spot()); expect(y.label()).toBe(x.label());
  });
});

describe('options and patches in it', () => {
  it('a premium is worked out from India VIX of that day, and the patch says so', () => {
    const r = rig('2026-12-14'), x = start(r, '2026-12-17 11:07'), m = x.patchMarket(), e = r.mk.dayIndex('2026-12-22')!; expect(x.vix).toBeCloseTo(11.5, 6); expect(m.note).toBe('premium worked out from India VIX of that day (11.5)'); expect(m.expiryFor(x.rm.S.cursor)).toBe(e);
    const t = (T('2026-12-22 15:30') - T('2026-12-17 11:07')) / 31_536e6, S = x.rm.spot(), M = modelOf(SIM_VOL), d = x.rm.now().d, m0 = x.rm.now().m, less = M.mean!(e, d, m0) / M.time(e, d, m0), p = bsFull(S * (1 + 0.06 * t), 24_150, t * less, 0.115, 'CE').p; expect(less).toBeGreaterThan(0.97); expect(less).toBeLessThan(0.99);      // settled at an average (0.63.0)
    expect(m.prem({ type: 'CE', K: 24_150, exp: e, side: 'buy' }, S, x.rm.S.cursor)).toBeCloseTo(p, 1); expect(m.balance).toBeNull(); expect(m.place).toBeUndefined(); expect(m.still).toBe(true); expect(m.greeks({ type: 'CE', K: 24_150, exp: e, side: 'buy' }, S, x.rm.S.cursor)).toMatchObject({ iv: 11.5 });
    const ds = new DrawingSet(), g = x.rm.S.cursor, en = Math.round(S); ds.add({ id: 'p', kind: 'long', pts: [{ g, p: en }, { g: g + 60, p: en + 40 }, { g: g + 60, p: en - 20 }], patch: { pid: 'P1', contract: null, lots: null, inTrade: false }, style: {}, folder: null, hidden: false, locked: false, tfs: null, tf0: 5, created: '', updated: '' } as unknown as Drawing); const q = planPatch(geoOf('long', ds.items.p.pts), ds.items.p.patch, m, { minLoss: 20_000, maxLoss: 30_000, rr: 2, charges: true }); expect(q.lots).toBeGreaterThan(5); expect(q.tpNet).toBeGreaterThan(0); expect(q.slNet).toBeLessThan(0);
  });
  it('without India VIX it says that too', () => { const r = rig('2026-12-14'); (r.mk as any).setVix([]); const x = new RealReplay(makeBare()); expect(x.vix).toBeNull(); expect(x.patchMarket().note).toMatch(/India VIX of that day is not here/); });
  it('takes no order', async () => { const x = start(rig('2026-12-14'), '2026-12-17 11:07'), no = /no account/; expect(x.placeOrder()).toMatchObject({ ok: false, message: expect.stringMatching(no) }); expect(await x.exitAll()).toMatchObject({ ok: false }); expect(await x.placeRemote()).toMatchObject({ ok: false }); expect(x.exitPosition()).toMatch(no); expect(x.positionsDetailed()).toEqual([]); expect(x.canExitPart).toBe(false); });
});
function makeBare() { const now = T('2026-12-24 12:00'), mk = makeReal({ name: 'NIFTY 50', daily: D.map(day), contracts: [opt('2026-12-29', 24_100, 'CE'), opt('2026-12-29', 24_100, 'PE')], now: () => now }); mk.put(D.slice(3).flatMap(d => mins(d, d === '2026-12-24' ? 165 : 375))); return new RealSource(mk, 'Test', () => now); }
