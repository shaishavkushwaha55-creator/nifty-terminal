// A RealHub with a pretend Zerodha, a pretend Upstox and a store in memory, for the tests of the real market (0.57.0). Its clock is the tests' own (vi.useFakeTimers).
import { vi } from 'vitest';
import { FakeExchange, FakeKite, FakeUpstox } from './fakeBroker';
import { RealHub, lockPath } from '../src/core/real/RealHub';
import type { BrokerLink, Shown, Socket } from '../src/core/broker/BrokerLink';
import { BrokerError } from '../src/core/broker/BrokerLink';
import { istTime } from '../src/core/broker/types';
import { SERVERS } from '../src/live/brokers';
import type { Store } from '../src/core/storage/Store';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const T = (s: string) => istTime(s + ':00'), TOKEN = 'x'.repeat(10) + '.' + Buffer.from(JSON.stringify({ exp: 1_830_000_000, sub: 'U1' })).toString('base64url') + '.' + 'y'.repeat(10);
export class Memory { m = new Map<string, any>(); async get(p: string) { return this.m.get(p) ?? null; } async put(p: string, e: any) { this.m.set(p, e); } async remove(p: string) { this.m.delete(p); } async list(p: string) { return [...this.m.keys()].filter(k => k.startsWith(p)); } }
/** store: the documents of another screen of the same person; me: the name of this one; run: the clock goes on from where it is */
export function rig(at: string, o: { zerodha?: boolean; upstox?: boolean; key?: boolean; store?: Memory; me?: string; run?: boolean } = { zerodha: true, key: true }) {
  if (!o.run) vi.setSystemTime(T(at)); const now = () => Date.now(), X = new FakeExchange(now), K = new FakeKite(X), U = new FakeUpstox(X, TOKEN), S = { up: true, mute: false, said: [] as string[], sockets: [] as (Socket & { want: Set<any>; b: string; open: boolean })[], box: new Map<string, string>() }; K.token = 'tok'; const until: Record<string, number | undefined> = {};
  const day = Math.floor((now() + 19_800_000) / 86_400_000) * 86_400_000 - 19_800_000 + 30 * 3600_000; if (o.zerodha) until.zerodha = day; if (o.upstox) until.upstox = now() + 3e10;
  const look = (): Shown[] => ['zerodha', 'upstox'].map(id => ({ id, ...(id in until ? { at: 1, ...(until[id] ? { until: until[id] } : {}) } : {}) }));
  const link = { now, skew: 0, forget() { /* nothing */ }, back: () => null,
    say: async (op: string, body: any = {}) => { S.said.push(op); if (!S.up) throw new BrokerError('offline', 'The live server does not answer at the moment.'); if (op === 'over' || op === 'logout') until[body.b] = undefined; if (op === 'forget') delete until[body.b]; if (op === 'keys') until[body.b] = body.b === 'upstox' ? now() + 3e10 : undefined; if (op === 'finish') until[body.b] = day; return { brokers: look() }; },
    pipe: (b: 'zerodha' | 'upstox') => ({ now, ask: async (w: string, q: any = {}) => {
      const c = SERVERS[b].ask({ key: K.key, secret: K.secret, token: TOKEN }, { t: b === 'zerodha' ? 'tok' : TOKEN, x: 0, u: '', n: '' }, w, q); if (!c) throw new Error('no such question: ' + w); if (!S.up) throw new BrokerError('offline', 'The live server does not answer at the moment.'); const u = new URL(c.url); return b === 'zerodha' ? K.rest(u.pathname, u.searchParams, c.headers.Authorization) : U.rest(u.pathname, u.searchParams, c.headers.Authorization);
    }, dial: async () => { const s: any = { b, want: new Set(), open: false, binaryType: '', readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, close() { this.open = false; }, send(d: any) { const m = JSON.parse(typeof d === 'string' ? d : Buffer.from(d).toString()); if (b === 'zerodha') { if (m.a === 'subscribe') m.v.forEach((t: number) => this.want.add(t)); if (m.a === 'unsubscribe') m.v.forEach((t: number) => this.want.delete(t)); } else for (const k of m.data.instrumentKeys) if (m.method === 'sub') this.want.add(k); else this.want.delete(k); } }; S.sockets.push(s); if (!S.up) throw new BrokerError('offline', ''); setTimeout(() => { if (S.up && !S.mute) { s.open = true; s.onopen?.(); } }, 20); return s; } }) } as unknown as BrokerLink;
  const store = o.store ?? new Memory(); if (o.key) store.m.set(lockPath, { schema: 'broker-lock', version: 1, savedAt: '', app: '', data: { k: 'k'.repeat(43) } });
  const hub = new RealHub({ call: async () => { throw new Error('not here'); } }, undefined, link, { get: k => S.box.get(k) ?? null, set: (k, v) => { if (v == null) S.box.delete(k); else S.box.set(k, v); } }, o.me ?? 'pc'); hub.attach(store as unknown as Store);
  const feed = setInterval(() => { for (const s of S.sockets) if (s.open && s.want.size) s.onmessage?.({ data: s.b === 'zerodha' ? K.packets([...s.want]) : U.feed([...s.want]).buffer }); else if (s.open && s.b === 'zerodha') s.onmessage?.({ data: new ArrayBuffer(1) }); }, 500);
  return { X, K, U, S, hub, store, until, stop: () => { clearInterval(feed); hub.end(); }, go: (ms: number) => vi.advanceTimersByTimeAsync(ms), cut: () => { for (const s of S.sockets) { s.open = false; s.onclose?.(); } } };
}
