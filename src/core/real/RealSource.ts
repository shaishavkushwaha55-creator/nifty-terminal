// The real market as a source for MAARG's screens (0.57.0): chart, option chain, patches and positions work on it as on the simulated one. It only shows. There is no paper
// account on real prices (the exchange does not allow it), and no order leaves MAARG: whoever trades does it at his broker.
import type { ChartFeed } from '../../chart/Chart';
import type { Market } from '../sim/market';
import type { Balance, OrderResult, Tick } from '../data/DataSource';
import { SimSource, type SessionInfo } from '../data/SimSource';
import type { PatchContract, PatchMarket } from '../patch';
import { r05 } from '../sim/pricing';
import { WD, clockText, shownZone, wallOf } from '../time';
import { dateIn } from '../broker/types';
import { INDEX_DAY, foMinutes, tradesOn, type RealMarket } from './market';

const NO = 'MAARG does not send orders to your broker. Place it there.';
/** pre: before 9:15 on a trading day; open: everything trades; late: the index is closed, its futures and options still trade. */
export type RealTime = 'pre' | 'open' | 'late' | 'closed';

export class RealSource extends SimSource {
  /** Free for new trades at the broker, ₹; null: not known. */ money: number | null = null;
  constructor(readonly rk: RealMarket, /** the broker the prices come from */ readonly from: string, /** the exchange's time, ms */ private at: () => number) { super(0, undefined, null, rk as unknown as Market); }

  // ---------------------------------------------------------------- the clock is the exchange's
  phase(): RealTime { const t = this.at(), day = dateIn(t), d = this.rk.dayIndex(day); if (d === undefined || !tradesOn(day)) return 'closed'; const s = t - this.rk.openAt(d); return s < 0 ? 'pre' : s < INDEX_DAY * 60_000 ? 'open' : s < foMinutes(day) * 60_000 ? 'late' : 'closed'; }
  /** Prices can come now. */
  get awake() { const p = this.phase(); return p === 'open' || p === 'late'; }
  get atClose() { return !this.awake; }
  tick(): Tick { const mk = this.rk, g = mk.S.cursor, on = this.awake; return { spot: mk.spot(), time: mk.clock(g), date: mk.date(on ? mk.LIVE0 * mk.DAY : g), live: true, clock: on ? clockText(this.at(), true) : mk.clock(g, 60, true), market: on ? 'open' : 'closed' }; }
  fineClock() { return this.tick().clock!; }
  /** For the time left in the candle in progress; none when the index is closed. */
  sessionSeconds() { return this.phase() === 'open' && this.rk.running ? Math.floor((this.at() - this.rk.openAt(this.rk.LIVE0)) / 1000) : null; }
  session(): SessionInfo {
    if (this.awake) return { market: 'open', nextOpen: null, reopensInMs: null }; const mk = this.rk, t = this.at(); let d = mk.dayIndex(dateIn(t)) ?? mk.now().d + 1; while (mk.openAt(d) <= t || !tradesOn(mk.keys[d] ?? '')) d++; const g = d * mk.DAY;
    return { market: 'closed', nextOpen: `${WD[wallOf(shownZone(), mk.utc(g)).wd]} ${mk.date(g)} ${mk.clock(g)}`, reopensInMs: null };
  }
  chartFeed(): ChartFeed { return { ...super.chartFeed(), label: 'NIFTY 50 REAL', isLive: () => true, stops: () => null, book: () => null }; }
  /** Something new has come: every screen looks again. */
  say() { this.emit(); }

  // ---------------------------------------------------------------- only to look at
  get hasFlow() { return false; } get canExitPart() { return false; } get canSetExits() { return false; }
  private refuse(): OrderResult { this.onRefused?.(); return { ok: false, message: NO }; }
  placeOrder() { return this.refuse(); } async placeRemote() { return this.refuse(); } async exitLots() { return this.refuse(); } async exitAll() { return this.refuse(); } async setExits() { return this.refuse(); } async moveOrder() { return this.refuse(); } exitPosition() { return NO; } cancelOrder() { /* there is none */ }
  play() { /* the exchange has its own clock */ } pause() { /* nor does it stop */ } advance() { /* nothing to work out */ } setControls() { /* nobody controls it */ } command() { return NO; } setCapital() { /* his money is at the broker */ }
  getBalance(): Balance { return { available: Math.round(this.money ?? 0), asOf: this.tick().time, source: 'kite' }; }
  /** What a patch asks: premiums from the real ones of this moment. Without the money at the broker the lots follow the risk alone. */
  patchMarket(): PatchMarket {
    const mk = this.rk, one = (c: PatchContract) => ({ type: c.type as 'CE' | 'PE', K: c.K, exp: c.exp });
    return { ...super.patchMarket(), balance: this.money, place: c => (c.type === 'FUT' ? mk.fut?.name : mk.contractOf(one(c))?.name) ?? null, prem: (c, S, g) => r05(Math.max(0.05, mk.premAt(one(c), S, g).p)), greeks: (c, S, g) => { const x = mk.premAt(one(c), S, g); return { delta: x.d, gamma: x.g, thetaDay: mk.premAt(one(c), S, g + mk.DAY).p - x.p, vega: x.vega, iv: x.iv * 100 }; } };
  }
}
