// What expires is settled at the average of NIFTY from 15:00 to 15:30 (0.62.0), in markets that begin now: the prices of these options on their last afternoon, SIM, Bar Replay and patches.
import { describe, expect, it } from 'vitest';
import { SimSource } from '../src/core/data/SimSource';
import { ReplaySource } from '../src/core/data/ReplaySource';
import { MARKETS, NIFTY_LATE, NIFTY_MEAN, defOf, defOfCup } from '../src/core/markets';
import { SIM_VOL, averaged, bsFull, modelOf, optionQuote, settledValue, settledWhy } from '../src/core/sim/pricing';
import { TICKS } from '../src/core/sim/ticks';

/* eslint-disable @typescript-eslint/no-explicit-any */
const sim = (seed = 7, def = NIFTY_MEAN) => { const s = new SimSource(seed, () => 0, null, undefined, { def }); s.setControls({ smart: true, fut: 33_000, opt: 48_000, iv: true, prints: true, spread: true } as any); return s; };
/** Runs to a step of the session of a live day (k: 0 is the first one, a Monday; 1 is the first expiry). */
const to = (s: SimSource, k: number, m: number, more = 0) => { const mk = s.mk as any, want = mk.dayStart(k) + m * 20 + more; s.advance(want - mk.eng.step); };
/** The average from 15:00 to 15:30 of a day, from its candles alone. */
const mean = (mk: any, d: number) => { const l = (mk.M as any[]).filter(b => b.d === d && b.m >= 345 && b.m < 375).map(b => b.c as number); expect(l).toHaveLength(30); return Math.round(l.reduce((a, b) => a + b, 0) / 30 * 20) / 20; };
const buy = (s: any, type: 'CE' | 'PE', strike: number, expiry: number, more = {}) => s.placeOrder({ instrument: { type, strike, expiry }, side: 1, lots: 1, type: 'MKT', ...more });

describe('which expiries', () => {
  it('those of days on which the exchange settles, or settled, at this average', () => {
    expect(['2024-01-25', '2026-07-28', '2026-08-04', '2026-12-01', '2026-12-08'].map(d => NIFTY_MEAN.mean!(d))).toEqual([true, true, false, false, true]);
    expect(defOf('nifty', true)).toBe(NIFTY_LATE); expect(defOf('nifty', true, true)).toBe(NIFTY_MEAN); expect(defOf('nas100', true, true)).toBe(MARKETS.nas100); expect(NIFTY_LATE.mean).toBeUndefined(); expect([4, 5, 6].map(gen => defOfCup({ gen }))).toEqual([MARKETS.nifty, NIFTY_LATE, NIFTY_MEAN]);
    const s = sim(3), mk = s.mk as any, day = (i: string) => (mk.days as Date[]).findIndex(d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === i); expect(['2026-07-28', '2026-11-24', '2026-12-08'].map(i => mk.means(day(i)))).toEqual([true, false, true]); expect((sim(3, NIFTY_LATE).mk as any).means(day('2026-12-08'))).toBe(false);
  });
});

describe('the price of such an option', () => {
  const B = { ...SIM_VOL, late: 0 }, P = modelOf(B), Y = 375 * 252, c = (m: number) => (P.time(0, 0, m - 1) - P.time(0, 0, m)) * Y;      // how much minute m counts, from the model of before
  it('has the time of an average: worked out here a second time, from the covariances of the 30 closing prices', () => {
    const M = averaged(P, () => true, () => 0);
    for (const m of [0, 200, 344, 345, 350, 360, 372, 373]) { let v = 0; for (let a = 345; a < 375; a++) for (let b = 345; b < 375; b++) for (let j = m + 1; j <= Math.min(a, b); j++) v += (j ? c(j) : 0) / 900; expect(M.time(0, 0, m) * Y, String(m)).toBeCloseTo(v, 6); }
    expect(M.time(0, 0, 374)).toBe(0); expect(M.time(0, 0, 345)).toBeLessThan(P.time(0, 0, 345) * 0.35);
    const lost = (P.time(0, 0, 100) - M.time(0, 0, 100)); expect(P.time(3, 0, 100) - M.time(3, 0, 100)).toBeCloseTo(lost, 9); expect(P.time(3, 2, 100) - M.time(3, 2, 100)).toBeCloseTo(lost, 9);      // the same minutes are missing on the days before
    const none = averaged(P, () => false, () => 0); expect([10, 350].map(m => none.time(0, 0, m))).toEqual([10, 350].map(m => P.time(0, 0, m))); expect(none.end!(24000, 0, 0, 350)).toBeNull();
  });
  it('is that of an option on the average which NIFTY is on its way to', () => {
    const l = Array.from({ length: 30 }, (_, i) => 24000 + i * 2), sum = (_: number, m: number) => l.slice(0, m - 345).reduce((a, b) => a + b, 0), M = averaged(P, () => true, sum), end = (S: number, m: number) => M.end!(S, 5, 5, m)!;
    expect(M.end!(24000, 5, 5, 344)).toBeNull(); expect(M.end!(24000, 5, 4, 380)).toBeNull(); expect(end(24100, 345)).toEqual({ F: 24100, w: 1 }); const x = end(24100, 355); expect(x.F).toBeCloseTo((sum(0, 355) + 20 * 24100) / 30, 9); expect(x.w).toBeCloseTo(20 / 30, 9); expect(end(9, 375)).toEqual({ F: sum(0, 375) / 30, w: 0 }); expect(M.end!(9, 5, 6, 3)).toEqual(end(9, 375));
    for (const m of [350, 362, 371]) for (const K of [23950, 24050]) for (const type of ['CE', 'PE'] as const) { const q = optionQuote(type, K, 5, 24060, 5, m, 0.13, M, 1), up = optionQuote(type, K, 5, 24061, 5, m, 0.13, M, 1), F = end(24060, m).F; expect(q.mid).toBeCloseTo(Math.max(0.05, Math.round(bsFull(F, K, M.time(5, 5, m), q.iv!, type).p * 20) / 20), 9); expect(Math.abs(q.delta!)).toBeLessThanOrEqual(end(24060, m).w + 1e-9); expect(up.mid - q.mid).toBeCloseTo(q.delta!, 0); expect(q.bid).toBeLessThanOrEqual(q.mid); expect(q.ask).toBeGreaterThanOrEqual(q.mid); }
    const last = optionQuote('CE', 23900, 5, 24060, 5, 374, 0.13, M, 1); expect(last.expired).toBe(true); expect(last.mid).toBeCloseTo(Math.round((end(24060, 374).F - 23900) * 20) / 20, 9);
  });
  it('in a plan NIFTY goes there in a straight line: the same as walking it minute by minute', () => {
    const l = [24010, 24030, 24020], sum = (_: number, m: number) => l.slice(0, Math.max(0, m - 345)).reduce((a, b) => a + b, 0), M = averaged(P, () => true, sum), now = 348, S0 = 24040;      // 15:03: three minutes are over
    for (const [at, S] of [[353, 24100], [370, 23900], [374, 24040], [348, 24080]] as const) { const walk = [...l]; for (let m = now; m < 375; m++) walk.push(m >= at ? S : S0 + (S - S0) * (m - now + 1) / (at - now + 1)); expect(M.end!(S, 5, 5, at, S0, at - now)!.F, String(at)).toBeCloseTo(walk.reduce((a, b) => a + b, 0) / 30, 6); }
    const far = averaged(P, () => true, () => 0), walk = Array.from({ length: 30 }, (_, j) => (345 + j >= 360 ? 24200 : 24000 + 200 * (500 - 360 + 345 + j + 1) / 501)); expect(far.end!(24200, 6, 6, 360, 24000, 500)!.F).toBeCloseTo(walk.reduce((a, b) => a + b, 0) / 30, 6);      // from the day before
  });
  it('is settled to 0.05, and says so', () => {
    expect(settledValue({ type: 'CE', K: 23900 }, 23941.35, 1)).toBe(41.35); expect(settledValue({ type: 'PE', K: 23900 }, 23941.35, 1)).toBe(0); expect(settledValue({ type: 'PE', K: 24000 }, null, 23941.37)).toBeCloseTo(58.63, 9); expect(settledWhy(23941.35)).toBe('Expiry settlement (average 23,941.35)'); expect(settledWhy(null)).toBe('Expiry settlement (intrinsic value)');
  });
});

describe('a new SIM market', () => {
  it('settles an option at the average of the 30 minutes, not at the last price; the prices of the next expiry do not change with it', () => {
    let far = 0; for (const seed of [1, 2, 3, 4]) {
      const s = sim(seed), mk = s.mk as any; to(s, 1, 330); const [e, n] = s.expiryList(), K = Math.round(s.tick().spot / 50) * 50; expect(e.d).toBe(mk.LIVE0 + 1); for (const type of ['CE', 'PE'] as const) expect(buy(s, type, K, e.d).ok).toBe(true); expect(buy(s, 'CE', K, n.d).ok).toBe(true);
      expect(s.settling(e.d)).toBeNull(); to(s, 1, 380); const A = mean(mk, e.d), last = mk.M[mk.idxOfG(e.d * mk.DAY + 374)].c, out = s.closedTrades() as any[]; expect(out).toHaveLength(2); far = Math.max(far, Math.abs(A - last));
      for (const t of out) { expect(t.exit).toBeCloseTo(Math.max(0, t.inst.type === 'CE' ? A - K : K - A), 2); expect(t.exitWhy).toBe(`Expiry settlement (average ${A.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`); expect(t.closedAt).toMatch(/15:29|15:30/); } expect(out.reduce((a, t) => a + t.exit, 0)).toBeCloseTo(Math.abs(A - K), 2);
      expect(s.positionsDetailed().map((p: any) => p.exp)).toEqual([n.d]); expect(s.settling(e.d)).toBeNull();
    } expect(far).toBeGreaterThan(5);
  });
  it('comes to that price without a jump: every change of an option is what its delta says, and the last one is the settlement', () => {
    const s = sim(12), mk = s.mk as any; to(s, 1, 340); const e = s.expiryList()[0].d, K = Math.round(s.tick().spot / 50) * 50, all = [K - 200, K - 50, K, K + 50, K + 200].flatMap(k => (['CE', 'PE'] as const).map(type => ({ type, K: k, exp: e }))), look = () => all.map(i => mk.quote(i)); let was = look(), S = s.tick().spot, most = 0;
    for (let i = 0; i < 700; i++) { s.advance(1); if (mk.eng.step >= mk.dayStart(1) + 375 * 20) break; const now = look(), T = s.tick().spot; now.forEach((q, j) => { const by = Math.abs(q.mid - was[j].mid - (was[j].delta + q.delta) / 2 * (T - S)); most = Math.max(most, by); }); was = now; S = T; }
    expect(most).toBeLessThan(3.5); const A = mean(mk, e); all.forEach((i, j) => expect(was[j].mid, `${i.K} ${i.type}`).toBeCloseTo(Math.max(0.05, i.type === 'CE' ? A - i.K : i.K - A), 0)); expect(was.every(q => q.expired)).toBe(true); expect(was.every(q => Math.abs(q.delta) < 0.04)).toBe(true);
  });
  it('shows the average as it grows, from 15:00 to 15:30 and only for this expiry', () => {
    const s = sim(5), mk = s.mk as any; to(s, 1, 344); const [e, n] = s.expiryList(); expect(s.settling(e.d)).toBeNull(); to(s, 1, 352, 7); const l = (mk.M as any[]).filter(b => b.d === e.d && b.m >= 345).map(b => b.c), x = s.settling(e.d)!; expect(l).toHaveLength(8); expect(x.avg).toBeCloseTo(l.reduce((a, b) => a + b, 0) / 8, 9); expect([x.from, x.to]).toEqual(['15:00', '15:30']); expect(s.settling(n.d)).toBeNull();
    to(s, 1, 374, 19); expect(s.settling(e.d)!.avg).toBeCloseTo((mk.M as any[]).filter(b => b.d === e.d && b.m >= 345).reduce((a, b) => a + b.c, 0) / 30, 9); expect(sim(5, NIFTY_LATE).settling(e.d)).toBeNull();
  });
  it('is the same market when it is opened again in that half hour, and the option market with it', () => {
    const s = sim(11), mk = s.mk as any; to(s, 1, 361, 3); const e = s.expiryList()[0].d, K = s.getOptionChain(6).atm, t = new SimSource(11, () => 0, null, undefined, { def: NIFTY_MEAN }); t.replay(s.steps, s.actions); const u = t.mk as any;
    for (const k of [K - 100, K, K + 100]) for (const type of ['CE', 'PE'] as const) expect(u.quote({ type, K: k, exp: e })).toEqual(mk.quote({ type, K: k, exp: e })); expect(t.settling(e)).toEqual(s.settling(e));
  });
  it('a market of before keeps NIFTY’s last price, for its prices and its settlement', () => {
    const a = sim(8), b = sim(8, NIFTY_LATE), A = a.mk as any, O = b.mk as any; for (const s of [a, b]) to(s, 1, 300); expect(A.M.length).toBe(O.M.length); expect(A.M.at(-1).c).toBe(O.M.at(-1).c); const [e, n] = b.expiryList(), K = Math.round(b.tick().spot / 50) * 50;
    const q = (mk: any, exp: number) => mk.quote({ type: 'CE', K, exp }).mid; expect(q(A, e.d)).toBeLessThan(q(O, e.d)); expect(q(A, n.d)).toBeLessThanOrEqual(q(O, n.d)); expect(q(O, n.d) - q(A, n.d)).toBeLessThan(3); buy(a, 'CE', K - 300, e.d); buy(b, 'CE', K - 300, e.d); for (const s of [a, b]) to(s, 1, 376); expect(A.M.at(-1).c).toBe(O.M.at(-1).c);      // the same way of NIFTY: only the options know of it
    expect((b.closedTrades()[0] as any).exit).toBeCloseTo(O.M[O.idxOfG(e.d * O.DAY + 374)].c - K + 300, 2); expect((a.closedTrades()[0] as any).exit).toBeCloseTo(mean(A, e.d) - K + 300, 2); expect(b.closedTrades()[0].exitWhy).toBe('Expiry settlement (intrinsic value)');
  });
});

describe('Bar Replay on such a market', () => {
  const start = (m: number, seed = 9) => { const s = sim(seed), mk = s.mk as any; to(s, 3, 100); const R = new ReplaySource(s, 500_000), tue = mk.LIVE0 + 1, g = (d: number, x: number) => mk.idxOfG(d * mk.DAY + x); R.seek(g(tue, m)); return { s, mk, R, rm: R.mk as any, tue, g, K: Math.round(R.tick().spot / 50) * 50 }; };
  it('has the prices that the market had, minute by minute', () => {
    const { R, rm, tue, K } = start(340), s = sim(9), mk = s.mk as any; for (const m of [340, 345, 352, 366, 373, 374]) { to(s, 1, m + 1, -1); s.advance(1); if (m < 374) { R.goForward(rm.M.findIndex((b: any) => b.d === tue && b.m === m)); for (const type of ['CE', 'PE'] as const) for (const k of [K - 100, K, K + 50]) { const a = R.quote({ type, strike: k, expiry: tue }), b = mk.quote({ type, K: k, exp: tue }); expect(a.delta, `${m} ${k} ${type}`).toBeCloseTo(b.delta, 3); expect(Math.abs(a.bid + a.ask - b.bid - b.ask) / 2).toBeLessThan(0.3); } const x = R.settling(tue), y = s.settling(tue); if (y) expect(x!.avg).toBeCloseTo(y.avg, 9); else expect(x).toBeNull(); } }
  });
  it('settles at the average, candle by candle and tick by tick, with an order that waits', () => {
    const a = start(340); expect(buy(a.R, 'CE', a.K - 200, a.tue).ok).toBe(true); a.R.goForward(a.g(a.tue, 384)); const A = mean(a.mk, a.tue), x = (a.R.closedTrades() as any[])[0]; expect(a.R.positionsDetailed()).toEqual([]); expect(x.exit).toBeCloseTo(Math.max(0, A - a.K + 200), 2); expect(x.exitWhy).toMatch(/^Expiry settlement \(average /);
    const b = start(372); expect(buy(b.R, 'PE', b.K + 300, b.tue).ok).toBe(true); expect(buy(b.R, 'CE', b.K, b.tue, { type: 'LMT', price: 0.05 }).ok).toBe(true); b.rm.ticks(TICKS * 2 - 1); expect(b.R.positionsDetailed()).toHaveLength(1); b.rm.ticks(1); expect(b.R.positionsDetailed()).toEqual([]); expect(b.R.openOrders()).toEqual([]); expect((b.R.closedTrades() as any[])[0].exit).toBeCloseTo(Math.max(0, b.K + 300 - A), 2);
  });
  it('on a day of autumn 2026 it settles at the last price, as the exchange did then at the price of the auction; in summer at the average', () => {
    const s = sim(4), mk = s.mk as any; to(s, 0, 50); const day = (i: string) => (mk.days as Date[]).findIndex(d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === i);
    for (const [iso, avg] of [['2026-11-17', false], ['2026-07-14', true]] as const) { const d = day(iso), R = new ReplaySource(s, 500_000), g = (m: number) => mk.idxOfG(d * mk.DAY + m); R.seek(g(330)); expect(R.expiryList()[0].d).toBe(d); const K = Math.round(R.tick().spot / 50) * 50 - 300; expect(buy(R, 'CE', K, d).ok).toBe(true); R.goForward(g(374) + 2); const x = (R.closedTrades() as any[])[0], S = avg ? mean(mk, d) : mk.M[g(374)].c; expect(x.exit, iso).toBeCloseTo(Math.max(0, S - K), 2); expect(/average/.test(x.exitWhy)).toBe(avg); }
  });
});

describe('a patch in that half hour', () => {
  it('costs now what the chain shows, and at its levels what the average leaves of NIFTY’s way', () => {
    const s = sim(12), mk = s.mk as any; to(s, 1, 355, 5); const e = s.expiryList()[0].d, m = s.patchMarket(), g = mk.S.cursor as number, S = s.tick().spot, K = Math.round(S / 50) * 50, c = { type: 'CE', K, exp: e, side: 'buy' } as any; expect(m.prem(c, S, g)).toBeCloseTo(mk.quote({ type: 'CE', K, exp: e }).mid, 9);
    const up = m.prem(c, S + 60, g + 5) - m.prem(c, S, g), end = m.prem(c, S + 60, e * mk.DAY + 374), sum = (mk.M as any[]).filter(b => b.d === e && b.m >= 345 && b.m < 355).reduce((a, b) => a + b.c, 0); let walk = sum; for (let j = 0; j < 20; j++) walk += S + 60 * (j + 1) / 20; expect(end).toBeCloseTo(Math.max(0.05, walk / 30 - K), 1); expect(up).toBeLessThan(45);
    const x = m.greeks(c, S, g); expect(x.delta).toBeCloseTo(mk.quote({ type: 'CE', K, exp: e }).delta, 9); expect(x.iv).toBeCloseTo(mk.quote({ type: 'CE', K, exp: e }).iv * 100, 9);
    const o = sim(12, NIFTY_LATE); to(o, 1, 355, 5); expect(o.patchMarket().prem(c, S + 60, e * mk.DAY + 374)).toBeCloseTo(S + 60 - K, 1);      // before: all of NIFTY's way
  });
});
