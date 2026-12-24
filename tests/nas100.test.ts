// NAS100 (0.43.0; the owner's document of 22 Dec 2026, 16:01, sections 3, 4, 6 and 7): hours, five years of candles, volume from trades, the account in $ and ₹.
import { afterEach, describe, expect, it } from 'vitest';
import { placeTags } from '../src/chart/Chart';
import { candlesAfter, gAfter, spanText, tickP } from '../src/chart/drawings';
import { JOURNAL_ENTRY, plannedStops, rMultiple } from '../src/core/journal';
import { rowOfSim, rowsCsv } from '../src/core/book';
import { PATHS, worldPath } from '../src/core/storage/schemas';
import { setSession, tfMinutes } from '../src/chart/timeframes';
import { ReplaySource } from '../src/core/data/ReplaySource';
import { SimSource, type ClosedTrade } from '../src/core/data/SimSource';
import { MARKETS, fxDefaults, fxPrefsOf, usEarly, usHoliday } from '../src/core/markets';
import { planPatch, newPatchPoints } from '../src/core/patch';
import { SMART_DEFAULTS } from '../src/core/sim/lab';
import * as paper from '../src/core/sim/paper';
import { marginState } from '../src/core/sim/paper';
import { HOME_ZONE, showZone } from '../src/core/time';

/* eslint-disable @typescript-eslint/no-explicit-any */
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0), D = MARKETS.nas100, FX_DEFAULTS = fxDefaults(D), RATE = FX_DEFAULTS.rate;
const nas = (seed = 5, fx = {}) => { const s = new SimSource(seed, undefined, null, undefined, { def: D, fx: { ...FX_DEFAULTS, ...fx } }); s.setControls({ ...SMART_DEFAULTS }); return s; };
const one = nas();      // five years take a second to make: shared by the tests that only read them
const dayAt = (iso: string) => one.mk.days.findIndex((d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === iso);
afterEach(() => { showZone(HOME_ZONE); });

describe('hours', () => {
  it('handover test 4: Kolkata 20:00 on Friday 6 March 2026 and 19:00 on Monday 9 March 2026; New York 09:30 on both', () => {
    const a = dayAt('2026-03-06'), b = dayAt('2026-03-09'), g = (d: number) => one.mk.M.find((c: any) => c.d === d)!.g; expect(b).toBe(a + 1); showZone('Asia/Kolkata'); expect([one.mk.clock(g(a)), one.mk.clock(g(b))]).toEqual(['20:00', '19:00']); expect(one.mk.dayOf(g(a))).toBe('2026-03-06'); expect(one.mk.clock(g(a) + 389, 60)).toBe('02:30'); expect(one.mk.clock(g(b) + 389, 60)).toBe('01:30');
    showZone('America/New_York'); expect([one.mk.clock(g(a)), one.mk.clock(g(b)), one.mk.clock(g(b) + 389, 60)]).toEqual(['09:30', '09:30', '16:00']);
  });
  it('the calendar of the US exchanges: holidays, days that close at 13:00, rules instead of a list', () => {
    for (const d of ['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25', '2027-01-01', '2027-03-26', '2027-07-05', '2027-12-24']) expect(usHoliday(d), d).toBe(true); for (const d of ['2026-07-02', '2026-12-24', '2026-11-27', '2027-12-31']) expect(usHoliday(d), d).toBe(false);
    expect(['2025-07-03', '2025-11-28', '2025-12-24', '2026-11-27', '2026-12-24'].map(usEarly)).toEqual([true, true, true, true, true]); expect(['2026-07-02', '2027-12-23', '2026-12-23'].map(usEarly)).toEqual([false, false, false]);
    const t = dayAt('2025-11-28'); expect(t).toBeGreaterThan(0); expect(dayAt('2025-11-27')).toBe(-1); const c = one.mk.M.filter((x: any) => x.d === t); expect(c).toHaveLength(210); showZone('America/New_York'); expect(one.mk.clock(c.at(-1)!.g, 60)).toBe('13:00');
  });
  it('the live market: a normal day closes at 16:00, 24 December at 13:00, and says when it opens again', () => {
    const s = nas(3); expect(s.mk.date(s.mk.LIVE0 * s.mk.DAY, true)).toMatch(/22 Dec/); s.advance(s.mk.DAY * 20 - s.steps); expect(s.atClose).toBe(true); expect(s.session().nextOpen).toMatch(/^Wed 23 Dec 20:00$/); s.advance(390 * 20); expect(s.atClose).toBe(true); s.advance(210 * 20 - 1); expect(s.atClose).toBe(false); s.advance(1); expect(s.atClose).toBe(true); showZone('America/New_York'); expect(s.session().nextOpen).toMatch(/^Mon 28 Dec 09:30$/); expect(s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' })).toMatchObject({ ok: false });
    s.advance(1); expect(s.atClose).toBe(false); expect(s.mk.clock(s.mk.S.cursor)).toBe('09:30'); const d = s.mk.now().d; expect(s.mk.M.filter((x: any) => x.d === d - 1)).toHaveLength(210); expect(s.mk.M.at(-2)!.d).toBe(d - 1);
  });
  it('playing through a short day: nothing is lost at the close, and no step too many', () => {
    let now = 0; const s = new SimSource(3, () => now, null, undefined, { def: D, fx: FX_DEFAULTS }); s.setControls({ ...SMART_DEFAULTS }); s.breakMs = 0; s.advance(780 * 20 - s.steps + 200 * 20); (s as any).speed = 60; (s as any).last = 0; (s as any).timer = 1; now = 5_000; s.pump(); expect(s.steps).toBe(780 * 20 + 205 * 20); now = 15_000; s.pump(); expect(s.steps).toBe(780 * 20 + 215 * 20); expect(s.mk.now().m).toBe(4); (s as any).timer = null;
  });
});

describe('five years of candles', () => {
  it('from about 16,000 in December 2021 to 27,900 on 21 December 2026, only inside the session, a usual day moves 1 to 1.5%', () => {
    showZone('America/New_York'); const H = one.mk.M.filter((c: any) => c.hist), a = H[0], z = H.at(-1)!; expect(one.mk.date(a.g, true)).toMatch(/Dec.*21/); expect(Math.abs(a.o / 16000 - 1)).toBeLessThan(0.01); expect(z.c).toBe(27900); expect(one.mk.date(z.g, true)).toMatch(/21 Dec.*26/);
    const by = new Map<number, any[]>(); for (const c of H) { if (!by.has(c.d)) by.set(c.d, []); by.get(c.d)!.push(c); } for (const [d, L] of by) { expect(L.length).toBe(one.mk.lenOf(d)); expect(L[0].m).toBe(0); }
    const R = [...by.values()].map(L => (Math.max(...L.map(c => c.h)) - Math.min(...L.map(c => c.l))) / L[0].o * 100).sort((x, y) => x - y); expect(R[R.length >> 1]).toBeGreaterThan(1); expect(R[R.length >> 1]).toBeLessThan(1.5); expect(R.at(-10)!).toBeGreaterThan(2.2);
    const V = [...by.values()].map(L => sum(L.map(c => c.v))); expect(Math.abs(sum(V) / V.length / 3e6 - 1)).toBeLessThan(0.02); const h = new Array(13).fill(0); for (const c of H) h[Math.floor(c.m / 30)] += c.v; expect(h[0]).toBeGreaterThan(2 * h[6]); expect(h[12]).toBeGreaterThan(1.4 * h[6]);
  });
  it('every timeframe, also the day and the week, is made of the same minutes', () => {
    const M = one.mk.M.slice(0, one.mk.bars(1).n); for (const tf of [5, 15, 60, 240, 'D', 'W'] as const) { const b = one.mk.bars(tf as never), L = b.bars.slice(0, b.n).filter((x: any) => x.d >= one.mk.INTRA0 + 5), first = L[0].g, m = M.filter((c: any) => c.g >= first); expect(sum(L.map((x: any) => x.v)), String(tf)).toBe(sum(m.map((c: any) => c.v))); expect(L.reduce((x: number, y: any) => Math.max(x, y.h), 0)).toBe(m.reduce((x: number, y: any) => Math.max(x, y.h), 0)); }
  });
});

describe('volume', () => {
  it('handover test 6: 20 days bring 3 million contracts a day (within 10%), and every bar is the sum of its trades', () => {
    const s = nas(8); s.advance(s.mk.DAY * 20 - s.steps); const C0 = s.mk.eng.candles.length, want = s.contracts()!.want; expect(want).toBe(3_000_000); for (let d = 0; d < 20; d++) s.advance((s.mk.eng.fn as any).toClose()); const C = s.mk.eng.candles.slice(C0), full = C.filter(c => s.mk.lenOf(s.mk.LIVE0 + c.day) === 390), days = new Set(full.map(c => c.day)).size;
    const avg = sum(full.map(c => c.v)) / days; expect(avg / 3e6).toBeGreaterThan(0.9); expect(avg / 3e6).toBeLessThan(1.1);
    for (const c of C) { expect(sum(Object.values(c.agg) as number[])).toBe(c.v); expect(sum(Object.values(c.pas) as number[])).toBe(c.v); expect(sum(Object.values(c.fp).flat() as number[])).toBe(c.v); expect(c.buyV + c.sellV).toBe(c.v); }
  }, 30_000);
  it('another number of contracts: from that step on the trades are larger, no price changes, the years before follow', () => {
    const a = nas(9), b = nas(9); a.advance(500); b.advance(500); const v0 = a.mk.M[1000].v, p0 = a.mk.M.slice(0, 2000).map((c: any) => c.c); a.setControls({ per: 6_000_000 }); a.advance(3000); b.advance(3000); expect(a.tick().spot).toBe(b.tick().spot); expect(a.mk.M.slice(0, 2000).map((c: any) => c.c)).toEqual(p0); expect(a.mk.M[1000].v / v0).toBeCloseTo(2, 1); expect(a.contracts()!.want).toBe(6_000_000); expect(a.contracts()!.n / b.contracts()!.n).toBeGreaterThan(1.4); expect(a.contracts()!.n / b.contracts()!.n).toBeLessThan(2);
    const c = nas(9); c.actions.length = 0; const r = new SimSource(9, undefined, null, undefined, { def: D, fx: FX_DEFAULTS }); r.replay(a.steps, JSON.parse(JSON.stringify(a.actions))); expect(r.tick().spot).toBe(a.tick().spot); expect(r.contracts()).toEqual(a.contracts());
  });
});

describe('the account', () => {
  const flat = () => { const s = nas(12); const q = { ltp: 27900, bid: 27900, ask: 27900 }; s.mk.quote = (() => ({ mid: q.ltp, ...q })) as never; return { s, q, A: s.mk.A, set(p: number) { q.ltp = q.bid = q.ask = p; } }; };
  it('handover test 7: 1 lot from 27,900 to 27,950 is $50, and that many rupees at the rate of the start', () => {
    const P = nas(12), view = { spot: () => 27900, quote: () => ({ ltp: px, bid: px, ask: px }), T: () => 1, stamp: () => '22 Dec 10:00', cursor: () => 1, iname: () => 'NAS100', strict: true }; let px = 27900; const pap = P.mk.A; void view;
    const { place, closePos } = paper; expect(place(pap, view as never, { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' })).toBeNull(); px = 27950; closePos(pap, view as never, 'FUT'); const c = pap.closed[0]; expect(c.usd).toBe(50); expect(c.gross).toBeCloseTo(50 * RATE, 2); expect(c.charges).toBe(0); expect(pap.real).toBeCloseTo(50 * RATE, 6); expect(c.rate).toBe(RATE);
    px = 27900; expect(place(pap, view as never, { inst: { type: 'FUT' }, side: -1, lots: 0.3, type: 'MKT' })).toBeNull(); px = 27850; closePos(pap, view as never, 'FUT', 0.1); expect(pap.closed[0]).toMatchObject({ lots: 0.1, usd: 5 }); expect(pap.pos.FUT.q).toBe(-0.2); closePos(pap, view as never, 'FUT'); expect(pap.closed[0]).toMatchObject({ lots: 0.2, usd: 10 }); expect(pap.pos.FUT.q).toBe(0);
  });
  it('lots from 0.1 in steps of 0.1; margin 5% of the value; nothing beyond the free margin', () => {
    const s = nas(12), one1 = s.tick().spot * RATE * 0.05; for (const bad of [0, 0.04, -1, NaN]) expect(s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: bad, type: 'MKT' }).ok, String(bad)).toBe(false);
    const most = Math.floor(500_000 / one1 * 10) / 10; expect(s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: most + 0.2, type: 'MKT' }).message).toMatch(/^Not enough margin: this order needs about ₹/); expect(s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 0.5, type: 'MKT' }).ok).toBe(true); const m = s.marginAccount()!; expect(m.used).toBeCloseTo(0.5 * s.positionsDetailed()[0].ltp * RATE * 0.05, 2); expect(m.free).toBeCloseTo(m.equity - m.used, 6); expect(s.getBalance().available).toBe(Math.round(m.free)); expect(s.positionsDetailed()[0]).toMatchObject({ lots: 0.5, name: 'NAS100' });
  });
  it('square-off when equity falls below half of the used margin, and not before', () => {
    const { check, place } = paper, A = nas(12).mk.A; let px = 27900; const view = { spot: () => px, quote: () => ({ ltp: px, bid: px, ask: px }), T: () => 1, stamp: () => '', cursor: () => 1, iname: () => 'NAS100', strict: true } as never; expect(place(A, view, { inst: { type: 'FUT' }, side: 1, lots: 3.8, type: 'MKT' })).toBeNull(); const value = RATE;
    const edge = (() => { let p = px; while (500_000 + (p - 27900) * 3.8 * value >= 3.8 * p * value * 0.05 * 0.5) p--; return p; })(); px = edge + 1; check(A, view, px, px); expect(A.pos.FUT.q).toBe(3.8); const st = marginState(A, { quote: () => ({ ltp: edge, bid: edge, ask: edge }) } as never); expect(st.equity).toBeLessThan(st.used / 2); px = edge; check(A, view, px, px); expect(A.pos.FUT.q).toBe(0); expect(A.closed[0].exitWhy).toBe('Margin call'); expect(A.note.text).toMatch(/fell below half of the margin in use/);
  });
  it('the owner\'s numbers: rate, lot size and margin of a new market; anything else is refused', () => {
    expect(fxPrefsOf({ rate: 90, lot: 2, margin: 10, fee: 0.74, volume: 1e6 }, D)).toEqual({ rate: 90, lot: 2, margin: 10, fee: 0.74, volume: 1e6 }); expect(fxPrefsOf({ rate: 0, lot: 'x', margin: 90, fee: -1, volume: 5 }, D)).toEqual(FX_DEFAULTS); expect(FX_DEFAULTS).toMatchObject({ lot: 1, margin: 5, fee: 0, volume: 3_000_000 }); const s = nas(12, { rate: 90, lot: 2, margin: 10 }); expect(s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 0.2, type: 'MKT' }).ok).toBe(true); const p = s.positionsDetailed()[0]; expect(s.marginAccount()!.used).toBeCloseTo(0.2 * p.ltp * 180 * 0.1, 2); s.advance(400); const q = s.positionsDetailed()[0]; if (q) { expect(q.usd!).toBeCloseTo((q.ltp - q.avg) * 0.2 * 2, 6); expect(q.pnl).toBeCloseTo(q.usd! * 90, 6); }
  });
  it('the market goes on exactly the same after it was opened again, with its trades', () => {
    const a = nas(15); a.advance(300); a.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 1.4, type: 'MKT', bracket: { target: a.tick().spot + 200, stop: a.tick().spot - 200 } }); a.advance(390 * 20 * 2 + 77); const b = new SimSource(15, undefined, null, undefined, { def: D, fx: FX_DEFAULTS }); b.replay(a.steps, a.actions); b.restorePaper(a.paperSnapshot()); expect(b.tick()).toEqual(a.tick()); expect(b.closedTrades()).toEqual(a.closedTrades()); expect(b.marginAccount()).toEqual(a.marginAccount()); expect(b.atClose).toBe(a.atClose);
  });
  void flat;
  it('commission: so many dollars for one lot and one side, 0 unless the owner sets one; none of the Indian charges', () => {
    const s = nas(12, { fee: 0.74 }); s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 0.5, type: 'MKT' }); const p = s.positionsDetailed()[0]; expect(p.paid).toBeCloseTo(0.37 * RATE, 6); expect(p.toClose).toBeCloseTo(0.37 * RATE, 6); s.exitPosition('FUT', 0.2); s.exitPosition('FUT'); const [b, a] = s.closedTrades();
    expect(a.lots).toBe(0.2); expect(a.charges).toBeCloseTo(0.2 * 2 * 0.74 * RATE, 2); expect(b.charges).toBeCloseTo(0.3 * 2 * 0.74 * RATE, 2); expect(a.fees!.slice(1)).toEqual([0, 0, 0, 0, 0]); expect(s.mk.A.ch).toBeCloseTo(2 * 0.5 * 0.74 * RATE, 2); expect(s.marginAccount()!.balance).toBeCloseTo(500_000 + a.gross + b.gross - a.charges! - b.charges!, 1);
    const free = nas(12); free.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 0.5, type: 'MKT' }); free.exitPosition('FUT'); expect(free.closedTrades()[0].charges).toBe(0);
  });
  it('another rate or rule for a running market: only while nothing is open, and what is booked stays', () => {
    const s = nas(12); s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' }); s.advance(100); expect(s.setMoney({ rate: 100 })).toMatch(/^Close your position/); s.exitPosition('FUT'); const was = s.marginAccount()!.balance, c = s.closedTrades()[0]; expect(s.setMoney({ rate: 100, margin: 10, lot: 2 })).toBeNull();
    expect(s.marginAccount()!.balance).toBe(was); expect(s.closedTrades()[0]).toEqual(c); expect(s.fx).toMatchObject({ rate: 100, value: 200, usd: 2, margin: 0.1 }); s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 0.5, type: 'MKT' }); const p = s.positionsDetailed()[0]; expect(s.marginAccount()!.used).toBeCloseTo(0.5 * p.ltp * 200 * 0.1, 4); expect(s.setMoney({ rate: 95 })).not.toBeNull(); expect(s.fx!.rate).toBe(100);
  });
  it('a margin call comes at the same step at every speed', () => {
    const run = (n: number) => { const s = nas(21); s.setCapital(130_000); s.advance(200); const r = s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 0.9, type: 'MKT' }); expect(r.ok, r.message ?? '').toBe(true); for (let i = 0; i < 390 * 20 * 6; i += n) s.advance(n); return s.closedTrades().map(c => [c.exitWhy, c.closedAt, c.exit]); };
    const slow = run(1); expect(slow.length).toBe(1); expect(slow[0][0]).toBe('Margin call'); expect(run(600)).toEqual(slow);
  });
});

describe('Bar Replay', () => {
  it('has the dollar account of its market, closes at the early close, and knows no margin beyond it', () => {
    const s = nas(31), r = new ReplaySource(s, 500_000); expect(r.fx).toMatchObject({ rate: RATE, usd: 1, margin: 0.05 }); expect(r.chartFeed().label).toBe('NAS100 SIM'); expect(r.def.id).toBe('nas100'); expect(r.atEnd).toBe(true);
    const g = s.mk.gAt(Date.UTC(2026, 2, 9, 13, 30)); r.seek(s.mk.idxOfG(g + 30)); expect(r.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 0.7, type: 'MKT' }).ok).toBe(true); expect(r.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 9, type: 'MKT' }).message).toMatch(/^Not enough margin/); r.step('minute'); r.step('minute'); r.exitPosition('FUT'); const c = r.closedTrades()[0] as ClosedTrade & { usd: number };
    expect(c.lots).toBe(0.7); expect(c.usd).toBeCloseTo((c.exit - c.entry) * 0.7, 2); expect(c.gross).toBeCloseTo((c.exit - c.entry) * 0.7 * RATE, 1); expect(s.closedTrades()).toEqual([]); expect(r.marginAccount()!.balance).toBeCloseTo(500_000 + c.gross, 1);
    const short = s.mk.days.findIndex((_, d) => d > s.mk.INTRA0 && s.mk.lenOf(d) === 210), end = s.mk.idxOfG(short * 390 + 209); r.goForward(end - 1 < r.rm.curIdx() ? r.rm.curIdx() : end - 1); const t = new ReplaySource(s, 500_000); t.seek(end - 1); expect(t.atClose).toBe(false); t.step('minute'); expect(t.atClose).toBe(true); expect(t.sessionSeconds()).toBeNull(); t.step('minute'); expect(t.atClose).toBe(false); expect(t.rm.now()).toMatchObject({ d: short + 1, m: 0 });
  });
  it('a margin call inside a minute is found, the same one when it is played tick by tick and at once', () => {
    const s = nas(33, { margin: 1 }), M = s.mk.M as { g: number; d: number; m: number; l: number; c: number }[]; let at = -1; for (let i = s.mk.M.length - 60_000; i < s.mk.M.length - 2000 && at < 0; i++) if (M[i].m > 5 && M[i].m < 300 && M[i].c - Math.min(...M.slice(i, i + 80).map(b => b.l)) > 220) at = i; expect(at).toBeGreaterThan(0);
    const run = (how: (r: ReplaySource) => void) => { const r = new ReplaySource(s, Math.round(0.3 * M[at].c * RATE * 0.0102)); r.seek(at); expect(r.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 0.3, type: 'MKT' }).ok).toBe(true); how(r); return r.closedTrades().map(c => [c.exitWhy, c.exit, c.closedAt]); };
    const once = run(r => r.goForward(at + 100)), ticks = run(r => { for (let i = 0; i < 130 && r.positionsDetailed().length; i++) r.rm.ticks(97); }); expect(once.length).toBe(1); expect(once[0][0]).toBe('Margin call'); expect(ticks).toEqual(once);
  });
});

describe('the time axis', () => {
  it('counts the candles still to come in the sessions of this market, also on a day that ends early', () => {
    const s = nas(5), f = s.chartFeed(), short = s.mk.days.findIndex((_, d) => d > s.mk.LIVE0 && s.mk.lenOf(d) === 210); setSession(f.DAY, f.dayLen, f.step);
    try {
      expect(tfMinutes('D')).toBe(390); expect(spanText(390)).toBe('1d'); expect(tickP(27_853.4)).toBe(27_853); const g = short * 390;
      expect(gAfter(g, 3, 60)).toBe(g + 180); expect(gAfter(g, 4, 60)).toBe(g + 390); expect(gAfter(g - 390, 7, 60)).toBe(g); expect(gAfter(g + 390, -1, 60)).toBe(g + 180);      // 3.5 hours: four candles of one hour
      for (const span of [1, 5, 60, 240]) for (const k of [0, 1, 7, 100, 2.5]) expect(candlesAfter(g - 390, gAfter(g - 390, k, span), span)).toBeCloseTo(k, 6);
    } finally { setSession(); }
    expect(tfMinutes('D')).toBe(375); expect(tickP(24_120.03)).toBe(24_120.05); expect(gAfter(375 * 9, 7, 60)).toBe(375 * 10);
  });
});

describe('patches', () => {
  it('no option: a long patch buys, a short one sells; lots by risk and margin in steps of 0.1; the end 15 minutes before the close', () => {
    const s = nas(12), m = s.patchMarket(), g = m.now, S = m.spot, pts = newPatchPoints('long', { g, p: S }, 2, m.day, m.stop, m.dayLen); expect(pts[2].p).toBe(S - 40); expect(pts[1].p).toBe(S + 80); expect(pts[1].g % 390).toBe(375);
    const r = planPatch({ side: 'long', g0: g, g1: pts[1].g, en: S, tp: S + 80, sl: S - 40 }, undefined, m, { minLoss: 20_000, maxLoss: 30_000, rr: 2, charges: true }); expect(r.c).toMatchObject({ type: 'FUT', side: 'buy' }); const byRisk = Math.floor(30_000 / (40 * RATE) * 10) / 10, byMoney = Math.floor(500_000 / (S * RATE * 0.05) * 10) / 10; expect(r.lots).toBeCloseTo(Math.min(byRisk, byMoney), 9); expect(r.tpNet).toBe(Math.round(80 * r.lots * RATE)); expect(r.slNet).toBe(Math.round(-40 * r.lots * RATE)); expect(r.rr).toBeCloseTo(2, 3);
    const day = s.mk.LIVE0 + 2; expect(s.mk.lenOf(day)).toBe(210); expect(newPatchPoints('long', { g: day * 390 + 5, p: S }, 2, 390, 40, m.dayLen)[1].g).toBe(day * 390 + 195);
  });
  it('NIFTY stays as it was: options by default, 30 points, 15:15', () => { const s = new SimSource(5), m = s.patchMarket(); expect(m.fx).toBeUndefined(); expect(planPatch({ side: 'long', g0: m.now, g1: m.now + 60, en: m.spot, tp: m.spot + 60, sl: m.spot - 30 }, undefined, m, { minLoss: 20_000, maxLoss: 30_000, rr: 2, charges: true }).c.type).toBe('CE'); expect(newPatchPoints('long', { g: 375 * 10, p: 100 }, 2)[1]).toEqual({ g: 3750 + 360, p: 160 }); expect(s.contracts()).toBeNull(); expect(s.fx).toBeNull(); expect(s.def.id).toBe('nifty'); });
});

describe('the journal and where things are saved', () => {
  it('R from the patch of the trade, in the points of this market; $ and the rate in the file for Excel', () => {
    const s = nas(12); s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 0.5, type: 'MKT' }); const p = s.positionsDetailed()[0]; s.advance(60); s.exitPosition('FUT'); const t = s.closedTrades(), stops = plannedStops(t, [{ patch: { pos: { key: 'FUT', in: p.avg, sl: p.avg - 40, n: p.n! } } }]);
    expect(stops).toEqual({ [t[0].id]: 40 }); expect(rMultiple(t[0], { ...JOURNAL_ENTRY.defaults(), plannedSlPts: 40 })).toBe(Math.round(t[0].pts / 40 * 100) / 100 || 0);
    const x = rowOfSim(t[0], { book: 'sim', key: 'a', note: '', from: 'NAS100 SIM', market: 'nas100', e: undefined, stop: stops[t[0].id] }), [head, row] = rowsCsv([x], true, 'Asia/Kolkata').split('\r\n').map(r => r.replace('\uFEFF', '').split(',')), of = (n: string) => row[head.indexOf(n)]; expect(x.r).toBe(Math.round(t[0].pts / 40 * 100) / 100 || 0);
    expect([of('Symbol'), of('Money'), Number(of('Gross in that money')), Number(of('Rs for one')), Number(of('Gross Rs'))]).toEqual(['NAS100', '$', t[0].usd, RATE, t[0].gross]); expect(rowsCsv([{ ...x, cur: '₹' }], true, 'Asia/Kolkata')).not.toContain('Gross in that money');
  });
  it('NIFTY keeps its place, NAS100 has its own', () => { expect(worldPath()).toBe(PATHS.world); expect(worldPath('nifty')).toBe('sim/worlds/default'); expect(worldPath('nas100')).toBe('sim/worlds/nas100'); });
});

describe('labels on the price axis', () => {
  const T = (y: number, txt: string) => ({ y, col: '#000', txt });
  it('never cover each other; the last price stays, the others move just so far', () => {
    const r = placeTags([T(100, 'a'), T(104, 'b'), T(96, 'c'), T(300, 'd')], { y: 102, low: 27, txt: 'last' }), y = Object.fromEntries(r.map(t => [t.txt, t.y])); expect(y).toEqual({ a: 84, c: 66, b: 138, d: 300 });
    const all = [...r.map(t => [t.y - 9, t.y + 9]), [93, 129]].sort((a, b) => a[0] - b[0]); for (let i = 1; i < all.length; i++) expect(all[i][0]).toBeGreaterThanOrEqual(all[i - 1][1]);
  });
  it('the same price is written once; without a last price they are stacked downwards; one that would go too far stays under the others', () => {
    expect(placeTags([T(100, 'x'), T(100, 'x'), T(101, 'last')], { y: 101, low: 9, txt: 'last' })).toEqual([{ y: 83, col: '#000', txt: 'x' }]); expect(placeTags([T(50, 'a'), T(55, 'b')], null).map(t => t.y)).toEqual([50, 68]);
    const many = placeTags(Array.from({ length: 9 }, (_, i) => T(200 + i, 'n' + i)), null); expect(many.filter(t => Number(t.txt.slice(1)) + 200 === t.y).length).toBeGreaterThan(1); expect(many.length).toBe(9);
  });
});
