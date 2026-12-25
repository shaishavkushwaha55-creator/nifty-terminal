// A running competition for tests, with a clock that the test moves (used by arena.host.test.ts and arena.orders.test.ts).
import { expect } from 'vitest';
import { ArenaHost, type Acct, type Conf, type Who } from '../src/core/arena/host';
import { ROLE_LIST, rolesOf, type Role } from '../src/core/arena/rules';
import { MARKETS, fxDefaults } from '../src/core/markets';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The competitions of these tests end their days at 15:30, like those that were made before 0.60.0 (gen 4). CUP_GEN=3, 2 and 1 run the same tests on the kinds before, which competitions
 *  that began then keep. What is different since then (gen 5: futures and options until 15:45) has tests of its own: late.arena.test.ts. */
export const GEN = process.env.CUP_GEN === '1' ? undefined : process.env.CUP_GEN === '2' ? 2 as const : process.env.CUP_GEN === '3' ? 3 as const : 4 as const, R = rolesOf('nifty', 1, GEN);
export const caps = Object.fromEntries(ROLE_LIST.map(x => [x, R[x].capital])) as Record<Role, number>;
export const before = Array.from({ length: 130 }, (_, i) => { const p = 24000 + Math.round(Math.sin(i / 9) * 25); return [p, p + 6, p - 6, i === 129 ? 24000 : p + 1, 90, -1]; });
export const boss: Who = { uid: 'admin', name: 'Boss', lid: 'SHAI0412', admin: true }, who = (n: number): Who => ({ uid: 'u' + n, name: 'Player ' + n, lid: 'ABCD000' + n, admin: false });
/** A running competition with a clock that the test moves: go(steps). */
export function cup(seed = 1, x: Partial<Conf> = {}) {
  const conf: Conf = { id: 'c1', name: 'Test Cup', seed: 4242 + seed, hseed: 7, start: '2026-12-22', price0: 24000, lot: 65, caps, code: 'TEST-1', codeOn: true, ask: true, breakMs: 60_000, days: 0, created: 0, by: 'admin', ...(GEN && !x.market ? { gen: GEN } : {}), ...x };
  const c = { now: 1_000_000, h: null as unknown as ArenaHost, ask(w: Who, m: any) { return c.h.req(w, m, c.now); }, go(steps: number) { c.now += steps * 3000 / c.h.s.clock.speed; c.h.tick(c.now); }, /** a fifth of a second */ beat(n = 1) { for (let i = 0; i < n; i++) { c.now += 200 / c.h.s.clock.speed; c.h.tick(c.now); } }, A: (n: number) => c.h.s.accts['u' + n] as Acct,
    join(n: number, role: Role = 'retail') { return role === 'retail' ? c.ask(who(n), { a: 'join', code: 'test-1' }) : c.ask(boss, { a: 'assign', uid: 'u' + n, name: 'Player ' + n, lid: 'ABCD000' + n, role }); } };
  c.h = ArenaHost.create({ conf, before: before.map(b => b.map((v, i) => (i < 4 ? v + conf.price0 - 24000 : v))), now: c.now }); c.ask(boss, { a: 'start' }); c.go(100); return c;
}
export const ce = (c: ReturnType<typeof cup>, K = Math.round(c.h.E.d.last / 50) * 50, type: 'CE' | 'PE' = 'CE') => ({ type, K, exp: c.h.P.expiries()[0].d }), key = (i: any) => (i.type === 'FUT' ? 'FUT' : `${i.exp}|${i.K}|${i.type}`), FUT = { type: 'FUT' as const };
export const buy = (inst: any, lots: number, more = {}) => ({ a: 'order', o: { inst, side: 1, lots, type: 'MKT', ...more } }), sell = (inst: any, lots: number, more = {}) => ({ a: 'order', o: { inst, side: -1, lots, type: 'MKT', ...more } });
export const at = (r: any) => { expect(r.ok, r.msg).toBe(true); return Number(/at (\d+\.\d\d)/.exec(r.msg)![1]); };
// Zerodha's rates, written here a second time on purpose
/** What one order costs. */
export const leg = (kind: 'FUT' | 'OPT', side: 1 | -1, px: number, q: number) => { const v = px * q, F = kind === 'FUT', br = F ? Math.min(20, v * 0.0003) : 20, ex = v * (F ? 0.0000183 : 0.0003553), se = v / 1e6; return br + (side < 0 ? Math.round(v * (F ? 0.0005 : 0.0015)) : 0) + ex + se + 0.18 * (br + ex + se) + (side > 0 ? v * (F ? 0.00002 : 0.00003) : 0); };
export const optCh = (b: number, s: number, q: number) => { const v = (b + s) * q, br = 40, ex = v * 0.0003553, se = v / 1e6; return br + Math.round(s * q * 0.0015) + ex + se + 0.18 * (br + ex + se) + b * q * 0.00003; };
export const futCh = (b: number, s: number, q: number) => { const v = (b + s) * q, br = Math.min(20, b * q * 0.0003) + Math.min(20, s * q * 0.0003), ex = v * 0.0000183, se = v / 1e6; return br + Math.round(s * q * 0.0005) + ex + se + 0.18 * (br + ex + se) + b * q * 0.00002; };

/** The same on NAS100 (0.44.0). Day 1 is Wednesday 23 December 2026, day 2 the short one before Christmas, day 3 Monday the 28th. */
export const nas = (seed = 1, x: Partial<Conf> = {}) => { const fx = fxDefaults(MARKETS.nas100); return cup(seed, { market: 'nas100', fx, lot: 1, start: '2026-12-23', price0: 27900, caps: Object.fromEntries(ROLE_LIST.map(r => [r, rolesOf('nas100', x.fx?.lot)[r].capital])) as Record<Role, number>, ...x }); };
