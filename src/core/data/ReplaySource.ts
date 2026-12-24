// Bar Replay as a data source (0.27.0): the same interface as the live simulator, standing at a moment in the past.
// The chart, option chain, patches, order ticket and positions work on it unchanged; its practice account is its own.
import { WD, shownZone, wallOf } from '../time';
import type { ChartFeed } from '../../chart/Chart';
import { TICKS, makeReplay, type ReplayMarket, type ReplayState, type ReplayTf } from '../sim/replay';
import type { Market } from '../sim/market';
import type { OrderRequest, Tick } from './DataSource';
import { SimSource, type ClosedTrade, type SessionInfo } from './SimSource';

/** What one step shows: a whole candle of the chart, or one minute of it. */
export type ReplayUnit = 'candle' | 'minute';
/** Candles (or minutes) per second while playing. Since 0.34.0 a candle forms tick by tick during its time, at every speed; a short candle
 *  (the last hour of a day) takes as long as a full one. */
export const REPLAY_RATES = [0.1, 0.2, 0.5, 1, 2, 3, 5, 10];
/** How long the button "next" takes to form its candle, and how often the numbers around the chart follow while it moves. */
const STEP_MS = 320, SAY_MS = 100;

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
  /** What comes next did not arrive (the months of a file, 0.59.0). */
  onStuck: () => void = () => undefined;

  constructor(readonly parent: SimSource, capital: number) {
    super(parent.seed, undefined, null, makeReplay(parent.mk, { capital, lot: parent.mk.A.lot }) as unknown as Market);
    this.rm = this.mk as unknown as ReplayMarket; this.rm.onShift(n => { if (this.going) this.going.to += n; this.leg = null; });      // older real candles came in front (0.57.0)
  }

  // ----- the clock: a finished minute reads as the next minute's :00, one in progress as its own seconds -----
  /** Seconds of the last minute that are shown; 60 when it is finished. */
  private get secs() { return Math.floor(this.rm.shown() * 60 / TICKS); }
  get atClose() { const n = this.rm.now(); return n.m === this.rm.lenOf(n.d) - 1 && this.secs === 60; }
  private get hm() { return this.rm.clock(this.rm.S.cursor, this.secs); }
  private get hms() { return this.rm.clock(this.rm.S.cursor, this.secs, true); }
  tick(): Tick {
    const g = this.rm.S.cursor;
    return { spot: this.rm.spot(), time: this.rm.clock(g), date: this.rm.date(g, true), live: true, clock: this.hms, market: this.atClose ? 'closed' : 'open' };
  }
  /** For the time left in the candle in progress; none at the end of a day. */
  sessionSeconds() { return this.atClose ? null : this.rm.now().m * 60 + this.secs; }
  session(): SessionInfo { return { market: 'open', nextOpen: null, reopensInMs: null }; }
  fineClock() { return this.hms; }
  dayStamp() { return this.rm.dayStamp(); }
  /** "Thu 14 Mar '24 · 10:35". */
  label() { const g = this.rm.S.cursor; return `${WD[wallOf(shownZone(), this.rm.utc(g)).wd]} ${this.rm.date(g, true)} · ${this.playing || this.secs % 60 ? this.hms : this.hm}`; }
  /** The book of the past is not known: an order pays the best price. */
  dealPrice(i: OrderRequest['instrument'], side: number) { const q = this.quote(i); return side > 0 ? q.ask : q.bid; }
  /** The replay of a competition shows its order flow too (0.36.0). */
  get hasFlow() { return this.parent.hasFlow; }
  chartFeed(): ChartFeed { return { ...super.chartFeed(), label: `${this.def.name} ${this.parent.multi ? 'MULTI' : 'SIM'}`, isLive: () => false, stops: () => null, book: () => null }; }

  // ----- moving -----
  /** The chart follows every movement; everything else on the screen is told by emit(), ten times a second while it plays. */
  private frames = new Set<() => void>();
  onFrame(f: () => void) { this.frames.add(f); return () => { this.frames.delete(f); }; }
  protected emit() { super.emit(); for (const f of this.frames) f(); }

  /** The last minute that is here is finished. */
  get atLast() { return this.rm.curIdx() >= this.rm.last() && this.secs === 60; }
  /** … and nothing comes after it. */
  get atEnd() { return this.atLast; }
  private moved(before: number) {
    this.paperChanged();
    const own = (this.closedTrades()).slice(0, Math.max(0, this.closedTrades().length - before)).filter(t => t.exitWhy !== 'Manual exit');
    if (own.length || this.atEnd) { this.going = null; this.stopTimer(); }                            // it stays exactly where it happened
    if (own.length) this.onExit(own);
    if (this.atEnd) this.onEnd();
    this.emit();
    return own.length > 0;
  }
  /** The minute that ends the next step: the end of the candle in progress, or of the next one when that is finished. */
  private stepEnd(unit: ReplayUnit) { const j = this.rm.curIdx() + (this.secs === 60 ? 1 : 0); return unit === 'minute' ? j : this.rm.candleEnd(this.tf(), j); }
  /** The next candle of the chart (or the rest of the one in progress), or the next minute, at once. */
  step(unit: ReplayUnit = this.unit) {
    if (this.atEnd) { this.pause(); this.onEnd(); return; }
    const n = this.closedTrades().length;
    this.rm.forward(this.stepEnd(unit));
    this.moved(n);
  }
  /** The same, formed on the screen in a third of a second: a candle never just appears. Pressed again meanwhile: this one is finished at once. */
  stepSmooth(unit: ReplayUnit = this.unit) {
    if (this.going) { const t = this.going; this.going = null; this.stopTimer(); const n = this.closedTrades().length; this.rm.forward(t.to); if (this.moved(n)) return; }
    if (this.atEnd) { this.pause(); this.onEnd(); return; }
    const to = this.stepEnd(unit), left = (to - this.rm.curIdx()) * TICKS + TICKS - this.rm.shown();
    this.going = { to, perMs: left / STEP_MS }; this.start();
  }
  /** One candle (or minute) back; not before the last trade or order of this replay. */
  private backTo(unit: ReplayUnit) { return this.rm.backTarget(unit === 'minute' ? 1 : this.tf()); }
  canBack() { return !this.rm.busy() && this.backTo(this.unit) != null; }
  back() { const j = this.canBack() ? this.backTo(this.unit) : null; if (j == null) return; this.pause(); this.rm.seek(j); this.emit(); }
  /** Forward to minute index j, playing orders on the way. */
  goForward(j: number) { const n = this.closedTrades().length; this.pause(); this.rm.forward(j); this.moved(n); }
  seek(j: number) { this.pause(); this.rm.seek(j); this.emit(); }

  // ----- playing: every candle (or minute) takes the same time, also the short last hour of a day; each picture shows where the market is by then -----
  /** A step that is forming: up to minute `to`, so many ticks in a millisecond. */
  private going: { to: number; perMs: number } | null = null;
  /** The candle that is forming while playing: its first and last minute and all its ticks. */
  private leg: { tf: ReplayTf; a: number; end: number; ticks: number } | null = null;
  private owed = 0; private at = 0; private said = 0;
  private forming(): { end: number; ticks: number } {
    const j = this.rm.curIdx() + (this.secs === 60 ? 1 : 0); if (this.unit === 'minute') return { end: j, ticks: TICKS };
    const tf = this.tf(), l = this.leg; if (l && l.tf === tf && j >= l.a && j <= l.end) return l;
    const a = this.rm.candleStart(tf, j), end = this.rm.candleEnd(tf, j); this.leg = { tf, a, end, ticks: (end - a + 1) * TICKS }; return this.leg;
  }
  private now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  private start() {
    this.stopTimer(); this.owed = 0; this.leg = null; this.at = this.now();
    this.timer = setInterval(() => { const t = this.now(), dt = t - this.at; this.at = t; this.run(Math.min(dt, 1000)); }, 16);      // a computer that slept does not play the night at once
  }
  private stopTimer() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  /** dt real milliseconds of playing (the timer; tests call it directly). */
  run(dt: number) {
    if (!this.timer) return;
    const g = this.going, n = this.closedTrades().length, ver = this.mk.A.ver; let any = false, stop = false, over = false; this.owed += dt;
    while (!this.atLast) {
      const f = g ? null : this.forming(), per = g ? g.perMs : this.rate * f!.ticks / 1000, left = ((g ? g.to : f!.end) - this.rm.curIdx()) * TICKS + TICKS - this.rm.shown();
      const want = Math.min(left, Math.floor(this.owed * per + 1e-6)); if (want < 1) break;
      this.owed = Math.max(0, this.owed - want / per); const done = this.rm.ticks(want, true); any = true;
      if (done < want || this.mk.A.ver !== ver) { stop = true; break; }
      if (g && want === left) { over = true; break; }
      if (want < left) break;
    }
    if (over || stop || this.atEnd) { if (over) { this.going = null; this.stopTimer(); } this.moved(n); this.said = this.now(); return; }
    if (!any) return; for (const f of this.frames) f();
    const t = this.now(); if (t - this.said >= SAY_MS) { this.said = t; super.emit(); }
  }
  play(rate = this.rate) {
    this.pause(); this.rate = rate;
    if (this.atEnd) { this.onEnd(); return; }
    this.start(); this.emit();
  }
  /** Stops where it is, also in the middle of a candle; a step that is forming is finished first. */
  pause() { const g = this.going; this.going = null; this.stopTimer(); if (g) { const n = this.closedTrades().length; this.rm.forward(g.to); if (this.closedTrades().length !== n) this.paperChanged(); } }
  setSpeed(rate: number) { this.rate = rate; }
  get currentSpeed() { return this.rate; }
  /** Playing, not only forming one step. */
  get playing() { return this.timer !== null && !this.going; }
  /** The live market's own controls do nothing here. */
  pump() { /* a replay moves by candles */ }
  openNextSession() { /* the next candle opens the next day */ }

  // ----- saving -----
  save(): ReplayState { return this.rm.state(); }
  load(s: ReplayState) { this.rm.restore(s); this.paperChanged(); this.emit(); }
}
