import { describe, it, expect } from 'vitest';
import { DAY_STEPS, barsOf, decodeSteps, encodeSteps, makeDayTape, dateOfDay } from '../src/core/mp/tape';
import { TapeEngine } from '../src/core/mp/TapeEngine';
import { MpMarket, advance, equity, newMpAccount, kOf, sOf, type TapeDay } from '../src/core/mp/fills';
import { historyTail } from '../src/core/mp/history';
import { SimSource } from '../src/core/data/SimSource';
import { place, setState, stateOf, newAccount } from '../src/core/sim/paper';

const START = '2026-12-22', HSEED = 4242, SEED = 99, P0 = 24000;
const tapes: TapeDay[] = [];
for (let k = 0; k < 3; k++) tapes.push(makeDayTape(SEED, k, dateOfDay(START, k), k ? tapes[k - 1].close : P0));
const tail = historyTail(HSEED, START, P0);
const server = () => new MpMarket(tail, START, k => tapes[k]);
/** A terminal in Multiplayer mode that has followed the market to step s of day k. */
function terminalAt(k: number, s: number) {
  const eng = new TapeEngine(P0);
  const src = new SimSource(HSEED, () => 0, { engine: eng, histEnd: new Date(2026, 11, 21), endPrice: P0 });
  for (let d = 0; d < k; d++) eng.addBars(d, barsOf(tapes[d].open, decodeSteps(tapes[d].open, tapes[d].steps)));
  const st = decodeSteps(tapes[k].open, tapes[k].steps);
  eng.addSteps(k, 0, tapes[k].open, encodeSteps(tapes[k].open, st, 0, s));
  src.advance(eng.waiting);
  return src;
}

describe('Multiplayer fills are the prices the terminal shows (0.21.1)', () => {
  it('the history tail ends at the start price, the day before the first day', () => {
    expect(tail.c.length).toBe(120);
    expect(tail.c[119]).toBe(P0);
    expect(tail.d[119]).toBe(-1);
  });
  for (const [k, s] of [[0, 1], [0, 37], [0, 20 * 30 + 7], [1, 3333], [2, DAY_STEPS - 25]] as const) {
    it(`same NIFTY, IV and option quotes at day ${k}, step ${s}`, () => {
      const src = terminalAt(k, s), mk = server().at(k, s), L = src.mk.LIVE0;
      expect(src.tick().spot).toBe(mk.spot());
      expect(src.mk.ivAtm()).toBeCloseTo(mk.ivAtm(), 12);
      expect(src.expiryList().map(e => e.d - L)).toEqual(mk.expiries().map(e => e.d));
      for (const e of src.expiryList().slice(0, 3)) for (const dK of [-300, -50, 0, 100, 250]) for (const type of ['CE', 'PE'] as const) {
        const K = Math.round(mk.spot() / 50) * 50 + dK;
        const a = src.mk.quote({ type, K, exp: e.d }), b = mk.quote({ type, K, exp: e.d - L });
        expect([b.bid, b.ask, b.ltp]).toEqual([a.bid, a.ask, a.ltp]);
      }
      expect(mk.stamp()).toBe(src.mk.dlabel(src.mk.now().d) + ' ' + src.mk.hhmm(src.mk.now().m));
    });
  }
});

describe('Multiplayer accounts on the gatekeeper (0.21.1)', () => {
  it('a market order fills at the ask now; a NIFTY-level stop fills later, even with nobody watching', () => {
    const mk = server(), a = newMpAccount('p1', 'Rahul', 65, 500000, 0);
    const G0 = 1 * DAY_STEPS + 900;                                // day 1, 10:00
    expect(advance(a, mk, G0)).toEqual([]);                        // nothing to do yet
    mk.atG(G0);
    const exp = mk.expiries()[0].d, K = Math.round(mk.spot() / 50) * 50, q = mk.quote({ type: 'CE', K, exp });
    const A = newAccount(65, 500000); setState(A, a.state);
    expect(place(A, mk, { inst: { type: 'CE', K, exp }, side: 1, lots: 2, type: 'MKT', ulSL: mk.spot() - 15, ulTP: mk.spot() + 1000, src: 'Ticket' })).toBeNull();
    a.state = stateOf(A);
    expect(A.pos[`${exp}|${K}|CE`]).toMatchObject({ q: 130, avg: q.ask });
    expect(A.orders.map((o: { type: string }) => o.type)).toEqual(['ULX', 'ULX']);
    // the gatekeeper plays the steps that follow, until NIFTY trades 15 points lower
    const st1 = decodeSteps(tapes[1].open, tapes[1].steps);
    const hit = st1.lo.findIndex((lo, i) => i >= 900 && lo <= mk.spot() - 15);
    const fills = advance(a, mk, 1 * DAY_STEPS + DAY_STEPS);
    if (hit >= 0) {
      expect(fills.length).toBe(1);
      expect(fills[0]).toMatchObject({ side: -1, qty: 130, why: 'Nifty stop level hit' });
      const B = newAccount(65, 500000); setState(B, a.state);
      expect(B.closed[0].exitWhy).toBe('Nifty stop level hit');
      expect(B.closed[0].spotOut).toBe(st1.last[hit]);              // the step that traded through the level
    }
    expect(a.upTo).toBe(2 * DAY_STEPS);
    expect(kOf(a.upTo)).toBe(1); expect(sOf(a.upTo)).toBe(DAY_STEPS);
  });
  it('equity: capital + closed P&L − charges + open P&L', () => {
    const mk = server().at(1, 1200), a = newMpAccount('p2', 'Neha', 65, 500000, 1 * DAY_STEPS + 1200);
    expect(equity(a, mk)).toBe(500000);
    const A = newAccount(65, 500000); setState(A, a.state);
    const exp = mk.expiries()[0].d, K = Math.round(mk.spot() / 50) * 50;
    place(A, mk, { inst: { type: 'PE', K, exp }, side: 1, lots: 1, type: 'MKT' }); a.state = stateOf(A);
    const q = mk.quote({ type: 'PE', K, exp });
    expect(equity(a, mk)).toBeCloseTo(500000 + (q.ltp - q.ask) * 65, 2);
  });
});
