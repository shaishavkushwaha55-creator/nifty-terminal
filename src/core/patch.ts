// Long/Short patch (R5, app 0.12.0): the approved design "Patch ki poori jaankari" and "Real desk".
// A patch is a plan drawn on the NIFTY chart: entry, TP and SL as NIFTY levels, from a start time to a patch end.
// It is linked to one option contract and shows that contract's premium and ₹ P&L. It is a calculation, not an order.
// One formula for the chart labels, the panel and (later) the dock planner: everything goes through PatchMarket.
// 0.35.0: a futures trade has a futures patch: its price is the chart's price, ₹ = (price − entry) × quantity, no strike, premium, theta or Greeks.
import { amount, inDollars } from './money';
import { futuresCharges, roundTripCharges, type ChargeRates } from './calc/charges';
import { hitTimes, pDecided, type HitTimes } from './calc/timeModel';
import { suggestLots, type LotResult } from './calc/lots';

export type OptType = 'CE' | 'PE';
export interface PatchContract { type: OptType | 'FUT'; /** 0 for futures */ K: number; exp: number; side: 'buy' | 'sell' }
export const futuresContract = (side: 'long' | 'short'): PatchContract => ({ type: 'FUT', K: 0, exp: 0, side: side === 'long' ? 'buy' : 'sell' });
/** Saved with the patch drawing. contract null = default (current expiry ATM, Long → CE buy, Short → PE buy). lots null = AUTO. */
export interface PatchData {
  pid: string; contract: PatchContract | null; lots: number | null; inTrade: boolean; note?: string;
  /** 0.13.0: the paper position this patch belongs to (made automatically on a fill, or linked by "Trade this patch").
   *  0.28.0: in = NIFTY at the fill; sl = the NIFTY stop planned at that moment (the traded patch's SL, or the order's own
   *  NIFTY-level stop; absent when none was planned). Both stay as they were when the patch is moved later: they give the R. */
  pos?: { key: string; g0: number; in?: number; sl?: number; /** the position's number in the account (0.30.0) */ n?: number;
    /** 0.30.0: when the trade was closed (global minute), and its result: ₹ before charges, charges. The chart shows a closed trade
     *  as a small box from its entry to its exit with this result. */
    out?: number; res?: [number, number]; /** closed by its target or its stop (absent: by hand or otherwise) */ how?: 'tp' | 'sl' };
  /** "Trade this patch" was pressed: the next fill in this contract links to this patch instead of making a new one. */
  pending?: boolean;
  /** The linked position was closed. */
  closed?: boolean;
  /** 0.40.0: not on the chart: the player took it away, or "Auto patch" was off when the trade was filled. It is kept while the trade is open, so that no new one is made and it can come back. */
  off?: boolean;
  /** 0.15.0: false = the bell is off (no alerts for this patch). */
  alerts?: boolean;
}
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
  /** ₹ of margin for one lot of futures now (0.35.0). */
  futMargin: number;
  /** … and for one lot of this option, sold (0.65.0). Absent: not known here, and its lots follow the risk alone. */
  optMargin?(c: PatchContract): number;
  /** What orders cost here (0.41.0); absent: Zerodha's rates. */
  rates?: ChargeRates;
  /** Available balance (paper now, Kite later); null = not known. */
  balance: number | null;
  /** NIFTY 1-minute sigma in points (last 20 days). */
  sigma: number;
  /** Open lots in this contract on the same side (0 = no position). key: the trade this patch belongs to, when it has one: on real prices there are two accounts, paper and his own at the broker (0.58.0). */
  positionLots(c: PatchContract, key?: string): number;
  /** Average fill price of that position (null = no position): a patch on a real position uses the real entry premium. */
  positionAvg(c: PatchContract, key?: string): number | null;
  /** Whose position that is, in words; absent: the paper account's. */ positionIn?(c: PatchContract, key?: string): string;
  /** Date label of a global minute ("01 Dec"), for patches that run past one session. */
  dayLabel(g: number): string;
  /** Minutes in one session (375) and the clock for a global minute, as the player reads it (after: seconds into it). */
  day: number; clock(g: number, after?: number): string;
  /** NIFTY now and the global minute now (a market order enters here, not at the patch's entry). */
  spot: number; now: number;
  /** 0.43.0, a market beside NIFTY: its name, the stop distance of a new patch, the minutes of day d's session; and, when it is priced in $ and has no options:
   *  ₹ that a point of one lot is worth, ₹ for one $, the commission ($ for one lot and side), the smallest order and its step. */
  name?: string; stop?: number; dayLen?(d: number): number; /** the longest new patch, minutes (0.59.0) */ most?: number; /** its price step; absent: 0.05 */ tick?: number; /** real prices (0.57.0): no order leaves MAARG; this is what his broker calls the contract */ place?(c: PatchContract): string | null; /** … and a paper account trades on them (0.58.0): its money and his own at the broker, and which of them this patch counts with */ paper?: { now: 'paper' | 'own'; free: number; own: number | null; at: string }; /** said under the patch's name, when a premium is not one that was traded (0.57.0) */ note?: string; /** a place to plan only: no order can come from here */ still?: true; fx?: { value: number; rate: number; fee: number; min: number; step: number };
}
export interface RiskPrefs { minLoss: number; maxLoss: number; rr: number; charges: boolean }
export const RR_CHOICES = [1, 2, 3];
export const DEFAULT_SL_POINTS = 30;

export const geoOf = (kind: 'long' | 'short', pts: { g: number; p: number }[]): PatchGeo =>
  ({ side: kind, g0: pts[0].g, g1: pts[1].g, en: pts[0].p, tp: pts[1].p, sl: pts[2].p });

/** The contract a patch uses: the one chosen, or the default (ATM of the entry, current expiry, Long → CE buy, Short → PE buy). */
export function contractOf(geo: PatchGeo, data: PatchData | undefined, m: PatchMarket): { c: PatchContract; isDefault: boolean } {
  if (data?.contract) return { c: data.contract.type === 'FUT' ? futuresContract(geo.side) : data.contract, isDefault: false };      // futures: a long patch buys, a short one sells
  if (m.fx) return { c: futuresContract(geo.side), isDefault: true };                             // a market without options
  return { c: { type: geo.side === 'long' ? 'CE' : 'PE', K: Math.round(geo.en / m.strikeStep) * m.strikeStep, exp: m.expiryFor(geo.g0), side: 'buy' }, isDefault: true };
}
export const contractText = (c: PatchContract, name = 'NIFTY') => (c.type === 'FUT' ? `${name === 'NIFTY' ? 'NIFTY FUT' : name} · ${c.side === 'buy' ? 'Buy' : 'Sell'}` : `${c.K.toLocaleString('en-IN')} ${c.type} · ${c.side === 'buy' ? 'Buy' : 'Sell'}`);

export interface PremRow { dm: number; tag: string; clock: string; flat: Cell; tp: Cell; sl: Cell; isEnd: boolean }
export interface Cell { prem: number; pnl: number }
export interface PatchPlan {
  c: PatchContract; isDefault: boolean;
  a: number; b: number; h: HitTimes; dur: number;
  pe: number; slEnd: number; lots: number; q: number; /** need is margin (futures, a sold option), not a premium (0.65.0) */ margin: boolean; /** ₹ that a point of one unit is worth: 1 in NIFTY (0.43.0) */ w: number; mode: 'AUTO' | 'MANUAL' | 'POSITION';
  lot: LotResult; grossRisk: number; riskNet: number; need: number; afford: boolean; orders: number; split: string;
  tpT: number; slT: number; tpLate: boolean; slLate: boolean; tpPrem: number; slPrem: number; tpNet: number; slNet: number;
  tpTheta: number; slTheta: number; rr: number; ptsRR: number; rrOk: boolean;
  /** Win rate needed to break even at these ₹ (after theta, and charges if on): |SL ₹| ÷ (TP ₹ + |SL ₹|). null if not defined. */
  breakEven: number | null; peModel: number; peFromPosition: boolean;
  theta10: number; flatEnd: number; pIn: number; pTP: number; rows: PremRow[];
  greeks: { delta: number; gamma: number; thetaDay: number; vega: number; iv: number };
}

/** Every number of the patch panel. Lots: the smaller of the risk limit and the balance limit, without charges (user's rule). */
export function planPatch(geo: PatchGeo, data: PatchData | undefined, m: PatchMarket, risk: RiskPrefs): PatchPlan {
  const { c, isDefault } = contractOf(geo, data, m);
  const buy = c.side === 'buy', sgn = buy ? 1 : -1, fut = c.type === 'FUT', w = m.fx?.value ?? 1, fees = m.fx ? (_a: number, _b: number, q: number) => ({ total: 2 * m.fx!.fee * q * m.fx!.rate }) : fut ? futuresCharges : roundTripCharges;
  const a = Math.abs(geo.tp - geo.en), b = Math.abs(geo.sl - geo.en);
  const h = hitTimes(a, b, Math.max(0.01, m.sigma));
  const dur = Math.max(1, geo.g1 - geo.g0);
  const pAt = (lvl: number, dm: number) => (fut ? lvl : m.prem(c, lvl, geo.g0 + dm));                  // futures: the price is the level
  const own = !fut || (!!data?.pos && !data.closed), key = data?.pos && !data.closed ? data.pos.key : undefined, held = own ? m.positionLots(c, key) : 0;                    // there is only one futures contract: a plan drawn beside an open trade is not that trade
  const peModel = pAt(geo.en, 0), avg = held > 0 ? m.positionAvg(c, key) : null;
  const pe = avg ?? peModel, slEnd = pAt(geo.sl, dur);                      // a held position uses its real average price
  // risk per lot without charges: what the premium loses at SL by the patch end (buy) or gains (sell)
  const block = fut ? m.futMargin : buy ? null : m.optMargin?.(c) ?? null;                                                                                            // ₹ of margin for one lot; null: it is bought for its premium, or nobody knows
  const lot = suggestLots({ entryPrem: pe, slPrem: buy ? slEnd : 2 * pe - slEnd, lotSize: m.lotSize * w, maxLoss: risk.maxLoss, minLoss: risk.minLoss, balance: buy || block != null ? m.balance : null, freezeQty: m.freezeQty, ...(block != null ? { perLot: block } : {}), ...(m.fx ? { step: m.fx.step } : {}) });
  const mode: PatchPlan['mode'] = held > 0 ? 'POSITION' : data?.lots != null ? 'MANUAL' : 'AUTO';
  const lots = Math.max(m.fx?.min ?? 1, held > 0 ? held : data?.lots ?? (lot.lots || (m.fx?.min ?? 1)));
  const q = lots * m.lotSize;
  const gross = (p0: number, p1: number) => Math.round(sgn * (p1 - p0) * q * w) + 0;
  const net = (p0: number, p1: number) => Math.round(sgn * (p1 - p0) * q * w - (buy ? fees(p0, p1, q, m.rates).total : fees(p1, p0, q, m.rates).total));
  const pnl = (p0: number, p1: number) => (risk.charges && !fut ? net(p0, p1) : gross(p0, p1));      // futures: points × quantity, as it can be worked out by hand; the charges stand beside it
  const tpT = Math.min(h.tTP, dur), slT = Math.min(h.tSL, dur);
  const tpPrem = pAt(geo.tp, tpT), slPrem = pAt(geo.sl, slT);
  const tpNet = pnl(pe, tpPrem), slNet = pnl(pe, slPrem);
  const rr = slNet < 0 ? tpNet / Math.abs(slNet) : Infinity;
  const day0 = toClose(m, geo.g0);
  const rows: PremRow[] = fut ? [] : ([[10, '+10 min'], [30, '+30 min'], [60, '+1 hour'], [dur, 'patch end'], [day0, 'close']] as [number, string][])
    .filter(([dm], i) => i >= 3 || dm < dur)                                  // no "+1 hour" row past the patch end
    .filter(([dm], i) => i !== 4 || dm !== dur)                               // patch ending at 15:30: one row
    .sort((x, y) => x[0] - y[0])
    .map(([dm, tag]) => {
      const cell = (lvl: number): Cell => { const p = pAt(lvl, dm); return { prem: p, pnl: pnl(pe, p) }; };
      return { dm, tag, clock: tag === 'close' ? m.clock(geo.g0 + day0 - 1, 60) : whenText(m, geo.g0 + dm, geo.g0), flat: cell(geo.en), tp: cell(geo.tp), sl: cell(geo.sl), isEnd: dm === dur };
    });
  const perOrder = Math.max(1, Math.floor(m.freezeQty / m.lotSize));
  const orders = Math.ceil(lots / perOrder), need = block != null ? block * lots : pe * q;
  return {
    c, isDefault, a, b, h, dur, pe, slEnd, lots, q, w, mode, lot, margin: block != null,
    grossRisk: Math.round(Math.abs(lot.riskPerLot) * lots), riskNet: -net(pe, slEnd),
    need: Math.round(need), afford: (!buy && block == null) || held > 0 || m.balance == null || need <= m.balance,
    orders, split: lots > perOrder ? `${perOrder} + ${lots - perOrder}${lots > 2 * perOrder ? ' …' : ''} lots` : `${lots} lots`,
    tpT, slT, tpLate: h.tTP > dur, slLate: h.tSL > dur, tpPrem, slPrem, tpNet, slNet,
    tpTheta: tpNet - pnl(pe, pAt(geo.tp, 0)), slTheta: slNet - pnl(pe, pAt(geo.sl, 0)),
    rr, ptsRR: b > 0 ? a / b : 0, rrOk: rr >= risk.rr,
    breakEven: tpNet > 0 && slNet < 0 ? Math.abs(slNet) / (tpNet + Math.abs(slNet)) : null, peModel, peFromPosition: avg != null,
    theta10: gross(pe, pAt(geo.en, 10)), flatEnd: gross(pe, pAt(geo.en, dur)),
    pIn: pDecided(a, b, Math.max(0.01, m.sigma), dur), pTP: h.pTP, rows,
    greeks: fut ? { delta: 1, gamma: 0, thetaDay: 0, vega: 0, iv: 0 } : m.greeks(c, geo.en, geo.g0)
  };
}

/** Minutes from g to the close of its day; after 15:30, when only futures and later options trade (0.60.0), to the end of that. */
export function toClose(m: Pick<PatchMarket, 'day' | 'dayLen'>, g: number): number { const at = g % m.day, n = m.dayLen?.(Math.floor(g / m.day)) ?? m.day; return Math.max(1, n > at ? n - at : m.day - at); }

/** A new patch where the user clicked: SL 30 points away, TP = SL × the chosen RR, end today 15:15. */
export function newPatchPoints(side: 'long' | 'short', at: { g: number; p: number }, rr: number, day = 375, /** the market's stop distance, and the minutes of a day (0.43.0) */ stop = DEFAULT_SL_POINTS, len: (d: number) => number = () => day, /** a market that trades nearly around the clock: so many minutes at most (0.59.0) */ most = Infinity): { g: number; p: number }[] {
  const dir = side === 'long' ? 1 : -1, g0 = Math.round(at.g), d0 = Math.floor(g0 / day) * day, n = len(d0 / day);
  const end1515 = d0 + n - 15, last = d0 + n - 1;                                 // 15:15 and 15:29
  const g1 = Math.min(g0 + most, g0 < end1515 - 15 ? end1515 : Math.max(g0 + 5, Math.min(last, g0 + 30)));
  const r = (x: number) => Math.round(x * 100) / 100;
  return [{ g: g0, p: r(at.p) }, { g: g1, p: r(at.p + dir * stop * rr) }, { g: g1, p: r(at.p - dir * stop) }];
}

/** Clock of a global minute, with the date when it is not on the reference minute's day ("09:45 · 02 Dec"). */
export function whenText(m: Pick<PatchMarket, 'clock' | 'dayLabel' | 'day'>, g: number, ref: number): string {
  return Math.floor(g / m.day) === Math.floor(ref / m.day) ? m.clock(g) : `${m.clock(g)} · ${m.dayLabel(g)}`;
}

/** What counts for the patch of a trade is what happened since its fill, wherever the player has slid the drawing (0.40.0). */
export const sinceFill = (geo: PatchGeo, d: Pick<PatchData, 'pos'> | undefined): PatchGeo => (d?.pos ? { ...geo, g0: d.pos.g0, g1: Math.max(geo.g1, d.pos.g0 + 1) } : geo);

/** Which patch a trade is: gains when NIFTY rises (CE buy, PE sell) = Long; gains when it falls (PE buy, CE sell) = Short. */
export const sideOfTrade = (type: OptType | 'FUT', buy: boolean): 'long' | 'short' => ((type !== 'PE') === buy ? 'long' : 'short');

/** The patch made for a fill (0.13.0): entry = NIFTY at the fill, SL = the bracket's NIFTY stop if there is one,
 *  else 30 points; TP = SL distance × RR (1:2 by default); end like a new patch (15:15). */
export function autoPatchPoints(side: 'long' | 'short', g0: number, entry: number, niftyExits: number[], rr: number, day = 375, far = DEFAULT_SL_POINTS, len?: (d: number) => number, most?: number) {
  const dir = side === 'long' ? 1 : -1;
  const stop = niftyExits.find(l => (l - entry) * dir < 0), target = niftyExits.find(l => (l - entry) * dir > 0);
  const dist = stop != null ? Math.abs(entry - stop) : far;
  const pts = newPatchPoints(side, { g: g0, p: entry }, rr, day, far, len, most);
  const r = (x: number) => Math.round(x * 100) / 100;
  pts[2].p = r(entry - dir * dist);
  pts[1].p = target != null ? r(target) : r(entry + dir * dist * rr);
  return pts;
}

/** The NIFTY level at which the option is worth this premium at minute g (option model): a target or stop set on the premium,
 *  as a level on the chart (0.30.0). null when no level within 10% of `spot` gives it. */
export function levelForPremium(m: Pick<PatchMarket, 'prem'>, c: PatchContract, prem: number, spot: number, g: number): number | null {
  const up = c.type === 'CE' ? 1 : -1, at = (S: number) => m.prem(c, S, g); let lo = spot * 0.9, hi = spot * 1.1;
  if ((prem - at(lo)) * up < 0 || (prem - at(hi)) * up > 0) return null;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if ((at(mid) - prem) * up >= 0) hi = mid; else lo = mid; }
  return Math.round((lo + hi) / 2 * 20) / 20;
}

/** Handles: 0 entry at the end (also moves the end), 1 TP at the start, 2 TP at the end, 3 SL at the start, 4 SL at the end,
 *  5 entry at the start (also moves the start). Free in time (a patch may run over several sessions) and in size;
 *  only TP stays on the profit side and SL on the loss side of the entry, and the end stays after the start. */
export function movePatchHandle(kind: 'long' | 'short', pts: { g: number; p: number }[], h: number, to: { g: number; p: number }, /** the patch of an open trade (0.35.0): the entry stays at the fill, and target and stop may stand on either side of it */ trade = false, /** the market's price step: target and stop stay that far from the entry */ gap = 0.05): { g: number; p: number }[] {
  let [E, T, S] = pts.map(q => ({ ...q }));
  to = { g: Math.round(to.g), p: to.p };                                         // whole minutes
  const up = kind === 'long' ? 1 : -1;
  const clampTP = (p: number) => (trade ? p : up > 0 ? Math.max(E.p + gap, p) : Math.min(E.p - gap, p));
  const clampSL = (p: number) => (trade ? p : up > 0 ? Math.min(E.p - gap, p) : Math.max(E.p + gap, p));
  const start = (g: number) => Math.min(g, T.g - 1), end = (g: number) => Math.max(g, E.g + 1);
  const entry = (p: number) => { if (trade) return E.p; const lo = Math.min(T.p, S.p) + gap, hi = Math.max(T.p, S.p) - gap; return Math.min(hi, Math.max(lo, p)); };
  switch (h) {
    case 0: { E = { g: E.g, p: entry(to.p) }; const g1 = end(to.g); T.g = g1; S.g = g1; break; }
    case 5: E = { g: start(to.g), p: entry(to.p) }; break;
    case 1: E.g = start(to.g); T.p = clampTP(to.p); break;
    case 2: { T.p = clampTP(to.p); const g1 = end(to.g); T.g = g1; S.g = g1; break; }
    case 3: E.g = start(to.g); S.p = clampSL(to.p); break;
    default: { S.p = clampSL(to.p); const g1 = end(to.g); T.g = g1; S.g = g1; }
  }
  return [E, T, S];
}
/** Drag one side of a patch (0.29.0): the TP, SL or entry line changes only that price, the left or right side only the start
 *  or the end. The levels keep their order and the end stays after the start, as with the handles. */
export function movePatchSide(kind: 'long' | 'short', pts: { g: number; p: number }[], side: 'tp' | 'sl' | 'en' | 'l' | 'r', to: { g: number; p: number }, trade = false, gap = 0.05): { g: number; p: number }[] {
  const [E, T, S] = pts, at = { g: Math.round(to.g), p: to.p };
  if (side === 'tp') return movePatchHandle(kind, pts, 2, { g: T.g, p: at.p }, trade, gap);
  if (side === 'sl') return movePatchHandle(kind, pts, 4, { g: S.g, p: at.p }, trade, gap);
  if (side === 'en') return movePatchHandle(kind, pts, 5, { g: E.g, p: at.p }, trade, gap);
  if (side === 'l') return movePatchHandle(kind, pts, 5, { g: at.g, p: E.p }, trade, gap);
  return movePatchHandle(kind, pts, 0, { g: at.g, p: E.p }, trade, gap);
}

/** The TP level that gives the chosen ₹ RR (TP ₹ ÷ SL ₹ after theta, and charges if on) for this SL: in MAARG, RR is in ₹,
 *  not in NIFTY points (an option buyer's 1:2 in points is less than 1:2 in ₹ because of theta, charges and delta < 1).
 *  null when even 10× the SL distance cannot reach it. */
export function tpForRupeeRR(geo: PatchGeo, data: PatchData | undefined, m: PatchMarket, risk: RiskPrefs, target = risk.rr): number | null {
  const dir = geo.side === 'long' ? 1 : -1, b = Math.abs(geo.sl - geo.en);
  const k = Math.round(1 / (m.tick ?? 0.05)), r2 = (x: number) => Math.round((dir > 0 ? Math.ceil(x * k - 1e-7) : Math.floor(x * k + 1e-7)) * (100 / k)) / 100;   // on the market's price step (NIFTY: 0.05; 0.29.0), away from the entry: never below the target
  if (!(b > 0)) return null; if (m.fx || data?.contract?.type === 'FUT') return r2(geo.en + dir * b * target);      // futures: ₹ and points are the same ratio
  const rrAt = (dist: number) => planPatch({ ...geo, tp: geo.en + dir * dist }, data, m, risk).rr;
  let lo = b * 0.25, hi = b * 10;
  if (rrAt(hi) < target) return null;
  if (rrAt(lo) >= target) return r2(geo.en + dir * lo);
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (rrAt(mid) >= target) hi = mid; else lo = mid; }
  return r2(geo.en + dir * hi);
}

/** Can a market order trade this patch now? TP must still be ahead of NIFTY and SL behind it. */
export function tradableNow(geo: PatchGeo, spot: number, name = 'NIFTY'): string | null {
  const dir = geo.side === 'long' ? 1 : -1;
  if ((geo.tp - spot) * dir <= 0) return `${name} (${pts(spot)}) is already at or past the TP. Move the TP first.`;
  if ((geo.sl - spot) * dir >= 0) return `${name} (${pts(spot)}) is already at or past the SL. Move the SL first.`;
  return null;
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
/** Amounts in ₹, written as this player reads them (0.55.0). */
export const rupees = (v: number) => amount(v);
export const signedRupees = (v: number) => amount(v, { plus: true });
/** +$40, −$12.50: a result in a market priced in $ (0.43.0). */
export const signedDollars = (v: number) => { const r = Math.round(v * 100) / 100; return (r > 0 ? '+$' : r < 0 ? '−$' : '$') + Math.abs(r).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 }); };
/** A result in ₹; where the market is priced in $, in both, unless he reads in $ anyway. */
export const signedMoney = (v: number, m: Pick<PatchMarket, 'fx'>) => (m.fx ? `${signedDollars(v / m.fx.rate)}${inDollars() ? '' : ` · ${signedRupees(v)}`}` : signedRupees(v));
export const minutesText = (m: number) => { m = Math.round(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
export const pts = (v: number) => Math.round(v * 100) / 100 === Math.round(v) ? Math.round(v).toLocaleString('en-IN') : v.toLocaleString('en-IN', { maximumFractionDigits: 2 });

// ----- trades and patches share one truth: the paper position (0.13.0) -----
export interface OpenOption { key: string; /** the position's number, when the account has one */ n?: number | null; type: string; K?: number; exp?: number; qty: number; g0: number | null; spotIn: number | null; niftyExits: number[];
  /** 0.35.0: where its target and its stop stand now, as levels of the chart; null: not set. Absent: the patch keeps its own levels. */
  tp?: number | null; sl?: number | null }
export interface PatchItem { id: string; kind: string; patch?: PatchData; pts?: { g: number; p: number }[] }
export type PatchAction =
  | { op: 'create'; side: 'long' | 'short'; pts: { g: number; p: number }[]; patch: PatchData }
  | { op: 'update'; id: string; patch: PatchData; pts?: { g: number; p: number }[] }
  | { op: 'remove'; id: string };

/** What to do with patches after the positions changed:
 *  - a new position gets its patch: the one marked by "Trade this patch" in that contract, else a new 1:RR patch from the fill (futures too since 0.35.0);
 *  - a patch whose position is open again is IN; a patch whose position is gone is marked closed and no longer IN.
 *  Hidden patches are treated the same (hiding only hides the drawing). Idempotent: running it again changes nothing.
 *  0.40.0: a patch is only a drawing. Where its trade has a real target or stop, that side stands at the order; the other side stays where the player left it. */
export function syncTradePatches(patches: PatchItem[], positions: OpenOption[], rr: number, day = 375,
  /** optional: TP for the chosen ₹ RR (see tpForRupeeRR); without it the TP is SL distance × RR in points */
  solveTP?: (side: 'long' | 'short', pts: { g: number; p: number }[], c: PatchContract) => number | null,
  /** optional: when the trade of this position ended and what it made */
  ended?: (pos: { key: string; g0: number; in?: number; n?: number }) => { out: number; res: [number, number]; how?: 'tp' | 'sl' } | null,
  /** false: a new trade gets its patch, but not on the chart ("Auto patch" is off) */
  auto = true,
  /** the market's stop distance and the minutes of its days (0.43.0) */
  base?: { stop?: number; len?: (d: number) => number; most?: number }): PatchAction[] {
  const out: PatchAction[] = [], used = new Set<string>();
  const pids = patches.map(p => p.patch?.pid);
  const link = (o: OpenOption, sl?: number) => ({ key: o.key, g0: o.g0 as number, in: o.spotIn as number, ...(sl != null ? { sl } : {}), ...(o.n ? { n: o.n } : {}) });
  const same = (c: PatchContract | null, o: OpenOption, buy: boolean) => !!c && c.type === o.type && (c.type === 'FUT' || (c.K === o.K && c.exp === o.exp)) && (c.side === 'buy') === buy;
  // the patch of an open trade stands where the account says: entry at the average, target and stop where they are set (0.35.0)
  const follow = (o: OpenOption, side: 'long' | 'short', pts: { g: number; p: number }[] | undefined) => {
    if (!pts || (o.tp === undefined && o.sl === undefined)) return null; const dir = side === 'long' ? 1 : -1, en = o.spotIn as number, near = (x: number, y: number) => Math.abs(x - y) < 0.004, q = pts.map(x => ({ ...x }));
    const by = en - pts[0].p; q[0].p = en; if (o.tp != null) q[1].p = o.tp; else if (!near(by, 0) && (q[1].p - en) * dir <= 0) q[1].p += by; if (o.sl != null) q[2].p = o.sl; else if (!near(by, 0) && (q[2].p - en) * dir >= 0) q[2].p += by;
    return q.every((x, k) => near(x.p, pts[k].p)) ? null : q;
  };
  for (const o of positions) {
    const opt = o.type === 'CE' || o.type === 'PE', fut = o.type === 'FUT'; if ((!opt && !fut) || !o.qty || o.g0 == null || o.spotIn == null || (opt && (o.K == null || o.exp == null))) continue;
    const buy = o.qty > 0, c: PatchContract = fut ? futuresContract(buy ? 'long' : 'short') : { type: o.type as OptType, K: o.K!, exp: o.exp!, side: buy ? 'buy' : 'sell' };
    // the same contract closed and bought again inside one minute is a new trade with a new patch (0.30.0)
    const mine = patches.find(p => p.patch?.pos?.key === o.key && (o.n && p.patch.pos.n ? p.patch.pos.n === o.n : p.patch.pos.g0 === o.g0 && (!p.patch.closed || p.patch.pos.in == null || Math.abs(p.patch.pos.in - o.spotIn!) < 0.005)));
    if (mine) {
      // the first stop of the trade is the planned one, also when it was set after the fill: it gives the R in the journal
      used.add(mine.id); const back = !mine.patch!.inTrade || mine.patch!.closed, pts = follow(o, mine.kind as 'long' | 'short', mine.pts), plan = mine.patch!.pos!.sl == null && o.sl != null && (o.sl - (mine.patch!.pos!.in ?? o.spotIn)) * (mine.kind === 'long' ? 1 : -1) < 0 ? o.sl : null; if (!back && !pts && plan == null) continue;
      const { out: _o, res: _r, how: _h, ...pos } = mine.patch!.pos!; void _o; void _r; void _h; if (plan != null) pos.sl = plan; out.push({ op: 'update', id: mine.id, patch: back ? { ...mine.patch!, inTrade: true, closed: false, pos } : { ...mine.patch!, pos }, ...(pts ? { pts } : {}) }); continue;
    }
    const side = sideOfTrade(o.type as OptType | 'FUT', buy);
    // planned with a patch: the same contract, or futures in place of the option of the plan (and the other way round) in the same direction
    const marked = patches.find(p => p.patch?.pending && !used.has(p.id) && same(p.patch.contract, o, buy)) ?? patches.find(p => p.patch?.pending && !used.has(p.id) && p.kind === side && (p.patch.contract?.type === 'FUT') !== fut);
    if (marked) {                                                         // the patch becomes the trade: its entry moves to the fill
      used.add(marked.id);
      const dir = side === 'long' ? 1 : -1, old = (marked as PatchItem & { pts?: { g: number; p: number }[] }).pts;
      const keep = old && (old[1].p - o.spotIn) * dir > 0 && (old[2].p - o.spotIn) * dir < 0;
      const pts = keep ? [{ g: o.g0, p: o.spotIn }, { g: Math.max(old![1].g, o.g0 + 1), p: old![1].p }, { g: Math.max(old![2].g, o.g0 + 1), p: old![2].p }] : autoPatchPoints(side, o.g0, o.spotIn, o.niftyExits, rr, day, base?.stop, base?.len, base?.most);
      const own = o.niftyExits.find(l => (l - o.spotIn!) * dir < 0);
      out.push({ op: 'update', id: marked.id, patch: { ...marked.patch!, pending: false, closed: false, inTrade: true, contract: c, pos: link(o, own ?? (keep ? pts[2].p : undefined)) }, pts });
      continue;
    }
    const pid = nextPid(pids); pids.push(pid);
    const pts = autoPatchPoints(side, o.g0, o.spotIn, o.niftyExits, rr, day, base?.stop, base?.len, base?.most), dir = side === 'long' ? 1 : -1;
    if (solveTP && !o.niftyExits.some(l => (l - o.spotIn!) * dir > 0)) { const t = solveTP(side, pts, c); if (t != null) pts[1].p = t; }   // a bracket target is kept as it is
    out.push({ op: 'create', side, pts, patch: { pid, contract: c, lots: null, inTrade: true, ...(auto ? {} : { off: true }), pos: link(o, o.niftyExits.find(l => (l - o.spotIn!) * dir < 0)) } });
  }
  for (const p of patches) {
    const pos = p.patch?.pos; if (!pos || used.has(p.id) || p.patch!.closed) continue;
    if (!positions.some(o => o.key === pos.key && (o.n && pos.n ? o.n === pos.n : o.g0 === pos.g0) && o.qty)) { if (p.patch!.off && pos.sl == null) { out.push({ op: 'remove', id: p.id }); continue; } const e = ended?.(pos) ?? null; out.push({ op: 'update', id: p.id, patch: { ...p.patch!, inTrade: false, closed: true, ...(e ? { pos: { ...pos, ...e } } : {}) } }); }
  }
  return out;
}

// ----- where the market has got to inside a patch (0.13.1) -----
export interface PatchProgress {
  /** price has traded at the entry since the start (always true for a patch on an open position) */
  started: boolean; gEntry: number | null;
  /** furthest NIFTY went toward TP and toward SL after the entry, in points and as a share of the distance (0–1) */
  fav: number; adv: number; favPct: number; advPct: number;
  /** the first of TP or SL that traded (both in one 1-minute candle: 'both'), and when */
  decided: 'tp' | 'sl' | 'both' | null; gHit: number | null;
  /** NIFTY now relative to the patch, while it is running: share of the way to TP (> 0) or to SL (< 0) */
  nowPct: number | null;
}
/** From 1-minute bars (g = start minute, h, l) between the patch start and now. TP/SL are decided by the first touch:
 *  what happens after that no longer counts for this patch. */
export function patchProgress(geo: PatchGeo, bars: { g: number; h: number; l: number; c?: number }[], linked: boolean, spot: number | null,
  /** the trade is open: only its own orders decide it, not a candle that touched the level (0.35.0) */ open = false): PatchProgress {
  const up = geo.side === 'long', a = Math.abs(geo.tp - geo.en), b = Math.abs(geo.sl - geo.en);
  let started = linked, gEntry: number | null = linked ? geo.g0 : null, fav = 0, adv = 0;
  let decided: PatchProgress['decided'] = null, gHit: number | null = null;
  for (const x of bars) {
    if (x.g < geo.g0 || x.g >= geo.g1) continue;
    if (!started) { if (x.l <= geo.en && x.h >= geo.en) { started = true; gEntry = x.g; } else continue; }
    // the minute of a trade's fill also holds prices from before the fill: only its last price is known to be after it (0.30.0)
    const own = linked && x.g === geo.g0 && x.c != null, h = own ? x.c! : x.h, l = own ? x.c! : x.l;
    fav = Math.max(fav, up ? h - geo.en : geo.en - l);
    adv = Math.max(adv, up ? geo.en - l : h - geo.en);
    const t = fav >= a, s = adv >= b;
    if (open) continue;
    if (t || s) { decided = t && s ? 'both' : t ? 'tp' : 'sl'; gHit = x.g; break; }
  }
  fav = Math.min(Math.max(0, fav), a); adv = Math.min(Math.max(0, adv), b);
  let nowPct: number | null = null;
  if (started && !decided && spot != null) { const mv = (spot - geo.en) * (up ? 1 : -1); nowPct = mv >= 0 ? Math.min(1, mv / a) : -Math.min(1, -mv / b); }
  return { started, gEntry, fav, adv, favPct: a ? fav / a : 0, advPct: b ? adv / b : 0, decided, gHit, nowPct };
}

/** The bars between two global minutes (binary search: the 1-minute series is long). */
export function barsBetween<T extends { g: number }>(bars: T[], n: number, g0: number, g1: number): T[] {
  const lower = (g: number) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (bars[m].g < g) lo = m + 1; else hi = m; } return lo; };
  return bars.slice(lower(g0), lower(g1));
}
/** ₹ P&L of a patch's contract if its premium is `prem` now (sign by Buy/Sell, charges if on). */
export function pnlAt(r: Pick<PatchPlan, 'c' | 'pe' | 'q'> & { w?: number }, prem: number, charges: boolean, rates?: ChargeRates): number {
  const buy = r.c.side === 'buy', gross = (buy ? 1 : -1) * (prem - r.pe) * r.q * (r.w ?? 1); if (r.c.type === 'FUT') return Math.round(gross);
  return Math.round(charges ? gross - (buy ? roundTripCharges(r.pe, prem, r.q, rates).total : roundTripCharges(prem, r.pe, r.q, rates).total) : gross);
}

/** One row of the mini monitor (design "Panel: mini live monitor"). */
export interface MonitorRow {
  id: string; pid: string; side: 'long' | 'short'; contract: string; lots: number;
  pending: boolean; away: number; decided: PatchProgress['decided']; favPct: number; advPct: number; nowPct: number | null;
  pnl: number | null; risk: number; warn: boolean; rr: number;
  /** an open trade whose stop is only drawn: nothing limits its loss (0.40.0) */
  noSl?: boolean;
}
