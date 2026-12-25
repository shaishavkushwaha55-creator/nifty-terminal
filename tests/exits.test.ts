// One target and one stop for a trade (0.35.0): the same rule on this device, in a replay and on the server of a competition.
import { beforeAll, describe, expect, it } from 'vitest';
import { SimSource } from '../src/core/data/SimSource';
import { ReplaySource } from '../src/core/data/ReplaySource';
import { ArenaFeed } from '../src/core/arena/ArenaFeed';
import { crossed, gainsUp } from '../src/core/exits';
import { GatewayError, type Gateway } from '../src/core/storage/Gateway';
import { loadGatekeeper } from './gasMock';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => { (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
const FUT = { type: 'FUT' } as const, live = () => { const s = new SimSource(777); s.setCapital(5_000_000); s.advance(20 * 375 + 20 * 60); return s; };
const pos = (s: SimSource) => s.positionsDetailed()[0], ex = (s: SimSource) => ({ tp: pos(s)?.tp?.v ?? null, sl: pos(s)?.sl?.v ?? null }), lots = (s: SimSource) => s.openOrders().map(o => o.qty / 65);
const option = (s: SimSource, type: 'CE' | 'PE') => ({ type, strike: Math.round(s.tick().spot / 50) * 50, expiry: s.expiryList()[1].d });

describe('which side is which', () => {
  it('a trade gains with the chart: long CE, long futures, short PE', () => { expect([gainsUp('CE', 65), gainsUp('CE', -65), gainsUp('PE', 65), gainsUp('PE', -65), gainsUp('FUT', 65), gainsUp('FUT', -65)]).toEqual([true, false, false, true, true, false]); });
  it('only a level the price has crossed is refused; a stop beyond the entry is fine', () => {
    const f = String; expect(crossed('sl', 105, 110, true, f)).toBeNull(); expect(crossed('sl', 110, 110, true, f)).toMatch(/already crossed 110\. The stop must be below 110/); expect(crossed('tp', 108, 110, true, f)).toMatch(/target must be above/); expect(crossed('tp', 108, 110, false, f)).toBeNull(); expect(crossed('sl', 108, 110, false, f)).toMatch(/must be above/); expect(crossed('tp', 0, 110, true, f)).toMatch(/Enter a price/);
  });
});

for (const [name, make] of [['the private market', live], ['a bar replay', () => { const s = live(), r = new ReplaySource(s, 5_000_000); r.rm.seek(s.mk.M.findIndex((c: any) => c.d === s.mk.INTRA0 + 800 && c.m === 60)); return r; }]] as [string, () => SimSource][]) describe('futures in ' + name, () => {
  it('set, moved, taken away; one of each, for the whole position; the other one stays', async () => {
    const s = make(); expect(s.placeOrder({ instrument: FUT, side: 1, lots: 2, type: 'MKT' }).ok).toBe(true); const S = s.tick().spot; expect(ex(s)).toEqual({ tp: null, sl: null }); expect(pos(s).spotIn).toBe(pos(s).avg);      // the entry line stands at the fill
    expect((await s.setExits('FUT', { tp: { v: S + 60 } })).ok).toBe(true); expect(ex(s)).toEqual({ tp: S + 60, sl: null }); expect((await s.setExits('FUT', { sl: { v: S - 30 } })).ok).toBe(true); expect(ex(s)).toEqual({ tp: S + 60, sl: S - 30 }); expect(lots(s)).toEqual([2, 2]);
    await s.setExits('FUT', { tp: { v: S + 80 } }); expect(ex(s)).toEqual({ tp: S + 80, sl: S - 30 }); expect(s.openOrders()).toHaveLength(2); await s.setExits('FUT', { sl: null }); expect(ex(s)).toEqual({ tp: S + 80, sl: null });
    const bad = await s.setExits('FUT', { tp: { v: S - 5 } }); expect(bad.ok).toBe(false); expect(bad.message).toMatch(/already crossed/); expect(ex(s)).toEqual({ tp: S + 80, sl: null });
  });
  it('more lots: the average moves and target and stop cover them; fewer lots: they shrink; closed: they are gone', async () => {
    const s = make(); s.placeOrder({ instrument: FUT, side: -1, lots: 1, type: 'MKT' }); const S = s.tick().spot; await s.setExits('FUT', { tp: { v: S - 100 }, sl: { v: S + 100 } }); (s as any).mk.A.pos.FUT.avg = S - 20;
    s.placeOrder({ instrument: FUT, side: -1, lots: 3, type: 'MKT' }); expect(lots(s)).toEqual([4, 4]); expect(pos(s).avg).toBeCloseTo((S - 20 + 3 * (S - 0.5)) / 4, 6); expect(pos(s).spotIn).toBe(pos(s).avg); expect(ex(s)).toEqual({ tp: S - 100, sl: S + 100 });
    s.placeOrder({ instrument: FUT, side: 1, lots: 3, type: 'MKT' }); expect(lots(s)).toEqual([1, 1]); s.exitPosition('FUT'); expect(s.openOrders()).toHaveLength(0);
  });
  it('a new order with its own target replaces the old one for the whole position', async () => {
    const s = make(); const S = s.tick().spot; s.placeOrder({ instrument: FUT, side: 1, lots: 1, type: 'MKT', bracket: { target: S + 50, stop: S - 50 } }); s.placeOrder({ instrument: FUT, side: 1, lots: 2, type: 'MKT', bracket: { target: S + 70 } }); expect(ex(s)).toEqual({ tp: S + 70, sl: S - 50 }); expect(lots(s)).toEqual([3, 3]);
  });
});

describe('futures: hits', () => {
  it('long and short: ₹ = (price − entry) × quantity; one is hit, the other one goes; a short spike inside a step counts', async () => {
    let tp = 0, sl = 0; for (let n = 0; n < 14; n++) {
      const s = live(); s.advance(n * 211); if (s.atClose || s.tick().market !== 'open') continue; const side = n % 2 ? 1 : -1; s.placeOrder({ instrument: FUT, side, lots: 2, type: 'MKT' }); const S = s.tick().spot, e = pos(s).avg; await s.setExits('FUT', { tp: { v: S + side * 14 }, sl: { v: S - side * 14 } });
      for (let i = 0; i < 4000 && s.positionsDetailed().length; i++) { s.advance(1); const p = pos(s); if (p) { expect(p.pnl).toBeCloseTo((p.ltp - e) * 130 * side, 6); expect(p.ltp).toBe(s.tick().spot); } if (s.atClose) s.openNextSession(); }
      const t = s.closedTrades()[0]; expect(s.openOrders()).toHaveLength(0); expect(t.gross).toBeCloseTo((t.exit - e) * 130 * side, 2); expect(t.dir).toBe(side);
      if (/target/i.test(t.exitWhy)) { tp++; expect((t.exit - (S + side * 14)) * side).toBeGreaterThanOrEqual(-1e-9); } else { sl++; expect(t.exitWhy).toBe('Stop-loss hit'); }
    }
    expect(tp).toBeGreaterThan(1); expect(sl).toBeGreaterThan(1);
  });
  it('a stop beyond the entry locks in profit', async () => {
    const s = live(); s.placeOrder({ instrument: FUT, side: 1, lots: 1, type: 'MKT' }); const A = s.mk.A as any; A.pos.FUT.avg = s.tick().spot - 40; const e = A.pos.FUT.avg; expect((await s.setExits('FUT', { sl: { v: e + 15 } })).ok).toBe(true); expect(ex(s).sl).toBe(e + 15);
    for (let i = 0; i < 6000 && s.positionsDetailed().length; i++) { s.advance(1); if (s.atClose) s.openNextSession(); } const t = s.closedTrades()[0]; expect(t.exitWhy).toBe('Stop-loss hit'); expect(t.gross).toBeGreaterThan(0);
  });
  it('in a replay the fill stands at the very level, whatever the speed', async () => {
    const run = async (chunk: number) => { const s = live(), r = new ReplaySource(s, 5_000_000); r.rm.seek(s.mk.M.findIndex((c: any) => c.d === s.mk.INTRA0 + 800 && c.m === 30)); r.placeOrder({ instrument: FUT, side: 1, lots: 1, type: 'MKT' }); const S = r.tick().spot; await r.setExits('FUT', { tp: { v: S + 25.05 }, sl: { v: S - 18.05 } }); for (let i = 0; i < 1e5 && r.closedTrades().length === 0; i++) r.rm.ticks(chunk); const t = r.closedTrades()[0]; return [t.exit, t.exitWhy, t.closedAt, t.gross, S]; };
    const a = await run(1); expect(await run(500)).toEqual(a); expect(/target/i.test(a[1] as string) ? a[0] : (a[0] as number) + 0.5).toBeCloseTo((a[4] as number) + (/target/i.test(a[1] as string) ? 25.05 : -18.05), 6);
  });
});

describe('a waiting futures order', () => {
  it('moves with and without its target and stop; levels on the wrong side and prices that would fill at once are refused', async () => {
    const s = live(), S = s.tick().spot; s.placeOrder({ instrument: FUT, side: 1, lots: 1, type: 'LMT', price: S - 40, bracket: { target: S + 20, stop: S - 70 } }); const o = () => s.openOrders()[0], id = o().id; expect(o()).toMatchObject({ inst: 'FUT', tgt: S + 20, stop: S - 70 });
    expect((await s.moveOrder(id, { price: S - 50 })).ok).toBe(true); expect(o()).toMatchObject({ price: S - 50, tgt: S + 20, stop: S - 70 }); expect((await s.moveOrder(id, { price: S - 30, tp: { v: S + 40 }, sl: { v: S - 50 } })).ok).toBe(true); expect(o()).toMatchObject({ price: S - 30, tgt: S + 40, stop: S - 50 });
    expect((await s.moveOrder(id, { price: S + 3 })).message).toMatch(/would fill at once/); expect((await s.moveOrder(id, { sl: { v: S - 10 } })).message).toMatch(/stop must be below the order's price/); expect(o()).toMatchObject({ price: S - 30, stop: S - 50 }); await s.moveOrder(id, { tp: null }); expect(o().tgt).toBeNull();
    s.cancelOrder(id); s.placeOrder({ instrument: FUT, side: -1, lots: 1, type: 'SL', trigger: S - 40 }); expect((await s.moveOrder(o().id, { price: S + 5 })).message).toMatch(/must stay below/); expect((await s.moveOrder(o().id, { price: S - 25 })).ok).toBe(true); expect(o().trigger).toBe(S - 25); expect((await s.moveOrder(999, { price: S })).message).toMatch(/no longer exists/);
  });
});

describe('options keep their rules', () => {
  it('a NIFTY level or a premium; CE gains up, PE gains down; setting one kind replaces the other kind', async () => {
    const s = live(), S = s.tick().spot; s.placeOrder({ instrument: option(s, 'PE'), side: 1, lots: 2, type: 'MKT', bracket: { stop: 5 } }); const k = pos(s).key; expect(pos(s)).toMatchObject({ up: false, sl: { v: 5, prem: true }, tp: null });
    expect((await s.setExits(k, { tp: { v: S - 40 }, sl: { v: S + 30 } })).ok).toBe(true); expect(pos(s)).toMatchObject({ tp: { v: S - 40 }, sl: { v: S + 30 } }); expect(s.openOrders().map(o => o.type)).toEqual(['ULX', 'ULX']); expect((await s.setExits(k, { tp: { v: S + 10 } })).message).toMatch(/target must be below/);
    expect((await s.setExits(k, { tp: { v: pos(s).ltp + 20, prem: true } })).ok).toBe(true); expect(pos(s).tp).toEqual({ v: pos(s).ltp + 20, prem: true }); expect((await s.setExits(k, { sl: { v: pos(s).ltp + 1, prem: true } })).message).toMatch(/premium has already crossed/); expect(lots(s)).toEqual([2, 2]);
  });
  it('Cancel in the list of orders takes away only that one', () => { const s = live(), S = s.tick().spot; s.placeOrder({ instrument: FUT, side: 1, lots: 1, type: 'MKT', bracket: { target: S + 50, stop: S - 50 } }); s.cancelOrder(s.openOrders().find(o => o.type === 'LMT')!.id); expect(ex(s)).toEqual({ tp: null, sl: S - 50 }); });
});

describe('in a competition: on the server', () => {
  async function world() {
    const g = loadGatekeeper([], undefined, 2212), admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; g.post({ op: 'adminReg', token: admin, open: true });
    const gate = (token: string) => ({ call: async (op: string, body: any = {}) => { const r = g.post({ op, token, ...body }); if (!r.ok) throw new GatewayError(r.code ?? 'x', r.error ?? 'x'); return r; } }) as unknown as Gateway, ar = (t: string, m?: any, cur?: any) => g.post({ op: 'ar', token: t, ...(m ? { m } : {}), ...(cur ? { cur } : {}) });
    const reg = (id: string, name: string) => g.post({ op: 'signup', id, name, password: 'player-pass-1', email: id.toLowerCase() + '@example.com', label: 'x' }).token as string; ar(admin, { a: 'create', name: 'Cup', speed: 1, go: true }); const code = ar(admin, null, { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 5 }).view.master.code, a = reg('RAHU1234', 'Rahul'), b = reg('NEHA5678', 'Neha'); ar(a, { a: 'join', code }); ar(b, { a: 'join', code });
    const uid = (t: string) => g.post({ op: 'whoami', token: t }).uid as string, open = async (t: string) => (await ArenaFeed.open(gate(t), 'dev-' + t.slice(0, 4), uid(t)))!, go = async (n: number, ...f: ArenaFeed[]) => { for (let i = 0; i < n; i++) { g.clock.t += 3000; for (const x of f) await x.poll(); } }, until = async (f: ArenaFeed, done: () => boolean) => { for (let i = 0; i < 6000 && !done(); i++) { g.clock.t += 24_000; await f.poll(); } expect(done()).toBe(true); }; return { g, a, b, ar, open, go, until };
  }
  it('set and moved from the screen, kept by the server, hit while nobody of this player is connected; the other player sees none of it', async () => {
    const w = await world(), A = await w.open(w.a), B = await w.open(w.b); await w.go(10, A, B); const s = A.src; expect(s.canSetExits).toBe(true); expect((await s.placeRemote({ instrument: FUT, side: 1, lots: 1, type: 'MKT' })).ok).toBe(true); const S = s.tick().spot;
    expect((await s.setExits('FUT', { tp: { v: S + 400 }, sl: { v: S - 6 } })).ok).toBe(true); expect(ex(s)).toEqual({ tp: S + 400, sl: S - 6 }); expect((await s.setExits('FUT', { sl: { v: S + 50 } })).message).toMatch(/already crossed/); expect(ex(s)).toEqual({ tp: S + 400, sl: S - 6 }); expect(JSON.stringify(B.view)).not.toContain(String(S + 400)); expect(B.src.positionsDetailed()).toHaveLength(0);
    expect((await s.placeRemote({ instrument: FUT, side: 1, lots: 1, type: 'MKT' })).ok).toBe(true); expect(lots(s)).toEqual([2, 2]); let n = 0, Z = A, old = false; const look = async () => { if (old) { Z = await w.open(w.a); old = false; } Z.onRebuild = () => { old = true; }; await Z.poll(); }; while (n++ < 6000) { w.g.clock.t += 15_000; await B.poll(); if (n % 40 === 0) { await look(); if (!old && !Z.src.positionsDetailed().length) break; } }      // it can take until another day: a screen that was away over the night loads the market again
    const t = Z.src.closedTrades()[0]; expect(t.exitWhy).toBe('Stop-loss hit'); expect(Z.src.openOrders()).toHaveLength(0); expect(t.exit).toBeLessThanOrEqual(S - 6);
    const again = await w.open(w.a); expect(again.src.closedTrades()[0].exit).toBe(t.exit);                       // after a refresh the same
  }, 60_000);
  it('a target in the book: moved, taken away, and filled at its price or better; a waiting order moves with its target and stop', async () => {
    const w = await world(), A = await w.open(w.a); await w.go(10, A); const s = A.src; await s.placeRemote({ instrument: FUT, side: -1, lots: 1, type: 'MKT' }); let S = s.tick().spot; expect((await s.setExits('FUT', { tp: { v: S - 300 } })).ok).toBe(true); await s.setExits('FUT', { tp: { v: S - 8 } }); expect(s.openOrders()).toHaveLength(1);
    await w.until(A, () => !s.positionsDetailed().length); expect(s.closedTrades()[0].exitWhy).toBe('Target hit'); expect(s.closedTrades()[0].exit).toBeLessThanOrEqual(S - 8);
    S = s.tick().spot; const r = await s.placeRemote({ instrument: FUT, side: 1, lots: 1, type: 'LMT', price: S - 60, bracket: { target: S + 10, stop: S - 90 } }); expect(r).toMatchObject({ ok: true }); const id = s.openOrders()[0].id; expect((await s.moveOrder(id, { price: S - 45, tp: { v: S + 25 }, sl: { v: S - 75 } })).ok).toBe(true); expect(s.openOrders()[0]).toMatchObject({ price: S - 45, tgt: S + 25, stop: S - 75 });
    expect((await s.moveOrder(id, { price: S + 40 })).message).toMatch(/would fill at once/); await w.until(A, () => !!s.positionsDetailed().length); expect(pos(s).avg).toBeLessThanOrEqual(S - 45); expect(ex(s)).toEqual({ tp: S + 25, sl: S - 75 }); await s.setExits('FUT', { tp: null, sl: null }); expect(s.openOrders()).toHaveLength(0);
  }, 90_000);
});
