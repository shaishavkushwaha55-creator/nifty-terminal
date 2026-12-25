// An option's last price is where it traded last (0.51.0): at the bid or at the ask, another one with nearly every trade; a stop on the premium hears each of them.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { atAsk, busyOf, wayOf } from '../src/core/arena/prints';
import { ArenaHost } from '../src/core/arena/host';
import { ReplaySource } from '../src/core/data/ReplaySource';
import { SimSource } from '../src/core/data/SimSource';
import { REAL_PRICES, REAL_SIZE, SMART_DEFAULTS } from '../src/core/sim/lab';
import { TICKS } from '../src/core/sim/ticks';
import { GEN, at, boss, buy, ce, cup as cupOf, key, sell, who } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
afterEach(() => { vi.useRealTimers(); });
const S = 24000, T = 3 / 252, J = JSON.stringify;
/** Competitions with last trades: of the kind that is made now, or of the first one that had them (CUP_GEN=3). */
const cup = (seed = 1, x: Parameters<typeof cupOf>[1] = {}) => cupOf(seed, { gen: GEN === 3 ? 3 : 4, ...x });

describe('the last trade of a contract', () => {
  const look = (type: 'CE' | 'PE', K: number, way = 0, t = T, N = 60_000) => { let ask = 0, turns = 0, was = atAsk(type, K, 4, S, t, way, 0); for (let b = 1; b <= N; b++) { const a = atAsk(type, K, 4, S, t, way, b); if (a) ask++; if (a !== was) turns++; was = a; } return { ask: ask / N, second: turns / N * 5 }; };
  it('is at the ask as often as at the bid, and changes sides one to two times a second at the money', () => {
    for (const type of ['CE', 'PE'] as const) { const x = look(type, S); expect(x.ask).toBeGreaterThan(0.47); expect(x.ask).toBeLessThan(0.53); expect(x.second).toBeGreaterThan(1); expect(x.second).toBeLessThan(2); }
  });
  it('comes in nearly every beat at the money, less often outside it and in later expiries, once in seconds deep in the money', () => {
    expect(busyOf('CE', S, S, T)).toBeGreaterThan(0.9); expect(busyOf('PE', S - 500, S, T)).toBeGreaterThan(0.4); expect(busyOf('CE', S + 1000, S, T)).toBeLessThan(0.2); expect(busyOf('CE', S - 500, S, T)).toBeLessThan(0.1); expect(busyOf('CE', S - 1000, S, T)).toBe(0.05); expect(busyOf('CE', S, S, 56 / 252)).toBeLessThan(0.3);
    expect(look('CE', S - 1000).second).toBeLessThan(0.3); expect(look('CE', S - 500).second).toBeLessThan(look('CE', S).second);
  });
  it('while NIFTY rises calls are bought and puts are sold, and the other way round', () => {
    const up = wayOf(24020, 24000), down = wayOf(23980, 24000); expect(up).toBeCloseTo(-down, 9); expect(up).toBeGreaterThan(0.7); expect(wayOf(1e6, 0)).toBeLessThan(1); expect(wayOf(5, 5)).toBe(0); expect(look('CE', S, up).ask).toBeGreaterThan(0.6); expect(look('PE', S, up).ask).toBeLessThan(0.4); expect(look('CE', S, down).ask).toBeLessThan(0.4);
  });
  it('is the same for the same moment, and another one for another contract', () => {
    const row = (K: number, type: 'CE' | 'PE', day: number) => Array.from({ length: 400 }, (_, b) => (atAsk(type, K, day, S, T, 0, b) ? 1 : 0)).join(''); expect(row(S, 'CE', 4)).toBe(row(S, 'CE', 4)); expect(new Set([row(S, 'CE', 4), row(S, 'PE', 4), row(S + 50, 'CE', 4), row(S, 'CE', 11)]).size).toBe(4);
  });
});

describe('a competition', () => {
  it('that begins now: the last price is the bid or the ask, both within seconds; one from before keeps the middle of the two', () => {
    const c = cup(3), n = { bid: 0, ask: 0, other: 0 }; let turns = 0, was = 0; for (let i = 0; i < 3000; i++) { c.beat(); const q = c.h.P.traded(ce(c)); if (q.ltp === q.bid) n.bid++; else if (q.ltp === q.ask) n.ask++; else n.other++; if (q.ltp !== was) turns++; was = q.ltp; } expect(n.other).toBe(0); expect(n.bid).toBeGreaterThan(900); expect(n.ask).toBeGreaterThan(900); expect(turns).toBeGreaterThan(600);
    for (const gen of [2, undefined] as const) { const o = cup(3, { gen }); expect(o.h.W.prints).toBe(false); for (let i = 0; i < 300; i++) { o.beat(); const q = o.h.P.traded(ce(o)); expect(q.ltp).toBe(q.mid); } }
  });
  it('is the same market as before: prices, books and volume do not know of it', () => {
    const a = cup(5, { gen: 3 }), b = cup(5, { gen: 2 }), clean = (h: ArenaHost) => { const s = h.dump() as any; delete s.conf; return J(s); }; for (let i = 0; i < 40; i++) { a.beat(50); b.beat(50); expect(clean(a.h)).toBe(clean(b.h)); }
  });
  it('a server that starts again in any beat has the same last trades', () => {
    const c = cup(4); for (let i = 0; i < 120; i++) { c.beat(7); const B = new ArenaHost(c.h.dump()); for (const type of ['CE', 'PE'] as const) for (const d of [-200, 0, 150]) { const x = ce(c, Math.round(c.h.E.d.last / 50) * 50 + d, type); expect(B.P.traded(x)).toEqual(c.h.P.traded(x)); } }
  });
  it('a stop on the premium is hit in the beat in which the option trades there, not before, and sells at the bid; NIFTY need not move for it', () => {
    let hits = 0, still = 0; for (let seed = 1; seed <= 24; seed++) {
      const c = cup(seed); c.join(1); const x = ce(c), k = key(x); at(c.ask(who(1), buy(x, 2))); const q0 = c.h.P.traded(x), stop = Math.round((q0.mid - 0.4) * 20) / 20; let r: any; for (let i = 0; i < 40 && !(r = c.ask(who(1), { a: 'exits', key: k, sl: { v: stop, prem: true } })).ok; i++) c.beat(); expect(r.ok, r.msg).toBe(true); if (c.h.P.traded(x).ltp <= stop) continue;
      for (let i = 0; i < 3000 && c.A(1).pos[k]; i++) { const was = c.h.E.d.last; c.beat(); const q = c.h.P.traded(x); if (c.A(1).pos[k]) { expect(q.ltp, 'a trade at the stop is heard').toBeGreaterThan(stop); continue; } const t = c.A(1).closed[0]; expect(t.exitWhy).toBe('Stop-loss hit'); expect(q.ltp).toBeLessThanOrEqual(stop); expect(t.exit).toBeLessThanOrEqual(q.bid); expect(t.exit, 'the first price that others left in the book in this beat').toBeCloseTo(c.h.O.depth(x as any, 1).b[0][0], 9); hits++; if (c.h.E.d.last === was) still++; }
    } expect(hits).toBeGreaterThan(12); expect(still, 'hit by a trade at the bid alone').toBeGreaterThan(0);
  });
  it('a buy stop waits for a trade at its price or above; its check is against the last trade', () => {
    const c = cup(9); c.join(1); const x = ce(c); let r: any; for (let i = 0; i < 60; i++) { const q = c.h.P.traded(x), trig = Math.round((q.ltp + 0.1) * 20) / 20; r = c.ask(who(1), { a: 'order', o: { inst: x, side: 1, lots: 1, type: 'SL', trig } }); expect(r.ok, r.msg).toBe(true); const low = c.ask(who(1), { a: 'order', o: { inst: x, side: 1, lots: 1, type: 'SL', trig: q.ltp } }) as any; expect(low.ok).toBe(false); expect(low.msg).toMatch(/above the LTP/); break; }
    for (let i = 0; i < 4000 && !Object.keys(c.A(1).pos).length; i++) c.beat(); const p = c.A(1).pos[key(x)]; expect(p.q).toBe(65); expect(p.avg).toBeGreaterThanOrEqual(c.A(1).trades[0].px - 1e-9);
  });
  it('no money appears: what everybody has counts at the same last trade', () => {
    const c = cup(7); c.join(1, 'big'); c.join(2); c.join(3, 'hedge'); for (const [n, m] of [[1, buy(ce(c), 60)], [2, buy(ce(c, undefined, 'PE'), 5)], [3, sell(ce(c, Math.round(c.h.E.d.last / 50) * 50 + 200), 80)]] as const) expect((c.ask(who(n), m) as any).ok).toBe(true);
    const first = c.h.leak(); for (let i = 0; i < 400; i++) { c.beat(3); expect(Math.abs(c.h.leak() - first)).toBeLessThan(0.6); }
  });
  it('the end of a competition does not depend on which side traded last: an open option counts with the middle of its bid and ask', () => {
    for (let i = 0; i < 12; i++) { const c = cup(11); c.join(1); const x = ce(c); at(c.ask(who(1), buy(x, 3))); c.beat(40 + i); const q = c.h.P.traded(x); expect((c.ask(boss, { a: 'end' }) as any).ok).toBe(true); expect(c.A(1).closed[0].exit).toBe(q.mid); }
  });
  it('a screen is told which beat it is, and only then', () => {
    const c = cup(12); c.join(1); const look = { G: -1, ver: -1, fn: 0, bn: -1, cid: 0, mk: 4 } as any; for (let i = 0; i < 45; i++) { c.beat(); const v = c.h.view(who(1), look, c.now) as any; if (c.h.E.d.bt) expect(v.part[4]).toBe(c.h.E.d.bt); else expect(v.part).toBeUndefined(); }
  });
});

describe('the private market', () => {
  const sim = (seed = 77) => { const c = { now: 0 }, src = new SimSource(seed, () => c.now); src.setControls({ ...SMART_DEFAULTS, ...REAL_SIZE, ...REAL_PRICES } as any); src.advance(40); return { S: src, c, opt: () => ({ type: 'CE' as const, strike: Math.round(src.mk.spot() / 50) * 50, expiry: src.expiryList()[0].d }), /** the timer: every so many ms of the wall clock, while it plays */ run(ms: number, per = 100) { for (let t = 0; t < ms; t += per) { c.now += per; if (src.playing) src.pump(); } } }; };
  const started = (seed?: number, speed = 1) => { vi.useFakeTimers(); const x = sim(seed); x.S.play(speed); return x; };
  it('between two steps of 3 seconds the last price jumps, bid and ask stay; every screen is told of it; paused, all stands', () => {
    const { S: s, run, opt } = started(); run(300); let told = 0; const off = s.subscribe(() => { told++; }); told = 0; let turns = 0, seen = 0, was = s.quote(opt()), step = s.steps; const sides = { bid: 0, ask: 0 };
    for (let i = 0; i < 900; i++) { run(200); const q = s.quote(opt()); if (q.ltp === q.bid) sides.bid++; else { expect(q.ltp).toBe(q.ask); sides.ask++; } if (s.steps === step) { seen++; expect([q.bid, q.ask]).toEqual([was.bid, was.ask]); if (q.ltp !== was.ltp) turns++; } was = q; step = s.steps; }
    expect(sides.bid).toBeGreaterThan(250); expect(sides.ask).toBeGreaterThan(250); expect(turns / seen).toBeGreaterThan(0.18); expect(told).toBeGreaterThan(850); expect(told).toBeLessThan(1000);
    s.pause(); told = 0; const q = J(s.quote(opt())), chain = J(s.getOptionChain()); run(4000); expect(J(s.quote(opt()))).toBe(q); expect(J(s.getOptionChain())).toBe(chain); expect(told).toBe(0); off();
  });
  it('a price asked for at another NIFTY level, and one of the past, are the model\'s: nobody traded there', () => {
    const { S: s, opt } = sim(); const o = opt(), i = { type: o.type, K: o.strike, exp: o.expiry } as any, q = s.mk.quote(i, s.mk.spot() + 40); expect(q.ltp).toBe(q.mid); s.mk.setCursor(s.mk.frontierG() - 400); const p = s.mk.quote(i); expect(p.ltp).toBe(p.mid); s.mk.goLive(); const n = s.mk.quote(i); expect([n.bid, n.ask]).toContain(n.ltp);
  });
  it('the open result follows the last price, and money is not changed by it', () => {
    const { S: s, run, opt } = started(8); run(3200); const o = opt(), r = s.placeOrder({ instrument: o, side: 1, type: 'MKT', lots: 2 } as any); expect(r.ok, J(r)).toBe(true); const cash = s.getBalance().available, seen = new Set<number>(); for (let i = 0; i < 40; i++) { run(200); const p = s.positionsDetailed()[0], q = s.quote(o); expect(p.ltp).toBe(q.ltp); expect(p.pnl).toBeCloseTo((q.ltp - p.avg) * 130, 6); seen.add(p.pnl); expect(s.getBalance().available).toBe(cash); } expect(seen.size).toBeGreaterThan(1);
  });
  /** A trade with a stop on its premium: [step of the exit, its price], and the last price at that moment. */
  const trade = (seed: number, off: number, per: number, speed: number) => {
    const x = started(seed, speed), { S: s, run } = x; const o = x.opt(), r = s.placeOrder({ instrument: o, side: 1, type: 'MKT', lots: 1 } as any); expect(r.ok, J(r)).toBe(true); const k = s.positionsDetailed()[0].key, q0 = s.quote(o), stop = Math.round((q0.bid - off) * 20) / 20; const bad = s.mk.setExits(k, { sl: { v: stop, prem: true } }); expect(bad).toBeNull();
    let n = 0; while (s.positionsDetailed().length && n++ < 18_000_000 / per / speed) { run(per, per); if (s.positionsDetailed().length && per <= 100 && speed === 1) expect(s.quote(o).ltp, 'a trade at the stop is heard').toBeGreaterThan(stop); } const t = s.closedTrades()[0]; s.pause(); expect(t, `seed ${seed}: hit within five hours`).toBeDefined(); return { step: s.steps, exit: t.exit, why: t.exitWhy, stop, q: s.quote(o), at: t.closedAt };
  };
  it('a stop on the premium is hit by the first trade at its price, and sells at the bid', () => {
    for (let seed = 1; seed <= 8; seed++) { const t = trade(seed, 0.3, 100, 1); expect(t.why).toBe('Stop-loss hit'); expect(t.exit).toBeLessThanOrEqual(t.stop + 1e-9); expect(t.exit).toBe(t.q.bid); }
  });
  it('… at the same price and minute at every speed, and in a tab that slept', () => {
    for (const seed of [2, 3, 5, 6]) { const a = trade(seed, 0.6, 100, 1), same = (b: ReturnType<typeof trade>) => { expect([b.exit, b.at, b.why, b.stop]).toEqual([a.exit, a.at, a.why, a.stop]); }; same(trade(seed, 0.6, 100, 10)); same(trade(seed, 0.6, 1000, 1)); same(trade(seed, 0.6, 7000, 1)); same(trade(seed, 0.6, 100, 60)); }
  });
  it('nobody trades after the close: a stop that the last price of the day did not reach waits for the next morning', () => {
    let n = 0; for (let seed = 1; seed <= 14; seed++) {
      const { S: s, opt } = sim(seed); s.advance(7499 - s.steps); expect(s.atClose).toBe(false); const o = { ...opt(), expiry: s.expiryList()[1].d }; expect(s.placeOrder({ instrument: o, side: 1, type: 'MKT', lots: 1 } as any).ok).toBe(true); s.advance(1); expect(s.atClose).toBe(true); const q = s.quote(o), k = s.positionsDetailed()[0].key; if (q.ltp !== q.ask) continue; expect(s.mk.setExits(k, { sl: { v: q.bid, prem: true } })).toBeNull(); const day = s.dayStamp(); s.advance(1); const t = s.closedTrades()[0]; if (!t) continue; n++; expect(t.closedAt.startsWith(day)).toBe(false); expect(t.exit).toBe(s.quote(o).bid);
    } expect(n).toBeGreaterThan(1);
  });
  it('stays the same market: candles, volume and option trades', () => {
    const a = sim(5), b = sim(5); vi.useFakeTimers(); a.S.play(1); b.S.play(20); a.run(1_200_000); b.run(60_000); const n = Math.min(a.S.steps, b.S.steps); expect(n).toBeGreaterThan(400); a.S.advanceTo(Math.max(a.S.steps, b.S.steps)); b.S.advanceTo(a.S.steps); expect(b.S.steps).toBe(a.S.steps); expect(J(b.S.getHistory(1).slice(-90))).toBe(J(a.S.getHistory(1).slice(-90))); expect(J(b.S.mk.turnover())).toBe(J(a.S.mk.turnover())); expect(J(b.S.mk.options!.d)).toBe(J(a.S.mk.options!.d));
  });
  it('a market without option trades (one from before 0.42.0) and NAS100 know nothing of it', () => {
    const old = new SimSource(6); old.advance(60); const e = old.expiryList()[0].d, q = old.quote({ type: 'CE', strike: Math.round(old.mk.spot() / 50) * 50, expiry: e }); expect(old.mk.moves()).toBe(false); expect(q.ltp).toBe(q.mid);
  });
});

describe('Bar Replay', () => {
  const past = () => { const s = new SimSource(21); s.setControls({ ...SMART_DEFAULTS, ...REAL_SIZE, ...REAL_PRICES } as any); s.advance(20 * 500); return s; };
  it('the option trades at its bid and ask there too, tick by tick; the same moment shows the same', () => {
    const s = past(), r = new ReplaySource(s, 500_000), j = s.mk.idxOfG(s.mk.S.cursor) - 300; r.seek(j); const o = { type: 'CE' as const, strike: Math.round(r.mk.spot() / 50) * 50, expiry: r.expiryList()[0].d }, seen: string[] = []; let bid = 0; for (let i = 0; i < 600; i++) { r.rm.ticks(1); const q = r.quote(o); expect([q.bid, q.ask]).toContain(q.ltp); if (q.ltp === q.bid) bid++; seen.push(J(q)); } expect(bid).toBeGreaterThan(150); expect(bid).toBeLessThan(450);
    r.seek(j); for (let i = 0; i < 600; i++) { r.rm.ticks(1); if (i % 37 === 0) expect(J(r.quote(o))).toBe(seen[i]); } expect(TICKS).toBe(120);
  });
  it('opened next to a running market it leaves that one its own clock: books and last prices there go on moving between two steps', () => {
    vi.useFakeTimers(); const c = { now: 0 }, s = new SimSource(33, () => c.now); s.setControls({ ...SMART_DEFAULTS, ...REAL_SIZE, ...REAL_PRICES } as any); s.advance(400); const o = { type: 'CE' as const, strike: Math.round(s.mk.spot() / 50) * 50, expiry: s.expiryList()[0].d }, r = new ReplaySource(s, 500_000); r.seek(s.mk.idxOfG(s.mk.S.cursor) - 5); s.play(1);
    let books = 0, prices = 0, n = 0, step = s.steps, was = [J(s.book20(o)), s.quote(o).ltp] as const; for (let i = 0; i < 300; i++) { c.now += 200; s.pump(); const now = [J(s.book20(o)), s.quote(o).ltp] as const; if (s.steps === step) { n++; if (now[0] !== was[0]) books++; if (now[1] !== was[1]) prices++; } was = now; step = s.steps; } s.pause(); expect(n).toBeGreaterThan(200); expect(books / n).toBeGreaterThan(0.7); expect(prices / n).toBeGreaterThan(0.15);
  });
  it('a stop on the premium ends a trade at the same price, tick by tick or candle by candle', () => {
    const s = past(), go = (how: (r: ReplaySource) => void) => { const r = new ReplaySource(s, 500_000); r.seek(s.mk.idxOfG(s.mk.S.cursor) - 380); const o = { type: 'PE' as const, strike: Math.round(r.mk.spot() / 50) * 50, expiry: r.expiryList()[0].d }; expect(r.placeOrder({ instrument: o, side: 1, type: 'MKT', lots: 1 } as any).ok).toBe(true); const q = r.quote(o), stop = Math.round((q.bid - 2) * 20) / 20; expect(r.mk.setExits(r.positionsDetailed()[0].key, { sl: { v: stop, prem: true } })).toBeNull(); for (let i = 0; i < 60_000 && r.positionsDetailed().length; i++) how(r); const t = r.closedTrades()[0]; expect(t.exitWhy).toBe('Stop-loss hit'); expect(t.exit).toBeLessThanOrEqual(stop + 1e-9); return [t.exit, t.closedAt, stop]; };
    const a = go(r => { r.rm.ticks(1); }); expect(go(r => { r.rm.ticks(7); })).toEqual(a); expect(go(r => { r.rm.ticks(TICKS); })).toEqual(a); expect(go(r => { r.rm.forward(r.rm.curIdx() + 5); })).toEqual(a);
  });
});
