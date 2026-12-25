// NIFTY's futures and options after 15:30 (0.60.0): 15:40 since 3 August 2026, 15:45 since 7 December 2026, in markets that begin now. The index closes at 15:30; what expires on a day ends then.
import { describe, expect, it } from 'vitest';
import { SimSource } from '../src/core/data/SimSource';
import { ReplaySource } from '../src/core/data/ReplaySource';
import { MARKETS, NIFTY_LATE, defOf, foMinutes, sessionOf } from '../src/core/markets';
import { doneBy } from '../src/core/arena/optionMarket';
import { TICKS } from '../src/core/sim/ticks';

/* eslint-disable @typescript-eslint/no-explicit-any */
const sim = (seed = 7) => { const s = new SimSource(seed, () => 0, null, undefined, { def: NIFTY_LATE }); s.setControls({ smart: true, fut: 33_000, opt: 48_000, iv: true, prints: true, spread: true } as any); return s; };
const iso = (s: SimSource, d: number) => { const x = s.mk.days[d]; return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
/** Runs to a minute of the session of a live day (k: 0 is the first one). */
const to = (s: SimSource, k: number, m: number) => { const mk = s.mk as any, want = mk.dayStart(k) + m * 20; s.advance(want - mk.eng.step); };

describe('the hours', () => {
  it('follow the date', () => {
    expect(['2026-07-31', '2026-08-03', '2026-12-04', '2026-12-07'].map(foMinutes)).toEqual([375, 385, 385, 390]); expect(['2026-07-31', '2026-08-03', '2026-12-07'].map(d => sessionOf(NIFTY_LATE, d))).toEqual([375, 385, 390]);
    expect(defOf('nifty')).toBe(MARKETS.nifty); expect(defOf(null, true)).toBe(NIFTY_LATE); expect(defOf('nas100', true)).toBe(MARKETS.nas100); expect(MARKETS.nifty.minutes).toBe(375);
  });
  it('are those of the years before, too: calm minutes after 15:30, nothing after the close', () => {
    const s = sim(), mk = s.mk as any, M = mk.M as any[], by = new Map<number, any[]>(); for (const b of M) { if (!by.has(b.d)) by.set(b.d, []); by.get(b.d)!.push(b); }
    let late = 0, noon = 0, vl = 0, vn = 0, days = 0; for (const [d, l] of by) { if (d >= mk.LIVE0) continue; expect(l.length, iso(s, d)).toBe(foMinutes(iso(s, d))); if (l.length > 375) { days++; const w = (a: number, z: number) => { let q = 0, v = 0; for (let i = a; i < z; i++) { q += Math.log(l[i].c / l[i].o) ** 2; v += l[i].v; } return [q / (z - a), v / (z - a)]; }; const [a, va] = w(375, l.length), [b, vb] = w(180, 240); late += a; noon += b; vl += va; vn += vb; } }
    expect(days).toBeGreaterThan(75); expect(Math.sqrt(late / noon)).toBeGreaterThan(0.3); expect(Math.sqrt(late / noon)).toBeLessThan(0.55); expect(vl / vn).toBeGreaterThan(0.25); expect(vl / vn).toBeLessThan(0.55);
  });
});

describe('a new SIM market', () => {
  it('begins on 7 December, the first day with these hours in the real market, and closes at 15:45', () => {
    const s = sim(), mk = s.mk as any; expect(iso(s, mk.LIVE0)).toBe('2026-12-07'); expect([-1, 0, 4, 5].map(k => mk.lenOf(mk.LIVE0 + k))).toEqual([385, 390, 390, 390]);
    to(s, 0, 389); expect(s.atClose).toBe(false); to(s, 0, 390); expect(s.atClose).toBe(true); expect(s.tick().clock).toBe('15:45:00'); expect(s.session().nextOpen).toMatch(/0?8 Dec 09:15/); expect(mk.eng.step).toBe(7800); s.advance(1); expect(mk.now()).toMatchObject({ d: mk.LIVE0 + 1, m: 0 });
    // a holiday (25 December) and a weekend stay closed
    to(s, 14, 10); expect(iso(s, mk.now().d)).toBe('2026-12-28');
  });
  it('an option of the day is settled at the price of 15:30 and trades no more; the next one trades on', () => {
    const s = sim(), mk = s.mk as any; to(s, 1, 345); const [today, next] = s.expiryList(); expect(today.d).toBe(mk.LIVE0 + 1); const K = Math.round(s.tick().spot / 50) * 50 - 200;
    expect(s.placeOrder({ instrument: { type: 'CE', strike: K, expiry: today.d }, side: 1, lots: 1, type: 'MKT' }).ok).toBe(true); expect(s.placeOrder({ instrument: { type: 'CE', strike: K, expiry: next.d }, side: 1, lots: 1, type: 'MKT' }).ok).toBe(true);
    s.placeOrder({ instrument: { type: 'PE', strike: K - 500, expiry: today.d }, side: 1, lots: 1, type: 'LMT', price: 0.05 } as any);
    to(s, 1, 385); const at = (mk.M as any[]).find(b => b.d === mk.LIVE0 + 1 && b.m === 374).c, gone = s.closedTrades().find((t: any) => t.inst.exp === today.d) as any; expect(gone, 'settled').toBeTruthy(); expect(gone.exit).toBeCloseTo(Math.max(0, at - K), 2); expect(gone.closedAt).toMatch(/15:29|15:30/); expect(gone.exitWhy).toMatch(/Expiry settlement/);
    expect(s.positionsDetailed().map((p: any) => p.exp)).toEqual([next.d]); expect(s.openOrders().length).toBe(0); expect(s.expiryList()[0].d).toBe(next.d);
  });
  it('after 15:30 there is a little trade, in both', () => {
    const s = sim(3), mk = s.mk as any; to(s, 5, 375); const a = s.turnover()!; to(s, 5, 390); const b = s.turnover()!; expect(b[0]).toBeGreaterThan(a[0]); expect(b[2]).toBeGreaterThan(a[2]); expect((b[0] - a[0]) / b[0]).toBeLessThan(0.04); expect((b[2] - a[2]) / b[2]).toBeLessThan(0.04); expect(mk.now().m).toBe(389); expect(doneBy(375 * 300)).toBeCloseTo(1, 9); expect(doneBy(390 * 300)).toBeGreaterThan(1);
    const q = s.getOptionChain(s.expiryList()[0].d).rows[0]; expect(q).toBeTruthy(); expect(s.expiryList().every(e => e.d > mk.now().d)).toBe(true);
  });
  it('is the same market when it is opened again', () => {
    const s = sim(11), mk = s.mk as any; to(s, 6, 200); s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' }); const t = new SimSource(11, () => 0, null, undefined, { def: NIFTY_LATE }); t.replay(s.steps, s.actions); const u = t.mk as any;
    expect(u.eng.step).toBe(mk.eng.step); expect(u.M.length).toBe(mk.M.length); expect(u.M[u.M.length - 1]).toMatchObject({ g: mk.M[mk.M.length - 1].g, c: mk.M[mk.M.length - 1].c }); const e = s.expiryList()[0].d, K = s.getOptionChain(e).atm; expect((t.mk as any).quote({ type: 'CE', K, exp: e }).mid).toBe(mk.quote({ type: 'CE', K, exp: e }).mid);
  });
  it('time does not run for the prices of later options between 15:30 and 15:45', () => {
    const s = sim(5), mk = s.mk as any; to(s, 5, 360); const e = s.expiryList()[1].d, T = (m: number) => mk.timeAt(e, (mk.LIVE0 + 5) * mk.DAY + m); expect(T(374)).toBe(T(389)); expect(T(200)).toBeGreaterThan(T(374)); expect(mk.timeAt(e, (mk.LIVE0 + 6) * mk.DAY)).toBeLessThan(T(389));
  });
});

describe('Bar Replay on such a market', () => {
  it('shows the minutes after 15:30, and settles at 15:30', () => {
    const s = sim(9), mk = s.mk as any; to(s, 3, 100); const R = new ReplaySource(s, 500_000), g = (d: number, m: number) => d * mk.DAY + m, tue = mk.LIVE0 + 1; R.seek(mk.idxOfG(g(tue, 340))); expect((R.mk as any).now()).toMatchObject({ d: tue, m: 340 }); const e = R.expiryList()[0].d; expect(e).toBe(tue); const K = Math.round(R.tick().spot / 50) * 50 - 300;
    expect(R.placeOrder({ instrument: { type: 'CE', strike: K, expiry: e }, side: 1, lots: 1, type: 'MKT' }).ok).toBe(true); R.goForward(mk.idxOfG(g(tue, 384))); expect((R.mk as any).now()).toMatchObject({ d: tue, m: 384 }); expect(R.positionsDetailed()).toEqual([]); expect(R.expiryList()[0].d).toBeGreaterThan(tue);
    const h = R.getHistory(60); expect(h[h.length - 1].m).toBe(360); expect(h[h.length - 1].c).toBe(R.tick().spot);
    const x = (R.closedTrades() as any[])[0], at = mk.M[mk.idxOfG(g(tue, 374))].c; expect(x.exitWhy).toMatch(/Expiry settlement/); expect(x.exit).toBeCloseTo(Math.max(0, at - K), 2); expect(x.closedAt).toMatch(/15:30$/);
  });
  it('the same with an order that waits, tick by tick; the next expiry is bought after 15:30', () => {
    const s = sim(9), mk = s.mk as any; to(s, 3, 100); const R = new ReplaySource(s, 500_000), g = (d: number, m: number) => d * mk.DAY + m, tue = mk.LIVE0 + 1, rm = R.mk as any; R.seek(mk.idxOfG(g(tue, 372))); const [e, n] = R.expiryList(), K = Math.round(R.tick().spot / 50) * 50 - 300, at = mk.M[mk.idxOfG(g(tue, 374))].c, buy = (exp: number, more = {}) => R.placeOrder({ instrument: { type: 'CE', strike: K, expiry: exp }, side: 1, lots: 1, type: 'MKT', ...more } as any);
    expect(buy(e.d).ok).toBe(true); expect(buy(e.d, { type: 'LMT', price: 0.05 }).ok).toBe(true); expect(buy(n.d, { type: 'LMT', price: 0.05 }).ok).toBe(true); rm.ticks(TICKS * 2 - 20); expect(rm.now().m).toBe(374); expect(R.positionsDetailed()).toHaveLength(1); expect(R.openOrders()).toHaveLength(2); rm.ticks(20); expect(R.positionsDetailed()).toEqual([]); expect(R.openOrders()).toHaveLength(1);
    const x = (R.closedTrades() as any[])[0]; expect(x.exit).toBeCloseTo(Math.max(0, at - K), 2); rm.ticks(TICKS * 3); expect(rm.now().m).toBe(377); expect(buy(e.d).ok).toBe(false); expect(buy(n.d).ok).toBe(true); R.goForward(mk.idxOfG(g(tue + 1, 5))); expect(R.positionsDetailed().map((p: any) => p.exp)).toEqual([n.d]);
  });
});
