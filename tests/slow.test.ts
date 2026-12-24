// A request that Google never answers (0.47.1). On 23 December 2026 three of 6,800 requests stayed inside Google for 5 to 6 minutes; whoever had asked waited just as long,
// with a chart that stood still. Now every question has a time limit, and what changes something is sent again with the same mark, so it is done once.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGatekeeper } from './gasMock';
import { ArenaFeed, sendArena } from '../src/core/arena/ArenaFeed';
import { Gateway, GatewayError, GatewayStore, type FetchLike } from '../src/core/storage/Gateway';
import { LiveSync } from '../src/core/storage/LiveSync';
import { SyncStore } from '../src/core/storage/SyncStore';
import { MemoryStore } from '../src/core/storage/Store';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => { (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
/** Google with a switch: the next so many requests of a kind get no answer; done: they were carried out all the same. */
function world() {
  const g = loadGatekeeper([], undefined, 11), admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; g.post({ op: 'adminReg', token: admin, open: true });
  const S = { op: '', n: 0, done: true, aborted: 0, asked: [] as string[] };
  const fetchFn: FetchLike = async (u, i) => { const q = JSON.parse(String(i.body)); S.asked.push(q.op); if (S.n > 0 && q.op === S.op) { S.n--; if (S.done) await g.fetchLike(u, i); return new Promise((_, no) => i.signal!.addEventListener('abort', () => { S.aborted++; no(new DOMException('aborted', 'AbortError')); })); } return g.fetchLike(u, i); };
  const gate = (token: string) => new Gateway('https://script.google.com/x/exec', token, fetchFn), uid = (t: string) => g.post({ op: 'whoami', token: t }).uid as string, after = async <T,>(p: Promise<T>, ms: number) => { let v: { ok: T } | { no: unknown } | null = null; p.then(x => { v = { ok: x }; }, e => { v = { no: e }; }); await vi.advanceTimersByTimeAsync(ms); return v as { ok?: T; no?: GatewayError } | null; };
  return { g, S, admin, gate, uid, after };
}
const buy = { a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' } };

describe('a request that Google never answers', () => {
  it('ends after its time limit, with a plain message, and the connection is given up; a quick answer leaves nothing behind', async () => {
    const w = world(), G = w.gate(w.admin); w.S.op = 'whoami'; w.S.n = 1; const p = G.call('whoami', {}, 9_000); expect(await w.after(p, 8_900)).toBeNull(); const r = await w.after(p, 200); expect(r!.no).toBeInstanceOf(GatewayError); expect([r!.no!.code, r!.no!.message]).toEqual(['slow', 'Google did not answer within 9 seconds.']); expect(w.S.aborted).toBe(1);
    expect((await w.after(G.call('whoami'), 10))!.ok).toMatchObject({ role: 'admin' }); expect(vi.getTimerCount()).toBe(0); w.S.n = 1; const d = G.call('whoami'); expect(await w.after(d, 59_000)).toBeNull(); expect((await w.after(d, 1_100))!.no!.code).toBe('slow');      // without a limit of its own: one minute
  });
  it('an answer that stops half way counts as a broken connection, not as a wrong link', async () => {
    const G = new Gateway('https://script.google.com/x/exec', 't', async () => ({ ok: true, status: 200, text: () => Promise.reject(new TypeError('network error')) })); await expect(G.call('whoami')).rejects.toMatchObject({ code: 'offline' });
    const H = new Gateway('https://script.google.com/x/exec', 't', async () => ({ ok: true, status: 200, text: () => new Promise<string>(() => { /* never */ }) })), p = H.call('whoami', {}, 5_000); p.catch(() => undefined); await vi.advanceTimersByTimeAsync(5_100); await expect(p).rejects.toMatchObject({ code: 'slow' });
  });
  it('a competition: the screen asks again after 12 seconds and goes on; before it stood still for as long as Google was silent', async () => {
    const w = world(); await sendArena(w.gate(w.admin), { a: 'create', name: 'Cup', go: true, myRole: 'retail' }); const f = (await ArenaFeed.open(w.gate(w.admin), 'd1', w.uid(w.admin)))!; f.start(); const run = async (ms: number) => { for (let i = 0; i < ms; i += 500) { w.g.clock.t += 500; await vi.advanceTimersByTimeAsync(500); } }; await run(10_000); const G = f.view.G; expect(G).toBeGreaterThan(0); expect(f.status).toBe('on');
    w.S.op = 'ar'; w.S.n = 1; await run(6_000); const stuck = f.view.G; await run(5_000); expect(f.view.G).toBe(stuck); await run(9_000); expect(f.view.G).toBeGreaterThan(stuck + 2); expect(f.status).toBe('on'); f.stop();
  });
  it('an order: sent again with the same mark, done once, whether Google had carried it out or not', async () => {
    const w = world(), G = w.gate(w.admin); await sendArena(G, { a: 'create', name: 'Cup', go: true, myRole: 'retail', caps: { retail: 5e7 } }); w.g.clock.t += 6_000; const held = () => w.g.post({ op: 'ar', token: w.admin, cur: { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 3 } }).view.acct.state.pos.FUT?.q ?? 0;
    for (const [i, done] of [true, false].entries()) { w.S.op = 'ar'; w.S.n = 1; w.S.done = done; const p = sendArena(G, buy); expect(await w.after(p, 23_000)).toBeNull(); const r = await w.after(p, 1_500); expect(r!.ok!.r).toMatchObject({ ok: true }); expect(r!.ok!.r!.msg).toMatch(/^Filled at /); expect(held()).toBe(65 * (i + 1)); }
    w.S.n = 9; const p = sendArena(G, buy), no = await w.after(p, 80_000); expect(no!.no!.message).toBe('Google did not answer. Your request may have been done: look at the list of positions and orders before you send it again.'); w.S.n = 0;
  });
  it('live sync between devices goes on after 20 seconds', async () => {
    const w = world(), G = w.gate(w.admin), store = new GatewayStore(G, 'd1'), sync = new SyncStore(new MemoryStore(), store), L = new LiveSync(G, store, sync), got: string[] = []; L.onChanges = c => { got.push(...c.map(x => x.path)); }; await L.poll(); expect(L.status).toBe('on'); w.S.op = 'changes'; w.S.n = 1; const p = L.poll(); expect(await w.after(p, 19_000)).toBeNull(); await w.after(p, 1_500); expect(L.status).toBe('error');
    w.g.clock.t += 5_000; w.g.post({ op: 'put', token: w.admin, device: 'd2', docs: [{ path: 'draw/x/1', json: JSON.stringify({ schema: 'drawing', version: 1, savedAt: '2026-12-23T10:00:00.000Z', app: '1', data: { id: 1 } }), savedAt: '2026-12-23T10:00:00.000Z' }] }); w.g.clock.t += 1_000; await L.poll(); expect(L.status).toBe('on'); expect(got).toEqual(['draw/x/1']);
  });
  it('a save: the sign says that Drive waits, and it is saved with the next try', async () => {
    const w = world(), sync = new SyncStore(new MemoryStore(), new GatewayStore(w.gate(w.admin), 'd1')), seen: string[] = []; sync.onState = (s: any) => { seen.push(s.kind); }; w.S.op = 'put'; w.S.n = 1; w.S.done = false;
    await sync.put('settings', { schema: 'settings', version: 2, savedAt: '2026-12-23T10:00:00.000Z', app: '1', data: { a: 1 } } as any); await vi.advanceTimersByTimeAsync(58_000); expect(w.S.asked.filter(x => x === 'put')).toHaveLength(1); await vi.advanceTimersByTimeAsync(20_000); expect(w.S.asked.filter(x => x === 'put').length).toBeGreaterThan(1);
    const docs = w.g.post({ op: 'load', token: w.admin }).docs; expect(docs.map((d: any) => d.path)).toContain('settings'); expect(seen.length).toBeGreaterThan(1); expect(seen.at(-1)).toBe('ok');
  });
});
