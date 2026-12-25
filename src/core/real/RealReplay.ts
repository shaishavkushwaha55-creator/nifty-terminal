// Bar Replay on real candles (0.57.0): the chart goes back to a past minute of real NIFTY and forms its candles again, tick by tick. To look and to plan with patches only: what an
// option cost then is not to be had, so there is no practice account here, unlike in SIM and on live prices (RealPaper.ts). A patch works the premium out from India VIX of that day
// and says so.
import type { ChartFeed } from '../../chart/Chart';
import type { Balance, OrderResult } from '../data/DataSource';
import { ReplaySource } from '../data/ReplaySource';
import type { PatchContract, PatchMarket } from '../patch';
import { r05 } from '../sim/pricing';
import type { RealSource } from './RealSource';

const NO = 'A replay of real prices has no account. Plan with patches: they show target, stop and result by themselves.';
export class RealReplay extends ReplaySource {
  constructor(readonly real: RealSource) { super(real, 0); }
  chartFeed(): ChartFeed { return { ...super.chartFeed(), label: 'NIFTY 50 REAL' }; }
  get hasFlow() { return false; } get canExitPart() { return false; } get canSetExits() { return false; }
  private refuse(): OrderResult { this.onRefused?.(); return { ok: false, message: NO }; }
  placeOrder() { return this.refuse(); } async placeRemote() { return this.refuse(); } async exitLots() { return this.refuse(); } async exitAll() { return this.refuse(); } async setExits() { return this.refuse(); } async moveOrder() { return this.refuse(); } exitPosition() { return NO; } cancelOrder() { /* there is none */ }
  getBalance(): Balance { return { available: 0, asOf: this.tick().time, source: 'kite' }; }
  /** India VIX on the day where the replay stands; null: not there. */
  get vix(): number | null { return this.real.rk.vixAt(this.rm.now().d); }
  patchMarket(): PatchMarket {
    const g0 = this.rm.S.cursor, P = this.real.rk.past, one = (c: PatchContract) => ({ type: c.type as 'CE' | 'PE', K: c.K, exp: c.exp }), S0 = this.rm.spot(), at = (c: PatchContract, S: number, g: number) => P.prem(one(c), S, g, g0, S0), v = this.vix;
    return { ...super.patchMarket(), still: true, balance: null, positionLots: () => 0, positionAvg: () => null, note: v != null ? `premium worked out from India VIX of that day (${v.toFixed(1)})` : 'premium worked out at today’s volatility: India VIX of that day is not here',
      prem: (c, S, g) => r05(Math.max(0.05, at(c, S, g).p)), greeks: (c, S, g) => { const x = at(c, S, g); return { delta: x.d, gamma: x.g, thetaDay: at(c, S, g + this.rm.DAY).p - x.p, vega: x.vega, iv: x.iv * 100 }; } };
  }
}
