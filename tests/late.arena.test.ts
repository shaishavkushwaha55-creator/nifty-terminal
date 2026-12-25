// A competition of the fifth kind (0.60.0): NIFTY's futures and options trade until 15:45, what expires on a day ends at 15:30.
import { describe, expect, it } from 'vitest';
import { ArenaFeed } from '../src/core/arena/ArenaFeed';
import { ArenaHost, type Who } from '../src/core/arena/host';
import { worldOf } from '../src/core/arena/world';
import type { Gateway } from '../src/core/storage/Gateway';
import { boss, buy, cup, FUT, key, who } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const J = JSON.stringify, late = (seed = 1, x: any = {}) => cup(seed, { gen: 5, ...x });
type C = ReturnType<typeof late>;
/** Runs to a step of the day that runs now. */
const to = (c: C, step: number) => { const at = c.h.step % c.h.W.steps; if (step > at) c.go(step - at); };
/** Goes to the morning of the next day on which an option expires. */
const expiryDay = (c: C) => { for (let i = 0; i < 12 && c.h.P.expiries()[0].d > c.h.P.k; i++) { to(c, c.h.W.steps - 1); c.go(1); c.now = c.h.s.clock.until ?? c.now; c.go(20); } expect(c.h.P.expiries()[0].d).toBe(c.h.P.k); };
/** A screen on this server: what it says travels as text, like over the internet. */
const screen = async (c: C, w: Who, id = 'd1') => { const gate = { cups: [], live: null, call: async (_: string, q: any) => { const m = JSON.parse(J(q)), r = m.m ? c.h.req(w, m.m, c.now) : null; return JSON.parse(J({ ok: true, ...(r ? { r } : {}), hello: c.h.hello(w), view: c.h.view(w, m.cur, c.now) })); } } as unknown as Gateway; return (await ArenaFeed.open(gate, id, w.uid))!; };
const ok = (r: any) => { expect(r.ok, r.msg).toBe(true); return r; };

describe('the day of such a competition', () => {
  it('has 390 minutes, the last fifteen of them calm; a day in autumn 385; one of the fourth kind 375', () => {
    const W = worldOf({ start: '2026-12-28', lot: 65, gen: 5 }), V = worldOf({ start: '2026-12-28', lot: 65, gen: 4 });
    expect([W.DAY, W.steps, W.index, W.len(0), W.len(3)]).toEqual([390, 7800, 375, 390, 390]); expect([V.DAY, V.steps, V.index, V.len(0)]).toEqual([375, 7500, 375, 375]); expect(worldOf({ start: '2026-12-01', lot: 65, gen: 5 }).len(0)).toBe(385);
    expect([10, 200, 374].map(m => W.tod(m, 390))).toEqual([10, 200, 374].map(m => V.tod(m, 375))); expect(W.tod(375, 390)).toBeLessThan(W.tod(200, 390) / 2);
  });
  it('closes at 15:45, and a little is traded after 15:30, in futures and options', () => {
    const c = late(3); to(c, 7500); const lots = () => c.h.s.today!.fut![0], a = lots(), o = c.h.O.today.lots; expect(c.h.open).toBe(true); expect(c.h.P.clock(375)).toBe('15:30'); to(c, 7799); expect(c.h.open).toBe(true);
    const f = lots(), n = c.h.O.today.lots; expect(f).toBeGreaterThan(a); expect(n).toBeGreaterThan(o); expect((f - a) / f).toBeLessThan(0.06); expect((n - o) / n).toBeLessThan(0.05);
    c.go(1); expect(c.h.open).toBe(false); expect(c.h.s.days).toHaveLength(1); expect(c.h.leak()).toBeCloseTo(0, 5); c.now = c.h.s.clock.until!; c.go(20); expect(c.h.P.k).toBe(1); expect(c.h.open).toBe(true); expect(c.h.step).toBeGreaterThan(7800);
  }, 60_000);
  it('an option of the day is settled at the price of 15:30, orders on it go; the next one and the futures trade on', () => {
    const c = late(2); c.join(1); expiryDay(c); const [e, n] = c.h.P.expiries(), K = Math.round(c.h.E.d.last / 50) * 50 - 300, X = { type: 'CE' as const, K, exp: e.d }, Y = { ...X, exp: n.d };
    to(c, 7000); ok(c.ask(who(1), buy(X, 1))); ok(c.ask(who(1), buy(Y, 1))); ok(c.ask(who(1), { a: 'order', o: { inst: { type: 'CE', K: K + 300, exp: e.d }, side: 1, lots: 1, type: 'LMT', px: 0.05 } })); c.go(20); expect(Object.keys(c.A(1).pos).sort()).toEqual([key(X), key(Y)].sort());
    to(c, 7499); expect(Object.keys(c.A(1).pos)).toHaveLength(2); c.go(1); const at = c.h.E.d.last; expect(c.h.step % 7800).toBe(7500); expect(Object.keys(c.A(1).pos)).toEqual([key(Y)]); expect(c.A(1).orders).toEqual([]);
    const bells = () => c.h.s.feed.filter(f => f.k === 'close' && /^The index closed/.test(f.text)); expect(bells().at(-1)!.text).toBe(`The index closed at ${at.toLocaleString('en-IN')}. What expires today is settled at this price. Futures and options trade on until 15:45.`); expect(bells()).toHaveLength(c.h.P.k + 1); if (c.h.P.k) expect(bells()[0].text).toMatch(/^The index closed at [\d,]+\. Futures and options trade on until 15:45\.$/);
    const x = c.A(1).closed[0]; expect(x.exitWhy).toMatch(/Expiry settlement/); expect(x.exit).toBeCloseTo(Math.max(0, at - K), 2); expect(c.h.O.held().includes(e.d)).toBe(false); expect(c.h.leak()).toBeCloseTo(0, 5);
    expect(c.ask(who(1), buy(X, 1)).ok).toBe(false); expect(c.h.P.expiries()[0].d).toBe(n.d); ok(c.ask(who(1), buy(Y, 1))); ok(c.ask(who(1), buy(FUT, 1))); c.go(20); expect(c.A(1).pos[key(Y)].q).toBe(130); expect(c.A(1).pos.FUT.q).toBe(65); expect(c.h.leak()).toBeCloseTo(0, 5);
    // and at 15:45 nothing is settled a second time
    const was = c.A(1).closed.length; to(c, 7799); c.go(1); expect(c.h.open).toBe(false); expect(c.A(1).closed.filter(t => /Expiry/.test(t.exitWhy))).toHaveLength(1); expect(c.A(1).closed.length).toBeGreaterThanOrEqual(was); expect(c.h.leak()).toBeCloseTo(0, 5);
  }, 120_000);
  it('is the same after a server has forgotten everything, also between 15:30 and 15:45 of an expiry day', () => {
    const c = late(5), B = late(5); for (const x of [c, B]) { x.join(1); expiryDay(x); to(x, 7400); ok(x.ask(who(1), buy({ type: 'CE', K: Math.round(x.h.E.d.last / 50) * 50, exp: x.h.P.expiries()[0].d }, 1))); ok(x.ask(who(1), buy(FUT, 1))); }
    for (let i = 0; i < 9; i++) { c.go(37); B.go(37); B.h = new ArenaHost(JSON.parse(J(B.h.dump()))); } expect(c.h.step % 7800).toBeGreaterThan(7500); expect(J(B.h.E.dump())).toBe(J(c.h.E.dump())); expect(J(B.A(1))).toBe(J(c.A(1))); expect(B.h.leak()).toBeCloseTo(0, 5);
  }, 120_000);
  it('a screen shows the server\'s prices on an expiry day until 15:45: candles, options, the list of expiries, the account', async () => {
    const c = late(7); c.join(1); expiryDay(c); to(c, 7300); const F = await screen(c, who(1)), L = F.src.mk.LIVE0, e = c.h.P.expiries()[0].d, K = Math.round(c.h.E.d.last / 50) * 50; expect(F.src.mk.def.index).toBe(375); expect(F.src.mk.hhmm(F.src.mk.now().m)).toBe('15:19');
    expect((await F.send({ a: 'order', o: { inst: { type: 'CE', K, exp: e }, side: 1, lots: 2, type: 'MKT' } })).ok).toBe(true); let calm = 0, seen = 0;
    while (c.h.open) {
      c.go(20); await F.poll(); (F as any).playAll(); const h = c.h; expect(F.src.steps).toBe(h.step); expect(F.src.tick().spot).toBe(h.E.d.last); if (!h.open) break; const exp = h.P.expiries(), late = h.step % 7800 >= 7500; if (late) calm++; seen++;
      expect(F.src.expiryList().map(x => x.d - L)).toEqual(exp.map(x => x.d)); expect(exp.some(x => x.d === e)).toBe(!late); expect(F.src.positionsDetailed()).toHaveLength(late ? 0 : 1);
      for (const x of exp.slice(0, 2)) for (const k of [K - 300, K, K + 150]) for (const type of ['CE', 'PE'] as const) { const s = h.P.traded({ type, K: k, exp: x.d }), q = F.src.quote({ type, strike: k, expiry: x.d + L }); expect([q.ltp, q.bid, q.ask]).toEqual([s.ltp, s.bid, s.ask]); }
    }
    expect([seen, calm]).toEqual([24, 15]); const day = F.src.mk.M.filter((x: any) => x.d === L + c.h.P.k); expect(day).toHaveLength(390); expect(F.src.mk.hhmm(day.at(-1).m)).toBe('15:44'); expect(F.src.closedTrades()[0].exitWhy).toMatch(/Expiry settlement/); expect(F.open).toBe(false);
    // a screen that opens in the evening has the same day
    const G = await screen(c, boss, 'd2'), other = G.src.mk.M.filter((x: any) => x.d === L + c.h.P.k), bar = (x: any) => [x.o, x.h, x.l, x.c, x.v]; expect(other.map(bar)).toEqual(day.map(bar));
  }, 120_000);
  it('a screen from before does not show it, one from now does', () => {
    const c = late(6), cur = { G: -1, ver: -1, fn: 0, bn: -1, cid: 0 }; c.join(1); for (const w of [boss, who(1)]) { expect(c.h.view(w, { ...cur, mk: 3 } as any, c.now)).toBeNull(); expect(c.h.view(w, { ...cur, mk: 4 } as any, c.now)).toBeTruthy(); }
    const v = cup(6, { gen: 4 }); expect(v.h.view(boss, { ...cur, mk: 3 } as any, v.now)).toBeTruthy();
  });
});
