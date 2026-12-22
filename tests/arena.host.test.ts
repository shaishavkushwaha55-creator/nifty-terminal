// A competition (0.30.0): accounts, money worked out by hand, roles, tools, the Master, and many players doing senseless things.
import { describe, expect, it } from 'vitest';
import { ArenaHost, type Acct, type Conf, type Who } from '../src/core/arena/host';
import { DAY_STEPS } from '../src/core/arena/engine';
import { ROLES, ROLE_LIST, type Role } from '../src/core/arena/rules';

/* eslint-disable @typescript-eslint/no-explicit-any */
const caps = Object.fromEntries(ROLE_LIST.map(x => [x, ROLES[x].capital])) as Record<Role, number>;
const before = Array.from({ length: 130 }, (_, i) => { const p = 24000 + Math.round(Math.sin(i / 9) * 25); return [p, p + 6, p - 6, i === 129 ? 24000 : p + 1, 90, -1]; });
const boss: Who = { uid: 'admin', name: 'Boss', lid: 'SHAI0412', admin: true }, who = (n: number): Who => ({ uid: 'u' + n, name: 'Player ' + n, lid: 'ABCD000' + n, admin: false });
/** A running competition with a clock that the test moves: go(steps). */
function cup(seed = 1, x: Partial<Conf> = {}) {
  const conf: Conf = { id: 'c1', name: 'Test Cup', seed: 4242 + seed, hseed: 7, start: '2026-12-22', price0: 24000, lot: 65, caps, code: 'TEST-1', codeOn: true, ask: true, breakMs: 60_000, days: 0, created: 0, by: 'admin', ...x };
  const c = { now: 1_000_000, h: null as unknown as ArenaHost, ask(w: Who, m: any) { return c.h.req(w, m, c.now); }, go(steps: number) { c.now += steps * 3000 / c.h.s.clock.speed; c.h.tick(c.now); }, A: (n: number) => c.h.s.accts['u' + n] as Acct,
    join(n: number, role: Role = 'retail') { return role === 'retail' ? c.ask(who(n), { a: 'join', code: 'test-1' }) : c.ask(boss, { a: 'assign', uid: 'u' + n, name: 'Player ' + n, lid: 'ABCD000' + n, role }); } };
  c.h = ArenaHost.create({ conf, before, now: c.now }); c.ask(boss, { a: 'start' }); c.go(100); return c;
}
const ce = (c: ReturnType<typeof cup>, K = Math.round(c.h.E.d.last / 50) * 50, type: 'CE' | 'PE' = 'CE') => ({ type, K, exp: c.h.P.expiries()[0].d }), key = (i: any) => (i.type === 'FUT' ? 'FUT' : `${i.exp}|${i.K}|${i.type}`), FUT = { type: 'FUT' as const };
const buy = (inst: any, lots: number, more = {}) => ({ a: 'order', o: { inst, side: 1, lots, type: 'MKT', ...more } }), sell = (inst: any, lots: number, more = {}) => ({ a: 'order', o: { inst, side: -1, lots, type: 'MKT', ...more } });
const at = (r: any) => { expect(r.ok, r.msg).toBe(true); return Number(/at (\d+\.\d\d)/.exec(r.msg)![1]); };
// Zerodha's rates, written here a second time on purpose
const optCh = (b: number, s: number, q: number) => { const v = (b + s) * q, br = 40, ex = v * 0.0003553, se = v / 1e6; return br + Math.round(s * q * 0.0015) + ex + se + 0.18 * (br + ex + se) + b * q * 0.00003; };
const futCh = (b: number, s: number, q: number) => { const v = (b + s) * q, br = Math.min(20, b * q * 0.0003) + Math.min(20, s * q * 0.0003), ex = v * 0.0000183, se = v / 1e6; return br + Math.round(s * q * 0.0005) + ex + se + 0.18 * (br + ex + se) + b * q * 0.00002; };

describe('money, worked out by hand', () => {
  it('options: average price of two buys, a part sold, the rest sold; cash after each step', () => {
    const c = cup(1); c.join(1); const i = ce(c), p1 = at(c.ask(who(1), buy(i, 3))); expect(c.h.money(c.A(1)).cash).toBeCloseTo(500000 - p1 * 195, 1);
    c.go(40); const p2 = at(c.ask(who(1), buy(i, 2))), avg = (p1 * 3 + p2 * 2) / 5; expect(c.A(1).pos[key(i)].avg).toBeCloseTo(avg, 6); expect(c.A(1).pos[key(i)].q).toBe(325);
    c.go(40); const s1 = at(c.ask(who(1), sell(i, 2))), g1 = (s1 - avg) * 130, h1 = optCh(avg, s1, 130); expect(c.A(1).closed[0]).toMatchObject({ dir: 1, lots: 2 }); expect(c.A(1).closed[0].gross).toBeCloseTo(g1, 1); expect(c.A(1).closed[0].charges).toBeCloseTo(h1, 2);
    expect(c.h.money(c.A(1)).cash).toBeCloseTo(500000 + g1 - h1 - avg * 195, 0);
    c.go(40); expect(c.ask(who(1), { a: 'exit', key: key(i) }).ok).toBe(true); const x = c.A(1).closed[0], g2 = (x.exit - avg) * 195, h2 = optCh(avg, x.exit, 195), m = c.h.money(c.A(1));
    expect(m.cash).toBeCloseTo(500000 + g1 + g2 - h1 - h2, 0); expect(m.equity).toBe(m.cash); expect(m.free).toBe(m.cash); expect(m.need).toBe(0); expect(c.h.leak()).toBeCloseTo(0, 5);
  });
  it('futures: long and short, margin 12% of the value, equity follows NIFTY point by point', () => {
    const c = cup(2); c.join(1); const p = at(c.ask(who(1), buy(FUT, 2))), S = c.h.E.d.last, m = c.h.money(c.A(1)); expect(m.equity).toBeCloseTo(500000 + (S - p) * 130, 1);
    expect(m.need).toBeCloseTo(S * 130 * 0.12, 0); expect(m.free).toBeCloseTo(500000 + (S - p) * 130 - S * 130 * 0.12, 0);
    c.go(60); c.ask(who(1), { a: 'exit', key: 'FUT' }); const x = c.A(1).closed[0]; expect(x.gross).toBeCloseTo((x.exit - p) * 130, 0); expect(x.charges).toBeCloseTo(futCh(p, x.exit, 130), 1);
    const s = at(c.ask(who(1), sell(FUT, 1))); c.go(60); c.ask(who(1), { a: 'exit', key: 'FUT' }); const y = c.A(1).closed[0]; expect(y.dir).toBe(-1); expect(y.gross).toBeCloseTo((s - y.exit) * 65, 0); expect(y.charges).toBeCloseTo(futCh(y.exit, s, 65), 1);
    expect(c.h.money(c.A(1)).cash).toBeCloseTo(500000 + x.gross + y.gross - x.charges - y.charges, 1); expect(c.h.leak()).toBeCloseTo(0, 5);
  });
  it('a long futures position turned into a short one in one order', () => {
    const c = cup(3); c.join(1); const p = at(c.ask(who(1), buy(FUT, 1))); c.go(20); const s = at(c.ask(who(1), sell(FUT, 2))), P = c.A(1).pos.FUT; expect(P.q).toBe(-65); expect(P.avg).toBeCloseTo(s, 2); expect(c.A(1).closed).toHaveLength(1); expect(c.A(1).closed[0].gross).toBeCloseTo((s - p) * 65, 0);
  });
  it('an order larger than the balance is refused with both numbers; so are too many futures lots', () => {
    const c = cup(4); c.join(1); const i = ce(c); expect((c.ask(who(1), buy(i, 200)) as any).msg).toMatch(/^Not enough balance: this order needs about ₹[\d,]+, available ₹5,00,000\.$/); expect((c.ask(who(1), buy(FUT, 5)) as any).msg).toMatch(/^Not enough margin/); expect(c.A(1).trades).toHaveLength(0); expect(at(c.ask(who(1), buy(FUT, 2)))).toBeGreaterThan(0);
    for (const lots of [0, -5, 1.5e9, 'x', null, 0.4]) expect(c.ask(who(1), buy(i, lots as number)).ok).toBe(false); expect(c.ask(who(1), { a: 'order', o: { inst: { ...i, K: i.K + 10 }, side: 1, lots: 1, type: 'MKT' } }).ok).toBe(false); expect(c.ask(who(1), { a: 'order', o: { inst: i, side: 3, lots: 1, type: 'MKT' } }).ok).toBe(false);
  });
  it('a sold option needs margin, a hedge lowers it, and buying it back frees it', () => {
    const c = cup(5); c.join(1); const i = ce(c), s = at(c.ask(who(1), sell(i, 1))), alone = c.h.money(c.A(1)); expect(alone.cash).toBeCloseTo(500000 + s * 65, 1); expect(alone.free).toBeLessThan(500000 - 24000 * 65 * 0.1);
    at(c.ask(who(1), buy({ ...i, K: i.K + 200 }, 1))); const hedged = c.h.money(c.A(1)); expect(hedged.free).toBeGreaterThan(alone.free + 100000); c.ask(who(1), { a: 'exitAll' }); const m = c.h.money(c.A(1)); expect(m.need).toBe(0); expect(m.free).toBe(m.cash);
  });
  it('a stop on the premium: it sells at the bid of the moment it triggers, the target is gone; and only once', () => {
    const c = cup(6); c.join(1); const i = ce(c), q = c.h.P.option(i), p = at(c.ask(who(1), buy(i, 2, { sl: q.ask - 3, tgt: q.ask + 3 }))); expect(c.A(1).orders).toHaveLength(2);
    for (let n = 0; n < 4000 && c.A(1).orders.length; n++) c.go(1); const x = c.A(1).closed[0]; expect(c.A(1).closed).toHaveLength(1); expect(c.A(1).pos[key(i)]).toBeUndefined(); expect(c.A(1).orders).toHaveLength(0);
    if (x.exitWhy === 'Stop-loss hit') expect(x.exit).toBeLessThan(p); else { expect(x.exitWhy).toBe('Target hit'); expect(x.exit).toBeGreaterThanOrEqual(q.ask + 3); }
  });
  it('targets and stops follow a partial exit and never open a position of their own', () => {
    const c = cup(7); c.join(1); const i = ce(c), q = c.h.P.option(i); at(c.ask(who(1), buy(i, 5, { tgt: q.ask + 2, sl: q.ask - 2 }))); at(c.ask(who(1), sell(i, 3))); expect(c.A(1).orders.map(o => o.lots)).toEqual([2, 2]);
    for (let n = 0; n < 4000 && c.A(1).orders.length; n++) c.go(1); expect(c.A(1).pos[key(i)]).toBeUndefined(); expect(c.A(1).closed[0].lots).toBe(2); at(c.ask(who(1), buy(i, 2))); at(c.ask(who(1), sell(i, 1, { tgt: 1, sl: 9999 }))); expect(c.A(1).orders).toHaveLength(0);
  });
  it('an option held to its expiry is settled at what it is worth at 15:30', () => {
    const c = cup(8); c.join(1); const i = { ...ce(c), K: Math.round(c.h.E.d.last / 50) * 50 - 100 }; while (c.h.P.k < i.exp || c.h.step % DAY_STEPS < DAY_STEPS - 20) { c.go(20); if (c.h.s.clock.until != null) c.now = c.h.s.clock.until; }
    const p = at(c.ask(who(1), buy(i, 1))); c.go(25); const S = c.h.s.days.at(-1)!.close, x = c.A(1).closed[0]; expect(x.exitWhy).toMatch(/Expiry settlement/); expect(x.exit).toBeCloseTo(Math.max(0, S - i.K), 2); expect(x.gross).toBeCloseTo((x.exit - p) * 65, 0); expect(c.h.leak()).toBeCloseTo(0, 5);
  });
  it('equity below half of the margin: the exchange closes the position, and nobody can owe money', () => {
    const c = cup(9); c.join(1); at(c.ask(who(1), buy(FUT, 2))); const A = c.A(1); A.real -= 420000; c.h.s.fees += 420000;      // a disaster: only ₹80,000 of ₹5 lakh is left for a margin of ₹3.7 lakh
    c.go(10); expect(A.pos.FUT).toBeUndefined(); expect(A.closed[0].exitWhy).toBe('Margin call'); expect(c.h.s.feed.some(f => f.k === 'margin')).toBe(true); expect(c.h.money(A).equity).toBeGreaterThanOrEqual(0); expect(c.h.leak()).toBeCloseTo(0, 5);
  });
});

describe('roles, tools and their limits', () => {
  it('each role has its capital and its tools; a tool of another role is refused', () => {
    const c = cup(11); for (const [n, r] of ROLE_LIST.entries()) { c.join(n, r); expect(c.A(n).cap).toBe(ROLES[r].capital); }
    expect(c.A(0).cap).toBe(500000); const T: Record<string, any> = { program: { side: 1, lots: 20, mins: 10 }, iceberg: { side: 1, lots: 20, show: 5, px: c.h.E.d.last - 40 }, quotes: { gap: 4, size: 5, levels: 1, max: 50 }, vol: { level: 'active' }, event: { ev: 'news' }, lab: { ctl: { mm: 0.5 } } };
    for (const [n, r] of ROLE_LIST.entries()) for (const t of Object.keys(T)) { const x = c.ask(who(n), { a: 'tool', t, ...T[t] }) as any, may = (ROLES[r].tools as string[]).includes(t); if (!may) expect(x.msg, `${r} ${t}`).toMatch(/does not have this tool/); else if (!(r === 'hedge' && t === 'iceberg')) expect(x.ok, `${r} ${t} ${x.msg}`).toBe(true); }
  });
  it('a big player may take only his share of the market at once, and hold at most 500 lots', () => {
    const c = cup(12); c.join(1, 'big'); c.go(200); const left = c.h.takeLeft(c.A(1))!; expect(left).toBeGreaterThanOrEqual(15); if (left < 200) expect((c.ask(who(1), buy(FUT, left + 1)) as any).msg).toMatch(/too large for the market now.*Use a program/); at(c.ask(who(1), buy(FUT, 10))); expect(c.h.takeLeft(c.A(1))).toBeLessThanOrEqual(left - 8);      // his own 10 lots are part of the volume too
    expect((c.ask(who(1), { a: 'tool', t: 'program', side: 1, lots: 495, mins: 200 }) as any).msg).toMatch(/at most 500 lots/);
  });
  it('a program buys its lots over its time, close to the plan, and tells when it is finished', () => {
    const c = cup(13); c.join(1, 'big'); expect(c.ask(who(1), { a: 'tool', t: 'program', side: 1, lots: 60, mins: 20 }).ok).toBe(true); c.go(200); const half = c.A(1).tool.prog!.done; expect(half).toBeGreaterThan(18); expect(half).toBeLessThan(42); c.go(230); const p = c.A(1).tool.prog!; expect(p.done).toBe(60); expect(p.on).toBe(false); expect(c.A(1).pos.FUT.q).toBe(60 * 65); expect(c.A(1).pos.FUT.avg).toBeCloseTo(p.val / 60, 4); expect(c.A(1).note!.text).toMatch(/^Program finished: buy 60 lots at /);
  });
  it('an iceberg never pays more than its price and shows only a part', () => {
    const c = cup(14); c.join(1, 'hedge'); const px = c.h.E.d.last - 4; expect(c.ask(who(1), { a: 'tool', t: 'iceberg', side: 1, lots: 40, show: 6, px }).ok).toBe(true); for (let i = 0; i < 1500 && c.A(1).tool.ice!.on; i++) { c.go(1); expect(c.h.E.ordersOf('@u1').reduce((n, o) => n + o.q, 0)).toBeLessThanOrEqual(6); } const t = c.A(1).tool.ice!; if (t.done) expect(t.val / t.done).toBeLessThanOrEqual(Math.round(px) + 1e-9);
  });
  it('the market maker\'s quotes stay inside his inventory limit and pay no charges; his other orders do', () => {
    const c = cup(15); c.join(1, 'maker'); c.ask(who(1), { a: 'tool', t: 'quotes', gap: 1, size: 10, levels: 2, max: 40, lean: true }); let most = 0; for (let i = 0; i < 1500; i++) { c.go(1); most = Math.max(most, Math.abs(c.h.E.lots('@u1'))); } expect(most).toBeGreaterThan(0); expect(most).toBeLessThanOrEqual(40); expect(c.A(1).closed.length).toBeGreaterThan(0); expect(c.A(1).ch).toBe(0);
    expect((c.ask(who(1), { a: 'exit', key: 'FUT' }) as any).msg).toMatch(/Stop your tool first|already closed/); c.ask(who(1), { a: 'tool', t: 'quotes', stop: true }); at(c.ask(who(1), buy(ce(c), 1))); c.go(5); c.ask(who(1), { a: 'exitAll' }); expect(c.A(1).ch).toBeGreaterThan(0);
  });
  it('changes by the control roles are announced to everybody two market minutes before they happen; without a trade in 60 minutes the controls lock', () => {
    const c = cup(16); c.join(1, 'vol'); c.join(2, 'event'); expect(c.ask(who(1), { a: 'tool', t: 'vol', level: 'active' }).ok).toBe(true); expect(c.h.s.feed.at(-1)!.text).toMatch(/background volatility goes to active at 09:2/); c.go(38); expect(c.h.E.d.ctl.vol).toBe(1); c.go(4); expect(c.h.E.d.ctl.vol).toBe(1.6);
    expect((c.ask(who(1), { a: 'tool', t: 'vol', level: 'calm' }) as any).msg).toMatch(/One change in 15 market minutes/); expect(c.ask(who(2), { a: 'tool', t: 'event', ev: 'bigNews' }).ok).toBe(true); expect(c.h.s.feed.at(-1)!.text).toMatch(/The direction is not known/);
    c.go(1300); expect((c.ask(who(1), { a: 'tool', t: 'vol', level: 'calm' }) as any).msg).toMatch(/controls are locked/); at(c.ask(who(1), buy(ce(c), 1))); expect(c.ask(who(1), { a: 'tool', t: 'vol', level: 'calm' }).ok).toBe(true);
  });
  it('the Market Lab: whoever chooses the direction of an event may not hold a position nor trade until a minute after it', () => {
    const c = cup(17); c.join(1, 'lab'); at(c.ask(who(1), buy(FUT, 1))); expect((c.ask(who(1), { a: 'tool', t: 'lab', ev: 'bigNews', dir: 1 }) as any).msg).toMatch(/Close your positions/); c.ask(who(1), { a: 'exitAll' }); expect(c.ask(who(1), { a: 'tool', t: 'lab', ev: 'bigNews', dir: 1 }).ok).toBe(true); expect((c.ask(who(1), buy(FUT, 1)) as any).msg).toMatch(/trade again 1 minute after it/); c.go(62); expect(c.ask(who(1), buy(FUT, 1)).ok).toBe(true);
  });
});

describe('the competition and its Master', () => {
  it('joining: the code (any letter case), a wrong code, asking and approving, turning down, only the Master decides', () => {
    const c = cup(21); expect(c.ask(who(1), { a: 'join', code: 'NOPE' }).ok).toBe(false); expect(c.ask(who(1), { a: 'join', code: ' test-1 ' }).ok).toBe(true); expect(c.ask(who(1), { a: 'join', code: 'test-1' }).ok).toBe(false);
    expect(c.ask(who(2), { a: 'join', role: 'hedge' }).ok).toBe(true); expect(c.h.s.accts.u2).toBeUndefined(); expect(c.h.hello(boss)!.asks).toBe(1); expect(c.ask(who(1), { a: 'approve', uid: 'u2', role: 'hedge' })).toEqual({ ok: false, msg: 'Only the Master can do that.' }); expect(c.ask(boss, { a: 'approve', uid: 'u2', role: 'hedge', cap: 3e8 }).ok).toBe(true); expect(c.A(2)).toMatchObject({ role: 'hedge', cap: 3e8 });
    c.ask(who(3), { a: 'join', role: 'lab' }); c.ask(boss, { a: 'reject', uid: 'u3' }); expect(c.h.hello(who(3))!.asked).toBeNull(); expect(c.h.view(who(3), { G: -1, ver: -1, fn: 0, bn: -1 }, c.now)).toBeNull();      // somebody outside does not see the market
    for (const a of ['start', 'pause', 'resume', 'end', 'speed', 'assign', 'remove', 'conf']) expect(c.ask(who(1), { a, uid: 'u2', x: 10, role: 'lab' }).ok).toBe(false);
  });
  it('late joining changes nothing for the others', () => {
    const c = cup(22); c.join(1); at(c.ask(who(1), buy(ce(c), 2))); c.go(300); const was = JSON.stringify([c.A(1), c.h.E.dump()]); c.ask(who(2), { a: 'join', code: 'TEST-1' }); expect(JSON.stringify([c.A(1), c.h.E.dump()])).toBe(was); expect(c.A(2).cap).toBe(500000);
  });
  it('pause stops the clock, resume goes on without a jump, speed changes how fast it runs, orders wait for the clock', () => {
    const c = cup(23); c.join(1); const g = c.h.step; c.now += 1500; c.ask(boss, { a: 'pause' }); c.now += 3_600_000; c.h.tick(c.now); expect(c.h.step).toBe(g); expect((c.ask(who(1), buy(FUT, 1)) as any).msg).toMatch(/paused/); c.ask(boss, { a: 'resume' }); c.now += 1400; c.h.tick(c.now); expect(c.h.step).toBe(g); c.now += 200; c.h.tick(c.now); expect(c.h.step).toBe(g + 1);
    c.ask(boss, { a: 'speed', x: 10 }); c.now += 30_000; c.h.tick(c.now); expect(c.h.step).toBeGreaterThanOrEqual(g + 100); expect(c.h.step).toBeLessThanOrEqual(g + 102); expect(c.ask(boss, { a: 'speed', x: 3 }).ok).toBe(false);
  });
  it('a day ends at 15:30, a minute later the next one opens; the last day ends the competition', () => {
    const c = cup(24, { days: 2 }); c.join(1); at(c.ask(who(1), buy(FUT, 1))); c.go(DAY_STEPS - c.h.step); expect(c.h.open).toBe(false); expect(c.h.s.days).toHaveLength(1); expect((c.ask(who(1), buy(FUT, 1)) as any).msg).toMatch(/closed/); c.now += 59_000; c.h.tick(c.now); expect(c.h.step).toBe(DAY_STEPS); c.now += 5_000; c.h.tick(c.now); expect(c.h.step).toBe(DAY_STEPS + 1); expect(c.h.open).toBe(true); expect(c.A(1).pos.FUT.q).toBe(65);
    c.now += DAY_STEPS * 3000; c.h.tick(c.now); expect(c.h.s.st).toBe('ended'); expect(c.h.s.results!.find(r => r.uid === 'u1')!.n).toBeGreaterThan(0); expect(c.A(1).pos.FUT).toBeUndefined(); expect(c.h.leak()).toBeCloseTo(0, 4);
  });
  it('ending with open positions closes them at the last price; nobody can trade any more; the ranking is final', () => {
    const c = cup(25); c.join(1); c.join(2, 'big'); const i = ce(c); at(c.ask(who(1), buy(i, 3))); at(c.ask(who(2), sell(FUT, 15))); c.ask(who(1), { a: 'order', o: { inst: FUT, side: 1, lots: 1, type: 'LMT', px: c.h.E.d.last - 50 } }); c.go(50); const S = c.h.E.d.last, v = c.h.P.option(i).ltp; expect(c.ask(boss, { a: 'end' }).ok).toBe(true);
    expect(c.A(1).closed[0]).toMatchObject({ exitWhy: 'Competition ended', exit: v }); expect(c.A(2).closed[0]).toMatchObject({ exitWhy: 'Competition ended', exit: S }); expect(c.A(1).orders).toHaveLength(0); expect(c.h.leak()).toBeCloseTo(0, 5); expect(c.ask(who(1), buy(FUT, 1)).ok).toBe(false); expect(c.ask(boss, { a: 'resume' }).ok).toBe(false);
    const rows = c.h.s.results!; expect(rows.map(r => r.rank)).toEqual([1, 1]); expect(c.h.flows().reduce((a, f) => a + f.v, 0)).toBeCloseTo(0, 0);
  });
  it('a new role starts from zero with its own capital and no rank until its first trade; removing somebody keeps the result and needs a new approval', () => {
    const c = cup(26); c.join(1); at(c.ask(who(1), buy(ce(c), 2))); c.go(40); c.ask(boss, { a: 'assign', uid: 'u1', role: 'maker', cap: 5e7 }); expect(c.A(1)).toMatchObject({ role: 'maker', cap: 5e7 }); expect(Object.keys(c.A(1).pos)).toHaveLength(0); let r = c.h.rows().find(x => x.uid === 'u1')!; expect([r.eq, r.ret, r.n]).toEqual([5e7, 0, 0]); at(c.ask(who(1), buy(ce(c), 1))); r = c.h.rows().find(x => x.uid === 'u1')!; expect(r.n).toBe(1); expect(c.h.leak()).toBeCloseTo(0, 5);
    c.ask(boss, { a: 'remove', uid: 'u1' }); expect(c.ask(who(1), buy(FUT, 1)).ok).toBe(false); expect((c.ask(who(1), { a: 'join', code: 'TEST-1' }) as any).msg).toMatch(/removed you/); expect(c.ask(who(1), { a: 'join', role: 'retail' }).ok).toBe(true); expect(c.h.leak()).toBeCloseTo(0, 5);
  });
  it('every player sees the same steps; a trade moves the ranking\'s version at once, also on a server that forgets', () => {
    const c = cup(27); c.join(1); c.join(2); c.go(7); const cur = { G: 0, ver: -1, fn: 0, bn: -1 }, a = c.h.view(who(1), cur, c.now) as any, b = c.h.view(who(2), cur, c.now) as any; expect(a.steps).toBe(b.steps); expect(a.acct.state.pos).toEqual({}); expect(JSON.stringify(a)).not.toContain(String(c.h.s.conf.seed)); expect(a.board.every((r: any) => r.n === 0)).toBe(true);
    at(c.ask(who(1), buy(FUT, 1))); const h2 = new ArenaHost(c.h.dump()), x = h2.view(who(2), { ...cur, G: a.G, bn: a.bn }, c.now) as any; expect(x.board.find((r: any) => r.uid === 'u1').n).toBe(1); expect(h2.view(who(2), { ...cur, G: a.G, bn: x.bn }, c.now)!.board).toBeUndefined();
  });
  it('the same request sent twice is done once', () => {
    const c = cup(28); c.join(1); const m = { ...buy(FUT, 1), rid: 'abc' }, a = c.ask(who(1), m), b = c.ask(who(1), m); expect(b).toEqual(a); expect(c.A(1).pos.FUT.q).toBe(65); expect(c.ask(who(2), { a: 'join', code: 'TEST-1', rid: 'abc' }).ok).toBe(true);
  });
});

describe('twelve players doing senseless things for a day', () => {
  for (const seed of [1, 2, 3]) it(`seed ${seed}: no rupee appears or disappears, books agree, limits hold`, () => {
    let r = seed * 7919 + 13; const rnd = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; }, ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1)), pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const c = cup(100 + seed), P = Array.from({ length: 12 }, (_, i) => who(i)); let worst = 0;
    const verify = (what: string) => {
      const h = c.h, l = Math.abs(h.leak()); worst = Math.max(worst, l); if (l > 0.5) throw new Error(`leak ${l} after ${what}`);
      for (const A of Object.values(h.s.accts)) {
        const lots = h.E.lots('@' + A.uid), q = (A.pos.FUT?.q ?? 0) / 65; if (lots !== q) throw new Error(`futures differ: book ${lots}, account ${q} after ${what}`);
        for (const o of A.orders) if (o.exit) { const p = A.pos[key(o.inst)]; if (!p || Math.sign(p.q) !== -o.side || o.qty > Math.abs(p.q)) throw new Error('exit without position after ' + what); }
        const max = ROLES[A.role].maxLots; if (max != null && Math.abs(q) > max) throw new Error('position limit'); if (!Number.isFinite(h.money(A).equity)) throw new Error('equity');
      }
    };
    const ask = (w: Who, m: any) => { const x = c.ask(w, m); verify(JSON.stringify(m)); return x; };
    for (const [i, w] of P.entries()) if (i % 3 === 0) ask(w, { a: 'join', code: 'test-1', role: pick(ROLE_LIST) }); else { ask(w, { a: 'join', role: ROLE_LIST[i % 7] }); ask(boss, { a: 'approve', uid: w.uid, role: ROLE_LIST[i % 7] }); }
    const act = (w: Who) => {
      const A = c.h.s.accts[w.uid], S = c.h.E.d.last, inst: any = rnd() < 0.4 ? FUT : { type: pick(['CE', 'PE']), K: Math.round(S / 50) * 50 + ri(-6, 6) * 50, exp: pick(c.h.P.expiries()).d }, side = pick([1, 1, -1]), x = rnd();
      if (x < 0.42) { const L = inst.type === 'FUT' ? S : c.h.P.option(inst).ltp, f = inst.type === 'FUT', bull = side * (inst.type === 'PE' ? -1 : 1); return ask(w, { a: 'order', o: { inst, side, lots: pick([1, 2, 3, 5, 10, 25, 40, 80, 200, 0, -3, 1.5, 'x']), type: pick(['MKT', 'MKT', 'LMT', 'SL']), px: L * (1 + (rnd() - 0.5) * (f ? 0.003 : 0.1)), trig: L * (1 + side * rnd() * (f ? 0.002 : 0.08)), ...(rnd() < 0.5 ? (rnd() < 0.5 && !f ? { ulTP: S + bull * ri(5, 60), ulSL: S - bull * ri(5, 40) } : { tgt: L * (1 + side * (f ? 0.0015 : 0.12)), sl: L * (1 - side * (f ? 0.001 : 0.1)) }) : {}) } }); }
      if (x < 0.55) { const k = A && Object.keys(A.pos); return ask(w, { a: 'exit', key: k?.length ? pick(k) : 'FUT' }); }
      if (x < 0.64) return ask(w, x < 0.62 ? { a: 'cancel', id: A?.orders.length ? pick(A.orders).id : 77777 } : { a: 'exitAll' });
      if (x < 0.72) return ask(w, { a: 'tool', t: 'program', side, lots: ri(2, 300), mins: ri(2, 60) }); if (x < 0.78) return ask(w, { a: 'tool', t: 'iceberg', side, lots: ri(20, 300), show: ri(2, 30), px: S - side * ri(1, 15) }); if (x < 0.88) return ask(w, { a: 'tool', t: 'quotes', gap: ri(1, 5), size: ri(1, 25), levels: ri(1, 3), max: ri(20, 300) });
      if (x < 0.9) return ask(w, { a: 'tool', t: pick(['program', 'iceberg', 'quotes']), stop: true }); if (x < 0.95) return ask(w, x < 0.93 ? { a: 'tool', t: 'vol', level: pick(['calm', 'normal', 'active']) } : { a: 'tool', t: 'event', ev: pick(['news', 'bigNews', 'flash']) }); if (x < 0.97) return ask(w, rnd() < 0.5 ? { a: 'tool', t: 'lab', ctl: { mm: 0.3 + rnd(), fomo: rnd() * 2 } } : { a: 'tool', t: 'lab', ev: pick(['news', 'flash', 'program', 'hunt']), dir: side });
      if (x < 0.985) return ask(w, x < 0.975 ? { a: 'leave' } : { a: 'join', code: 'TEST-1' }); return ask(boss, { a: 'assign', uid: w.uid, role: pick(ROLE_LIST), name: w.name, lid: w.lid });
    };
    while (c.h.s.days.length < 1) { c.now += pick([1000, 3000, 9000, 30000]); c.h.tick(c.now); verify('tick'); for (const w of P) if (rnd() < 0.05) act(w); if (rnd() < 0.02) { const d = c.h.dump(), h2 = new ArenaHost(d); expect(JSON.stringify(h2.dump())).toBe(JSON.stringify(d)); c.h = h2; } }
    ask(boss, { a: 'end' }); expect(worst).toBeLessThan(0.01); expect(c.h.s.results!.length).toBeGreaterThan(8);
  }, 60_000);
});
