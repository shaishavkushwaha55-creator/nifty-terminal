// A competition of the sixth kind (0.62.0): what expires is settled at the average of NIFTY from 15:00 to 15:30, on the server and on every screen.
import { describe, expect, it } from 'vitest';
import { ArenaFeed } from '../src/core/arena/ArenaFeed';
import { ArenaHost, type Who } from '../src/core/arena/host';
import { SCREEN, worldOf } from '../src/core/arena/world';
import { ReplaySource } from '../src/core/data/ReplaySource';
import type { Gateway } from '../src/core/storage/Gateway';
import { boss, buy, cup, key, sell, who } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const J = JSON.stringify, now6 = (seed = 1, x: any = {}) => cup(seed, { gen: 6, ...x });
type C = ReturnType<typeof now6>;
const to = (c: C, step: number) => { const at = c.h.step % c.h.W.steps; if (step > at) c.go(step - at); };
/** Goes to the morning of the next day on which an option expires. */
const expiryDay = (c: C) => { for (let i = 0; i < 12 && c.h.P.expiries()[0].d > c.h.P.k; i++) { to(c, c.h.W.steps - 1); c.go(1); c.now = c.h.s.clock.until ?? c.now; c.go(20); } expect(c.h.P.expiries()[0].d).toBe(c.h.P.k); };
const screen = async (c: C, w: Who, id = 'd1') => { const gate = { cups: [], live: null, call: async (_: string, q: any) => { const m = JSON.parse(J(q)), r = m.m ? c.h.req(w, m.m, c.now) : null; return JSON.parse(J({ ok: true, ...(r ? { r } : {}), hello: c.h.hello(w), view: c.h.view(w, m.cur, c.now) })); } } as unknown as Gateway; return (await ArenaFeed.open(gate, id, w.uid))!; };
const ok = (r: any) => { expect(r.ok, r.msg).toBe(true); return r; };
/** The average from 15:00 to 15:30 of the day that runs, from the candles that every player gets. */
const mean = (c: C) => { const l = c.h.s.today!.bars.slice(345, 375).map(b => b[3]); expect(l).toHaveLength(30); return Math.round(l.reduce((a, b) => a + b, 0) / 30 * 20) / 20; };
const two = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

describe('the settlement of such a competition', () => {
  it('belongs to the sixth kind alone', () => {
    const W = (gen: 5 | 6) => worldOf({ start: '2026-12-28', lot: 65, gen }); expect(W(6).def.mean!('2026-12-29')).toBe(true); expect(W(5).def.mean).toBeUndefined(); expect([W(6).DAY, W(6).index, W(6).len(0)]).toEqual([W(5).DAY, W(5).index, W(5).len(0)]); expect(worldOf({ start: '2026-12-28', lot: 1, market: 'nas100', gen: undefined } as any).def.mean).toBeUndefined();
  });
  it('pays the average, to whoever holds an option and from whoever sold it: all money adds up to zero', () => {
    for (const seed of [2, 4]) {
      const c = now6(seed); c.join(1); c.join(2, 'big'); expiryDay(c); const [e, n] = c.h.P.expiries(), K = Math.round(c.h.E.d.last / 50) * 50, X = { type: 'CE' as const, K: K - 200, exp: e.d }, P = { type: 'PE' as const, K, exp: e.d }, Y = { ...X, exp: n.d };
      to(c, 6880); ok(c.ask(who(1), buy(X, 1))); ok(c.ask(who(1), buy(Y, 1))); ok(c.ask(who(2), sell(P, 40))); c.go(30); expect(Object.keys(c.A(2).pos)).toEqual([key(P)]); to(c, 7200); ok(c.ask(who(1), buy(P, 2))); c.go(5); expect(c.h.leak()).toBeCloseTo(0, 5);
      to(c, 7499); expect(Object.keys(c.A(1).pos)).toHaveLength(3); const before = c.h.leak(); expect(before).toBeCloseTo(0, 5); c.go(1); const last = c.h.E.d.last, A = mean(c); expect(c.h.step % 7800).toBe(7500); expect(Object.keys(c.A(1).pos)).toEqual([key(Y)]); expect(c.A(2).pos).toEqual({});
      const out = [...c.A(1).closed, ...c.A(2).closed].filter(t => /Expiry/.test(t.exitWhy)); expect(out).toHaveLength(3); for (const t of out) { const i = t.inst as { type: 'CE' | 'PE'; K: number }; expect(t.exit).toBeCloseTo(Math.max(0, i.type === 'CE' ? A - i.K : i.K - A), 2); expect(t.exitWhy).toBe(`Expiry settlement (average ${two(A)})`); }
      expect(c.h.s.feed.filter(f => f.k === 'close').at(-1)!.text).toBe(`The index closed at ${last.toLocaleString('en-IN')}. What expires today is settled at ${two(A)}, the average of NIFTY from 15:00 to 15:30. Futures and options trade on until 15:45.`);
      expect(c.h.O.held().includes(e.d)).toBe(false); expect(c.h.leak()).toBeCloseTo(0, 5); to(c, 7799); c.go(1); expect(c.h.leak()).toBeCloseTo(0, 5); expect([...c.A(1).closed, ...c.A(2).closed].filter(t => /Expiry/.test(t.exitWhy))).toHaveLength(3);
    }
  }, 240_000);
  it('comes without a jump: in every second before it an option is worth what is left of its way', () => {
    const c = now6(8); expiryDay(c); to(c, 6900); const e = c.h.P.k, K = Math.round(c.h.E.d.last / 50) * 50, all = [K - 100, K, K + 100].flatMap(k => (['CE', 'PE'] as const).map(type => ({ type, K: k, exp: e }))), look = () => all.map(i => c.h.P.option(i)); let was = look(), S = c.h.E.d.last, most = 0;
    while (c.h.step % 7800 < 7499) { c.go(1); const q = look(), T = c.h.E.d.last; q.forEach((x, j) => { most = Math.max(most, Math.abs(x.mid - was[j].mid - (was[j].delta! + x.delta!) / 2 * (T - S))); }); was = q; S = T; } expect(most).toBeLessThan(3.5); c.go(1); const A = mean(c); all.forEach((i, j) => expect(was[j].mid).toBeCloseTo(Math.max(0.05, i.type === 'CE' ? A - i.K : i.K - A), 0));
  }, 120_000);
  it('is the same after a server has forgotten everything, in every part of that half hour', () => {
    const c = now6(5), B = now6(5); for (const x of [c, B]) { x.join(1); expiryDay(x); to(x, 6880); ok(x.ask(who(1), buy({ type: 'CE', K: Math.round(x.h.E.d.last / 50) * 50, exp: x.h.P.expiries()[0].d }, 1))); }
    for (let i = 0; i < 18; i++) { c.go(37); B.go(37); B.h = new ArenaHost(JSON.parse(J(B.h.dump()))); expect(B.h.P.ends(B.h.P.k)).toBe(c.h.P.ends(c.h.P.k)); } expect(c.h.step % 7800).toBeGreaterThan(7500); expect(J(B.h.E.dump())).toBe(J(c.h.E.dump())); expect(J(B.h.O.d)).toBe(J(c.h.O.d)); expect(J(B.A(1))).toBe(J(c.A(1))); expect(c.A(1).closed[0].exitWhy).toMatch(/average/); expect(B.h.leak()).toBeCloseTo(0, 5);
  }, 120_000);
  it('a screen shows the server’s prices in every beat of it, the average as it grows, and the same end; its Bar Replay ends there too', async () => {
    const c = now6(7); c.join(1); expiryDay(c); to(c, 6860); const F = await screen(c, who(1)), L = F.src.mk.LIVE0, e = c.h.P.expiries()[0].d, K = Math.round(c.h.E.d.last / 50) * 50; expect(F.src.mk.def.mean).toBeTruthy(); expect(F.src.settling(e + L)).toBeNull();
    expect((await F.send({ a: 'order', o: { inst: { type: 'CE', K: K - 150, exp: e }, side: 1, lots: 2, type: 'MKT' } })).ok).toBe(true); let seen = 0, in30 = 0;
    const same = () => { const h = c.h; for (const x of h.P.expiries().slice(0, 2)) for (const k of [K - 300, K, K + 150]) for (const type of ['CE', 'PE'] as const) { const s = h.P.traded({ type, K: k, exp: x.d }), q = F.src.quote({ type, strike: k, expiry: x.d + L }) as any; expect([q.ltp, q.bid, q.ask, q.delta, q.T], `${h.step} ${h.E.d.bt} ${k} ${type}`).toEqual([s.ltp, s.bid, s.ask, s.delta, s.T]); } };
    while (c.h.step % 7800 < 7520) { if (seen % 3) c.go(7); else c.beat(1 + seen % 14); await F.poll(); (F as any).playAll(); expect(F.src.steps).toBe(c.h.step); same(); seen++; const x = F.src.settling(e + L); expect(!!x).toBe(c.h.P.m >= 345 && c.h.P.m < 375); if (x) { in30++; const n = c.h.P.m - 345, l = c.h.s.today!.bars.slice(345, 345 + n).map(b => b[3]); expect(x.avg).toBeCloseTo((l.reduce((a, b) => a + b, 0) + c.h.E.d.last) / (n + 1), 6); } }
    expect(seen).toBeGreaterThan(60); expect(in30).toBeGreaterThan(40); const A = mean(c), t = F.src.closedTrades()[0] as any; expect(t.exit).toBeCloseTo(Math.max(0, A - K + 150), 2); expect(t.exitWhy).toBe(`Expiry settlement (average ${two(A)})`); expect(F.src.settling(e + L)).toBeNull();
    const R = new ReplaySource(F.src, 500_000), at = (m: number) => F.src.mk.idxOfG((e + L) * F.src.mk.DAY + m); R.seek(at(350)); expect(R.placeOrder({ instrument: { type: 'CE', strike: K - 150, expiry: e + L }, side: 1, lots: 1, type: 'MKT' }).ok).toBe(true); R.goForward(at(374)); expect((R.closedTrades() as any[])[0].exit).toBeCloseTo(t.exit, 2);
  }, 240_000);
  it('whoever is taken out, or a competition that ends, in the last minute: options at the average, not at NIFTY’s price', () => {
    const c = now6(3); c.join(1); c.join(2); expiryDay(c); const e = c.h.P.k, K = Math.round(c.h.E.d.last / 50) * 50 - 250, X = { type: 'CE' as const, K, exp: e }; to(c, 7300); for (const n of [1, 2]) ok(c.ask(who(n), buy(X, 1))); to(c, 7490); expect(c.h.P.T(e)).toBe(0); const F = c.h.P.ends(e)!; expect(F).not.toBeNull();
    ok(c.ask(boss, { a: 'end' })); for (const n of [1, 2]) { const t = c.A(n).closed[0]; expect(t.exit).toBeCloseTo(Math.max(0, F - K), 2); expect(c.A(n).pos).toEqual({}); } expect(c.h.leak()).toBeCloseTo(0, 5);
  }, 120_000);
  it('a screen from before does not show it, one from now does; one of the fifth kind is shown by both', () => {
    const cur = { G: -1, ver: -1, fn: 0, bn: -1, cid: 0 }, c = now6(6), v = cup(6, { gen: 5 }); expect(SCREEN).toBe(5); expect(c.h.view(boss, { ...cur, mk: 4 } as any, c.now)).toBeNull(); expect(c.h.view(boss, { ...cur, mk: 5 } as any, c.now)).toBeTruthy(); for (const mk of [4, 5]) expect(v.h.view(boss, { ...cur, mk } as any, v.now)).toBeTruthy();
  });
  it('NIFTY itself goes the same way as in the kind before: only what the options cost and how they end is another', () => {
    const a = now6(9), b = cup(9, { gen: 5 }); for (const c of [a, b]) { to(c, 400); expect(c.h.P.expiries()[0].d).toBe(c.h.P.k); to(c, 7000); } expect(J(a.h.s.today!.bars)).toBe(J(b.h.s.today!.bars)); const i = { type: 'CE' as const, K: Math.round(a.h.E.d.last / 50) * 50, exp: a.h.P.k }; expect(a.h.P.option(i).mid).not.toBe(b.h.P.option(i).mid); expect(b.h.P.ends(b.h.P.k)).toBeNull(); expect(a.h.P.ends(a.h.P.k)).not.toBeNull(); expect(a.h.P.ends(a.h.P.expiries()[1].d)).toBeNull();
  }, 120_000);
});
