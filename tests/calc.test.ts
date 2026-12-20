// Hisaab ke core ke tests. Expected numbers wahi hain jo design canvas
// ("Real: risk aur monitor" page, P1 aur P3 patch) pe dikhte hain.
import { describe, it, expect } from 'vitest';
import { optionPrice, greeks, type OptType } from '../src/core/calc/options';
import { roundTripCharges, buyPnl } from '../src/core/calc/charges';
import { suggestLots } from '../src/core/calc/lots';
import { hitTimes, pDecided } from '../src/core/calc/timeModel';

// Canvas ka dummy scenario: spot 25,032.4, expiry Tue 21 Mar 15:30, 10:45 pe 7.2 din, r 6.5%, IV smile.
const SREF = 25032.4, RATE = 0.065, LOT = 65, SIGMA = 3.3;
const ivOf = (K: number) => 0.132 + 0.11 * Math.pow((K - SREF) / 1000, 2) - 0.008 * (K - SREF) / 1000;
const daysAt = (m: number) => 7.2 + (90 - m) / 1440;   // m = 09:15 ke baad minute
const prem = (type: OptType, S: number, K: number, m: number) => optionPrice({ type, spot: S, strike: K, days: daysAt(m), iv: ivOf(K), rate: RATE });

describe('P1: Short patch, 25,050 PE buy, entry 25,070 (09:30), TP 25,020, SL 25,092, patch end 12:00', () => {
  const K = 25050, en = 25070, tp = 25020, sl = 25092, m0 = 15, m1 = 165, qty = 41 * LOT;
  const pe = prem('PE', en, K, m0), slEnd = prem('PE', sl, K, m1);
  const h = hitTimes(en - tp, sl - en, SIGMA);

  it('premium: entry ₹160.75, SL pe (12:00) ₹149.90', () => {
    expect(pe.toFixed(2)).toBe('160.75');
    expect(slEnd.toFixed(2)).toBe('149.90');
  });
  it('1 lot: risk ₹705.10 (bina charges), charges ₹71.00', () => {
    expect(((pe - slEnd) * LOT).toFixed(2)).toBe('705.10');
    expect(roundTripCharges(pe, slEnd, LOT).total.toFixed(2)).toBe('71.00');
  });
  it('lots: risk se 42, balance ₹2,36,180 se 22; 41 lots pe 2 orders (27 lots/order)', () => {
    const r = suggestLots({ entryPrem: pe, slPrem: slEnd, lotSize: LOT, maxLoss: 30000, minLoss: 20000, balance: 236180, freezeQty: 1800 });
    expect([r.nRisk, r.nFund, r.lots, r.bind]).toEqual([42, 22, 22, 'paise']);
    const p = suggestLots({ entryPrem: pe, slPrem: slEnd, lotSize: LOT, maxLoss: 30000, minLoss: 20000, balance: null, freezeQty: 1800 });
    expect([p.lots, p.lotsPerOrder]).toEqual([42, 27]);
    expect(Math.round((pe - slEnd) * qty)).toBe(28909);
    expect(Math.ceil(41 / 27)).toBe(2);
  });
  it('time: TP avg 144 min (11:54), SL avg 82 min (10:52), TP pehle 31%, patch mein faisla 78%', () => {
    expect(Math.round(h.tTP)).toBe(144);
    expect(Math.round(h.tSL)).toBe(82);
    expect(Math.round(h.pTP * 100)).toBe(31);
    expect(Math.round(pDecided(en - tp, sl - en, SIGMA, m1 - m0) * 100)).toBe(78);
  });
  it('P&L (41 lots): TP +₹59,016, SL −₹28,568, SL patch end pe −₹29,916, RR 2.07; bina charges RR 2.18', () => {
    const tpP = prem('PE', tp, K, m0 + Math.min(h.tTP, m1 - m0)), slP = prem('PE', sl, K, m0 + Math.min(h.tSL, m1 - m0));
    const tpNet = buyPnl(pe, tpP, qty, true), slNet = buyPnl(pe, slP, qty, true);
    expect([tpNet, slNet, buyPnl(pe, slEnd, qty, true)]).toEqual([59016, -28568, -29916]);
    expect((tpNet / Math.abs(slNet)).toFixed(2)).toBe('2.07');
    expect((buyPnl(pe, tpP, qty, false) / Math.abs(buyPnl(pe, slP, qty, false))).toFixed(2)).toBe('2.18');
  });
  it('theta: har 10 min −₹198; NIFTY ruka rahe to patch end tak −₹2,978', () => {
    expect(Math.round((pe - prem('PE', en, K, m0 + 10)) * qty)).toBe(198);
    expect(buyPnl(pe, prem('PE', en, K, m1), qty, false)).toBe(-2978);
  });
  it('Greeks: delta −0.452, gamma 0.00085, theta/din −₹11.15, vega ₹13.99, IV 13.2%', () => {
    const g = greeks({ type: 'PE', spot: en, strike: K, days: daysAt(m0), iv: ivOf(K), rate: RATE });
    expect([g.delta.toFixed(3), g.gamma.toFixed(5), g.thetaPerDay.toFixed(2), g.vega.toFixed(2), (g.iv * 100).toFixed(1)]).toEqual(['-0.452', '0.00085', '-11.15', '13.99', '13.2']);
  });
});

describe('P3: idea patch, 25,000 CE buy, entry 24,990 (12:15), SL 24,960, patch end 15:00', () => {
  const K = 25000, en = 24990, sl = 24960, m0 = 180, m1 = 345;
  const pe = prem('CE', en, K, m0), slEnd = prem('CE', sl, K, m1);
  it('lots: risk se 27, paise se 18 → 18 lots, risk ₹19,913 (range se kam), lagenge ₹2,28,790', () => {
    const r = suggestLots({ entryPrem: pe, slPrem: slEnd, lotSize: LOT, maxLoss: 30000, minLoss: 20000, balance: 236180, freezeQty: 1800 });
    expect([r.nRisk, r.nFund, r.lots, r.bind, r.risk, r.need, r.inRange, r.below, r.orders]).toEqual([27, 18, 18, 'paise', 19913, 228790, false, true, 1]);
  });
  it('charges milake SL pe −₹20,464', () => {
    expect(buyPnl(pe, slEnd, 18 * LOT, true)).toBe(-20464);
  });
});

import { selfCheck } from '../src/selfcheck';
describe('browser self-check', () => {
  it('saari rows sahi', () => {
    const rows = selfCheck();
    expect(rows.filter(r => !r.ok)).toEqual([]);
  });
});
