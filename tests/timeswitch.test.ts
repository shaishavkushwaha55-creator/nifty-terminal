// Forward time or Real time, changed while a competition runs (0.48.0, server version 12): the market never jumps while players hold positions, it opens and closes when the real one does, and it can be
// taken back at any moment. And a market in Forward time that goes on while nobody is connected.
import { beforeAll, describe, expect, it } from 'vitest';
import { ArenaFeed, resting } from '../src/core/arena/ArenaFeed';
import { Keeper, type Disk } from '../src/core/arena/keeper';
import { utcOf } from '../src/core/time';
import { GatewayError, type Gateway } from '../src/core/storage/Gateway';
import { loadGatekeeper } from './gasMock';
import { FUT, boss, buy, cup, nas, who } from './arenaCup';
import type { Who } from '../src/core/arena/host';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => { (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
const IST = (day: string, h: number, m = 0) => utcOf('Asia/Kolkata', ...(day.split('-').map(Number) as [number, number, number]), h * 60 + m), NY = (day: string, h: number, m = 0) => utcOf('America/New_York', ...(day.split('-').map(Number) as [number, number, number]), h * 60 + m);
/** The test's clock stands at a real moment. */
const at = (c: ReturnType<typeof cup>, t: number) => { c.h.s.clock.at += t - c.now; if (c.h.s.clock.until != null) c.h.s.clock.until += t - c.now; c.now = t; return c; };
const to = (c: ReturnType<typeof cup>, t: number) => { c.now = t; while (c.h.tick(t)); }, eq = (c: ReturnType<typeof cup>, n = 1) => c.h.money(c.A(n)).equity, news = (c: ReturnType<typeof cup>) => c.h.s.feed.at(-1)!.text, time = (c: ReturnType<typeof cup>, x: 'own' | 'real') => c.ask(boss, { a: 'conf', hours: x });
/** A competition in the middle of its first market day, at a real moment; somebody holds futures and a call. */
const held = (t: number, x = {}) => { const c = at(cup(3, { breakMs: 0, ...x }), t); c.join(1); expect(c.ask(who(1), buy(FUT, 1)).ok).toBe(true); expect(c.ask(who(1), buy({ type: 'CE', K: 24000, exp: c.h.P.expiries()[0].d }, 2)).ok).toBe(true); return c; };

describe('from Forward time to Real time', () => {
  it('in the middle of a market day: the day goes on to its close, also faster; then the market waits for the next real opening and nothing moves', () => {
    const c = held(IST('2026-12-23', 20)); expect(c.h.time).toBe('own'); expect(time(c, 'real')).toEqual({ ok: true, msg: 'Real time: this market day goes on to its close, then it follows the real NIFTY market.' }); expect(c.h.time).toBe('then'); expect(news(c)).toBe('The Master chose Real time: when this market day is over, the market opens and closes with the real NIFTY market.');
    const was = c.h.step; c.go(200); expect(c.h.step).toBe(was + 200); expect(c.h.open).toBe(true); expect(c.h.hello(boss)).toMatchObject({ then: 'real' }); expect(c.h.hello(boss)).not.toHaveProperty('hours'); expect(c.ask(boss, { a: 'speed', x: 10 }).ok).toBe(true); expect(c.ask(boss, { a: 'pause' }).ok).toBe(true); expect(c.ask(boss, { a: 'resume' }).ok).toBe(true);
    c.go(7500 - c.h.step); expect(c.h.s.days).toHaveLength(1); expect(c.h.time).toBe('real'); expect(c.h.open).toBe(false); expect(c.h.s.clock).toMatchObject({ speed: 1, until: IST('2026-12-24', 9, 15) }); expect(c.h.hello(boss)).toMatchObject({ hours: 'real', until: IST('2026-12-24', 9, 15) }); expect(c.h.hello(boss)).not.toHaveProperty('then');
    const e = eq(c), n = c.h.step; to(c, IST('2026-12-24', 9, 14)); expect(c.h.step).toBe(n); expect(eq(c)).toBe(e); expect(c.ask(who(1), { a: 'exitAll' }).msg).toMatch(/^The market is closed/); expect(c.ask(boss, { a: 'pause' }).ok).toBe(false); expect(c.ask(boss, { a: 'speed', x: 5 }).ok).toBe(false);
    to(c, IST('2026-12-24', 9, 16)); expect(c.h.step).toBe(n + 20); expect(c.h.P.stamp()).toBe('23 Dec 09:15'); expect(c.h.open).toBe(true); to(c, IST('2026-12-24', 15, 30)); expect(c.h.s.days).toHaveLength(2); expect(c.h.s.clock.until).toBe(IST('2026-12-28', 9, 15)); expect(Math.abs(c.h.leak())).toBeLessThan(1);      // Christmas and a weekend; the chart's own dates go on
  }, 30_000);
  it('between two days, or closed by the Master between two days: it waits at once; a real session that is running is left out, so nobody\'s position jumps', () => {
    for (const close of [false, true]) {
      const c = held(IST('2026-12-23', 5), { breakMs: 60_000 }); c.go(7500 - c.h.step); expect(c.h.s.clock.until).not.toBeNull(); at(c, IST('2026-12-23', 11)); if (close) expect(c.ask(boss, { a: 'pause' }).ok).toBe(true);
      const e = eq(c), n = c.h.step; expect(time(c, 'real')).toEqual({ ok: true, msg: 'Real time: it opens with the real NIFTY market on 24 Dec at 09:15 (Kolkata time).' }); expect(news(c)).toBe('The Master chose Real time: the market opens and closes with the real NIFTY market, next on 24 Dec at 09:15 (Kolkata time).'); expect(c.h.s.st).toBe('live'); expect(c.h.time).toBe('real');
      to(c, IST('2026-12-23', 18)); expect(c.h.step).toBe(n); expect(eq(c)).toBe(e); to(c, IST('2026-12-24', 10, 15)); expect(c.h.step).toBe(n + 1200);
    }
  }, 30_000);
  it('while the Master keeps it closed in the middle of a day: that day goes on when he opens it', () => {
    const c = held(IST('2026-12-23', 11)), n = c.h.step; c.ask(boss, { a: 'pause' }); expect(time(c, 'real').ok).toBe(true); expect([c.h.s.st, c.h.time]).toEqual(['paused', 'then']); to(c, IST('2026-12-24', 11)); expect(c.h.step).toBe(n); expect(c.ask(boss, { a: 'resume' }).ok).toBe(true); c.go(100); expect(c.h.step).toBe(n + 100); expect(c.h.time).toBe('then');
  });
  it('NAS100: New York\'s hours, its short day and holidays', () => {
    const c = at(nas(2, { breakMs: 0 }), NY('2026-12-24', 8)); expect(time(c, 'real').ok).toBe(true); c.ask(boss, { a: 'speed', x: 10 }); c.go(7800 - c.h.step); expect(c.h.s.clock.until).toBe(NY('2026-12-24', 9, 30)); to(c, NY('2026-12-24', 13)); expect(c.h.s.days).toHaveLength(2); expect(c.h.s.clock.until).toBe(NY('2026-12-28', 9, 30));
    expect(time(c, 'own').ok).toBe(true); expect(time(c, 'real').msg).toMatch(/^Real time: this market day goes on|^Real time: it opens with the real NAS100 market on 28 Dec at 09:30 \(New York time\)\.$/);
  }, 30_000);
});

describe('back to Forward time', () => {
  it('while the real market is closed: it opens at once, or after a minute when a break is wanted', () => {
    for (const breakMs of [0, 60_000]) {
      const c = held(IST('2026-12-23', 20), { breakMs }); time(c, 'real'); c.go(7500 - c.h.step); expect(c.h.open).toBe(false); at(c, c.now); c.now += 3_600_000; const n = c.h.step; expect(time(c, 'own')).toEqual({ ok: true, msg: 'Forward time: the market stays open.' }); expect(news(c)).toBe(`The Master chose Forward time: the market stays open, and the next market day follows ${breakMs ? 'one minute after the close' : 'at once'}.`);
      c.now += breakMs; c.go(40); expect(c.h.step).toBe(n + 40); expect(c.h.open).toBe(true); expect(c.h.time).toBe('own'); c.go(7500 - 40); expect(c.h.s.days).toHaveLength(2); if (!breakMs) { c.go(10); expect(c.h.open).toBe(true); }
    }
  }, 30_000);
  it('in the middle of a real session: the day goes on from where it is; before the close: the choice is taken back', () => {
    const c = held(IST('2026-12-23', 20)); time(c, 'real'); expect(time(c, 'own').ok).toBe(true); expect([c.h.time, c.h.s.clock.own]).toEqual(['own', undefined]); time(c, 'real'); c.go(7500 - c.h.step); to(c, IST('2026-12-24', 12)); const n = c.h.step, e = eq(c); expect(time(c, 'own').ok).toBe(true); expect([c.h.step, eq(c)]).toEqual([n, e]); c.go(10); expect(c.h.step).toBe(n + 10); expect(c.ask(boss, { a: 'speed', x: 5 }).ok).toBe(true); expect(c.ask(boss, { a: 'pause' }).ok).toBe(true);
  }, 30_000);
  it('a break that is switched off does not open a market that waits for the real one; one request can carry several settings', () => {
    const c = held(IST('2026-12-23', 20), { breakMs: 60_000 }); expect(c.ask(boss, { a: 'conf', hours: 'real', timer: false, alone: true }).ok).toBe(true); expect([c.h.time, c.h.s.conf.breakMs, c.h.s.conf.alone]).toEqual(['then', 0, true]); c.go(7500 - c.h.step); const u = c.h.s.clock.until; expect(u).toBe(IST('2026-12-24', 9, 15)); c.ask(boss, { a: 'conf', timer: true }); c.ask(boss, { a: 'conf', timer: false }); expect(c.h.s.clock.until).toBe(u); expect(c.h.open).toBe(false);
  }, 30_000);
  it('only the Master; the same choice twice changes nothing; before the start it only sets how it will begin', () => {
    const c = held(IST('2026-12-23', 11)), f = c.h.s.fn; expect(c.ask(who(1), { a: 'conf', hours: 'real' }).ok).toBe(false); expect(c.h.time).toBe('own'); expect(time(c, 'own')).toEqual({ ok: true, msg: 'Saved.' }); expect(c.h.s.fn).toBe(f); time(c, 'real'); const g = c.h.s.fn; expect(time(c, 'real')).toEqual({ ok: true, msg: 'Saved.' }); expect(c.h.s.fn).toBe(g);
    const s = server(), ask = (m: any) => s.ask(boss, { m }); s.S.t = IST('2026-12-23', 18); ask({ a: 'create', name: 'Later' }); expect(ask({ a: 'conf', hours: 'real' }).r).toEqual({ ok: true, msg: 'Real time: once you open it, it follows the real NIFTY market.' }); expect(ask({ a: 'start' }).r).toEqual({ ok: true, msg: 'It follows the real NIFTY market. It opens on 24 Dec at 09:15 (Kolkata time).' });
  });
});

describe('a market that goes on while nobody is connected', () => {
  it('waits after a quarter of an hour as before; when the Master wants it, it goes on, for five market days at most', () => {
    for (const alone of [false, true]) {
      const s = server(), t0 = s.S.t; const id = s.ask(boss, { m: { a: 'create', name: 'Night', go: true, timer: false, speed: 1, ...(alone ? { alone: true } : {}) } }).hello.id; s.ask(boss, { c: id, cur: ALL }); s.S.t = t0 + 8 * 3_600_000; let v = s.ask(boss, { c: id, cur: ALL }).view; for (let i = 0; i < 3; i++) { s.S.t += 2500; v = s.ask(boss, { c: id, cur: ALL }).view; }
      const hours = v.G * 3 / 3600; if (alone) { expect(hours).toBeGreaterThan(7.99); expect(hours).toBeLessThan(8.01); } else { expect(hours).toBeGreaterThan(0.24); expect(hours).toBeLessThan(0.26); }
      if (alone) { s.S.t += 20 * 86_400_000; for (let i = 0; i < 6; i++) { s.S.t += 2500; v = s.ask(boss, { c: id, cur: ALL }).view; } expect(v.G * 3 / 3600).toBeGreaterThan(8 + 5 * 6.25); expect(v.G * 3 / 3600).toBeLessThan(8.6 + 5 * 6.25); expect(JSON.stringify(v.feed)).toMatch(/The market waited \d+ hours: nobody was connected\./); }
    }
  }, 60_000);
  it('it can be switched while it runs, and everybody is told', () => { const c = held(IST('2026-12-23', 11)); expect(c.ask(boss, { a: 'conf', alone: true }).ok).toBe(true); expect(news(c)).toBe('From now on the market also goes on while nobody is connected, for up to 5 market days.'); expect(c.h.view(boss, { ...ALL }, c.now)).toMatchObject({ hours: 'own', master: { alone: true, hours: 'own' } }); c.ask(boss, { a: 'conf', alone: false }); expect(c.h.s.conf).not.toHaveProperty('alone'); expect(news(c)).toMatch(/waits again/); });
});

const ALL = { G: -1, ver: -1, fn: 0, bn: -1, cid: 0, mk: 2 as const };
function server() {
  let r = 77, n = 0; const log = new Map<string, string>(), cache = new Map<string, string>(), rows = new Map<string, string>(), S = { t: Date.UTC(2026, 11, 22, 15) };
  const disk: Disk = { now: () => S.t, random: () => (r = (r * 1664525 + 1013904223) >>> 0), id: () => 'id' + (1000 + n++), cacheGet: k => cache.get(k) ?? null, cachePut: (k, v) => void cache.set(k, v), cacheAll: ks => Object.fromEntries(ks.map(k => [k, cache.get(k)])), cachePutAll: o => { for (const k in o) cache.set(k, o[k]); }, rowGet: p => rows.get(p) ?? null, rowPut: (p, j) => void rows.set(p, j), logGet: a => log.get(a) ?? null, logPut: (a, v) => { if (v == null) log.delete(a); else log.set(a, v); }, turn: (_w, f) => f() };
  return { S, cache, rows, ask: (w: Who, q: any): any => new Keeper(disk).serve(w, q) };
}
describe('on the server and on the screens', () => {
  it('Google forgets everything between two requests: the time stays as it was set, and the door says it to somebody outside', () => {
    const s = server(), stranger: Who = { uid: 'pz', name: 'S', lid: 'ZZZZ0000', admin: false }; s.S.t = IST('2026-12-23', 11); const id = s.ask(boss, { m: { a: 'create', name: 'Cup', go: true, timer: false, speed: 10 } }).hello.id, look = (w = boss) => { s.S.t += 2500; s.cache.clear(); return s.ask(w, { c: id, cur: w === boss ? ALL : undefined }); };
    look(); expect(s.ask(boss, { c: id, m: { a: 'conf', hours: 'real' } }).r.ok).toBe(true); expect(look().view).toMatchObject({ hours: 'then', speed: 10 }); expect(look(stranger).hello).toMatchObject({ then: 'real' }); let v; for (let i = 0; i < 1000 && (v = look().view).hours !== 'real'; i++); expect(v).toMatchObject({ hours: 'real', speed: 1, until: IST('2026-12-24', 9, 15) }); expect(look(stranger).hello).toMatchObject({ hours: 'real', until: IST('2026-12-24', 9, 15) });
    s.ask(boss, { c: id, m: { a: 'conf', hours: 'own' } }); const g = look().view; expect(g).toMatchObject({ hours: 'own', until: null }); expect(look(stranger).hello).not.toHaveProperty('hours'); expect(look().view.G).toBeGreaterThan(g.G - 1);
  }, 60_000);
  it('every screen that is open shows the change with its next look; the sign says closed also while the real market is open', async () => {
    const g = loadGatekeeper(); g.clock.t = IST('2026-12-23', 11); const admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; g.post({ op: 'adminReg', token: admin, open: true }); const gate = (token: string) => ({ call: async (op: string, body: any = {}) => { const r = g.post({ op, token, ...body }); if (!r.ok) throw new GatewayError(r.code, r.code); return r; } }) as unknown as Gateway;
    const a = g.post({ op: 'signup', id: 'RAHU1234', name: 'Rahul', password: 'player-pass-1', email: 'r@example.com', label: 'x' }).token as string; g.post({ op: 'ar', token: admin, m: { a: 'create', name: 'Cup', go: true, timer: true, speed: 10, myRole: 'retail' } }); const M = (await ArenaFeed.open(gate(admin), 'd1', 'admin'))!; g.post({ op: 'ar', token: a, m: { a: 'join', code: M.master!.code } }); const P = (await ArenaFeed.open(gate(a), 'd2', g.post({ op: 'whoami', token: a }).uid as string))!; expect([M.time, P.time, M.real]).toEqual(['own', 'own', false]);
    const said: string[] = []; P.onNews = t => said.push(t); expect(await M.send({ a: 'conf', hours: 'real' })).toEqual({ ok: true, msg: 'Real time: this market day goes on to its close, then it follows the real NIFTY market.' }); expect(M.time).toBe('then'); g.clock.t += 2500; await P.poll(); expect(P.time).toBe('then'); expect(said.at(-1)).toMatch(/^The Master chose Real time/); expect(P.label()).toMatchObject({ state: 'live' });
    for (let i = 0; i < 1000 && P.time !== 'real'; i++) { g.clock.t += 5000; await P.poll(); await M.poll(); } expect(g.clock.t).toBeLessThan(IST('2026-12-23', 12)); expect(P.label().text).toBe('MARKET CLOSED · opens Thu 24 Dec, 09:15'); expect(P.closedText).toBe('The NIFTY market is closed. It opens Thu 24 Dec, 09:15 (Kolkata time).'); expect(resting(P.hello!, g.clock.t)).toBe(true); expect(resting(P.hello!, IST('2026-12-24', 9, 16))).toBe(false); expect(resting(P.hello!, IST('2026-12-24', 16))).toBe(true);
    expect(await M.send({ a: 'conf', hours: 'own' })).toMatchObject({ ok: true }); g.clock.t += 2500; await P.poll(); expect(P.time).toBe('own'); expect(P.label().text).toMatch(/^CLOSED · Wed 23 Dec, 09:15 · in 0:5\d$|^CLOSED · .* · in 0:5\d$/); g.clock.t += 62_000; await P.poll(); expect(P.label()).toMatchObject({ state: 'live', text: 'LIVE' }); expect(await M.send({ a: 'conf', timer: false, alone: true })).toMatchObject({ ok: true }); expect(M.master).toMatchObject({ timer: false, alone: true, hours: 'own' });
  }, 60_000);
  it('the activity log is written when the others can go on', () => {
    const g = loadGatekeeper(), seen: boolean[] = []; const admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; g.hooks.write = tab => { if (tab === '_activity') seen.push(g.lock.held); }; for (let i = 0; i < 3; i++) expect(g.post({ op: 'login', id: 'OWNR0001', password: 'owner-pass-123', label: 'Phone ' + i }).ok).toBe(true); g.post({ op: 'logout', token: admin }); const now = g.post({ op: 'login', id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token;
    const rows = g.post({ op: 'adminActivity', token: now, limit: 20 }).items as { event: string }[]; expect(rows.slice(0, 5).map(x => x.event)).toEqual(['Signed in', 'Signed out', 'Signed in', 'Signed in', 'Signed in']); expect(seen.filter(Boolean)).toEqual([]);
  });
});
