// The owner's broker and the real market that comes from it (0.57.0), against a pretend Zerodha and Upstox: opening, live prices, a broken line, the end of a session, the free plan,
// and his own trades on the chart and in the Journal.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeExchange, FakeKite, FakeUpstox } from './fakeBroker';
import { RealHub, lockPath } from '../src/core/real/RealHub';
import type { BrokerLink, Shown, Socket } from '../src/core/broker/BrokerLink';
import { BrokerError } from '../src/core/broker/BrokerLink';
import { istTime } from '../src/core/broker/types';
import { SERVERS } from '../src/live/brokers';
import { exportAll, importAll } from '../src/core/storage/docs';
import type { Store } from '../src/core/storage/Store';

/* eslint-disable @typescript-eslint/no-explicit-any */
const T = (s: string) => istTime(s + ':00'), TOKEN = 'x'.repeat(10) + '.' + Buffer.from(JSON.stringify({ exp: 1_830_000_000, sub: 'U1' })).toString('base64url') + '.' + 'y'.repeat(10);
class Memory { m = new Map<string, any>(); async get(p: string) { return this.m.get(p) ?? null; } async put(p: string, e: any) { this.m.set(p, e); } async remove(p: string) { this.m.delete(p); } async list(p: string) { return [...this.m.keys()].filter(k => k.startsWith(p)); } }
function rig(at: string, o: { zerodha?: boolean; upstox?: boolean; key?: boolean } = { zerodha: true, key: true }) {
  vi.setSystemTime(T(at)); const now = () => Date.now(), X = new FakeExchange(now), K = new FakeKite(X), U = new FakeUpstox(X, TOKEN), S = { up: true, mute: false, said: [] as string[], sockets: [] as (Socket & { want: Set<any>; b: string; open: boolean })[], box: new Map<string, string>() }; K.token = 'tok'; const until: Record<string, number | undefined> = {};
  const day = Math.floor((now() + 19_800_000) / 86_400_000) * 86_400_000 - 19_800_000 + 30 * 3600_000; if (o.zerodha) until.zerodha = day; if (o.upstox) until.upstox = now() + 3e10;
  const look = (): Shown[] => ['zerodha', 'upstox'].map(id => ({ id, ...(id in until ? { at: 1, ...(until[id] ? { until: until[id] } : {}) } : {}) }));
  const link = { now, skew: 0, forget() { /* nothing */ }, back: () => null,
    say: async (op: string, body: any = {}) => { S.said.push(op); if (!S.up) throw new BrokerError('offline', 'The live server does not answer at the moment.'); if (op === 'over' || op === 'logout') until[body.b] = undefined; if (op === 'forget') delete until[body.b]; if (op === 'keys') until[body.b] = body.b === 'upstox' ? now() + 3e10 : undefined; if (op === 'finish') until[body.b] = day; return { brokers: look() }; },
    pipe: (b: 'zerodha' | 'upstox') => ({ now, ask: async (w: string, q: any = {}) => {
      const c = SERVERS[b].ask({ key: K.key, secret: K.secret, token: TOKEN }, { t: b === 'zerodha' ? 'tok' : TOKEN, x: 0, u: '', n: '' }, w, q); if (!c) throw new Error('no such question: ' + w); if (!S.up) throw new BrokerError('offline', 'The live server does not answer at the moment.'); const u = new URL(c.url); return b === 'zerodha' ? K.rest(u.pathname, u.searchParams, c.headers.Authorization) : U.rest(u.pathname, u.searchParams, c.headers.Authorization);
    }, dial: async () => { const s: any = { b, want: new Set(), open: false, binaryType: '', readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, close() { this.open = false; }, send(d: any) { const m = JSON.parse(typeof d === 'string' ? d : Buffer.from(d).toString()); if (b === 'zerodha') { if (m.a === 'subscribe') m.v.forEach((t: number) => this.want.add(t)); if (m.a === 'unsubscribe') m.v.forEach((t: number) => this.want.delete(t)); } else for (const k of m.data.instrumentKeys) if (m.method === 'sub') this.want.add(k); else this.want.delete(k); } }; S.sockets.push(s); if (!S.up) throw new BrokerError('offline', ''); setTimeout(() => { if (S.up && !S.mute) { s.open = true; s.onopen?.(); } }, 20); return s; } }) } as unknown as BrokerLink;
  const store = new Memory(); if (o.key) store.m.set(lockPath, { schema: 'broker-lock', version: 1, savedAt: '', app: '', data: { k: 'k'.repeat(43) } });
  const hub = new RealHub({ call: async () => { throw new Error('not here'); } }, undefined, link, { get: k => S.box.get(k) ?? null, set: (k, v) => { if (v == null) S.box.delete(k); else S.box.set(k, v); } }); hub.attach(store as unknown as Store);
  const feed = setInterval(() => { for (const s of S.sockets) if (s.open && s.want.size) s.onmessage?.({ data: s.b === 'zerodha' ? K.packets([...s.want]) : U.feed([...s.want]) }); else if (s.open && s.b === 'zerodha') s.onmessage?.({ data: new ArrayBuffer(1) }); }, 500);
  return { X, K, U, S, hub, store, until, stop: () => { clearInterval(feed); hub.end(); }, go: (ms: number) => vi.advanceTimersByTimeAsync(ms), cut: () => { for (const s of S.sockets) { s.open = false; s.onclose?.(); } } };
}
let R: ReturnType<typeof rig> | null = null; beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { R?.stop(); R = null; vi.useRealTimers(); });

describe('opening', () => {
  it('days since 2015, minutes, the chain and live prices; then the months before', async () => {
    R = rig('2026-12-24 10:30'); const { hub, X, go, K } = R; void hub.start(); expect(hub.phase).toBe('ask'); for (let i = 0; i < 40 && hub.phase !== 'on'; i++) await go(100); expect(hub.phase).toBe('on'); const src = hub.src!, mk = src.rk, first = mk.bars(1).n; expect(first).toBeLessThan(42 * 375); await go(8_000); expect(mk.days[0].getFullYear()).toBe(2015); expect(mk.spot()).toBeCloseTo(X.spot(), -1);
    expect(hub.line).toBe(true); expect(src.phase()).toBe('open'); const ch = mk.chain(mk.expiries()[0].d, 5); expect(ch.rows).toHaveLength(11); for (const r of ch.rows) { expect((r.ce as any).made).toBeUndefined(); expect((r.pe as any).oi).toBeGreaterThan(0); }
    expect(mk.bars(1).n).toBeGreaterThan(230 * 375); expect(mk.vixAt(mk.dayIndex('2026-12-17')!)).toBe(X.vix('2026-12-17')); expect(mk.M.every((b, i) => !i || b.g > mk.M[i - 1].g)).toBe(true); expect(mk.M[mk.M.length - 30].v).toBeGreaterThan(0); expect(K.asked.filter(a => a.includes('/historical/')).length).toBeLessThan(16);
  });
  it('the list of contracts is asked for once a day', async () => {
    R = rig('2026-12-24 10:30'); const { hub, go, K } = R, lists = () => K.asked.filter(a => a === '/instruments/NFO').length; void hub.start(); await go(6_000); expect(lists()).toBe(1); void hub.start(); await go(6_000); expect(hub.phase).toBe('on'); expect(lists()).toBe(1); expect(hub.src!.rk.expiries().length).toBeGreaterThan(3);
    vi.setSystemTime(T('2026-12-28 09:00')); await go(3_000); expect(hub.phase).toBe('login'); expect(lists()).toBe(1);      // Monday, nine in the morning: his session has ended, so nothing is asked
    R.until.zerodha = T('2026-12-29 06:00'); void hub.start(); await go(6_000); expect(hub.phase).toBe('on'); expect(lists()).toBe(2); expect(hub.src!.phase()).toBe('pre'); await go(1);
  });
  it('without a broker, without a login, and without a live server', async () => {
    R = rig('2026-12-24 10:30', {}); void R.hub.start(); await R.go(100); expect(R.hub.phase).toBe('keys'); R.until.zerodha = undefined; void R.hub.start(); await R.go(100); expect(R.hub.phase).toBe('login');
    R.S.up = false; void R.hub.start(); await R.go(100); expect(R.hub.phase).toBe('stop'); expect(R.hub.text).toMatch(/does not answer/); R.S.up = true; void R.hub.start(); await R.go(100); expect(R.hub.phase).toBe('login');
  });
});

describe('the key in Google Drive', () => {
  it('is made once, and every device of his uses the same one', async () => {
    R = rig('2026-12-24 10:30', {}); const a = await (R.hub as any).lock(); expect(a).toMatch(/^[\w-]{43}$/); expect(R.store.m.get(lockPath).data.k).toBe(a); const b = new RealHub({ call: async () => { throw new Error('no'); } }, undefined, {} as BrokerLink); b.attach(R.store as unknown as Store); expect(await (b as any).lock()).toBe(a);
    expect(b.applyRemote('something/else', { k: 'x' })).toBe(false); expect(b.applyRemote(lockPath, { k: 'z'.repeat(43) })).toBe(true); expect(await (b as any).lock()).toBe('z'.repeat(43));
  });
  it('never goes into a backup file', async () => { R = rig('2026-12-24 10:30'); await R.store.put('settings/main', { schema: 's', version: 1, savedAt: '', app: '', data: {} }); const f = await exportAll(R.store as unknown as Store); expect(Object.keys(f.docs)).toEqual(['settings/main']); await importAll(R.store as unknown as Store, { ...f, docs: { [lockPath]: { schema: 'broker-lock', version: 1, savedAt: '', app: '', data: { k: 'other' } } } }); expect(R.store.m.get(lockPath).data.k).toBe('k'.repeat(43)); });
});

describe('live prices', () => {
  it('make the candle in progress, and the broker’s own candle takes its place', async () => {
    R = rig('2026-12-24 10:30'); const { hub, X, go } = R; void hub.start(); await go(6_000); const mk = hub.src!.rk; let i = mk.bars(1).n - 1; const g = mk.M[i].g; await go(70_000); expect(mk.S.cursor).toBeGreaterThan(g); i = mk.idxOfG(g); const [o, h, l, c] = X.minute('2026-12-24', g % mk.DAY); expect(mk.M[i]).toMatchObject({ o, h, l, c, hist: true }); expect(hub.lag!).toBeLessThan(1_600);
  });
  it('a broken line comes back by itself', async () => {
    R = rig('2026-12-24 10:30'); const { hub, X, go, K, S } = R; void hub.start(); await go(8_000); expect(hub.line).toBe(true); S.up = false; R.cut(); await go(500); expect(hub.line).toBe(false); S.up = true; const s0 = S.sockets.length; S.sockets.forEach(s => { s.open = false; }); K.asked.length = 0;
    await go(5_000); expect(hub.line).toBe(true); expect(S.sockets.length).toBeGreaterThan(s0); expect(hub.src!.rk.spot()).toBeCloseTo(X.spot(), 0);
  });
  it('a line that never opens is given up after 15 seconds, and prices are asked for meanwhile', async () => {
    R = rig('2026-12-24 10:30'); const { hub, go, S, K, X } = R; S.mute = true; void hub.start(); await go(5_000); expect(hub.phase).toBe('on'); expect(hub.line).toBe(false); expect(hub.slow).toBe(false); expect(S.sockets).toHaveLength(1); await go(3_000); expect(hub.slow).toBe(true); K.asked.length = 0; await go(6_000); expect(hub.src!.rk.spot()).toBeCloseTo(X.spot(), -1);
    S.mute = false; await go(6_000); expect(S.sockets.length).toBeGreaterThan(1); expect(hub.line).toBe(true); expect(hub.slow).toBe(false);
  });
  it('without a line it asks every three seconds: three screens together stay within what a broker allows', async () => {
    R = rig('2026-12-24 10:30'); const { hub, go, S, K } = R; S.mute = true; void hub.start(); await go(10_000); K.asked.length = 0; await go(60_000); const n = K.asked.filter(a => a === '/quote').length; expect(n).toBeGreaterThanOrEqual(18); expect(n).toBeLessThanOrEqual(20);
  });
  it('the session ends: he is told to log in, and after that it goes on', async () => {
    R = rig('2026-12-24 10:30'); const { hub, go, K } = R; void hub.start(); await go(6_000); K.token = 'another'; await go(65_000); expect(hub.phase).toBe('login'); expect(hub.text).toMatch(/ended the session/); expect(hub.src).not.toBeNull(); K.token = 'tok'; expect(await hub.finish('zerodha')).toBe(true); await go(6_000); expect(hub.phase).toBe('on'); expect(hub.line).toBe(true);
  });
  it('after the close nothing is asked but his account now and then', async () => {
    R = rig('2026-12-24 21:00'); const { hub, go, K } = R; void hub.start(); await go(30_000); expect(hub.phase).toBe('on'); expect(hub.src!.phase()).toBe('closed'); expect(hub.src!.session().nextOpen).toBe('Mon 28 Dec 09:15'); K.asked.length = 0; await go(300_000); expect(K.asked.filter(a => a !== '/trades' && a !== '/portfolio/positions' && a !== '/user/margins')).toEqual([]);
  });
});

describe('his own trades', () => {
  const trade = (r: ReturnType<typeof rig>, name: string, side: 1 | -1, qty: number, px: number, at: string) => r.K.trades.push({ id: String(5_000 + r.K.trades.length), name, side, qty, px, at: T(at) });
  it('a position stands on the chart, in lots, from its first fill', async () => {
    R = rig('2026-12-24 10:30'); const { hub, go, X } = R, c = X.contracts.find(x => x.kind === 'CE' && x.exp === '2026-12-29' && x.K === Math.round(X.to / 50) * 50)!; trade(R, c.name, 1, 130, 120, '2026-12-24 10:05'); void hub.start(); await go(7_000);
    const p = Object.values(hub.src!.rk.A.pos) as any[]; expect(p).toHaveLength(1); expect(p[0]).toMatchObject({ q: 130, avg: 120 }); expect(p[0].inst).toMatchObject({ type: 'CE', K: c.K }); expect(p[0].g0 % hub.src!.rk.DAY).toBe(50); expect(hub.money).toBe(184_250.75); expect(hub.src!.getBalance().available).toBe(184_251);
    trade(R, c.name, -1, 130, 140, '2026-12-24 10:30'); await go(65_000); expect(Object.values(hub.src!.rk.A.pos).filter((x: any) => x.q)).toHaveLength(0); expect(hub.fills).toHaveLength(2);
  });
  it('the free plan has no prices: his trades are read all the same, and Upstox can give the prices', async () => {
    R = rig('2026-12-24 10:30'); const { hub, go, X, K } = R; K.plan = 'personal'; const c = X.contracts.find(x => x.kind === 'PE' && x.exp === '2026-12-29' && x.K === Math.round(X.to / 50) * 50)!, w = X.contracts.find(x => x.kind === 'CE' && x.exp === '2027-01-05' && x.K === c.K)!; trade(R, c.name, 1, 65, 90, '2026-12-24 09:40'); trade(R, w.name, 1, 65, 200, '2026-12-24 09:50');
    void hub.start(); await go(4_000); expect(hub.phase).toBe('trades'); expect(hub.fills).toHaveLength(2); expect(hub.positions).toHaveLength(2); expect(hub.money).toBe(184_250.75); expect(K.asked).not.toContain('/instruments/NFO'); expect(hub.src).toBeNull();
    void hub.save('upstox', { token: TOKEN }); await go(6_000); expect(hub.phase).toBe('on'); expect(hub.who).toBe('upstox'); await go(3_000); expect(hub.src!.rk.vixAt(hub.src!.rk.dayIndex('2026-12-17')!)).toBe(X.vix('2026-12-17')); const p = Object.values(hub.src!.rk.A.pos) as any[]; expect(p.map(x => [x.inst.type, x.inst.K, hub.src!.rk.keys[x.inst.exp]]).sort()).toEqual([['CE', c.K, '2027-01-05'], ['PE', c.K, '2026-12-29']]);
    K.token = 'another'; await go(130_000); expect(hub.phase).toBe('on'); expect(hub.brokers.find(b => b.id === 'zerodha')!.until).toBeUndefined();      // Zerodha's session has ended, the prices go on
  });
  it('a token that Upstox does not take: he is told so in plain words, and his trades from Zerodha go on', async () => {
    R = rig('2026-12-24 10:30', { key: true }); (R.U as any).token = 'another'; void R.hub.start(); await R.go(100); expect(R.hub.phase).toBe('keys'); void R.hub.save('upstox', { token: TOKEN }); await R.go(3_000); expect(R.hub.phase).toBe('login'); expect(R.hub.text).toBe('Upstox does not take this token. Make a new one there and type it in.'); expect(R.hub.can).toBe(false); R.stop();
    R = rig('2026-12-24 10:30'); const { hub, go, X, K, U } = R; K.plan = 'personal'; (U as any).token = 'another'; trade(R, X.contracts[10].name, 1, 65, 50, '2026-12-24 09:40'); void hub.start(); await go(4_000); expect(hub.phase).toBe('trades'); expect(hub.text).toBe(''); void hub.save('upstox', { token: TOKEN }); await go(3_000); expect(hub.phase).toBe('trades'); expect(hub.text).toMatch(/^Upstox does not take this token/); expect(hub.fills).toHaveLength(1);
    (U as any).token = TOKEN; void hub.save('upstox', { token: TOKEN }); await go(6_000); expect(hub.phase).toBe('on'); expect(hub.who).toBe('upstox'); expect(hub.text).not.toMatch(/token/);
  });
  it('quietly, when MAARG opens: no question without a broker; his trades are read with one; the market waits until somebody needs it', async () => {
    R = rig('2026-12-24 10:30', {}); await R.hub.peek(); expect(R.S.said).toEqual([]); expect(R.hub.phase).toBe('off'); R.stop();
    R = rig('2026-12-24 16:30'); const { hub, go, K, X } = R; trade(R, X.contracts[10].name, 1, 65, 50, '2026-12-24 11:00'); await hub.peek(); await go(1_000); expect(hub.phase).toBe('idle'); expect(hub.can).toBe(true); expect(hub.fills).toHaveLength(1); expect(K.asked.some(a => a.includes('/historical/') || a === '/quote')).toBe(false); void hub.start(); await go(6_000); expect(hub.phase).toBe('on');
  });
});
