// As much volume as in the real market, and a deep order book (0.42.0; the owner's document of 23 Dec 2026, section 3).
import { describe, expect, it } from 'vitest';
import { ArenaEngine, BASE_LOTS, BOTS, DAY_STEPS, SPC } from '../src/core/arena/engine';
import { ArenaHost } from '../src/core/arena/host';
import { DESKS, OptionMarket, doneBy, type OptInst } from '../src/core/arena/optionMarket';
import { Prices } from '../src/core/arena/prices';
import { worldOf } from '../src/core/arena/world';
import { BOT_CAPITAL, DESK_CAPITAL, EXPOSURE, SCAN, TURNOVER as NOW, TURNOVER_1 } from '../src/core/arena/rules';
import { SimSource } from '../src/core/data/SimSource';
import { makeSim } from '../src/core/sim/engine';
import { REAL_SIZE, SMART_DEFAULTS } from '../src/core/sim/lab';
import { HISTORY_LOTS } from '../src/core/sim/history';
import { FUT, GEN, R, boss, buy, ce, cup, key, sell, who } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** What a competition of these tests trades on an average day, and by how much its groups are larger than in a market of ₹33,500 crore. */
const TURNOVER = GEN ? NOW : TURNOVER_1, MORE = TURNOVER.opt / TURNOVER_1.opt;
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0), med = (a: number[], q = 0.5) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];
/** An option market around a price that walks by itself. */
function options(seed = 7, want = 33_500) {
  const P = new Prices(worldOf({ start: '2026-12-21', lot: 65, ...(GEN ? { gen: GEN } : {}) }), { c: [], d: [], v: [] }); P.last = 24000; let s = seed, step = 0; const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff - 0.5; };
  const w = { spot: () => P.last, iv: () => P.atm(), model: () => P.M, quote: (i: OptInst) => P.option(i), expiries: (m: number) => P.expiries(m) }, o = { P, w, O: new OptionMarket({ seed: 99, want }, w), go(steps: number) { for (let i = 0; i < steps; i++) { if (step % SPC === 0 && step) P.push(P.last, Math.floor((step - 1) / DAY_STEPS)); P.last = Math.round(P.last + rnd() * 5); P.at(step + 1, P.last); if (step % DAY_STEPS === 0) o.O.begin(P.k); o.O.run(15, 15); step++; } } };
  o.go(1); return o;
}
const atm = (P: Prices, n = 0, type: 'CE' | 'PE' = 'CE', e = 0): OptInst => ({ type, K: Math.round(P.last / 50) * 50 + n, exp: P.expiries()[e].d });
const lots = (a: number[][]) => sum(a.map(x => x[1]));

describe('the option market', () => {
  it('a day brings the premium that was asked for; every lot of it is a trade between two different traders, and nobody\'s money is made up', () => {
    const x = options(); let l = 0, v = 0, self = 0; const pairs = new Set<string>(); x.O.tap = (b, s, _k, n, m) => { l += n; v += m; if (b === s) self++; pairs.add(b + '<' + s); }; const l0 = x.O.d.lots, v0 = x.O.d.val, half: number[] = []; let was = 0;
    for (let i = 0; i < 25; i++) { x.go(i ? 300 : 299); half.push(x.O.today.crore - was); was = x.O.today.crore; }
    expect(x.O.today.crore).toBeGreaterThan(33_500 * x.O.d.busy * 0.99); expect(x.O.today.crore).toBeLessThan(33_500 * x.O.d.busy * 1.01); expect(x.O.d.lots - l0).toBe(l); expect(x.O.d.val - v0).toBe(v); expect(self).toBe(0); expect(pairs.size).toBe(20);      // each of the five groups buys from each of the others
    expect(half[0]).toBeGreaterThan(half[12] * 1.6); expect(half[24]).toBeGreaterThan(half[12] * 1.2);      // busy at the open and at the close
    expect(sum(Object.values(x.O.d.c).map(r => r[0]))).toBe(x.O.d.lots); for (const r of Object.values(x.O.d.c)) expect(sum(r.slice(1))).toBe(0); expect(sum(DESKS.map(g => x.O.d.cash[g]))).toBe(0); expect(Math.abs(sum(Object.values(x.O.worth())))).toBeLessThan(1);
    const nz = sum(x.O.positions('nz').map(p => Math.abs(p.lots))); expect(nz).toBeLessThan(l * 0.003);      // the intraday traders are out again
  });
  it('the book: 20 prices on both sides, deep near the money and in the nearest expiry, thin far away; the first prices are those of the chain', () => {
    const x = options(3); x.go(600); const { P, O } = x, D = (i: OptInst) => O.depth(i, 20), a = D(atm(P)), q = P.option(atm(P));
    expect(a.b).toHaveLength(20); expect(a.a).toHaveLength(20); expect(a.b[0][0]).toBeCloseTo(q.bid, 6); expect(a.a[0][0]).toBeCloseTo(q.ask, 6); for (let i = 1; i < 20; i++) { expect(a.a[i][0] - a.a[i - 1][0]).toBeCloseTo(0.05, 6); expect(a.b[i - 1][0] - a.b[i][0]).toBeCloseTo(0.05, 6); }
    expect(lots(a.a)).toBeGreaterThan(3000); expect(lots(a.b)).toBeGreaterThan(3000); expect(lots(D(atm(P, 100)).a)).toBeGreaterThan(lots(D(atm(P, 400)).a)); expect(lots(D(atm(P, 400)).a)).toBeGreaterThan(4 * lots(D(atm(P, 1000)).a)); expect(lots(a.a)).toBeGreaterThan(5 * lots(D(atm(P, 0, 'CE', 1)).a)); expect(lots(D(atm(P, 0, 'CE', 1)).a)).toBeGreaterThan(lots(D(atm(P, 0, 'CE', 3)).a));
    expect(D({ ...atm(P), exp: P.k - 1 })).toEqual({ b: [], a: [] });      // an expiry that is over
  });
  it('a player\'s 500 lots fill at once, best price first; they are missing in the book until the others are back, within a second; a limit is kept', () => {
    const x = options(5); x.go(900); const { P, O } = x, i = atm(P), was = O.depth(i, 20), all = lots(O.depth(i, 24).a), say = O.estimate(i, 1, 500)!, r = O.take('@u1', i, 1, 500); expect(r.f).toBe(500); expect(r.val / 500).toBeCloseTo(say, 9); expect(r.val / 500).toBeGreaterThanOrEqual(was.a[0][0]); expect(r.val / 500).toBeLessThan(was.a[4][0]);
    const now = O.depth(i, 20); expect(lots(O.depth(i, 24).a)).toBe(all - 500); expect(now.a[0][0]).toBeGreaterThan(was.a[0][0]); expect(now.b).toEqual(was.b); O.d.bt += 5; expect(lots(O.depth(i, 20).a)).toBeGreaterThan(lots(was.a) * 0.97);
    const lim = O.depth(i, 20).a[1][0], two = O.lotsTo(i, 1, 24, lim), s = O.take('@u1', i, 1, 100_000, 24, lim); expect(s.f).toBe(two); expect(s.val / s.f).toBeLessThanOrEqual(lim); expect(O.take('@u1', i, 1, 5, 24, 0.05).f).toBe(0);
  });
  it('a market that was saved goes on exactly the same', () => {
    const x = options(11); x.go(777); let B = new OptionMarket(JSON.parse(JSON.stringify(x.O.d)), x.w); for (let i = 0; i < 400; i++) { const d = x.O; x.go(1); void d; B.run(15, 15); if (i % 7 === 0) B = new OptionMarket(JSON.parse(JSON.stringify(B.d)), x.w); expect(B.d.rs).toBe(x.O.d.rs); } expect(JSON.stringify(B.d)).toBe(JSON.stringify(x.O.d));
  });
  it('another size in the middle of a day counts from then on: no burst and no pause', () => {
    const x = options(13, 20_000); x.go(3000); const a = x.O.today.crore; x.go(200); const before = x.O.today.crore - a; x.O.resize(40_000); const b = x.O.today.crore; x.go(200); const after = x.O.today.crore - b; expect(after).toBeGreaterThan(before * 1.8); expect(after).toBeLessThan(before * 2.2);
  });
  it('an expiry is paid out at what the options are worth: what one gets, others pay', () => {
    const x = options(17); x.go(DAY_STEPS * 2 - 1); const e = x.O.held().sort((p, q) => p - q)[0], c0 = { ...x.O.d.cash }; expect(e).toBe(1); x.O.expire(e, x.P.last); expect(x.O.held()).not.toContain(e); expect(sum(DESKS.map(g => x.O.d.cash[g]))).toBe(0); expect(DESKS.some(g => x.O.d.cash[g] !== c0[g])).toBe(true);
  });
});

describe('the futures market', () => {
  const make = (seed: number, z = 1) => new ArenaEngine({ seed, price: 24000, caps: BOT_CAPITAL, lot: 65, z });
  it('nobody trades with himself, the lots of a day are its trades, and their value is what was paid', () => {
    const E = make(5) as any, t = E.trade.bind(E); let n = 0, v = 0, self = 0; const pairs = new Set<string>(); E.trade = (px: number, f: number, s: number, taker: string, m: any, ref: number, tag: string) => { if (taker === m.o) self++; pairs.add(taker + '>' + m.o); n += f; v += f * px; return t(px, f, s, taker, m, ref, tag); };
    let day = 0, val = 0; for (let i = 0; i < DAY_STEPS; i++) { const r = E.step(); day += r.v; val += r.val; } expect(self).toBe(0); expect(day).toBe(n); expect(val).toBe(v); expect(pairs.has('nz>hg')).toBe(true); expect(pairs.has('nz>mm')).toBe(true); expect(sum(Object.values(E.d.P).map((p: any) => p[0]))).toBe(0);
  });
  it('20 prices hold 500 lots and more on each side; 100 lots fill at once within about five prices, and the book is full again within a second', () => {
    const E = make(8), side: number[] = [], levels: number[] = [], back: number[] = []; for (let i = 0; i < 400; i++) E.step();
    for (let i = 0; i < 160; i++) {
      for (let k = 0; k < 20; k++) E.step(); const D = E.depth(20); expect(D.b).toHaveLength(20); expect(D.a).toHaveLength(20); side.push(lots(D.b), lots(D.a)); const s = i % 2 ? 1 : -1, best = (s > 0 ? E.bestAsk() : E.bestBid())!, had = E.lotsTo(s, best + s * 19), r = E.market('@x', s, 100); expect(r.f).toBe(100); levels.push((E.d.last - best) * s + 1);
      let n = 0; while (n < 50) { E.beat(); n++; if (E.lotsTo(s, (s > 0 ? E.bestAsk() : E.bestBid())! + s * 19) >= had * 0.9) break; } back.push(n * 0.2); E.market('@x', -s as 1 | -1, 100);
    }
    expect(med(side)).toBeGreaterThan(600); expect(side.filter(x => x >= 500).length / side.length).toBeGreaterThan(0.93); expect(med(levels)).toBeLessThanOrEqual(4); expect(levels.filter(x => x <= 6).length / levels.length).toBeGreaterThan(0.9); expect(med(back)).toBeLessThanOrEqual(1);
  });
  it('the volume follows the size that was set', () => {
    for (const z of [0.6, 1, 1.4]) { let v = 0; for (const seed of [21, 22, 23]) { const E = make(seed, z); for (let i = 0; i < DAY_STEPS; i++) v += E.step().v; } expect(v / 3 / (BASE_LOTS * z)).toBeGreaterThan(0.9); expect(v / 3 / (BASE_LOTS * z)).toBeLessThan(1.12); }
  });
});

describe('a competition', () => {
  it('one day with players: ₹ crore in futures and options as set, lots as in the candles, and no rupee appears or gets lost, also over an expiry', () => {
    const c = cup(71); c.join(1); c.join(2, 'big'); c.ask(who(1), buy(ce(c), 10)); c.ask(who(2), buy(FUT, 200)); c.ask(who(2), sell(ce(c, undefined, 'PE'), 300)); c.go(400); expect(c.h.leak()).toBeCloseTo(0, 2); expect(c.A(1).pos[key(ce(c))]?.q ?? 650).toBe(650);
    c.go(DAY_STEPS - c.h.step - 1); const t = c.h.turnover(), bars = c.h.s.today!.bars, v = sum(bars.map(b => b[4])) + sum(c.h.s.cur.map(x => x[3])); expect(t[0]).toBe(v); expect(t[1]).toBeGreaterThan(4500); expect(t[1]).toBeLessThan(8500); expect(t[3]).toBeGreaterThan(26_000 * MORE); expect(t[3]).toBeLessThan(42_000 * MORE); expect(t.slice(4)).toEqual([TURNOVER.fut, TURNOVER.opt]); expect(c.h.leak()).toBeCloseTo(0, 1);
    c.go(1); expect(c.h.leak()).toBeCloseTo(0, 1); for (const A of [c.A(1), c.A(2)]) for (const p of Object.values(A.pos)) if (p.inst.type !== 'FUT') expect(p.inst.exp).toBeGreaterThan(0); c.go(60); expect(c.h.turnover()[2]).toBeLessThan(t[2] / 20); expect(c.h.leak()).toBeCloseTo(0, 1);      // a new day counts from zero
  });
  it('the bots have the money for all they hold: margin and paid premium stay below the capital of every group, over days and an expiry', () => {
    const c = cup(75), h = c.h; c.join(1); let tight = 0; for (let i = 0; i < 45; i++) {
      c.go(500); const S = h.E.d.last, W = h.O.worth(); for (const b of BOTS) tight = Math.max(tight, Math.abs(h.E.lots(b)) * S * 65 * 0.12 / (BOT_CAPITAL[b] + h.E.pnl(b) * 65));
      for (const g of DESKS) { const H = h.O.positions(g); let worst = 0, sold = 0, paid = 0; for (const mv of SCAN) worst = Math.min(worst, sum(H.map(x => x.lots * (h.P.value(x.i, S * (1 + mv)) - h.P.option(x.i).ltp)))); for (const x of H) { if (x.lots < 0) sold -= x.lots; else paid += x.lots * h.P.option(x.i).ltp; } tight = Math.max(tight, (-worst + EXPOSURE * S * sold + paid) * 65 / (DESK_CAPITAL[g] * MORE + W[g])); }
    }
    expect(tight).toBeGreaterThan(0.05); expect(tight).toBeLessThan(0.9); expect(h.leak()).toBeCloseTo(0, 1);
  });
  it('the money in the market: the bots\' capital for everybody, as large as the market; the players\' only for the Master before the end', () => {
    const c = cup(76); c.join(1); c.join(2, 'big'); c.go(10); const look = (w: any) => c.h.view(w, { G: -2, ver: -2, fn: 1e9, bn: -1, mk: 2 }, c.now) as any, bots = sum(Object.values(BOT_CAPITAL)) + sum(Object.values(DESK_CAPITAL)) * MORE; expect(look(who(1)).pot).toEqual([Math.round(bots), null]); expect(look(boss).pot).toEqual([Math.round(bots), 500_000 + R.big.capital]); expect(sum(look(boss).flows.map((f: any) => f.v))).toBeCloseTo(0, 1);
    c.ask(boss, { a: 'conf', vol: { fut: TURNOVER.fut * 2, opt: TURNOVER.opt * 2 } }); expect(c.h.pot()[0]).toBe(Math.round(bots * 2)); expect(c.h.leak()).toBeCloseTo(0, 2);
  });
  it('100 lots of futures: the book before and after, all at once', () => {
    const c = cup(72); c.join(1, 'hedge'); c.go(200); const b = c.h.E.depth(20), r = c.ask(who(1), buy(FUT, 100)) as any; expect(r.msg).toMatch(/^Filled at /); const avg = Number(/at (\d+\.\d\d)/.exec(r.msg)![1]); expect(avg - b.a[0][0]).toBeGreaterThanOrEqual(0); expect(avg - b.a[0][0]).toBeLessThan(5); expect(lots(c.h.E.depth(20).a)).toBeLessThan(lots(b.a)); c.beat(2); expect(lots(c.h.E.depth(20).a)).toBeGreaterThan(lots(b.a) * 0.85);
  });
  it('the Master sets both numbers; nobody else can; the screen gets them, and the book of the contract it shows', () => {
    const c = cup(73); c.join(1); c.go(50); expect((c.ask(who(1), { a: 'conf', vol: { fut: 8000, opt: 40_000 } }) as any).ok).toBe(false); for (const bad of [{ fut: 100, opt: 30_000 }, { fut: 6000 }, { fut: 'x', opt: 1 }, { fut: 6000, opt: 1e9 }]) expect((c.ask(boss, { a: 'conf', vol: bad }) as any).ok).toBe(false);
    const z = c.h.E.d.z; expect((c.ask(boss, { a: 'conf', vol: { fut: 13_000, opt: 40_000 } }) as any).ok).toBe(true); expect(c.h.E.d.z / z).toBeCloseTo(2, 1); expect(c.h.O.d.want).toBe(40_000); expect(c.h.s.feed.at(-1)!.text).toMatch(/₹13,000 crore a day in futures and ₹40,000 crore in options/);
    const look = (x: any) => c.h.view(who(1), { G: -2, ver: -2, fn: 1e9, bn: -1, ...x, mk: 2 }, c.now) as any, i = ce(c), f = look({ bk: 'FUT' }), o = look({ bk: key(i), ch: i.exp }); expect(f.dep.b).toHaveLength(20); expect(f.tv.slice(4)).toEqual([13_000, 40_000]); expect(f.book).toBeUndefined(); expect(o.dep.b).toHaveLength(5); expect(o.book.k).toBe(key(i)); expect(o.book.a).toHaveLength(20); expect(o.chain.v[`${i.K}|CE`]).toBe(c.h.O.lotsOf(i)); expect(look({ bk: '99|24000|CE' }).book).toBeUndefined(); expect(look({ bk: '<script>' }).book).toBeUndefined();
    expect((c.ask(boss, { a: 'conf', vol: null }) as any).ok).toBe(true); expect(c.h.s.conf.vol).toBeUndefined(); expect(c.h.E.d.z).toBeCloseTo(z, 1);
  });
  it('a competition from before 0.42.0 goes on: positions, money and the market maker\'s own futures', () => {
    const c = cup(74); c.join(1); c.join(2, 'big'); c.ask(who(1), buy(ce(c), 12)); c.ask(who(2), buy(ce(c, undefined, 'PE'), 80)); c.ask(who(2), buy(FUT, 40)); c.go(30);
    const s = c.h.dump() as any, om = { cash: 0, pos: {} as any }; for (const g of DESKS) om.cash += s.opt.cash[g] / 20 * 65; for (const [k, r] of Object.entries(s.opt.c) as [string, number[]][]) { const q = sum(r.slice(1)) * 65; if (q) { const [e, K, t] = k.split('|'); om.pos[k] = { inst: { type: t, K: +K, exp: +e }, q }; } }      // what its one option market maker would hold
    const pos = Object.keys(om.pos); expect(pos).toHaveLength(2); s.om = om; delete s.opt; delete s.E.z; delete s.E.val; delete s.today.fut; s.E.P.om = [25, -25 * s.E.last]; s.E.P.nz[0] -= 25; s.E.P.nz[1] += 25 * s.E.last; s.E.P.nz[0] += s.E.P.hg[0]; s.E.P.nz[1] += s.E.P.hg[1]; delete s.E.P.hg; delete s.E.cap.hg; s.ivx = 0.01;
    const h = new ArenaHost(s); expect(h.leak()).toBeCloseTo(0, 2); expect(h.O.positions('om')).toHaveLength(2); expect(h.O.d.lots).toBe(0); let t = c.now; for (let i = 0; i < 40; i++) { t += 3000; h.tick(t); } expect(h.leak()).toBeCloseTo(0, 2); expect(h.E.lots('om')).toBe(0); expect(h.P.ivx).toBeLessThan(0.0055); expect(Object.values(h.s.accts.u1.pos)[0].q).toBe(780);
    const o = h.turnover()[3]; expect(o).toBeGreaterThan(50); expect(o).toBeLessThan(1500);      // it does not make up for the morning
    for (const uid of ['u1', 'u2']) expect((h.req({ uid, name: '', lid: '', admin: false }, { a: 'exitAll' }, t) as any).ok).toBe(true); for (let i = 0; i < 10; i++) { t += 3000; h.tick(t); } expect(Object.keys(h.s.accts.u1.pos)).toHaveLength(0); expect(h.leak()).toBeCloseTo(0, 2);
  });
});

describe('the private market', () => {
  const start = (seed = 5) => { const s = new SimSource(seed); s.setControls({ ...SMART_DEFAULTS }); return s; };
  it('a market from before keeps every price up to the moment the size is set; opened again it is the same market with the same volume', () => {
    const a = start(), b = start(); a.advance(1500); b.advance(1500); expect(a.turnover()).toBeNull(); const n = a.mk.M.length, old = JSON.stringify(a.mk.M.slice(-60).map(c => [c.o, c.h, c.l, c.c, c.v])); a.setControls({ ...REAL_SIZE }); expect(JSON.stringify(a.mk.M.slice(n - 60, n).map(c => [c.o, c.h, c.l, c.c, c.v]))).toBe(old);
    a.advance(7500 * 2 + 700); const t = a.turnover()!, s = new SimSource(5); s.replay(a.steps, JSON.parse(JSON.stringify(a.actions))); expect(s.tick().spot).toBe(a.tick().spot); expect(s.turnover()).toEqual(t); expect(s.mk.options!.d.rs).toBe(a.mk.options!.d.rs); const i = { type: 'CE' as const, strike: s.getOptionChain().atm, expiry: s.expiryList()[0].d }; expect(s.book20(i)).toEqual(a.book20(i)); expect(s.book20({ type: 'FUT' })).toEqual(a.book20({ type: 'FUT' })); expect(s.getOptionChain().rows.some(r => (r.ce.v ?? 0) > 1000)).toBe(true);
  });
  it('opened again in the last minute of an expiry day: the same option market to the last lot (a list of expiries that is one week longer in that minute)', () => {
    const a = start(5); a.setControls({ ...REAL_SIZE }); a.advance(7500 - a.steps % 7500 - 200); for (let d = 0; d < 6 && a.expiryList()[0].d !== a.mk.LIVE0 + Math.floor(a.steps / 7500); d++) a.advance(7500); expect(a.expiryList()[0].d).toBe(a.mk.LIVE0 + Math.floor(a.steps / 7500)); a.advance(200 - 14);
    const s = new SimSource(5); s.replay(a.steps, a.actions); expect(s.steps % 7500).toBe(7486); for (let i = 0; i < 13; i++) { a.advance(1); s.advance(1); expect(JSON.stringify(s.mk.options!.d), String(i)).toBe(JSON.stringify(a.mk.options!.d)); }
  });
  it('looking at the books changes nothing: the market goes on the same, and the same after it was opened again', () => {
    const a = start(23); a.advance(400); a.setControls({ ...REAL_SIZE }); const s = new SimSource(23); s.replay(a.steps, a.actions); const look = () => { const x = a.getOptionChain(); for (const k of [-300, 0, 200]) for (const e of a.expiryList()) a.book20({ type: 'CE', strike: x.atm + k, expiry: e.d }); }; look();
    for (let i = 0; i < 60; i++) { a.advance(23); look(); s.advance(23); if (i === 20) { a.setControls({ opt: 50_000 }); look(); s.setControls({ opt: 50_000 }); } } expect(JSON.stringify(s.mk.options!.d)).toBe(JSON.stringify(a.mk.options!.d));
  });
  it('set in the middle of a day: the options of its first hours are there too, at the prices of those minutes, at once', () => {
    const a = start(21); a.advance(7500 + 3000); a.setControls({ ...REAL_SIZE }); { const t = a.turnover()!; expect(t[3] / REAL_SIZE.opt / a.mk.options!.d.busy / doneBy(a.steps % 7500 * 15)).toBeCloseTo(1, 1); expect(a.book20({ type: 'CE', strike: a.getOptionChain().atm, expiry: a.expiryList()[0].d })!.a).toHaveLength(20); }
    a.advance(20); const t = a.turnover()!, part = doneBy(a.steps % 7500 * 15); expect(t[3] / REAL_SIZE.opt / a.mk.options!.d.busy / part).toBeGreaterThan(0.97); expect(t[3] / REAL_SIZE.opt / a.mk.options!.d.busy / part).toBeLessThan(1.03); const s = new SimSource(21); s.replay(a.steps, a.actions); expect(s.turnover()).toEqual(t);
  });
  it('a whole day trades what was set, and the five years before stand on the same scale; their prices stay', () => {
    const a = start(9), p0 = a.mk.M.slice(0, 5000).map(c => c.c), v0 = a.mk.M.slice(0, 5000).map(c => c.v); a.setControls({ ...REAL_SIZE }); expect(a.mk.M.slice(0, 5000).map(c => c.c)).toEqual(p0); const k = 6500e7 / (a.mk.M[1310 * 375 - 1].c * 65) / HISTORY_LOTS; expect(sum(a.mk.M.slice(0, 5000).map(c => c.v)) / sum(v0)).toBeCloseTo(k, 1);
    const day: number[] = [], opt: number[] = []; a.advance(7500 - a.steps); for (let d = 0; d < 6; d++) { a.advance(7500); const t = a.turnover()!; day.push(t[1]); opt.push(t[3]); } expect(sum(day) / 6).toBeGreaterThan(5200); expect(sum(day) / 6).toBeLessThan(7800); for (const o of opt) { expect(o / REAL_SIZE.opt).toBeGreaterThan(0.77); expect(o / REAL_SIZE.opt).toBeLessThan(1.26); }
    const bars = a.getHistory('D' as any).slice(-6), hist = a.getHistory('D' as any).slice(-260, -10), avg = (x: any[]) => sum(x.map(b => b.v)) / x.length; expect(avg(bars) / avg(hist)).toBeGreaterThan(0.75); expect(avg(bars) / avg(hist)).toBeLessThan(1.3);
  });
  it('the price stays with its fair value and has no memory: after a move it goes on as often as it turns; stop hunts still happen', () => {
    const N = [20, 100, 200], on: Record<number, number[]> = { 20: [], 100: [], 200: [] }, v: Record<number, number[]> = { 20: [], 100: [], 200: [] }, away: number[] = []; let hit = 0, side = 0, looks = 0, lotsAll = 0;
    for (let k = 0; k < 8; k++) {
      const S = makeSim(7100 + k, { start: 24000 }); Object.assign(S.ctl, SMART_DEFAULTS, { fut: REAL_SIZE.fut }); for (let d = 0; d < 3; d++) {
        const P: number[] = []; let top = S.log[0]; for (let i = 0; i < 7500; i++) { S.fn.step(); P.push(S.last); away.push(Math.abs(S.last - S.fair)); if (S.log[0] !== top) { for (const l of S.log) { if (l === top) break; if (l.k === 'absorb') hit++; } top = S.log[0]; } if (i % 50 === 9) { looks += 2; for (const [m, px] of [[S.bids, S.bidPx], [S.asks, S.askPx]] as const) if (sum(px.slice(0, 20).map(p => sum(m.get(p)!.map(r => r.q)))) >= 500) side++; } }
        for (const n of N) for (let i = 0; i + 2 * n < 7500; i += n >> 2) { const a = P[i + n] - P[i]; v[n].push(a); if (a) on[n].push((P[i + 2 * n] - P[i + n]) * Math.sign(a)); } lotsAll += sum(S.candles.slice(-375).map(c => c.v));
      }
    }
    const sd = (a: number[]) => Math.sqrt(sum(a.map(x => x * x)) / a.length), base = sd(v[100]) / 10; expect(med(away)).toBeLessThan(9); expect(med(away, 0.95)).toBeLessThan(20); expect(sd(v[20]) / Math.sqrt(20) / base).toBeGreaterThan(0.92); expect(sd(v[200]) / Math.sqrt(200) / base).toBeLessThan(1.08);
    expect(Math.abs(sum(on[20]) / on[20].length)).toBeLessThan(0.5); expect(Math.abs(sum(on[100]) / on[100].length)).toBeLessThan(2.5); expect(hit / 24).toBeGreaterThan(2.5); expect(side / looks).toBeGreaterThan(0.8); expect(lotsAll / 24).toBeGreaterThan(37_000); expect(lotsAll / 24).toBeLessThan(47_000);
  }, 30_000);
  it('the first price of an option\'s book is always the one the ticket shows; one lot gets exactly that', () => {
    const s = start(3); s.setControls({ ...REAL_SIZE }); let n = 0; for (let i = 0; i < 700; i++) { s.advance(1); const e = s.expiryList()[0].d, K = Math.round(s.tick().spot / 50) * 50; for (const [type, k] of [['CE', 0], ['PE', 0], ['PE', -100]] as const) { const j = { type, K: K + k, exp: e } as never, q = s.mk.quote(j), d = s.mk.depth(j, 20)!; n += Number(Math.abs(q.bid - d.b[0][0]) > 1e-6) + Number(Math.abs(q.ask - d.a[0][0]) > 1e-6) + Number(Math.abs(s.mk.dealAt(j, -1, 65, q.bid, false) - q.bid) > 1e-6); } } expect(n).toBe(0);
  });
  it('a market order pays what its lots cost in the book: one lot the best price, a hundred a little more', () => {
    const a = start(11); a.setCapital(5e8); a.setControls({ ...REAL_SIZE }); a.advance(900); const F = { type: 'FUT' as const }, B = a.book20(F)!, q = a.quote(F); expect(q.ask).toBe(B.a[0][0]); expect(q.bid).toBe(B.b[0][0]); expect(lots(B.a)).toBeGreaterThan(400); expect(a.dealPrice(F, 1, 1)).toBe(q.ask); const p = a.dealPrice(F, 1, 100); expect(p).toBeGreaterThanOrEqual(q.ask); expect(p).toBeLessThan(q.ask + 5);
    expect(a.placeOrder({ instrument: F, side: 1, lots: 100, type: 'MKT' }).ok).toBe(true); expect(a.positionsDetailed()[0].avg).toBeCloseTo(p, 2); const i = { type: 'CE' as const, strike: a.getOptionChain().atm, expiry: a.expiryList()[0].d }, o = a.dealPrice(i, 1, 200), l0 = a.turnover()![2]; expect(a.placeOrder({ instrument: i, side: 1, lots: 200, type: 'MKT' }).ok).toBe(true); expect(a.positionsDetailed().find(x => x.K)!.avg).toBeCloseTo(o, 2); expect(a.turnover()![2]).toBe(l0 + 200); expect(a.exitPosition(a.positionsDetailed().find(x => x.K)!.key)).toBeNull();
  });
});
