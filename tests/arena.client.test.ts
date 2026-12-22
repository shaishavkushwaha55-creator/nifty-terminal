// A competition on a player's screen (0.30.0): the screen shows exactly what the server has. Same candles, same option prices, same balance.
import { beforeAll, describe, expect, it } from 'vitest';
import { loadGatekeeper } from './gasMock';
import { ArenaFeed } from '../src/core/arena/ArenaFeed';
import { ArenaHost } from '../src/core/arena/host';
import { marginOf } from '../src/core/arena/margin';
import { GatewayError, type Gateway } from '../src/core/storage/Gateway';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => { (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
const LOOK = { G: -2, ver: -1, fn: 0, bn: -1, cid: 0 };
async function world(speed = 1) {
  const g = loadGatekeeper(), admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string, S = { down: 0 }; g.post({ op: 'adminReg', token: admin, open: true });
  const gate = (token: string) => ({ call: async (op: string, body: any = {}) => { if (S.down > 0) { S.down--; throw new GatewayError('offline', 'No connection.'); } const r = g.post({ op, token, ...body }); if (!r.ok) throw new GatewayError(r.code, r.code); return r; } }) as unknown as Gateway;
  const reg = (id: string, name: string) => g.post({ op: 'signup', id, name, password: 'player-pass-1', email: id.toLowerCase() + '@example.com', label: 'x' }).token as string, ar = (token: string, m?: any, cur?: any) => g.post({ op: 'ar', token, ...(m ? { m } : {}), ...(cur !== undefined ? { cur } : {}) });
  ar(admin, { a: 'create', name: 'Cup', speed, go: true }); const code = ar(admin, null, LOOK).view.master.code, a = reg('RAHU1234', 'Rahul'), b = reg('NEHA5678', 'Neha'); ar(a, { a: 'join', code }); ar(b, { a: 'join', code });
  const uid = (t: string) => g.post({ op: 'whoami', token: t }).uid as string, host = () => new ArenaHost(JSON.parse(cacheState(g)).s);
  return { g, S, gate, admin, a, b, uid, ar, host };
}
/** The market as the gatekeeper's quick copy has it. */
const cacheState = (g: any) => { const p = JSON.parse(g.cache.get('ar:p')); let out = ''; for (let i = 0; i < p.n; i++) out += g.cache.get(`ar:${p.at}:${i}`).slice(p.tag.length); return out; };
const minutes = (f: ArenaFeed) => f.src.mk.M.filter((x: any) => x.g >= f.src.mk.LIVE0 * 375).map((x: any) => [x.o, x.h, x.l, x.c, x.v]);

describe('a player\'s screen and the server', () => {
  it('candles, price, option chain, futures bid and ask and the balance are the server\'s, after every answer', async () => {
    const w = await world(5), f = (await ArenaFeed.open(w.gate(w.a), 'dev1', w.uid(w.a)))!; expect(f.src.mk.days.length).toBeGreaterThan(1300); let checked = 0;
    for (let i = 0; i < 120; i++) {
      w.g.clock.t += 2500; await f.poll(); (f as any).playAll(); const h = w.host(); expect(f.src.steps).toBe(h.step); expect(f.src.tick().spot).toBe(h.E.d.last);
      const exp = h.P.expiries(); expect(f.src.expiryList().map(e => e.d - f.src.mk.LIVE0)).toEqual(exp.map(e => e.d)); const K0 = Math.round(h.E.d.last / 50) * 50;
      for (const e of exp.slice(0, 2)) for (const K of [K0 - 300, K0, K0 + 150]) for (const type of ['CE', 'PE'] as const) { const s = h.P.option({ type, K, exp: e.d }), c = f.src.quote({ type, strike: K, expiry: e.d + f.src.mk.LIVE0 }); expect([c.ltp, c.bid, c.ask]).toEqual([s.ltp, s.bid, s.ask]); checked++; }
      const q = f.src.quote({ type: 'FUT' }); expect([q.bid, q.ask]).toEqual([h.E.bestBid(), h.E.bestAsk()]); expect(f.src.getBalance().available).toBe(Math.round(h.money(h.s.accts[f.uid]).free));
      if (i === 20) expect((await f.send({ a: 'order', o: { inst: { type: 'CE', K: K0, exp: exp[0].d }, side: 1, lots: 3, type: 'MKT' } })).ok).toBe(true); if (i === 60) expect((await f.src.exitRemote(f.src.positionsDetailed()[0].key)).ok).toBe(true);
    }
    expect(checked).toBeGreaterThan(1000); expect(f.src.closedTrades()).toHaveLength(1);
  });
  it('a screen opened late has the same candles as one that watched from the start', async () => {
    const w = await world(10), f = (await ArenaFeed.open(w.gate(w.a), 'd1', w.uid(w.a)))!; for (let i = 0; i < 400; i++) { w.g.clock.t += 2500; await f.poll(); } (f as any).playAll(); const late = (await ArenaFeed.open(w.gate(w.b), 'd2', w.uid(w.b)))!, m1 = minutes(f), m2 = minutes(late); expect(m1.length).toBeGreaterThan(150); expect(m2).toEqual(m1); expect(late.src.mk.prevClose()).toBe(f.src.mk.prevClose());
    for (const c of m1) { expect(c[1]).toBeGreaterThanOrEqual(Math.max(c[0], c[3])); expect(c[2]).toBeLessThanOrEqual(Math.min(c[0], c[3])); expect(c[4]).toBeGreaterThan(0); }
  });
  it('over a night: the chart goes on with the next day; the clock says closed in between', async () => {
    const w = await world(10), f = (await ArenaFeed.open(w.gate(w.a), 'd1', w.uid(w.a)))!; let closed = false, again = 0; f.onRebuild = () => { again++; }; for (let i = 0; i < 1100 && f.src.steps < 7700; i++) { w.g.clock.t += 2500; await f.poll(); (f as any).playAll(); if (f.view.until != null) { closed = true; expect(f.open).toBe(false); expect(f.label().text).toMatch(/^CLOSED · next day in \d:\d\d$/); } } expect(closed).toBe(true); expect(again).toBeLessThanOrEqual(1); if (!again) { expect(f.src.steps).toBeGreaterThan(7500); expect(minutes(f)).toHaveLength(Math.ceil(f.src.steps / 20)); }
  });
  it('an order whose answer got lost is sent again and done once; without a connection the screen says so', async () => {
    const w = await world(), f = (await ArenaFeed.open(w.gate(w.a), 'd1', w.uid(w.a)))!; w.g.clock.t += 6000; await f.poll(); w.S.down = 1; const r = await f.send({ a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' } }); expect(r.ok).toBe(true); expect(w.host().s.accts[f.uid].n).toBe(1); w.S.down = 5; await f.poll(); expect(f.status).toBe('error'); expect(f.open).toBe(false); expect(f.label().text).toBe('RECONNECTING…'); w.S.down = 0; await f.poll(); expect(f.status).toBe('on');
  }, 20_000);
  it('the margin shown in the ticket is the margin the server takes', async () => {
    const w = await world(), f = (await ArenaFeed.open(w.gate(w.a), 'd1', w.uid(w.a)))!; w.g.clock.t += 60_000; await f.poll(); (f as any).playAll(); const h = w.host(), S = h.E.d.last, K = Math.round(S / 50) * 50, exp = h.P.expiries()[0].d, inst = { type: 'CE' as const, K, exp }, q = h.P.option(inst), was = h.money(h.s.accts[f.uid]).free;
    const fut = marginOf(null, S) * 65; expect(fut).toBeCloseTo(was - h.money(h.s.accts[f.uid], { inst: { type: 'FUT' }, q: 65, px: S }).free, 0);
    const opt = marginOf({ K, type: 'CE', prem: q.bid, value: x => h.P.value(inst, x) }, S) * 65; expect(Math.abs(opt - (was - h.money(h.s.accts[f.uid], { inst, q: -65, px: q.bid }).free))).toBeLessThan(5);
  });
});
