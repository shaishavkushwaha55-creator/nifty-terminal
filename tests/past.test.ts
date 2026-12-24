// A finished competition in the journal (0.45.0): the same trades as on the screen while it ran, under the same key, with the stops planned then.
import { beforeAll, describe, expect, it } from 'vitest';
import { loadGatekeeper } from './gasMock';
import { ArenaFeed } from '../src/core/arena/ArenaFeed';
import { cupStamp, pastKey, pastTrades, type PastRecord } from '../src/core/arena/past';
import { journalPrefix, plannedStops, worldKey } from '../src/core/journal';

const journalPath = (wk: string, id: number) => journalPrefix(wk) + id;
import { GatewayError, type Gateway } from '../src/core/storage/Gateway';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => { (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
const LOOK = { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 3 };
async function cup(m: any = {}) {
  const g = loadGatekeeper(), admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; g.post({ op: 'adminReg', token: admin, open: true });
  const gate = (token: string) => ({ call: async (op: string, body: any = {}) => { const r = g.post({ op, token, ...body }); if (!r.ok) throw new GatewayError(r.code, r.code); return r; } }) as unknown as Gateway, ar = (token: string, m2?: any, more: any = {}) => g.post({ op: 'ar', token, ...(m2 ? { m: m2 } : {}), ...more });
  const r = ar(admin, { a: 'create', name: 'December Cup', go: true, speed: 5, ...m }); expect(r.r.ok, r.r.msg).toBe(true); const code = ar(admin, null, { cur: LOOK }).view.master.code, reg = (id: string, name: string) => g.post({ op: 'signup', id, name, password: 'player-pass-1', email: id.toLowerCase() + '@example.com', label: 'x' }).token as string, a = reg('RAHU1234', 'Rahul'), b = reg('NEHA5678', 'Neha'); ar(a, { a: 'join', code }); ar(b, { a: 'join', code });
  const uid = (t: string) => g.post({ op: 'whoami', token: t }).uid as string, f = (await ArenaFeed.open(gate(a), 'dev1', uid(a)))!, run = async (n: number) => { for (let i = 0; i < n; i++) { g.clock.t += 2500; await f.poll(); } (f as any).playAll(); };
  return { g, admin, a, b, ar, uid, f, run, past: (t: string) => ar(t, null, { past: true }).past as any[], record: (t: string, id: string) => ar(t, null, { open: id }).record as PastRecord | null };
}
describe('the trades of a finished competition', () => {
  it('NIFTY: options and futures exactly as the screen showed them, newest first; nobody sees another one\'s', async () => {
    const w = await cup(), f = w.f; await w.run(6); const S = f.src.tick().spot, K = Math.round(S / 50) * 50, exp = f.src.expiryList()[0].d;
    for (const inst of [{ type: 'CE', strike: K, expiry: exp }, { type: 'FUT' }, { type: 'PE', strike: K, expiry: exp }] as any[]) { expect((await f.src.placeRemote({ instrument: inst, side: 1, lots: 1, type: 'MKT' } as any)).ok).toBe(true); await w.run(4); await f.src.exitAll(true); await w.run(3); }
    const shown = f.src.closedTrades(), id = f.mp.id; expect(shown).toHaveLength(3); w.ar(w.admin, { a: 'end' }); const rec = w.record(w.a, id)!, mine = pastTrades(rec, w.uid(w.a)); expect(JSON.parse(JSON.stringify(mine))).toEqual(JSON.parse(JSON.stringify(shown))); expect(mine.map(t => t.id)).toEqual([3, 2, 1]);
    expect(pastTrades(rec, w.uid(w.b))).toEqual([]); expect(pastTrades(w.record(w.b, id)!, w.uid(w.b))).toEqual([]); expect(w.past(w.a).map(x => [x.id, x.mine])).toEqual([[id, true]]);
    // the planned stop: the patch that was linked to the call at its fill
    const c = mine[2], key = `${(c.inst as any).exp}|${K}|CE`; expect(plannedStops(mine, [{ patch: { pos: { key, in: c.spotIn!, sl: c.spotIn! - 30 } } }])).toEqual({ 1: 30 });
    // the key of its rows is the one the screen used
    expect(rec.hseed).toBe(f.mp.hseed); const wk = worldKey(f.mp.hseed, cupStamp(id)); expect(pastKey(rec, [])).toBe(wk); const old = { ...rec, hseed: undefined }; expect(pastKey(old, [journalPath(wk, 2), 'journal/paper/77-20261220101112/1'])).toBe(wk); expect(pastKey(old, [`drawings/sim/${wk}/abc`, journalPath(wk, 1)])).toBe(wk);
    const none = pastKey(old, []); expect(none).toMatch(/^0-/); expect(pastKey(old, [journalPath(none, 1)])).toBe(none); const twin = '12' + wk.slice(wk.indexOf('-')); expect(pastKey(old, [journalPath(wk, 1), journalPath(twin, 1)])).toBe(none);
  }, 60_000);
  it('NAS100: parts of a lot, the result in $ and the rate', async () => {
    const w = await cup({ market: 'nas100', fx: { rate: 90 } }), f = w.f; await w.run(6); expect((await f.src.placeRemote({ instrument: { type: 'FUT' }, side: 1, lots: 0.7, type: 'MKT' } as any)).ok).toBe(true); await w.run(5); expect((await f.src.exitLots('FUT', 0.2)).ok).toBe(true); await w.run(5); await f.src.exitAll(true); await w.run(3);
    const shown = f.src.closedTrades(), id = f.mp.id; expect(shown.map(t => t.lots)).toEqual([0.5, 0.2]); w.ar(w.admin, { a: 'end' }); const rec = w.record(w.a, id)!, mine = pastTrades(rec, w.uid(w.a)); expect(JSON.parse(JSON.stringify(mine))).toEqual(JSON.parse(JSON.stringify(shown))); expect(mine[0].rate).toBe(90); expect(mine[0].usd).toBeCloseTo((mine[0].exit - mine[0].entry) * 0.5, 1);
  }, 60_000);
});
