// Bar Replay as a data source (0.27.0): the same interface as the live simulator, standing at a moment in the past.
// The chart, option chain, patches, order ticket and positions work on it unchanged; its practice account is its own.
import type { ChartFeed } from '../../chart/Chart';
import { makeReplay, type ReplayMarket, type ReplayState, type ReplayTf } from '../sim/replay';
import type { Market } from '../sim/market';
import type { Tick } from './DataSource';
import { SimSource, type ClosedTrade, type SessionInfo } from './SimSource';

/** What one step shows: a whole candle of the chart, or one minute of it. */
export type ReplayUnit = 'candle' | 'minute';
/** Steps per second while playing. */
export const REPLAY_RATES = [0.1, 0.2, 0.5, 1, 2, 3, 5, 10];

export class ReplaySource extends SimSource {
  readonly rm: ReplayMarket;
  /** The chart's timeframe now (set by the chart panel): a "candle" step follows it. */
  tf: () => ReplayTf = () => 5;
  unit: ReplayUnit = 'candle';
  private rate = 1;
  /** The market closed a position by itself (target, stop, expiry): playing stops so it can be looked at. */
  onExit: (t: ClosedTrade[]) => void = () => undefined;
  /** The last finished candle of the market was reached. */
  onEnd: () => void = () => undefined;

  constructor(readonly parent: SimSource, capital: number) {
    super(parent.seed, undefined, null, makeReplay(parent.mk, { capital, lot: parent.mk.A.lot }) as unknown as Market);
    this.rm = this.mk as unknown as ReplayMarket;
  }

  // ----- the clock: a finished minute reads as the next minute's :00 -----
  get atClose() { return this.rm.now().m === this.rm.DAY - 1; }
  private get hm() { return this.rm.hhmm(this.rm.now().m + 1); }
  tick(): Tick {
    const n = this.rm.now();
    return { spot: this.rm.spot(), time: this.rm.hhmm(n.m), date: this.rm.dayStamp(), live: true, clock: this.hm + ':00', market: this.atClose ? 'closed' : 'open' };
  }
  sessionSeconds() { return null; }
  session(): SessionInfo { return { market: 'open', nextOpen: null, reopensInMs: null }; }
  fineClock() { return this.hm + ':00'; }
  dayStamp() { return this.rm.dayStamp(); }
  /** "Thu 14 Mar '24 · 10:35". */
  label() { const n = this.rm.now(); return `${this.rm.WD[n.date.getDay()]} ${this.rm.dayStamp()} · ${this.hm}`; }
  chartFeed(): ChartFeed { return { ...super.chartFeed(), label: this.parent.multi ? 'NIFTY MULTI' : 'NIFTY SIM', isLive: () => false, stops: () => null }; }

  // ----- moving -----
  get atEnd() { return this.rm.curIdx() >= this.rm.last(); }
  private moved(before: number) {
    this.paperChanged();
    const own = (this.closedTrades()).slice(0, Math.max(0, this.closedTrades().length - before)).filter(t => t.exitWhy !== 'Manual exit');
    if (own.length) { this.pause(); this.onExit(own); }
    if (this.atEnd) { this.pause(); this.onEnd(); }
    this.emit();
  }
  /** The next candle of the chart, or the next minute. */
  step(unit: ReplayUnit = this.unit) {
    if (this.atEnd) { this.pause(); this.onEnd(); return; }
    const n = this.closedTrades().length, j = this.rm.curIdx() + 1;
    this.rm.forward(unit === 'minute' ? j : this.rm.candleEnd(this.tf(), j));
    this.moved(n);
  }
  /** One candle (or minute) back; not before the last trade or order of this replay. */
  private backTo(unit: ReplayUnit) { return this.rm.backTarget(unit === 'minute' ? 1 : this.tf()); }
  canBack() { return !this.rm.busy() && this.backTo(this.unit) != null; }
  back() { const j = this.canBack() ? this.backTo(this.unit) : null; if (j == null) return; this.pause(); this.rm.seek(j); this.emit(); }
  /** Forward to minute index j, playing orders on the way. */
  goForward(j: number) { const n = this.closedTrades().length; this.pause(); this.rm.forward(j); this.moved(n); }
  seek(j: number) { this.pause(); this.rm.seek(j); this.emit(); }

  // ----- playing -----
  play(rate = this.rate) {
    this.pause(); this.rate = rate;
    if (this.atEnd) { this.onEnd(); return; }
    this.timer = setInterval(() => this.step(), 1000 / rate);
    this.emit();
  }
  pause() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  setSpeed(rate: number) { this.rate = rate; if (this.playing) this.play(rate); }
  get currentSpeed() { return this.rate; }
  /** The live market's own controls do nothing here. */
  pump() { /* a replay moves by candles */ }
  openNextSession() { /* the next candle opens the next day */ }

  // ----- saving -----
  save(): ReplayState { return this.rm.state(); }
  load(s: ReplayState) { this.rm.restore(s); this.paperChanged(); this.emit(); }
}
