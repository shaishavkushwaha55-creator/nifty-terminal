// Option prices like the real NIFTY's (0.46.0): time that counts by movement, volatility from the last hours and days, the same price on the server, on every screen, in
// Bar Replay and in a plan; and nothing of it in a competition that began before.
import { createHash } from 'node:crypto';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { ArenaHost, type Conf, type Who } from '../src/core/arena/host';
import { ArenaEngine, DAY_STEPS, SPC } from '../src/core/arena/engine';
import { arenaBefore } from '../src/core/arena/history';
import { Prices } from '../src/core/arena/prices';
import { BOT_CAPITAL, ROLES, ROLES_1, ROLE_LIST, TURNOVER, TURNOVER_1, rolesOf } from '../src/core/arena/rules';
import { worldOf } from '../src/core/arena/world';
import { decodeSteps } from '../src/core/mp/tape';
import { ReplaySource } from '../src/core/data/ReplaySource';
import { SimSource } from '../src/core/data/SimSource';
import { REAL_PRICES, REAL_SIZE, SMART_DEFAULTS } from '../src/core/sim/lab';
import { CUP_VOL, DAY, EVEN, NIGHT_MIN, SIM_VOL, VOL, bsFull, modelOf, newVol, optionQuote, skewIv, timeToExpiry, volAt, volNow, volStep, type Vol } from '../src/core/sim/pricing';
import { FUT, buy, ce, cup, who } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Since 0.50.0 the sizes in all order books move all the time (breath.ts), also in competitions from before. calm: without that, to see that nothing else has changed. */
const calm = vi.hoisted(() => ({ on: false }));
vi.mock('../src/core/arena/breath', async orig => { const m = await orig<typeof import('../src/core/arena/breath')>(); return { ...m, breath: (...a: Parameters<typeof m.breath>) => (calm.on ? 1 : m.breath(...a)), turning: (b: number) => (calm.on ? [] : m.turning(b)) }; });
/** The last price and the whole saved state of a competition of 0.45.0 after the steps of the test below (lab/finger.lab.ts on both sources). */
const FINGER = [24202, 'af966f79e842f757'];
const M = modelOf(CUP_VOL), YEAR = DAY * 252, sum = (a: number[]) => a.reduce((x, y) => x + y, 0), avg = (a: number[]) => sum(a) / a.length;
const pair = (S: number, exp: number, d: number, m: number, iv: number, how = M) => { const K = Math.round(S / 50) * 50; return optionQuote('CE', K, exp, S, d, m, iv, how).mid + optionQuote('PE', K, exp, S, d, m, iv, how).mid; };

describe('time', () => {
  it('a minute counts by how much NIFTY usually moves in it; a whole day and a night count what they did before', () => {
    const left = (m: number) => M.time(0, 0, m) * YEAR, gone = (a: number, b: number) => left(a) - left(b);
    for (let m = 1; m < DAY; m++) expect(left(m)).toBeLessThan(left(m - 1)); expect(left(DAY - 1)).toBe(0); expect(left(0)).toBeGreaterThan(365); expect(left(0)).toBeLessThan(DAY);
    expect(gone(0, 15) / gone(180, 195)).toBeGreaterThan(3); expect(gone(0, 15) / gone(180, 195)).toBeLessThan(6);                 // the first quarter of an hour against one at noon
    expect((M.time(1, 0, 100) - M.time(0, 0, 100)) * YEAR).toBeCloseTo(DAY + NIGHT_MIN, 9); expect((M.time(7, 0, 0) - M.time(2, 0, 0)) * YEAR).toBeCloseTo(5 * (DAY + NIGHT_MIN), 9); expect(M.time(3, 4, 0)).toBe(0);
  });
  it('nights do not get smaller when the market is set calm: then they count more against its minutes', () => {
    expect(modelOf(CUP_VOL, 0.5).night).toBe(NIGHT_MIN * 4); expect(modelOf(CUP_VOL, 1.6).night).toBeCloseTo(NIGHT_MIN / 2.56, 9); expect(modelOf(CUP_VOL, 1)).toBe(M);
  });
});

describe('volatility', () => {
  const walk = (n: number, sd: number, seed = 3) => { let s = seed; const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff; }, z = () => Math.sqrt(-2 * Math.log(rnd() || 0.5)) * Math.cos(2 * Math.PI * rnd()); const c = [25500]; for (let i = 1; i < n; i++) c.push(c[i - 1] * Math.exp(z() * sd)); return c; };
  const after = (c: number[], B = CUP_VOL, lv = 1) => { let v: Vol = newVol(c[0], B); for (let i = 1; i < c.length; i++) v = volStep(v, c[i], c[i - 1], 187, lv); return v; };
  it('follows the market within hours and stays calm from minute to minute', () => {
    const start = volNow(newVol(25500, CUP_VOL), CUP_VOL, 25500, null, 100); expect(start).toBeCloseTo(CUP_VOL.k * Math.sqrt(CUP_VOL.one * YEAR), 9); expect(start).toBeGreaterThan(0.11); expect(start).toBeLessThan(0.125);
    const noon = Math.sqrt(CUP_VOL.one * 0.61), ivs: number[] = []; let v = newVol(25500, CUP_VOL); const c = walk(1500, noon); for (let i = 1; i < c.length; i++) { v = volStep({ ...v, e: Math.log(c[i]) }, c[i], c[i - 1], 187); ivs.push(volNow({ ...v, e: Math.log(c[i]) }, CUP_VOL, c[i], c[i], 187)); }
    expect(avg(ivs)).toBeGreaterThan(start * 0.93); expect(avg(ivs)).toBeLessThan(start * 1.07); for (let i = 30; i < ivs.length; i++) expect(Math.abs(ivs[i] / ivs[i - 30] - 1)).toBeLessThan(0.12);
    const wild = after(walk(240, noon * 2)); expect(volNow({ ...wild, e: Math.log(25500) }, CUP_VOL, 25500, null, 187) / start).toBeGreaterThan(1.2);      // four hours twice as wild
  });
  it('a jump counts at once and to the same amount as when its minute is over; nothing is won by waiting for the minute to end', () => {
    const v = after(walk(600, 0.0002)), p = 25500, last = 25440, inside = volNow(v, CUP_VOL, last, p, 187), over = volStep(v, last, p, 187), then = volNow({ ...over, e: v.e }, CUP_VOL, last, last, 187); expect(inside).toBeCloseTo(then, 9); expect(inside).toBeGreaterThan(volNow(v, CUP_VOL, p, p, 187) * 1.02);
    const quiet = volNow(v, CUP_VOL, p, p, 187), done = volNow({ ...volStep(v, p, p, 187), e: v.e }, CUP_VOL, p, p, 187); expect(done / quiet).toBeGreaterThan(0.995); expect(done).toBeLessThanOrEqual(quiet);                             // a minute without a move: less than the spread of an option
  });
  it('a fall of 1% makes options 4% dearer, a rise cheaper; a screen can work it out for any level', () => {
    const v = newVol(25500, SIM_VOL), iv = volNow(v, SIM_VOL, 25500, null, 50), down = volNow(v, SIM_VOL, 25245, null, 50), up = volNow(v, SIM_VOL, 25755, null, 50); expect(down / iv).toBeCloseTo(1.041, 3); expect(up / iv).toBeCloseTo(0.961, 3);
    expect(volAt(iv, 25500, 25245)).toBeCloseTo(down, 9); expect(volAt(iv, 25500, 25500)).toBe(iv); expect(volAt(0.6, 25500, 15000)).toBe(VOL.high); expect(volAt(0.06, 25500, 40000)).toBe(VOL.low);
  });
  it('when the market is set to move more, options cost more at once, and what is remembered stays the normal market', () => {
    const v = newVol(25500, CUP_VOL), iv = volNow(v, CUP_VOL, 25500, null, 100); expect(volNow(v, CUP_VOL, 25500, null, 100, 1.6) / iv).toBeCloseTo(1.6, 9); const calm = after(walk(3000, Math.sqrt(CUP_VOL.one * 0.61) * 1.6), CUP_VOL, 1.6); expect(Math.sqrt(calm.s / CUP_VOL.one)).toBeGreaterThan(0.9); expect(Math.sqrt(calm.s / CUP_VOL.one)).toBeLessThan(1.1);
  });
});

describe('against the real market', () => {
  it('a call and a put at the money cost what they cost in December 2026 (India VIX 13.4 to 14.6), within 12%', () => {
    // sessions left after this one, minute, what the pair really cost (points): quantsapp.com, Zerodha
    const real: [number, number, number, number][] = [[0, 2, 148, 26000], [2, 370, 220.3, 25800], [3, 370, 293.75, 25700], [4, 374, 301.85, 25465], [3, 5, 298, 25500], [5, 374, 349.85, 25563], [6, 374, 397.05, 25729], [7, 374, 462.9, 25660], [8, 5, 463.4, 25500]], iv = volNow(newVol(25500, CUP_VOL), CUP_VOL, 25500, null, 0);
    const off = real.map(([left, m, px, S]) => pair(S, left, 0, m, iv) / px - 1); for (const x of off) expect(Math.abs(x)).toBeLessThan(0.12); expect(Math.abs(avg(off))).toBeLessThan(0.05);
    const old = real.map(([left, m, px, S]) => pair(S, left, 0, m, 0.09, EVEN) / px - 1); expect(avg(old)).toBeLessThan(-0.15);      // before: a competition stood at 9% three quarters of the time
  });
  it('holding both for a day brings nothing on average (before 0.46.0: 11%), and the volatility moves about as much within a day as India VIX', () => {
    const got: number[] = [], range: number[] = [], W = worldOf({ start: '2026-12-21', lot: 65, gen: 2 }); for (let seed = 1; seed <= 12; seed++) {
      const E = new ArenaEngine({ seed: 300 + seed, price: 25500, caps: BOT_CAPITAL, lot: 65 }, W), P = new Prices(W, { c: [], d: [], v: [] }), val = (x: { K: number; exp: number }) => P.option({ type: 'CE', K: x.K, exp: x.exp }).mid + P.option({ type: 'PE', K: x.K, exp: x.exp }).mid; let held: { K: number; exp: number; p: number }[] = [], day: number[] = [];
      for (let i = 0; i < DAY_STEPS * 10; i++) { const r = E.step(), d = Math.floor(i / DAY_STEPS), at = i % DAY_STEPS; if (at % SPC === SPC - 1) P.push(r.last, d); P.at(i + 1, r.last); if (at % 100) continue; day.push(P.atm());
        if (at === 7400) { range.push((Math.max(...day) - Math.min(...day)) / avg(day)); day = []; } if (at === 3000) { for (const x of held) if (P.T(x.exp) > 0) got.push(val(x) / x.p - 1); held = P.expiries().filter(e => e.d > d).slice(0, 2).map(e => { const x = { K: Math.round(r.last / 50) * 50, exp: e.d, p: 0 }; x.p = val(x); return x; }); } }
    }
    expect(got.length).toBeGreaterThan(180); expect(avg(got)).toBeGreaterThan(-0.06); expect(avg(got)).toBeLessThan(0.04); expect(avg(range)).toBeGreaterThan(0.05); expect(avg(range)).toBeLessThan(0.14);
  }, 60_000);
});

describe('a competition', () => {
  it('that began before 0.46.0 goes on trade for trade as it did, with its prices, limits and size', () => {
    calm.on = true; onTestFinished(() => { calm.on = false; });
    const c0: Conf = { id: 'c1', name: 'Lab', seed: 991, hseed: 7, start: '2026-12-22', price0: 24000, lot: 65, caps: Object.fromEntries(ROLE_LIST.map(r => [r, ROLES_1[r].capital])) as Conf['caps'], code: 'TEST-1', codeOn: true, ask: true, breakMs: 60_000, days: 0, created: 0, by: 'boss' };
    let now = 1_000_000; const h = ArenaHost.create({ conf: c0, before: arenaBefore(7, '2026-12-22', 24000), now }), b: Who = { uid: 'boss', name: 'Boss', lid: 'B', admin: true }; for (const [i, r] of (['retail', 'big', 'vol'] as const).entries()) h.req(b, { a: 'assign', uid: 'u' + i, name: 'P' + i, lid: 'P' + i, role: r }, now); h.req(b, { a: 'start' }, now);
    const P = [0, 1, 2].map(i => ({ uid: 'u' + i, name: 'P' + i, lid: 'P' + i, admin: false })); for (let i = 0; i < 400; i++) { now += 60_000; h.tick(now); const p = P[i % 3], o = { type: i % 2 ? 'CE' : 'PE', K: Math.round(h.E.d.last / 50) * 50, exp: h.P.expiries()[0].d }; h.req(p, i % 7 === 3 ? { a: 'exitAll' } : i % 40 === 5 ? { a: 'tool', t: 'vol', level: 'active' } : { a: 'order', o: { inst: i % 5 ? o : FUT, side: i % 4 ? 1 : -1, lots: p.uid === 'u1' ? 20 : 1, type: 'MKT' } }, now); if (h.s.clock.until != null) now = h.s.clock.until + 3000; }
    expect(h.P.M).toBe(EVEN); expect(h.P.news()).toBeNull(); expect(h.vol).toEqual(TURNOVER_1); expect((h.view(P[1], { G: -1, ver: -1, fn: 0, bn: -1 }, now) as any).iv).toBeUndefined();
    expect((h.req(P[1], { a: 'order', o: { inst: FUT, side: 1, lots: 501, type: 'MKT' } }, now) as any).msg).toMatch(/at most 500|margin/i); expect([h.E.d.last, createHash('sha256').update(JSON.stringify(h.dump()).replace(/,"w":\[[^\]]*\]/, '')).digest('hex').slice(0, 16)]).toEqual(FINGER);
  });
  it('that begins now has the new prices, 1.5 times the limits and capital of the large roles, and ₹45,000 crore of premium a day; NAS100 has none of it', () => {
    const c = cup(5, { gen: 2 }); expect(c.h.W.prices).toBe(CUP_VOL); expect(c.h.vol).toEqual(TURNOVER); expect(TURNOVER.opt).toBe(45_000); for (const [r, x] of [['big', 750], ['hedge', 1200], ['maker', 450], ['vol', 150], ['event', 150], ['lab', 150]] as const) { expect(ROLES[r].maxLots).toBe(x); expect(ROLES[r].maxLots! / ROLES_1[r].maxLots!).toBe(1.5); expect(ROLES[r].capital / ROLES_1[r].capital).toBe(1.5); expect(rolesOf('nifty', 1, 2)[r]).toBe(ROLES[r]); expect(rolesOf()[r]).toBe(ROLES_1[r]); }
    expect(ROLES.retail).toEqual(ROLES_1.retail); expect(worldOf({ start: '2026-12-23', lot: 1, market: 'nas100' }).prices).toBeNull(); expect(rolesOf('nas100')).toBe(rolesOf('nas100', 1, 2)); const o = c.h.P.option(ce(c)); expect(o.mid).toBeGreaterThan(50);
  });
  it('a screen from before gets no picture of it, because it would show other option prices; an older competition it still sees', () => {
    const look = (mk?: 1 | 2 | 3) => ({ G: -1, ver: -1, fn: 0, bn: -1, ...(mk ? { mk } : {}) }), a = cup(6, { gen: 2 }), b = cup(6, { gen: undefined }); a.join(1); b.join(1); expect(a.h.view(who(1), look(1), a.now)).toBeNull(); expect(a.h.view(who(1), look(), a.now)).toBeNull(); const v = a.h.view(who(1), look(2), a.now) as any; expect(v.iv).toHaveLength(5); expect(v.mp.gen).toBe(2); expect(a.h.hello(who(1))).toMatchObject({ gen: 2 });
    expect((b.h.view(who(1), look(), b.now) as any).mp.gen).toBeUndefined(); expect(b.h.hello(who(1))).not.toHaveProperty('gen');
    for (const [gen, mk] of [[3, 2], [4, 3]] as const) { const x = cup(6, { gen }); x.join(1); expect(x.h.view(who(1), look((mk - 1) as 1 | 2), x.now)).toBeNull(); expect((x.h.view(who(1), look(mk), x.now) as any).mp.gen).toBe(gen); }      // 0.52.0: the same for the gap between bid and ask
  });
  it('an announcement that the market will move more makes options dearer in the same moment, not when it happens', () => {
    const c = cup(8, { gen: 2 }); c.join(1, 'vol'); c.ask(who(1), buy(FUT, 1)); const iv = () => c.h.P.atm(), a = iv(); expect(c.ask(who(1), { a: 'tool', t: 'vol', level: 'active' }).ok).toBe(true); expect(iv() / a).toBeCloseTo(1.6, 1); c.go(45); expect(c.h.E.d.ctl.vol).toBe(1.6); expect(iv() / a).toBeGreaterThan(1.45); expect(iv() / a).toBeLessThan(1.75);
  });
  it('a server that restarts in any beat goes on with the same volatility', () => {
    const c = cup(9, { gen: 2 }); for (let i = 0; i < 40; i++) { c.beat(37); const twin = new ArenaHost(c.h.dump()); expect(twin.P.atm()).toBe(c.h.P.atm()); expect(twin.P.option(ce(c))).toEqual(c.h.P.option(ce(c))); } c.go(DAY_STEPS); const t = new ArenaHost(c.h.dump()); expect(t.P.atm()).toBe(c.h.P.atm()); expect(t.dump()).toEqual(c.h.dump());
  });
  it('what the server knows after each minute is what a walk over its candles gives', () => {
    const c = cup(10, { gen: 2, breakMs: 0 }); c.go(2 * DAY_STEPS + 907 - c.h.step); expect(c.h.s.days).toHaveLength(2); let v = newVol(24000, CUP_VOL), n = -1; const days = [...c.h.s.days.map(d => decodeSteps(d.open, d.bars).last), c.h.s.today!.bars.map(b => b[3])];
    for (const day of days) day.forEach((x, m) => { v = volStep(v, x, m ? day[m - 1] : null, m); n++; }); const x = c.h.s.mins; expect(x.n).toBe(n); expect(n).toBe(2 * DAY + 44); expect(x.x).toEqual(v); expect(x.c).toEqual([days[2][44]]);      // one closing price is all it has to remember
  });
});

describe('the private market', () => {
  const start = (seed = 5, more = {}) => { const s = new SimSource(seed); s.setControls({ ...SMART_DEFAULTS, ...REAL_SIZE, ...more }); return s; }, price = (s: SimSource, n = 0) => { const at = s.getOptionChain().atm; return (['CE', 'PE'] as const).map(type => s.quote({ type, strike: at + n, expiry: s.expiryList()[1].d }).mid); };
  it('a market from before keeps its candles and changes its option prices at the step where the setting is; opened again on another device it is the same', () => {
    const a = start(5), b = start(5); a.advance(3000); b.advance(3000); const was = price(a); a.setControls({ ...REAL_PRICES }); const now = price(a); expect(sum(now) / sum(was)).toBeGreaterThan(1.02); a.advance(4000); b.advance(4000); expect(a.mk.M.slice(-400).map((c: any) => c.c)).toEqual(b.mk.M.slice(-400).map((c: any) => c.c));
    const c = new SimSource(5); c.replay(a.steps, JSON.parse(JSON.stringify(a.actions))); expect(c.controls().iv).toBe(2); expect(price(c)).toEqual(price(a)); expect(c.turnover()).toEqual(a.turnover());
  });
  it('Bar Replay shows for a past minute what the option cost then', () => {
    const a = start(11, REAL_PRICES), then: { g: number; e: number; at: number; p: number[] }[] = []; a.advance(20 - a.steps % 20 + 1200); for (let i = 0; i < 6; i++) { const g = a.mk.S.cursor, e = a.expiryList()[1].d, at = a.getOptionChain().atm; then.push({ g, e, at, p: (['CE', 'PE'] as const).map(type => a.quote({ type, strike: at, expiry: e }).mid) }); a.advance(1500); }
    for (const x of then) { const r = new ReplaySource(a, 500_000); r.seek(a.mk.idxOfG(x.g)); expect(r.mk.S.cursor, 'the replay stands at that minute').toBe(x.g); (['CE', 'PE'] as const).forEach((type, k) => expect(Math.abs(r.quote({ type, strike: x.at, expiry: x.e }).mid - x.p[k]) / x.p[k]).toBeLessThan(0.02)); }
  });
  it('a plan reckons with dearer options below and cheaper ones above; at the price now it is the chain', () => {
    const a = start(7, REAL_PRICES), pm = a.patchMarket(), S = pm.spot, exp = a.expiryList()[1].d, K = a.getOptionChain().atm, put = { type: 'PE' as const, K, exp, side: 'buy' as const }, call = { ...put, type: 'CE' as const }; expect(pm.prem(put, S, pm.now)).toBe(a.quote({ type: 'PE', strike: K, expiry: exp }).mid);
    const n = a.mk.now(), T = modelOf(SIM_VOL).time(exp, n.d, n.m), flat = (c: typeof put | typeof call, x: number) => bsFull(x, K, T, skewIv(a.mk.ivAtm(), K, x, exp, n.d, n.m, modelOf(SIM_VOL)), c.type).p; expect(pm.prem(put, S - 200, pm.now)).toBeGreaterThan(flat(put, S - 200) + 1); expect(pm.prem(call, S + 200, pm.now)).toBeLessThan(flat(call, S + 200) - 1);
    const iv = pm.greeks(put, S, pm.now).iv; for (const x of [S - 200, S + 200]) expect(Math.abs(pm.greeks(put, x, pm.now).iv / iv - 1)).toBeLessThan(0.03);      // the volatility of one strike stays about the same when NIFTY moves
  });
  it('set to move twice as much, its options cost about twice as much at once', () => {
    const a = start(9, REAL_PRICES), was = a.mk.ivAtm(); a.setControls({ vol: 2 }); expect(a.mk.ivAtm() / was).toBeCloseTo(2, 1); a.advance(200); expect(a.mk.ivAtm() / was).toBeGreaterThan(1.6); a.setControls({ vol: 1 }); expect(a.mk.ivAtm() / was).toBeLessThan(1.25); expect(timeToExpiry(1, 0, 0)).toBeGreaterThan(0);
  });
});
