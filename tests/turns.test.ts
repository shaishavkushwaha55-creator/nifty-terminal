// Who waits for whom on the server (0.47.0, Darbaan 11). Google has one lock for the whole script: before, each save of somebody's documents and each
// safe copy of a market (one to three seconds in the spreadsheet) held up every order of every competition.
import { describe, expect, it } from 'vitest';
import { loadGatekeeper } from './gasMock';

/* eslint-disable @typescript-eslint/no-explicit-any */
function world() {
  const g = loadGatekeeper([], undefined, 5), code = g.gs.setup(), admin = g.post({ op: 'setup', code, id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; g.post({ op: 'adminReg', token: admin, open: true });
  const reg = (id: string, name: string) => g.post({ op: 'signup', id, name, password: 'player-pass-1', email: id.toLowerCase() + '@example.com', label: 'Phone' }).token as string, a = reg('RAHU0001', 'Rahul'), b = reg('NEHA0002', 'Neha');
  const put = (token: string, path: string, v: unknown, device = 'd1') => g.post({ op: 'put', token, device, docs: [{ path, json: JSON.stringify({ v }), savedAt: 'now' }] }), docs = (token: string) => Object.fromEntries((g.post({ op: 'load', token }).docs as { path: string; json: string }[]).map(d => [d.path, JSON.parse(d.json).v]));
  const uid = (token: string) => g.post({ op: 'whoami', token }).uid as string, ar = (token: string, m?: any, more = {}) => g.post({ op: 'ar', token, ...(m ? { m } : {}), ...more });
  return { ...g, admin, a, b, put, docs, uid, ar };
}
const ALL = { G: -1, ver: -1, fn: 0, bn: -1, cid: 0, mk: 4 }, buy = (lots = 1) => ({ a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots, type: 'MKT' } }), turns = (w: ReturnType<typeof world>) => [...w.cache.keys()].filter(k => k.startsWith('turn:'));

describe('documents of one person, one after another; everybody else goes on', () => {
  it('while a document of Rahul is written: Neha saves hers and an order in a competition is filled, without waiting', () => {
    const w = world(); w.ar(w.admin, { a: 'create', name: 'Cup', go: true, myRole: 'retail' }); w.clock.t += 6000; let did = 0; const t = w.clock.t;
    w.hooks.write = () => { expect(turns(w)).toEqual(['turn:doc:' + w.uid(w.a)]); expect(w.put(w.b, 'draw/1', 'hers').ok).toBe(true); expect(w.ar(w.admin, buy()).r).toMatchObject({ ok: true }); did++; };
    expect(w.put(w.a, 'draw/1', 'his').ok).toBe(true); expect(did).toBe(1); expect(w.clock.t).toBe(t); expect(w.docs(w.a)).toEqual({ 'draw/1': 'his' }); expect(w.docs(w.b)).toEqual({ 'draw/1': 'hers' }); expect(turns(w)).toEqual([]); expect(w.lock.held).toBe(false);
  });
  it('a second save of the same person waits for the first; one that never came back is not waited for longer than Google lets it run', () => {
    const w = world(), key = 'turn:doc:' + w.uid(w.a); w.put(w.a, 'draw/1', 1); const t = w.clock.t; w.cache.set(key, 'other|' + t); w.lock.meanwhile = () => w.cache.delete(key); expect(w.put(w.a, 'draw/2', 2).ok).toBe(true); expect(w.clock.t).toBe(t + 80);
    w.cache.set(key, 'other|' + w.clock.t); const u = w.clock.t, no = w.put(w.a, 'draw/3', 3); expect(no).toMatchObject({ ok: false, code: 'server_error' }); expect(w.clock.t - u).toBeGreaterThanOrEqual(20_000); expect(w.cache.get(key)).toMatch(/^other/); expect(w.put(w.b, 'draw/3', 3).ok).toBe(true);
    w.clock.t += 400_000; expect(w.put(w.a, 'draw/3', 3).ok).toBe(true); expect(turns(w)).toEqual([]); expect(w.docs(w.a)).toEqual({ 'draw/1': 1, 'draw/2': 2, 'draw/3': 3 });
  });
  it('an error on the way gives the turn back; many documents and removals as before', () => {
    const w = world(); w.put(w.a, 'draw/0', 0); w.hooks.write = () => { throw new Error('Service Spreadsheets timed out'); }; expect(w.put(w.a, 'draw/1', 1)).toMatchObject({ ok: false, code: 'server_error' }); expect(turns(w)).toEqual([]);
    expect(w.post({ op: 'put', token: w.a, device: 'd1', docs: [1, 2, 3].map(i => ({ path: 'draw/' + i, json: JSON.stringify({ v: i }) })) }).ok).toBe(true); expect(w.post({ op: 'remove', token: w.a, paths: ['draw/0', 'draw/2'] }).ok).toBe(true); expect(w.docs(w.a)).toEqual({ 'draw/1': 1, 'draw/3': 3 });
  });
  it('where the market is, every 2 seconds while SIM plays, does not open the spreadsheet; the rule that one device runs the market holds', () => {
    const w = world(), lock = (deviceId: string) => w.post({ op: 'put', token: w.a, device: deviceId, docs: [{ path: 'sync/lock', json: JSON.stringify({ data: { deviceId, at: new Date(w.clock.t).toISOString() } }) }] }); expect(lock('d1').ok).toBe(true); w.put(w.a, 'sim/world', 'w'); const n = w.stats.opens;
    for (let i = 0; i < 5; i++) { w.clock.t += 2000; expect(w.put(w.a, 'sim/live', i).ok).toBe(true); } expect(w.stats.opens).toBe(n); expect(w.docs(w.a)['sim/live']).toBe(4); expect(w.put(w.a, 'sim/live', 9, 'd2')).toMatchObject({ ok: false, code: 'not_holder' });
    w.cache.clear(); expect(w.put(w.a, 'sim/live', 9, 'd2')).toMatchObject({ ok: false, code: 'not_holder' }); expect(w.put(w.a, 'sim/live', 5).ok).toBe(true); expect(w.post({ op: 'changes', token: w.a, since: w.clock.t - 1, seen: w.clock.t }).items.map((x: any) => x.path)).toEqual(['sim/live']);      // the sheet knows it when the cache is empty
  });
});
describe('the safe copy of a market is written while the others go on', () => {
  it('an order that comes in that moment is filled at once, and is there after the cache is lost', () => {
    const w = world(); w.ar(w.admin, { a: 'create', name: 'Cup', go: true, myRole: 'retail', caps: { retail: 5e7 } }); const seen: string[] = [];
    for (let i = 0; i < 6; i++) { w.clock.t += 61_000; w.hooks.write = tab => { seen.push(tab + ' ' + w.lock.held + ' ' + w.ar(w.admin, buy()).r.ok); }; expect(w.ar(w.admin, null, { cur: ALL }).view.name).toBe('Cup'); if (i % 2) for (const k of [...w.cache.keys()]) if (k.startsWith('ar')) w.cache.delete(k); }
    expect(seen).toEqual(Array(6).fill('_arena false true')); expect(w.ar(w.admin, null, { cur: ALL }).view.acct.state.pos.FUT.q).toBe(6 * 65);
  });
  it('about every 20th request notes where its time went: numbers only, the last 60, and only for who asks', () => {
    const w = world(); w.ar(w.admin, { a: 'create', name: 'Secret Cup', go: true, myRole: 'retail' }); const times = () => w.post({ op: 'status', times: 1 }).times as unknown[][]; expect(times().length).toBeLessThan(2); for (let i = 0; i < 400; i++) { w.clock.t += 2500; w.ar(w.admin, i % 9 ? null : buy(), i % 9 ? { cur: ALL } : {}); } const L = times(); expect(L.length).toBeGreaterThan(4); expect(L.length).toBeLessThan(60);
    for (const x of L) { expect(x).toHaveLength(11); expect(x[1]).toMatch(/^(request|look|list)$/); for (const n of [x[0], ...x.slice(2)]) expect(typeof n).toBe('number'); } expect(w.post({ op: 'status' })).not.toHaveProperty('times'); expect(w.log.some(x => x.startsWith('ar '))).toBe(false); for (let i = 0; i < 1500; i++) w.ar(w.admin, null, {}); expect(times()).toHaveLength(60);
  });
});
