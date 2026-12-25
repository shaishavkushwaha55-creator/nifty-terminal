// Order flow and the heatmap's data (0.36.0): what was bought and sold at each price, what stood in the book, on the server and on a player's screen.
import { makeMarket } from '../src/core/sim/market';
import { describe, expect, it } from 'vitest';
import { loadGatekeeper } from './gasMock';
import { FUT, boss, cup, who } from './arenaCup';
import { BOT_CAPITAL } from '../src/core/arena/rules';
import { ArenaEngine } from '../src/core/arena/engine';
import { ArenaFeed } from '../src/core/arena/ArenaFeed';
import { FLOW_MINUTES, openFoot, openHeat, packFoot, packHeat } from '../src/core/arena/flow';
import { GatewayError, type Gateway } from '../src/core/storage/Gateway';

/* eslint-disable @typescript-eslint/no-explicit-any */
(globalThis as any).document ??= { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } };
const sum = (f: any) => Object.values(f).reduce((a: number, r: any) => a + r[0] + r[1], 0) as number;

describe('the texts', () => {
  it('a footprint and a book come back as they were', () => {
    let s = 7; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 300; i++) { const f: any = {}, p = 20000 + Math.floor(r() * 9000); for (let k = 0; k < 1 + r() * 60; k++) if (r() < 0.7) { const b = Math.floor(r() * 2000), q = Math.floor(r() * 2000); if (b || q) f[p + k] = [b, q]; } expect(openFoot(packFoot(f))).toEqual(f); const h = { lo: p, q: Array.from({ length: 81 }, () => Math.floor(r() * 1296)) }; expect(openHeat(packHeat(h))).toEqual(h); }
    expect(packFoot({})).toBe(''); expect(openFoot('')).toEqual({}); expect(openHeat('')).toBeNull();
  });
});

describe('the market', () => {
  it('every lot of a minute is in its footprint, on the side that crossed the spread, inside the candle', () => {
    const E = new ArenaEngine({ seed: 5, price: 24000, caps: BOT_CAPITAL, lot: 65 }); let up = 0;
    for (let i = 0; i < 400; i++) { let v = 0; for (let k = 0; k < 20; k++) v += E.step().v; const f = openFoot(E.d.fpo), c = E.d.cs[E.d.cs.length - 1], p = Object.keys(f).map(Number); expect(sum(f)).toBe(v); expect(c[4]).toBe(v); expect(Math.min(...p)).toBeGreaterThanOrEqual(c[2]); expect(Math.max(...p)).toBeLessThanOrEqual(c[1]); up += Object.values(f).reduce((a, r) => a + r[0], 0) / v; } expect(up / 400).toBeGreaterThan(0.4); expect(up / 400).toBeLessThan(0.6);
    for (let k = 0; k < 7; k++) E.step(); const a = E.bestAsk()!, had = E.d.fp[a]?.[0] ?? 0; E.market('@x', 1, 3); expect(E.d.fp[a][0]).toBe(had + 3); const b = E.bestBid()!, had2 = E.d.fp[b]?.[1] ?? 0; E.market('@x', -1, 2); expect(E.d.fp[b][1]).toBe(had2 + 2);
  });
  it('the book of a minute: the bots\' ladder, a player\'s waiting order, and of an iceberg only the part that shows', () => {
    const c = cup(61); c.join(1, 'hedge'); c.join(2, 'big'); c.join(3); c.go(40 - (c.h.step % 20)); const S = c.h.E.d.last; expect((c.ask(who(1), { a: 'adv', k: 'ice', side: 1, lots: 500, show: 50, px: S - 22 }) as any).ok).toBe(true); expect((c.ask(who(2), { a: 'order', o: { inst: FUT, side: -1, lots: 77, type: 'LMT', px: S + 24 } }) as any).ok).toBe(true);
    const base = c.h.E.bookAt(S - 22, 1)[0], up = c.h.E.bookAt(S + 24, 1)[0]; c.go(20); const T = c.h.s.today!, h = openHeat(T.heat![T.bars.length - 1])!; expect(h.q).toHaveLength(81); if (c.h.E.ordersOf('@u1').length && c.h.E.d.last > S - 20) { const at = h.q[S - 22 - h.lo]; expect(at).toBeGreaterThan(0); expect(at).toBeLessThan(base + 150); } expect(up).toBeGreaterThanOrEqual(0);
    const seen = JSON.stringify(c.h.view(who(3), { G: -1, ver: -1, fn: 0, bn: -1, F: -1, mk: 5 }, c.now)); expect(seen).not.toMatch(/iceberg|"ice"/i); const v: any = c.h.view(who(3), { G: -1, ver: -1, fn: 0, bn: -1, F: -1, mk: 5 }, c.now); expect(Array.from(openHeat(v.flow.book)!.q).reduce((a, x) => a + x, 0)).toBe(c.h.E.bookAt(c.h.E.d.last - 40, 81).reduce((a, x) => a + x, 0));
  });
  it('only the last four hours are kept; whoever does not ask for it gets none', () => {
    const c = cup(62); c.join(1); c.go(20 * (FLOW_MINUTES + 30)); const T = c.h.s.today!; expect(T.flow!.length).toBe(T.bars.length); expect(T.flow!.filter(Boolean).length).toBeLessThanOrEqual(FLOW_MINUTES); expect(T.flow![T.flow!.length - 1]).not.toBe(''); expect((c.h.view(who(1), { G: -1, ver: -1, fn: 0, bn: -1, mk: 5 }, c.now) as any).flow).toBeUndefined(); const v: any = c.h.view(who(1), { G: -1, ver: -1, fn: 0, bn: -1, F: -1, mk: 5 }, c.now); expect(v.flow.f.length).toBe(FLOW_MINUTES); expect((c.h.view(who(1), { G: -1, ver: -1, fn: 0, bn: -1, F: v.flow.from + v.flow.f.length, mk: 5 }, c.now) as any).flow.f).toEqual([]);
  });
});

describe('roles stay hidden', () => {
  it('no other player ever learns a role or a capital before the end: not from the ranking, the news, the announcements; the Master sees all; the end shows it', () => {
    const c = cup(63); c.join(1); c.join(2, 'hedge'); c.join(3, 'vol'); c.join(4, 'lab'); c.ask(who(3), { a: 'tool', t: 'vol', level: 'active' }); c.ask(who(4), { a: 'tool', t: 'lab', ctl: { fomo: 1.5 } }); c.ask(who(2), { a: 'order', o: { inst: FUT, side: 1, lots: 40, type: 'MKT' } }); c.go(60); c.ask(boss, { a: 'assign', uid: 'u1', role: 'maker' }); c.ask(boss, { a: 'assign', uid: 'u1', role: 'retail' }); c.go(5);
    for (const F of [undefined, -1]) { const v: any = c.h.view(who(1), { G: -1, ver: -1, fn: 0, bn: -1, mk: 5, ...(F ? { F } : {}) }, c.now), t = JSON.stringify([v.board.filter((r: any) => r.uid !== 'u1'), v.feed]); expect(t).not.toMatch(/Hedge Fund|Volatility Manager|Market Lab Controller|Market Maker|"hedge"|"vol"|"lab"|250000000|25000\d\d\d\d/); expect(t).not.toMatch(/Player 3: |Player 4 \(/); expect(v.board).toHaveLength(4); expect(v.board.find((r: any) => r.uid === 'u1')).toMatchObject({ role: 'retail', group: 'retail', rank: 1 }); expect(v.board.map((r: any) => r.place)).toEqual([1, 2, 3, 4]); expect(v.feed.some((f: any) => /^Background volatility goes to active at 09:/.test(f.text))).toBe(true); expect(v.feed.every((f: any) => f.text && f.full === undefined)).toBe(true); }
    const m: any = c.h.view(boss, { G: -2, ver: -1, fn: 0, bn: -1, mk: 5 }, c.now); expect(m.board.find((r: any) => r.uid === 'u2').role).toBe('hedge'); expect(JSON.stringify(m.feed)).toMatch(/Player 3: background volatility.*Player 1 is now a Market Maker/); c.ask(boss, { a: 'end' }); const e: any = c.h.view(who(1), { G: -1, ver: -1, fn: 0, bn: -1, F: -1, mk: 5 }, c.now); expect(e.board.find((r: any) => r.uid === 'u2').role).toBe('hedge');
  });
});

describe('on a player\'s screen', () => {
  it('new order flow for a finished minute leaves the candle list alone that a chart still holds (it stopped the terminal while a patch was selected)', () => {
    const mk = makeMarket(7, { intraDays: 3 }) as any; mk.liveSteps(2000); const was = mk.bars(5), held = was.bars, n = was.n, last = held[n - 1];
    mk.touched(mk.curIdx() - 7); expect(held.length).toBe(n); expect(held[n - 1]).toBe(last); const now = mk.bars(5); expect(now.n).toBe(n); expect(now.bars[n - 1]).toEqual(last); expect(now.bars.slice(0, n - 4)).toEqual(held.slice(0, n - 4));
  });
  it('each candle has the server\'s footprint, on every timeframe; the minute in progress grows; own orders are in it', async () => {
    const g = loadGatekeeper([], undefined, 77), admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; g.post({ op: 'adminReg', token: admin, open: true }); const ar = (t: string, m?: any, cur?: any) => g.post({ op: 'ar', token: t, ...(m ? { m } : {}), ...(cur ? { cur } : {}) });
    ar(admin, { a: 'create', name: 'Cup', speed: 1, go: true }); const code = ar(admin, null, { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 5 }).view.master.code, t = g.post({ op: 'signup', id: 'RAHU1234', name: 'Rahul', password: 'player-pass-1', email: 'r@example.com', label: 'x' }).token as string; ar(t, { a: 'join', code });
    const gate = { call: async (op: string, body: any = {}) => { const r = g.post({ op, token: t, ...body }); if (!r.ok) throw new GatewayError(r.code ?? 'x', r.error ?? 'x'); return r; } } as unknown as Gateway, state = () => { const p = JSON.parse(g.cache.get('ar:p')!); let o = ''; for (let i = 0; i < p.n; i++) o += g.cache.get(`ar:${p.at}:${i}`)!.slice(p.tag.length); return JSON.parse(o).s; };
    for (let i = 0; i < 200; i++) { g.clock.t += 3000; ar(t, null, { G: -2, ver: -2, fn: 1e9, bn: -1, mk: 5 }); }
    const f = (await ArenaFeed.open(gate, 'dev', g.post({ op: 'whoami', token: t }).uid))!, mk = f.src.mk, live = () => mk.M.filter((c: any) => c.g >= mk.LIVE0 * mk.DAY); let growing = 0, lastV = 0;
    for (let i = 0; i < 260; i++) {
      g.clock.t += 2500; await f.poll(); (f as any).playAll(); if (i === 30) { const q = f.src.quote({ type: 'FUT' }); expect((await f.src.placeRemote({ instrument: { type: 'FUT' }, side: 1, lots: 2, type: 'MKT' })).ok).toBe(true); expect(live().at(-1)!.fp[q.ask]?.[0] ?? live().at(-2)!.fp[q.ask][0]).toBeGreaterThanOrEqual(1); }
      const M = live(), s = state(); for (let k = 0; k < s.today.bars.length; k++) { expect(M[k].fp, `minute ${k}`).toEqual(openFoot(s.today.flow[k])); expect(sum(M[k].fp)).toBe(M[k].v); expect(M[k].buyV + M[k].sellV).toBe(M[k].v); expect(M[k].ht).toEqual(openHeat(s.today.heat[k])); }
      const five = mk.bars(5).bars.slice(-3), day = mk.bars('D').bars.at(-1) as any; for (const b of five as any[]) if (b.g >= mk.LIVE0 * mk.DAY) expect(sum(b.fp ?? {})).toBe(mk.M.slice(b.i0, b.i1 + 1).reduce((a: number, c: any) => a + (c.fp ? sum(c.fp) : 0), 0)); expect(sum(day.fp)).toBe(live().reduce((a: number, c: any) => a + (c.fp ? sum(c.fp) : 0), 0)); const v = sum(M.at(-1)!.fp ?? {}); if (v > lastV) growing++; lastV = v;
    }
    expect(growing).toBeGreaterThan(80); expect(f.eng.book!.q.length).toBe(81);
  }, 60_000);
});
