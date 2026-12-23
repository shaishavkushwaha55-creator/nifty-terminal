// Several competitions at the same time (0.47.0), as the screens see them: which one a screen is about, two of them open at once, and a server from before.
import { beforeAll, describe, expect, it } from 'vitest';
import { loadGatekeeper } from './gasMock';
import { Gateway } from '../src/core/storage/Gateway';
import { ArenaFeed, askArena, sendArena, type Hello } from '../src/core/arena/ArenaFeed';
import { canOpen, isNews, pickCup, runsFirst } from '../src/core/arena/cups';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => { (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
const NOW = Date.UTC(2026, 11, 23, 9), cup = (id: string, x: Partial<Hello> = {}): Hello => ({ id, name: id, st: 'live', ended: null, players: 2, ask: true, codeOn: true, speed: 1, days: 0, day: 1, market: 'nifty', me: null, asked: null, out: null, ...x }), ME = { role: 'retail', cap: 5e5, want: null } as any;

describe('which competition a screen is about', () => {
  const pick = (l: Hello[], id: string | null = null) => pickCup(l, id, NOW)?.id ?? null;
  it('the sign in the top bar: what runs comes before what is over, else the order stays (0.49.2)', () => {
    const l = [{ id: 'dec', st: 'ended' }, { id: 'nas', st: 'live' }, { id: 'old', st: 'ended' }, { id: 'nif', st: 'paused' }, { id: 'new', st: 'lobby' }] as Hello[];
    expect([...l].sort(runsFirst).map(h => h.id)).toEqual(['nas', 'nif', 'new', 'dec', 'old']); expect([...l].reverse().sort(runsFirst).map(h => h.id)).toEqual(['new', 'nif', 'nas', 'old', 'dec']);
  });
  it('the chosen one while it runs; else one he plays in, asked for, left, could join; a finished one last', () => {
    const l = [cup('a'), cup('b', { me: ME }), cup('c', { asked: 'big' }), cup('d', { out: 'left' })]; expect(pick(l, 'a')).toBe('a'); expect(pick(l)).toBe('b'); expect(pick(l, 'gone')).toBe('b'); expect(pick(l.filter(h => h.id !== 'b'))).toBe('c'); expect(pick([cup('a'), cup('d', { out: 'left' })])).toBe('d'); expect(pick([])).toBeNull();
    const over = cup('e', { st: 'ended', ended: NOW - 1000, me: ME }); expect(pick([over, cup('a')], 'e')).toBe('a'); expect(pick([over], 'e')).toBe('e'); expect(pick([{ ...over, ended: NOW - 86_400_001 }])).toBeNull(); expect(pick([cup('a'), cup('b')])).toBe('a');
  });
  it('who can open its market: players, also one who left, and the Master; for a day after its end', () => {
    expect([canOpen(cup('a'), false, NOW), canOpen(cup('a'), true, NOW), canOpen(cup('a', { me: ME }), false, NOW), canOpen(cup('a', { out: 'removed' }), false, NOW), canOpen(null, true, NOW)]).toEqual([false, true, true, true, false]); const e = cup('a', { st: 'ended', me: ME, ended: NOW - 86_400_001 }); expect(canOpen(e, true, NOW)).toBe(false); expect(isNews({ ...e, ended: NOW - 5 }, NOW)).toBe(true);
  });
});

async function world() {
  const g = loadGatekeeper(); g.props.set('reg', 'open'); g.clock.t = Date.UTC(2026, 11, 23, 4, 30); const post = (b: any) => JSON.parse(g.gs.doPost({ postData: { contents: JSON.stringify(b) } }).getContent()); const boss = post({ op: 'setup', id: 'SHAI0412', password: 'test-pass-123', code: String(g.gs.setup()).match(/[A-Z0-9]{4,}(-[A-Z0-9]+)*/)?.[0], label: 'x' });
  const gate = (token: string) => ({ call: async (op: string, q: any) => { const r = post({ op, token, ...q }); if (!r.ok) throw Object.assign(new Error(r.code), { code: r.code }); return r; } }) as unknown as Gateway; return { g, post, gate, boss };
}
describe('two competitions on the screens', () => {
  it('both markets open side by side, each with its own orders; every answer brings the list of both', async () => {
    const w = await world(), M = w.gate(w.boss.token), make = async (m: any) => (await sendArena(M, { a: 'create', go: true, myRole: 'retail', ...m })).hello!.id, A = await make({ name: 'December Cup' }), B = await make({ name: 'Nasdaq Cup', market: 'nas100' }); w.g.clock.t += 60_000;
    const a = (await ArenaFeed.open(M, 'd1', 'admin', A))!, b = (await ArenaFeed.open(M, 'd1', 'admin', B))!; expect([a.mp.id, b.mp.id, a.symbol, b.symbol]).toEqual([A, B, 'NIFTY', 'NAS100']); expect(a.cups.map(h => h.name)).toEqual(['December Cup', 'Nasdaq Cup']);
    const r = await a.send({ a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' } }); expect(r.ok, r.msg).toBe(true); const q = await b.send({ a: 'order', o: { inst: { type: 'FUT' }, side: -1, lots: 0.5, type: 'MKT' } }); expect(q.ok, q.msg).toBe(true);
    for (let i = 0; i < 6; i++) { w.g.clock.t += 2500; await a.poll(); await b.poll(); } expect(a.src.positionsDetailed().map(p => [p.key, p.lots])).toEqual([['FUT', 1]]); expect(b.src.positionsDetailed().map(p => [p.key, p.lots])).toEqual([['FUT', -0.5]]); expect([a.status, b.status]).toEqual(['on', 'on']); expect(a.hello!.id).toBe(A); expect(b.hello!.id).toBe(B); expect(b.cups).toHaveLength(2); expect(a.src.tick().spot).not.toBe(b.src.tick().spot);
    // one ends: its results stay on that screen and in the list; when all places are in use a new one takes its place, and what is on that screen stays
    await sendArena(M, { a: 'end' }, { c: A }); await make({ name: 'January Cup' }); w.g.clock.t += 2500; await a.poll(); expect(a.view.st).toBe('ended'); expect(a.cups.map(h => [h.name, h.st])).toEqual([['December Cup', 'ended'], ['Nasdaq Cup', 'live'], ['January Cup', 'live']]);
    await make({ name: 'February Cup' }); w.g.clock.t += 2500; await a.poll(); expect(a.hello).toMatchObject({ id: A, st: 'ended' }); expect(a.cups.map(h => h.name)).toEqual(['February Cup', 'Nasdaq Cup', 'January Cup']); await b.poll(); expect(b.view.st).toBe('live');
  }, 60_000);
  it('a server from before knows one competition: the list has that one', async () => {
    const w = await world(), M = w.gate(w.boss.token), old = { call: async (op: string, q: any) => { const r = await (M as any).call(op, { ...q, c: undefined }); delete r.cups; return r; } } as unknown as Gateway; expect((await askArena(old)).cups).toEqual([]); const id = (await sendArena(old, { a: 'create', name: 'December Cup', go: true, myRole: 'retail' })).hello!.id; const l = (await askArena(old)).cups; expect(l.map(h => h.id)).toEqual([id]); const f = (await ArenaFeed.open(old, 'd1', 'admin', id))!; w.g.clock.t += 2500; await f.poll(); expect(f.cups.map(h => h.id)).toEqual([id]);
  }, 60_000);
});
