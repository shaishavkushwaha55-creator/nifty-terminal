import { describe, it, expect } from 'vitest';
import { makeMarket, type Bar } from '../src/core/sim/market';
import { ivAtMinute, ivAtmAt, optionQuote } from '../src/core/sim/pricing';
import { TapeEngine } from '../src/core/mp/TapeEngine';
import { MP_HISTORY, barsOf, decodeSteps, encodeSteps, makeDayTape } from '../src/core/mp/tape';
import { makeReplay, minutePath } from '../src/core/sim/replay';

/* eslint-disable @typescript-eslint/no-explicit-any */
const OPT = { histDays: 250, intraDays: 60, history: 'realistic' as const };
const TFS = [1, 5, 15, 60, 240, 'D', 'W', 'M'] as const;
// two live sessions, a third one in progress, stopped inside a minute (the market's own past cursor is the reference)
const LIVE_STEPS = (2 * 375 + 130 - 30) * 20 + 7;
const build = () => { const mk = makeMarket(4242, OPT); mk.liveSteps(LIVE_STEPS); mk.expiries(); return mk; };
const mk = build(), ref = build();
const rng = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();

/** Same candles: every one's numbers, and the last three in full (footprint, events, minutes inside). */
function sameBars(a: { bars: Bar[]; n: number }, b: { bars: Bar[]; n: number }) {
  if (a.n !== b.n) return `count ${a.n} vs ${b.n}`;
  for (let i = 0; i < a.n; i++) { const x = a.bars[i], y = b.bars[i]; for (const k of ['g', 'd', 'm', 'o', 'h', 'l', 'c', 'v'] as const) if (x[k] !== y[k]) return `bar ${i} ${k}: ${x[k]} vs ${y[k]}`; }
  return JSON.stringify(a.bars.slice(Math.max(0, a.n - 3), a.n)) === JSON.stringify(b.bars.slice(Math.max(0, b.n - 3), b.n)) ? '' : 'last candles differ inside';
}

describe('bar replay (0.27.0)', () => {
  const rp = makeReplay(mk, { capital: 500_000 });
  const L = rp.last();

  it('shows exactly what the market showed at that moment: candles on every timeframe, price, clock, IV, expiries, option prices', () => {
    const picks = [rp.FIRST, L, L - 1, mk.INTRA0 ? 375 * 20 + 374 : 0, 375 * 30, 375 * 60 + 200, 375 * 61 + 374, 375 * 62 + 3];
    for (let k = 0; k < 18; k++) picks.push(rp.FIRST + Math.floor(rng() * (L - rp.FIRST)));
    for (const j of picks) {
      rp.seek(j); const g = mk.M[j].g as number; ref.setCursor(g);
      expect(rp.S.cursor).toBe(g);
      for (const tf of TFS) expect([j, tf, sameBars(rp.bars(tf), ref.bars(tf) as any)]).toEqual([j, tf, '']);
      expect(rp.now()).toEqual(ref.now()); expect(rp.spot()).toBe(ref.spot()); expect(rp.prevClose()).toBe(ref.prevClose());
      expect(rp.ivAtm()).toBeCloseTo(ref.ivAtm(), 12);
      expect(rp.expiries()).toEqual(ref.expiries());
      const ex = rp.expiries(), K = Math.round(rp.spot() / 50) * 50;
      for (const e of [ex[0], ex[ex.length - 1]]) for (const type of ['CE', 'PE'] as const) expect(rp.quote({ type, K: K + 100, exp: e.d })).toEqual(ref.quote({ type, K: K + 100, exp: e.d }));
      expect(rp.chain(ex[0].d, 3)).toEqual(ref.chain(ex[0].d, 3));
    }
  });

  it('nothing from the future: changing every later candle changes nothing the replay shows', () => {
    const m2 = build(), r2 = makeReplay(m2, { capital: 500_000 }), j = 375 * 40 + 123;
    const see = () => { r2.seek(j); return JSON.stringify([TFS.filter(t => t !== 1).map(t => r2.bars(t).bars.slice(-4)), r2.bars(1).n, r2.spot(), r2.ivAtm(), r2.prevClose(), r2.chain(r2.expiries()[0].d, 4)]); };
    const before = see();
    for (let k = j + 1; k < m2.M.length; k++) { const b = m2.M[k]; b.o += 700; b.h += 900; b.l += 500; b.c += 800; b.v *= 3; }
    const fresh = makeReplay(m2, { capital: 500_000 }); fresh.seek(j);
    expect(see()).toBe(before);
    expect(JSON.stringify([fresh.spot(), fresh.ivAtm(), fresh.bars('D').bars.slice(-1)])).toBe(JSON.stringify([r2.spot(), r2.ivAtm(), r2.bars('D').bars.slice(-1)]));
  });

  it('the live market and its account stay as they are while a replay trades', () => {
    const live = () => JSON.stringify([mk.S.cursor, mk.M.length, mk.eng.step, mk.paperState(), mk.spot(), mk.bars(5).n]);
    const before = live(), r = makeReplay(mk, { capital: 500_000 });
    r.seek(375 * 45 + 60);
    const e = r.expiries()[0].d, K = Math.round(r.spot() / 50) * 50;
    expect(r.place({ inst: { type: 'CE', K, exp: e }, side: 1, lots: 2, type: 'MKT' })).toBeNull();
    r.forward(375 * 45 + 200); r.closePos(Object.keys(r.A.pos)[0]);
    expect(r.A.closed.length).toBe(1);
    expect(live()).toBe(before);
    expect(() => (r as any).liveSteps(1)).toThrow();
  });

  it('candle ends, one candle back, and the last finished minute (the minute in progress is not a candle)', () => {
    const at = (d: number, m: number) => mk.idxOfG(d * 375 + m), d0 = mk.INTRA0 + 10;
    expect(L).toBe(mk.M.length - 2);                                                    // stopped inside a minute
    rp.seek(at(d0, 7));
    expect(rp.candleEnd(5, at(d0, 8))).toBe(at(d0, 9)); expect(rp.candleStart(5, at(d0, 7))).toBe(at(d0, 5));
    expect(rp.candleEnd(240, at(d0, 250))).toBe(at(d0, 374)); expect(rp.candleEnd('D', at(d0, 1))).toBe(at(d0, 374));
    expect(rp.backTarget(5)).toBe(at(d0, 4)); expect(rp.backTarget('D')).toBe(at(d0 - 1, 374));
    expect(rp.candleEnd(60, L + 50)).toBe(L); rp.forward(L + 500); expect(rp.curIdx()).toBe(L);
    { const m = makeMarket(4242, OPT), r = makeReplay(m, { capital: 1 }); m.liveSteps(40);   // exactly at a minute's end: that candle is finished
      const n = m.M.length - 1, c = JSON.stringify(m.M[n]); expect(r.last()).toBe(n); m.liveSteps(1); expect([JSON.stringify(m.M[n]) === c, r.last()]).toEqual([true, n]); }
    const w = rp.candleEnd('W', at(d0, 0)); expect(mk.M[w].m).toBe(374);
    expect(mk.days[mk.M[w].d].getDay()).toBeGreaterThanOrEqual(mk.days[d0].getDay());
    rp.seek(rp.FIRST); expect(rp.backTarget(5)).toBeNull();                              // the first day: no way back
  });
});

describe('replay on the Multiplayer tape', () => {
  it('stands on the last finished minute of the shared market, follows it as steps arrive, and matches its own past', () => {
    const k0 = '2026-12-21', price0 = 24_000, eng = new TapeEngine(price0);
    const mm = makeMarket(99, { ...MP_HISTORY, engine: eng as any, histEnd: new Date(2026, 11, 18), endPrice: price0, remoteFills: true });
    const r = makeReplay(mm, { capital: 500_000 });
    expect(r.last()).toBe(mm.M.length - 1);                                              // before the first step: the end of the history
    const day = makeDayTape(5, 0, k0, price0), st = decodeSteps(day.open, day.steps), all = barsOf(day.open, st), n0 = mm.M.length;
    eng.addSteps(0, 0, day.open, encodeSteps(day.open, st, 0, 50));
    mm.liveSteps(eng.waiting); mm.expiries();
    expect([mm.M.length - n0, r.last() - n0]).toEqual([3, 1]);                           // 50 steps = 2 finished minutes and a third in progress
    r.forward(1e9); expect([r.curIdx() - n0, r.spot()]).toEqual([1, all[1][3]]);          // never the minute in progress
    expect(mm.days[mm.LIVE0].getDate()).toBe(21);
    mm.S.cursor = mm.M[r.curIdx()].g; for (const tf of TFS) expect([tf, sameBars(r.bars(tf), mm.bars(tf) as any)]).toEqual([tf, '']);
  });
});

describe('replay trading', () => {
  /** A market whose next minutes are written by the test. */
  const start = 375 * 50 + 30;
  function set(next: [number, number, number, number][]) {
    const m = build(), r = makeReplay(m, { capital: 500_000 }); r.seek(start);
    const s = r.spot(); next.forEach(([o, h, l, c], k) => Object.assign(m.M[start + 1 + k], { o: s + o, h: s + h, l: s + l, c: s + c }));
    return { m, r, s, exp: r.expiries()[1].d, K: Math.round(s / 50) * 50 };
  }
  const buy = (x: ReturnType<typeof set>, o: any) => x.r.place({ inst: { type: 'CE', K: x.K, exp: x.exp }, side: 1, lots: 1, type: 'MKT', ...o });

  it('inside a minute: the nearer extreme first, so the stop or the target that price reached first wins', () => {
    expect(minutePath({ o: 100, h: 150, l: 90, c: 110 })).toEqual([100, 90, 150, 110]);
    expect(minutePath({ o: 100, h: 110, l: 60, c: 90 })).toEqual([100, 110, 60, 90]);
    const a = set([[0, 50, -10, 10]]); buy(a, { ulTP: a.s + 40, ulSL: a.s - 8 }); a.r.forward(start + 1);
    expect([a.r.A.closed.length, a.r.A.closed[0].exitWhy, a.r.A.closed[0].spotOut]).toEqual([1, 'Nifty stop level hit', a.s - 8]);
    const b = set([[0, 45, -60, 0]]); buy(b, { ulTP: b.s + 40, ulSL: b.s - 50 }); b.r.forward(start + 1);
    expect([b.r.A.closed[0].exitWhy, b.r.A.closed[0].spotOut]).toEqual(['Nifty target level hit', b.s + 40]);
    expect(b.r.A.orders.length).toBe(0);                                                 // the other side of the bracket is gone
  });
  it('an exit fills at the option price of its level, not of the minute\'s close', () => {
    const a = set([[0, 5, -1, 4], [4, 60, 3, 58]]); buy(a, { ulTP: a.s + 30, ulSL: a.s - 40 }); a.r.forward(start + 2);
    const c = a.r.A.closed[0]; expect([c.exitWhy, c.spotOut]).toEqual(['Nifty target level hit', a.s + 30]);
    // exactly the bid at that level with what was known then: the minute's close so far is the level itself, not its later close
    const i = start + 2, M = a.m.M, close = (j: number) => (j === i ? a.s + 30 : M[j].c) as number, day = (j: number) => M[j].d as number;
    const atm = ivAtmAt(i, k => ivAtMinute(k, close, day));
    expect(c.exit).toBe(optionQuote('CE', a.K, a.exp, a.s + 30, M[i].d, M[i].m, atm).bid);
    expect(a.r.quote({ type: 'CE', K: a.K, exp: a.exp }).bid - c.exit).toBeGreaterThan(5);   // the minute closed 28 points higher
  });
  it('a gap over the stop fills at the open, not at the stop', () => {
    const a = set([[-70, -60, -90, -80]]); buy(a, { ulSL: a.s - 20 }); a.r.forward(start + 1);
    expect(a.r.A.closed[0].spotOut).toBe(a.s - 70);
  });
  it('limit and stop orders on the premium', () => {
    const a = set([[0, 2, -40, -30], [-30, 30, -31, 28]]);
    const q0 = a.r.quote({ type: 'CE', K: a.K, exp: a.exp }), lim = Math.round((q0.ask - 8) * 20) / 20;
    expect(a.r.place({ inst: { type: 'CE', K: a.K, exp: a.exp }, side: 1, lots: 1, type: 'LMT', px: lim })).toBeNull();
    a.r.forward(start + 1);
    const p = Object.values(a.r.A.pos)[0] as any; expect(p.q).toBe(65); expect(p.avg).toBeLessThanOrEqual(lim); expect(p.avg).toBeGreaterThan(lim - 1.5);
    const trig = Math.round((a.r.quote({ type: 'CE', K: a.K, exp: a.exp }).ltp + 10) * 20) / 20;
    expect(a.r.place({ inst: { type: 'CE', K: a.K, exp: a.exp }, side: -1, lots: 1, type: 'LMT', px: trig })).toBeNull();
    a.r.forward(start + 2); expect(a.r.A.closed.length).toBe(1); expect(a.r.A.closed[0].exit).toBeGreaterThanOrEqual(trig);
  });
  it('an option held to its expiry is settled at 15:30 of that day at its intrinsic value', () => {
    const m = build(), r = makeReplay(m, { capital: 500_000 }); r.seek(start);
    const e = r.expiries()[0].d, K = Math.round(r.spot() / 50) * 50 - 100;
    expect(r.place({ inst: { type: 'CE', K, exp: e }, side: 1, lots: 1, type: 'MKT' })).toBeNull();
    const end = m.idxOfG(e * 375 + 374); r.forward(end - 1); expect(r.A.closed.length).toBe(0);
    r.forward(end + 5);
    expect([r.A.closed.length, r.A.closed[0].exitWhy, r.A.closed[0].exit]).toEqual([1, 'Expiry settlement (intrinsic value)', Math.max(0, m.M[end].c - K)]);
  });
  it('no way back past a trade; no jump with a position open; stamps carry the year; a saved replay goes on where it was', () => {
    const m = build(), r = makeReplay(m, { capital: 500_000 }); r.seek(start);
    expect(r.backTarget(5)).not.toBeNull();
    const e = r.expiries()[0].d, K = Math.round(r.spot() / 50) * 50;
    r.place({ inst: { type: 'PE', K, exp: e }, side: 1, lots: 1, type: 'MKT' });
    expect(r.lockIndex()).toBe(start); expect(r.backTarget(5)).toBeNull(); expect(() => r.seek(start + 9)).toThrow();
    const d = m.days[m.M[start].d], yy = String(d.getFullYear()).slice(2);
    expect((Object.values(r.A.pos)[0] as any).t0).toBe(`${m.dlabel(m.M[start].d)} '${yy} ${m.hhmm(m.M[start].m + 1)}`);
    r.forward(start + 25); expect(r.backTarget(5)).not.toBeNull();                      // forward again: back is allowed up to the trade
    const s = JSON.parse(JSON.stringify(r.state())), r2 = makeReplay(m, { capital: 500_000 }); r2.restore(s);
    expect([r2.curIdx(), r2.lockIndex(), JSON.stringify(r2.paperState())]).toEqual([start + 25, start, JSON.stringify(r.paperState())]);
    r2.closePos(Object.keys(r2.A.pos)[0]); expect(r2.lockIndex()).toBe(start + 25);
    expect(r2.A.closed[0].closedAt).toContain(`'${yy} `);
  });
});
