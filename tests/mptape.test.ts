import { describe, it, expect } from 'vitest';
import { DAY, DAY_STEPS, SPC, addDays, barsOf, dateOfDay, dayIndex, decodeSteps, encodeSteps, isTradingDay, makeDayTape, mpClock, nextTradingDay, tradingBefore } from '../src/core/mp/tape';
import { TapeEngine } from '../src/core/mp/TapeEngine';

// IST = UTC + 5:30. 22 Dec 2026 is a Tuesday; 25 Dec 2026 (Friday) is an NSE holiday.
const ist = (key: string, hh: number, mm: number, ss = 0) => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10), hh, mm, ss) - 330 * 60_000;

describe('Multiplayer calendar and clock (0.21.0)', () => {
  it('trading days follow NSE: weekends and holidays are closed', () => {
    expect(isTradingDay('2026-12-22')).toBe(true);
    expect(isTradingDay('2026-12-25')).toBe(false);          // Christmas
    expect(isTradingDay('2026-12-26')).toBe(false);          // Saturday
    expect(nextTradingDay('2026-12-24')).toBe('2026-12-28');
    expect(tradingBefore('2026-12-28')).toBe('2026-12-24');
    expect(dayIndex('2026-12-22', '2026-12-28')).toBe(3);    // 22, 23, 24, 28
    expect(dateOfDay('2026-12-22', 3)).toBe('2026-12-28');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('the clock: before the start, before 09:15, open (one step every 3 s), after 15:30, a holiday', () => {
    const S = '2026-12-22';
    expect(mpClock(ist('2026-12-21', 23, 50), S)).toMatchObject({ status: 'not_started', k: -1, next: S });
    expect(mpClock(ist(S, 9, 14, 59), S).status).toBe('not_started');
    expect(mpClock(ist(S, 9, 15, 0), S)).toMatchObject({ status: 'open', k: 0, step: 0 });
    expect(mpClock(ist(S, 9, 15, 3), S)).toMatchObject({ status: 'open', k: 0, step: 1 });
    expect(mpClock(ist(S, 10, 0, 0), S)).toMatchObject({ status: 'open', k: 0, step: 45 * SPC });
    expect(mpClock(ist(S, 15, 29, 59), S).step).toBe(DAY_STEPS - 1);
    expect(mpClock(ist(S, 15, 30, 0), S)).toMatchObject({ status: 'closed', k: 0, step: DAY_STEPS, next: '2026-12-23' });
    expect(mpClock(ist('2026-12-23', 8, 0), S)).toMatchObject({ status: 'pre', k: 0, step: DAY_STEPS, next: '2026-12-23' });
    expect(mpClock(ist('2026-12-25', 11, 0), S)).toMatchObject({ status: 'holiday', k: 2, next: '2026-12-28' });
    expect(mpClock(ist('2026-12-28', 9, 20), S)).toMatchObject({ status: 'open', k: 3, step: 5 * SPC });
    const c = mpClock(ist('2026-12-24', 16, 0), S);
    expect(c.toOpenMs).toBe(ist('2026-12-28', 9, 15) - ist('2026-12-24', 16, 0));
  });
});

describe('Multiplayer day tapes (0.21.0)', () => {
  const t0 = makeDayTape(123456, 0, '2026-12-22', 24000);
  it('a day is 7,500 steps that open with a gap from the previous close and are the same every time', () => {
    const s = decodeSteps(t0.open, t0.steps);
    expect(s.last.length).toBe(DAY_STEPS);
    expect(t0.prev).toBe(24000);
    expect(Math.abs(t0.open - 24000)).toBeLessThan(400);
    expect(t0.close).toBe(s.last[DAY_STEPS - 1]);
    expect(makeDayTape(123456, 0, '2026-12-22', 24000)).toEqual(t0);
    expect(makeDayTape(123457, 0, '2026-12-22', 24000).steps).not.toBe(t0.steps);       // another seed, another market
    expect(t0.steps.length).toBeLessThan(40_000);                                          // about 4 characters a step
    for (let i = 0; i < DAY_STEPS; i++) expect(s.hi[i] >= s.last[i] && s.lo[i] <= s.last[i]).toBe(true);
    const t1 = makeDayTape(123456, 1, '2026-12-23', t0.close);
    expect(t1.prev).toBe(t0.close);
  });
  it('encoding round-trips, also from the middle of a day and with large values', () => {
    const s = decodeSteps(t0.open, t0.steps);
    expect(encodeSteps(t0.open, s)).toBe(t0.steps);
    const part = encodeSteps(t0.open, s, 1000, 1300);
    expect(decodeSteps(s.last[999], part)).toEqual({ last: s.last.slice(1000, 1300), hi: s.hi.slice(1000, 1300), lo: s.lo.slice(1000, 1300), v: s.v.slice(1000, 1300) });
    const big = { last: [24300, 23900], hi: [24400, 24300], lo: [24000, 23700], v: [5000, 0] };
    expect(decodeSteps(24000, encodeSteps(24000, big))).toEqual(big);
    expect(() => encodeSteps(24000, { last: [24100], hi: [24050], lo: [24000], v: [1] })).toThrow(/bad tape value/);   // a high below the price is impossible
    expect(decodeSteps(24000, encodeSteps(24000, big))).toEqual(big);
  });
  it('the terminal\'s tape engine makes exactly the candles of the tape, step by step or from bars', () => {
    const s = decodeSteps(t0.open, t0.steps), bars = barsOf(t0.open, s);
    expect(bars.length).toBe(DAY);
    expect(bars[0][0]).toBe(t0.open);
    const a = new TapeEngine(24000);
    a.addSteps(0, 0, t0.open, encodeSteps(t0.open, s, 0, 1234));
    a.addSteps(0, 1234, t0.open, encodeSteps(t0.open, s, 1234, DAY_STEPS));
    expect(a.waiting).toBe(DAY_STEPS);
    for (let i = 0; i < DAY_STEPS; i++) a.fn.step();
    expect(a.candles.map(c => [c.o, c.h, c.l, c.c, c.v])).toEqual(bars);
    expect([a.step, a.last, a.candles[0].day, a.candles[374].m]).toEqual([DAY_STEPS, t0.close, 0, 374]);
    const b = new TapeEngine(24000);
    b.addBars(0, bars.slice(0, 100));
    b.addSteps(0, 100 * SPC, t0.open, encodeSteps(t0.open, s, 100 * SPC, 107 * SPC + 7));
    while (b.waiting) b.fn.step();
    const partial = barsOf(t0.open, s, 107 * SPC + 7, true);
    expect(b.candles.map(c => [c.o, c.h, c.l, c.c, c.v])).toEqual(partial);
    expect(b.next).toEqual({ day: 0, step: 107 * SPC + 7 });
    expect(() => b.addSteps(0, 5000, t0.open, 'xxxx')).toThrow(/tape gap/);
    // the next day continues with its own open
    const t1 = makeDayTape(123456, 1, '2026-12-23', t0.close), s1 = decodeSteps(t1.open, t1.steps);
    a.addSteps(1, 0, t1.open, encodeSteps(t1.open, s1, 0, 40));
    a.fn.step(); a.fn.step();
    expect([a.candles.length, a.candles[DAY].o, a.candles[DAY].day, a.candles[DAY].m, a.prevClose]).toEqual([DAY + 1, t1.open, 1, 0, t0.close]);
  });
});

describe('the terminal\'s Multiplayer market (0.21.0)', () => {
  it('history ends the trading day before the start; the live days are the competition\'s dates and prices', async () => {
    const { SimSource } = await import('../src/core/data/SimSource');
    const start = '2026-12-22', t0 = makeDayTape(777, 0, start, 24000), t1 = makeDayTape(777, 1, '2026-12-23', t0.close);
    const eng = new TapeEngine(24000);
    const src = new SimSource(42, () => 0, { engine: eng, histEnd: new Date(2026, 11, 21), endPrice: 24000 });
    const mk = src.mk;
    expect(mk.dlabel(mk.LIVE0 - 1)).toBe('21 Dec');                 // the last history day (Monday)
    expect(mk.dlabel(mk.LIVE0)).toBe('22 Dec');                     // competition day 0
    expect(mk.dlabel(mk.LIVE0 + 3)).toBe('28 Dec');                 // 25 Dec is a holiday
    expect(src.tick().spot).toBe(24000);
    const s0 = decodeSteps(t0.open, t0.steps);
    eng.addBars(0, barsOf(t0.open, s0));
    const s1 = decodeSteps(t1.open, t1.steps);
    eng.addBars(1, barsOf(t1.open, s1, 45 * SPC));
    eng.addSteps(1, 45 * SPC, t1.open, encodeSteps(t1.open, s1, 45 * SPC, 45 * SPC + 13));
    src.advance(eng.waiting);
    const t = src.tick();
    expect([t.date, t.spot, t.market]).toEqual(['23 Dec', s1.last[45 * SPC + 12], 'open']);
    expect(t.clock).toBe('10:00:39');                                // 45 minutes and 13 steps of 3 s
    const m1 = src.getHistory(1), last = m1[m1.length - 1];
    expect([last.d - mk.LIVE0, last.m, last.c]).toEqual([1, 45, s1.last[45 * SPC + 12]]);
    const d = src.getHistory('D');
    expect(d[d.length - 2].c).toBe(t0.close);
    expect(src.getOptionChain(2).rows.length).toBe(5);
    src.mk.A.orders.push({ id: 1, inst: { type: 'CE', K: 24000, exp: mk.LIVE0 + 2 }, side: 1, qty: 65, type: 'LMT', px: 1e6 });
    src.advance(0);
    expect(src.mk.A.orders.length).toBe(1);                          // never filled here: the gatekeeper fills Multiplayer orders
  });
});
