// The server is updated while a competition runs: the file that is live now makes the market and the accounts, then the new file goes on with them.
// Run:  OLD=/tmp/gate4/Code.gs npx vitest run -c lab/vitest.config.ts upgrade
import { expect, it } from 'vitest';
import { loadGatekeeper } from '../tests/gasMock';
import { ArenaFeed } from '../src/core/arena/ArenaFeed';
import { ArenaHost } from '../src/core/arena/host';
import { GatewayError, type Gateway } from '../src/core/storage/Gateway';

/* eslint-disable @typescript-eslint/no-explicit-any */
const OLD = process.env.OLD ?? '/tmp/gate4/Code.gs', NEW = new URL('../server/Code.gs', import.meta.url).pathname, FUT = { type: 'FUT' };
for (const seed of [1, 2, 3, 4, 5, 6]) for (const lost of [false, true]) it(`seed ${seed}${lost ? ', the quick copy is gone' : ''}`, async () => {
  (globalThis as any).document ??= { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } };
  const g = loadGatekeeper([], OLD, 900 + seed), admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; g.post({ op: 'adminReg', token: admin, open: true });
  const LOOK = { G: -2, ver: -1, fn: 0, bn: -1, cid: 0 }, ar = (t: string, m?: any, cur?: any) => g.post({ op: 'ar', token: t, ...(m ? { m } : {}), ...(cur ? { cur } : {}) }), reg = (id: string, name: string) => g.post({ op: 'signup', id, name, password: 'player-pass-1', email: id.toLowerCase() + '@example.com', label: 'x' }).token as string;
  ar(admin, { a: 'create', name: 'December Cup', speed: 1, days: seed % 2 ? 0 : 5, go: true }); const code = ar(admin, null, LOOK).view.master.code as string, T = ['RAHU1234', 'NEHA5678', 'OMKA9012'].map((id, i) => reg(id, ['Rahul', 'Neha', 'Omkar'][i])); T.forEach(t => ar(t, { a: 'join', code })); const uid = (t: string) => g.post({ op: 'whoami', token: t }).uid as string;
  ar(admin, { a: 'assign', uid: uid(T[1]), role: 'hedge' }); ar(admin, { a: 'assign', uid: uid(T[2]), role: 'maker' }); const go = (n: number, ms = 3000) => { for (let i = 0; i < n; i++) { g.clock.t += ms; ar(T[i % 3], null, LOOK); } }; go(100);
  const state = () => { const p = JSON.parse(g.cache.get('ar:p')!); let o = ''; for (let i = 0; i < p.n; i++) o += g.cache.get(`ar:${p.at}:${i}`)!.slice(p.tag.length); return JSON.parse(o).s; }, S = () => state().E.last, ok = (r: any) => { expect(r.r.ok, r.r.msg).toBe(true); };
  const K = () => Math.round(S() / 50) * 50, exp = new ArenaHost(state()).P.expiries()[0].d; ok(ar(T[0], { a: 'order', o: { inst: FUT, side: 1, lots: 1, type: 'MKT', tgt: S() + 400, sl: S() - 400 } })); ok(ar(T[0], { a: 'order', o: { inst: { type: 'PE', K: K(), exp }, side: 1, lots: 4, type: 'MKT', ulTP: S() - 300, ulSL: S() + 300 } })); ok(ar(T[0], { a: 'order', o: { inst: { type: 'CE', K: K() + 100, exp }, side: 1, lots: 3, type: 'LMT', px: 20 } }));
  ok(ar(T[1], { a: 'order', o: { inst: FUT, side: -1, lots: 8, type: 'MKT' } })); ok(ar(T[1], { a: 'tool', t: 'program', side: -1, lots: 60, mins: 25 })); ok(ar(T[2], { a: 'tool', t: 'quotes', gap: 2, size: 5, levels: 2, max: 40 })); go(60 + seed * 7); g.clock.t += seed * 311; if (seed === 6) { ok(ar(admin, { a: 'pause' })); g.clock.t += 90_000; }
  const b4 = state(), money = (s: any) => { const h = new ArenaHost(s); return { leak: Math.round(h.leak() * 100) / 100, accts: Object.fromEntries(Object.values(s.accts).map((A: any) => [A.name, { pos: Object.fromEntries(Object.entries(A.pos).map(([k, p]: any) => [k, [p.q, p.avg]])), orders: A.orders.map((o: any) => [o.type, o.lots, o.px ?? o.trig ?? o.lvl]), real: A.real, ch: A.ch, tool: A.tool }])) }; }, was = money(b4); expect(was.leak).toBe(0);
  // ---- the update
  g.update(NEW); if (lost) g.cache.clear(); g.clock.t += 700; const first = ar(T[0], null, LOOK); expect(first.view.can).toBe(6); if (seed === 6 && lost) ok(ar(admin, { a: 'pause' }).r.ok ? { r: { ok: true } } : ar(admin, { a: 'conf', ask: true })); const af = state(), now = money(af); expect(now.leak).toBe(0); expect(Object.keys(now.accts)).toEqual(Object.keys(was.accts)); if (!lost) expect(now.accts.Rahul).toEqual(was.accts.Rahul); expect(Math.abs(af.E.last - b4.E.last)).toBeLessThan(lost ? 60 : 25); expect(g.post({ op: 'status' }).version).toBe(5);
  if (seed === 6) { expect(first.view.st).toBe('paused'); ok(ar(admin, { a: 'resume' })); }
  // ---- the new screens on it, and an hour more
  const gate = (token: string) => ({ call: async (op: string, body: any = {}) => { const r = g.post({ op, token, ...body }); if (!r.ok) throw new GatewayError(r.code ?? 'x', r.error ?? 'x'); return r; } }) as unknown as Gateway, F = await Promise.all(T.map((t, i) => ArenaFeed.open(gate(t), 'dev' + i, uid(t)))); expect(F[0]!.src.canExitPart).toBe(true); expect(F[0]!.src.positionsDetailed().length).toBeGreaterThan(0);
  go(200); for (const f of F) await f!.poll(); const pos = F[0]!.src.positionsDetailed().find(p => p.type === 'FUT'); if (pos) { const r = await F[0]!.src.setExits('FUT', { tp: { v: pos.ltp + 250 }, sl: { v: pos.ltp - 250 } }); expect(r.ok, r.message ?? '').toBe(true); expect((await F[0]!.src.exitLots('FUT')).ok).toBe(true); expect(F[0]!.src.positionsDetailed().some(p => p.type === 'FUT')).toBe(false); }
  const big = await F[1]!.src.placeRemote({ instrument: { type: 'FUT' }, side: 1, lots: 120, type: 'MKT' }); expect(big.ok, big.message ?? '').toBe(true); go(1000); const end = money(state()); expect(Math.abs(end.leak)).toBeLessThan(0.02);
}, 120_000);
