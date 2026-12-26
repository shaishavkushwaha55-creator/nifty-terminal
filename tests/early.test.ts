// The first screen comes from this device while Google is asked (0.66.0): GatewayStore.begin, SyncStore.begin/arrived, Device.first/keepAll/keepDocs, merge.ts.
import { describe, expect, it } from 'vitest';
import { loadGatekeeper } from './gasMock';
import { Device, MemoryBox, isHeld } from '../src/core/storage/Device';
import { Gateway, GatewayStore, type Profile } from '../src/core/storage/Gateway';
import { LiveSync } from '../src/core/storage/LiveSync';
import { equal, merge3 } from '../src/core/storage/merge';
import { MemoryOutbox } from '../src/core/storage/Outbox';
import { MemoryStore, type Envelope } from '../src/core/storage/Store';
import { SyncStore } from '../src/core/storage/SyncStore';

const URL = 'https://script.google.com/macros/s/AKfycbTESTtestTESTtestTESTtest/exec', SET = 'settings/main', W = 'sim/worlds/default', L = (n: number) => `drawings/sim/w/d${n}`;
const at = (s: number) => new Date(Date.UTC(2026, 11, 22, 10, 0, 0) + s * 1000).toISOString(), doc = (data: unknown, savedAt: string): Envelope => ({ schema: 'x', version: 1, savedAt, app: 't', data }), later = () => new Date().toISOString(), tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
const ME: Profile = { id: 'SHAI0412', uid: 'admin', name: 'Shaishav', role: 'admin', version: 18, mustChange: false, email: 'him@example.com' };

/** A gatekeeper and devices. Each device has its box of unsent things and its copy; opening it again is a new visit. */
function world() {
  const g = loadGatekeeper(), token = g.post({ op: 'setup', code: g.gs.setup(), id: 'trader01', password: 'nifty-strong-9', label: 'PC' }).token as string, net = { on: true, ops: [] as string[] };
  const fetchLike = async (u: string, init: RequestInit) => { net.ops.push(String(JSON.parse(String(init.body)).op)); if (!net.on) throw new Error('offline'); return g.fetchLike(u, init as never); };
  const device = (name: string) => {
    const out = new MemoryOutbox(), store = new MemoryBox();
    /** full: a visit that waits for Google. else: one that begins with its copy; go() lets Google answer. */
    const open = async (full = false) => {
      const gate = new Gateway(URL, token, fetchLike as never), remote = new GatewayStore(gate, name), dev = new Device(store, 'trader01'), sync = new SyncStore(new MemoryStore(), remote, out); remote.many = true; sync.flushDelay = 60_000; remote.onHas = l => dev.keepDocs(l);
      const back = async () => (await sync.restore(name)).length; let done = () => undefined as void; const until = new Promise<void>(r => { done = () => r(); });
      if (full) { await remote.load(); await dev.keepAll('1', ME, new Map(await Promise.all((await remote.list('')).map(async p => [p, (await remote.get(p))!] as const)))); await back(); return { sync, remote, dev, gate, go: async () => ({ changed: [] as { path: string; env: Envelope | null }[], late: 0 }) }; }
      const copy = (await dev.first('1'))!; remote.begin(copy.docs, isHeld, until); await sync.begin(until); const go = async () => { const docs = await remote.fetchAll(), r = await sync.arrived(isHeld, () => remote.take(docs), back); done(); return r; }; return { sync, remote, dev, gate, go };
    };
    return { open, out, store };
  };
  const inDrive = async (path: string) => { const r = new GatewayStore(new Gateway(URL, token, g.fetchLike as never), 'look'); await r.load(); return (await r.get<unknown>(path))?.data ?? null; };
  return { g, net, device, inDrive };
}
const data = async (s: SyncStore, p: string) => (await s.get<unknown>(p))?.data ?? null;

describe('what this device keeps', () => {
  it('the first screen, and never his real trades, the journal, real prices or the broker', () => {
    for (const p of [SET, 'drawings/presets', W, 'sim/worlds/nas100', 'sim/live', L(1), 'drawings/sim/1234567-010203/folders', 'replay/12345678-20260102030405/r1', 'replay/past-nifty/r2', 'drawings/sim/past-nas100/x']) expect(isHeld(p), p).toBe(true);
    for (const p of ['journal/real/2026-10', 'journal/setup', 'journal/paper/w/1', 'journal/cups/a', 'broker/lock', 'sync/lock', 'drawings/sim/real-nifty/d1', 'replay/real-nifty/r1', 'backups/x', '', 'drawings/', 'drawings/sim/', 'replay/', 'journal/']) expect(isHeld(p), p).toBe(false);
  });
  it('is written with what Google has, without his e-mail; another version, another person, two weeks later: Google is waited for', async () => {
    const box = new MemoryBox(), d = new Device(box, 'shai0412'), docs = new Map([[SET, doc({ theme: 'dark' }, at(1))], ['journal/real/2026-10', doc({ n: 9 }, at(1))]]); expect(await d.first('1')).toBeNull(); await d.keepDocs([{ path: SET, env: doc({}, at(1)) }]); expect(box.items.size).toBe(0);      // a part of it alone is of no use
    await d.keepAll('1', ME, docs, 1_000); expect(JSON.stringify([...box.items])).not.toMatch(/him@example|journal/); const f = (await d.first('1', 2_000))!; expect([f.profile.name, [...f.docs.keys()]]).toEqual(['Shaishav', [SET]]);
    expect(await d.first('2', 2_000)).toBeNull(); expect(await new Device(box, 'rohi1234').first('1', 2_000)).toBeNull(); expect(await d.first('1', 15 * 86_400_000)).toBeNull(); await d.keepAll('1', { ...ME, mustChange: true }, docs, 1_000); expect(await d.first('1', 2_000)).toBeNull();
    await d.keepAll('1', ME, docs, 1_000); await d.keepDocs([{ path: L(1), env: doc({ a: 1 }, at(2)) }, { path: SET, env: null }, { path: 'broker/lock', env: doc({}, at(2)) }]); expect([...(await d.first('1', 2_000))!.docs.keys()]).toEqual([L(1)]); await d.clear(); expect(box.items.size).toBe(0);
  });
});

describe('the first seconds', () => {
  it('the screen is there before Google answers; what else is asked for waits; then nothing is different', async () => {
    const w = world(), pc = w.device('pc'), a = await pc.open(true); await a.sync.put(SET, doc({ theme: 'dark' }, at(1))); await a.sync.put(L(1), doc({ p: 1 }, at(1))); await a.sync.put('journal/real/2026-10', doc({ n: 1 }, at(1))); await a.sync.flush(); a.sync.retire(); await tick();
    const b = await pc.open(); expect(await data(b.sync, SET)).toEqual({ theme: 'dark' }); expect(await b.sync.list('drawings/sim/w/')).toEqual([L(1)]); let j: unknown = 'waits'; void data(b.sync, 'journal/real/2026-10').then(x => { j = x; }); let all: unknown = 'waits'; void b.sync.list('').then(x => { all = x.length; }); await tick(5); expect([j, all]).toEqual(['waits', 'waits']);
    const r = await b.go(); await tick(5); expect(r).toEqual({ changed: [], late: 0 }); expect(j).toEqual({ n: 1 }); expect(all).toBe(3); expect(b.sync.early).toBeNull(); expect(b.sync.pending).toBe(0);
  });
  it('what another device did since then comes to the screen: changed, new and removed', async () => {
    const w = world(), pc = w.device('pc'), a = await pc.open(true); for (let n = 1; n <= 3; n++) await a.sync.put(L(n), doc({ p: n }, at(n))); await a.sync.put(W, doc({ steps: 100 }, at(4))); await a.sync.flush(); a.sync.retire();
    const ph = await w.device('phone').open(true); await ph.sync.put(L(1), doc({ p: 11 }, at(10))); await ph.sync.remove(L(2)); await ph.sync.put(L(9), doc({ p: 9 }, at(11))); await ph.sync.put(W, doc({ steps: 900 }, at(12))); await ph.sync.put('journal/paper/w/1', doc({ x: 1 }, at(12))); await ph.sync.flush();
    const b = await pc.open(); expect(await data(b.sync, L(1))).toEqual({ p: 1 }); expect(await data(b.sync, W)).toEqual({ steps: 100 }); const r = await b.go();
    expect(r.changed.map(x => [x.path, x.env?.data ?? null]).sort()).toEqual([[L(1), { p: 11 }], [L(2), null], [L(9), { p: 9 }], [W, { steps: 900 }]].sort()); expect(await data(b.sync, L(2))).toBeNull(); expect(await b.sync.list('drawings/sim/w/')).toEqual([L(1), L(3), L(9)]); expect(b.sync.pending).toBe(0);
  });
  it('nothing goes to Google before it has answered; what he drew meanwhile goes after it, and is safe when the page is closed', async () => {
    const w = world(), pc = w.device('pc'), a = await pc.open(true); await a.sync.put(L(1), doc({ p: 1 }, at(1))); await a.sync.flush(); a.sync.retire(); const b = await pc.open(); w.net.ops.length = 0;
    await b.sync.put(L(5), doc({ p: 5 }, later())); await b.sync.remove(L(1)); await b.sync.flush(); expect(w.net.ops).toEqual([]); expect(await b.sync.list('drawings/sim/w/')).toEqual([L(5)]);
    // closed before Google said anything: the next visit shows it, and it goes up
    const c = await pc.open(); expect(await c.sync.list('drawings/sim/w/')).toEqual([L(5)]); const r = await c.go(); expect(r.changed).toEqual([]); expect(r.late).toBe(2); await c.sync.flush(); expect(await w.inDrive(L(5))).toEqual({ p: 5 }); expect(await w.inDrive(L(1))).toBeNull();
    const d = await pc.open(); await d.sync.put(L(6), doc({ p: 6 }, later())); expect((await d.go()).changed).toEqual([]); await d.sync.flush(); expect(await w.inDrive(L(6))).toEqual({ p: 6 }); expect(d.sync.unsaved).toBe(0);
  });
  it('not sent the last time, and changed later on another device: that one counts, as before', async () => {
    const w = world(), pc = w.device('pc'), a = await pc.open(true); await a.sync.put(L(1), doc({ p: 1 }, at(1))); await a.sync.flush(); w.net.on = false; await a.sync.put(L(1), doc({ p: 2 }, at(5))); await a.sync.remove(L(1)); await a.sync.put(L(2), doc({ p: 7 }, at(6))); await a.sync.flush(); a.sync.stop(); w.net.on = true;
    const ph = await w.device('phone').open(true); await ph.sync.put(L(1), doc({ p: 50 }, new Date(Date.now() + 60_000).toISOString())); await ph.sync.flush(); const b = await pc.open(); expect(await b.sync.list('drawings/sim/w/')).toEqual([L(2)]);      // here it was removed
    const r = await b.go(); expect(r.changed.map(x => [x.path, x.env?.data])).toEqual([[L(1), { p: 50 }]]); await b.sync.flush(); expect(await w.inDrive(L(1))).toEqual({ p: 50 }); expect(await w.inDrive(L(2))).toEqual({ p: 7 }); expect(b.sync.pending).toBe(0);
  });
  it('a setting changed in that moment stays, beside another one that the phone had changed', async () => {
    const w = world(), pc = w.device('pc'), a = await pc.open(true); await a.sync.put(SET, doc({ theme: 'dark', chart: { tf: 5, vwap: true }, clocks: ['Kolkata'] }, at(1))); await a.sync.put('drawings/presets', doc({ presets: [{ id: 'a', n: 1 }, { id: 'b', n: 1 }], seeded: true }, at(1))); await a.sync.flush(); a.sync.retire();
    const ph = await w.device('phone').open(true); await ph.sync.put(SET, doc({ theme: 'contrast', chart: { tf: 5, vwap: false }, clocks: ['Kolkata'], sounds: 1 }, at(100))); await ph.sync.put('drawings/presets', doc({ presets: [{ id: 'a', n: 2 }, { id: 'b', n: 1 }, { id: 'c', n: 1 }], seeded: true }, at(100))); await ph.sync.flush();
    const b = await pc.open(); await b.sync.put(SET, doc({ theme: 'dark', chart: { tf: 15, vwap: true }, clocks: ['Kolkata'] }, later())); await b.sync.put('drawings/presets', doc({ presets: [{ id: 'a', n: 1 }, { id: 'b', n: 1 }, { id: 'mine', n: 1 }], seeded: true }, later()));
    const r = await b.go(), want = { theme: 'contrast', chart: { tf: 15, vwap: false }, clocks: ['Kolkata'], sounds: 1 }; expect(r.changed.find(x => x.path === SET)?.env?.data).toEqual(want); await b.sync.flush(); expect(await w.inDrive(SET)).toEqual(want); expect(((await w.inDrive('drawings/presets')) as { presets: { id: string; n: number }[] }).presets).toEqual([{ id: 'a', n: 2 }, { id: 'b', n: 1 }, { id: 'c', n: 1 }, { id: 'mine', n: 1 }]);
  });
  it('the copy has everything that Google confirmed, before the outbox forgets it', async () => {
    const w = world(), pc = w.device('pc'), a = await pc.open(true), seen: boolean[] = [], done = pc.out.done.bind(pc.out); pc.out.done = async (p, t) => { seen.push([...pc.store.items.keys()].some(k => k.endsWith('doc/' + p))); return done(p, t); }; await a.sync.put(L(1), doc({ p: 1 }, at(1))); await a.sync.flush(); await tick(); expect(seen).toEqual([true]);
    // and what comes from another device while it is open
    const live = new LiveSync(a.gate, a.remote, a.sync); await live.poll(); const ph = await w.device('phone').open(true); await ph.sync.put(L(2), doc({ p: 2 }, later())); await ph.sync.flush(); await live.poll(); await tick(); expect((await a.dev.first('1'))!.docs.has(L(2))).toBe(true);
  });
  it('signing out in that moment does not hang, and says what goes with it', async () => { const w = world(), pc = w.device('pc'), a = await pc.open(true); a.sync.retire(); const b = await pc.open(); await b.sync.put(L(3), doc({ p: 3 }, later())); const t = Date.now(); expect(await b.sync.settle(120)).toBe(1); expect(Date.now() - t).toBeLessThan(1_000); });
});

describe('a screen is left and opened again', () => {
  it('while an answer is on its way: one round goes on, not two; and what came between two screens is not missed', async () => {
    let n = 0, busy = 0, most = 0; const gate = { call: async () => { n++; most = Math.max(most, ++busy); await tick(20); busy--; return { now: 1_000 + n, items: n === 3 ? [{ path: L(1), t: 1_003, json: JSON.stringify(doc({ p: n }, at(n))) }] : [] }; } } as never;
    const remote = new GatewayStore(gate, 'pc'), store = new SyncStore(new MemoryStore(), remote), live = new LiveSync(gate, remote, store), got: string[] = []; live.listen(null); for (let i = 0; i < 5; i++) { live.start(20, 20); await tick(5); live.stop(); } live.start(20, 20); await tick(420); live.stop(); expect(most).toBe(1); expect(n).toBeLessThanOrEqual(13); expect(n).toBeGreaterThan(5);
    live.listen(c => { got.push(...c.map(x => x.path)); }); expect(got).toEqual([L(1)]); live.listen(null); live.listen(c => { got.push(...c.map(x => x.path)); }); expect(got).toEqual([L(1)]);
  });
});

describe('two changes of one document', () => {
  it('both stay when they are about different things; mine counts when they are about the same', () => {
    const b = { a: 1, b: { x: 1, y: 1 }, l: [1, 2], gone: 1, off: 1 }; expect(merge3<unknown>(b, { ...b, a: 2 }, { ...b, b: { x: 1, y: 9 } })).toEqual({ ...b, a: 2, b: { x: 1, y: 9 } }); expect(merge3<unknown>(b, { ...b, a: 2 }, { ...b, a: 3 })).toEqual({ ...b, a: 2 }); expect(merge3<unknown>(b, { ...b, l: [2] }, { ...b, l: [3] })).toEqual({ ...b, l: [2] });
    const { gone, ...less } = b, { off, ...more } = b; void gone; void off; expect(merge3<unknown>(b, less, more)).toEqual({ a: 1, b: { x: 1, y: 1 }, l: [1, 2] }); expect(merge3<unknown>(b, less, { ...b, gone: 5 })).toEqual({ ...b, gone: 5 }); expect(merge3<unknown>(b, b, { ...b, n: 1 })).toEqual({ ...b, n: 1 }); expect(merge3<unknown>(b, { ...b, n: 1 }, b)).toEqual({ ...b, n: 1 }); expect(merge3<unknown>({}, { n: { a: 1 } }, { n: { b: 1 } })).toEqual({ n: { a: 1 } });
  });
  it('lists of things with a name: each by itself, in the order of the other device', () => {
    const I = (id: string, n = 1) => ({ id, n }); expect(merge3([I('a'), I('b')], [I('b', 5), I('new')], [I('c'), I('a'), I('b')])).toEqual([I('c'), I('b', 5), I('new')]); expect(merge3([I('a')], [I('a')], [])).toEqual([]);
  });
  it('the order of the names in a document does not count', () => { expect(equal({ a: 1, b: [{ c: 1, d: 2 }] }, { b: [{ d: 2, c: 1 }], a: 1 })).toBe(true); expect(equal({ a: 1 }, { a: 1, b: undefined })).toBe(false); expect(equal([1], { 0: 1 })).toBe(false); expect(equal(null, {})).toBe(false); });
});

describe('visits at random', () => {
  it('one person on three devices, a page closed in any moment: no change is lost, and every screen ends with what Google has', async () => {
    let last = 0, opened = 0, closed = 0; const now = async () => { while (Date.now() <= last) await tick(1); last = Date.now(); return new Date(last).toISOString(); }, OWN = { pc: 'a', phone: 'b', tab: 'c' } as Record<string, string>, J = 'journal/real/2026-10';
    for (let seed = 1; seed <= 12; seed++) {
      let s = seed; const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, pick = <T,>(l: T[]) => l[Math.floor(rnd() * l.length)];
      const w = world(), devs = Object.keys(OWN).map(name => ({ name, d: w.device(name), first: true, unsent: new Set<string>() })), want = new Map<string, unknown>(), mine: Record<string, number> = { a: 0, b: 0, c: 0 }; let n = 0;
      for (let k = 0; k < 50; k++) {
        const d = pick(devs), full = d.first || rnd() < 0.25, v = await d.d.open(full), screen = new Map<string, string>(), has = async () => { const m = new Map<string, string>(); for (const p of await v.sync.list('')) if (isHeld(p)) m.set(p, JSON.stringify(await data(v.sync, p))); return m; }, sorted = (m: Map<string, string>) => [...m].filter(x => isHeld(x[0])).sort((x, y) => (x[0] < y[0] ? -1 : 1));
        const change = async (paths: string[]) => {
          const x = ++n; if (rnd() < 0.35) { const old = (await v.sync.get<Record<string, number>>(SET))?.data, next = { a: 0, b: 0, c: 0, ...old, [OWN[d.name]]: x }; await v.sync.put(SET, doc(next, await now())); screen.set(SET, JSON.stringify(next)); mine[OWN[d.name]] = x; d.unsent.add(SET); return; }      // every device changes a setting of its own
          const p = pick(paths); if (p !== W && rnd() < 0.2 && !devs.some(o => o !== d && o.unsent.has(p))) { await now(); await tick(2); await v.sync.remove(p); last = Date.now(); await tick(2); screen.delete(p); want.set(p, null); } else { await v.sync.put(p, doc({ x }, await now())); screen.set(p, JSON.stringify({ x })); want.set(p, { x }); } d.unsent.add(p);
        };
        if (!full) {
          opened++; const l = await v.sync.list('drawings/sim/w/'); for (const p of [...l, W, SET]) { const e = await data(v.sync, p); if (e) screen.set(p, JSON.stringify(e)); } for (let i = Math.floor(rnd() * 3); i > 0; i--) await change([L(1), L(2), L(3), W]);
          if (rnd() < 0.2) { v.sync.retire(); closed++; await tick(); continue; }      // closed before Google answered
          for (const c of (await v.go()).changed) if (c.env) screen.set(c.path, JSON.stringify(c.env.data)); else screen.delete(c.path);
        } else { d.first = false; for (const [p, x] of await has()) screen.set(p, x); }
        expect(sorted(screen), `seed ${seed}, visit ${k}`).toEqual(sorted(await has()));
        for (let i = Math.floor(rnd() * 3); i > 0; i--) await change([L(1), L(2), L(3), W, J]);
        if (rnd() < 0.7 || d.unsent.has(SET)) { await v.sync.flush(); expect(v.sync.pending).toBe(0); d.unsent.clear(); } v.sync.retire(); await tick();
      }
      for (const d of devs) { const v = await d.d.open(true); await v.sync.flush(); expect(v.sync.unsaved).toBe(0); v.sync.retire(); }
      for (const [p, x] of want) expect(await w.inDrive(p), `seed ${seed}: ${p}`).toEqual(x); const st = await w.inDrive(SET) as Record<string, number> | null; expect({ a: 0, b: 0, c: 0, ...st }, `seed ${seed}: settings`).toEqual(mine);
    }
    expect(opened).toBeGreaterThan(300); expect(closed).toBeGreaterThan(50);
  }, 60_000);
  it('a setting changed in the first seconds, and the page closed at once: what another device changed stays, whichever was later', async () => {
    for (const later1 of [true, false]) {
      const w = world(), pc = w.device('pc'), a = await pc.open(true); await a.sync.put(SET, doc({ tf: 5, theme: 'dark' }, at(1))); await a.sync.flush(); a.sync.retire(); const phone = async () => { const ph = await w.device('phone').open(true); await ph.sync.put(SET, doc({ tf: 5, theme: 'contrast' }, later())); await ph.sync.flush(); };
      if (later1) await phone(); await tick(3); const b = await pc.open(); await b.sync.put(SET, doc({ tf: 15, theme: 'dark' }, later())); b.sync.retire(); await tick(3); if (!later1) await phone();
      const c = await pc.open(); expect(await data(c.sync, SET)).toEqual({ tf: 15, theme: 'dark' }); const r = await c.go(); expect(r.changed.map(x => x.env?.data)).toEqual([{ tf: 15, theme: 'contrast' }]); await c.sync.flush(); expect(await w.inDrive(SET)).toEqual({ tf: 15, theme: 'contrast' }); expect((await pc.out.all()).length).toBe(0);
    }
  });
});
