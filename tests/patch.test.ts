// The Long/Short patch must give the numbers of the approved design (P1 and P3 in "Patch ki poori jaankari").
import { describe, expect, it } from 'vitest';
import { optionPrice, greeks } from '../src/core/calc/options';
import { contractOf, contractText, futuresContract, geoOf, movePatchHandle, movePatchSide, newPatchPoints, nextPid, planPatch, pnlAt, sigmaFromBars, syncTradePatches, tpForRupeeRR, type OpenOption, type PatchAction, type PatchContract, type PatchMarket } from '../src/core/patch';

// The design's market: one day, g = minutes after 09:15, expiry 7.2 days away at 10:45, IV with skew, rate 6.5%.
const SREF = 25032.4, RATE = 0.065;
const ivOf = (K: number) => 0.132 + 0.11 * Math.pow((K - SREF) / 1000, 2) - 0.008 * (K - SREF) / 1000;
const daysAt = (m: number) => 7.2 + (90 - m) / 1440;
const hhmm = (m: number) => { const t = 555 + Math.round(m); return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
const design = (held: Record<string, number> = {}): PatchMarket => ({
  prem: (c, S, g) => optionPrice({ type: c.type as 'CE' | 'PE', spot: S, strike: c.K, days: daysAt(g), iv: ivOf(c.K), rate: RATE }),
  greeks: (c, S, g) => { const x = greeks({ type: c.type as 'CE' | 'PE', spot: S, strike: c.K, days: daysAt(g), iv: ivOf(c.K), rate: RATE }); return { delta: x.delta, gamma: x.gamma, thetaDay: x.thetaPerDay, vega: x.vega, iv: x.iv }; },
  expiryFor: () => 7, expiryLabel: () => '21 Mar (W)', strikeStep: 50, lotSize: 65, freezeQty: 1800, balance: 236180, futMargin: 195000, sigma: 3.3,
  positionLots: (c: PatchContract) => held[`${c.K}${c.type}`] ?? 0, positionAvg: () => null, dayLabel: () => '14 Mar', day: 375, clock: hhmm, spot: 25032.4, now: 97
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

describe('Long/Short patch: trades (0.13.0)', () => {
  it('a held position uses its real average price; break-even win rate', () => {
    const m = { ...design({ '25050PE': 41 }), positionAvg: () => 158 };
    const r = planPatch(P1, P1data, m, RISK);
    expect([r.pe, r.peFromPosition, r.peModel.toFixed(2)]).toEqual([158, true, '160.75']);
    expect(r.breakEven).toBeCloseTo(Math.abs(r.slNet) / (r.tpNet + Math.abs(r.slNet)), 10);
    const idea = planPatch(P1, P1data, design(), RISK);
    expect(idea.peFromPosition).toBe(false);
  });
  it('which patch a trade is', async () => {
    const { sideOfTrade } = await import('../src/core/patch');
    expect([sideOfTrade('CE', true), sideOfTrade('PE', true), sideOfTrade('CE', false), sideOfTrade('PE', false)]).toEqual(['long', 'short', 'short', 'long']);
  });
  it('auto patch: entry at the fill, SL from the bracket NIFTY stop, else 30 pts; TP = SL × RR or the bracket target', async () => {
    const { autoPatchPoints } = await import('../src/core/patch');
    expect(autoPatchPoints('long', 60, 24000, [], 2)).toEqual([{ g: 60, p: 24000 }, { g: 360, p: 24060 }, { g: 360, p: 23970 }]);
    expect(autoPatchPoints('short', 60, 24000, [24040], 2)).toEqual([{ g: 60, p: 24000 }, { g: 360, p: 23920 }, { g: 360, p: 24040 }]);
    expect(autoPatchPoints('long', 60, 24000, [24100, 23980], 2)).toEqual([{ g: 60, p: 24000 }, { g: 360, p: 24100 }, { g: 360, p: 23980 }]);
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
    expect(movePatchHandle('long', pts, 2, { g: 500, p: 130 })[1].g).toBe(500);          // free in time: may run into the next session
    expect(movePatchHandle('long', [{ g: 400, p: 100 }, { g: 460, p: 120 }, { g: 460, p: 90 }], 1, { g: 300, p: 125 })[0].g).toBe(300);
    expect(movePatchHandle('long', pts, 5, { g: -20.4, p: 95 })).toEqual([{ g: -20, p: 95 }, { g: 60, p: 120 }, { g: 60, p: 90 }]);   // entry at the start
    expect(movePatchHandle('long', pts, 2, { g: 2000, p: 400 })[1]).toEqual({ g: 2000, p: 400 });                                    // any size
  });
  it('names and sigma', () => {
    expect(nextPid([undefined, 'P1', 'P7', 'x'])).toBe('P8');
    expect(nextPid([])).toBe('P1');
    const bars = [{ g: 0, c: 100 }, { g: 1, c: 102 }, { g: 2, c: 100 }, { g: 375, c: 500 }, { g: 376, c: 502 }];
    expect(sigmaFromBars(bars)).toBeCloseTo(Math.sqrt(16 / 3), 6);                      // the jump between sessions is left out
  });
});

describe('Trades and patches share the paper position (0.13.0)', () => {
  it('a fill makes a 1:RR patch, once; a pending patch is linked instead; a closed position marks its patch', async () => {
    const { syncTradePatches } = await import('../src/core/patch');
    const pos = { key: '7|25050|PE', type: 'PE', K: 25050, exp: 7, qty: 130, g0: 60, spotIn: 25070, niftyExits: [] as number[] };
    const a = syncTradePatches([], [pos], 2);
    expect(a).toEqual([{ op: 'create', side: 'short', pts: [{ g: 60, p: 25070 }, { g: 360, p: 25010 }, { g: 360, p: 25100 }],
      patch: { pid: 'P1', contract: { type: 'PE', K: 25050, exp: 7, side: 'buy' }, lots: null, inTrade: true, pos: { key: '7|25050|PE', g0: 60, in: 25070 } } }]);             // no planned stop: none is remembered
    const made = { id: 'd1', kind: 'short', patch: (a[0] as any).patch };
    expect(syncTradePatches([made], [pos], 2)).toEqual([]);                                     // again: nothing
    expect(syncTradePatches([{ ...made, patch: { ...made.patch } }], [pos], 2)).toEqual([]);
    const pend = { id: 'd2', kind: 'short', patch: { pid: 'P4', contract: { type: 'PE' as const, K: 25050, exp: 7, side: 'buy' as const }, lots: 3, inTrade: false, pending: true } };
    const b = syncTradePatches([pend], [pos], 2);
    expect(b).toEqual([{ op: 'update', id: 'd2', patch: { ...pend.patch, pending: false, closed: false, inTrade: true, pos: { key: '7|25050|PE', g0: 60, in: 25070 } },
      pts: [{ g: 60, p: 25070 }, { g: 360, p: 25010 }, { g: 360, p: 25100 }] }]);                                   // no old points: a fresh 1:RR from the fill
    const pend2 = { ...pend, pts: [{ g: 50, p: 25080 }, { g: 300, p: 25000 }, { g: 300, p: 25110 }] };
    expect((syncTradePatches([pend2], [pos], 2)[0] as any).pts).toEqual([{ g: 60, p: 25070 }, { g: 300, p: 25000 }, { g: 300, p: 25110 }]);   // entry moves to the fill, TP/SL kept
    // 0.28.0: the stop planned at the fill is remembered for the R: the traded patch's SL, or the order's own NIFTY stop
    expect((syncTradePatches([pend2], [pos], 2)[0] as any).patch.pos).toEqual({ key: '7|25050|PE', g0: 60, in: 25070, sl: 25110 });
    expect((syncTradePatches([], [{ ...pos, niftyExits: [25010, 25095] }], 2)[0] as any).patch.pos.sl).toBe(25095);
    expect((syncTradePatches([pend2], [{ ...pos, niftyExits: [25010, 25095] }], 2)[0] as any).patch.pos.sl).toBe(25095);       // the stop changed in the ticket wins
    const { tradableNow } = await import('../src/core/patch');
    expect(tradableNow({ side: 'long', g0: 0, g1: 10, en: 100, tp: 120, sl: 90 }, 105)).toBeNull();
    expect(tradableNow({ side: 'long', g0: 0, g1: 10, en: 100, tp: 120, sl: 90 }, 125)).toMatch(/past the TP/);
    expect(tradableNow({ side: 'short', g0: 0, g1: 10, en: 100, tp: 80, sl: 110 }, 111)).toMatch(/past the SL/);
    expect(syncTradePatches([made], [], 2)).toEqual([{ op: 'update', id: 'd1', patch: { ...made.patch, inTrade: false, closed: true } }]);
    expect(syncTradePatches([{ ...made, patch: { ...made.patch, closed: true, inTrade: false } }], [], 2)).toEqual([]);
    expect(syncTradePatches([], [{ ...pos, type: 'FUT', K: undefined, exp: undefined }], 2)).toMatchObject([{ op: 'create', side: 'long', patch: { contract: { type: 'FUT' } } }]);           // futures have a patch of their own since 0.35.0
  });
  it('a closed trade remembers when it ended and what it made; opened again in the same minute it is a new trade (0.30.0)', async () => {
    const { syncTradePatches } = await import('../src/core/patch');
    const pos = { key: '7|25050|PE', type: 'PE', K: 25050, exp: 7, qty: 130, g0: 60, spotIn: 25070, niftyExits: [] as number[] };
    const made = { id: 'd1', kind: 'short', patch: (syncTradePatches([], [pos], 2)[0] as any).patch };
    const [c] = syncTradePatches([made], [], 2, 375, undefined, () => ({ out: 72, res: [500, 61.5] })) as any[];
    expect(c.patch).toEqual({ ...made.patch, inTrade: false, closed: true, pos: { key: '7|25050|PE', g0: 60, in: 25070, out: 72, res: [500, 61.5] } });
    const done = { ...made, patch: c.patch };
    const [again] = syncTradePatches([done], [{ ...pos, spotIn: 25074.5 }], 2) as any[];
    expect(again.op).toBe('create'); expect(again.patch.pid).toBe('P2');
    const [back] = syncTradePatches([done], [pos], 2) as any[];                                   // the very same position (another device was behind): open again, without a result
    expect(back.patch).toEqual({ ...made.patch, inTrade: true, closed: false });
  });
  it('position numbers: the same contract at the same price in the same minute is a new trade, and the old patch keeps its result (0.30.0)', async () => {
    const { syncTradePatches } = await import('../src/core/patch');
    const pos = { key: '7|25050|PE', type: 'PE', K: 25050, exp: 7, qty: 130, g0: 60, spotIn: 25070, niftyExits: [] as number[], n: 4 };
    const first = (syncTradePatches([], [pos], 2)[0] as any).patch; expect(first.pos).toEqual({ key: '7|25050|PE', g0: 60, in: 25070, n: 4 });
    const asked: any[] = [], [c] = syncTradePatches([{ id: 'd1', kind: 'short', patch: first }], [], 2, 375, undefined, p => { asked.push(p.n); return { out: 60, res: [-26, 63], how: 'sl' }; }) as any[];
    expect(asked).toEqual([4]); expect(c.patch.pos).toEqual({ ...first.pos, out: 60, res: [-26, 63], how: 'sl' });
    const done = { id: 'd1', kind: 'short', patch: c.patch }, next = { ...pos, n: 5 };
    const both = syncTradePatches([done], [next], 2) as any[];                                     // same key, minute and price, but position 5
    expect(both.map(x => x.op)).toEqual(['create']); expect(both[0].patch).toMatchObject({ pid: 'P2', pos: { n: 5 } });
    // closed and bought again between two looks: the open patch of position 4 is closed, position 5 gets its own
    const jump = syncTradePatches([{ id: 'd1', kind: 'short', patch: first }], [next], 2, 375, undefined, () => ({ out: 60, res: [-26, 63] })) as any[];
    expect(jump.map(x => x.op).sort()).toEqual(['create', 'update']); expect(jump.find(x => x.op === 'update').patch).toMatchObject({ closed: true, inTrade: false, pos: { n: 4, res: [-26, 63] } });
    // a patch from before 0.30.0 has no number: it still belongs to the position of that minute
    const { n: _n, ...oldPos } = first.pos; void _n; expect(syncTradePatches([{ id: 'd1', kind: 'short', patch: { ...first, pos: oldPos } }], [pos], 2)).toEqual([]);
  });
  it('the minute of the fill: a price from before the fill does not count as "SL hit" (0.30.0)', async () => {
    const { patchProgress } = await import('../src/core/patch'); const geo = { side: 'long' as const, g0: 10, g1: 100, en: 24000, tp: 24040, sl: 23990 };
    const bars = [{ g: 10, h: 24005, l: 23980, c: 24001 }, { g: 11, h: 24010, l: 23995, c: 24006 }];
    expect(patchProgress(geo, bars, true, 24006)).toMatchObject({ decided: null, fav: 10, adv: 5 }); expect(patchProgress(geo, bars, false, 24006).decided).toBe('sl');       // a plan that nobody filled: the whole minute counts
    expect(patchProgress(geo, [{ ...bars[0], c: 23988 }], true, null).decided).toBe('sl'); expect(patchProgress(geo, [bars[0], { g: 11, h: 24002, l: 23989, c: 24001 }], true, null)).toMatchObject({ decided: 'sl', gHit: 11 });
  });
  it('a target or stop on the premium is shown at the NIFTY level where the option is worth that (0.30.0)', async () => {
    const { levelForPremium } = await import('../src/core/patch');
    const m = design(), ce: PatchContract = { type: 'CE', K: 25000, exp: 7, side: 'buy' }, pe: PatchContract = { ...ce, type: 'PE' };
    for (const c of [ce, pe]) { const now = m.prem(c, 25000, 60); for (const v of [now * 0.8, now * 1.3]) { const S = levelForPremium(m, c, v, 25000, 60)!; expect(m.prem(c, S, 60)).toBeCloseTo(v, 0); expect(Math.sign(S - 25000)).toBe((v > now ? 1 : -1) * (c.type === 'CE' ? 1 : -1)); } }
    expect(levelForPremium(m, ce, 9999, 25000, 60)).toBeNull();
  });
});

describe('RR in ₹ (0.13.0)', () => {
  it('the TP for a 1:2 ₹ RR is further than 1:2 in points for an option buyer', async () => {
    const { tpForRupeeRR } = await import('../src/core/patch');
    const m = design();
    const tp = tpForRupeeRR(P3, P3data, m, RISK)!;
    const r = planPatch({ ...P3, tp }, P3data, m, RISK);
    expect(r.rr).toBeGreaterThanOrEqual(2);
    expect(r.rr).toBeLessThan(2.01);
    expect(tp - P3.en).toBeGreaterThan(2 * (P3.en - P3.sl));                                     // more than 60 points
    expect(tpForRupeeRR(P3, P3data, m, { ...RISK, rr: 50 })).toBeNull();                           // not reachable
  });
  it('a trade patch uses the ₹ RR target unless the bracket has a target', async () => {
    const { syncTradePatches } = await import('../src/core/patch');
    const pos = { key: 'k', type: 'CE', K: 25000, exp: 7, qty: 65, g0: 180, spotIn: 24990, niftyExits: [24960] };
    const a = syncTradePatches([], [pos], 2, 375, () => 25077.5) as any[];
    expect(a[0].pts.map((q: any) => q.p)).toEqual([24990, 25077.5, 24960]);
    const b = syncTradePatches([], [{ ...pos, niftyExits: [24960, 25100] }], 2, 375, () => 25077.5) as any[];
    expect(b[0].pts[1].p).toBe(25100);
  });
});

describe('Where the market got to inside a patch (0.13.1)', () => {
  it('waits for the entry, tracks the furthest reach both ways, stops at the first of TP or SL', async () => {
    const { patchProgress } = await import('../src/core/patch');
    const geo = { side: 'long' as const, g0: 0, g1: 100, en: 100, tp: 120, sl: 90 };
    const bars = [{ g: 0, h: 104, l: 102 }, { g: 1, h: 103, l: 99 }, { g: 2, h: 110, l: 101 }, { g: 3, h: 109, l: 95 }, { g: 4, h: 121, l: 105 }, { g: 5, h: 125, l: 80 }];
    const r = patchProgress(geo, bars, false, 112);
    expect([r.started, r.gEntry]).toEqual([true, 1]);                       // candle 0 never traded at 100
    expect([r.fav, r.adv, r.decided, r.gHit]).toEqual([20, 5, 'tp', 4]);   // TP at candle 4; candle 5's 80 does not count
    expect([r.favPct, r.advPct, r.nowPct]).toEqual([1, 0.5, null]);
    const live = patchProgress(geo, bars.slice(0, 4), false, 106);
    expect([live.decided, live.favPct, live.advPct]).toEqual([null, 0.5, 0.5]);
    expect(live.nowPct).toBeCloseTo(0.3, 10);
    expect(patchProgress(geo, bars.slice(0, 4), false, 96).nowPct).toBeCloseTo(-0.4, 10);
    expect(patchProgress(geo, [{ g: 0, h: 104, l: 102 }], false, 103).started).toBe(false);
    expect(patchProgress(geo, [{ g: 0, h: 104, l: 102 }], true, 103).nowPct).toBeCloseTo(0.15, 10);   // a position starts at once
    expect(patchProgress(geo, [{ g: 7, h: 121, l: 89 }], true, null).decided).toBe('both');
  });
});

describe('the futures patch (0.35.0)', () => {
  const m = design(), F = (side: 'long' | 'short', q: number, avg: number, more: Partial<OpenOption> = {}): OpenOption => ({ key: 'FUT', n: 7, type: 'FUT', qty: q, g0: 100, spotIn: avg, tp: null, sl: null, ...more, niftyExits: [more.tp, more.sl].filter((v): v is number => v != null) });
  const long = geoOf('long', [{ g: 100, p: 25000 }, { g: 300, p: 25060 }, { g: 300, p: 24970 }]), short = geoOf('short', [{ g: 100, p: 25000 }, { g: 300, p: 24940 }, { g: 300, p: 25030 }]), data = (lots: number | null = null) => ({ pid: 'P9', contract: futuresContract('long'), lots, inTrade: false });
  it('₹ = points × quantity, by hand; risk:reward from the points; margin in place of a premium; no Greeks, no theta', () => {
    for (const [geo, side] of [[long, 'buy'], [short, 'sell']] as const) {
      const r = planPatch(geo, data(3), m, RISK); expect(r.c).toMatchObject({ type: 'FUT', side }); expect(r.q).toBe(195); expect([r.tpNet, r.slNet]).toEqual([60 * 195, -30 * 195]); expect(r.rr).toBe(2); expect(r.need).toBe(3 * 195000); expect([r.theta10, r.flatEnd, r.tpTheta, r.slTheta]).toEqual([0, 0, 0, 0]); expect(r.rows).toEqual([]);
      expect(pnlAt(r, 25012, true)).toBe((side === 'buy' ? 12 : -12) * 195); expect(contractText(r.c)).toBe(side === 'buy' ? 'NIFTY FUT · Buy' : 'NIFTY FUT · Sell');
    }
  });
  it('lots: the smaller of the risk limit and what the margin allows', () => { const r = planPatch(long, data(), m, RISK); expect(r.lot.riskPerLot).toBe(30 * 65); expect([r.lot.nRisk, r.lot.nFund, r.lots]).toEqual([15, 1, 1]); expect(planPatch(long, data(), { ...m, balance: 5_000_000 }, RISK).lots).toBe(15); expect(tpForRupeeRR(long, data(), m, RISK, 3)).toBe(25090); });
  it('a futures trade gets its patch: Long or Short, entry at the average, target and stop where the account has them', () => {
    const [a] = syncTradePatches([], [F('long', 130, 25000.5, { tp: 25100, sl: 24950 })], 2) as Extract<PatchAction, { op: 'create' }>[]; expect(a).toMatchObject({ op: 'create', side: 'long', patch: { contract: { type: 'FUT', side: 'buy' }, inTrade: true, pos: { key: 'FUT', n: 7 } } });
    const P = [{ id: 'x', kind: 'long', patch: a.patch, pts: a.pts }]; const [b] = syncTradePatches(P, [F('long', 130, 25000.5, { tp: 25100, sl: 24950 })], 2) as Extract<PatchAction, { op: 'update' }>[]; const at = (b?.pts ?? a.pts).map(q => q.p); expect(at).toEqual([25000.5, 25100, 24950]);
    const done = [{ ...P[0], pts: b?.pts ?? a.pts }]; expect(syncTradePatches(done, [F('long', 130, 25000.5, { tp: 25100, sl: 24950 })], 2)).toEqual([]);                                                                      // again: nothing to do
    const [c] = syncTradePatches(done, [F('long', 195, 25006.5, { tp: 25100, sl: 25020 })], 2) as Extract<PatchAction, { op: 'update' }>[]; expect(c.pts!.map(q => q.p)).toEqual([25006.5, 25100, 25020]);              // more lots: the average; a stop beyond the entry
    const [d] = syncTradePatches(done, [], 2) as Extract<PatchAction, { op: 'update' }>[]; expect(d.patch).toMatchObject({ closed: true, inTrade: false }); expect((syncTradePatches([], [F('short', -65, 25000)], 2)[0] as Extract<PatchAction, { op: 'create' }>).side).toBe('short');
  });
  it('planned with an option patch, traded as futures in the same direction: that patch becomes the futures patch', () => {
    const plan = { id: 'y', kind: 'long', patch: { pid: 'P2', contract: { type: 'CE' as const, K: 25000, exp: 7, side: 'buy' as const }, lots: null, inTrade: false, pending: true }, pts: [{ g: 90, p: 25002 }, { g: 300, p: 25080 }, { g: 300, p: 24960 }] };
    const L = syncTradePatches([plan], [F('long', 65, 25000.5)], 2); expect(L).toHaveLength(1); expect(L[0]).toMatchObject({ op: 'update', id: 'y', patch: { pending: false, inTrade: true, contract: { type: 'FUT' } } }); expect((L[0] as Extract<PatchAction, { op: 'update' }>).pts!.map(q => q.p)).toEqual([25000.5, 25080, 24960]); expect(syncTradePatches([plan], [F('short', -65, 25000)], 2)[0].op).toBe('create');
  });
  it('the patch of an open trade: the entry cannot be moved, target and stop may stand on either side of it', () => {
    const P = [{ g: 100, p: 25000 }, { g: 300, p: 25060 }, { g: 300, p: 24970 }]; expect(movePatchSide('long', P, 'sl', { g: 0, p: 25015 }, true).map(q => q.p)).toEqual([25000, 25060, 25015]); expect(movePatchSide('long', P, 'en', { g: 0, p: 25015 }, true).map(q => q.p)).toEqual([25000, 25060, 24970]); expect(movePatchSide('long', P, 'sl', { g: 0, p: 25015 }).map(q => q.p)[2]).toBeCloseTo(24999.95, 6);
  });
});
