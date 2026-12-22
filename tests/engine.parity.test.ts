// Parity test: v2 (asli JS) aur v3 (TypeScript port) ek hi seed pe bilkul same chalne chahiye.
import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';
import { makeSim as makeSimV3 } from '../src/core/sim/engine';
import { makeMarket as makeMarketV3 } from '../src/core/sim/market';

const require = createRequire(import.meta.url);
const { makeSim: makeSimV2 } = require('./v2/engine.js');
(globalThis as any).makeSim = makeSimV2; // v2 ka market.js global makeSim maangta hai
const { makeMarket: makeMarketV2 } = require('./v2/market.js');

/** Since 0.36.0 every minute of v3 also keeps a picture of the order book for the heatmap (ht). Taking it changes nothing in the market: all else must still be equal. */
const still = (k: string, v: unknown) => (k === 'ht' ? undefined : v);
function snapSim(S: any) {
  return JSON.stringify({
    step: S.step, last: S.last, fair: S.fair, prevClose: S.prevClose, iv: S.iv, volEW: S.volEW, liq: S.liq, liqLow: S.liqLow, liqT: S.liqT,
    flow: S.flow, nid: S.nid, hf: S.hf, hfPnl0: S.hfPnl0, P: S.P, you: S.you, dayN: S.dayN, day0: S.day0, pending: S.pending,
    candles: S.candles, log: S.log.map((l: any) => [l.t, l.time, l.k]), prints: S.prints,   // v3 messages are in English; kind and time must match
    stops: S.stops, rtPos: S.rtPos, bidPx: S.bidPx, askPx: S.askPx,
    book: Array.from(S.byId.values())
  }, still);
}

// Beech mein Sharks ke commands aur sliders, taaki engine ki har shaakh chale.
const script: [number, (S: any) => void][] = [
  [3000, S => S.fn.cmd('hunt', -1)],
  [6000, S => S.fn.cmd('exit', 0)],
  [8000, S => S.fn.cmd('ice', 1)],
  [11000, S => { S.ctl.fomo = 1.8; S.ctl.vol = 1.4; }],
  [12000, S => S.fn.cmd('leak', -1)],
  [15000, S => S.fn.cmd('newsNow', 1)],
  [17000, S => { S.ctl.hfAgg = 1.7; S.ctl.mm = 0.6; S.ctl.drift = 0.3; }],
  [19000, S => S.fn.cmd('hunt', 1)],
  [21000, S => { S.fn.market('you', 1, 20); S.fn.limit('you', -1, S.last + 15, 10); }]
];

function runSim(make: any, seed: number, steps: number) {
  const S = make(seed, { start: 25000 });
  const out: string[] = [];
  let k = 0;
  for (let i = 0; i < steps; i++) {
    while (k < script.length && script[k][0] === i) { script[k][1](S); k++; }
    S.fn.step();
    if (i % 2500 === 2499) out.push(snapSim(S));
  }
  out.push(snapSim(S));
  return out;
}

describe('engine: v2 aur v3 same seed pe same', () => {
  for (const seed of [1, 42, 20261220]) {
    it(`seed ${seed}, 24,000 steps (3+ din), sabhi commands ke saath`, () => {
      const a = runSim(makeSimV2, seed, 24000), b = runSim(makeSimV3, seed, 24000);
      expect(b.length).toBe(a.length);
      for (let i = 0; i < a.length; i++) expect(b[i]).toBe(a[i]);
    });
  }
});

/** v2's paper account fields only. v3 adds closed-trade records (A.closed, A.cid, A.ver) and each position's
 *  open time and NIFTY level (t0, why0, s0) for the Paper journal, entry minute and average NIFTY level (g0, sAvg) for the chart; everything v2 had must still match exactly. */
function legacyAccount(A: any) {
  const { closed: _c, cid: _i, ver: _v, ...rest } = A;
  const pos: any = {};
  for (const k of Object.keys(A.pos)) { const { t0: _t, why0: _w, s0: _s, g0: _g, sAvg: _a, ...p } = A.pos[k]; pos[k] = p; }
  return { ...rest, pos };
}
function snapMarket(mk: any, legacy = true) {
  const ex = mk.expiries();
  const ch = mk.chain(ex[0].d, 6);
  return JSON.stringify({
    cursor: mk.S.cursor, n: mk.M.length, last10: mk.M.slice(-10), spot: mk.spot(), now: { d: mk.now().d, m: mk.now().m }, prev: mk.prevClose(),
    b5: mk.bars(5).bars.slice(-20), b15: mk.bars(15).bars.slice(-12), bD: mk.bars('D').bars.slice(-30), bW: mk.bars('W').bars.slice(-10), bM: mk.bars('M').bars.slice(-6),
    vwap: mk.curIdx() >= 0 ? mk.vwapAt(mk.curIdx()) : null, ex,
    // Since 0.15.1 v3 prices options with an IV that does not depend on how often it is read, and checks paper orders
    // after every step: option prices, the chain and paper fills are v3's own (tests/paper.test.ts), the rest still matches v2.
    ...(legacy ? {} : { ch, ivAtm: mk.ivAtm(), A: legacyAccount(mk.A), mtm: mk.mtm() })
  }, still);
}
function runMarket(make: any, seed: number) {
  const mk = make(seed);
  const out = [snapMarket(mk)];
  mk.liveSteps(3000); out.push(snapMarket(mk));
  const ex = mk.expiries()[0].d, atm = Math.round(mk.spot() / 50) * 50;
  out.push(JSON.stringify([
    mk.place({ inst: { type: 'CE', K: atm, exp: ex }, side: 1, lots: 2, type: 'MKT', tgt: 400, sl: 20, src: 'test' }),
    mk.place({ inst: { type: 'PE', K: atm - 100, exp: ex }, side: 1, lots: 1, type: 'MKT', ulTP: mk.spot() - 40, ulSL: mk.spot() + 25 }),
    mk.place({ inst: { type: 'FUT' }, side: -1, lots: 1, type: 'LMT', px: mk.spot() + 10 })
  ]));
  for (let i = 0; i < 400; i++) { mk.fwdMinute(); mk.check(); }
  out.push(snapMarket(mk));
  for (let i = 0; i < 150; i++) mk.backMinute();
  out.push(snapMarket(mk));
  mk.setCursor(mk.FIRST_INTRA_G - 375 * 40); out.push(snapMarket(mk));
  mk.goLive(); out.push(snapMarket(mk));
  return out;
}

describe('market: v2 aur v3 same seed pe same', () => {
  for (const seed of [7, 1234]) {
    it(`seed ${seed}: history, timeframes, replay, option chain, paper trades`, () => {
      const a = runMarket(makeMarketV2, seed), b = runMarket(makeMarketV3, seed);
      expect(b.length).toBe(a.length);
      for (let i = 0; i < a.length; i++) expect(b[i]).toBe(a[i]);
    });
  }
});
