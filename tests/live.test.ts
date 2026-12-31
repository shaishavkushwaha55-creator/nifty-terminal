// The live server (0.49.0): the real website code (LiveLink, ArenaFeed) talks to the real server code (Hall) over a pretend line, and both to the real gatekeeper on a pretend Google.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { Hall, type Ground, type Sock } from '../src/live/hall';
import { ArenaFeed, askArena, both, sendArena, type Hello } from '../src/core/arena/ArenaFeed';
import { AWAY, type LiveLink, type Wire } from '../src/core/live/LiveLink';
import { Gateway } from '../src/core/storage/Gateway';
import { loadGatekeeper } from './gasMock';

/* eslint-disable @typescript-eslint/no-explicit-any */
const T0 = Date.UTC(2026, 11, 23, 14, 30), FUT = { type: 'FUT' as const }, sleep = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** The clock goes on until this is answered. */
const got = async <X,>(p: Promise<X>, most = 30_000): Promise<X> => { let done = false; void p.then(() => { done = true; }, () => { done = true; }); for (let t = 0; !done && t < most; t += 50) await sleep(50); if (!done) throw new Error('no answer'); return p; };
beforeEach(() => { vi.useFakeTimers({ now: T0 }); (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
afterEach(() => { vi.useRealTimers(); });

/** Google, the live server, and the line between them and the screens. */
async function rig(seed = 5) {
  const g = loadGatekeeper(); g.clock.t = Date.now(); let r = seed, hall: Hall, timer: any = null, alarm: any = null; const store = new Map<string, string>(), wires = new Set<{ cut: () => void }>(), said: string[] = [], net = { up: true, google: true, delay: 20, calls: [] as string[] };
  const post = (b: Record<string, unknown>) => { g.clock.t = Date.now(); return g.post(b) as any; }, rnd = () => (r = (r * 1664525 + 1013904223) >>> 0);
  const ground: Ground = {
    now: () => Date.now(), random: rnd, hex: n => { let s = ''; while (s.length < n) s += rnd().toString(16).padStart(8, '0'); return s.slice(0, n); }, sign: async (k, t) => createHmac('sha256', k).update(t).digest('hex'),
    store: { get: k => store.get(k) ?? null, put: (k, v) => void store.set(k, v), del: k => void store.delete(k), keys: p => [...store.keys()].filter(k => k.startsWith(p)).sort() },
    google: async b => { net.calls.push(String(b.op)); await new Promise(f => setTimeout(f, 1200)); if (!net.google) throw new Error('no answer'); return post(b); }, alarm: ms => { if (alarm) clearTimeout(alarm); alarm = setTimeout(() => { alarm = null; void hall.wake(); }, ms); }
  };
  const run = () => { timer ??= setInterval(() => { hall.beat(); if (!hall.size) { clearInterval(timer); timer = null; hall.rest(); } }, 200); }, boot = () => { hall = new Hall(ground); }; boot();
  const dial = (url: string): Wire => {
    const w: Wire & { cut?: () => void } = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, send: t => { said.push('> ' + t); setTimeout(() => { if (on) void hall.message(sock, t); }, net.delay); }, close: () => { if (!on) return; on = false; w.readyState = 3; setTimeout(() => hall.close(sock), net.delay); } };
    let on = false; const sock: Sock = { send: t => { said.push('< ' + t); setTimeout(() => { if (on) w.onmessage?.({ data: t }); }, net.delay); }, close: () => { setTimeout(() => { if (on) { on = false; w.readyState = 3; w.onclose?.(); } }, net.delay); } };
    setTimeout(() => { if (!net.up || !url.endsWith('/live')) { w.readyState = 3; w.onerror?.(); return; } on = true; w.readyState = 1; hall.open(sock); run(); w.onopen?.(); }, net.delay);
    wires.add({ cut: () => { if (!on) return; on = false; w.readyState = 3; hall.close(sock); w.onclose?.(); } }); return w;
  };
  (globalThis as any).WebSocket = function (u: string) { return dial(u); };
  const gate = (token: string) => new Gateway('https://google.test', token, async (_u, i) => { await new Promise(f => setTimeout(f, 1500)); if (!net.google) throw new Error('offline'); const b = JSON.parse(String(i.body)); return { ok: true, status: 200, text: async () => JSON.stringify(post(b)) }; });
  const admin = post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; post({ op: 'adminReg', token: admin, open: true });
  const sign = (n: number) => { const t = post({ op: 'signup', id: 'PLAY000' + n, name: 'Player ' + n, password: 'player-pass-1', email: `p${n}@example.com`, label: 'x' }).token as string; return { token: t, uid: post({ op: 'whoami', token: t }).uid as string }; };
  /** Everything stops and starts again, as after a new version. */
  const restart = () => { clearInterval(timer); timer = null; for (const w of wires) w.cut(); wires.clear(); boot(); }, cut = () => { for (const w of wires) w.cut(); wires.clear(); };
  /** The Master pairs the two, as Master Control does. */
  const pair = async () => { const c = post({ op: 'adminLive', token: admin, url: 'https://live.example.workers.dev/' }); expect(c.ok).toBe(true); const w = dial(c.url + '/live'), got: any[] = []; w.onmessage = e => got.push(JSON.parse(String(e.data))); w.onopen = () => w.send(JSON.stringify({ pair: c.code })); await sleep(2000); return got; };
  return { g, post, store, net, said, admin, gate, sign, restart, cut, pair, dial, get hall() { return hall; }, get running() { return timer != null; }, ground };
}
type Rig = Awaited<ReturnType<typeof rig>>;
/** The Master makes a competition on the live server; a player joins with its code. */
async function cup(R: Rig, more: Record<string, unknown> = {}) {
  await R.pair(); const M = R.gate(R.admin), p1 = R.sign(1), A = R.gate(p1.token), first = askArena(M); await sleep(1600); await first; expect(M.live).not.toBeNull();
  const make = sendArena(M, { a: 'create', on: 'live', name: 'Live Cup', go: true, timer: false, myRole: 'retail', ask: false, ...more }); await sleep(500); const m = await make; expect(m.r).toMatchObject({ ok: true }); const id = m.hello!.id; expect(m.hello!.live).toBe(true);
  const v = askArena(M, { c: id, cur: { G: -2, ver: -1, fn: 1e9, bn: -1, cid: 0, mk: 5 } }); await sleep(200); const code = (await v).view!.master!.code;
  const l = askArena(A); await sleep(1600); await l; const j = sendArena(A, { a: 'join', code }); await sleep(800); expect((await j).r).toMatchObject({ ok: true });
  const open = async (gate: Gateway, uid: string) => { const F = (await got(ArenaFeed.open(gate, 'dev-' + uid, uid, id)))!; F.start(); await sleep(400); return F; };
  return { id, code, M, A, uid: p1.uid, open };
}

describe('the door', () => {
  it('pairs once with the code of the Master, the key never reaches a browser, and only a signed, fresh, unused ticket opens', async () => {
    const R = await rig(); expect(R.post({ op: 'live', token: R.admin })).toEqual({ ok: true, live: null }); expect(R.hall.status()).toMatchObject({ paired: false }); expect(await R.pair()).toEqual([{ paired: true, v: 11 }]); const key = R.store.get('key')!; expect(key).toMatch(/^[0-9a-f]{64}$/); expect(R.said.join('\n')).not.toContain(key);
    expect(R.post({ op: 'adminLive', token: R.admin })).toMatchObject({ live: { url: 'https://live.example.workers.dev', on: false } }); expect(JSON.stringify([R.post({ op: 'adminLive', token: R.admin }), R.post({ op: 'live', token: R.admin }), R.post({ op: 'status' })])).not.toContain(key);
    expect(R.post({ op: 'liveKey', code: 'x'.repeat(64) })).toEqual({ ok: false, code: 'bad_code' }); expect(R.post({ op: 'livePut', key: 'x'.repeat(64), rows: [] })).toEqual({ ok: false, code: 'forbidden' }); const p = R.sign(1); expect(R.post({ op: 'adminLive', token: p.token, url: 'https://evil.example.com' })).toMatchObject({ ok: false, code: 'forbidden' }); expect(R.post({ op: 'adminLive', token: R.admin, url: 'javascript:alert(1)' })).toMatchObject({ code: 'bad_url' });
    const door = async (first: unknown) => { const w = R.dial('https://live.example.workers.dev/live'), got: any[] = []; w.onmessage = e => got.push(JSON.parse(String(e.data))); w.onopen = () => w.send(JSON.stringify(first)); await sleep(300); return got[0]; }, ticket = () => R.post({ op: 'live', token: p.token }).live.ticket as string;
    const t = ticket(), ok = await door({ t }); expect(ok).toMatchObject({ in: { uid: p.uid, name: 'Player 1', admin: false }, v: 11, cups: [] }); expect(await door({ t })).toEqual({ no: 'ticket' }); expect(await door({ p: ok.pass })).toMatchObject({ in: { uid: p.uid } }); expect(await door({ p: 'f'.repeat(32) })).toEqual({ no: 'pass' });
    const [text, sig] = ticket().split('.'), x = JSON.parse(Buffer.from(text, 'base64url').toString()); expect(await door({ t: Buffer.from(JSON.stringify({ ...x, u: 'admin', a: 1 })).toString('base64url') + '.' + sig })).toEqual({ no: 'ticket' }); expect(await door({ t: text + '.' + sig.replace(/^./, c => (c === '0' ? '1' : '0')) })).toEqual({ no: 'ticket' }); const old = ticket(); await sleep(121_000); expect(await door({ t: old })).toEqual({ no: 'ticket' }); expect(await door({ t: ticket() })).toMatchObject({ in: { name: 'Player 1' } });
    await sleep(13 * 3600_000); expect(await door({ p: ok.pass })).toEqual({ no: 'pass' });
  }, 60_000);
  it('throws out who says nothing, who sends rubbish and who sends too much', async () => {
    const R = await rig(); await R.pair(); const w = R.dial('https://live.example.workers.dev/live'); let shut = false; w.onclose = () => { shut = true; }; await sleep(9_000); expect(shut).toBe(false); await sleep(2_500); expect(shut).toBe(true);
    const say = async (t: string) => { const x = R.dial('https://live.example.workers.dev/live'); let off = false; x.onclose = () => { off = true; }; x.onopen = () => x.send(t); await sleep(400); return off; }; expect(await say('{{{')).toBe(true); expect(await say('"x"')).toBe(true); expect(await say(JSON.stringify({ t: 'a'.repeat(30_000) }))).toBe(true); expect(R.hall.size).toBe(0);
    const p = R.sign(1), y = R.dial('https://live.example.workers.dev/live'), got: any[] = []; y.onmessage = e => got.push(JSON.parse(String(e.data))); y.onopen = () => { y.send(JSON.stringify({ t: R.post({ op: 'live', token: p.token }).live.ticket })); }; await sleep(300); for (let i = 0; i < 60; i++) y.send(JSON.stringify({ i, q: {} })); await sleep(300); const no = got.filter(m => m.a?.r?.msg?.startsWith('Too many requests')); expect(no.length).toBeGreaterThan(30); expect(got.filter(m => m.i !== undefined)).toHaveLength(60);
    for (let i = 0; i < 6; i++) await sleep(20_000); expect(R.hall.size).toBe(0);      // silent for more than a minute
  }, 60_000);
});

describe('a competition on the live server', () => {
  it('an option\'s last price on the screen is the server\'s in every fifth of a second, at the bid or at the ask (0.51.0); what is open is worth the same on both', async () => {
    const R = await rig(), C = await cup(R), F = await C.open(C.A, C.uid), h = () => [...(R.hall as any).disk.kept.values()][0], L = F.src.mk.LIVE0; await sleep(3_000); const K = Math.round(h().E.d.last / 50) * 50, exp = h().P.expiries()[0].d; void F.send({ a: 'order', o: { inst: { type: 'CE', K, exp }, side: 1, lots: 2, type: 'MKT' } }); await sleep(300); expect(F.src.positionsDetailed()).toHaveLength(1);
    let same = 0, asks = 0, turns = 0, was = 0; for (let i = 0; i < 300; i++) { await sleep(200); const H = h(); if (F.view.G !== H.step || (F.view.part?.[4] ?? 0) !== H.E.d.bt) continue; same++; for (const [type, k] of [['CE', K], ['PE', K], ['CE', K + 200], ['PE', K + 100]] as const) { const q = F.src.quote({ type, strike: k, expiry: exp + L }), s = H.P.traded({ type, K: k, exp }); expect([q.ltp, q.bid, q.ask]).toEqual([s.ltp, s.bid, s.ask]); if (type === 'CE' && k === K) { if (q.ltp === q.ask) asks++; if (q.ltp !== was) turns++; was = q.ltp; } } const p = F.src.positionsDetailed()[0], A = H.s.accts[C.uid]; expect(p.ltp).toBe(was); expect(F.bal!.equity).toBeCloseTo(H.money(A).equity, 1); }
    expect(same).toBeGreaterThan(250); expect(asks / same).toBeGreaterThan(0.3); expect(asks / same).toBeLessThan(0.7); expect(turns).toBeGreaterThan(60);
  }, 60_000);
  it('both servers in one list; an order is filled while the finger is still on the button; every screen moves five times a second', async () => {
    const R = await rig(), C = await cup(R); expect(both(C.A).map(h => [h.name, h.live])).toEqual([['Live Cup', true]]); const F = await C.open(C.A, C.uid), P = await C.open(C.M, 'admin'); expect([F.label().text, F.open, F.status]).toEqual(['LIVE', true, 'on']);
    let n = 0; F.onUpdate = () => { n++; }; await sleep(4_000); expect(n).toBeGreaterThan(5); expect(n).toBeLessThan(25); const t = Date.now(), buy = F.send({ a: 'order', o: { inst: FUT, side: 1, lots: 2, type: 'MKT' } }); let done = 0; void buy.then(() => { done = Date.now() - t; }); await sleep(100); expect(done).toBeLessThanOrEqual(60); expect((await buy).ok).toBe(true); expect(F.src.positionsDetailed().map(p => p.qty)).toEqual([130]);
    await sleep(2_000); const h = [...(R.hall as any).disk.kept.values()][0]; expect([F.view.G, P.view.G]).toEqual([h.step, h.step]); expect(F.src.steps).toBe(h.step); expect(F.src.mk.spot()).toBeCloseTo(h.E.d.last, 2); expect(F.bal!.equity).toBeCloseTo(h.money(h.s.accts[C.uid]).equity, 0); expect(P.master!.players.map(p => p.name).sort()).toEqual(['OWNR0001', 'Player 1']); expect(F.rows.length).toBe(2); expect(F.master).toBeNull();
    await sleep(65_000); expect(F.src.steps).toBe(h.step); expect(F.eng.flowNow).toBeTruthy(); const secret = [h.s.conf.seed, C.code].map(String); expect(R.said.filter(x => x.includes(`"seed"`) || x.includes(secret[0]))).toEqual([]); const toPlayer = JSON.stringify(F.view) + JSON.stringify(F.hello); expect(toPlayer).not.toContain(C.code);
    F.stop(); P.stop();
  }, 60_000);
  it('every message is small: what did not change is not sent again', async () => {
    const R = await rig(), C = await cup(R), F = await C.open(C.A, C.uid); await sleep(3_000); const at = R.said.length; await sleep(20_000); const L = R.said.slice(at).filter(x => x.startsWith('< {"n"')), kb = L.reduce((n, x) => n + x.length, 0) / 1024 / 20; expect(L.length).toBeGreaterThan(30); expect(L.length).toBeLessThan(105); expect(kb).toBeLessThan(3); F.stop();
  }, 60_000);
  it('the line breaks in the middle of an order: it is sent again and done once, and nobody types anything', async () => {
    const R = await rig(), C = await cup(R), F = await C.open(C.A, C.uid); await sleep(1_000);
    R.net.delay = 300; const a = F.send({ a: 'order', o: { inst: FUT, side: 1, lots: 1, type: 'MKT' } }); await sleep(350); R.cut(); R.net.delay = 20; await sleep(1_500); expect((await a).ok).toBe(true); await sleep(600); expect(F.src.positionsDetailed().map(p => p.qty)).toEqual([65]); expect(F.status).toBe('on');      // the server had it already
    const b = F.send({ a: 'order', o: { inst: FUT, side: 1, lots: 1, type: 'MKT' } }); R.cut(); await sleep(1_500); expect((await b).ok).toBe(true); await sleep(600); expect(F.src.positionsDetailed().map(p => p.qty)).toEqual([130]);      // it never arrived
    R.net.up = false; R.cut(); await sleep(1_000); expect(F.label().text).toBe('LIVE'); await sleep(1_000); expect(F.label().text).toBe('RECONNECTING…'); const c = F.send({ a: 'order', o: { inst: FUT, side: 1, lots: 1, type: 'MKT' } }); await sleep(80_000); const no = await c; expect(no.ok).toBe(false); expect(no.msg).toBe(AWAY); R.net.up = true; await sleep(7_000); expect(F.label().text).toBe('LIVE'); expect(F.src.positionsDetailed().map(p => p.qty)).toEqual([130]); const h = [...(R.hall as any).disk.kept.values()][0]; expect(F.src.steps).toBe(h.step); F.stop();
  }, 60_000);
  it('a restart in the middle of the day: the same market, the same accounts, and the screens go on', async () => {
    const R = await rig(), C = await cup(R), F = await C.open(C.A, C.uid), h = () => [...(R.hall as any).disk.kept.values()][0]; for (let i = 0; i < 30; i++) { void F.send({ a: 'order', o: { inst: i % 3 ? FUT : { type: 'CE', K: Math.round(h().E.d.last / 50) * 50, exp: h().P.expiries()[0].d }, side: i % 2 ? 1 : -1, lots: 1 + (i % 3), type: 'MKT' } }); await sleep(2_700 + i * 37); }
    const was = { step: h().step, last: h().E.d.last, seq: h().seq, acct: JSON.stringify(h().s.accts[C.uid]) }; R.restart(); await sleep(150); const x = (R.hall as any).keeper.places[0].load(); expect(x).not.toBe(undefined); expect(x.seq).toBe(was.seq); x.tick(Date.now() - 150); expect({ step: x.step, last: x.E.d.last, seq: x.seq, acct: JSON.stringify(x.s.accts[C.uid]) }).toEqual(was);
    await sleep(2_000); expect(F.status).toBe('on'); const G = F.src.steps; await sleep(6_000); expect(F.src.steps).toBe(G + 2); expect(F.src.steps).toBe(h().step); expect(Math.abs(h().leak())).toBeLessThan(1); F.stop();
  }, 60_000);
  it('a screen that was away over the end of a market day takes what it missed in its place, and is not opened again (0.66.2); it gets the days that it lacks at once (0.67.0)', async () => {
    const R = await rig(), C = await cup(R, { speed: 10 }), M = await C.open(C.M, 'admin'), A = await C.open(C.A, C.uid), D = A.src.mk.DAY * 20; A.onRebuild = vi.fn(); await sleep(60_000); const n = A.src.steps, at = A.src.mk.M[A.src.mk.M.length - 1]; expect(n).toBeGreaterThan(150); A.stop(); await sleep(45 * 60_000); expect(M.src.steps).toBeGreaterThan(D + 500); expect(A.src.steps).toBe(n); const texts: string[] = []; A.onUpdate = () => { texts.push(A.label().text); }; A.start(); await sleep(3_000);
    expect(A.onRebuild).not.toHaveBeenCalled(); expect(new Set(texts)).toEqual(new Set(['LIVE'])); expect(A.label().text).toBe('LIVE'); expect(A.open).toBe(true); expect(A.src.mk.M).toContain(at); const all = (f: ArenaFeed) => f.src.mk.M.slice(0, -1).filter((x: any) => x.g >= f.src.mk.LIVE0 * f.src.mk.DAY).map((x: any) => [x.g, x.o, x.h, x.l, x.c, x.v]); expect(Math.abs(A.src.steps - M.src.steps)).toBeLessThan(2); expect(all(A)).toEqual(all(M)); expect(A.src.mk.prevClose()).toBe(M.src.mk.prevClose()); A.stop(); M.stop();
  }, 120_000);
  it('nobody is connected: the server sleeps; after a quarter of an hour the market waited, and nothing was lost', async () => {
    const R = await rig(), C = await cup(R), F = await C.open(C.A, C.uid); void F.send({ a: 'order', o: { inst: FUT, side: 1, lots: 1, type: 'MKT' } }); await sleep(300); const h0 = [...(R.hall as any).disk.kept.values()][0].step; F.stop(); C.A.live!.close(); C.M.live!.close(); await sleep(1_000); expect(R.running).toBe(false); expect(R.hall.size).toBe(0);
    R.restart(); await sleep(8 * 3600_000); const G = await C.open(C.A, C.uid); await sleep(1_000); const h = [...(R.hall as any).disk.kept.values()][0]; expect((h.step - h0) * 3 / 60).toBeGreaterThan(14.9); expect((h.step - h0) * 3 / 60).toBeLessThan(15.3); expect(JSON.stringify(h.s.feed)).toContain('The market waited 8 hours: nobody was connected.'); expect(G.src.positionsDetailed()).toHaveLength(1); G.stop();
  }, 60_000);
});

describe('what Google knows', () => {
  it('its list shows the live competition to a screen that is not connected; its code opens the registration; at the end the record is where all records are', async () => {
    const R = await rig(), C = await cup(R), F = await C.open(C.A, C.uid); await sleep(15_000); const list = R.post({ op: 'ar', token: C.A.token }).cups as Hello[]; expect(list).toMatchObject([{ id: C.id, name: 'Live Cup', live: true, st: 'live', me: { role: 'retail' } }]); expect(JSON.stringify(list)).not.toContain(C.code);
    R.post({ op: 'adminReg', token: R.admin, open: false }); expect(R.post({ op: 'signup', id: 'NEWP0001', name: 'New', password: 'player-pass-1', email: 'n@example.com', label: 'x' })).toMatchObject({ ok: false }); const s = R.post({ op: 'signup', id: 'NEWP0001', name: 'New', password: 'player-pass-1', email: 'n@example.com', label: 'x', invite: C.code }); expect(s).toMatchObject({ ok: true, cup: true });
    const N = R.gate(s.token), j = sendArena(N, { a: 'join', code: C.code }); await sleep(5_000); expect((await j).r).toMatchObject({ ok: true }); expect(N.live).not.toBeNull();
    const o1 = F.send({ a: 'order', o: { inst: FUT, side: 1, lots: 2, type: 'MKT' } }); await sleep(5_000); const o2 = F.send({ a: 'exitAll' }); await sleep(3_000); expect([await o1, await o2]).toMatchObject([{ ok: true }, { ok: true }]); const e = sendArena(C.M, { a: 'end' }, { c: C.id }); await sleep(500); expect((await e).r).toMatchObject({ ok: true }); await sleep(15_000); expect(F.view.st).toBe('ended');
    const past = askArena(C.A, { past: true }); await sleep(1_600); expect(((await past) as any).past).toMatchObject([{ id: C.id, name: 'Live Cup', players: 3, mine: true }]); const rec = askArena(C.A, { open: C.id }); await sleep(1_600); const x = ((await rec) as any).record; expect(x.results).toHaveLength(3); expect(x.accounts).toHaveLength(1); expect(x.accounts[0].closed.length).toBeGreaterThan(0); expect(JSON.stringify(x)).not.toContain('"seed"');
    expect(R.g.sheet('_live')).toBeTruthy(); const log = R.post({ op: 'adminActivity', token: R.admin, limit: 50 }).items.map((i: any) => i.event); expect(log).toEqual(expect.arrayContaining(['Live server: connected', 'Competition: created', 'Competition: joined or asked to join', 'Competition: ended'])); expect([...R.store.keys()].filter(k => k.startsWith('out/'))).toEqual([]); F.stop();
  }, 60_000);
  it('Google does not answer for a while: the market goes on, and the results arrive later, also when nobody is connected any more', async () => {
    const R = await rig(), C = await cup(R), F = await C.open(C.A, C.uid); await sleep(12_000); R.net.google = false; const e = sendArena(C.M, { a: 'end' }, { c: C.id }); await sleep(500); expect((await e).r!.ok).toBe(true); await sleep(30_000); expect(R.store.has(`out/arena/${C.id}/end`)).toBe(true); F.stop(); C.A.live!.close(); C.M.live!.close(); await sleep(60_000); expect(R.running).toBe(false); R.net.google = true; await sleep(3600_000); expect(R.store.has(`out/arena/${C.id}/end`)).toBe(false); expect(R.post({ op: 'ar', token: C.A.token, open: C.id }).record).toMatchObject({ name: 'Live Cup' });
  }, 60_000);
  it('an account that the Master switched off leaves at once; and every hour a safe copy goes to the spreadsheet', async () => {
    const R = await rig(), C = await cup(R), F = await C.open(C.A, C.uid), P = await C.open(C.M, 'admin'); const row = () => (R.g.grid as any)?._live ?? null; void row; await sleep(3_700_000); const names = R.g.sheet('_live')!.getRange(1, 1, R.g.sheet('_live')!.getLastRow(), 1).getValues().map((x: unknown[]) => x[0]); expect(names).toContain('arena/live');
    R.post({ op: 'adminDisable', token: R.admin, uid: C.uid, disabled: true }); void (C.M.live as LiveLink).ask({ off: C.uid }); await sleep(200); expect([...(R.hall as any).seats.values()].flatMap((s: any) => (s.w ? [s.w.uid] : []))).toEqual(['admin']); await sleep(30_000); expect(F.status).toBe('error'); P.stop();
  }, 60_000);
});
