// SimSource: the v2 market (now TypeScript) exposed as a DataSource.
import type { Adv } from '../arena/advanced';
import { HEAT_REACH, type Heat } from '../arena/flow';
import { makeMarket, type Market } from '../sim/market';
import { MEAN_FROM, MEAN_MIN, type VolBase } from '../sim/pricing';
import type { ChartFeed, TF } from '../../chart/Chart';
import type { LabControls, WorldAction } from '../sim/lab';
import type { PatchContract, PatchMarket } from '../patch';
import { sigmaFromBars } from '../patch';
import type { SimState } from '../sim/engine';
import { putBack, takeState, type KeptDay, type KeptState } from '../sim/kept';
import { available, freeCash, marginState } from '../sim/paper';
import { LAST_DAY, bares, costOf, keepOld, marginCall, mostLots, needsMargin, purse, spared, type Extra } from '../margin';
import { MARKETS, type FxPrefs, type MarketDef } from '../markets';
import { WD, clockText, momentOf, shownStamp, shownZone, wallOf } from '../time';
import { exitsOf, gainsUp, type ExitChange } from '../exits';
import { NSE_RATES, fillFees, sumFees, type ChargeRates } from '../calc/charges';
import { marginOf } from '../arena/margin';
import type { TapeEngine } from '../mp/TapeEngine';
import { MP_HISTORY } from '../mp/tape';
import type { Balance, Bar, DataSource, MarketState, OptionChain, OrderRequest, OrderResult, Position, Tick, Timeframe } from './DataSource';

/** One closed (or partly closed) paper position. charges = Zerodha option charges for its buy + sell orders; null for futures. */
export interface ClosedTrade {
  id: number; name: string; dir: number; qty: number; lots: number; entry: number; exit: number; pts: number; gross: number;
  charges: number | null; /** brokerage, STT, exchange, SEBI, stamp duty, GST (0.41.0) */ fees?: number[]; openedAt: string; closedAt: string; entryWhy: string; exitWhy: string;
  /** NIFTY at entry and exit (from app 0.8.0; null for older trades). */
  spotIn?: number | null; spotOut?: number | null;
  inst?: { type: 'FUT' | 'CE' | 'PE'; K?: number; exp?: number };
  /** The number of the position it belongs to (0.30.0): all parts of one trade share it. */
  pn?: number;
  /** A market priced in $ (0.43.0): the result in $ before commission, and the ₹ for one $ it was booked with. */
  usd?: number; rate?: number;
  /** The moments of opening and closing in UTC, ms (0.39.0; older trades have only the stamps, in the market's own time). */
  at0?: number; at1?: number;
}
export interface PaperSnapshot { v: 1; step: number; state: unknown }
/* eslint-disable @typescript-eslint/no-explicit-any */

/** The terminal's sim: just over 5 years of realistic 1-minute history (1,310 trading days) after one year of daily-only bars.
 *  The live market (bots) starts at the same price as before, so saved worlds resume the same way. */
export const SIM_HISTORY = { histDays: 250, intraDays: 1310, history: 'realistic' as const };

/** Multiplayer (0.21.0): the same history for everyone, ending where the competition starts; live days come from the gatekeeper. */
export { MP_HISTORY };
/** What another market than NIFTY changes in the making of a market. */
const another = (o?: { def: MarketDef; fx?: FxPrefs }) => (o && o.def.id === 'nifty' ? { market: o.def } : o ? { intraDays: o.def.history.days ?? SIM_HISTORY.intraDays, market: o.def, fx: o.fx } : {});
export interface MultiplayerMarket { engine: TapeEngine; histEnd: Date; endPrice: number; /** five years of one-minute candles before the first day (competitions from 0.30.0) */ long?: boolean; /** its own option prices (0.46.0) */ prices?: VolBase | null; /** a gap between bid and ask like the real one (0.52.0) */ spread?: boolean }

/** A long way is worked out for so many ms at a time (0.66.1). */
export const WORK = 100;
/** Sessions in a row without a break before SIM pauses by itself: a trading year. */
const ALONE = 250;
export interface SessionInfo { market: MarketState; nextOpen: string | null; reopensInMs: number | null }

export class SimSource implements DataSource {
  /** What orders cost here: Zerodha's rates, or those of the competition (0.41.0). */
  rates: ChargeRates = NSE_RATES;
  readonly kind = 'sim' as const;
  readonly env = 'SIM' as const;
  readonly mk: Market;
  protected timer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<(t: Tick) => void>();
  stepsPerTick = 20;     // 20 engine steps = one 1-minute candle
  tickMs = 100;          // timer interval while playing
  /** Real-time pause between sessions (after 15:30, before the next 09:15). */
  /** The break after 15:30 in ms. 0: none, the next session opens at once and the market runs until somebody pauses it (0.35.1). */
  get breakMs() { return this.brk; }
  set breakMs(ms: number) { this.brk = ms; if (!ms && this.closedUntil !== null) this.closedUntil = this.clock(); }
  private brk = 10_000;
  /** Sessions opened without a break since somebody last pressed Play or changed the speed. After a year of them it pauses by itself: every
   *  session is worked out again when the terminal opens, so a market left running overnight at 18,000x could not be opened any more. */
  private alone = 0;
  onRest: (() => void) | null = null;
  private speed = 1;     // multiple of real time: 1 = one sim minute per real minute
  /** Milliseconds this device needs for one step at high speed, screens included. */
  private cost = 0.05;
  private acc = 0;       // fractional engine steps not yet run
  private last = 0;      // clock reading at the previous pump
  private closedUntil: number | null = null;

  /** clock is injectable for tests; the browser uses performance.now(). market: a ready one instead of a new one (Bar Replay, 0.27.0). */
  constructor(readonly seed: number, private clock: () => number = () => performance.now(), readonly multi: MultiplayerMarket | null = null, market?: Market, /** another market than NIFTY (0.43.0), with the rate, lot, margin and volume it was started with; or NIFTY with its hours since August 2026 (0.60.0) */ other?: { def: MarketDef; fx?: FxPrefs }, /** without the years before it for now (0.66.1, workOut.ts): addYears() */ later = false) {
    this.mk = market ? market : multi
      ? makeMarket(seed, { ...(multi.long ? SIM_HISTORY : MP_HISTORY), ...another(other), engine: multi.engine as unknown as SimState, histEnd: multi.histEnd, endPrice: multi.endPrice, remoteFills: true, prices: multi.prices, spread: multi.spread })
      : makeMarket(seed, { ...SIM_HISTORY, ...another(other), later });
    if (this.mk.A.fx) this.priceStep = this.mk.def.step; if (!multi && !market) this.mk.within?.(() => this.since);      // not a Bar Replay: it stands on the same market, whose clock goes on by itself
  }
  /** Which market this is: its name, hours, money and rules (0.43.0). */
  get def(): MarketDef { return this.mk.def ?? MARKETS.nifty; }
  /** A market in another currency: ₹ for one $, ₹ and $ that one point of one lot is worth, and its margin. null: NIFTY. */
  get fx(): { rate: number; value: number; usd: number; margin: number; min: number; step: number; max: number; closeOut: number; fee: number } | null { const f = this.mk.A.fx; return f ? { ...f, usd: f.value / f.rate, ...(this.largest != null ? { max: this.largest } : {}) } : null; }
  /** Most lots of one order in a competition of another market (0.44.0); null: as in the private account. */
  largest: number | null = null;
  /** Another rate, lot, margin or commission from now on (0.43.0); why not, or null. */
  setMoney(p: Partial<FxPrefs>, force = false): string | null { const bad = this.mk.setMoney(p, force); if (!bad) { this.paperChanged(); this.emit(); } return bad; }
  /** The margin account of such a market, in ₹. */
  marginAccount(): { balance: number; equity: number; used: number; free: number } | null { return this.mk.A.fx ? marginState(this.mk.A, this.mk) : null; }

  private get daySteps() { return this.stepsPerTick * this.mk.DAY; }
  /** Steps until the session closes; right after a close: until the next one does. */
  private get toClose() { return this.mk.eng.fn.toClose?.() ?? this.daySteps - (this.mk.eng.step % this.daySteps); }
  /** True right after the last minute of a session (15:30) and before the next session's first step. */
  get atClose() { const e = this.mk.eng; return e.step > 0 && (e.over ?? e.step % this.daySteps === 0); }

  getHistory(tf: Timeframe): Bar[] {
    const r = this.mk.bars(tf);
    return r.bars.slice(0, r.n) as Bar[];
  }

  tick(): Tick {
    const mk = this.mk, g = mk.S.cursor, tick: Tick = { spot: mk.spot(), time: mk.clock(g), date: mk.date(g), live: mk.isLive() };
    if (tick.live) {
      // each engine step is 3 seconds; a completed minute shows as the next minute's :00
      tick.clock = mk.clock(g, this.inMinute * (60 / this.stepsPerTick), true);
      tick.market = this.atClose ? 'closed' : 'open';
    }
    return tick;
  }

  /** Steps done in the minute on the chart: 1 to 20; 0 when its candle is there and its first step is not (a competition, 0.36.0). */
  private get inMinute() { const r = this.mk.eng.step % this.stepsPerTick; return r || ((this.mk.eng as { early?: boolean }).early ? 0 : this.stepsPerTick); }
  /** Seconds since the opening of the live session (for the candle countdown); null when the market is closed or the chart shows history. */
  sessionSeconds(): number | null {
    if (!this.mk.isLive() || this.atClose) return null;
    const n = this.mk.now(), inMin = this.inMinute, secs = inMin * (60 / this.stepsPerTick);
    return n.m * 60 + secs;
  }

  /** Futures and sold options tie up margin here (0.65.0, core/margin.ts): not where a server counts it, and not in a market with a margin account of its own (NAS100). */
  get blocks(): boolean { return !this.multi && !this.mk.A.fx; }
  /** The market goes on by so many steps. As in a competition an account that needs margin is looked at after every fifth of them, so a margin call comes at the same moment at every speed. */
  private walk(n: number) {
    const mk = this.mk, A = mk.A; while (n > 0 && this.blocks && (A.orders.length || needsMargin(A))) { const k = Math.min(n, 5 - mk.eng.step % 5); mk.liveSteps(k); n -= k; if (mk.eng.step % 5 === 0) marginCall(A, mk, () => mk.check()); } mk.liveSteps(n);
  }
  advance(steps = this.stepsPerTick) {
    this.walk(steps); this.since = Math.floor(this.part * 15); this.mk.hear?.(this.since);
    this.mk.expiries();   // also extends the trading calendar ahead of the sim (it was only built ~120 days ahead)
    this.mk.check();
    this.paperChanged();  // a limit, stop, bracket or expiry may have filled
    if (!this.atClose) this.closedUntil = null; else this.onClose?.();
    this.emit();
  }
  /** A session has just closed (0.66.0): the moment at which a device can keep the market (sim/kept.ts). */
  onClose: (() => void) | null = null;

  subscribe(onTick: (t: Tick) => void) {
    this.listeners.add(onTick);
    onTick(this.tick());
    return () => { this.listeners.delete(onTick); };
  }

  /** speed = multiple of real time (1 = one sim minute per real minute). Time-based, so a throttled
   *  background tab still keeps the right sim time; the market stops at 15:30 and reopens after breakMs. */
  play(speed = 1) {
    this.pause(); this.alone = 0;
    this.speed = speed; this.last = this.clock();   // acc keeps the part-step progress from before a pause
    if (this.atClose && this.closedUntil === null) this.closedUntil = this.last + this.breakMs;
    this.timer = setInterval(() => this.pump(), this.tickMs);
  }
  setSpeed(speed: number) { this.speed = speed; this.alone = 0; }
  get currentSpeed() { return this.speed; }
  /** One loop iteration (called by the timer; tests call it directly). */
  pump() {
    const now = this.clock();
    if (this.closedUntil !== null) {
      if (now < this.closedUntil) { this.last = now; this.emit(); return; }
      this.closedUntil = null; this.last = now; this.acc = 0;
      this.advance(1); // first step of the next session: pre-open gap and the 09:15 candle
      return;
    }
    const since = now - this.last; this.acc += since * this.speed * this.stepsPerTick / 60_000;
    this.last = now;
    let n = Math.floor(this.acc);
    if (n <= 0) { this.beatOn(); return; }
    // a slow device runs the highest speeds a little slower instead of freezing its screen (0.42.0); a tab in the background, woken once in a while, still catches up
    const most = Math.max(20, Math.floor(this.tickMs * 0.6 / this.cost)); if (n > most && since < 4 * this.tickMs) { n = most; this.acc = n; }
    const toClose = this.toClose;
    if (n < toClose) { this.acc -= n; const t = performance.now(); this.advance(n); if (n >= 20) this.cost += ((performance.now() - t) / n - this.cost) * 0.3; return; }
    this.acc = 0; this.advance(toClose); const over = Math.min(n - toClose, this.toClose - 1);
    if (this.brk > 0) { this.closedUntil = now + this.brk; return; }
    if (++this.alone >= ALONE) { this.pause(); this.onRest?.(); return; }
    this.advance(Math.max(1, over));                      // no break: straight into the next session
  }
  /** Between two steps of 3 seconds (0.51.0): the options go on trading at their bid and ask, waiting stops on a premium hear it, and the screens show it. */
  private beatOn() { const b = Math.floor(this.part * 15); if (b === this.since) return; this.since = b; if (!this.mk.moves()) return; this.mk.hear(b); this.paperChanged(); this.emit(); }
  protected closedMsg() { const mk = this.mk; return `The market is closed. Orders can be placed from ${mk.clock((mk.now().d + 1) * mk.DAY)}.`; }
  /** Skip the rest of the break and start the next session now. */
  openNextSession() { if (this.atClose) { this.closedUntil = null; this.acc = 0; this.last = this.clock(); this.advance(1); } }
  session(): SessionInfo {
    if (!this.atClose) return { market: 'open', nextOpen: null, reopensInMs: null };
    const mk = this.mk, g = (mk.now().d + 1) * mk.DAY, nextOpen = `${WD[wallOf(shownZone(), mk.utc(g)).wd]} ${mk.date(g)} ${mk.clock(g)}`;
    return { market: 'closed', nextOpen, reopensInMs: this.closedUntil === null ? null : Math.max(0, this.closedUntil - this.clock()) };
  }
  /** Sim time to the second, moving every real second at 1x (engine steps are 3 s apart). */
  fineClock(): string {
    const mk = this.mk, g = mk.S.cursor;
    if (!mk.isLive()) return mk.clock(g, 0, true);
    if (this.atClose) return mk.clock(g, 60, true);
    return mk.clock(g, Math.floor((this.inMinute + this.part) * (60 / this.stepsPerTick)), true);
  }
  /** How much of the next step has gone by, 0 to 1. While it is paused: where it stopped. */
  private get part() { return this.closedUntil !== null ? 0 : this.timer !== null ? Math.min(0.999, this.acc + (this.clock() - this.last) * this.speed * this.stepsPerTick / 60_000) : Math.min(0.999, this.acc); }
  /** The same in beats of 0.2 seconds of the market, 0 to 14, as it was counted last: between two steps the sizes in the order books move (0.50.0) and the options trade at their
   *  bid and ask (0.51.0). Everything on a screen is of the same beat. */
  private since = 0;
  /** Counts these beats: while this number stays the same, so do the order books. */
  get bookBeat() { return this.multi ? 0 : this.mk.eng.step * 15 + this.since; }
  /** Something changed between two steps (a competition's price): the screens look again. */
  refresh() { this.mk.liveSteps(0); this.emit(); }
  protected emit() { const t = this.tick(); this.listeners.forEach(fn => fn(t)); }
  /** A stamp of the account ("22 Dec 10:35", the market's own time) as this player reads it (0.39.0). at: its moment, when it was kept. */
  shown(stamp: string, at?: number | null): string { return shownStamp(stamp, this.mk.ZONE, this.mk.utc(this.mk.S.cursor), at); }
  /** The same for one fill of an order: its clock to the second, on the day of the order's stamp. */
  shownFill(stamp: string, clock: string): string { if (shownZone() === this.mk.ZONE) return clock; const u = momentOf(stamp.slice(0, -5) + clock.slice(0, 5), this.mk.ZONE, this.mk.utc(this.mk.S.cursor)); return u == null ? clock : clockText(u + (Number(clock.slice(6)) || 0) * 1000, true); }
  /** A minute of a competition's market day (its step) as the player reads it. */
  stepClock(step: number): string { const mk = this.mk; return mk.clock(mk.LIVE0 * mk.DAY + Math.floor(Math.max(0, step) / this.stepsPerTick)); }
  /** The trading day as the account's stamps write it ("22 Dec"; a replay adds the year). */
  dayStamp(): string { return this.mk.dlabel(this.mk.now().d); }
  // ----- Market Lab: controls and commands, recorded with their step for exact replay -----
  actions: WorldAction[] = [];
  onAction: ((a: WorldAction) => void) | null = null;
  controls(): LabControls {
    const c = this.mk.eng.ctl;
    return { smart: !!c.smart, bp: c.bp ?? 1, news: c.news ?? 1, events: c.events ?? 1, fomo: c.fomo, mm: c.mm, hfAgg: c.hfAgg, vol: c.vol, hfOn: c.hfOn, ...(c.fut ? { fut: c.fut, opt: c.opt } : {}), ...(c.per ? { per: c.per } : {}), ...(c.iv ? { iv: c.iv } : {}), ...(c.spread ? { spread: c.spread } : {}) };
  }
  private applyAction(a: WorldAction): string | null {
    if (a.kind === 'ctl') { Object.assign(this.mk.eng.ctl, a.data); if (a.data.fut) this.mk.historyFor(a.data.fut); if (a.data.opt || a.data.iv) this.mk.optSet(); if (a.data.per) this.mk.historyPer(a.data.per); return null; }
    return this.mk.eng.fn.cmd(a.name, a.a);
  }
  private record(a: WorldAction) {
    const last = this.actions[this.actions.length - 1];
    if (a.kind === 'ctl' && last && last.kind === 'ctl' && last.step === a.step) last.data = { ...last.data, ...a.data };
    else this.actions.push(a);
    this.onAction?.(a);
  }
  /** Change bot strengths or event frequencies from now on. */
  setControls(data: Partial<LabControls>) {
    const a: WorldAction = { step: this.steps, kind: 'ctl', data };
    this.applyAction(a); this.record(a); this.emit();
  }
  /** Make something happen now. Returns an English reason when it cannot. */
  command(name: Extract<WorldAction, { kind: 'cmd' }>['name'], dir: number): string | null {
    const a: WorldAction = { step: this.steps, kind: 'cmd', name, a: dir };
    const why = this.applyAction(a);
    if (why === null) { this.record(a); this.emit(); }
    return why;
  }
  /** Rebuild a saved market: run the engine to each recorded step, apply what happened there, continue. mark (0.66.0): called on the way at the close before the day in which it ends. */
  replay(target: number, actions: WorldAction[], mark?: () => void) { const w = this.way(target, actions, mark, Infinity); while (!w.next().done); }
  /** The same with a rest now and then (0.66.1): the browser has a moment to draw, to write, to clean its memory. rest throws when nobody needs this market any more. */
  async replayCalmly(target: number, actions: WorldAction[], mark: (() => void) | undefined, rest: () => Promise<void>) { let t = performance.now(); const w = this.way(target, actions, mark, 250); while (!w.next().done) if (performance.now() - t >= WORK) { await rest(); t = performance.now(); } }
  /** A market that nobody looks at goes on to this step, with what the user changed on the way (0.66.1, workOut.ts): without an account and without expiries. */
  pass(target: number, actions: WorldAction[]) { for (const a of actions) { this.mk.liveSteps(a.step - this.steps); this.applyAction(a); this.actions.push(a); } this.mk.liveSteps(target - this.steps); }
  /** The way there; it can be left alone for a moment after at most so many steps. */
  private *way(target: number, actions: WorldAction[], mark: (() => void) | undefined, piece: number): Generator<void> {
    { const s = Math.max(0, target - 1); this.mk.optionsFrom(s - this.mk.stepIn(s)); }      // the options of the days before are over
    let due = !!mark; for (const a of [...[...actions].sort((x, y) => x.step - y.step), null]) {
      for (const n = a ? a.step : target; this.steps < n;) {
        const k = due ? this.toClose : Infinity; if (due && this.atClose && this.steps + k >= target) { due = false; mark!(); }
        this.walk(Math.min(piece, k, n - this.steps)); if (piece < Infinity) yield;
      }
      if (a) { this.applyAction(a); this.actions.push(a); }
    }
    if (mark && this.atClose) mark();
    this.mk.expiries(); this.mk.check();
  }
  /** Goes on from the close of a day that this device kept (0.66.0), right after this market was made; replay() does the rest. Throws when the two do not belong together: then a new one has to be made. */
  resume(k: KeptState, days: KeptDay[], actions: WorldAction[]) { putBack(this.mk, k, days); this.actions = actions.slice(0, k.n); const c = this.mk.eng.ctl; if (c.fut) this.mk.historyFor(c.fut); if (c.per) this.mk.historyPer(c.per); }
  /** The years before it, from a whole market with the same beginning (0.66.1). */
  addYears(of: SimSource) { this.mk.takeYears(of.mk); }
  /** The market at this close, to be kept; null while a session runs. */
  keepsake(): KeptState | null { return takeState(this.mk.eng, this.actions); }
  /** At opening (0.33.0): the market went on for a moment after its last full save. The same steps give the same market, and the account's
   *  orders are checked at every one of them. */
  catchUp(target: number) { if (target > this.steps) this.replay(target, []); }
  /** A following device (0.14.0): catch up with the device that runs the market. Same seed + same actions + same steps
   *  = the same market. 'rebuild' when this copy cannot get there by going forward (it is ahead, or an action was added
   *  at a step it has already passed): open the market again from Drive. */
  follow(target: number, actions: WorldAction[]): 'ok' | 'rebuild' {
    const fresh = actions.slice(this.actions.length);
    if (fresh.some(a => a.step < this.steps)) return 'rebuild';
    if (target < this.steps) return fresh.length ? 'rebuild' : 'ok';               // behind us: the next update catches up
    if (target === this.steps && !fresh.length) return 'ok';
    this.replay(target, fresh);
    this.emit();
    return 'ok';
  }
  /** Latest engine events, newest first, with their sim date. */
  events(limit = 40) {
    const mk = this.mk;
    return mk.eng.log.slice(0, limit).map(l => { const g = mk.LIVE0 * mk.DAY + (l.g ?? l.t); return { date: mk.date(g), time: mk.clock(g), k: l.k, msg: l.msg }; });
  }

  /** Engine steps done so far (saved to resume the same sim world later). */
  get steps() { return this.mk.eng.step; }
  /** Replays the deterministic engine up to a saved step count. */
  advanceTo(target: number) { const n = target - this.mk.eng.step; if (n > 0) this.advance(n); }
  setCapital(rupees: number) { this.mk.A.cash0 = rupees; }

  /** Read-only view of the market for the chart. */
  chartFeed(): ChartFeed {
    const mk = this.mk;
    return {
      TF: mk.TF, days: mk.days, DAY: mk.DAY, dayLen: mk.lenOf, step: this.mk.A.fx ? this.def.step : 0.05, MON: mk.MON, WD: mk.WD, label: `${this.def.name} ${this.multi ? 'MULTI' : 'SIM'}`,
      bars: (tf: TF) => mk.bars(tf) as ReturnType<ChartFeed['bars']>,
      utc: mk.utc, gAt: mk.gAt, minuteAt: mk.minuteAt, dayOf: mk.dayOf, clock: mk.clock, date: mk.date, spot: mk.spot, isLive: mk.isLive, vwapAt: mk.vwapAt,
      stops: () => mk.eng.stops, book: () => this.bookNow()
    };
  }
  /** What stands in the book at this moment, 40 points around the price (0.36.0): the simulator's own, or what the competition's server sent. */
  bookNow(): Heat | null {
    const e = this.mk.eng; if (!this.mk.isLive()) return null; if ('book' in e) return (e as { book: Heat | null }).book; const n = 2 * HEAT_REACH + 1, lo = Math.round(e.last) - HEAT_REACH, q = new Array<number>(n).fill(0);
    for (const [m, px] of [[e.bids, e.bidPx], [e.asks, e.askPx]] as [Map<number, { q: number }[]>, number[]][]) for (const p of px) { const i = p - lo; if (i >= 0 && i < n) for (const r of m.get(p) ?? []) q[i] += r.q; } return { lo, q };
  }
  pause() {
    if (this.timer) {
      clearInterval(this.timer);
      // keep the progress inside the current 3-second step, so the clock does not jump back
      if (this.closedUntil === null) this.acc = Math.min(0.999, this.acc + (this.clock() - this.last) * this.speed * this.stepsPerTick / 60_000);
    }
    this.timer = null; this.closedUntil = null;
  }
  get playing() { return this.timer !== null; }

  /** What expires on that day is settled at the average of its last half hour. */
  endsAtAverage(exp: number | null | undefined): boolean { return exp != null && !!this.def.mean && this.mk.means(exp); }
  /** An expiry of today that is settled at the average of the last half hour (0.62.0), from 15:00 on: that average so far, and between which times it is taken. null: any other expiry or time. */
  settling(exp: number): { avg: number; from: string; to: string } | null {
    const mk = this.mk as Market & { /** a file has days that were shorter or longer (0.63.0) */ usual?(d: number, m: number): number }; if (!this.def.mean) return null; const { d, m } = mk.now(), u = mk.usual ? mk.usual(d, m) : m; if (exp !== d || u < MEAN_FROM || u >= MEAN_FROM + MEAN_MIN || !mk.means(d)) return null;
    const g = d * mk.DAY + m - u + MEAN_FROM; return { avg: (mk.meanSum(d, u) + mk.spot()) / (u - MEAN_FROM + 1), from: mk.clock(g), to: mk.clock(g + MEAN_MIN) };
  }
  /** The chain for an expiry (0 = nearest; 0.19.0: any listed expiry). */
  getOptionChain(width = 6, expIndex = 0): OptionChain {
    if (!this.def.options) { const spot = this.mk.spot(); return { spot, atm: Math.round(spot), expiry: '', rows: [] }; }      // no options here (0.43.0)
    const exs = this.mk.expiries(), ex = exs[Math.max(0, Math.min(exs.length - 1, expIndex))];
    const ch = this.mk.chain(ex.d, width);
    return {
      spot: ch.spot, atm: ch.atm, expiry: ex.label as string,
      rows: ch.rows.map(r => { const v = this.multi ? this.shared?.chain(ex.d) : null; if (v) { r.ce.v = v[r.K + '|CE'] ?? 0; r.pe.v = v[r.K + '|PE'] ?? 0; } return { K: r.K, ce: r.ce, pe: r.pe }; })
    };
  }

  // ----- Multiplayer (0.21.1): the gatekeeper keeps the account and fills the orders -----
  /** Set by MultiFeed: sends orders, cancels and exits to the gatekeeper and puts its answer into this account. */
  remote: { place(o: any): Promise<OrderResult>; cancel(id: number): Promise<OrderResult>; exit(key: string, lots?: number): Promise<OrderResult>; /** 0.36.0: a part of a position, everything at once, and orders that fill until they are done */ exitAll?(cancel: boolean): Promise<OrderResult>; /** 0.35.0; absent on a server that cannot do it yet */ exits?(key: string, e: ExitChange): Promise<OrderResult>; move?(id: number, e: ExitChange & { price?: number }): Promise<OrderResult>;
    /** 0.37.0, only for a player with a role: the advanced orders, and a request about one of them */ adv?: { list(): Adv[]; send(m: Record<string, unknown>): Promise<OrderResult> } } | null = null;
  /** The advanced orders at work (0.37.0). */
  advanced(): Adv[] { return (this.remote?.adv?.list() ?? []).filter(x => x.st === 'on' || x.st === 'paused'); }
  /** The account as the gatekeeper has it (day numbers already in this market's numbering). */
  applyRemote(state: unknown, lot: number, cash0: number) {
    this.mk.A.lot = lot; this.mk.A.cash0 = cash0;
    this.mk.setPaperState(state);
    this.paperChanged(); this.emit();
  }
  async placeRemote(o: OrderRequest): Promise<OrderResult> {
    if (!this.remote) return { ok: false, message: 'Not connected to the Multiplayer market.' };
    if (!this.mk.isLive() || this.atClose) return { ok: false, message: this.closedMsg() };
    const inst = SimSource.inst(o.instrument), lots = this.mk.A.fx ? o.lots : Math.floor(o.lots), qty = lots * this.mk.A.lot;
    if (o.side > 0 && inst.type !== 'FUT' && lots >= 1) {                     // the same check the gatekeeper makes
      const q = this.mk.quote(inst as never), px = o.type === 'LMT' ? (o.price || 0) : o.type === 'SL' ? (o.trigger || q.ask) : q.ask;
      const need = px * qty, have = this.getBalance().available;
      if (need > have) return { ok: false, message: `Not enough balance: this order needs about ₹${Math.round(need).toLocaleString('en-IN')}, available ₹${Math.round(have).toLocaleString('en-IN')}.` };
    }
    const b = o.bracket || {};
    return this.remote.place({ inst, side: o.side, lots: o.lots, type: o.type, ...(o.from != null ? { from: o.from } : {}), px: o.price, trig: o.trigger, src: o.source || '',
      tgt: b.target ?? null, sl: b.stop ?? null, ulTP: b.niftyTarget ?? null, ulSL: b.niftyStop ?? null });
  }
  cancelRemote(id: number) { return this.remote ? this.remote.cancel(id) : Promise.resolve({ ok: false, message: 'Not connected.' }); }
  exitRemote(key: string, lots?: number) { return this.remote ? this.remote.exit(key, lots) : Promise.resolve({ ok: false, message: 'Not connected.' }); }
  /** Exit of a part, and Exit all with the waiting orders (0.36.0), wherever the account lives. */
  /** What was bought and sold at each price is known (0.36.0: also in a competition, from its server). */
  get hasFlow() { return this.multi ? !!this.remote?.exitAll : true; }
  /** Most lots in one order: in a competition large orders fill part by part (0.36.0). */
  get maxLots() { return this.multi && this.remote?.exitAll ? 1000 : 200; }
  get canExitPart() { return this.multi ? !!this.remote?.exitAll : true; }
  async exitLots(key: string, lots?: number): Promise<OrderResult> { if (this.multi) return this.exitRemote(key, lots); const why = this.exitPosition(key, lots); return { ok: why === null, message: why }; }
  async exitAll(cancel: boolean): Promise<OrderResult> {
    if (this.multi) return this.remote?.exitAll ? this.remote.exitAll(cancel) : { ok: false, message: 'The server of this Multiplayer market cannot close everything at once yet.' };
    if (!this.mk.isLive() || this.atClose) return { ok: false, message: 'Positions can be closed while the live market is open.' };
    const A = this.mk.A; if (cancel) for (const o of (A.orders as any[]).filter(x => !x.exit)) this.mk.cancelOrder(o.id);
    for (const k of Object.keys(A.pos)) if (A.pos[k].q) this.mk.closePos(k); this.paperChanged(); this.emit(); return { ok: true, message: 'All positions closed at market.' };
  }

  // ----- Paper trading (R4) -----
  /** Called after anything in the paper account changed (an order, a fill, a cancel), so the terminal saves. */
  onPaper: (() => void) | null = null;
  private paperVer = 0;
  /** What the server says is free to trade with (futures and sold options need margin; 0.30.0). null: worked out here. */
  remoteFree: number | null = null;
  /** Something the player must know about the account: a waiting order that could not be paid when its price came (0.30.0). */
  onNote: ((text: string) => void) | null = null;
  private noteN = 0;
  protected paperChanged() {
    if (this.mk.A.ver !== this.paperVer) { this.paperVer = this.mk.A.ver; this.onPaper?.(); }
    const n = this.mk.A.note; if (n && n.n !== this.noteN) { this.noteN = n.n; this.onNote?.(n.text); }
  }
  static inst(i: OrderRequest['instrument']) { return i.type === 'FUT' ? { type: 'FUT' as const } : { type: i.type, K: i.strike, exp: i.expiry }; }

  /** An order, an exit or a change of the player was refused: the screen shows why, and it is heard (0.38.0). */
  onRefused: (() => void) | null = null;
  private told<T extends OrderResult>(r: T): T { if (!r.ok) this.onRefused?.(); return r; }
  placeOrder(o: OrderRequest): OrderResult { return this.told(this.place1(o)); }
  private place1(o: OrderRequest): OrderResult {
    if (!this.mk.isLive()) return { ok: false, message: 'Go to the live market (press Live) to place orders.' };
    if (this.atClose) return { ok: false, message: this.closedMsg() };
    const inst = SimSource.inst(o.instrument);
    const lots = Math.floor(o.lots), qty = lots * this.mk.A.lot;
    if (this.blocks) { const x = this.extra(o), c = x && costOf(this.mk.A, this.mk, x); if (c && !c.ok) return { ok: false, message: this.tooDear(x!, c) }; }      // 0.65.0: the whole account is counted, with margin
    else if (o.side > 0 && inst.type !== 'FUT' && lots >= 1) {                     // option buys use paper cash (buying back a sold one needs none)
      const q = this.mk.quote(inst as never), px = o.type === 'LMT' ? (o.price || 0) : o.type === 'SL' ? (o.trigger || q.ask) : this.mk.dealAt(inst, 1, qty, q.ask, false), had = this.mk.A.pos[this.mk.ikey(inst)]?.q || 0;
      const need = px * Math.max(0, had < 0 ? qty + had : qty), have = this.getBalance().available;
      if (need > have) return { ok: false, message: `Not enough paper balance: this order needs about ₹${Math.round(need).toLocaleString('en-IN')}, available ₹${Math.round(have).toLocaleString('en-IN')}.` };
    }
    const b = o.bracket || {};
    const msg = this.mk.place({ inst, side: o.side, lots: o.lots, type: o.type, px: o.price, trig: o.trigger, src: o.source || '',
      tgt: b.target || null, sl: b.stop || null, ulTP: b.niftyTarget || null, ulSL: b.niftyStop || null });
    this.paperChanged();
    return { ok: msg === null, message: msg };
  }
  /** An order as the margin rule counts it; null: it has no price, no lots or no contract that trades, and the account says so itself. */
  private extra(o: OrderRequest): Extra | null {
    const inst = SimSource.inst(o.instrument), lots = Math.floor(o.lots), qty = lots * this.mk.A.lot; if (!(lots >= 1 && lots <= 200) || (inst.type !== 'FUT' && !(this.mk.T(inst.exp) > 0))) return null;
    const px = o.type === 'LMT' ? o.price : o.type === 'SL' ? o.trigger : this.dealPrice(o.instrument, o.side, lots); return px! > 0 ? { inst, side: o.side, qty, px: px!, ...(o.type === 'MKT' ? {} : { waits: true }) } : null;
  }
  private tooDear(x: Extra, c: { need: number; free: number }): string {
    const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`; if (x.side > 0 && x.inst.type !== 'FUT') return `Not enough paper balance: this order needs about ${inr(c.need)}, available ${inr(Math.max(0, c.free))}.`;
    const n = mostLots(this.mk.A, this.mk, x, this.mk.A.lot, Math.round(x.qty / this.mk.A.lot)); return `Not enough margin: this order needs about ${inr(c.need)}, free ${inr(Math.max(0, c.free))}. ${n ? `At most ${n} lot${n === 1 ? '' : 's'} fit.` : 'Not even one lot fits.'}`;
  }
  /** What an order would tie up or set free, and how many lots of it the money is enough for. null: no margin is counted here, or the order is not complete. */
  asks(o: OrderRequest): { need: number; frees: number; most: number; ok: boolean } | null { const x = this.blocks ? this.extra(o) : null; if (!x) return null; const c = costOf(this.mk.A, this.mk, x); return { need: c.need, frees: c.frees, ok: c.ok, most: mostLots(this.mk.A, this.mk, x, this.mk.A.lot, 200) }; }
  /** Why closing this one (or so many lots of it) should be thought over: it protects what was sold, and without it everything would be closed for its margin. null: nothing speaks against it. */
  exitHurts(key: string, lots?: number): string | null {
    const p = this.blocks ? this.mk.A.pos[key] : null; if (!p?.q) return null; const q = this.mk.quote(p.inst), h = bares(this.mk.A, this.mk, key, lots == null ? Infinity : lots * this.mk.A.lot, p.q > 0 ? q.bid : q.ask), inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
    return h && `This position protects what you sold. Without it the margin is ${inr(h.need)} and your equity ${inr(h.equity)}: everything would be closed at once. Close the sold ones first.`;
  }
  /** Margin of what is open in such an account, what waiting orders tie up, equity and what is free, ₹. spared: a position from before 0.65.0 is open, so nothing is closed for its margin. */
  marginUse(): { need: number; wait: number; equity: number; free: number; spared: boolean } | null { return this.blocks ? { ...purse(this.mk.A, this.mk), spared: spared(this.mk.A) } : null; }
  cancelOrder(id: number) { this.mk.cancelOrder(id); this.paperChanged(); }
  exitPosition(key: string, lots?: number): string | null {
    if (!this.mk.isLive() || this.atClose) return 'Positions can be closed while the live market is open.';
    this.mk.closePos(key, lots == null ? undefined : lots * this.mk.A.lot); this.paperChanged(); return null;
  }
  /** The market's price step: a competition's futures trade in whole points. */
  priceStep = 0.05;
  /** The target and the stop of an open position can be changed here (0.35.0). */
  get canSetExits() { return this.multi ? !!this.remote?.exits : true; }
  /** Sets, moves or takes away the target or the stop of an open position. One answer for the chart, the patch and the Positions card. */
  async setExits(key: string, e: ExitChange): Promise<OrderResult> {
    if (this.multi) return this.remote?.exits ? this.remote.exits(key, e) : { ok: false, message: 'The server of this Multiplayer market cannot change a target or stop yet.' };
    if (!this.mk.isLive()) return { ok: false, message: 'Go to the live market (press Live) first.' };
    const bad = this.mk.setExits(key, e); this.paperChanged(); this.emit(); return this.told({ ok: bad === null, message: bad });
  }
  /** Moves an order that waits: its price, and the target and stop it brings along. */
  async moveOrder(id: number, e: ExitChange & { price?: number }): Promise<OrderResult> {
    if (this.multi) return this.remote?.move ? this.remote.move(id, e) : { ok: false, message: 'The server of this Multiplayer market cannot move an order yet. Cancel it and place a new one.' };
    if (!this.mk.isLive()) return { ok: false, message: 'Go to the live market (press Live) first.' };
    const bad = this.mk.moveOrder(id, e); this.paperChanged(); this.emit(); return this.told({ ok: bad === null, message: bad });
  }
  quote(i: OrderRequest['instrument']) { return this.mk.quote(SimSource.inst(i) as never); }
  /** Set by a competition (0.42.0): what its server says about traded value, the book of the contract that is looked at, and lots by contract. */
  shared: { tv: number[] | null; book(key: string): { b: number[][]; a: number[][] } | null; chain(exp: number): Record<string, number> | null; /** the screen shows this contract's book, or the lots of this expiry; null: not any more */ look(x: { bk?: string | null; ch?: number | null }): void } | null = null;
  /** Traded today: futures lots and ₹ crore, option lots and ₹ crore of premium; then ₹ crore of an average day in both. null: this market does not say. */
  turnover(): number[] | null { return this.mk.A.fx ? null : this.multi ? this.shared?.tv ?? null : this.mk.turnover(); }
  /** Contracts traded today and on an average day, in a market that counts them (0.43.0). */
  contracts(): { n: number; want: number; part: number } | null { return this.mk.contracts(); }
  /** The order book of a contract, 20 prices a side. null: not known here. */
  book20(i: OrderRequest['instrument']): { b: number[][]; a: number[][] } | null { const x = SimSource.inst(i); return this.multi ? this.shared?.book(this.mk.ikey(x)) ?? null : this.mk.depth(x as never, 20); }
  /** What a market order of so many lots would pay on average now. */
  dealPrice(i: OrderRequest['instrument'], side: number, lots: number): number { const x = SimSource.inst(i), q = this.mk.quote(x as never); return this.mk.dealAt(x, side, lots * this.mk.A.lot, side > 0 ? q.ask : q.bid, false); }
  /** Strikes around the money for one expiry (day index from expiryList). */
  strikes(expiry: number, width = 10) { return this.mk.chain(expiry, width).rows.map(r => r.K); }
  expiryList() { return !this.def.options ? [] : this.mk.expiries().map(e => ({ d: e.d, label: e.label as string, monthly: e.monthly })); }
  get lotSize() { return this.mk.A.lot as number; }
  openOrders() {
    return (this.mk.A.orders as any[]).map(o => ({ id: o.id as number, name: this.mk.iname(o.inst), side: o.side as number, qty: o.qty as number, type: o.type as string,
      price: o.px as number | undefined, trigger: o.trig as number | undefined, level: o.lvl as number | undefined, exit: !!o.exit, why: (o.why || '') as string, placed: o.t as string,
      /** for the chart (0.35.0): what it is an order for, and the target and stop it brings along */
      /** An order that is filling now (0.36.0): sent for `all` lots, `done` are filled at `avg`; qty is what is missing. key: its contract. */
      working: o.type === 'MKT' || !!o.hot, all: (o.all ?? o.lots) as number, done: (o.done ?? 0) as number, avg: (o.done ? o.val / o.done : null) as number | null, key: this.mk.ikey(o.inst) as string,
      /** 0.37.0: the ladder it belongs to, paused, the worst price a market order pays */
      adv: (o.adv ?? null) as number | null, off: !!o.off, worst: (o.worst ?? null) as number | null,
      inst: o.inst.type as string, tgt: (o.tgt ?? o.ulTP ?? null) as number | null, stop: (o.sl ?? o.ulSL ?? null) as number | null }));
  }
  /** The orders that got something, newest first, each with its single fills [time, quantity, price] (0.36.0). */
  orderHistory(limit = 40) { return (this.mk.A.trades as any[]).slice(0, limit).map(t => ({ t: t.t as string, name: t.name as string, side: t.side as number, qty: t.qty as number, px: t.px as number, why: (t.why || '') as string, ch: (t.ch ?? null) as number | null, fills: (t.fills ?? [[t.t, t.qty, t.px]]) as [string, number, number][] })); }
  /** A: another account on the same market (what he holds at his broker, 0.58.0). */
  positionsDetailed(A: any = this.mk.A) {
    return Object.keys(A.pos).filter(k => A.pos[k].q).map(k => {
      const p = A.pos[k], q = this.mk.quote(p.inst), fut = p.inst.type === 'FUT', own = exitsOf((A.orders as any[]).filter(o => o.exit && !o.adv && this.mk.ikey(o.inst) === k));
      const exits = (A.orders as any[]).filter(o => o.exit && this.mk.ikey(o.inst) === k && o.type === 'ULX').map(o => o.lvl as number);
      const at = (A.orders as any[]).filter(o => (o.type === 'MKT' || o.hot) && this.mk.ikey(o.inst) === k), part = (o: any) => (o ? { id: o.id as number, all: (o.all ?? o.lots) as number, done: (o.done ?? 0) as number } : null);
      const fx = A.fx, w = fx?.value ?? 1, paid = p.fee || p.due ? sumFees(p.fee ?? []) + sumFees(p.due ?? []) : fx ? 0 : sumFees(fillFees(p.inst.type, Math.sign(p.q), p.avg * Math.abs(p.q), 0, this.rates)), toClose = fx ? fx.fee * Math.abs(p.q) * fx.rate : sumFees(fillFees(p.inst.type, -Math.sign(p.q), q.ltp * Math.abs(p.q), 0, this.rates));
      return { /** charges: of its entry, and what closing it at this price would cost (0.41.0) */ paid, toClose, /** what is still being bought or sold for it, and what is being closed (0.36.0) */ coming: part(at.find(o => !o.exit && o.side === Math.sign(p.q))), leaving: part(at.find(o => o.exit)), key: k, n: (p.n ?? null) as number | null, name: this.mk.iname(p.inst), type: p.inst.type as string, qty: p.q as number, lots: p.q / A.lot, avg: p.avg as number, ltp: q.ltp,
        pts: (q.ltp - p.avg) * Math.sign(p.q), pnl: (q.ltp - p.avg) * p.q * w, /** the same in $, in a market priced in it (0.43.0) */ usd: (fx ? (q.ltp - p.avg) * p.q * w / fx.rate : null) as number | null, openedAt: (p.t0 || '') as string,
        /** for the chart (0.13.0): option contract, entry minute, qty-weighted NIFTY at entry, NIFTY-level exits of its bracket */
        K: p.inst.K as number | undefined, exp: p.inst.exp as number | undefined, g0: (p.g0 ?? null) as number | null,
        spotIn: (fut ? p.avg : p.sAvg ?? p.s0 ?? null) as number | null, niftyExits: exits,
        /** the target and the stop now (0.35.0), and whether the trade gains when the chart rises */
        tp: own.tp, sl: own.sl, up: gainsUp(p.inst.type, p.q), /** the stop follows the price this many points behind (0.37.0) */ trail: ((A.orders as any[]).find(o => o.exit && o.trail && this.mk.ikey(o.inst) === k)?.trail.d ?? null) as number | null,
        /** targets and stops on the premium (0.30.0: the patch of the trade shows them as NIFTY levels) */
        premExits: (A.orders as any[]).filter(o => o.exit && this.mk.ikey(o.inst) === k && (o.type === 'LMT' || o.type === 'SL')).map(o => (o.type === 'LMT' ? o.px : o.trig) as number) };
    });
  }
  closedTrades(): ClosedTrade[] { return this.mk.A.closed as ClosedTrade[]; }
  /** The paper account as data, saved with the market. */
  paperSnapshot(): PaperSnapshot { return { v: 1, step: this.steps, state: { ...this.mk.paperState(), ...(this.blocks ? { mg: 1 } : {}) } }; }      // mg: margin was blocked when it was saved
  restorePaper(p: PaperSnapshot | null | undefined) { if (p && p.v === 1) { this.mk.setPaperState(p.state); this.mk.tidyPaper(); if (this.blocks && !(p.state as { mg?: number } | null)?.mg) keepOld(this.mk.A, this.mk); this.paperVer = this.mk.A.ver; } }

  /** The patch's view of the sim market (R5): the same option model as the chain, so patch and chain agree.
   *  IV = today's sim IV with its strike skew; time to expiry in trading minutes, like the chain. */
  private sigmaCache: { day: number; v: number } | null = null;
  patchMarket(): PatchMarket {
    const mk = this.mk, DAY = mk.DAY, A = mk.A, fx = this.fx;
    const nowDay = this.mk.now().d;
    if (!this.sigmaCache || this.sigmaCache.day !== nowDay) {
      const r = mk.bars(1 as TF) as { bars: { g: number; c: number }[]; n: number };
      const from = Math.max(0, r.n - 20 * DAY);
      this.sigmaCache = { day: nowDay, v: sigmaFromBars(r.bars.slice(from, r.n), DAY) || 3 };
    }
    const r05 = (x: number) => Math.max(0.05, Math.round(x * 20) / 20);
    const raw = (c: PatchContract, S: number, g: number) => { const i = { type: c.type as 'CE' | 'PE', K: c.K, exp: c.exp }; if ('planAt' in mk) return mk.planAt(i, S, g); const v = (mk as Market).iv(c.K, S, c.exp); return { ...(mk as Market).bsFull(S, c.K, (mk as Market).timeAt(c.exp, g), v, i.type), iv: v }; };   // nights count too (0.19.1); a market from a file or from a broker has no plan of its own
    const prem = (c: PatchContract, S: number, g: number) => r05(raw(c, S, g).p);
    const exps = mk.expiries();
    const bal = this.getBalance().available;
    return {
      prem,
      greeks: (c, S, g) => { const x = raw(c, S, g); return { delta: x.d, gamma: x.g, thetaDay: raw(c, S, g + DAY).p - x.p, vega: x.vega, iv: x.iv * 100 }; },
      expiryFor: g => { const d = Math.floor(g / DAY); return (exps.find(e => e.d >= d) ?? exps[exps.length - 1]).d; },
      expiryLabel: exp => (exps.find(e => e.d === exp)?.label as string | undefined) ?? 'expired',
      strikeStep: 50, lotSize: A.lot as number, freezeQty: fx ? fx.max : 1800, balance: bal, futMargin: fx ? (mk.spot() as number) * fx.value * fx.margin : marginOf(null, mk.spot() as number) * (A.lot as number), ...(fx ? {} : { optMargin: (c: PatchContract) => this.soldMargin(c) }), rates: this.rates,
      name: this.def.name, stop: this.def.stop, ...(fx ? { tick: this.def.step, fx: { value: fx.value, rate: fx.rate, fee: fx.fee, min: fx.min, step: fx.step } } : {}), dayLen: (d: number) => Math.min(this.def.index ?? DAY, mk.lenOf(d)), sigma: this.sigmaCache.v,
      positionLots: c => { const p = A.pos[mk.ikey(c)]; if (!p || !p.q) return 0; const q = c.side === 'buy' ? p.q : -p.q; return q > 0 ? (fx ? q / A.lot : Math.round(q / A.lot)) : 0; },
      positionAvg: c => { const p = A.pos[mk.ikey(c)]; if (!p || !p.q) return null; const q = c.side === 'buy' ? p.q : -p.q; return q > 0 ? (p.avg as number) : null; },
      dayLabel: g => mk.date(g),
      spot: mk.spot() as number, now: mk.S.cursor as number,
      day: DAY, clock: (g, after = 0) => mk.clock(Math.round(g), after)
    };
  }

  /** ₹ that one lot of a sold option ties up by itself. */
  protected soldMargin(c: PatchContract): number {
    const mk = this.mk, S = mk.spot() as number, i = { type: c.type as 'CE' | 'PE', K: c.K, exp: c.exp }; return (marginOf({ K: c.K, type: i.type, prem: mk.quote(i).mid, value: x => mk.quote(i, x).mid }, S) + (this.blocks && c.exp === mk.now().d ? S * LAST_DAY : 0)) * (mk.A.lot as number);
  }

  getPositions(): Position[] {
    const A = this.mk.A;
    return Object.keys(A.pos).filter(k => A.pos[k].q).map(k => ({ key: k, name: this.mk.iname(A.pos[k].inst), qty: A.pos[k].q, avg: A.pos[k].avg, realised: A.pos[k].real }));
  }

  // Paper account cash: starting capital + booked P&L − charges − premium locked in open option buys − what waiting orders will need −
  // margin for futures and sold options (0.65.0: core/margin.ts; in a competition the server counts it).
  getBalance(): Balance {
    const A = this.mk.A;
    if (this.remoteFree != null) return { available: Math.round(this.remoteFree), asOf: this.tick().time, source: 'paper' };
    if (A.fx) return { available: Math.round(marginState(A, this.mk).free), asOf: this.tick().time, source: 'paper' };
    return { available: Math.round(this.multi ? available(A) : this.blocks ? purse(A, this.mk).free : freeCash(A)), asOf: this.tick().time, source: 'paper' };     // the older Multiplayer: as its gatekeeper counts it
  }
}
