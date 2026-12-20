// Long/Short patch (R5, app 0.12.0): the approved design "Patch ki poori jaankari" and "Real desk".
// A patch is a plan drawn on the NIFTY chart: entry, TP and SL as NIFTY levels, from a start time to a patch end.
// It is linked to one option contract and shows that contract's premium and ₹ P&L. It is a calculation, not an order.
// One formula for the chart labels, the panel and (later) the dock planner: everything goes through PatchMarket.
import { roundTripCharges } from './calc/charges';
import { hitTimes, pDecided, type HitTimes } from './calc/timeModel';
import { suggestLots, type LotResult } from './calc/lots';

export type OptType = 'CE' | 'PE';
export interface PatchContract { type: OptType; K: number; exp: number; side: 'buy' | 'sell' }
/** Saved with the patch drawing. contract null = default (current expiry ATM, Long → CE buy, Short → PE buy). lots null = AUTO. */
export interface PatchData { pid: string; contract: PatchContract | null; lots: number | null; inTrade: boolean; note?: string }
/** Where the patch sits: start g0, end g1 (global minutes), entry, TP and SL (NIFTY points). */
export interface PatchGeo { side: 'long' | 'short'; g0: number; g1: number; en: number; tp: number; sl: number }

/** What a patch needs from the market (Sim now, Kite later). */
export interface PatchMarket {
  /** Option premium (1 unit) if NIFTY is at `spot` at global minute `g`, with today's IV. */
  prem(c: PatchContract, spot: number, g: number): number;
  greeks(c: PatchContract, spot: number, g: number): { delta: number; gamma: number; thetaDay: number; vega: number; iv: number };
  /** The current (nearest) expiry for a patch that starts at g. */
  expiryFor(g: number): number;
  expiryLabel(exp: number): string;
  strikeStep: number; lotSize: number; freezeQty: number;
  /** Available balance (paper now, Kite later); null = not known. */
  balance: number | null;
  /** NIFTY 1-minute sigma in points (last 20 days). */
  sigma: number;
  /** Open lots in this contract on the same side (0 = no position). */
  positionLots(c: PatchContract): number;
  /** Minutes in one session (375) and the clock for a global minute. */
  day: number; clock(g: number): string;
}
export interface RiskPrefs { minLoss: number; maxLoss: number; rr: number; charges: boolean }
export const RR_CHOICES = [1, 2, 3];
export const DEFAULT_SL_POINTS = 30;

export const geoOf = (kind: 'long' | 'short', pts: { g: number; p: number }[]): PatchGeo =>
  ({ side: kind, g0: pts[0].g, g1: pts[1].g, en: pts[0].p, tp: pts[1].p, sl: pts[2].p });

/** The contract a patch uses: the one chosen, or the default (ATM of the entry, current expiry, Long → CE buy, Short → PE buy). */
export function contractOf(geo: PatchGeo, data: PatchData | undefined, m: PatchMarket): { c: PatchContract; isDefault: boolean } {
  if (data?.contract) return { c: data.contract, isDefault: false };
  return { c: { type: geo.side === 'long' ? 'CE' : 'PE', K: Math.round(geo.en / m.strikeStep) * m.strikeStep, exp: m.expiryFor(geo.g0), side: 'buy' }, isDefault: true };
}
export const contractText = (c: PatchContract) => `${c.K.toLocaleString('en-IN')} ${c.type} · ${c.side === 'buy' ? 'Buy' : 'Sell'}`;

export interface PremRow { dm: number; tag: string; clock: string; flat: Cell; tp: Cell; sl: Cell; isEnd: boolean }
export interface Cell { prem: number; pnl: number }
export interface PatchPlan {
  c: PatchContract; isDefault: boolean;
  a: number; b: number; h: HitTimes; dur: number;
  pe: number; slEnd: number; lots: number; q: number; mode: 'AUTO' | 'MANUAL' | 'POSITION';
  lot: LotResult; grossRisk: number; riskNet: number; need: number; afford: boolean; orders: number; split: string;
  tpT: number; slT: number; tpLate: boolean; slLate: boolean; tpPrem: number; slPrem: number; tpNet: number; slNet: number;
  tpTheta: number; slTheta: number; rr: number; ptsRR: number; rrOk: boolean;
  theta10: number; flatEnd: number; pIn: number; pTP: number; rows: PremRow[];
  greeks: { delta: number; gamma: number; thetaDay: number; vega: number; iv: number };
}

/** Every number of the patch panel. Lots: the smaller of the risk limit and the balance limit, without charges (user's rule). */
export function planPatch(geo: PatchGeo, data: PatchData | undefined, m: PatchMarket, risk: RiskPrefs): PatchPlan {
  const { c, isDefault } = contractOf(geo, data, m);
  const buy = c.side === 'buy', sgn = buy ? 1 : -1;
  const a = Math.abs(geo.tp - geo.en), b = Math.abs(geo.sl - geo.en);
  const h = hitTimes(a, b, Math.max(0.01, m.sigma));
  const dur = Math.max(1, geo.g1 - geo.g0);
  const pAt = (lvl: number, dm: number) => m.prem(c, lvl, geo.g0 + dm);
  const pe = pAt(geo.en, 0), slEnd = pAt(geo.sl, dur);
  // risk per lot without charges: what the premium loses at SL by the patch end (buy) or gains (sell)
  const lot = suggestLots({ entryPrem: pe, slPrem: buy ? slEnd : 2 * pe - slEnd, lotSize: m.lotSize, maxLoss: risk.maxLoss, minLoss: risk.minLoss, balance: buy ? m.balance : null, freezeQty: m.freezeQty });
  const held = m.positionLots(c);
  const mode: PatchPlan['mode'] = held > 0 ? 'POSITION' : data?.lots != null ? 'MANUAL' : 'AUTO';
  const lots = Math.max(1, held > 0 ? held : data?.lots ?? (lot.lots || 1));
  const q = lots * m.lotSize;
  const gross = (p0: number, p1: number) => Math.round(sgn * (p1 - p0) * q);
  const net = (p0: number, p1: number) => Math.round(sgn * (p1 - p0) * q - (buy ? roundTripCharges(p0, p1, q).total : roundTripCharges(p1, p0, q).total));
  const pnl = (p0: number, p1: number) => (risk.charges ? net(p0, p1) : gross(p0, p1));
  const tpT = Math.min(h.tTP, dur), slT = Math.min(h.tSL, dur);
  const tpPrem = pAt(geo.tp, tpT), slPrem = pAt(geo.sl, slT);
  const tpNet = pnl(pe, tpPrem), slNet = pnl(pe, slPrem);
  const rr = slNet < 0 ? tpNet / Math.abs(slNet) : Infinity;
  const day0 = m.day - (geo.g0 % m.day);                                    // minutes from start to 15:30
  const rows: PremRow[] = ([[10, '+10 min'], [30, '+30 min'], [60, '+1 hour'], [dur, 'patch end'], [day0, 'close']] as [number, string][])
    .filter(([dm], i, all) => i >= 3 || dm < dur)                             // no "+1 hour" row past the patch end
    .map(([dm, tag]) => {
      const cell = (lvl: number): Cell => { const p = pAt(lvl, dm); return { prem: p, pnl: pnl(pe, p) }; };
      return { dm, tag, clock: dm === day0 ? '15:30' : m.clock(geo.g0 + dm), flat: cell(geo.en), tp: cell(geo.tp), sl: cell(geo.sl), isEnd: dm === dur };
    });
  const perOrder = Math.max(1, Math.floor(m.freezeQty / m.lotSize));
  const orders = Math.ceil(lots / perOrder);
  return {
    c, isDefault, a, b, h, dur, pe, slEnd, lots, q, mode, lot,
    grossRisk: Math.round(Math.abs(lot.riskPerLot) * lots), riskNet: -net(pe, slEnd),
    need: Math.round(pe * q), afford: !buy || held > 0 || m.balance == null || pe * q <= m.balance,
    orders, split: lots > perOrder ? `${perOrder} + ${lots - perOrder}${lots > 2 * perOrder ? ' …' : ''} lots` : `${lots} lots`,
    tpT, slT, tpLate: h.tTP > dur, slLate: h.tSL > dur, tpPrem, slPrem, tpNet, slNet,
    tpTheta: tpNet - pnl(pe, pAt(geo.tp, 0)), slTheta: slNet - pnl(pe, pAt(geo.sl, 0)),
    rr, ptsRR: b > 0 ? a / b : 0, rrOk: rr >= risk.rr,
    theta10: gross(pe, pAt(geo.en, 10)), flatEnd: gross(pe, pAt(geo.en, dur)),
    pIn: pDecided(a, b, Math.max(0.01, m.sigma), dur), pTP: h.pTP, rows,
    greeks: m.greeks(c, geo.en, geo.g0)
  };
}

/** A new patch where the user clicked: SL 30 points away, TP = SL × the chosen RR, end today 15:15. */
export function newPatchPoints(side: 'long' | 'short', at: { g: number; p: number }, rr: number, day = 375): { g: number; p: number }[] {
  const dir = side === 'long' ? 1 : -1, g0 = Math.round(at.g), d0 = Math.floor(g0 / day) * day;
  const end1515 = d0 + 360, last = d0 + day - 1;                                 // 15:15 and 15:29
  const g1 = g0 < end1515 - 15 ? end1515 : Math.max(g0 + 5, Math.min(last, g0 + 30));
  const r = (x: number) => Math.round(x * 100) / 100;
  return [{ g: g0, p: r(at.p) }, { g: g1, p: r(at.p + dir * DEFAULT_SL_POINTS * rr) }, { g: g1, p: r(at.p - dir * DEFAULT_SL_POINTS) }];
}

/** Handles: 0 entry (right edge), 1 TP at start, 2 TP at end, 3 SL at start, 4 SL at end.
 *  TP stays on the profit side and SL on the loss side of the entry; the end stays after the start, in the same session. */
export function movePatchHandle(kind: 'long' | 'short', pts: { g: number; p: number }[], h: number, to: { g: number; p: number }, day = 375): { g: number; p: number }[] {
  let [E, T, S] = pts.map(q => ({ ...q }));
  to = { g: Math.round(to.g), p: to.p };                                         // whole minutes
  const up = kind === 'long' ? 1 : -1, gap = 0.05;
  const clampTP = (p: number) => (up > 0 ? Math.max(E.p + gap, p) : Math.min(E.p - gap, p));
  const clampSL = (p: number) => (up > 0 ? Math.min(E.p - gap, p) : Math.max(E.p + gap, p));
  // one session: the start stays on the end's day, the end stays before 15:30 of the start's day (overnight patches come with BTST)
  const start = (g: number) => Math.max(Math.floor(T.g / day) * day, Math.min(g, T.g - 1));
  const end = (g: number) => Math.min(Math.floor(E.g / day) * day + day - 1, Math.max(g, E.g + 1));
  switch (h) {
    case 0: { const lo = Math.min(T.p, S.p) + gap, hi = Math.max(T.p, S.p) - gap; E = { g: E.g, p: Math.min(hi, Math.max(lo, to.p)) }; const g1 = end(to.g); T.g = g1; S.g = g1; break; }
    case 1: E.g = start(to.g); T.p = clampTP(to.p); break;
    case 2: { T.p = clampTP(to.p); const g1 = end(to.g); T.g = g1; S.g = g1; break; }
    case 3: E.g = start(to.g); S.p = clampSL(to.p); break;
    default: { S.p = clampSL(to.p); const g1 = end(to.g); T.g = g1; S.g = g1; }
  }
  return [E, T, S];
}

/** Next patch name in this market: P1, P2, … */
export function nextPid(existing: (string | undefined)[]): string {
  let n = 0; for (const p of existing) { const m = /^P(\d+)$/.exec(p || ''); if (m) n = Math.max(n, Number(m[1])); }
  return `P${n + 1}`;
}

/** NIFTY 1-minute sigma (points) from 1-minute bars, without the jumps between sessions. */
export function sigmaFromBars(bars: { g: number; c: number }[], day = 375): number {
  const d: number[] = [];
  for (let i = 1; i < bars.length; i++) if (Math.floor(bars[i].g / day) === Math.floor(bars[i - 1].g / day)) d.push(bars[i].c - bars[i - 1].c);
  if (d.length < 2) return 0;
  const mu = d.reduce((s, x) => s + x, 0) / d.length;
  return Math.sqrt(d.reduce((s, x) => s + (x - mu) ** 2, 0) / (d.length - 1));
}

// ----- display helpers (terminal UI is English) -----
export const rupees = (v: number) => (v < 0 ? '−₹' : '₹') + Math.abs(Math.round(v)).toLocaleString('en-IN');
export const signedRupees = (v: number) => (v > 0 ? '+₹' : v < 0 ? '−₹' : '₹') + Math.abs(Math.round(v)).toLocaleString('en-IN');
export const minutesText = (m: number) => { m = Math.round(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
export const pts = (v: number) => Math.round(v * 100) / 100 === Math.round(v) ? Math.round(v).toLocaleString('en-IN') : v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
