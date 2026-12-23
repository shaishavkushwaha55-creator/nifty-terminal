// NAS100 in a competition (0.44.0; the owner's document of 22 Dec 2026, 16:01, sections 3, 4, 6 and 7): its hours, holidays and short days, contracts from trades, an
// account in ₹ with prices in $, parts of a lot, roles that weigh what they weigh in NIFTY, and competitions that follow the real market.
import { beforeAll, describe, expect, it } from 'vitest';
import { ArenaFeed, resting } from '../src/core/arena/ArenaFeed';
import { ArenaHost } from '../src/core/arena/host';
import { arenaBefore } from '../src/core/arena/history';
import { ROLES, ROLES_1, largestOrder, rolesOf } from '../src/core/arena/rules';
import { worldOf } from '../src/core/arena/world';
import { MARKETS, dayAt, fxDefaults, isOpenDay, offsetOf, openMs, ruleOffset, sessionAt, sessionOf, zoneSource } from '../src/core/markets';
import { dateOfDay } from '../src/core/mp/tape';
import { GatewayError, type Gateway } from '../src/core/storage/Gateway';
import { offsetAt, showZone, utcOf } from '../src/core/time';
import { FUT, at, boss, buy, cup, nas, sell, who } from './arenaCup';
import { loadGatekeeper } from './gasMock';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => { (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
const N = MARKETS.nas100, I = MARKETS.nifty, pos = (c: any, n = 1) => c.h.s.accts['u' + n].pos.FUT, acct = (c: any, n = 1) => c.h.s.accts['u' + n], money = (c: any, n = 1) => c.h.money(acct(c, n)), RATE = 92.35, NY = (d: string, h: number, m = 0) => { const [y, mo, x] = d.split('-').map(Number); return utcOf('America/New_York', y, mo, x, h * 60 + m); };

describe('trading days: the clock changes come from a time zone database', () => {
  it('every opening of thirty years is the one the browser\'s database gives, in both markets', () => {
    for (const d of [N, I]) { let n = 0; for (let t = Date.UTC(2010, 0, 1); t < Date.UTC(2040, 0, 1); t += 86_400_000) { const day = new Date(t).toISOString().slice(0, 10); if (!isOpenDay(d, day)) continue; const [y, m, x] = day.split('-').map(Number); if (openMs(d, day) !== utcOf(d.zone, y, m, x, d.open)) throw new Error(d.id + ' ' + day); if (dayAt(d, openMs(d, day)) !== day) throw new Error('date ' + day); if (ruleOffset(d, day) !== offsetOf(d, day)) throw new Error('rule ' + day); n++; } expect(n).toBeGreaterThan(7000); }
  });
  it('should the clock change be abolished, the database knows it and the opening follows; without a database the rule of today stands in', () => {
    try { zoneSource(() => -240); expect(new Date(openMs(N, '2027-01-04')).toISOString().slice(11, 16)).toBe('13:30'); zoneSource(null); expect(new Date(openMs(N, '2027-01-04')).toISOString().slice(11, 16)).toBe('14:30'); zoneSource(() => { throw new Error('not now'); }); expect(new Date(openMs(N, '2027-07-05')).toISOString().slice(11, 16)).toBe('13:30'); zoneSource(() => NaN); expect(offsetOf(N, '2027-07-06')).toBe(-240); }
    finally { zoneSource(offsetAt); }
  });
  it('the session of a moment: running, the next one, over a holiday, and a short day', () => {
    const s = (ms: number) => { const x = sessionAt(N, ms); return [x.day, new Date(x.open).toISOString().slice(0, 16), new Date(x.close).toISOString().slice(0, 16)]; };
    expect(s(NY('2026-12-23', 11))).toEqual(['2026-12-23', '2026-12-23T14:30', '2026-12-23T21:00']); expect(s(NY('2026-12-23', 16))).toEqual(['2026-12-24', '2026-12-24T14:30', '2026-12-24T18:00']);      // 24 December closes at 13:00
    expect(s(NY('2026-12-24', 13))).toEqual(['2026-12-28', '2026-12-28T14:30', '2026-12-28T21:00']); expect(s(NY('2026-03-06', 20))[1]).toBe('2026-03-09T13:30');      // summer time: an hour earlier in India
    expect(sessionAt(I, Date.UTC(2026, 11, 25, 5)).day).toBe('2026-12-28'); expect(sessionOf(N, '2026-11-27')).toBe(210);
  });
  it('NIFTY\'s world has the numbers that stood in the code before, and its days are the same', () => {
    const W = worldOf({ start: '2026-12-22', lot: 65 }); expect([W.DAY, W.steps, W.parts, W.lot, W.pv, W.size, W.margin, W.fee, W.len(3), W.steady]).toEqual([375, 7500, 1, 65, 1, 1, null, null, 375, 0]);
    for (let k = 0; k < 300; k++) expect(W.date(k)).toBe(dateOfDay('2026-12-22', k)); expect(rolesOf()).toBe(ROLES_1); expect(rolesOf('nifty', 1, 2)).toBe(ROLES); expect(largestOrder()).toBe(1000); expect([W.lots(1), W.lots(12), W.words(40)]).toEqual(['1 lot', '12 lots', '40 lots']);
  });
});

describe('the market of a NAS100 competition', () => {
  it('days of 390 minutes, 210 before Christmas; the holiday is skipped; every volume bar is the sum of its trades; no money appears', () => {
    const c = nas(3); c.join(1); c.h.req(who(1), buy(FUT, 2), c.now); const days: any[] = [];
    for (let m = 0; m < 3 * 400 && c.h.s.days.length < 3; m++) { c.go(20); if (c.h.s.clock.until != null) { days.push([c.h.s.days.at(-1)!.date, c.h.s.today!.bars.length, c.h.P.stamp()]); c.now = c.h.s.clock.until + 3000; c.h.tick(c.now); } expect(Math.abs(c.h.leak())).toBeLessThan(1); }
    expect(days).toEqual([['2026-12-23', 390, '23 Dec 15:59'], ['2026-12-24', 210, '24 Dec 12:59'], ['2026-12-28', 390, '28 Dec 15:59']]); expect(c.h.P.date(3)).toBe('2026-12-29'); expect(c.h.step % 7800).toBeLessThan(5); expect(Math.floor(c.h.step / 7800)).toBe(3);
  }, 60_000);
  it('about three million contracts on an average day, all of them trades in the book, and a range of 1 to 1.5%', () => {
    let sum = 0, want = 0; const R: number[] = []; for (const seed of [1, 2]) {
      const c = nas(seed, { breakMs: 0, start: '2026-11-30' }); for (let d = 0; d < 20; d++) { const n = c.h.W.len(d); while (c.h.s.days.length <= d) c.go(d ? n * 20 : 60); const T = c.h.s.days[d]; expect(T.k).toBe(d); want += 3e6 * n / 390; }
      const h = c.h as any; for (const D of h.s.days) { const b = decode(D); sum += b.v / 10; R.push((b.hi - b.lo) / D.open * 100); expect(D.close).toBeGreaterThan(0); }
    }
    expect(sum / want).toBeGreaterThan(0.93); expect(sum / want).toBeLessThan(1.07); R.sort((a, b) => a - b); expect(R[20]).toBeGreaterThan(0.9); expect(R[20]).toBeLessThan(1.6);
  }, 120_000);
  it('a market that is saved and loaded in the middle goes on as if nothing happened, also over a short day', () => {
    const a = nas(5), b = nas(5); for (const c of [a, b]) { c.join(1); c.join(2, 'big'); } const seq = (c: any, i: number) => { const u = i % 7; if (u === 0) c.ask(who(1), buy(FUT, 0.3)); if (u === 2) c.ask(who(2), sell(FUT, 900)); if (u === 4) c.ask(who(2), { a: 'exitAll' }); if (u === 5) c.ask(who(1), { a: 'exitAll' }); c.go(170); if (c.h.s.clock.until != null) { c.now = c.h.s.clock.until; c.h.tick(c.now); } };
    for (let i = 0; i < 90; i++) { seq(a, i); seq(b, i); if (i % 11 === 3) b.h = new ArenaHost(JSON.parse(JSON.stringify(b.h.dump()))); } expect(JSON.stringify(b.h.dump())).toBe(JSON.stringify(a.h.dump())); expect(a.h.P.k).toBeGreaterThan(1); expect(Math.abs(a.h.leak())).toBeLessThan(1);
  }, 60_000);
});
/** The candles of a finished day. */
function decode(D: any) { let prev = D.open, i = 0, hi = -1, lo = 1e9, v = 0; const A = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', t = D.bars as string, next = () => { const ch = t[i++]; if (ch !== '(') return A.indexOf(ch); const e = t.indexOf(')', i), x = parseInt(t.slice(i, e), 36); i = e + 1; return x; }; while (i < t.length) { const z = next(), b = next(), c = next(); v += next(); const last = prev + (z % 2 === 0 ? z / 2 : -(z + 1) / 2); hi = Math.max(hi, Math.max(prev, last) + b); lo = Math.min(lo, Math.min(prev, last) - c); prev = last; } return { hi, lo, v }; }

describe('an account in ₹ with prices in $', () => {
  it('half a lot: margin 5%, 50 points are $25 and ₹2,308.75, a part closed, the rest closed; the message says the lots', () => {
    const c = nas(2); c.join(1); const r = c.ask(who(1), buy(FUT, 0.5)), px = at(r); expect(pos(c).q).toBe(5); const m = money(c); expect(m.need).toBeCloseTo(0.5 * c.h.E.d.last * RATE * 0.05, 6); expect(m.free).toBeCloseTo(m.equity - m.need, 6);
    expect(m.equity).toBeCloseTo(500_000 + (c.h.E.d.last - px) * 0.5 * RATE, 6); c.h.E.d.last = px + 50; expect(money(c).equity).toBeCloseTo(500_000 + 25 * RATE, 6); expect(25 * RATE).toBeCloseTo(2308.75, 6);
    c.go(40); const x = c.ask(who(1), { a: 'exit', key: 'FUT', lots: 0.2 }); expect(x).toMatchObject({ ok: true, msg: '0.2 lots closed at market.' }); expect(pos(c).q).toBe(3); const y = c.ask(who(1), { a: 'exit', key: 'FUT' }); expect(y.msg).toBe('Closed at market.'); expect(pos(c)).toBeUndefined();
    const C = acct(c).closed; expect(C.map((t: any) => [t.name, t.lots, t.charges])).toEqual([['NAS100', 3, 0], ['NAS100', 2, 0]]); for (const t of C) expect(t.gross).toBeCloseTo((t.exit - t.entry) * t.lots * RATE / 10, 1); expect(acct(c).real).toBeCloseTo(C.reduce((a: number, t: any) => a + t.gross, 0), 1); expect(Math.abs(c.h.leak())).toBeLessThan(0.01);
  });
  it('the owner\'s example: 1 lot from 27,900 to 27,950 is $50, ₹4,617.50', () => {
    const c = nas(2); c.join(1); const h = c.h as any, A = acct(c); h.book(A, { type: 'FUT' }, 1, 10, 27900, 'Market'); h.book(A, { type: 'FUT' }, -1, 10, 27950, 'Manual exit'); expect(A.closed[0]).toMatchObject({ pts: 50, gross: 4617.5, lots: 10 }); expect(A.real).toBeCloseTo(4617.5, 6);
  });
  it('sizes that do not exist, more than the margin allows, and options are refused with the reason', () => {
    const c = nas(2); c.join(1); expect(c.ask(who(1), buy(FUT, 0.05)).msg).toBe('Enter 0.1 to 72,000 lots, in steps of 0.1.'); expect(c.ask(who(1), buy(FUT, 0.25)).ok).toBe(false); expect(c.ask(who(1), buy(FUT, 5)).msg).toMatch(/^Not enough margin: this order needs about ₹6,4\d,\d{3}, free ₹5,00,000\.$/);
    expect(c.ask(who(1), buy({ type: 'CE', K: 27900, exp: 0 }, 1)).msg).toBe('Unknown contract.'); expect(c.ask(who(1), buy(FUT, 3.8)).ok).toBe(true); expect(c.ask(who(1), buy(FUT, 0.2)).ok).toBe(false); expect(c.ask(who(1), { a: 'exit', key: 'FUT', lots: 4 }).msg).toBe('Enter 0.1 to 3.8 lots: that is what you hold.');
  });
  it('a target and a stop with the order; the stop closes all of it, a part of a lot too', () => {
    const c = nas(4); c.join(1); const S = c.h.E.d.last; c.ask(who(1), buy(FUT, 1.7, { tgt: S + 400, sl: S - 12 })); const o = acct(c).orders; expect(o.map((x: any) => [x.type, x.lots])).toEqual(expect.arrayContaining([['SL', 17], ['LMT', 17]])); for (let i = 0; i < 4000 && pos(c); i++) { c.go(1); if (c.h.s.clock.until != null) { c.now = c.h.s.clock.until; } }
    expect(pos(c)).toBeUndefined(); expect(acct(c).orders).toHaveLength(0); expect(acct(c).closed[0]).toMatchObject({ lots: 17 }); expect(acct(c).closed[0].exitWhy).toMatch(/Stop-loss hit|Target hit/);
  }, 30_000);
  it('a target and stop in points keep their distance from the real fill, however far the price was from the ticket\'s', () => {
    const c = nas(4); c.join(1); const S = c.h.E.d.last, far = S - 40; c.ask(who(1), buy(FUT, 1, { from: far, tgt: far + 300, sl: far - 200 })); const p = pos(c), o = acct(c).orders, tp = o.find((x: any) => x.type === 'LMT'), sl = o.find((x: any) => x.type === 'SL'); expect(tp.px - Math.round(p.avg)).toBe(300); expect(Math.round(p.avg) - sl.trig).toBe(200);
    c.join(2); c.ask(who(2), buy(FUT, 1, { tgt: S + 300, sl: S - 200 })); expect(acct(c, 2).orders.find((x: any) => x.type === 'SL').trig).toBe(S - 200);      // given as prices they stay where they are
  });
  it('below half of the margin in use everything is closed, checked after every step', () => {
    const c = nas(2); c.join(1); c.ask(who(1), buy(FUT, 3.8)); const A = acct(c), need = money(c).need; expect(need).toBeGreaterThan(480_000); A.cap = need * 0.5 + 3000; c.go(1); expect(pos(c).q).toBe(38); A.cap = need * 0.5 - 3000; c.go(1); expect(pos(c)).toBeUndefined(); expect(A.trades[0].why).toBe('Margin call'); expect(c.h.s.feed.at(-1)!.text).toMatch(/^Margin call for Player 1/);
  });
  it('the commission: dollars for a lot and a side, booked when the order fills; the Master changes it while the market runs, the rate not', () => {
    const c = nas(2, { fx: { ...fxDefaults(N), fee: 0.74 } }); c.join(1); c.ask(who(1), buy(FUT, 2)); expect(acct(c).ch).toBeCloseTo(2 * 0.74 * RATE, 3); c.ask(who(1), { a: 'exit', key: 'FUT', lots: 0.5 }); expect(acct(c).closed[0].charges).toBeCloseTo(0.74 * RATE, 1); expect(c.h.s.fees).toBeCloseTo(2.5 * 0.74 * RATE, 3);
    expect(c.ask(boss, { a: 'conf', fx: { fee: 0, rate: 50 } }).ok).toBe(true); expect(c.h.s.conf.fx).toMatchObject({ fee: 0, rate: RATE }); const was = acct(c).ch; c.ask(who(1), { a: 'exit', key: 'FUT' }); expect(acct(c).ch).toBeCloseTo(was, 6); expect(c.ask(boss, { a: 'conf', vol: { fut: 9000, opt: 9000 } }).ok).toBe(false); expect(c.ask(boss, { a: 'conf', fx: { fee: -1 } }).ok).toBe(false);
    expect(c.ask(boss, { a: 'conf', fx: { volume: 6_000_000 } }).ok).toBe(true); expect(c.h.E.d.z).toBeCloseTo(1438.849, 2); expect(new ArenaHost(c.h.dump()).W.fee).toBe(0); expect(Math.abs(c.h.leak())).toBeLessThan(0.01);
  });
  it('another size of a lot: 1 lot = 10 contracts, a point is $10', () => { const c = nas(2, { fx: { ...fxDefaults(N), lot: 10 } }); c.join(1); const px = at(c.ask(who(1), buy(FUT, 0.3))); c.h.E.d.last = px + 10; expect(money(c).equity).toBeCloseTo(500_000 + 10 * 3 * RATE, 4); expect(money(c).need).toBeCloseTo(3 * (px + 10) * RATE * 0.05, 4); expect(Math.abs(c.h.leak())).toBeLessThan(0.01); });
});

describe('roles in NAS100', () => {
  it('each weighs what it weighs in NIFTY: the same part of a day\'s volume, with the capital its margin needs', () => {
    const R = rolesOf('nas100'); for (const k of ['big', 'hedge', 'maker', 'vol'] as const) { expect(R[k].maxLots! / 3e6 / (ROLES_1[k].maxLots! / 41_700)).toBeCloseTo(1, 1); expect(R[k].burst! / 3e6 / (ROLES_1[k].burst! / 41_700)).toBeCloseTo(1, 1); const used = R[k].maxLots! * 27_900 * RATE * 0.05 / R[k].capital, there = ROLES_1[k].maxLots! * 65 * 24_000 * 0.12 / ROLES_1[k].capital; expect(used / there).toBeGreaterThan(0.95); expect(used / there).toBeLessThan(1.05); }
    expect(R.retail.capital).toBe(500_000); expect([R.big.capital / 1e7, R.hedge.capital / 1e7, R.maker.capital / 1e7, R.lab.capital / 1e7]).toEqual([500, 1250, 500, 100]); expect(rolesOf('nas100', 10).big.maxLots).toBe(3600);
  });
  it('a Big Player builds a position part by part, up to his limit; a ladder, an iceberg and orders over time work in lots', () => {
    const c = nas(6); c.join(1, 'big'); const r = c.ask(who(1), buy(FUT, 20_000)); expect(r.msg).toMatch(/of 20,000 lots filled at \d+\.\d\d so far\. The rest follows\./); c.go(60); expect(pos(c).q).toBe(200_000); expect(acct(c).note!.text).toMatch(/^Buy NAS100: all 20,000 lots filled at/);
    expect(c.ask(who(1), buy(FUT, 17_000)).msg).toBe('A Big Player can hold at most 36,000 lots (you hold 20,000).'); const S = c.h.E.d.last; expect(c.ask(who(1), { a: 'adv', k: 'lad', side: 1, lots: 5000, p1: S - 10, p2: S - 50, n: 5 }).msg).toBe(`Ladder placed: buy 5,000 lots in 5 orders from ${(S - 10).toLocaleString('en-IN')} to ${(S - 50).toLocaleString('en-IN')}.`);
    expect(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: 3000, px: S - 30, show: 9000 }).msg).toBe('Show 0.1 to 3,000 lots.'); expect(c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: 3000, px: S - 30, show: 400 }).ok).toBe(true); expect(c.ask(who(1), { a: 'adv', k: 'twap', side: 1, lots: 4000, mins: 5 }).msg).toBe('TWAP started: buy 4,000 lots over 5 minutes.'); c.go(100); const x = acct(c).adv.find((y: any) => y.k === 'twap'); expect(x.done).toBeGreaterThan(30_000); expect(Math.abs(c.h.leak())).toBeLessThan(1);
  });
  it('a large order moves the price as much as the same part of the volume does in NIFTY', () => {
    const push = (make: typeof nas, lots: number) => { let up = 0; for (let s = 0; s < 24; s++) { const a = make(20 + s), b = make(20 + s); for (const c of [a, b]) { c.join(1, 'hedge'); c.go(200); } a.ask(who(1), buy(FUT, lots)); for (const c of [a, b]) c.go(45); expect(acct(a).orders).toHaveLength(0); up += a.h.E.d.last - b.h.E.d.last; } return up / 24; };
    const us = push(nas, 50_000), there = push(cup, 695); expect(there).toBeGreaterThan(15); expect(us / there).toBeGreaterThan(0.6); expect(us / there).toBeLessThan(1.6);
  }, 60_000);
  it('a Market Maker quotes in contracts; a control role works; who has no role is told why', () => {
    const c = nas(7); c.join(1, 'maker'); c.join(2, 'vol'); c.join(3); expect(c.ask(who(1), { a: 'tool', t: 'quotes', gap: 1, size: 500, levels: 2, max: 9000 }).msg).toBe('Quoting 500 lots × 2 on both sides, 1 point from the price.'); expect(c.ask(who(1), { a: 'tool', t: 'quotes', gap: 1, size: 5000, levels: 2, max: 9000 }).msg).toBe('Size: 0.1 to 3,600 lots at each price.'); c.go(400); expect(acct(c).n).toBeGreaterThan(0);
    expect(c.ask(who(2), { a: 'tool', t: 'vol', level: 'active' }).ok).toBe(true); expect(c.ask(who(3), { a: 'adv', k: 'twap', side: 1, lots: 2, mins: 5 }).ok).toBe(false); expect(Math.abs(c.h.leak())).toBeLessThan(1);
  });
});

describe('a competition that follows the real market', () => {
  const real = (t: number, start: string) => { const h = ArenaHost.create({ conf: { ...nas(1).h.s.conf, start, hours: 'real' }, before: arenaBefore(7, start, 27900, 130, { market: 'nas100', fx: fxDefaults(N) }), now: t }); const r = h.req(boss, { a: 'start' }, t); h.tick(t); return { h, r }; };
  it('made in the middle of a session: the morning has been traded, the clock is right, it closes at 16:00 and opens the next day at 9:30', () => {
    const t = NY('2026-12-23', 11, 20), { h, r } = real(t, '2026-12-23'); expect(r).toEqual({ ok: true, msg: 'It follows the real NAS100 market, which is open now.' }); expect(h.P.stamp()).toBe('23 Dec 11:19'); expect(h.s.today!.bars).toHaveLength(110); h.tick(NY('2026-12-23', 15, 59)); expect(h.open).toBe(true); h.tick(NY('2026-12-23', 16)); expect(h.open).toBe(false); expect(h.s.clock.until).toBe(NY('2026-12-24', 9, 30));
    h.tick(NY('2026-12-24', 9, 29)); expect(h.open).toBe(false); h.tick(NY('2026-12-24', 12, 30)); expect(h.P.stamp()).toBe('24 Dec 12:29'); h.tick(NY('2026-12-24', 13)); expect(h.s.clock.until).toBe(NY('2026-12-28', 9, 30)); expect(h.s.days).toHaveLength(2);
  });
  it('made at night or on a weekend: it waits for the next opening and says when; it cannot be paused or made faster, and does not wait for anybody', () => {
    const t = NY('2026-12-26', 20), { h, r } = real(t, '2026-12-28'); expect(r).toEqual({ ok: true, msg: 'It follows the real NAS100 market. It opens on 28 Dec at 09:30 (New York time).' }); expect(h.open).toBe(false); expect(h.step).toBe(0); expect(h.req(boss, { a: 'pause' }, t).ok).toBe(false); expect(h.req(boss, { a: 'speed', x: 5 }, t).ok).toBe(false);
    const p = who(1); expect(h.req(boss, { a: 'assign', uid: p.uid, name: p.name, lid: p.lid, role: 'retail' }, t).ok).toBe(true); expect(h.req(p, buy(FUT, 1), t).msg).toMatch(/^The market is closed/); h.waited(NY('2026-12-28', 10), NY('2026-12-28', 12)); h.tick(NY('2026-12-28', 12)); expect(h.P.stamp()).toBe('28 Dec 11:59'); expect(h.hello(p)).toMatchObject({ market: 'nas100', hours: 'real' });
  });
  it('nobody looked for two weeks: the market has gone on, worked out in pieces; no order on prices that are not those of now', () => {
    const { h } = real(NY('2026-12-23', 11), '2026-12-23'), p = who(1), t = NY('2027-01-06', 12); h.req(boss, { a: 'assign', uid: p.uid, name: p.name, lid: p.lid, role: 'retail' }, NY('2026-12-23', 11)); expect(h.req(p, buy(FUT, 1), t).msg).toMatch(/^The market is catching up/); let n = 0; while (h.tick(t)) n++; expect(n).toBeGreaterThan(1); expect(h.P.stamp()).toBe('06 Jan 11:59'); expect(h.req(p, buy(FUT, 1), t).ok).toBe(true); expect(h.s.days.map(d => d.date)).toEqual(['2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05']); expect(Math.abs(h.leak())).toBeLessThan(1);
  }, 30_000);
  it('NIFTY can follow its real hours too', () => { const t = Date.UTC(2026, 11, 23, 5, 0), c = nas(1).h.s.conf, h = ArenaHost.create({ conf: { ...c, market: undefined, fx: undefined, lot: 65, price0: 24000, start: '2026-12-23', hours: 'real' }, before: arenaBefore(7, '2026-12-23', 24000), now: t }); h.req(boss, { a: 'start' }, t); h.tick(t); expect(h.P.stamp()).toBe('23 Dec 10:29'); h.tick(Date.UTC(2026, 11, 23, 10)); expect(h.s.clock.until).toBe(Date.UTC(2026, 11, 24, 3, 45)); }, 20_000);
});

describe('the sign of a competition that follows the real market', () => {
  it('open or closed comes from the calendar, also on a page that has not asked for hours', () => {
    const h = (x: any) => ({ st: 'live', market: 'nas100', ...x }) as any; expect(resting(h({ hours: 'real' }), NY('2026-12-23', 12))).toBe(false); expect(resting(h({ hours: 'real' }), NY('2026-12-23', 16))).toBe(true); expect(resting(h({ hours: 'real' }), NY('2026-12-25', 12))).toBe(true); expect(resting(h({}), NY('2026-12-25', 12))).toBe(false); expect(resting(h({ hours: 'real', st: 'ended' }), NY('2026-12-25', 12))).toBe(false);
  });
});
describe('on the server and on the screens', () => {
  async function world(m: any, t?: number) {
    const g = loadGatekeeper(); if (t) g.clock.t = t; const admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; g.post({ op: 'adminReg', token: admin, open: true });
    const gate = (token: string) => ({ call: async (op: string, body: any = {}) => { const r = g.post({ op, token, ...body }); if (!r.ok) throw new GatewayError(r.code, r.code); return r; } }) as unknown as Gateway, reg = (id: string, name: string) => g.post({ op: 'signup', id, name, password: 'player-pass-1', email: id.toLowerCase() + '@example.com', label: 'x' }).token as string;
    const ar = (token: string, m?: any, cur?: any) => g.post({ op: 'ar', token, ...(m ? { m } : {}), ...(cur !== undefined ? { cur } : {}) }); const r = ar(admin, { a: 'create', name: 'Cup', market: 'nas100', go: true, ...m }); const uid = (t: string) => g.post({ op: 'whoami', token: t }).uid as string;
    const cache = () => { const p = JSON.parse(g.cache.get('ar:p') as string); let out = ''; for (let i = 0; i < p.n; i++) out += (g.cache.get(`ar:${p.at}:${i}`) as string).slice(p.tag.length); return new ArenaHost(JSON.parse(out).s); };
    return { g, gate, admin, reg, ar, r, uid, host: cache };
  }
  it('the Master chooses the market with its money and margin; wrong settings are refused', async () => {
    const w = await world({ fx: { rate: 90, margin: 4, fee: 0.5, lot: 1, volume: 2_000_000 } }); expect(w.r.r).toEqual({ ok: true, msg: 'Cup is running.' }); expect(w.host().s.conf).toMatchObject({ market: 'nas100', lot: 1, price0: 27900, fx: { rate: 90, margin: 4, fee: 0.5, lot: 1, volume: 2_000_000 }, caps: { retail: 500_000, big: 5e9 } }); expect(w.r.hello).toMatchObject({ market: 'nas100' });
    w.ar(w.admin, { a: 'end' }); for (const bad of [{ fx: { rate: 1 } }, { fx: { margin: 99 } }, { market: 'dax' }, { caps: { big: 1e12 } }]) expect(w.ar(w.admin, { a: 'create', name: 'Cup', market: 'nas100', ...bad }).r.ok, JSON.stringify(bad)).toBe(false); expect(w.ar(w.admin, { a: 'create', name: 'Cup 2' }).r.ok).toBe(true); expect(w.ar(w.admin).hello).toMatchObject({ name: 'Cup 2', market: 'nifty' });
  });
  it('the server asks Google\'s time zone database, once for a date, and gets the same openings', async () => {
    const w = await world({ hours: 'real', go: false }), n0 = w.g.stats.zones; expect(n0).toBeGreaterThan(0); w.ar(w.admin, null, null); w.ar(w.admin, null, { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 1 }); expect(w.g.stats.zones - n0).toBeLessThan(12); const h = w.host(); expect(h.s.clock.until === null || h.s.clock.until === openMs(N, h.W.date((h as any).dayNo))).toBe(true);
  });
  it('announcements name the time as this player reads it, also after he changes his zone', async () => {
    const w = await world({ myRole: 'lab' }, NY('2026-12-23', 8)), f = (await ArenaFeed.open(w.gate(w.admin), 'dev1', w.uid(w.admin)))!; for (let i = 0; i < 6; i++) { w.g.clock.t += 2500; await f.poll(); } expect(await f.send({ a: 'tool', t: 'lab', ev: 'bigNews', dir: 1 })).toMatchObject({ ok: true }); await f.poll(); const x = f.feed.find(y => /expected at/.test(y.text))!; expect(x.text).toMatch(/expected at 09:3\d\./); expect(f.newsText(x)).toMatch(/expected at 20:0\d\./); showZone('America/New_York'); expect(f.newsText(x)).toBe(x.text); showZone('Asia/Kolkata');
  });
  it('between two days: closed, with the next opening on the market\'s own clock; a short day before Christmas and the weekend', async () => {
    const w = await world({ speed: 10, myRole: 'retail' }, NY('2026-12-23', 10)), f = (await ArenaFeed.open(w.gate(w.admin), 'dev1', w.uid(w.admin)))!, seen = new Set<string>(); for (let i = 0; i < 2600 && seen.size < 2; i++) { w.g.clock.t += f.view.G % 7800 > 7500 || (f.view.G > 7800 && f.view.G % 7800 > 3900) ? 3000 : 20_000; await f.poll(); if (f.view.until != null) { seen.add(f.label().text.replace(/ · in .*/, '')); expect(f.label().text).toMatch(/ · in [01]:\d\d$/); } }
    expect([...seen]).toEqual(['CLOSED · Thu 24 Dec, 20:00', 'CLOSED · Mon 28 Dec, 20:00']);
  }, 60_000);
  it('a screen shows the server\'s candles and contracts, its account in lots and dollars; one from before this version gets no picture', async () => {
    const w = await world({ speed: 5 }), a = w.reg('RAHU1234', 'Rahul'), code = w.ar(w.admin, null, { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 1 }).view.master.code; expect(w.ar(a, { a: 'join', code }).r.ok).toBe(true); expect(w.ar(a, null, null).view).toBeNull();
    const f = (await ArenaFeed.open(w.gate(a), 'dev1', w.uid(a)))!; expect(f.src.def.id).toBe('nas100'); expect(f.src.fx).toMatchObject({ rate: RATE, margin: 0.05, min: 0.1, max: 72_000 }); expect(f.src.mk.M.length).toBeGreaterThan(400_000);
    for (let i = 0; i < 30; i++) { w.g.clock.t += 2500; await f.poll(); } (f as any).playAll(); const o = await f.src.placeRemote({ instrument: { type: 'FUT' }, side: 1, lots: 1.5, type: 'MKT' } as any); expect(o).toMatchObject({ ok: true }); expect(f.src.positionsDetailed()[0]).toMatchObject({ lots: 1.5 });
    for (let i = 0; i < 40; i++) { w.g.clock.t += 2500; await f.poll(); (f as any).playAll(); const h = w.host(), q = f.src.quote({ type: 'FUT' }); expect(f.src.tick().spot).toBe(h.E.d.last); expect([q.bid, q.ask]).toEqual([h.E.bestBid(), h.E.bestAsk()]); expect(f.src.marginAccount()!.equity).toBeCloseTo(h.money(h.s.accts[f.uid]).equity, 0); expect(Math.abs(f.src.getBalance().available - h.money(h.s.accts[f.uid]).free)).toBeLessThan(1); }
    const h = w.host(), M = f.src.mk.M.filter((x: any) => x.g >= f.src.mk.LIVE0 * 390) as any[], T = h.s.today!; T.bars.forEach((b, i) => expect([M[i].o, M[i].h, M[i].l, M[i].c, M[i].v]).toEqual([b[0], b[1], b[2], b[3], Math.round(b[4]) / 10])); /* the server counts whole steps, the screen also what has traded in the running one */ expect(Math.abs(f.src.contracts()!.n - h.turnover()[0] - (h.E.d.bt ? h.E.d.vol / 10 : 0))).toBeLessThan(1); const F = M[T.bars.length - 1].fp, sum = Object.values(F).reduce((s: number, x: any) => s + x[0] + x[1], 0); expect(Math.abs(sum - M[T.bars.length - 1].v)).toBeLessThan(Object.keys(F).length);      // single prices in whole contracts
    expect(M[T.bars.length - 1].buyV + M[T.bars.length - 1].sellV).toBeCloseTo(M[T.bars.length - 1].v, -1);
    const p0 = f.src.positionsDetailed()[0]; expect(await f.src.exitLots('FUT', 0.5)).toMatchObject({ ok: true }); expect(f.src.positionsDetailed()[0].lots).toBe(1); await f.src.exitAll(true); const C = f.src.closedTrades(); expect(C.reduce((s, x) => s + x.lots, 0)).toBeCloseTo(1.5, 6); for (const x of C as any[]) { expect(x.usd).toBeCloseTo((x.exit - x.entry) * x.lots, 1); expect(x.gross).toBeCloseTo(x.usd * RATE, 0); } expect(p0.usd).not.toBeNull();
    const D = f.src.book20({ type: 'FUT' })!; expect(D.b).toHaveLength(5); const most = Math.max(...D.b.map(x => x[1])); expect(most).toBeGreaterThan(300); expect(most).toBeLessThan(6000);      // the best price itself may just have been taken
  }, 60_000);
  it('over a short day and Christmas the chart goes on with Monday; a screen that opens late has the same candles', async () => {
    const w = await world({ hours: 'real', myRole: 'retail' }, NY('2026-12-24', 12, 40)); expect(w.r.r.msg).toBe('Cup is ready. It follows the real NAS100 market, which is open now.'); const f = (await ArenaFeed.open(w.gate(w.admin), 'devM', w.uid(w.admin)))!; expect(f.src.mk.clock(f.src.mk.S.cursor)).toBe('23:09'); let again = 0; f.onRebuild = () => { again++; };
    for (let i = 0; i < 700 && f.view.until == null; i++) { w.g.clock.t += 2500; await f.poll(); } (f as any).playAll(); expect(f.view.until).toBe(NY('2026-12-28', 9, 30)); expect(f.label().text).toBe('MARKET CLOSED · opens Mon 28 Dec, 20:00'); expect(f.closedText).toBe('The NAS100 market is closed. It opens Mon 28 Dec, 20:00 (Kolkata time).');
    w.g.clock.t = NY('2026-12-28', 9, 32); await f.poll(); (f as any).playAll(); expect(again).toBe(0); const L = f.src.mk.LIVE0, M = f.src.mk.M.filter((x: any) => x.d >= L) as any[]; expect(M.filter(x => x.d === L)).toHaveLength(210); expect(M.filter(x => x.d === L + 1).length).toBeGreaterThan(1); expect(M[210]).toMatchObject({ g: (L + 1) * 390, m: 0, time: '09:30' });
    const late = (await ArenaFeed.open(w.gate(w.admin), 'd2', w.uid(w.admin)))!, m = (x: ArenaFeed) => x.src.mk.M.filter((y: any) => y.d >= L).map((y: any) => [y.g, y.o, y.h, y.l, y.c, y.v]); expect(m(late)).toEqual(m(f));
  }, 60_000);
});
