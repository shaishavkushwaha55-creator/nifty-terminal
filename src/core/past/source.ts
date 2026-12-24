// The market of a file as a source for MAARG's screens (0.59.0): chart, drawings, patches and the option chain work on it as on the others. It stands still, so there is nothing to trade:
// a Bar Replay moves through it, with the practice account that every replay has. What NIFTY's options cost then is not in a file of candles. It is worked out (vol.ts), and says so.
import type { ChartFeed } from '../../chart/Chart';
import type { Balance, OrderResult, Tick } from '../data/DataSource';
import { ReplaySource, type ReplayUnit } from '../data/ReplaySource';
import { SimSource, type SessionInfo } from '../data/SimSource';
import type { PatchMarket } from '../patch';
import type { Market } from '../sim/market';
import type { PastMarket } from './market';

export const WORKED_OUT = 'premium worked out from how NIFTY moved until then', NO_TRADE = 'Start a replay first: an order needs a moment of the past.';

/** What a patch on these candles is told besides: that premiums are worked out; a stop that fits the price of that year (30 points were a whole day's range when NIFTY stood at 5,000); and no
 *  patch as long as a day around the clock. */
const planOf = (s: SimSource, pm: PastMarket) => ({ stop: Math.max(3, Math.round(s.def.stop * (s.mk.spot() as number) / pm.lastClose)), ...(pm.DAY > 1000 ? { most: 390 } : {}), ...(s.def.options ? { note: WORKED_OUT } : {}) });
const labelOf = (s: SimSource) => `${s.def.id === 'nifty' ? 'NIFTY 50' : s.def.name} BACKTEST`;

export class PastSource extends SimSource {
  constructor(readonly pm: PastMarket) { super(0, undefined, null, pm as unknown as Market); }
  // ----- the clock stands on the last minute that is here -----
  tick(): Tick { const mk = this.pm, g = mk.S.cursor; return { spot: mk.spot(), time: mk.clock(g, 60), date: mk.date(g), live: true, clock: mk.clock(g, 60, true), market: 'closed' }; }
  get atClose() { return true; } fineClock() { return this.tick().clock!; } sessionSeconds() { return null; } session(): SessionInfo { return { market: 'closed', nextOpen: null, reopensInMs: null }; }
  dayStamp() { return this.pm.stampAt(this.pm.S.cursor).slice(0, -6); }
  chartFeed(): ChartFeed { return { ...super.chartFeed(), label: labelOf(this), isLive: () => false, stops: () => null, book: () => null, still: true, dry: this.pm.dry, edge: s => this.onEdge(s) }; }
  /** The first or the last minute that is here is about to be seen. */ onEdge: (side: 'old' | 'new') => void = () => undefined;
  /** Other months are here: every screen looks again. */ say() { this.emit(); }
  play() { /* nothing goes on here */ } pause() { /* nor stops */ } advance() { /* nothing to work out */ } setControls() { /* nobody controls it */ } command() { return NO_TRADE; } setCapital() { /* each replay has its own */ }
  // ----- no account without a replay -----
  get hasFlow() { return false; } get canExitPart() { return false; } get canSetExits() { return false; }
  private refuse(): OrderResult { this.onRefused?.(); return { ok: false, message: NO_TRADE }; }
  placeOrder() { return this.refuse(); } async placeRemote() { return this.refuse(); } async exitLots() { return this.refuse(); } async exitAll() { return this.refuse(); } async setExits() { return this.refuse(); } async moveOrder() { return this.refuse(); } exitPosition() { return NO_TRADE; } cancelOrder() { /* there is none */ }
  getBalance(): Balance { return { available: 0, asOf: this.tick().time, source: 'paper' }; }
  patchMarket(): PatchMarket { return { ...super.patchMarket(), ...planOf(this, this.pm), still: true, balance: null, positionLots: () => 0, positionAvg: () => null }; }
}

/** Where the months of a file come from while a replay goes through it. */
export interface Months { /** the file goes on after the last minute that is here */ more(): boolean; /** brings the next ones; false: they did not come */ next(): Promise<boolean>; /** the replay stands here now: are the next months still far enough away? */ at(g: number): void }

export class PastReplay extends ReplaySource {
  constructor(readonly past: PastSource, capital: number, private months: Months | null = null) { super(past, capital); }
  chartFeed(): ChartFeed { return { ...super.chartFeed(), label: labelOf(this), dry: this.past.pm.dry, edge: s => { if (s === 'old') this.past.onEdge(s); } }; }
  get hasFlow() { return false; }
  /** What a buyer or seller has to know: these premiums were not traded. */
  patchMarket(): PatchMarket { return { ...super.patchMarket(), ...planOf(this, this.past.pm) }; }
  // ----- the end of the months that are here is not the end of the file -----
  /** The next months are on their way (they come long before they are needed; only a very fast replay over a slow line waits for them). */ waiting = false;
  private then: { go: () => void; play: boolean } | null = null;
  get atEnd() { return this.atLast && !this.months?.more(); }
  get playing() { return super.playing || !!this.then?.play; }
  protected emit() { super.emit(); this.months?.at(this.rm.S.cursor); }
  /** At the last minute that is here: what was asked for follows as soon as the next months have come. */
  private after(go: () => void, play = false): boolean {
    if (!this.waiting && (!this.atLast || !this.months?.more())) return false; this.then = { go, play }; if (this.waiting) return true;
    this.waiting = true; super.emit(); void this.months!.next().catch(() => false).then(ok => { const t = this.then; this.waiting = false; this.then = null; if (ok) t?.go(); else if (t) this.onStuck(); this.emit(); }); return true;
  }
  step(unit: ReplayUnit = this.unit) { if (!this.after(() => super.step(unit))) super.step(unit); }
  stepSmooth(unit: ReplayUnit = this.unit) { if (!this.after(() => super.stepSmooth(unit))) super.stepSmooth(unit); }
  play(rate = this.currentSpeed) { if (this.atLast && this.months?.more()) { super.pause(); this.setSpeed(rate); this.after(() => super.play(rate), true); } else super.play(rate); }
  pause() { this.then = null; super.pause(); }
  run(dt: number) { if (this.atLast && this.months?.more()) { if (super.playing) this.play(); else if (!this.waiting) super.pause(); return; } super.run(dt); }
}
