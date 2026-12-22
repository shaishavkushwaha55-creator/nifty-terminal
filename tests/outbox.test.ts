// Saving within half a second (0.33.0): on this device at once, in Google Drive right after; and what happens when the browser closes,
// the internet is away, a second device writes, or somebody signs out.
import { describe, it, expect } from 'vitest';
import { loadGatekeeper } from './gasMock';
import { Gateway, GatewayStore } from '../src/core/storage/Gateway';
import { MemoryStore, type Envelope } from '../src/core/storage/Store';
import { MemoryOutbox, merge } from '../src/core/storage/Outbox';
import { SyncStore, LOCK_PATH, type SyncState } from '../src/core/storage/SyncStore';
import { LiveSync } from '../src/core/storage/LiveSync';
import { keepDoc, loadDoc, saveDoc } from '../src/core/storage/docs';
import { PATHS, SIM_LIVE } from '../src/core/storage/schemas';
import { SimSource } from '../src/core/data/SimSource';
import { saveSign } from '../src/app/saveSign';
import { inviteFrom, inviteLink } from '../src/app/Invites';

const URL = 'https://script.google.com/macros/s/AKfycbTESTtestTESTtestTESTtest/exec';
const doc = (data: unknown, savedAt: string): Envelope => ({ schema: 'x', version: 1, savedAt, app: 't', data });
const at = (s: number) => new Date(Date.UTC(2026, 11, 22, 10, 0, 0) + s * 1000).toISOString();
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));

/** A gatekeeper, and devices that talk to it. net: 'on', 'off' (no internet), or a list that holds answers back until it is told to let them go. */
function world() {
  const g = loadGatekeeper(), code = g.gs.setup(), token = g.post({ op: 'setup', code, id: 'trader01', password: 'nifty-strong-9', label: 'PC' }).token as string;
  const net = { on: true, ops: [] as string[], hold: null as null | (() => void)[], refuse: null as null | ((b: { op: string; docs?: { path: string }[] }) => object | null) };
  const fetchLike = async (u: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body)); net.ops.push(b.op + (b.docs ? ':' + b.docs.length : b.paths ? ':' + b.paths.length : ''));
    if (!net.on) throw new Error('offline');
    const no = net.refuse?.(b); if (no) return { ok: true, status: 200, text: async () => JSON.stringify(no) };
    const r = await g.fetchLike(u, init as never); if (net.hold) await new Promise<void>(res => net.hold!.push(res)); return r;
  };
  const device = async (name: string, box: MemoryOutbox | null = new MemoryOutbox(), delay = 60_000) => {
    const gate = new Gateway(URL, token, fetchLike as never), remote = new GatewayStore(gate, name); remote.many = true; await remote.load();
    const store = new SyncStore(new MemoryStore(), remote, box); store.flushDelay = delay;
    const states: SyncState[] = []; store.onState = s => states.push(s);
    return { store, remote, box: box!, gate, states };
  };
  const inDrive = async (path: string) => { const r = new GatewayStore(new Gateway(URL, token, g.fetchLike as never), 'look'); await r.load(); return (await r.get<unknown>(path))?.data ?? null; };
  return { g, net, device, inDrive, token };
}

describe('saving: this device first, then Google Drive', () => {
  it('a change is on this device before Google has answered, and off it again when Google Drive has it', async () => {
    const w = world(), pc = await w.device('pc');
    await pc.store.put('settings/main', doc({ theme: 'dark' }, at(1)));
    expect(pc.box.items.get('settings/main')?.env?.data).toEqual({ theme: 'dark' });
    expect(await w.inDrive('settings/main')).toBeNull(); expect(pc.store.pending).toBe(1); expect(pc.store.since).not.toBeNull();
    await pc.store.flush(); await tick();
    expect(await w.inDrive('settings/main')).toEqual({ theme: 'dark' }); expect(pc.box.items.size).toBe(0); expect(pc.store.unsaved).toBe(0); expect(pc.store.since).toBeNull();
  });
  it('the browser was closed before Google had it: the next opening shows it and sends it', async () => {
    const w = world(), box = new MemoryOutbox(), pc = await w.device('pc', box);
    await pc.store.put('drawings/sim/w/d1', doc({ id: 'd1', p: 24010 }, at(1))); await pc.store.flush();
    w.net.on = false;
    await pc.store.put('drawings/sim/w/d1', doc({ id: 'd1', p: 24055 }, at(5))); await pc.store.put('drawings/sim/w/d2', doc({ id: 'd2' }, at(6)));
    await pc.store.flush(); expect(pc.states.at(-1)?.kind).toBe('error'); expect(pc.store.unsaved).toBe(2); pc.store.stop();
    w.net.on = true;
    const again = await w.device('pc', box); expect(await again.store.restore('pc')).toEqual(['drawings/sim/w/d1', 'drawings/sim/w/d2']);
    expect((await again.store.get<{ p: number }>('drawings/sim/w/d1'))?.data.p).toBe(24055); expect(await again.store.list('drawings/')).toEqual(['drawings/sim/w/d1', 'drawings/sim/w/d2']);
    await again.store.flush(); await tick();
    expect(await w.inDrive('drawings/sim/w/d1')).toEqual({ id: 'd1', p: 24055 }); expect(await w.inDrive('drawings/sim/w/d2')).toEqual({ id: 'd2' }); expect(box.items.size).toBe(0);
  });
  it('an older unsent copy never replaces a later one from another device', async () => {
    const w = world(), box = new MemoryOutbox(), pc = await w.device('pc', box), phone = await w.device('phone');
    w.net.on = false; await pc.store.put('settings/main', doc({ from: 'pc' }, at(1))); await pc.store.flush(); pc.store.stop(); w.net.on = true;
    await phone.store.put('settings/main', doc({ from: 'phone' }, at(9))); await phone.store.flush();
    const again = await w.device('pc', box); expect(await again.store.restore('pc')).toEqual([]); await tick();
    expect((await again.store.get<{ from: string }>('settings/main'))?.data.from).toBe('phone'); expect(box.items.size).toBe(0);
  });
  it('a removal without internet is not forgotten: hidden at once, and gone from Google Drive after the next opening', async () => {
    const w = world(), box = new MemoryOutbox(), pc = await w.device('pc', box);
    for (let i = 0; i < 3; i++) await pc.store.put('drawings/sim/w/d' + i, doc({ id: 'd' + i }, new Date(Date.now() - 60_000).toISOString())); await pc.store.flush();
    w.net.on = false; await pc.store.remove('drawings/sim/w/d1'); await pc.store.flush(); expect(await pc.store.list('drawings/')).toEqual(['drawings/sim/w/d0', 'drawings/sim/w/d2']); pc.store.stop(); w.net.on = true;
    const again = await w.device('pc', box); await again.store.restore('pc');
    expect(await again.store.list('drawings/')).toEqual(['drawings/sim/w/d0', 'drawings/sim/w/d2']); expect(await again.store.get('drawings/sim/w/d1')).toBeNull();
    await again.store.flush(); await tick(); expect(await w.inDrive('drawings/sim/w/d1')).toBeNull(); expect(await w.inDrive('drawings/sim/w/d0')).toEqual({ id: 'd0' }); expect(box.items.size).toBe(0);
  });
  it('what changed together goes in one request; removals too, and an undo right after a removal keeps the document', async () => {
    const w = world(), pc = await w.device('pc'); w.net.ops.length = 0; const now = Date.now();
    for (let i = 0; i < 30; i++) await pc.store.put('drawings/sim/w/d' + i, doc({ id: 'd' + i }, new Date(now - 5000).toISOString())); await pc.store.flush(); expect(w.net.ops).toEqual(['put:30']);
    w.net.ops.length = 0; for (let i = 0; i < 30; i++) await pc.store.remove('drawings/sim/w/d' + i); await tick(3);
    await pc.store.put('drawings/sim/w/d7', doc({ id: 'd7', back: true }, new Date().toISOString())); await pc.store.flush(); await tick();
    expect(w.net.ops).toEqual(['remove:29', 'put:1']); expect(await w.inDrive('drawings/sim/w/d7')).toEqual({ id: 'd7', back: true }); expect(await w.inDrive('drawings/sim/w/d8')).toBeNull(); expect(pc.box.items.size).toBe(0);
  });
  it('an older gatekeeper gets the removals one by one', async () => {
    const w = world(), pc = await w.device('pc'); pc.remote.many = false;
    for (let i = 0; i < 3; i++) await pc.store.put('d/' + i, doc(i, new Date(Date.now() - 5000).toISOString())); await pc.store.flush(); w.net.ops.length = 0;
    for (let i = 0; i < 3; i++) await pc.store.remove('d/' + i); await pc.store.flush(); expect(w.net.ops).toEqual(['remove', 'remove', 'remove']); expect(pc.store.pending).toBe(0);
  });
  it('a change made while Google answers goes in the next request at once; the wait is counted from then', async () => {
    const w = world(), pc = await w.device('pc', new MemoryOutbox(), 0); w.net.hold = []; w.net.ops.length = 0;
    await pc.store.put('a', doc(1, at(1))); await tick(5); expect(w.net.ops).toEqual(['put:1']);
    await pc.store.put('a', doc(2, at(2))); await pc.store.put('b', doc(3, at(3))); expect(pc.store.unsaved).toBe(2);
    const first = pc.store.since!; await tick(15); w.net.hold.shift()!(); await tick(5);
    expect(w.net.ops).toEqual(['put:1', 'put:2']); expect(pc.store.since!).toBeGreaterThanOrEqual(first); w.net.hold.shift()!(); await tick(5); w.net.hold = null;
    expect(await w.inDrive('a')).toBe(2); expect(await w.inDrive('b')).toBe(3); expect(pc.store.unsaved).toBe(0); expect(pc.box.items.size).toBe(0);
  });
  it('a document that is refused does not hold the others back, and is tried again when there is room', async () => {
    const w = world(), pc = await w.device('pc');
    w.net.refuse = b => (b.op === 'put' && b.docs!.some(d => d.path === 'drawings/new') ? { ok: false, code: 'too_many_docs' } : null);
    await pc.store.put('drawings/new', doc('n', at(1))); await pc.store.put('settings/main', doc('s', at(1))); await pc.store.put('sim/worlds/default', doc('w', at(1))); await pc.store.flush(); await tick();
    expect(await w.inDrive('settings/main')).toBe('s'); expect(await w.inDrive('sim/worlds/default')).toBe('w'); expect(await w.inDrive('drawings/new')).toBeNull();
    expect(pc.states.at(-1)).toEqual({ kind: 'error', message: expect.stringMatching(/3,000 saved items/) }); expect(pc.store.unsaved).toBe(1); expect([...pc.box.items.keys()]).toEqual(['drawings/new']);
    w.net.refuse = null; await pc.store.put('drawings/old', doc('o', at(1))); await pc.store.flush(); await pc.store.remove('drawings/old'); await pc.store.flush(); await tick();
    expect(await w.inDrive('drawings/new')).toBe('n'); expect(pc.states.at(-1)?.kind).toBe('ok'); expect(pc.store.unsaved).toBe(0);
  });
});

describe('saving: the running market', () => {
  it('twice a second on this device only; the next opening goes on from there, with the same market and account', async () => {
    const w = world(), box = new MemoryOutbox(), pc = await w.device('pc', box); const src = new SimSource(777); src.setCapital(500_000);
    src.advance(100); const spot = src.tick().spot, inst = { type: 'CE' as const, strike: Math.round(spot / 50) * 50, expiry: src.expiryList()[0].d };
    expect(src.placeOrder({ instrument: inst, side: 1, lots: 2, type: 'MKT', bracket: { niftyStop: spot - 1, niftyTarget: spot + 1 } }).ok).toBe(true); const trades0 = src.closedTrades().length;
    const wk = 'k1', live = () => ({ steps: src.steps, playing: true, speed: 1, at: new Date().toISOString(), k: wk, a: src.actions.length });
    await saveDoc(pc.store, SIM_LIVE, PATHS.live, live()); await pc.store.flush(); const saved = { steps: src.steps, paper: JSON.parse(JSON.stringify(src.paperSnapshot())) }; w.net.ops.length = 0;
    for (let i = 0; i < 6; i++) { src.advance(20); await tick(2); await keepDoc(pc.store, SIM_LIVE, PATHS.live, live()); }
    expect(w.net.ops).toEqual([]); expect(pc.store.pending).toBe(0); expect((await w.inDrive(PATHS.live) as { steps: number }).steps).toBe(saved.steps);
    const again = await w.device('pc', box); expect(await again.store.restore('pc')).toEqual([]); const l = (await loadDoc(again.store, SIM_LIVE, PATHS.live)).data; expect(l.steps).toBe(src.steps);
    await again.store.flush(); expect((await w.inDrive(PATHS.live) as { steps: number }).steps).toBe(src.steps);          // it goes up with the next save
    const s2 = new SimSource(777); s2.setCapital(500_000); s2.replay(saved.steps, []); s2.restorePaper(saved.paper); s2.catchUp(l.steps);
    expect(s2.steps).toBe(src.steps); expect(s2.tick()).toEqual(src.tick()); expect(s2.paperSnapshot()).toEqual(src.paperSnapshot()); expect(s2.getBalance()).toEqual(src.getBalance());
    expect(src.closedTrades().length).toBe(trades0 + 1);                        // its stop or target was hit in between: the opening finds the same exit at the same second
  });
  it('while another device runs the market, this one keeps its old state to itself; without that device it goes on', async () => {
    const w = world(), box = new MemoryOutbox(), pc = await w.device('pc', box), phone = await w.device('phone'), now = () => new Date(w.g.clock.t).toISOString();
    const real = Date.now; Date.now = () => w.g.clock.t;
    try {
      await pc.store.claim({ deviceId: 'pc', label: 'PC', at: now() }); w.net.on = false; await pc.store.put('sim/worlds/default', doc({ steps: 500 }, now())); await pc.store.put('settings/main', doc('pc', now())); await pc.store.flush(); pc.store.stop(); w.net.on = true;
      w.g.clock.t += 5000; await phone.store.claim({ deviceId: 'phone', label: 'Phone', at: now() });
      const a = await w.device('pc', box); expect(await a.store.restore('pc')).toEqual(['settings/main']); expect(await a.store.get('sim/worlds/default')).toBeNull(); await a.store.flush(); a.store.stop();
      w.g.clock.t += 10 * 60_000; const b = await w.device('pc', box); expect(await b.store.restore('pc')).toEqual(['sim/worlds/default']);       // the phone never wrote anything and is gone
      await b.store.flush(); await tick(); expect(await w.inDrive('sim/worlds/default')).toEqual({ steps: 500 });
    } finally { Date.now = real; }
  });
  it('the market was taken over: its documents are dropped here, the others arrive', async () => {
    const w = world(), pc = await w.device('pc'), phone = await w.device('phone'); let lost = 0; pc.store.onLost = () => { lost++; }; const now = new Date(w.g.clock.t).toISOString();
    await phone.store.claim({ deviceId: 'phone', label: 'Phone', at: now });
    await pc.store.put('sim/worlds/default', doc({ steps: 9 }, now)); await pc.store.put('settings/main', doc('mine', now)); await pc.store.flush(); await tick();
    expect(lost).toBe(1); expect(await w.inDrive('settings/main')).toBe('mine'); expect(await w.inDrive('sim/worlds/default')).toBeNull(); expect(pc.store.unsaved).toBe(0); expect(pc.box.items.size).toBe(0);
  });
});

describe('saving: two devices and live sync', () => {
  it('the echo of this device\'s earlier save does not undo its later one that is on its way', async () => {
    const w = world(), pc = await w.device('pc'), live = new LiveSync(pc.gate, pc.remote, pc.store, 5000), got: string[] = []; live.onChanges = c => { got.push(...c.map(x => JSON.stringify(x.env?.data ?? null))); };
    await live.poll(); w.g.clock.t += 1000; await pc.store.put('drawings/sim/w/d1', doc({ x: 1 }, at(1))); await pc.store.flush();
    w.net.hold = []; await pc.store.put('drawings/sim/w/d1', doc({ x: 2 }, at(2)));
    // the question is answered from before the second save; the second save is on its way
    const answer = { ok: true, now: w.g.clock.t, items: [{ path: 'drawings/sim/w/d1', t: w.g.clock.t, json: JSON.stringify(doc({ x: 1 }, at(1))) }] }; w.net.refuse = b => (b.op === 'changes' ? answer : null);
    const sending = pc.store.flush(); await tick(2); await live.poll(); expect(got).toEqual([]); expect((await pc.store.get<{ x: number }>('drawings/sim/w/d1'))?.data.x).toBe(2);
    w.net.hold.shift()!(); await sending; w.net.hold = null; await live.poll(); expect(got).toEqual([]); expect(pc.store.pending).toBe(0); expect(await w.inDrive('drawings/sim/w/d1')).toEqual({ x: 2 });
    // and a drawing removed here does not come back with the echo of its last save, before or after Google Drive knows of the removal
    await pc.store.remove('drawings/sim/w/d1'); await live.poll(); expect(got).toEqual([]); await pc.store.flush(); await live.poll(); expect(got).toEqual([]); expect(await pc.store.list('')).toEqual([]);
    // a device whose clock is five minutes slow changes something this device saved: that is news too
    w.net.refuse = null; w.g.clock.t += 1000; await pc.store.put('settings/main', doc('pc', new Date().toISOString())); await pc.store.flush(); const slow = await w.device('slow'); await slow.store.put('settings/main', doc('slow', new Date(Date.now() - 300_000).toISOString())); await slow.store.flush();
    await live.poll(); expect(got.splice(0)).toEqual(['"slow"']); expect((await pc.store.get('settings/main'))?.data).toBe('slow');
    // another device makes the drawing again, later: that one is news 
    w.g.clock.t += 1000; const phone = await w.device('phone'); await phone.store.put('drawings/sim/w/d1', doc({ x: 3 }, new Date(Date.now() + 5000).toISOString())); await phone.store.flush(); await live.poll(); expect(got).toEqual(['{"x":3}']);
  });
  it('another market is opened: the old store stops, the new one sends what is left', async () => {
    const w = world(), box = new MemoryOutbox(), a = await w.device('pc', box); w.net.on = false; await a.store.put('x', doc(1, at(1))); await a.store.flush(); a.store.retire(); await a.store.put('y', doc(2, at(2))); w.net.on = true; w.net.ops.length = 0;
    await tick(20); expect(w.net.ops).toEqual([]); const b = await w.device('pc', box); expect((await b.store.restore('pc')).sort()).toEqual(['x', 'y']); await b.store.flush(); expect(await w.inDrive('x')).toBe(1); expect(await w.inDrive('y')).toBe(2);
  });
  it('without a place on this device everything goes to Google Drive as before', async () => {
    const w = world(), a = await w.device('pc', null, 5); expect(a.store.keeps).toBe(false); await a.store.put('x', doc(1, at(1))); a.store.retire(); await tick(40); expect(await w.inDrive('x')).toBe(1);
    await a.store.keep('sim/live', doc(1, at(1))); expect(await a.store.get('sim/live')).toBeNull();
  });
});

describe('saving: signing out', () => {
  it('settle sends everything first, and says how much could not go', async () => {
    const w = world(), a = await w.device('pc'); await a.store.put('x', doc(1, at(1))); expect(await a.store.settle()).toBe(0); expect(await w.inDrive('x')).toBe(1);
    w.net.on = false; await a.store.put('x', doc(2, at(2))); await a.store.put('y', doc(2, at(2))); const t0 = Date.now(); expect(await a.store.settle(3000)).toBe(2); expect(Date.now() - t0).toBeLessThan(1500);
    a.store.stop(); expect(await a.store.settle()).toBe(2);
  });
  it('after signing out nothing is written here any more', async () => {
    const w = world(), a = await w.device('pc'); w.net.on = false; await a.store.put('x', doc(1, at(1))); a.store.stop(); await a.box.clear(); await a.store.put('x', doc(2, at(2))); await a.store.remove('z'); expect(await a.box.all()).toEqual([]);
  });
});

describe('the words around it', () => {
  it('the later copy of a document wins between the two places on a device', () => {
    const a = { path: 'a', env: doc(1, at(1)), at: at(1) }, b = { path: 'a', env: doc(2, at(2)), at: at(2) }, c = { path: 'c', env: null, at: at(1) };
    expect(merge([[a, c], [b]])).toEqual([b, c]); expect(merge([[b], [a]])).toEqual([b]);
  });
  it('the sign: green, amber when only this device has it, red when nobody has', () => {
    const now = Date.parse(at(100)), last = new Date(at(90)), base = { last, since: null, n: 0, keeps: true, now };
    expect(saveSign({ ...base, state: { kind: 'ok', at: last } })).toMatchObject({ tone: 'ok', text: expect.stringMatching(/^Saved to Drive \d\d:\d\d:\d\d$/) });
    expect(saveSign({ ...base, state: { kind: 'saving' }, since: now - 1500, n: 1 }).tone).toBe('ok');                                          // the usual second or two is no news
    expect(saveSign({ ...base, state: { kind: 'saving' }, since: now - 9000, n: 2 })).toMatchObject({ tone: 'wait', text: 'Saved here, Drive next' });
    expect(saveSign({ ...base, state: { kind: 'error', message: 'No internet.' }, since: now - 9000, n: 3 })).toMatchObject({ tone: 'wait', text: 'Saved here, Drive waits', tip: expect.stringContaining('3 changes') });
    expect(saveSign({ ...base, keeps: false, state: { kind: 'error', message: 'No internet.' }, since: now, n: 1 })).toMatchObject({ tone: 'bad', text: 'Not saved yet' });
  });
  it('a link with a code in it', () => {
    expect(inviteFrom('#invite=abcd-efgh')).toBe('ABCD-EFGH'); expect(inviteFrom('#invite=MY93PW')).toBe('MY93PW'); expect(inviteFrom('')).toBe(''); expect(inviteFrom('#invite=<b>')).toBe(''); expect(inviteFrom('#invite=abc')).toBe(''); expect(inviteLink('ABCD-EFGH')).toMatch(/#invite=ABCD-EFGH$/);
    expect(LOCK_PATH).toBe('sync/lock');
  });
});
