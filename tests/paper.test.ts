import { describe, it, expect } from 'vitest';
import { SimSource } from '../src/core/data/SimSource';
import { fillFees, futuresCharges, roundTripCharges } from '../src/core/calc/charges';
import { MemoryStore } from '../src/core/storage/Store';
import { loadDoc, saveDoc } from '../src/core/storage/docs';
import { PATHS, SIM_WORLD } from '../src/core/storage/schemas';

const SEED = 20261220;
function live() {
  const s = new SimSource(SEED, () => 0);
  s.advance(60);                       // a few minutes into the first live session
  return s;
}
const atmCE = (s: SimSource) => ({ type: 'CE' as const, strike: s.getOptionChain(0).atm, expiry: s.expiryList()[0].d });

describe('paper trading', () => {
  it('a market buy fills at the ask and uses paper cash', () => {
    const s = live(), inst = atmCE(s), q = s.quote(inst), before = s.getBalance().available;
    const r = s.placeOrder({ instrument: inst, side: 1, lots: 2, type: 'MKT' });
    expect(r).toEqual({ ok: true, message: null });
    const [p] = s.positionsDetailed();
    expect(p.qty).toBe(130);
    expect(p.avg).toBe(q.ask);
    expect(Math.abs(before - s.getBalance().available - q.ask * 130 - p.paid)).toBeLessThanOrEqual(1);   // balance is shown in whole rupees; the charges of the buy are paid with it (0.41.0)
    expect(p.paid).toBeCloseTo(fillFees('CE', 1, q.ask * 130).reduce((a, x) => a + x, 0), 6);
  });

  it('closing a position records the trade: points, rupees and Zerodha charges', () => {
    const s = live(), inst = atmCE(s);
    s.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'MKT' });
    const entry = s.positionsDetailed()[0].avg;
    s.advance(200);
    const exitBid = s.quote(inst).bid;
    expect(s.exitPosition(s.positionsDetailed()[0].key)).toBeNull();
    expect(s.positionsDetailed()).toHaveLength(0);
    const [c] = s.closedTrades();
    expect(c.dir).toBe(1);
    expect(c.qty).toBe(65);
    expect(c.lots).toBe(1);
    expect(c.entry).toBeCloseTo(entry, 2);
    expect(c.exit).toBe(exitBid);
    expect(c.pts).toBeCloseTo(exitBid - entry, 2);
    expect(c.gross).toBeCloseTo((exitBid - entry) * 65, 2);
    expect(c.charges).toBeCloseTo(roundTripCharges(entry, exitBid, 65).total, 2);
    expect(c.exitWhy).toBe('Manual exit');
    expect(c.openedAt).toMatch(/^\d\d \w{3} \d\d:\d\d$/);
  });

  it('a short option trade is charged with the sell first and the buy back later', () => {
    const s = live(), inst = atmCE(s);
    s.placeOrder({ instrument: inst, side: -1, lots: 1, type: 'MKT' });
    const entry = s.positionsDetailed()[0].avg;
    s.advance(100);
    s.exitPosition(s.positionsDetailed()[0].key);
    const [c] = s.closedTrades();
    expect(c.dir).toBe(-1);
    expect(c.pts).toBeCloseTo(entry - c.exit, 2);
    expect(c.charges).toBeCloseTo(roundTripCharges(c.exit, entry, 65).total, 2);
  });

  it('futures trades are charged with the futures rates (0.30.0)', () => {
    const s = live();
    s.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' });
    s.advance(40);
    s.exitPosition('FUT');
    const [c] = s.closedTrades();
    expect(c.charges).toBeCloseTo(futuresCharges(c.entry, c.exit, 65).total, 2);
    s.placeOrder({ instrument: { type: 'FUT' }, side: -1, lots: 2, type: 'MKT' });
    s.advance(40);
    s.exitPosition('FUT');
    const [d] = s.closedTrades();
    expect(d.charges).toBeCloseTo(futuresCharges(d.exit, d.entry, 130).total, 2);       // sold first, bought back later
  });

  it('a bracket on premium: one side fills, the other is cancelled', () => {
    const s = live(), inst = atmCE(s), ask = s.quote(inst).ask;
    s.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'MKT', bracket: { target: ask + 3, stop: ask - 3 } });
    expect(s.openOrders().map(o => [o.type, o.exit])).toEqual([['LMT', true], ['SL', true]]);
    for (let i = 0; i < 300 && s.positionsDetailed().length; i++) s.advance(5);
    expect(s.positionsDetailed()).toHaveLength(0);
    expect(s.openOrders()).toHaveLength(0);
    expect(['Target hit', 'Stop-loss hit']).toContain(s.closedTrades()[0].exitWhy);
  });

  it('a bracket on NIFTY levels exits when NIFTY reaches the level', () => {
    const s = live(), inst = atmCE(s), spot = s.tick().spot;
    s.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'MKT', bracket: { niftyTarget: spot + 4, niftyStop: spot - 4 } });
    for (let i = 0; i < 400 && s.positionsDetailed().length; i++) s.advance(5);
    expect(s.positionsDetailed()).toHaveLength(0);
    expect(['Nifty target level hit', 'Nifty stop level hit']).toContain(s.closedTrades()[0].exitWhy);
  });

  it('limit orders wait; cancel removes them', () => {
    const s = live(), inst = atmCE(s), ltp = s.quote(inst).ltp;
    expect(s.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'LMT', price: Math.max(0.05, Math.round(ltp * 0.5)) }).ok).toBe(true);
    expect(s.positionsDetailed()).toHaveLength(0);
    const [o] = s.openOrders();
    expect(o.type).toBe('LMT');
    s.cancelOrder(o.id);
    expect(s.openOrders()).toHaveLength(0);
  });

  it('refuses orders it cannot honour, in plain English', () => {
    const s = live(), inst = atmCE(s);
    expect(s.placeOrder({ instrument: inst, side: 1, lots: 0, type: 'MKT' }).message).toBe('Enter 1 to 200 lots.');
    expect(s.placeOrder({ instrument: inst, side: 1, lots: 200, type: 'MKT' }).message).toMatch(/^Not enough paper balance/);
    expect(s.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'SL', trigger: 0.05 }).message).toBe('A buy stop order needs a trigger above the LTP.');
    s.advance(375 * 20 - (s.steps % (375 * 20)));                 // run to 15:30
    expect(s.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'MKT' }).message).toMatch(/market is closed/);
  });

  it('tells the terminal to save after orders and after fills', () => {
    const s = live(), inst = atmCE(s);
    let saves = 0; s.onPaper = () => { saves++; };
    s.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'MKT', bracket: { target: s.quote(inst).ask + 2, stop: s.quote(inst).ask - 2 } });
    expect(saves).toBe(1);
    for (let i = 0; i < 300 && s.positionsDetailed().length; i++) s.advance(5);
    expect(saves).toBe(2);                                         // the bracket exit
    s.advance(100);
    expect(saves).toBe(2);                                         // nothing changed, nothing to save
  });

  it('positions, orders and closed trades come back after a reload, on any device', async () => {
    const a = live(), inst = atmCE(a);
    a.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'MKT' });
    a.advance(50); a.exitPosition(a.positionsDetailed()[0].key);
    a.placeOrder({ instrument: { ...inst, type: 'PE' }, side: 1, lots: 3, type: 'MKT', bracket: { stop: 1 } });
    a.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'LMT', price: 0.5 });
    const store = new MemoryStore();
    await saveDoc(store, SIM_WORLD, PATHS.world, { ...SIM_WORLD.defaults(), seed: SEED, steps: a.steps, actions: a.actions, paper: a.paperSnapshot() });

    const w = (await loadDoc(store, SIM_WORLD, PATHS.world)).data;
    const b = new SimSource(w.seed, () => 0);
    b.replay(w.steps, w.actions); b.restorePaper(w.paper);
    expect(b.steps).toBe(a.steps);
    expect(b.positionsDetailed().map(p => [p.key, p.qty, p.avg])).toEqual(a.positionsDetailed().map(p => [p.key, p.qty, p.avg]));
    expect(b.openOrders()).toEqual(a.openOrders());
    expect(b.closedTrades()).toEqual(a.closedTrades());
    expect(b.getBalance().available).toBe(a.getBalance().available);
    // new orders continue the same numbering
    b.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'LMT', price: 0.5 });
    a.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'LMT', price: 0.5 });
    expect(b.openOrders().map(o => o.id)).toEqual(a.openOrders().map(o => o.id));
  });

  it('an old saved market without a paper account still opens (empty account)', async () => {
    const store = new MemoryStore();
    await saveDoc(store, SIM_WORLD, PATHS.world, { seed: SEED, steps: 200, createdAt: 'x', engine: 'smart@1', actions: [] } as never);
    const w = (await loadDoc(store, SIM_WORLD, PATHS.world)).data;
    const s = new SimSource(w.seed, () => 0);
    s.replay(w.steps, w.actions); s.restorePaper(w.paper);
    expect(s.positionsDetailed()).toEqual([]);
    expect(s.closedTrades()).toEqual([]);
  });
});

describe('paper fills follow the market path (0.15.1)', () => {
  /** Every step of the same seed, run alone: the last price and the lowest and highest price traded inside the step. */
  function path(steps: number) {
    const s = live(), out: { step: number; last: number; lo: number; hi: number }[] = [];
    const mk = (s as any).mk;
    for (let i = 0; i < steps; i++) { mk.liveSteps(1); out.push({ step: mk.eng.step, last: mk.eng.last, lo: mk.eng.loStep, hi: mk.eng.hiStep }); }
    return out;
  }

  it('a NIFTY stop fires on a price traded inside a step, even when the step ends above it', () => {
    const p = path(1500);
    // a step whose low dips at least 1 point below both its own last price and the one before, the first time ever
    // the market goes that low
    const lvl = (i: number) => Math.round((p[i].lo + Math.min(p[i].last, p[i - 1].last)) / 2 * 100) / 100;
    const k = p.findIndex((x, i) => i > 0 && x.lo < Math.min(x.last, p[i - 1].last) - 1 && p.findIndex(y => y.lo <= lvl(i)) === i);
    expect(k).toBeGreaterThan(0);
    const level = lvl(k);
    const s = live(), mk = (s as any).mk;
    mk.liveSteps(k);                                            // to just before that step
    expect(mk.eng.last).toBeGreaterThan(level);
    s.placeOrder({ instrument: atmCE(s), side: 1, lots: 1, type: 'MKT', bracket: { niftyStop: level } });
    s.advance(1);
    expect(mk.eng.last).toBeGreaterThan(level);                 // the step ended above the stop…
    expect(s.positionsDetailed().length).toBe(0);               // …but a trade inside it reached the stop: closed
    expect(mk.A.trades[0].why).toBe('Nifty stop level hit');
    expect(mk.A.closed[0].spotOut).toBe(p[k].last);              // filled at the end of that very step
  });

  it('a NIFTY stop crossed and recrossed inside one fast batch still fires, at the step it was first reached', () => {
    const p = path(3000);
    const s0 = live(), start = (s0 as any).mk.eng.last;
    // the lowest point of the path, and a level just above it that the market came back above afterwards
    let iMin = 0; p.forEach((x, i) => { if (x.lo < p[iMin].lo) iMin = i; });
    const level = p[iMin].lo + 0.5;
    expect(level).toBeLessThan(start);
    expect(p[p.length - 1].last).toBeGreaterThan(level);        // the batch ends back above the stop
    const s = live(), mk = (s as any).mk;
    s.placeOrder({ instrument: atmCE(s), side: 1, lots: 1, type: 'MKT', bracket: { niftyStop: level } });
    s.advance(3000);                                             // one batch, like 3,600x
    const exit = mk.A.closed[0];
    expect(exit?.exitWhy).toBe('Nifty stop level hit');
    const first = p.findIndex(x => x.lo <= level);
    expect(exit.spotOut).toBe(p[first].last);                    // at the first step that reached it, not at the end
    expect(mk.A.closed.length).toBe(1);
  });

  it('option prices do not depend on how often they are read', () => {
    const a = live(), b = live(), inst = atmCE(a);
    for (let i = 0; i < 40; i++) {
      a.advance(10);
      for (let r = 0; r < 25; r++) a.quote(inst);               // a screen that asks often (an open chain)
      b.advance(10);                                             // one that asks rarely
    }
    expect(a.quote(inst)).toEqual(b.quote(inst));
  });
});

// ----- 0.30.0: found while testing the terminal like a user -----
describe('money and exits stay right (0.30.0)', () => {
  const balance = (s: SimSource) => s.getBalance().available;
  it('the balance is after charges: capital + result − charges − premium of what is held', () => {
    const s = live(), inst = atmCE(s);
    s.placeOrder({ instrument: inst, side: 1, lots: 4, type: 'MKT' });
    s.advance(100);
    s.placeOrder({ instrument: inst, side: -1, lots: 1, type: 'MKT' });            // a part of it is sold
    const [c] = s.closedTrades(), [p] = s.positionsDetailed();
    expect(p.lots).toBe(3);
    expect(balance(s)).toBe(Math.round(500000 + c.gross - (c.charges as number) - p.paid - p.avg * p.qty));
    s.exitPosition(p.key);
    const all = s.closedTrades(); expect(all).toHaveLength(2);
    expect(balance(s)).toBe(Math.round(500000 + all.reduce((a, x) => a + x.gross - (x.charges as number), 0)));
  });
  it('an account saved before 0.30.0: the charges of its trades count from now on', () => {
    const a = live(), inst = atmCE(a); a.placeOrder({ instrument: inst, side: 1, lots: 2, type: 'MKT' }); a.advance(60); a.exitPosition(a.positionsDetailed()[0].key);
    const snap = JSON.parse(JSON.stringify(a.paperSnapshot())); delete snap.state.ch;
    const b = live(); b.restorePaper(snap); expect(balance(b)).toBe(balance(a));
  });
  it('after a part was sold by hand, target and stop cover only what is left, and never open a new position', () => {
    const s = live(), inst = atmCE(s), ask = s.quote(inst).ask;
    s.placeOrder({ instrument: inst, side: 1, lots: 5, type: 'MKT', bracket: { target: ask + 4, stop: ask - 4 } });
    s.placeOrder({ instrument: inst, side: -1, lots: 3, type: 'MKT' });
    expect(s.openOrders().map(o => o.qty)).toEqual([130, 130]);                    // 2 of 5 lots
    for (let i = 0; i < 600 && s.openOrders().length; i++) s.advance(5);
    expect(s.positionsDetailed()).toHaveLength(0); expect(s.closedTrades()[0].lots).toBe(2);
  });
  it('an order that only closes gets no target or stop; one that turns the position gets them for the new part', () => {
    const s = live(), inst = atmCE(s), q = s.quote(inst);
    s.placeOrder({ instrument: inst, side: 1, lots: 3, type: 'MKT' });
    s.placeOrder({ instrument: inst, side: -1, lots: 2, type: 'MKT', bracket: { target: q.bid - 5, stop: q.bid + 5 } });
    expect(s.openOrders()).toHaveLength(0); expect(s.positionsDetailed()[0].lots).toBe(1);
    s.placeOrder({ instrument: inst, side: -1, lots: 3, type: 'MKT', bracket: { target: q.bid - 5, stop: q.bid + 5 } });
    expect(s.positionsDetailed()[0].lots).toBe(-2); expect(s.openOrders().map(o => [o.side, o.qty])).toEqual([[1, 130], [1, 130]]);
  });
  it('a second entry with its own target: one target and one stop count for the whole position (0.35.0)', () => {
    const s = live(), inst = atmCE(s), ask = s.quote(inst).ask, far = { target: ask + 60, stop: Math.max(0.05, ask - 60) };
    s.placeOrder({ instrument: inst, side: 1, lots: 2, type: 'MKT', bracket: far }); s.placeOrder({ instrument: inst, side: 1, lots: 3, type: 'MKT', bracket: { target: ask + 61 } });
    s.placeOrder({ instrument: inst, side: -1, lots: 1, type: 'MKT' });
    expect(s.openOrders().map(o => [o.price ?? o.trigger, o.qty / 65])).toEqual([[far.stop, 4], [ask + 61, 4]]);      // the newest target and the only stop, for the 4 lots that are left
  });
  it('waiting buy orders keep their money: two of them cannot spend the same cash', () => {
    const s = live(), inst = atmCE(s), q = s.quote(inst), px = Math.round(q.bid * 0.9), lots = Math.floor(300000 / (px * 65));
    expect(s.placeOrder({ instrument: inst, side: 1, lots, type: 'LMT', price: px }).ok).toBe(true);
    expect(balance(s)).toBe(Math.round(500000 - px * 65 * lots));
    expect(s.placeOrder({ instrument: inst, side: 1, lots, type: 'LMT', price: px }).message).toMatch(/^Not enough paper balance/);
    s.cancelOrder(s.openOrders()[0].id); expect(balance(s)).toBe(500000);
  });
  it('a waiting stop order whose price jumped beyond the money is cancelled, and the player is told', () => {
    const s = live(), inst = atmCE(s), q = s.quote(inst); let said = ''; s.onNote = t => { said = t; };
    const trig = Math.round((q.ltp + 1) * 20) / 20, lots = Math.min(200, Math.floor(500000 / (trig * 65)));
    expect(s.placeOrder({ instrument: inst, side: 1, lots, type: 'SL', trigger: trig }).ok).toBe(true);
    s.setCapital(trig * 65 * lots - 5000);                                         // the money is not there any more when the price comes
    for (let i = 0; i < 4000 && s.openOrders().length; i++) s.advance(1);
    expect(s.openOrders()).toHaveLength(0); expect(s.positionsDetailed()).toHaveLength(0); expect(said).toMatch(/was cancelled when its price came: it needed ₹/);
  });
  it('Exit closes the position with its target and stop, but another waiting order stays (like at a broker)', () => {
    const s = live(), inst = atmCE(s), ask = s.quote(inst).ask;
    s.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'MKT', bracket: { target: ask + 50, stop: ask - 40 } });
    s.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'LMT', price: Math.round(ask * 0.5) });
    s.exitPosition(s.positionsDetailed()[0].key);
    expect(s.openOrders().map(o => [o.type, o.exit])).toEqual([['LMT', false]]);
  });
  it('buying back a sold option needs no cash, only the lots beyond it do', () => {
    const s = live(), inst = atmCE(s);
    expect(s.placeOrder({ instrument: inst, side: -1, lots: 2, type: 'MKT' }).ok).toBe(true); s.setCapital(1000);      // sold with enough margin (0.65.0), and then hardly anything is left
    expect(s.placeOrder({ instrument: inst, side: 1, lots: 3, type: 'MKT' }).message).toMatch(/^Not enough paper balance/);
    expect(s.placeOrder({ instrument: inst, side: 1, lots: 2, type: 'MKT' }).ok).toBe(true); expect(s.positionsDetailed()).toHaveLength(0);
  });
  it('an account saved before 0.30.0 with a target for more lots than are left: put right when opened, the target opens nothing new', () => {
    const s = live(), inst = atmCE(s), q = s.quote(inst); s.placeOrder({ instrument: inst, side: 1, lots: 5, type: 'MKT', bracket: { target: q.ask + 1, stop: 1 } });
    const snap: any = JSON.parse(JSON.stringify(s.paperSnapshot())), st = snap.state, k = Object.keys(st.pos)[0]; st.pos[k].q = 130;                    // three of five lots sold by hand under the old rules: the exits stayed at five
    st.orders.push({ ...st.orders[0], id: 99, inst: { ...st.orders[0].inst, K: st.orders[0].inst.K + 500 }, grp: 'g99' });                              // and one for a position that is gone
    const t = live(); t.restorePaper(snap); expect(t.openOrders().map(o => o.qty)).toEqual([130, 130]);
    for (let i = 0; i < 4000 && t.positionsDetailed().length && t.positionsDetailed()[0].qty === 130; i++) t.advance(5);
    expect(t.positionsDetailed()).toHaveLength(0); expect(t.closedTrades()[0]).toMatchObject({ lots: 2 });
  });
  it('every position has its own number: adding and selling a part keep it, a new one starts after the exit or a turn', () => {
    const s = live(), inst = atmCE(s), go = (side: 1 | -1, lots: number) => expect(s.placeOrder({ instrument: inst, side, lots, type: 'MKT' }).ok).toBe(true), n = () => s.positionsDetailed()[0]?.n;
    go(1, 2); expect(n()).toBe(1); go(1, 1); go(-1, 2); expect(n()).toBe(1); go(-1, 1); expect(n()).toBeUndefined();
    go(1, 1); expect(n()).toBe(2); go(-1, 2); expect(n()).toBe(3); go(1, 1);                         // the same minute and the same prices; 2 turned into a short: 3
    expect(s.closedTrades().map(t => t.pn).sort()).toEqual([1, 1, 2, 3]);
  });
  it('a device with an older version saved in between: the numbers go on, none is used twice, and the charges stay in the balance', () => {
    const s = live(), inst = atmCE(s), go = (x: SimSource, side: 1 | -1) => expect(x.placeOrder({ instrument: inst, side, lots: 1, type: 'MKT' }).ok).toBe(true); go(s, 1); go(s, -1); go(s, 1); go(s, -1); go(s, 1);
    const snap: any = JSON.parse(JSON.stringify(s.paperSnapshot())), bal = s.getBalance().available; delete snap.state.pn; delete snap.state.ch;                                             // 0.29.0 does not know these two
    const t = live(); t.restorePaper(snap); expect(t.getBalance().available).toBe(bal); expect(t.positionsDetailed()[0].n).toBe(3); go(t, -1); go(t, 1); expect(t.positionsDetailed()[0].n).toBe(4);
  });
});
