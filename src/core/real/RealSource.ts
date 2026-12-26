// The real market as a source for MAARG's screens (0.57.0): chart, option chain, patches and positions work on it as on the simulated one. No order leaves MAARG: whoever trades with
// real money does it at his broker. With prices of a broker that allows it there is a paper account (0.58.0, RealPaper.ts): the same ticket, positions, target and stop as in SIM,
// filled at the exchange's bid and ask.
import type { ChartFeed } from '../../chart/Chart';
import type { Market } from '../sim/market';
import type { Balance, OrderRequest, OrderResult, Tick } from '../data/DataSource';
import type { ExitChange } from '../exits';
import { SimSource, type SessionInfo } from '../data/SimSource';
import type { PatchContract, PatchMarket } from '../patch';
import { r05 } from '../sim/pricing';
import { WD, clockText, shownZone, wallOf } from '../time';
import { dateIn } from '../broker/types';
import { INDEX_DAY, foMinutes, tradesOn, type RealMarket, type RealQuote } from './market';
import type { PaperInst, RealPaper } from './RealPaper';
import { OWN, isOwn } from './kept';
import { roundTripCharges } from '../calc/charges';

const NO = 'MAARG does not send orders to your broker. Place it there.', /** no price for so long: nothing is filled at the last one */ STALE_MS = 15_000;
/** pre: before 9:15 on a trading day; open: everything trades; late: the index is closed, its futures and options still trade. */
export type RealTime = 'pre' | 'open' | 'late' | 'closed';

export class RealSource extends SimSource {
  /** Free for new trades at the broker, ₹; null: not known. */ money: number | null = null;
  /** The paper account on these prices; null: this broker does not allow it. */ paper: RealPaper | null = null;
  /** Whose money a patch counts with, when both are there: the paper account's, or his own at the broker. */ purse: 'paper' | 'own' = 'paper';
  /** When prices came last, ms. */ fed = 0; /** No older candles are on their way any more (0.64.0). */ whole = false;
  constructor(readonly rk: RealMarket, /** the broker the prices come from */ readonly from: string, /** the exchange's time, ms */ private at: () => number) { super(0, undefined, null, rk as unknown as Market); }

  // ---------------------------------------------------------------- the clock is the exchange's
  phase(): RealTime { const t = this.at(), day = dateIn(t), d = this.rk.dayIndex(day); if (d === undefined || !tradesOn(day)) return 'closed'; const s = t - this.rk.openAt(d); return s < 0 ? 'pre' : s < INDEX_DAY * 60_000 ? 'open' : s < foMinutes(day) * 60_000 ? 'late' : 'closed'; }
  /** Prices can come now. */
  get awake() { const p = this.phase(); return p === 'open' || p === 'late'; }
  get atClose() { return !this.awake; }
  tick(): Tick { const mk = this.rk, g = mk.S.cursor, on = this.awake; return { spot: mk.spot(), time: mk.clock(g), date: mk.date(on ? mk.LIVE0 * mk.DAY : g), live: true, clock: on ? clockText(this.at(), true) : mk.clock(g, 60, true), market: on ? 'open' : 'closed' }; }
  fineClock() { return this.tick().clock!; }
  /** The paper account counts its margin itself (RealPaper.ts). */
  get blocks() { return false; }
  /** For the time left in the candle in progress; none when the index is closed. */
  sessionSeconds() { return this.phase() === 'open' && this.rk.running ? Math.floor((this.at() - this.rk.openAt(this.rk.LIVE0)) / 1000) : null; }
  session(): SessionInfo {
    if (this.awake) return { market: 'open', nextOpen: null, reopensInMs: null }; const mk = this.rk, t = this.at(); let d = mk.dayIndex(dateIn(t)) ?? mk.now().d + 1; while (mk.openAt(d) <= t || !tradesOn(mk.keys[d] ?? '')) d++; const g = d * mk.DAY;
    return { market: 'closed', nextOpen: `${WD[wallOf(shownZone(), mk.utc(g)).wd]} ${mk.date(g)} ${mk.clock(g)}`, reopensInMs: null };
  }
  chartFeed(): ChartFeed { return { ...super.chartFeed(), label: 'NIFTY 50 REAL', isLive: () => true, stops: () => null, book: () => null }; }
  /** Something new has come: every screen looks again. */
  say() { this.emit(); }

  // ---------------------------------------------------------------- orders: on paper, or none
  get hasFlow() { return false; } get canExitPart() { return !!this.paper; } get canSetExits() { return !!this.paper; }
  private refuse(text = NO): OrderResult { this.onRefused?.(); return { ok: false, message: text }; }
  protected closedMsg() { return `The market is closed. It opens ${this.session().nextOpen}.`; }
  /** Why nothing can be traded on paper now, or null. */
  whyNot(): string | null { const p = this.paper; return !p ? NO : !this.awake ? this.closedMsg() : !p.loaded || p.behind ? 'One moment: MAARG is still reading what was traded while it was closed.' : this.at() - this.fed > STALE_MS ? 'No new prices are coming at the moment. Try again when they do.' : null; }
  placeOrder(o: OrderRequest): OrderResult {
    const no = this.whyNot(), p = this.paper; if (no || !p) return this.refuse(no ?? NO); if (o.instrument.type === 'FUT') return this.refuse('Futures are not on paper here: this chart is the index, and a future stands some points above it.');
    const i = SimSource.inst(o.instrument) as PaperInst, q = this.rk.quote(i) as RealQuote, B = this.rk.depth(i), units = Math.floor(o.lots) * this.lotSize, had = this.rk.A.pos[this.rk.ikey(i)]?.q ?? 0, more = o.side < 0 ? Math.max(0, units - Math.max(0, had)) : 0;
    if (q.made || !(q.ltp > 0)) return this.refuse('No price of this contract has come yet. Wait a moment, or choose another one.'); if (B && !(o.side > 0 ? B.a : B.b).length) return this.refuse(o.side > 0 ? 'Nobody sells this contract at the moment.' : 'Nobody buys this contract at the moment.');
    if (more > 0) { const need = p.unit(i) * more, free = p.free(); if (need > free) return this.refuse(`Not enough paper money: selling this needs about ₹${Math.round(need).toLocaleString('en-IN')} as margin, free ₹${Math.max(0, Math.round(free)).toLocaleString('en-IN')}.`); }
    return p.act(() => super.placeOrder(o));
  }
  async placeRemote(o: OrderRequest) { return this.placeOrder(o); }
  exitPosition(key: string, lots?: number): string | null { const no = this.whyNot(); return no || !this.paper ? no ?? NO : this.paper.act(() => super.exitPosition(key, lots)); }
  async exitLots(key: string, lots?: number): Promise<OrderResult> { const no = this.exitPosition(key, lots); return no ? this.refuse(no) : { ok: true, message: null }; }
  async exitAll(cancel: boolean): Promise<OrderResult> { const no = this.whyNot(), p = this.paper; if (no || !p) return this.refuse(no ?? NO); return p.act(() => super.exitAll(cancel)); }
  /** A target or a stop may be changed at any time; a level that the price has passed is refused. */
  async setExits(key: string, e: ExitChange): Promise<OrderResult> { const p = this.paper; return p ? p.act(() => super.setExits(key, e)) : this.refuse(); }
  async moveOrder(id: number, e: ExitChange & { price?: number }): Promise<OrderResult> { const p = this.paper; return p ? p.act(() => super.moveOrder(id, e)) : this.refuse(); }
  cancelOrder(id: number) { this.paper?.act(() => super.cancelOrder(id)); }
  /** The broker that his own positions come from. */ ownAt = '';
  /** What he holds at his broker, for the chart: only to look at. */
  held() { return this.positionsDetailed(this.rk.own).map(x => ({ ...x, key: OWN + x.key, tp: null, sl: null })); }
  /** His positions there were read: one that is not in the list any more was closed. */ ownKnown = false; /** his trades of today there */ ownFills: { key: string; side: 1 | -1; qty: number; px: number; at: number }[] = [];
  /** How a trade of his ended there: when, and what it made before charges and the charges; without a result when it began on another day. */
  ownEnd(pos: { key: string; g0: number }): { out: number; res?: [number, number] } | null {
    const l = this.ownFills.filter(f => f.key === pos.key && f.at >= this.rk.utc(pos.g0)); if (!l.length) return null; const out = this.rk.gAt(Math.floor(Math.max(...l.map(f => f.at)) / 60_000) * 60_000), of = (s: 1 | -1) => { const x = l.filter(f => f.side === s), q = x.reduce((n, f) => n + f.qty, 0); return { q, px: q ? x.reduce((n, f) => n + f.qty * f.px, 0) / q : 0 }; }, b = of(1), s = of(-1), r2 = (x: number) => Math.round(x * 100) / 100;
    return b.q && b.q === s.q ? { out, res: [r2((s.px - b.px) * b.q), r2(roundTripCharges(b.px, s.px, b.q).total)] } : { out };
  }
  play() { /* the exchange has its own clock */ } pause() { /* nor does it stop */ } advance() { /* nothing to work out */ } setControls() { /* nobody controls it */ } command() { return NO; } setCapital() { /* his money is at the broker */ }
  getBalance(): Balance { return this.paper ? { available: Math.round(this.paper.free()), asOf: this.tick().time, source: 'paper' } : { available: Math.round(this.money ?? 0), asOf: this.tick().time, source: 'kite' }; }
  /** Whose money a patch counts with. */
  get purseNow(): 'paper' | 'own' { return this.paper && (this.purse === 'paper' || this.money == null) ? 'paper' : 'own'; }
  /** What a patch asks: premiums from the real ones of this moment. Without any money known the lots follow the risk alone. */
  patchMarket(): PatchMarket {
    const mk = this.rk, one = (c: PatchContract) => ({ type: c.type as 'CE' | 'PE', K: c.K, exp: c.exp });
    const base = super.patchMarket(), own = (c: PatchContract) => { const p = c.type === 'FUT' ? null : this.rk.own.pos[mk.ikey(one(c))], q = p ? (c.side === 'buy' ? p.q : -p.q) : 0; return q > 0 ? p : null; }, lots = (c: PatchContract) => (own(c) ? Math.round(Math.abs(own(c)!.q) / this.lotSize) : 0);
    return { ...base, balance: this.purseNow === 'paper' ? this.getBalance().available : this.money, positionLots: (c, key) => (isOwn(key) ? lots(c) : base.positionLots(c) || (key ? 0 : lots(c))), positionAvg: (c, key) => (isOwn(key) ? own(c)?.avg ?? null : base.positionAvg(c) ?? (key ? null : own(c)?.avg ?? null)), positionIn: (c, key) => (isOwn(key) || (!key && !base.positionLots(c)) ? `your position at ${this.ownAt || 'your broker'}` : 'your paper position'), place: c => (c.type === 'FUT' ? mk.fut?.name : mk.contractOf(one(c))?.name) ?? null, optMargin: this.paper && this.purseNow === 'paper' ? c => this.paper!.unit(one(c)) * this.lotSize : undefined, ...(this.paper ? { paper: { now: this.purseNow, free: this.getBalance().available, own: this.money, at: this.ownAt || 'Broker' } } : {}), prem: (c, S, g) => r05(Math.max(0.05, mk.premAt(one(c), S, g).p)), greeks: (c, S, g) => { const x = mk.premAt(one(c), S, g); return { delta: x.d, gamma: x.g, thetaDay: mk.premAt(one(c), S, g + mk.DAY).p - x.p, vega: x.vega, iv: x.iv * 100 }; } };
  }
}
