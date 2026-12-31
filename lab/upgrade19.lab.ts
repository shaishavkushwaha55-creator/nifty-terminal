// The gatekeeper goes from version 18 to 19 while competitions run (31 Dec 2026). The same evening twice: once the old file goes on, once the new one takes over in the middle, while the market is days behind.
// Everything that the server keeps has to be the same afterwards, letter by letter: prices, candles, positions, orders, money, news.
// Run:  OLD=/tmp/gate18/Code.gs npx vitest run -c lab/vitest.config.ts upgrade19
import { beforeAll, expect, it, vi } from 'vitest';
import { loadGatekeeper } from '../tests/gasMock';
import { ArenaFeed } from '../src/core/arena/ArenaFeed';
import { ArenaHost } from '../src/core/arena/host';
import { GatewayError, type Gateway } from '../src/core/storage/Gateway';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => { (globalThis as any).document ??= { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
const OLD = process.env.OLD ?? '/tmp/gate18/Code.gs', NEW = new URL('../server/Code.gs', import.meta.url).pathname, FUT = { type: 'FUT' }, LOOK = { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 5 };
function evening(seed: number, market: string | undefined, swap: 'no' | 'yes' | 'lost') {
  const g = loadGatekeeper([], OLD, 900 + seed), admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; g.post({ op: 'adminReg', token: admin, open: true });
  const ar = (t: string, m?: any, cur?: any) => g.post({ op: 'ar', token: t, ...(m ? { m } : {}), ...(cur ? { cur } : {}) }), reg = (id: string, name: string) => g.post({ op: 'signup', id, name, password: 'player-pass-1', email: id.toLowerCase() + '@example.com', label: 'x' }).token as string, ok = (r: any) => { expect(r.r.ok, r.r.msg).toBe(true); };
  ok(ar(admin, { a: 'create', name: 'New Year Cup', speed: 10, days: 0, go: true, timer: false, alone: true, myRole: 'lab', ...(market ? { market } : {}) })); const code = ar(admin, null, LOOK).view.master.code as string, T = ['RAHU1234', 'NEHA5678', 'OMKA9012'].map((id, i) => reg(id, ['Rahul', 'Neha', 'Omkar'][i])); T.forEach(t => ar(t, { a: 'join', code })); const uid = (t: string) => g.post({ op: 'whoami', token: t }).uid as string;
  ar(admin, { a: 'assign', uid: uid(T[1]), role: 'hedge' }); ar(admin, { a: 'assign', uid: uid(T[2]), role: 'maker' }); const go = (n: number, ms = 2500) => { for (let i = 0; i < n; i++) { g.clock.t += ms; ar(T[i % 3], null, LOOK); } }; go(100 + seed * 13);
  const state = () => { const p = JSON.parse(g.cache.get('ar:p')!); let o = ''; for (let i = 0; i < p.n; i++) o += g.cache.get(`ar:${p.at}:${i}`)!.slice(p.tag.length); return JSON.parse(o); }, S = () => state().s.E.last as number, far = market ? 180 : 300, K = Math.round(S() / 50) * 50, exp = market ? null : new ArenaHost(state().s).P.expiries()[0].d;
  ok(ar(T[0], { a: 'order', o: { inst: FUT, side: 1, lots: 1, type: 'MKT', tgt: S() + far * 40, sl: S() - far * 40 } })); if (exp != null) { ok(ar(T[0], { a: 'order', o: { inst: { type: 'PE', K, exp }, side: 1, lots: 4, type: 'MKT', ulTP: S() - 900, ulSL: S() + 900 } })); ok(ar(T[0], { a: 'order', o: { inst: { type: 'CE', K: K + 100, exp }, side: 1, lots: 3, type: 'LMT', px: 20 } })); }
  ok(ar(T[1], { a: 'order', o: { inst: FUT, side: -1, lots: 8, type: 'MKT' } })); ok(ar(T[1], { a: 'adv', k: 'ice', side: 1, lots: 40, show: 5, px: S() - far })); ok(ar(T[2], { a: 'tool', t: 'quotes', gap: 2, size: 5, levels: 2, max: 40 })); go(60 + seed * 7);
  // hours in which everybody is somewhere else with the terminal open: the time counts (version 18), and nobody works it out
  for (let i = 0; i < 12 * (4 + seed); i++) { g.clock.t += 300_000; ar(T[i % 3]); ar(admin); } const b4 = JSON.stringify(state());
  // ---- the update, in the middle of it
  if (swap !== 'no') { g.update(NEW); if (swap === 'lost') g.cache.clear(); expect(g.post({ op: 'status' }).version).toBe(19); if (swap === 'yes') expect(JSON.stringify(state())).toBe(b4); }
  g.clock.t += 700; for (let i = 0; i < 40; i++) { g.clock.t += 5_000; ar(T[i % 3], null, LOOK); } ok(ar(T[0], { a: 'order', o: { inst: FUT, side: 1, lots: 1, type: 'MKT' } })); go(30); return { g, T, admin, ar, uid, state, go, ok };
}
for (const seed of [1, 2, 3]) for (const market of [undefined, 'nas100']) for (const swap of ['yes', 'lost'] as const) it(`${market ?? 'nifty'}, evening ${seed}${swap === 'lost' ? ', and the quick copy is gone in that moment' : ''}`, async () => {
  const a = evening(seed, market, 'no'), b = evening(seed, market, swap), A = a.state(), B = b.state(); expect(B.s.E.step).toBe(A.s.E.step); expect(B.s.days.length).toBeGreaterThan(5); expect(B.s.days).toEqual(A.s.days); expect(B.s.accts).toEqual(A.s.accts); expect(B).toEqual(A); expect(Math.abs(new ArenaHost(B.s).leak())).toBeLessThan(0.02);
  // ---- the new screen on it, over the end of a day, beside one of 0.66.2 (it does not say that it can take single days)
  const gate = (token: string, old = false) => ({ call: async (op: string, body: any = {}) => { if (old && body.cur) { body = { ...body, cur: { ...body.cur } }; delete body.cur.join; } const r = b.g.post({ op, token, ...body }); if (!r.ok) throw new GatewayError(r.code ?? 'x', r.error ?? 'x'); return r; }, cups: [] }) as unknown as Gateway;
  const N = (await ArenaFeed.open(gate(b.T[0]), 'dev1', b.uid(b.T[0])))!, O = (await ArenaFeed.open(gate(b.T[1], true), 'dev2', b.uid(b.T[1])))!, D = N.src.mk.DAY * 20, d0 = Math.floor(N.src.steps / D); for (const f of [N, O]) f.onRebuild = vi.fn(); expect(N.src.positionsDetailed().length).toBeGreaterThan(0);
  for (let i = 0; i < 1400 && Math.floor(N.src.steps / D) < d0 + 1; i++) { b.g.clock.t += 2_500; for (const f of [N, O]) { await f.poll(); if (!f.catching) (f as any).playAll(); } } for (let i = 0; i < 6; i++) { b.g.clock.t += 2_500; for (const f of [N, O]) { await f.poll(); if (!f.catching) (f as any).playAll(); } } expect(Math.floor(N.src.steps / D)).toBe(d0 + 1);
  const all = (f: ArenaFeed) => f.src.mk.M.slice(0, -2).filter((x: any) => x.g >= f.src.mk.LIVE0 * f.src.mk.DAY).map((x: any) => [x.g, x.o, x.h, x.l, x.c, x.v]), n = Math.min(all(N).length, all(O).length); expect(all(N).slice(0, n)).toEqual(all(O).slice(0, n)); for (const f of [N, O]) { expect(f.onRebuild).not.toHaveBeenCalled(); expect(f.label().text).toBe('LIVE'); }
  expect((await N.src.placeRemote({ instrument: { type: 'FUT' }, side: -1, lots: 1, type: 'MKT' })).ok).toBe(true); expect(Math.abs(new ArenaHost(b.state().s).leak())).toBeLessThan(0.02);
}, 240_000);
