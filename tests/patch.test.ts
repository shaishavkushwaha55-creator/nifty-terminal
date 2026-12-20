// The Long/Short patch must give the numbers of the approved design (P1 and P3 in "Patch ki poori jaankari").
import { describe, expect, it } from 'vitest';
import { optionPrice, greeks } from '../src/core/calc/options';
import { contractOf, geoOf, movePatchHandle, newPatchPoints, nextPid, planPatch, sigmaFromBars, type PatchContract, type PatchMarket } from '../src/core/patch';

// The design's market: one day, g = minutes after 09:15, expiry 7.2 days away at 10:45, IV with skew, rate 6.5%.
const SREF = 25032.4, RATE = 0.065;
const ivOf = (K: number) => 0.132 + 0.11 * Math.pow((K - SREF) / 1000, 2) - 0.008 * (K - SREF) / 1000;
const daysAt = (m: number) => 7.2 + (90 - m) / 1440;
const hhmm = (m: number) => { const t = 555 + Math.round(m); return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
const design = (held: Record<string, number> = {}): PatchMarket => ({
  prem: (c, S, g) => optionPrice({ type: c.type, spot: S, strike: c.K, days: daysAt(g), iv: ivOf(c.K), rate: RATE }),
  greeks: (c, S, g) => { const x = greeks({ type: c.type, spot: S, strike: c.K, days: daysAt(g), iv: ivOf(c.K), rate: RATE }); return { delta: x.delta, gamma: x.gamma, thetaDay: x.thetaPerDay, vega: x.vega, iv: x.iv }; },
  expiryFor: () => 7, expiryLabel: () => '21 Mar (W)', strikeStep: 50, lotSize: 65, freezeQty: 1800, balance: 236180, sigma: 3.3,
  positionLots: (c: PatchContract) => held[`${c.K}${c.type}`] ?? 0, day: 375, clock: hhmm
});
const RISK = { minLoss: 20000, maxLoss: 30000, rr: 2, charges: true };
const P1 = geoOf('short', [{ g: 15, p: 25070 }, { g: 165, p: 25020 }, { g: 165, p: 25092 }]);
const P1data = { pid: 'P1', contract: { type: 'PE' as const, K: 25050, exp: 7, side: 'buy' as const }, lots: null, inTrade: true };
const P3 = geoOf('long', [{ g: 180, p: 24990 }, { g: 345, p: 25080 }, { g: 345, p: 24960 }]);
const P3data = { pid: 'P3', contract: { type: 'CE' as const, K: 25000, exp: 7, side: 'buy' as const }, lots: null, inTrade: false };

describe('Long/Short patch: the approved design numbers', () => {
  it('P1 Short, 25,050 PE buy, 41 lots held', () => {
    const r = planPatch(P1, P1data, design({ '25050PE': 41 }), RISK);
    expect(r.pe.toFixed(2)).toBe('160.75');
    expect(r.slEnd.toFixed(2)).toBe('149.90');
    expect([r.lot.nRisk, r.lot.nFund]).toEqual([42, 22]);
    expect([r.mode, r.lots, r.q]).toEqual(['POSITION', 41, 2665]);
    expect([Math.round(r.h.tTP), Math.round(r.h.tSL)]).toEqual([144, 82]);
    expect(Math.round(r.pIn * 100)).toBe(78);
    expect(r.tpNet).toBe(59016);
    expect(r.slNet).toBe(-28568);
    expect(-r.theta10).toBe(198);
    expect(r.greeks.delta.toFixed(3)).toBe('-0.452');
    expect(r.greeks.gamma.toFixed(5)).toBe('0.00085');
    expect([r.a, r.b, r.dur]).toEqual([50, 22, 150]);
    expect(r.rows.map(w => w.tag)).toEqual(['+10 min', '+30 min', '+1 hour', 'patch end', 'close']);
    expect(r.rows[3].clock).toBe('12:00');
  });
  it('P3 Long, 25,000 CE buy, not entered: lots limited by the balance', () => {
    const r = planPatch(P3, P3data, design(), RISK);
    expect([r.mode, r.lots, r.lot.bind]).toEqual(['AUTO', 18, 'paise']);
    expect(r.grossRisk).toBe(19913);
    expect(r.lot.below).toBe(true);                                  // below ₹20,000: the yellow warning
  });
  it('manual lots, charges off, RR against the chosen RR', () => {
    const r = planPatch(P3, { ...P3data, lots: 5 }, design(), { ...RISK, charges: false });
    expect([r.mode, r.lots]).toEqual(['MANUAL', 5]);
    expect(r.tpNet).toBe(Math.round((r.tpPrem - r.pe) * 325));
    expect(r.rrOk).toBe(r.rr >= 2);
  });
});

describe('Long/Short patch: making and moving', () => {
  it('default contract: current expiry ATM of the entry, Long CE buy, Short PE buy', () => {
    expect(contractOf(P1, undefined, design())).toEqual({ c: { type: 'PE', K: 25050, exp: 7, side: 'buy' }, isDefault: true });
    expect(contractOf(P3, undefined, design()).c).toEqual({ type: 'CE', K: 25000, exp: 7, side: 'buy' });
  });
  it('a new patch: SL 30 pts, TP = 30 × RR, end 15:15 the same day', () => {
    expect(newPatchPoints('long', { g: 375 * 3 + 60, p: 24000 }, 2)).toEqual([{ g: 1185, p: 24000 }, { g: 1485, p: 24060 }, { g: 1485, p: 23970 }]);
    expect(newPatchPoints('short', { g: 375 * 3 + 350.4, p: 24000 }, 3)).toEqual([{ g: 1475, p: 24000 }, { g: 1499, p: 23910 }, { g: 1499, p: 24030 }]);   // late: ends 15:29, whole minutes
  });
  it('handles keep TP on the profit side, SL on the loss side, end after start', () => {
    const pts = [{ g: 0, p: 100 }, { g: 60, p: 120 }, { g: 60, p: 90 }];
    expect(movePatchHandle('long', pts, 2, { g: 80, p: 130 })).toEqual([{ g: 0, p: 100 }, { g: 80, p: 130 }, { g: 80, p: 90 }]);
    expect(movePatchHandle('long', pts, 1, { g: 10, p: 95 })[1].p).toBe(100.05);       // TP cannot cross the entry
    expect(movePatchHandle('long', pts, 3, { g: 70, p: 80 })[0].g).toBe(59);            // start stays before the end
    expect(movePatchHandle('long', pts, 0, { g: 50, p: 125 })).toEqual([{ g: 0, p: 119.95 }, { g: 50, p: 120 }, { g: 50, p: 90 }]);
    expect(movePatchHandle('short', [{ g: 0, p: 100 }, { g: 60, p: 80 }, { g: 60, p: 110 }], 4, { g: 60, p: 95 })[2].p).toBe(100.05);
    expect(movePatchHandle('long', pts, 2, { g: 500, p: 130 })[1].g).toBe(374);          // the end stays before 15:30 of the same day
    expect(movePatchHandle('long', [{ g: 400, p: 100 }, { g: 460, p: 120 }, { g: 460, p: 90 }], 1, { g: 300, p: 125 })[0].g).toBe(375);   // the start stays on that day
  });
  it('names and sigma', () => {
    expect(nextPid([undefined, 'P1', 'P7', 'x'])).toBe('P8');
    expect(nextPid([])).toBe('P1');
    const bars = [{ g: 0, c: 100 }, { g: 1, c: 102 }, { g: 2, c: 100 }, { g: 375, c: 500 }, { g: 376, c: 502 }];
    expect(sigmaFromBars(bars)).toBeCloseTo(Math.sqrt(16 / 3), 6);                      // the jump between sessions is left out
  });
});
