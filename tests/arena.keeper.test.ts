// A competition on a server that forgets everything between two requests (0.30.0): Google's cache may vanish at any time, requests may come
// twice. The market, every account and every answer must be the same as on a server that never forgets.
import { describe, expect, it } from 'vitest';
import { Keeper, type Disk } from '../src/core/arena/keeper';
import { ArenaHost, type Who } from '../src/core/arena/host';

/* eslint-disable @typescript-eslint/no-explicit-any */
function server(seed = 99) {
  let r = seed, log: string | null = null, idn = 0; const rnd = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; };
  const cache = new Map<string, string>(), rows = new Map<string, string>(), S = { t: Date.UTC(2026, 11, 22, 15), free: true, writes: 0 };
  const disk: Disk = {
    now: () => S.t, random: () => Math.floor(rnd() * 4294967296), id: () => 'id' + (1000 + idn++), cacheGet: k => cache.get(k) ?? null,
    cachePut: (k, v) => { if (Buffer.byteLength(v) > 100_000) throw new Error('cache value too large ' + k); cache.set(k, v); }, cacheAll: ks => Object.fromEntries(ks.map(k => [k, cache.get(k)])), cachePutAll: o => { for (const k in o) disk.cachePut(k, o[k]); },
    rowGet: p => rows.get(p) ?? null, rowPut: (p, j) => { S.writes++; rows.set(p, j); }, logGet: () => log, logPut: v => { if (v && v.length > 9000) throw new Error('log too long ' + v.length); log = v; }, turn: (_w, f) => (S.free ? f() : null)
  };
  return { S, cache, rows, rnd, getLog: () => log, ask: (w: Who, q: any): any => new Keeper(disk).serve(w, q) };
}
const boss: Who = { uid: 'admin', name: 'Boss', lid: 'SHAI0412', admin: true }, U: Who[] = ['a', 'b', 'c'].map((x, i) => ({ uid: 'p' + x, name: 'Player ' + x, lid: 'ABCD000' + i, admin: false })), stranger: Who = { uid: 'pz', name: 'Stranger', lid: 'ZZZZ0000', admin: false };

/** A screen that has nothing yet. */
const ALL = { G: -1, ver: -1, fn: 0, bn: -1, cid: 0, mk: 2 };
describe('a competition on a forgetful server', () => {
  it('who may do what before and after it is created; the secret seed never leaves the server', () => {
    const s = server(); expect(s.ask(stranger, {})).toEqual({ ok: true, r: undefined, hello: null }); expect(s.ask(U[0], { m: { a: 'join' } }).r).toEqual({ ok: false, msg: 'There is no competition now.' }); expect(s.ask(U[0], { m: { a: 'create', name: 'Mine' } }).r.ok).toBe(false);
    for (const bad of [{ name: 'x' }, { name: 'Cup', price: 5 }, { name: 'Cup', speed: 3 }, { name: 'Cup', days: 999 }, { name: 'Cup', caps: { retail: 5 } }]) expect(s.ask(boss, { m: { a: 'create', ...bad } }).r.ok).toBe(false);
    const c = s.ask(boss, { m: { a: 'create', name: 'December Cup', price: 24100, speed: 5, days: 2, myRole: 'lab', go: true, caps: { retail: 1e6 } } }); expect(c.r).toEqual({ ok: true, msg: 'December Cup is running.' }); expect(c.hello).toMatchObject({ name: 'December Cup', st: 'live', players: 1, speed: 5, days: 2, me: { role: 'lab' } });
    expect(s.ask(boss, { m: { a: 'create', name: 'Another' } }).r.msg).toMatch(/still live. End it first/);
    const saved = JSON.parse(s.rows.get('arena/state')!).s.conf; expect(s.ask(stranger, {}).hello).toMatchObject({ name: 'December Cup', me: null }); expect(s.ask(stranger, { cur: ALL }).view).toBeNull();
    const j = s.ask(U[0], { m: { a: 'join', code: saved.code.toLowerCase() } }); expect(j.r.ok).toBe(true); expect(j.r.msg).toContain('₹10,00,000'); expect(s.ask(U[1], { m: { a: 'join', role: 'hedge' } }).hello).toMatchObject({ me: null, asked: 'hedge' }); expect(s.ask(boss, {}).hello.asks).toBe(1);
    s.S.t += 60_000; const all = JSON.stringify([s.ask(U[0], { cur: ALL }), s.ask(boss, { cur: ALL }), s.ask(stranger, { cur: ALL }), s.ask(boss, { past: true })]); expect(all).not.toContain(String(saved.seed)); expect(all).toContain(String(saved.hseed)); expect(JSON.stringify(s.ask(U[0], { cur: ALL }))).not.toContain(saved.code);      // the code is the Master's to give
  });

  it('forgetting at random moments and requests that come twice: the same market and the same accounts as a server that never forgets', () => {
    const s = server(7); s.ask(boss, { m: { a: 'create', name: 'December Cup', price: 24100, speed: 5, days: 1, go: true } }); const code = JSON.parse(s.rows.get('arena/state')!).s.conf.code;
    s.ask(U[0], { m: { a: 'join', code } }); s.ask(U[1], { m: { a: 'join', role: 'hedge' } }); s.ask(U[2], { m: { a: 'join', role: 'maker' } }); s.ask(boss, { m: { a: 'approve', uid: 'pb', role: 'hedge' } }); s.ask(boss, { m: { a: 'approve', uid: 'pc', role: 'maker', cap: 5e7 } });
    const st = JSON.parse(s.rows.get('arena/state')!), twin = new ArenaHost(st.s); for (const e of JSON.parse(s.getLog() ?? '[]')) if (e.q > st.seq) twin.req(e.w, e.m, e.t);
    const cur: any = {}; let n = 0, lost = 0, twice = 0, ended = false;
    const both = (w: Who, m: any) => { m.rid = 'r' + n++; const a = s.ask(w, { m, cur: cur[w.uid] ?? ALL }), b = twin.req(w, m, s.S.t); expect(a.r).toEqual(b); if (s.rnd() < 0.25) { twice++; expect(s.ask(w, { m }).r).toEqual(a.r); twin.req(w, m, s.S.t); } };
    both(U[2], { a: 'tool', t: 'quotes', gap: 3, size: 10, levels: 2, max: 100 });
    for (let i = 0; i < 9000 && !ended; i++) {
      s.S.t += 700; const w = [boss, ...U][i % 4], a = s.ask(w, { cur: cur[w.uid] ?? ALL }); if (a.view) { const c = cur[w.uid]; cur[w.uid] = a.view.again ? undefined : { G: a.view.G, ver: a.view.acct?.ver ?? c?.ver ?? -1, fn: a.view.feed?.at(-1)?.n ?? c?.fn ?? 0, bn: a.view.bn ?? c?.bn ?? -1, cid: 1, mk: 2 }; ended = a.view.st === 'ended'; }
      if (s.rnd() < 0.04 && !ended) { const S = twin.E.d.last, p = U[i % 3], x = s.rnd(); if (x < 0.6) both(p, { a: 'order', o: { inst: s.rnd() < 0.5 ? { type: 'FUT' } : { type: s.rnd() < 0.5 ? 'CE' : 'PE', K: Math.round(S / 50) * 50, exp: twin.P.expiries()[0].d }, side: s.rnd() < 0.6 ? 1 : -1, lots: 1 + Math.floor(s.rnd() * 12), type: 'MKT' } }); else both(p, x < 0.8 ? { a: 'exitAll' } : { a: 'adv', k: s.rnd() < 0.5 ? 'twap' : 'vwap', side: s.rnd() < 0.5 ? 1 : -1, lots: 40, mins: 12 }); }
      if (s.rnd() < 0.01) { s.cache.clear(); lost++; } if (s.rnd() < 0.002) { both(boss, { a: 'pause' }); s.S.t += 5000; both(boss, { a: 'resume' }); }
    }
    expect(ended).toBe(true); expect(lost).toBeGreaterThan(20); expect(twice).toBeGreaterThan(10); twin.tick(s.S.t); const h = JSON.parse(s.rows.get('arena/state')!).s, t = twin.dump() as any;
    for (const d of [h, t]) for (const A of Object.values(d.accts) as any[]) A.closed = A.closed.slice(0, 30); for (const k of Object.keys(t)) expect(JSON.stringify(h[k]), k).toBe(JSON.stringify(t[k])); expect(twin.leak()).toBeCloseTo(0, 4);
    // what stays: the ranking for everybody who played, own trades for a player, everybody's for the Master
    const past = s.ask(U[0], { past: true }).past; expect(past).toHaveLength(1); expect(past[0]).toMatchObject({ name: 'December Cup', mine: true, players: 3 }); expect(s.ask(stranger, { past: true }).past).toEqual([]); const rec = s.ask(U[0], { open: past[0].id }).record; expect(rec.accounts.map((a: any) => a.uid)).toEqual(['pa']); expect(rec.results).toHaveLength(3); expect(s.ask(boss, { open: past[0].id }).record.accounts).toHaveLength(3); expect(s.ask(stranger, { open: past[0].id }).record).toBeNull();
    expect(s.ask(boss, { m: { a: 'create', name: 'Second Cup' } }).r.ok).toBe(true);
  }, 60_000);

  it('nobody connected for 15 minutes: the market waits, and says so', () => {
    const s = server(3); s.ask(boss, { m: { a: 'create', name: 'Night Cup', go: true, myRole: 'retail' } }); s.S.t += 30_000; const g = s.ask(boss, { cur: ALL }).view.G; s.S.t += 5 * 3_600_000; const v = s.ask(boss, { cur: ALL }).view; expect(v.G - g).toBeLessThanOrEqual(15 * 20 + 2); expect(v.G).toBeGreaterThan(g); expect(v.feed.at(-1).text).toMatch(/^The market waited 5 hours: nobody was connected\.$/); s.S.t += 6000; expect(s.ask(boss, { cur: ALL }).view.G - v.G).toBeLessThanOrEqual(3);
  });

  it('while another request holds the market: screens still get the last picture, an order is not lost silently', () => {
    const s = server(4); s.ask(boss, { m: { a: 'create', name: 'Busy Cup', go: true, myRole: 'retail' } }); s.S.t += 9000; s.ask(boss, { cur: ALL }); s.S.t += 9000; s.S.free = false; expect(s.ask(boss, { cur: ALL }).view.G).toBeGreaterThan(0); const o = s.ask(boss, { m: { a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' } }, cur: ALL }); expect(o.r).toEqual({ ok: false, msg: 'The market is busy at the moment. Nothing was sent; try again.' });
  });
});
