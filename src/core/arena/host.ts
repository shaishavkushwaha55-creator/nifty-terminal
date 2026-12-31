// Runs one competition (0.30.0): its clock, its market (engine.ts), every player's account, roles and tools, who may do what.
// Pure code without a clock, a network or storage of its own: a server calls tick(now), req(who, message) and view(who), and keeps
// what dump() returns. Same saved state + same requests = same result, so a server that restarts goes on exactly where it was.
//
// Money: every rupee belongs to somebody. A futures trade moves money between two traders in the book, an option trade between two traders in
// the option's own book (optionMarket.ts, 0.42.0; before, one market maker sold and bought every option and covered himself in futures).
// Charges go to the exchange. New money comes in only when the Master gives somebody capital (`issued`).
import { ArenaEngine, BASE_LOTS, BEATS, BOTS, NORMAL, SPC, fmt, type Bot, type Controls, type EngineData, type Fill, type Side } from './engine';
import { sizeOf, worldOf, type Gen, type World } from './world';
import { fxLimits, openMs, sessionAt, type FxPrefs, type MarketId } from '../markets';
import { DESKS, OptionMarket, type Desk, type OptData } from './optionMarket';
import { ADV_NAMES, MOST, advName, live as going, nextPart, planned, rungs, type Adv, type AdvKind } from './advanced';
import { FLOW_MINUTES, HEAT_REACH, packFoot, packHeat, type Heat } from './flow';
import { Prices, keyOf, type Inst, type Minutes } from './prices';
import {
  ALONE, BREAK_MS, BOT_CAPITAL, BOT_NAMES, CONTROLS, CONTROL_LIST, DESK_CAPITAL, CLOSE_OUT, EVENTS_A_DAY, EVENT_GAP_MIN, EVENT_NAMES, EXPOSURE, GROUPS, IDLE_MS, MAX_ORDER_LOTS, NOTICE_STEPS, OPTION_RANGE, RANGE, TURNOVER, TURNOVER_1, TURNOVER_MOST, RETAIL_OPTION_LOTS, ROLES, SCAN, SPEEDS, largestOrder, mostCapital, rolesOf, scaled,
  TRADE_EVERY_MIN, VOL_EVERY_MIN, VOL_LEVELS, type Control, type EventKind, type Group, type Role, type RoleRule, type VolLevel
} from './rules';
import { decodeSteps, encodeSteps } from '../mp/tape';
import { NSE_RATES, addFees, fillFees, noFees, readRates, sameRates, sumFees, type ChargeRates, type Fees } from '../calc/charges';
import { crossed, crossedPrem, gainsUp, isTarget, levelText, wrongSide, type ExitAt, type ExitChange } from '../exits';
import { bracketOf, closeFees, owed } from '../sim/paper';
import { MEAN_FROM, MEAN_MIN, meanText, newVol, settledValue, settledWhy } from '../sim/pricing';

export interface Who { uid: string; name: string; lid: string; admin: boolean }
export interface Conf {
  id: string; name: string; /** never leaves the server */ seed: number; /** public: the five years of history before the first day */ hseed: number;
  start: string; price0: number; lot: number; caps: Record<Role, number>;
  /** Joining: with this code at once, or by asking (the Master decides). */
  code: string; codeOn: boolean; ask: boolean;
  /** Pause between two market days, and how many market days it lasts (0: until the Master ends it). */
  breakMs: number; days: number; created: number; by: string;
  /** How many prices a market order takes at once, from the best one on (0.36.0). */
  range?: number;
  /** Charges of this competition (0.41.0); absent: Zerodha's. */
  rates?: ChargeRates;
  /** ₹ crore that trade on an average day in futures and in options (0.42.0); absent: TURNOVER. */
  vol?: { fut: number; opt: number };
  /** 0.44.0. The market that is played (absent: NIFTY; then `lot` is what an account counts for one unit, world.ts), its money and margin as the Master had them set
   *  when he made the competition (commission and contracts a day can be changed later), and its time: 'real' (Real time) opens and closes with the real market, always at 1x;
   *  absent (Forward time): the Master opens it when he wants, and closed hours are skipped. The Master can change it at any moment (0.48.0). */
  market?: MarketId; fx?: FxPrefs; hours?: 'real';
  /** Forward time: it also goes on while nobody is connected, for up to ALONE market days (0.48.0). Absent: after a quarter of an hour without anybody it waits. */
  alone?: true;
  /** NIFTY: what it began with, and goes on with (world.ts); with 2 came the larger limits of the roles, too. */
  gen?: Gen;
}
export type Status = 'lobby' | 'live' | 'paused' | 'ended';
export interface Order { id: number; inst: Inst; side: Side; qty: number; lots: number; type: 'MKT' | 'LMT' | 'SL' | 'ULX'; px?: number; trig?: number; lvl?: number; dir?: number; tgt?: number | null; sl?: number | null; ulTP?: number | null; ulSL?: number | null; t: string; src?: string; exit?: boolean; grp?: string; why?: string; /** its target and stop were set with its first fill (0.35.0) */ set?: 1;
  /** An order that fills until it is done (0.36.0): its place in the queue, the lots it was sent for, what is filled and that times the price.
   *  `lots` are the ones still missing. hot: a limit order that is still taking lots that already stand at its price or better. */
  at?: number; all?: number; done?: number; val?: number; hot?: 1;
  /** For players with a role (0.37.0). adv: the ladder it belongs to. off: paused. worst: a market order waits while the price is beyond it.
   *  trail: a stop that follows the price, d points behind the best one so far. */
  adv?: number; off?: 1; worst?: number;
  /** The price from which the player counted his target and stop, in points or money (0.44.0): they keep that distance from the price he really got. */
  from?: number; trail?: { d: number; top: number } }
export interface Pos { /** when it was opened, UTC (markets with summer time, 0.44.0) */ at0?: number; inst: Inst; q: number; avg: number; real: number; /** its number in the account */ n: number; t0: string; why0: string; s0: number; g0: number; sAvg: number; /** what its entry cost and is booked; `due`: not booked yet (from before 0.41.0) */ fee?: number[]; due?: number[] }
/** oid: the order that closed it (all its fills are one line); u: the account's version at the last change of the line. */
export interface Closed { /** opened and closed, UTC (markets with summer time, 0.44.0) */ at0?: number; at1?: number; oid?: number; u?: number; id: number; name: string; inst: Inst; dir: number; qty: number; lots: number; entry: number; exit: number; pts: number; gross: number; charges: number; /** brokerage, STT, exchange, SEBI, stamp duty, GST (0.41.0) */ fees?: number[]; openedAt: string; closedAt: string; entryWhy: string; exitWhy: string; spotIn: number | null; spotOut: number; /** the number of the position it belongs to */ pn: number }
export interface TradeLine { /** UTC */ at?: number; t: string; name: string; side: Side; qty: number; px: number; why: string; /** the order and its single fills [time, quantity, price] (0.36.0) */ oid?: number; fills?: [string, number, number][]; /** its charges in ₹ (0.41.0) */ ch?: number }
export interface Quotes { on: boolean; gap: number; size: number; levels: number; max: number; lean: boolean; why: string }
export interface Tools { mm?: Quotes; vol?: { level: VolLevel; at: number }; ev?: { day: number; n: number; at: number }; lab?: { quiet: number } }
export interface Acct {
  uid: string; name: string; lid: string; role: Role; cap: number;
  /** Realised result after charges when the present role began, and what earlier roles made in all. */
  base: number; gone: number;
  pos: Record<string, Pos>; orders: Order[]; closed: Closed[]; trades: TradeLine[]; real: number; ch: number; nid: number; cid: number; pn: number; ver: number;
  /** Steps: joined, present role began, last trade. n: trades made. win: own market orders of the last 5 minutes [step, lots]. */
  joined: number; since: number; last: number; n: number; /** trades made before the present role */ n0: number; /** until 0.35: own market orders of the last 5 minutes */ win?: [number, number][]; /** lots a large role may take at once, and when that was counted (in beats) */ fast?: [number, number]; /** option lots dealt at the shown price in the last minute [step, lots] */ easy?: [number, number][]; tool: Tools;
  /** The newest message for this player (a fill that failed, a margin call…). */
  note: { n: number; step: number; text: string; bad: boolean } | null;
  want?: Role; out?: 'left' | 'removed'; shut?: boolean;
  /** An admin of this competition (0.56.0): what the Master handed to him. */
  adm?: Control[];
  /** Advanced orders, the newest first: those at work and the last finished ones (0.37.0). */
  adv?: Adv[];
  /** The Master took the role back: open positions stay and can only be closed; then the Retail account starts with this capital. */
  wind?: { cap: number };
  /** What each of the last orders has traded in ₹: brokerage is counted once per order (0.41.0). */
  brk?: [number, number][];
  /** The device that sent the last request (it keeps the patches of new trades). */
  dev?: string;
}
export interface Ask { uid: string; name: string; lid: string; role: Role; at: number; /** was in the competition before: result in % */ was?: number }
/** full: how the Master reads it (with names of roles); text '' : only the Master reads it. */
export interface Feed { n: number; step: number; k: string; text: string; full?: string }
interface Plan { at: number; kind: 'vol' | 'ctl' | 'event' | 'cmd'; ctl?: Partial<Controls>; ev?: EventKind; dir?: Side | 0; cmd?: 'hunt' | 'program'; by: string; text: string }
export interface DayRec { k: number; date: string; prev: number; open: number; close: number; bars: string }
interface Today { k: number; date: string; prev: number; open: number; bars: number[][]; steps: string[]; /** order flow and the book of each minute (0.36.0) */ flow?: string[]; heat?: string[]; /** futures traded today: lots, and points × lots (0.42.0) */ fut?: [number, number] }
/** One line of the ranking. rank: inside the own group. Roles and capital of others stay hidden until the end (null; 0.36.0), then `rank` is the
 *  place among all players. place: among all. */
export interface Row { uid: string; name: string; role: Role | null; group: Group | null; ret: number; eq: number | null; cap: number | null; n: number; rank: number; place?: number; out?: string; /** an admin, while it runs (0.56.0) */ adm?: true }
export interface State {
  v: 1; conf: Conf; st: Status; clock: { at: number; speed: number; until: number | null; /** Real time was chosen in the middle of this market day: it goes on to its close on its own clock (0.48.0) */ own?: true }; E: EngineData; mins: Minutes; ivx: number;
  /** The option market (0.42.0). `om`: the one market maker from before, empty now. */
  opt?: OptData; om: { cash: number; pos: Record<string, { inst: Inst; q: number }> }; fees: number; cover: number; issued: number;
  accts: Record<string, Acct>; asks: Record<string, Ask>; days: DayRec[]; today: Today | null; cur: number[][]; feed: Feed[]; fn: number; plan: Plan[];
  results: Row[] | null; endedAt: number | null;
  /** Orders so far: who came first is served first. look: something new waits for a price, the next beat looks at it. */
  on?: number; look?: 0 | 1;
  /** The book of the minute in progress: the sum of n looks at it. */
  ht?: Heat & { n: number };
  /** Changes of the ranking by hand: trades, players who join, leave or change role. */
  bv: number;
  /** The last requests with their answers: the same request sent twice is done once. */
  rids: [string, Reply][];
}
export type Reply = { ok: true; msg?: string; id?: number } | { ok: false; msg: string };
/** What a screen already has: G steps of the market (−1: nothing yet; −2: it does not want the market), the account's version (−2: not
 *  wanted), the newest feed line, the ranking's version. */
export interface Cursor { G: number; ver: number; fn: number; bn: number; /** the newest closed trade the screen has */ cid?: number; /** order flow (0.36.0): the first minute the screen does not have yet, counted from the start; absent: it does not want any */ F?: number;
  /** 0.42.0. bk: the contract whose order book it shows ('FUT' or 'day|strike|type'); ch: the expiry whose traded lots it wants. */ bk?: string; ch?: number;
  /** 0.44.0: this screen can show other markets than NIFTY; 2 (0.46.0): and work out NIFTY's option prices since then; 3 (0.52.0): and the gap between bid and ask. */ mk?: 1 | 2 | 3 | 4 | 5;
  /** 0.67.0: this screen can put what it missed in its place. The days from there on come, instead of the word that it has to load everything again. */ join?: 1;
  /** 0.67.0: nobody is there yet: this look is for a screen that he may open next. It does not bring the market up to now, and it does not count as somebody who is here (keeper.ts). */ peek?: 1;
  /** The live server (0.49.0): only what moves with every beat. */ quick?: true }

const STEP_MS = 3000, BEAT_MS = STEP_MS / BEATS, no = (msg: string): Reply => ({ ok: false, msg });
const inr = (v: number) => (v < 0 ? '−' : '') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN'), r2 = (x: number) => Math.round(x * 100) / 100, r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const lotsWord = (n: number) => `${n.toLocaleString('en-IN')} lot${n === 1 ? '' : 's'}`, own = (uid: string) => '@' + uid;
const int = (v: unknown, a: number, b: number) => { const x = Math.floor(Number(v)); return Number.isFinite(x) && x >= a && x <= b ? x : null; };
const num = (v: unknown) => { const x = Number(v); return v !== null && v !== '' && Number.isFinite(x) ? x : null; };
const isRole = (r: unknown): r is Role => typeof r === 'string' && Object.prototype.hasOwnProperty.call(ROLES, r);

/** Before the first day: the last minutes of the history every player's chart shows ([open, high, low, close, lots, day]). */
export interface Setup { conf: Conf; before: number[][]; now: number }

/** An order that is taking lots now: a market order, or a limit order that still finds lots at its price or better. */
export const taking = (o: Order) => o.type === 'MKT' || !!o.hot;
const p2 = (v: number) => v.toFixed(2);

/* eslint-disable @typescript-eslint/no-explicit-any */
export class ArenaHost {
  s: State; E: ArenaEngine; P: Prices; O: OptionMarket;
  /** The market it is played in, and its roles with their limits in units. */
  W: World; private roles: Record<Role, RoleRule>;
  /** When somebody was last connected, by player; not saved: after a restart everybody is new. */
  seen: Record<string, number> = {};
  /** Requests so far (the server's own count) and where an account's older closed trades go. */
  seq = 0; spill: ((uid: string, old: Closed[]) => void) | null = null;
  private deal: { uid: string; id: number; f: number; val: number } | null = null;     // the market order being filled now

  constructor(saved: State) {
    this.s = JSON.parse(JSON.stringify(saved)) as State; this.W = worldOf(this.s.conf); this.roles = this.rules(); this.E = new ArenaEngine(this.s.E, this.W); this.P = new Prices(this.W, this.s.mins);
    this.P.ivx = this.s.ivx; this.P.at(this.E.d.step + (this.E.d.bt ? 1 : 0), this.E.d.last); this.P.tape = this.E.d;
    const P = this.P, w = { spot: () => P.last, iv: () => P.atm(), model: () => P.M, quote: (i: { type: 'CE' | 'PE'; K: number; exp: number }) => P.option(i), last: (i: { type: 'CE' | 'PE'; K: number; exp: number }) => P.traded(i).ltp, expiries: (m: number) => P.expiries(m) }, c = this.s.conf, first = !this.s.opt;
    this.O = new OptionMarket(this.s.opt ?? { seed: (c.seed ^ 0x9E3779B9) >>> 0, want: this.vol.opt }, w, c.lot); this.s.opt = this.O.d; if (first) this.newMarket();
    for (const A of Object.values(this.s.accts)) { this.modern(A); if (this.W.inr) for (const p of Object.values(A.pos)) owed(p, this.rates); }
  }
  /** Limits are written in lots, orders are counted in units. */
  private rules() { const { inr, parts } = this.W, c = this.s.conf, R = rolesOf(c.market, c.fx?.lot, c.gen); if (inr) return R; const u = (x: number | null) => (x == null ? null : Math.round(x * parts)); return Object.fromEntries(Object.entries(R).map(([k, r]) => [k, { ...r, maxLots: u(r.maxLots), burst: u(r.burst), pace: r.pace * parts }])) as Record<Role, RoleRule>; }
  /** ₹ crore a day that this market aims at. */
  get vol() { return this.s.conf.vol ?? this.usual; }
  /** … if the Master has not set another size. */
  private get usual() { return this.s.conf.gen ? TURNOVER : TURNOVER_1; }
  /** The size of the futures market against the normal one, from its ₹ crore and the price now. */
  private resize() { if (!this.W.inr) { this.E.d.z = sizeOf(this.s.conf.fx!.volume, this.W); return; } this.E.d.z = Math.max(0.1, Math.min(6, Math.round(this.vol.fut * 1e7 / (this.E.d.last * this.s.conf.lot) / BASE_LOTS * 1000) / 1000)); this.O.resize(this.vol.opt); }
  /** A competition that began before 0.42.0: what its option market maker held goes to the new option market, which starts in the middle of the day. */
  private newMarket() {
    const om = this.s.om, lot = this.s.conf.lot; this.resize(); if (!this.W.def.options) return; if (this.step % this.W.steps || this.E.d.bt) this.O.begin(this.P.k, (this.step % this.W.steps) * BEATS + this.E.d.bt);
    for (const p of Object.values(om.pos)) if (p.inst.type !== 'FUT') this.O.hand('om', p.inst, Math.sign(p.q) as Side, Math.abs(p.q) / lot, 0); this.O.d.cash.om += om.cash / lot * 20; this.s.om = { cash: 0, pos: {} };
  }
  /** Programs and icebergs from before 0.37.0 go on as advanced orders. */
  private modern(A: Acct) {
    type Old = { side: Side; lots: number; done: number; val: number; on: boolean; from: number; to: number; px: number; show: number }; const t = (A.tool ?? {}) as { prog?: Old; ice?: Old }; if (!t.prog && !t.ice) return;
    for (const r of this.E.ordersOf(own(A.uid))) if (r.tag === 'prog' || r.tag === 'ice') this.E.cancel(r.id);
    for (const [x, k] of [[t.prog, 'twap'], [t.ice, 'ice']] as const) if (x?.on) (A.adv ??= []).push({ id: A.nid++, k, side: x.side, lots: x.lots, done: x.done, val: x.val, st: 'on', why: '', t: this.P.stamp(), ...(k === 'ice' ? { px: x.px, show: x.show } : { from: x.from, to: x.to, v0: this.dayVol() }) });
    delete t.prog; delete t.ice;
  }
  static create(x: Setup): ArenaHost {
    const last = x.before.slice(-130), W = worldOf(x.conf), E = new ArenaEngine({ seed: x.conf.seed, price: x.conf.price0, caps: BOT_CAPITAL, lot: W.inr ? x.conf.lot : 65, before: last, ...(W.inr ? {} : { z: sizeOf(x.conf.fx!.volume, W) }) }, W).dump();
    const h = new ArenaHost({ v: 1, conf: x.conf, st: 'lobby', clock: { at: x.now, speed: 1, until: null }, E, mins: W.prices ? { c: [], d: [], v: [], x: newVol(x.conf.price0, W.prices) } : { c: last.map(b => b[3]), d: last.map(b => b[5]), v: last.map(() => null) }, ivx: 0, om: { cash: 0, pos: {} }, fees: 0, cover: 0, issued: 0,
      accts: {}, asks: {}, days: [], today: null, cur: [], feed: [], fn: 0, plan: [], results: null, endedAt: null, bv: 1, rids: [] });
    h.say('comp', `${x.conf.name} was created.`); return h;
  }
  dump(): State { return JSON.parse(JSON.stringify({ ...this.s, E: this.E.dump(), ivx: this.P.ivx })) as State; }

  // ================================================================ time
  get step() { return this.E.d.step; }
  /** The day that is running or comes next, its steps, and the steps of it that are over. */
  private get dayNo() { return Math.floor(this.step / this.W.steps); }
  private get daySteps() { return this.W.len(this.dayNo) * SPC; }
  private get inDay() { return this.step % this.W.steps; }
  /** 'real': Real time. 'own': Forward time. 'then': Forward time to the close of this market day, then Real time. */
  get time() { return this.real ? 'real' as const : this.s.clock.own ? 'then' as const : 'own' as const; }
  /** It opens and closes with the real market. */
  get real() { return this.s.conf.hours === 'real' && !this.s.clock.own; }
  /** The market follows the real one from its next opening after t on. A session that is running already is left out: what of it is over would have to be traded in one moment, and players hold positions. */
  private waitReal(t: number) { const c = this.s.clock, d = this.W.def; let x = sessionAt(d, t); if (x.open <= t) x = sessionAt(d, x.close); c.until = x.open; c.speed = 1; delete c.own; return x; }
  /** Milliseconds that the market goes on without anybody, after the first quarter of an hour. */
  get alone() { const s = this.s; return s.conf.alone ? ALONE * (this.W.DAY * 60_000 / s.clock.speed + s.conf.breakMs) : 0; }
  /** Trading is possible now. */
  get open() { return this.s.st === 'live' && this.s.clock.until == null && (this.inDay !== 0 || this.E.d.bt > 0); }
  /** Runs the market up to now (a day at most 7,500 steps; at most `max` steps in one call). Returns the steps run. */
  tick(now: number, max = 20_000): number { return this.run(now, max * BEATS); }
  /** The same, counted in beats. */
  private run(now: number, most: number): number {
    const s = this.s, c = s.clock, from = this.step; let n = 0;
    while (s.st === 'live' && n < most) {
      if (c.until != null) { if (now < c.until) break; c.at = c.until; c.until = null; }
      const per = BEAT_MS / c.speed, due = Math.floor((now - c.at) / per + 1e-6); if (due <= 0) break;
      const left = (this.daySteps - this.inDay) * BEATS - this.E.d.bt, go = Math.min(due, left, most - n);
      for (let i = 0; i < go; i++) this.one();
      n += go; c.at += go * per;
      if (go === left) { this.closeDay(c.at); if ((s.st as Status) !== 'live') break; if (s.conf.hours === 'real') this.waitReal(c.at); else c.until = c.at + s.conf.breakMs; } else if (go === due) break;
    }
    return this.step - from;
  }
  /** Steps that its clock has gone on and that are not worked out yet: a market on Google moves only while somebody looks at it (0.67.0). */
  private late(now: number): number { const c = this.s.clock, from = c.until ?? c.at; return this.s.st === 'live' && now > from ? Math.floor((now - from) * c.speed / STEP_MS) : 0; }
  /** The moment of the market, in beats: every request belongs to one. */
  get beat() { return this.step * BEATS + this.E.d.bt; }
  /** A request of the list that this copy of the market does not have yet, once more (keeper.ts: back): at the moment at which it was done then, however far from the copy that is. Until 0.67.0 a copy that was more
   *  than 20,000 steps older (a market that had just caught up with many days) did not get there, and an order was refused that had been filled: it was gone. */
  redo(w: Who, m: any, now: number, beat: number): Reply { for (let b = -1; this.beat < beat && this.beat !== b;) { b = this.beat; this.run(now, beat - b); } return this.req(w, m, now, true); }
  /** Nobody has been connected since `from`: the market waited until `to` (called by the server before the first request afterwards). */
  waited(from: number, to: number) {
    const c = this.s.clock; if (this.s.st !== 'live' || to <= from || this.real) return;      // the real market does not wait for anybody
    this.tick(from); if (c.until != null) c.until += to - from; else c.at += to - from;
    const min = Math.round((to - from) / 60_000); this.say('comp', `The market waited ${min >= 120 ? Math.round(min / 60) + ' hours' : min + ' minutes'}: nobody was connected.`);
  }
  /** What the players' orders and tools do in every beat: before the bots, and right after the market makers have set their prices. */
  private hooks = {
    start: () => { if (this.E.d.bt === 0 && this.inDay === 0) this.openDay(); this.tools(); this.work(); this.settle(); },
    quote: () => { this.quotes(); this.settle(); }
  };
  /** One beat: 0.2 seconds of market. */
  private one() {
    const s = this.s, E = this.E, P = this.P, at = this.step;
    if (E.d.bt === 0) {
      if (at > 0 && at % SPC === 0) P.push(E.d.cs[E.d.cs.length - 1][3], Math.floor((at - 1) / this.W.steps), E.d.ctl.vol);      // the minute before this one is finished
      P.at(at + 1, E.d.last);
      if (s.plan.length) for (const p of s.plan.filter(x => at >= x.at)) { s.plan = s.plan.filter(x => x !== p); this.happen(p); }
    }
    const rec = E.beat(this.hooks), end = !!rec && this.inDay === 0;
    this.settle(); P.last = E.d.last; if (this.W.def.options) this.O.run(1, 1);
    if (rec) { const F = s.today!.fut ?? (s.today!.fut = [0, 0]); F[0] += rec.v; F[1] += rec.val; s.cur.push([rec.last, rec.hi, rec.lo, rec.v]); if (this.step % 5 === 0) this.lookAtBook(); if (this.step % SPC === 0) this.minuteDone(); }
    if (E.events.length) this.events();
    this.after(!!rec, end); P.last = E.d.last;
  }
  private openDay() {
    const s = this.s, d = this.E.d; this.P.last = d.last;
    s.today = { k: this.P.k, date: this.P.date(this.P.k), prev: d.prevClose, open: d.open, bars: [], steps: [], fut: [0, 0] }; s.cur = []; this.resize(); if (this.W.def.options) this.O.begin(this.P.k);
    for (const A of Object.values(s.accts)) for (const o of A.orders.slice()) if (o.inst.type === 'FUT' && o.type === 'LMT' && !o.off) this.rest(A, o);
  }
  /** Four times a minute: what stands in the book around the price. The heatmap shows the average of the minute. */
  private lookAtBook() {
    const s = this.s, n = 2 * HEAT_REACH + 1, h = s.ht ?? (s.ht = { lo: this.E.d.last - HEAT_REACH, q: new Array(n).fill(0), n: 0 }), q = this.E.bookAt(h.lo, n); for (let i = 0; i < n; i++) h.q[i] += q[i]; h.n++;
  }
  /** The heatmap's smallest difference, in units: 1 in NIFTY; in a market where thousands stand at a price a part of what is usual there. */
  private get heatStep() { return this.W.inr ? 1 : Math.max(1, Math.ceil(this.E.d.z / 6)); }
  private flowDone(T: Today) {
    const s = this.s, h = s.ht, F = T.flow ?? (T.flow = []), H = T.heat ?? (T.heat = []), at = T.bars.length - 1; while (F.length < at) { F.push(''); H.push(''); }
    F[at] = this.E.d.fpo; H[at] = h && h.n ? packHeat({ lo: h.lo, q: h.q.map(x => x / h.n) }, this.heatStep) : ''; delete s.ht; if (at >= FLOW_MINUTES) F[at - FLOW_MINUTES] = H[at - FLOW_MINUTES] = '';
  }
  private minuteDone() {
    const s = this.s, T = s.today!, o = T.bars.length ? T.bars[T.bars.length - 1][3] : T.open, c = s.cur;
    T.steps.push(encodeSteps(o, { last: c.map(x => x[0]), hi: c.map(x => x[1]), lo: c.map(x => x[2]), v: c.map(x => x[3]) }));
    if (T.steps.length > 150) T.steps[T.steps.length - 151] = '';                          // older than 2.5 hours: the minute's candle is enough
    T.bars.push([o, Math.max(o, ...c.map(x => x[1])), Math.min(o, ...c.map(x => x[2])), c[c.length - 1][0], c.reduce((a, x) => a + x[3], 0)]); s.cur = []; this.flowDone(T);
  }
  private closeDay(now: number) {
    const s = this.s, T = s.today!; const b = T.bars;
    s.days.push({ k: T.k, date: T.date, prev: T.prev, open: T.open, close: b[b.length - 1][3], bars: encodeSteps(T.open, { last: b.map(x => x[3]), hi: b.map(x => x[1]), lo: b.map(x => x[2]), v: b.map(x => x[4]) }) });
    s.cur = []; for (const A of this.live()) { for (const o of A.orders.slice()) if (taking(o)) this.end(A, o, 'The market closed.'); for (const x of A.adv ?? []) if (going(x) && (x.k === 'twap' || x.k === 'vwap')) this.halt(A, x, 'The market closed.'); }
    this.say('close', `Market closed: day ${T.k + 1} ended at ${fmt(b[b.length - 1][3])}.`); const gone = (this.W.DAY - this.W.len(T.k)) * SPC; if (gone > 0) for (const A of Object.values(s.accts)) { A.last += gone; A.since += gone; }      // hours that a short day does not have are not idle time
    if (s.conf.days > 0 && T.k + 1 >= s.conf.days) this.finish(now, `${s.conf.name} is over after ${s.conf.days} market day${s.conf.days === 1 ? '' : 's'}.`);
  }
  private say(k: string, text: string, full?: string) { const s = this.s; s.feed.push({ n: ++s.fn, step: this.E ? this.step : 0, k, text, ...(full ? { full } : {}) }); if (s.feed.length > 120) s.feed.splice(0, s.feed.length - 120); }
  private events() { for (const e of this.E.events) if (PUBLIC.has(e.k)) this.say(e.k, e.msg + (/[.!]$/.test(e.msg) ? '' : '.')); this.E.events = []; }

  // ================================================================ accounts
  private get rates() { return this.s.conf.rates ?? NSE_RATES; }
  private live() { return Object.values(this.s.accts).filter(A => !A.out); }
  private quoteOf(i: Inst) {
    if (i.type === 'FUT') { const L = this.E.d.last; return { mid: L, ltp: L, bid: this.E.bestBid() ?? L - 1, ask: this.E.bestAsk() ?? L + 1, delta: 1 }; }
    const q = this.P.traded(i); return { mid: q.mid, ltp: q.ltp, bid: q.bid, ask: q.ask, delta: q.delta ?? 0 };
  }
  /** Cash, equity and what is still free. free: cash, or less while futures or sold options need margin. need: that margin.
   *  `add` asks the same with one more trade in the account. */
  money(A: Acct, add?: { inst: Inst; q: number; px: number }) {
    const { margin, pv } = this.W; if (margin != null) {      // a market with a fixed margin (0.44.0): a part of the value of what is open; free is what equity has beyond it
      const p = A.pos.FUT, L = this.E.d.last, q = (p?.q ?? 0) + (add?.q ?? 0), cash = A.cap + A.real - A.ch - A.base, equity = cash + ((p ? (L - p.avg) * p.q : 0) + (add ? (L - add.px) * add.q : 0)) * pv, need = Math.abs(q) * L * pv * margin; return { cash, equity, free: equity - need, need };
    }
    const S = this.E.d.last, items = Object.values(A.pos).filter(p => p.q).map(p => ({ inst: p.inst, q: p.q, cost: p.avg * p.q }));
    if (add) { const m = items.find(x => keyOf(x.inst) === keyOf(add.inst)); if (m) { m.q += add.q; m.cost += add.px * add.q; } else items.push({ inst: add.inst, q: add.q, cost: add.px * add.q }); }
    let cash = A.cap + A.real - A.ch - A.base, open = 0, risky = false, notional = 0;
    for (const x of items) {
      if (x.inst.type === 'FUT') { open += S * x.q - x.cost; if (x.q) risky = true; notional += Math.abs(x.q); }
      else { cash -= x.cost; open += this.quoteOf(x.inst).ltp * x.q; if (x.q < 0) { risky = true; notional += -x.q; } }
    }
    const equity = cash + open; let free = cash, need = 0;
    if (risky) {
      let worst = Infinity;
      for (const mv of SCAN) { const at = S * (1 + mv); let v = cash; for (const x of items) v += x.inst.type === 'FUT' ? at * x.q - x.cost : x.q ? this.P.value(x.inst, at) * x.q : 0; worst = Math.min(worst, v); }
      worst -= EXPOSURE * S * notional; need = equity - worst; free = Math.min(cash, worst);
    }
    return { cash, equity, free, need };
  }
  /** Why a trade is not possible with this account's money; null: it is. A trade that only closes is always possible. */
  private poor(A: Acct, inst: Inst, side: Side, qty: number, px: number): string | null {
    const had = A.pos[keyOf(inst)]?.q ?? 0; if (had && Math.sign(had) === -side && qty <= Math.abs(had)) return null;
    const m = this.money(A, { inst, q: side * qty, px }), now = this.money(A); if (m.free >= 0) return null;
    if (this.W.margin != null) return `Not enough margin: this order needs about ${inr(now.free - m.free)}, free ${inr(Math.max(0, now.free))}.`;
    const need = Math.max(0, now.free - m.free);
    return `Not enough ${side > 0 && inst.type !== 'FUT' ? 'balance' : 'margin'}: this order needs about ${inr(need)}, available ${inr(Math.max(0, now.free))}.`;
  }
  private lotsHeld(A: Acct) { let fut = 0, opt = 0; for (const p of Object.values(A.pos)) if (p.q) { if (p.inst.type === 'FUT') fut = p.q / this.s.conf.lot; else opt += Math.abs(p.q) / this.s.conf.lot; } return { fut, opt }; }
  /** Position limits of the role. */
  private tooMany(A: Acct, inst: Inst, side: Side, lots: number): string | null {
    const R = this.roles[A.role], h = this.lotsHeld(A), had = (A.pos[keyOf(inst)]?.q ?? 0) / this.s.conf.lot;
    if (inst.type === 'FUT') { const to = Math.abs(h.fut + side * lots); return R.maxLots != null && to > R.maxLots && to > Math.abs(h.fut) ? `A ${R.name} can hold at most ${this.W.lots(R.maxLots)}${this.W.inr ? ' of futures' : ''} (you hold ${this.W.inr ? h.fut : this.W.n(h.fut)}).` : null; }
    const max = R.maxLots == null ? RETAIL_OPTION_LOTS : R.maxLots * 2, to = h.opt - Math.abs(had) + Math.abs(had + side * lots);
    return to > max && to > h.opt ? `A ${R.name} can hold at most ${lotsWord(max)} of options (you hold ${h.opt}).` : null;
  }
  /** Lots of futures entries on one side that wait for their price. */
  private waiting(A: Acct, side: Side) {
    let n = 0; for (const o of A.orders) if (!o.exit && !o.off && o.inst.type === 'FUT' && o.side === side) n += o.lots;
    for (const x of A.adv ?? []) if (x.st === 'on' && !x.exit && x.k !== 'lad' && x.side === side) n += x.lots - x.done; return n;      // a ladder's orders are among the orders
  }
  /** All that this player still wants to buy (or sell) in futures has to fit his money and his role's limit together. */
  private room(A: Acct, side: Side): string | null { const n = this.waiting(A, side), F: Inst = { type: 'FUT' }; return n ? this.poor(A, F, side, n * this.s.conf.lot, this.E.d.last) ?? this.tooMany(A, F, side, n) : null; }
  /** Futures lots this player may take from the book at this moment (null: no limit). More comes with every second, so an order is never
   *  refused for its size: it only fills more slowly. */
  takeLeft(A: Acct): number | null {
    const R = this.roles[A.role]; if (R.burst == null) return null;
    return Math.max(0, Math.floor(this.speed(A, R.burst, R.pace)[0]));
  }
  private speed(A: Acct, burst: number, pace: number): [number, number] { const now = this.step * BEATS + this.E.d.bt, f = A.fast ?? [burst, now]; return [Math.min(burst, f[0] + (now - f[1]) * pace * BEAT_MS / 1000), now]; }
  private took(A: Acct, lots: number) { if (!(lots > 0)) return; const R = this.roles[A.role]; if (R.burst != null) { A.fast = this.speed(A, R.burst, R.pace); A.fast[0] -= lots; } }
  /** The time of the market to the second. */
  private clock() { const s = this.inDay * 3 + Math.floor(this.E.d.bt / 5); return this.P.clock(Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0'); }
  private tell(A: Acct, text: string, bad = true) { A.note = { n: (A.note?.n ?? 0) + 1, step: this.step, text, bad }; A.ver++; }

  /** One fill goes into the account: position, average, realised result, charges, closed trade. */
  private book(A: Acct, inst: Inst, side: Side, qty: number, px: number, why: string, tool = false, oid?: number) {
    const k = keyOf(inst), P = this.P, S = this.E.d.last, lot = this.s.conf.lot, p = A.pos[k] || (A.pos[k] = { inst, q: 0, avg: 0, real: 0, n: 0, t0: '', why0: '', s0: S, g0: 0, sAvg: S }), q = p.q, stamp = P.stamp(), now = this.W.inr ? undefined : P.utc();
    const start = () => { p.n = ++A.pn; if (now != null) p.at0 = now; p.t0 = stamp; p.why0 = why; p.s0 = S; p.g0 = P.cursor(); p.sAvg = S; };
    // 0.41.0: charges when an order fills, brokerage once per order; quotes of the market maker pay none
    const val = px * qty, seen = oid == null ? undefined : (A.brk ??= []).find(x => x[0] === oid), was = seen?.[1] ?? 0; if (seen) seen[1] += val; else if (oid != null) { A.brk!.push([oid, val]); if (A.brk!.length > 60) A.brk!.shift(); }
    const { pv, fee } = this.W, fees = !this.roles[A.role].charges && why === 'Quotes' ? noFees() : fee != null ? [fee * qty, 0, 0, 0, 0, 0] as Fees : fillFees(inst.type, side, val, was, this.rates), part = (n: number) => fees.map(x => x * n / qty) as Fees, pay = (f: Fees) => { const c = r4(sumFees(f)); A.ch += c; this.s.fees += c; };
    if (q === 0 || Math.sign(q) === side) { p.fee = addFees(p.fee ?? noFees(), fees); pay(fees); if (q === 0) start(); else p.sAvg = (p.sAvg * Math.abs(q) + S * qty) / (Math.abs(q) + qty); p.avg = (p.avg * Math.abs(q) + px * qty) / (Math.abs(q) + qty); }
    else {
      const cl = Math.min(qty, Math.abs(q)), dir = Math.sign(q), gross = (px - p.avg) * cl * dir * pv, c = closeFees(p, cl, part(cl)), all = c.all.map(r4), ch = r2(sumFees(all)); p.real += gross; A.real += gross; pay(c.now);
      const same = oid != null ? A.closed.slice(0, 12).find(c => c.oid === oid && c.pn === p.n) : undefined, c0 = same ?? A.closed[0];
      if (same || (tool && oid == null && c0 && c0.exitWhy === why && c0.dir === dir && keyOf(c0.inst) === k && c0.closedAt.slice(0, 6) === stamp.slice(0, 6))) {      // the fills of one order are one line, and so are a tool's many small fills of a day
        const n = c0.qty + cl; c0.entry = r2((c0.entry * c0.qty + p.avg * cl) / n); c0.exit = r2((c0.exit * c0.qty + px * cl) / n); c0.qty = n; c0.lots = n / lot; c0.gross = r2(c0.gross + gross); if (c0.fees) { c0.fees = addFees(c0.fees, all).map(r4); c0.charges = r2(sumFees(c0.fees)); } else c0.charges = r2(c0.charges + ch); c0.pts = r2(c0.gross / n / pv); c0.closedAt = stamp; if (now != null) c0.at1 = now; c0.spotOut = S; c0.u = A.ver + 1;
      } else {
        A.closed.unshift({ ...(oid != null ? { oid } : {}), u: A.ver + 1, id: A.cid++, name: P.name(inst), inst, dir, qty: cl, lots: cl / lot, entry: r2(p.avg), exit: r2(px), pts: r2((px - p.avg) * dir), gross: r2(gross), charges: ch, fees: all, openedAt: p.t0, closedAt: stamp, entryWhy: p.why0, exitWhy: why, spotIn: p.s0, spotOut: S, pn: p.n, ...(now != null ? { at0: p.at0, at1: now } : {}) });
        if (this.spill && A.closed.length > 60) this.spill(A.uid, A.closed.splice(40)); else if (A.closed.length > 1000) A.closed.pop();
      }
      if (qty > Math.abs(q)) { p.fee = part(qty - cl); delete p.due; pay(p.fee as Fees); p.avg = px; start(); }
    }
    p.q += side * qty; A.ver++; A.n++; A.last = this.step; if (!tool) this.s.bv++;
    const mine = oid != null ? A.trades.slice(0, 20).find(x => x.oid === oid) : undefined, t0 = mine ?? A.trades[0];
    if (mine || (tool && oid == null && t0 && t0.why === why && t0.side === side && t0.t === stamp)) {
      t0.px = r2((t0.px * t0.qty + px * qty) / (t0.qty + qty)); t0.qty += qty; if (t0.ch != null) t0.ch = r4(t0.ch + sumFees(fees)); const f = mine?.fills, l = f?.[f.length - 1];
      if (f && l) { if (l[0] === this.clock() || f.length > 39) { l[2] = r2((l[2] * l[1] + px * qty) / (l[1] + qty)); l[1] += qty; } else f.push([this.clock(), qty, r2(px)]); }
    } else { A.trades.unshift({ ...(now != null ? { at: now } : {}), t: stamp, name: P.name(inst), side, qty, px: r2(px), why, ch: r4(sumFees(fees)), ...(oid != null ? { oid, fills: [[this.clock(), qty, r2(px)]] } : {}) }); if (A.trades.length > 100) A.trades.pop(); }
    if (p.q === 0) delete A.pos[k];
    if (A.orders.some(o => o.exit) || A.adv?.some(x => x.exit && going(x))) this.trim(A, k); this.tidy(A);
  }
  /** Takes option lots from the contract's book: the best price and the few behind it, up to the order's own price. Gives the lots and their average price. */
  private optionFill(A: Acct, inst: Extract<Inst, { K: number }>, side: Side, lots: number, why: string, limit?: number, oid?: number, levels = OPTION_RANGE) {
    const r = this.O.take(own(A.uid), inst, side, lots, levels, limit); if (r.f) this.book(A, inst, side, r.f * this.s.conf.lot, r.val / r.f, why, false, oid); return { f: r.f, px: r.f ? r.val / r.f : 0 };
  }
  /** Takes lots from the futures book, booked as one fill at their average price: up to the price `lim`, or (a forced close) within `band`. */
  private futuresFill(A: Acct, side: Side, lots: number, why: string, x: { lim?: number; band?: number; oid?: number; /** so many of the lots only make a position smaller */ out?: number }) {
    const id = x.oid ?? A.nid++; this.deal = { uid: A.uid, id, f: 0, val: 0 }; if (x.lim != null) this.E.sweep(own(A.uid), side, lots, x.lim, id); else this.E.market(own(A.uid), side, lots, id, '', x.band); this.settle(); const d = this.deal; this.deal = null;
    if (d.f) { this.took(A, Math.max(0, d.f - (x.out ?? 0))); this.book(A, { type: 'FUT' }, side, d.f * this.s.conf.lot, d.val / d.f, why, false, id); this.settle(); }
    return { f: d.f, px: d.f ? d.val / d.f : 0 };
  }

  // ---------------------------------------------------------------- orders that fill until they are done
  /** Every beat: orders that still take lots go on, in the order they were sent, whoever sent them. */
  private work() {
    let W: [Acct, Order][] | null = null; for (const A of Object.values(this.s.accts)) if (!A.out && A.orders.length) for (const o of A.orders) if (taking(o) && !o.off) (W ??= []).push([A, o]); if (!W) return;
    W.sort((a, b) => a[1].at! - b[1].at!); for (const [A, o] of W) if (A.orders.includes(o)) this.fillUp(A, o);
  }
  /** Puts an order to work: from now on it takes what it gets, beat after beat. */
  private go(A: Acct, o: Order) { this.s.on = (this.s.on ?? 0) + 1; Object.assign(o, { at: this.s.on, all: o.lots, done: 0, val: 0 }); if (!A.orders.includes(o)) A.orders.push(o); A.ver++; this.fillUp(A, o); }
  /** One bite: the best price of the other side and the few points behind it (or up to the order's own price), as fast as the role allows;
   *  getting out of a position is never slowed down.
   *  Nothing there: it waits. */
  private fillUp(A: Acct, o: Order) {
    const E = this.E, lot = this.s.conf.lot, k = keyOf(o.inst), fut = o.inst.type === 'FUT', why = o.exit ? o.why! : o.src || (o.type === 'LMT' ? 'Limit' : 'Market');
    if (o.exit) { const h = A.pos[k]?.q ?? 0, most = Math.sign(h) === -o.side ? Math.abs(h) / lot : 0; if (o.lots > most) { o.lots = most; o.qty = most * lot; } if (o.lots <= 0) { this.end(A, o); return; } }
    const q = this.quoteOf(o.inst), d = fut ? 1 : Math.max(0.02, Math.abs(q.delta)), way = (fut ? o.side : Math.sign(q.delta || 1) * o.side) as Side, R = this.s.conf.range ?? RANGE, best = way > 0 ? E.bestAsk() : E.bestBid(), far = fut && o.type === 'LMT' ? Math.round(o.px!) : (best ?? E.d.last) + way * (R - 1), lim = fut && o.worst != null ? (way > 0 ? Math.min(far, o.worst) : Math.max(far, o.worst)) : far, own1 = o.type === 'LMT' ? o.px : o.worst;
    if (!fut && own1 != null && (o.side > 0 ? q.ask > own1 : q.bid < own1)) return;
    const h = A.pos[k]?.q ?? 0, out = Math.sign(h) === -o.side ? Math.abs(h) / lot : 0, fast = this.takeLeft(A);
    let n = Math.min(o.lots, o.inst.type === 'FUT' ? E.lotsTo(way, lim) : this.O.lotsTo(o.inst, o.side, OPTION_RANGE, own1)); if (fast != null) n = Math.min(n, out + Math.floor(fast / d));
    if (n >= 1 && !o.exit) { const at = fut ? E.estimate(o.side, n) ?? q.ltp : o.side > 0 ? q.ask : q.bid, bad = this.poor(A, o.inst, o.side, n * lot, at) ?? this.tooMany(A, o.inst, o.side, n); if (bad) { this.end(A, o, bad); return; } }
    if (n >= 1) {
      const had = o.lots; let f = n, px: number; if (fut) { const r = this.futuresFill(A, o.side, n, why, { lim, oid: o.id, out }); f = r.f; px = r.px; } else { const r = this.optionFill(A, o.inst as Extract<Inst, { K: number }>, o.side, n, why, own1, o.id); f = r.f; px = r.px; this.took(A, Math.max(0, f - out) * d); }
      if (f) { o.lots = Math.min(had - f, o.exit ? Math.abs(A.pos[k]?.q ?? 0) / lot : had); o.qty = o.lots * lot;      // booking an exit has already made it smaller with the position: counted once
        o.done = (o.done ?? 0) + f; o.val = (o.val ?? 0) + f * px; if (o.adv) this.rung(A, o.adv, f, px); A.ver++; if (!o.exit) this.exits(A, o, f); }
    }
    if (o.lots <= 0) this.end(A, o, undefined, true); else if (fut && o.hot && !E.lotsTo(o.side, lim)) { delete o.hot; this.rest(A, o); this.settle(); }      // nobody is left at its price or better: now it waits in the book like any other
    if (o.adv) this.recount(A);      // 0.52.0: a ladder counts what it got at once, and is over with its last order
  }
  /** An order that took lots is over: full, or stopped (then `why` says for what reason, and the rest is cancelled). */
  private end(A: Acct, o: Order, why?: string, full = false) {
    const some = full || A.orders.includes(o), all = o.all ?? o.lots, done = o.done ?? 0; A.orders = A.orders.filter(x => x !== o); A.ver++; if (!some) return;
    const what = `${sideWord(o.side)} ${this.P.name(o.inst)}`, avg = done ? ` at ${p2(o.val! / done)} on average` : '';
    if (why) this.tell(A, `${what}: ${done ? `${this.W.n(done)} of ${this.W.lots(all)} filled${avg}. The rest was cancelled` : 'the order was cancelled'}. ${why}`); else if (o.at! <= this.mark && o.lots <= 0 && done) this.tell(A, `${what}: all ${this.W.lots(done)} filled${avg}.`, false);
    if (o.adv) this.recount(A);
  }
  /** While a request is answered: the orders up to this number were there before it. How a new one ended stands in the answer, not in a message. */
  private mark = Infinity;

  // ---------------------------------------------------------------- the book tells what was filled
  private settle() {
    const E = this.E, lot = this.s.conf.lot;
    while (E.fills.length) {
      const f: Fill = E.fills.shift()!, A = this.s.accts[f.o.slice(1)]; if (!A) continue;
      if (f.tag) { if (f.f) this.toolFill(A, f); continue; }
      if (this.deal && f.taker && this.deal.uid === A.uid && this.deal.id === f.ref) { this.deal.f += f.f; this.deal.val += f.f * f.px; continue; }
      if (f.taker && f.f) this.took(A, f.f);
      const o = A.orders.find(x => x.id === f.ref); if (!o) { if (f.f) this.book(A, { type: 'FUT' }, f.s, f.f * lot, f.px, 'Limit', false, f.ref); continue; }      // two of a player's orders were hit in one sweep and the first fill made the second unnecessary: it happened all the same
      if (!f.f) { A.orders = A.orders.filter(x => x !== o); if (o.adv) this.recount(A); this.tell(A, `${sideWord(o.side)} order at ${fmt(o.px!)} was cancelled: it would have traded with your own order.`); continue; }
      o.all ??= o.lots; o.lots -= f.f; o.qty -= f.f * lot; o.done = (o.done ?? 0) + f.f; o.val = (o.val ?? 0) + f.f * f.px; if (o.lots <= 0) A.orders = A.orders.filter(x => x !== o); if (o.adv) this.rung(A, o.adv, f.f, f.px);
      if (o.exit) this.less(A, o, f.f);
      this.book(A, o.inst, f.s, f.f * lot, f.px, o.exit ? o.why! : o.src || 'Limit', false, o.id); if (!o.exit) this.exits(A, o, f.f);
    }
  }
  /** A resting futures order of the account goes into the book. */
  private rest(A: Acct, o: Order) { this.E.limit(own(A.uid), o.side, o.px!, o.lots, { ref: o.id }); }
  /** The book keeps exactly the futures orders the account has. */
  private tidy(A: Acct) {
    const have = new Map(A.orders.filter(o => o.inst.type === 'FUT' && o.type === 'LMT' && !o.hot && !o.off).map(o => [o.id, o.lots]));
    for (const r of this.E.ordersOf(own(A.uid))) if (r.tag?.[0] === 'a') { const x = A.adv?.find(y => 'a' + y.id === r.tag), left = x?.st === 'on' ? x.lots - x.done : 0; if (left <= 0) this.E.cancel(r.id); else if (r.q > left) r.q = left; } else if (!r.tag) { const n = have.get(r.ref ?? -1) ?? 0; if (n <= 0) this.E.cancel(r.id); else { if (n < r.q) r.q = n; have.set(r.ref!, n - r.q); } }
  }
  /** Targets and stops never cover more than the position (after a part of it was closed by hand): the newest entries keep theirs. */
  private trim(A: Acct, k: string) {
    const lot = this.s.conf.lot, p = A.pos[k], max = p ? Math.abs(p.q) / lot : 0, side = p ? -Math.sign(p.q) : 0; let free = max;
    if (k === 'FUT') for (const x of A.adv ?? []) if (x.exit && going(x) && x.k !== 'lad') { const left = x.lots - x.done, n = x.side === side ? Math.min(left, free) : 0; free -= n; if (n < left) { x.lots = x.done + n; A.ver++; if (!n) { x.st = x.done ? 'done' : 'off'; x.why = 'The position is closed.'; } } }
    for (const f of [(o: Order) => o.type === 'MKT', (o: Order) => o.type === 'LMT', (o: Order) => o.type === 'SL', (o: Order) => o.type === 'ULX' && /target/i.test(o.why ?? ''), (o: Order) => o.type === 'ULX' && !/target/i.test(o.why ?? '')]) {
      const L = A.orders.filter(x => x.exit && keyOf(x.inst) === k && f(x)).reverse(); let left = L[0]?.type === 'LMT' ? free : max;      // the orders of a ladder keep their lots, a single target covers the rest
      for (const o of [...L.filter(x => x.adv), ...L.filter(x => !x.adv)]) { const n = o.side === side ? Math.min(o.lots, left) : 0; if (n !== o.lots) { o.lots = n; o.qty = n * lot; } left -= n; }
    }
    if (A.orders.some(o => o.exit && o.lots <= 0)) A.orders = A.orders.filter(o => !(o.exit && o.lots <= 0)); this.recount(A);
  }
  /** Target and stop of a filled entry: one of each for the whole position (0.35.0), the newest order's count. Its later parts, and orders
   *  without a target or stop, only make the ones that are there larger. */
  private exits(A: Acct, o: Order, lots: number) {
    const k = keyOf(o.inst), held = A.pos[k]; if (!held || !(lots > 0) || Math.sign(held.q) !== o.side) return;      // an order that only closed a position needs no target or stop
    const b = o.set ? null : bracketOf(o); if (b && o.from != null && o.done) { const by = Math.round(o.val! / o.done - o.from); if (b.tp) b.tp.v += by; if (b.sl) b.sl.v += by; } if (b) { o.set = 1; this.put(A, k, b); } else this.grow(A, k);
  }
  /** Puts the target and the stop of a position where `e` says, for all of it; what `e` does not name stays. */
  private put(A: Acct, k: string, e: ExitChange) {
    const p = A.pos[k], lot = this.s.conf.lot, fut = p.inst.type === 'FUT', side = -Math.sign(p.q) as Side, lots = Math.abs(p.q) / lot, up = gainsUp(p.inst.type, p.q), grp = 'p' + p.n;
    A.orders = A.orders.filter(o => !(o.exit && !o.adv && !taking(o) && keyOf(o.inst) === k && (isTarget(o) ? e.tp : e.sl) !== undefined)); this.tidy(A);
    const add = (x: Partial<Order> & { type: Order['type']; why: string }) => { const n: Order = { id: A.nid++, inst: p.inst, side, qty: lots * lot, lots, exit: true, grp, t: this.P.stamp(), ...x }; A.orders.push(n); if (fut && n.type === 'LMT') this.rest(A, n); };
    if (e.sl) add(e.sl.prem || fut ? { type: 'SL', trig: fut ? Math.round(e.sl.v) : r2(e.sl.v), why: 'Stop-loss hit' } : { type: 'ULX', lvl: r2(e.sl.v), dir: up ? -1 : 1, why: 'Nifty stop level hit' });
    if (e.tp) add(e.tp.prem || fut ? { type: 'LMT', px: fut ? Math.round(e.tp.v) : r2(e.tp.v), why: 'Target hit' } : { type: 'ULX', lvl: r2(e.tp.v), dir: up ? 1 : -1, why: 'Nifty target level hit' });
    const mine = A.orders.filter(o => o.exit && !o.adv && !taking(o) && keyOf(o.inst) === k); if (mine.length === 2 && isTarget(mine[0]) !== isTarget(mine[1])) for (const o of mine) o.grp = grp;      // one pair: when one is hit the other one goes
    this.s.look = 1; this.trim(A, k); this.tidy(A); A.ver++; this.settle();
  }
  /** Exits cover all of a position that became larger (trim() makes them smaller with it). */
  private grow(A: Acct, k: string) {
    const lot = this.s.conf.lot, want = Math.abs(A.pos[k].q) / lot;
    for (const tp of [true, false]) {
      const L = A.orders.filter(o => o.exit && !o.adv && !taking(o) && keyOf(o.inst) === k && isTarget(o) === tp), more = want - (tp ? this.advOut(A, k) : 0) - L.reduce((n, o) => n + o.lots, 0); if (!L.length || more <= 0) continue;
      const o = L[L.length - 1]; o.lots += more; o.qty = o.lots * lot; A.ver++; if (o.inst.type === 'FUT' && o.type === 'LMT') this.E.limit(own(A.uid), o.side, o.px!, more, { ref: o.id });
    }
    this.settle();
  }
  /** What a player sent for a target or stop: a level, a premium { v, prem }, or null to take it away. */
  private exitAt(x: any): ExitAt | null | undefined { if (x == null) return x as null | undefined; const v = num(typeof x === 'object' ? x.v : x); return { v: v ?? 0, ...(typeof x === 'object' && x.prem ? { prem: true } : {}) }; }
  /** Sets, moves or takes away the target or the stop of an open position (also while the market is closed). */
  private setExits(A: Acct, k: string, m: any): Reply {
    const p = A.pos[k]; if (!p) return no('That position is already closed.'); if (A.shut) return no('Your positions are being closed. Try again in a moment.');
    const fut = p.inst.type === 'FUT', q = this.quoteOf(p.inst), up = gainsUp(p.inst.type, p.q), e: ExitChange = { tp: this.exitAt(m.tp), sl: this.exitAt(m.sl) }, f = (x: number) => (fut ? fmt(x) : levelText(x));
    if (e.tp === undefined && e.sl === undefined) return no('Nothing to change.');
    for (const kind of ['tp', 'sl'] as const) {
      const x = e[kind]; if (!x) continue; if (fut) x.v = Math.round(x.v);
      const bad = x.prem && !fut ? crossedPrem(kind, x.v, q.ltp, p.q > 0) : crossed(kind, x.v, fut && kind === 'tp' ? (up ? Math.max(q.ltp, q.bid) : Math.min(q.ltp, q.ask)) : this.E.d.last, up, f); if (bad) return no(bad);
    }
    if (e.tp && k === 'FUT' && this.advOut(A, k) >= Math.abs(p.q) / this.s.conf.lot) return no('Your ladder or advanced exit already covers all lots. Cancel it to set one target.');
    const old = A.orders.find(o => o.exit && o.trail && keyOf(o.inst) === k); this.put(A, k, e);
    if (old && e.sl && !e.sl.prem) { const o = this.stopOf(A, k); if (o) o.trail = { d: Math.max(1, Math.round(Math.abs(this.E.d.last - e.sl.v))), top: this.E.d.last }; }      // moved by hand: it goes on following, at the new distance
    return { ok: true, msg: 'Saved.' };
  }
  /** Moves an order that waits: its price, and the target and stop it will bring along. */
  private move(A: Acct, id: number, m: any): Reply {
    const o = A.orders.find(x => x.id === id && (!x.exit || x.adv)); if (!o) return no('That order no longer exists. It may have been filled.');
    const fut = o.inst.type === 'FUT', q = this.quoteOf(o.inst), sl = o.type === 'SL', up = gainsUp(o.inst.type, o.side), f = (x: number) => (fut ? fmt(x) : levelText(x)), at = sl ? q.ltp : o.side > 0 ? q.ask : q.bid;
    let price = m.price == null ? (sl ? o.trig! : o.px!) : num(m.price) ?? 0; if (fut) price = Math.round(price); if (!(price > 0)) return no('Enter a price.');
    if (m.price != null) {
      if (sl === o.side > 0 ? price <= at : price >= at) return no(sl ? `A ${o.side > 0 ? 'buy' : 'sell'} stop order must stay ${o.side > 0 ? 'above' : 'below'} the price (${f(q.ltp)}).` : `That would fill at once. A ${o.side > 0 ? 'buy' : 'sell'} limit stays ${o.side > 0 ? 'below' : 'above'} the price (${f(at)}).`);
      if (fut && Math.abs(price / q.ltp - 1) > 0.1) return no('The price is more than 10% away from the market.');
      const all = A.orders; A.orders = all.filter(x => x !== o); const bad = o.exit ? null : this.poor(A, o.inst, o.side, o.qty, price); A.orders = all; if (bad) return no(bad);
    }
    const tp = this.exitAt(m.tp), st = this.exitAt(m.sl), b = { ...bracketOf(o), ...(tp !== undefined ? { tp } : {}), ...(st !== undefined ? { sl: st } : {}) } as ExitChange;
    if (fut) for (const kind of ['tp', 'sl'] as const) { const x = b[kind]; if (x) { const bad = wrongSide(kind, x.v, price, up, f); if (bad) return no(bad); } }
    if (tp !== undefined) { o.tgt = tp && (tp.prem || fut) ? tp.v : null; o.ulTP = tp && !(tp.prem || fut) ? tp.v : null; } if (st !== undefined) { o.sl = st && (st.prem || fut) ? st.v : null; o.ulSL = st && !(st.prem || fut) ? st.v : null; }
    if (m.price != null) {
      if (sl) o.trig = fut ? price : r2(price); else o.px = fut ? price : r2(price);
      if (fut && !sl && !o.off) { for (const r of this.E.ordersOf(own(A.uid))) if (!r.tag && r.ref === o.id) this.E.cancel(r.id); this.rest(A, o); this.settle(); }      // to the end of the queue at its new price, like at an exchange
    }
    A.ver++; return { ok: true, msg: 'Order moved.' };
  }
  /** One exit order was filled: the other one of the pair gets smaller by the same lots. */
  private less(A: Acct, o: Order, lots: number) {
    if (o.grp == null) return;
    const lot = this.s.conf.lot; for (const x of A.orders.slice()) if (x !== o && x.grp === o.grp && x.exit) { x.lots -= lots; x.qty -= lots * lot; if (x.lots <= 0) A.orders = A.orders.filter(y => y !== x); }
    this.tidy(A);
  }
  /** A waiting order's price was reached. */
  private fire(A: Acct, o: Order) {
    if (!A.orders.includes(o)) return; const lot = this.s.conf.lot, k = keyOf(o.inst), why = o.exit ? o.why! : o.src || (o.type === 'SL' ? 'Stop' : 'Limit'), had = A.pos[k]?.q ?? 0;
    const lots = o.exit ? Math.min(o.lots, Math.sign(had) === -o.side ? Math.abs(had) / lot : 0) : o.lots;
    if (!o.exit) { const q = this.quoteOf(o.inst), bad = this.poor(A, o.inst, o.side, o.qty, o.side > 0 ? q.ask : q.bid) ?? this.tooMany(A, o.inst, o.side, o.lots); if (bad) { A.orders = A.orders.filter(x => x !== o); this.tell(A, `Your waiting ${this.P.name(o.inst)} order was cancelled when its price came. ${bad}`); return; } }
    A.orders = A.orders.filter(x => x !== o); A.ver++; if (o.exit) this.less(A, o, o.lots); if (!(lots > 0)) return;       // the other one of the pair is not needed any more
    if (o.exit) { const out = A.orders.find(x => x.exit && x.type === 'MKT' && keyOf(x.inst) === k); if (out) { const more = lots - out.lots; if (more > 0) { out.lots += more; out.qty = out.lots * lot; out.all = (out.all ?? 0) + more; } return; } }      // it is being closed already: then all of it
    if (o.type === 'LMT') o.hot = 1; else o.type = 'MKT'; o.src = o.exit ? o.src : why; o.lots = lots; o.qty = lots * lot; this.go(A, o);
  }

  // ---------------------------------------------------------------- after every beat
  /** An expiry is over with the last trade of its day (15:30). In its last minute the option is already worth only its intrinsic value (since 0.62.0: at the average of the last half hour). */
  private over(exp: number, atClose: boolean) { return this.P.T(exp) <= 0 && (atClose || this.P.k > exp || (this.P.k === exp && this.shut)); }
  /** The index has closed for today, futures and later options trade on (0.60.0). */
  private get shut() { return this.W.index < this.W.DAY && this.inDay >= this.W.index * SPC; }
  /** A stop on an option's premium is waiting: the option's last trade can be another one in every beat, also while NIFTY stands still (0.51.0). */
  private get hears() { if (this.W.prints) for (const k in this.s.accts) { const A = this.s.accts[k]; if (!A.out) for (const o of A.orders) if (o.type === 'SL' && o.inst.type !== 'FUT' && !o.off) return true; } return false; }
  /** Stops, targets and waiting orders whose price was reached. Nothing was traded in this beat: only once a step. */
  private after(step: boolean, atClose: boolean) {
    const s = this.s, E = this.E, hi = E.d.bh, lo = E.d.bl, moved = hi !== lo || s.look; E.d.bh = E.d.bl = E.d.last; if (!step && !moved && !this.hears) return; s.look = 0;
    for (const A of Object.values(s.accts)) {
      const keys = Object.keys(A.pos); if (A.wind && !keys.length) { this.unwound(A); continue; } if (!keys.length && !A.orders.length && !A.shut) continue;
      for (const k of keys) { const p = A.pos[k]; if (p && p.inst.type !== 'FUT' && this.over(p.inst.exp, atClose)) { const i = p.inst, avg = this.P.ends(i.exp), q = p.q; this.book(A, i, -Math.sign(q) as Side, Math.abs(q), settledValue(i, avg, E.d.last), settledWhy(avg)); } }
      if (A.orders.some(o => o.inst.type !== 'FUT' && this.over(o.inst.exp, atClose))) { if (!atClose) for (const o of A.orders.slice()) if (taking(o) && o.inst.type !== 'FUT' && this.over(o.inst.exp, false)) this.end(A, o, 'This expiry is over.'); A.orders = A.orders.filter(o => !(o.inst.type !== 'FUT' && this.over(o.inst.exp, atClose))); A.ver++; }
      if (atClose) continue;                                                              // after the last trade of the day: orders wait for the next morning
      const hit: Order[] = [];
      for (const o of A.orders) {
        if (taking(o) || o.off) continue; if (o.trail) this.follow(A, o, hi, lo);
        if (o.type === 'ULX') { if (o.dir! > 0 ? hi >= o.lvl! : lo <= o.lvl!) hit.push(o); continue; }
        if (o.inst.type === 'FUT') { if (o.type === 'SL' && (o.side > 0 ? hi >= o.trig! : lo <= o.trig!)) hit.push(o); continue; }
        const q = this.quoteOf(o.inst); if (o.type === 'LMT' ? (o.side > 0 ? q.ask <= o.px! : q.bid >= o.px!) : (o.side > 0 ? q.ltp >= o.trig! : q.ltp <= o.trig!)) hit.push(o);
      }
      hit.sort((a, b) => Number(/stop/i.test(b.why ?? '')) - Number(/stop/i.test(a.why ?? '')));         // both levels in one step: the stop counts, like a careful broker
      for (const o of hit) this.fire(A, o);
      if ((step && (this.step % 5 === 0 || this.W.margin != null)) || A.shut) this.risk(A);      // where a small move can use up the margin: after every step
    }
    const bell = step && this.shut && this.inDay === this.W.index * SPC; if (bell) { const avg = this.P.ends(this.P.k); this.say('close', `The index closed at ${fmt(E.d.last)}.${this.P.expiries(0)[0]?.d !== this.P.k ? '' : avg == null ? ' What expires today is settled at this price.' : ` What expires today is settled at ${meanText(avg)}, the average of NIFTY from ${this.P.clock(MEAN_FROM)} to ${this.P.clock(MEAN_FROM + MEAN_MIN)}.`} Futures and options trade on until ${this.P.clock(this.daySteps / SPC)}.`); }
    if ((atClose || bell) && this.W.def.options) for (const e of this.O.held()) if (this.over(e, atClose)) this.O.expire(e, this.P.ends(e) ?? E.d.last);      // the other side of every option that was settled just now
    if (atClose || !step) return;
    // what is left from the option market maker of versions before 0.42.0: the futures he covered himself with, and his shift of volatility
    const om = E.lots('om'); if (om) { E.market('om', -Math.sign(om) as Side, Math.min(5, Math.abs(om))); this.settle(); } if (this.P.ivx) this.P.ivx = Math.abs(this.P.ivx) < 2e-4 ? 0 : Math.round(this.P.ivx * 0.98 * 1e5) / 1e5;
  }
  /** All positions of a role that was taken back are closed: the Retail account starts. */
  private unwound(A: Acct) { const cap = A.wind!.cap; A.orders = []; this.tidy(A); this.enter(A, 'retail', cap); this.tell(A, `All positions of your former role are closed. You are a Retail trader with ${inr(cap)} now.`, false); }
  /** A stop that follows: it moves with every new best price, never back. */
  private follow(A: Acct, o: Order, hi: number, lo: number) {
    const q = A.pos[keyOf(o.inst)]?.q, t = o.trail!; if (!q) return; const up = gainsUp(o.inst.type, q), top = up ? Math.max(t.top, hi) : Math.min(t.top, lo); if (top === t.top) return; t.top = top;
    const v = top - (up ? t.d : -t.d), was = (o.type === 'ULX' ? o.lvl : o.trig)!; if (up ? v <= was : v >= was) return; if (o.type === 'ULX') o.lvl = v; else o.trig = v; A.ver++;
  }
  private stopOf(A: Acct, k: string) { return A.orders.find(o => o.exit && !o.adv && !taking(o) && !isTarget(o) && keyOf(o.inst) === k); }
  /** Margin: too little left → the exchange closes the positions. Players who left or were removed are closed the same way. */
  private risk(A: Acct) {
    if (!Object.keys(A.pos).length) { if (A.shut) { A.shut = false; A.ver++; } if (!A.out) this.even(A); return; }
    if (!A.shut) { const m = this.money(A); const need = m.need || Math.max(0, -m.cash); if (need > 0 && m.equity < need * CLOSE_OUT) { A.shut = true; this.tell(A, `Margin call: your equity (${inr(m.equity)}) fell below half of what it must cover (${inr(need)}). The exchange closes your positions.`); this.say('margin', `Margin call for ${A.name}: the exchange closes the positions.`); } }
    if (A.shut) this.closeAll(A, 'Margin call');
  }
  /** An account that ends below zero is covered by the exchange. */
  private even(A: Acct) { const eq = A.cap + A.real - A.ch - A.base; if (eq < -0.005) { this.s.cover += -eq; A.base += eq; A.ver++; this.tell(A, `Your account ended below zero. The exchange covered ${inr(-eq)}.`); } }
  private stopTools(A: Acct, why: string) {
    const m = A.tool.mm; if (m?.on) { m.on = false; m.why = why; } for (const x of A.adv ?? []) if (going(x)) { x.st = 'off'; x.why = why; } A.orders = A.orders.filter(o => !o.adv); for (const r of this.E.ordersOf(own(A.uid))) if (r.tag) this.E.cancel(r.id);
  }
  /** Everything at market now, whatever the size. What the book cannot take yet goes in the next steps. */
  private closeAll(A: Acct, why: string) {
    this.stopTools(A, why); A.orders = []; this.tidy(A);
    for (const k of Object.keys(A.pos)) { const p = A.pos[k]; if (!p) continue; const lots = Math.abs(p.q) / this.s.conf.lot, side = -Math.sign(p.q) as Side; if (p.inst.type === 'FUT') this.futuresFill(A, side, lots, why, { band: 0.03 }); else this.optionFill(A, p.inst, side, lots, why); }
    A.ver++; if (!Object.keys(A.pos).length) { A.shut = false; this.even(A); } else A.shut = true;
  }

  // ================================================================ advanced orders and quotes (advanced.ts has the rules and the plans)
  private toolFill(A: Acct, f: Fill) {
    const x = f.tag[0] === 'a' ? A.adv?.find(y => 'a' + y.id === f.tag) : undefined; if (x) { x.done += f.f; x.val += f.f * f.px; } if (f.taker && !x?.exit) this.took(A, f.f);
    this.book(A, { type: 'FUT' }, f.s, f.f * this.s.conf.lot, f.px, x ? ADV_NAMES[x.k] : 'Quotes', true, x?.id); if (x && x.done >= x.lots && x.st === 'on') this.finished(A, x);
  }
  /** An order of a ladder was filled. */
  private rung(A: Acct, id: number, f: number, px: number) { const x = A.adv?.find(y => y.id === id); if (x) { x.done += f; x.val += f * px; } }
  /** A ladder is what its orders are: some may have been filled, cancelled or changed. */
  private recount(A: Acct) {
    for (const x of A.adv ?? []) if (x.k === 'lad' && going(x)) { let n = 0, left = 0; for (const o of A.orders) if (o.adv === x.id) { n++; left += o.lots; } if (x.lots !== x.done + left) { x.lots = x.done + left; A.ver++; } if (!n) { if (x.done) this.finished(A, x); else { x.st = 'off'; x.why ||= 'Cancelled by you.'; A.ver++; } } }
  }
  /** What of a position is already being closed by advanced exits. */
  private advOut(A: Acct, k: string) { if (k !== 'FUT') return 0; let n = 0; for (const x of A.adv ?? []) if (x.exit && going(x) && x.k !== 'lad') n += x.lots - x.done; for (const o of A.orders) if (o.adv && o.exit) n += o.lots; return n; }
  /** Out of the book with what is left of it. */
  private clear(A: Acct, x: Adv) { for (const r of this.E.ordersOf(own(A.uid))) if (r.tag === 'a' + x.id) this.E.cancel(r.id); if (x.k === 'lad') { A.orders = A.orders.filter(o => o.adv !== x.id); this.tidy(A); } A.ver++; }
  private finished(A: Acct, x: Adv) { x.st = 'done'; x.why = ''; this.shelf(A); this.tell(A, `${advName(x)} finished: ${x.side > 0 ? 'bought' : 'sold'} ${this.W.lots(x.done)} at ${p2(x.val / x.done)} on average.`, false); }
  private halt(A: Acct, x: Adv, why: string) { x.st = 'off'; x.why = why; this.clear(A, x); this.shelf(A); this.tell(A, `${advName(x)} stopped with ${this.W.n(x.done)} of ${this.W.lots(x.lots)} done. ${why}`); }
  /** The list keeps the orders at work and the last eight that are over. */
  private shelf(A: Acct) { let n = 0; A.adv = (A.adv ?? []).filter(x => going(x) || n++ < 8); A.ver++; }
  /** Lots traded since the day began. */
  private dayVol() { const T = this.s.today; let v = this.E.d.vol; if (T) for (const b of T.bars) v += b[4]; for (const c of this.s.cur) v += c[3]; return v; }
  private tools() {
    for (const A of Object.values(this.s.accts)) if (!A.out && A.adv) for (const x of A.adv.slice()) if (x.st === 'on') { if (x.k === 'ice') this.iceberg(A, x); else if (x.k !== 'lad' && this.E.d.bt === 0) this.overTime(A, x); }
  }
  /** One part stands in the book; when it is filled the next one comes, at the end of the queue like any new order. */
  private iceberg(A: Acct, x: Adv) {
    const E = this.E, me = own(A.uid), tag = 'a' + x.id; if (E.ordersOf(me).some(r => r.tag === tag)) return; const bad = x.exit ? null : this.room(A, x.side); if (bad) return this.halt(A, x, bad);
    let n = nextPart(x); if (E.lotsTo(x.side, x.px!) > 0 && !x.exit) n = Math.min(n, this.takeLeft(A) ?? n);      // somebody already offers its price or a better one: it takes that, as fast as the role allows
    if (n > 0) { x.parts = (x.parts ?? 0) + 1; E.limit(me, x.side, x.px!, n, { tag }); A.ver++; }
  }
  /** TWAP and VWAP, once a step: on time it waits at the best price instead of paying the spread; behind the plan it takes. */
  private overTime(A: Acct, x: Adv) {
    const E = this.E, me = own(A.uid), tag = 'a' + x.id, s = x.side; for (const r of E.ordersOf(me)) if (r.tag === tag) E.cancel(r.id);
    if (this.step > x.to! + 200) return this.halt(A, x, 'Its time is over.');
    const b0 = x.base ?? 0, goal = b0 + (x.lots - b0) * planned(x, this.step, this.dayVol() - x.v0!, this.W.inr ? undefined : { ...this.W, z: this.E.d.z }), late = x.done < goal * 0.85 - 2 || this.step >= x.to! - SPC; if (goal <= x.done && !late) return;
    const best = s > 0 ? E.bestAsk() : E.bestBid(), mine = s > 0 ? E.bestBid() ?? E.d.last - 1 : E.bestAsk() ?? E.d.last + 1, far = x.worst != null && best != null && (s > 0 ? best > x.worst : best < x.worst), why = far ? 'Waits: the price is beyond your worst price.' : ''; if (x.why !== why) { x.why = why; A.ver++; } if (far) return;
    const bad = x.exit ? null : this.room(A, s); if (bad) return this.halt(A, x, bad); const n = Math.min(x.lots - x.done, Math.max(1, Math.ceil(goal - x.done)));
    if (!late) { E.limit(me, s, mine, n, { tag }); return; }
    const k = x.exit ? n : Math.min(n, this.takeLeft(A) ?? n), lim = (best ?? E.d.last) + s * ((this.s.conf.range ?? RANGE) - 1); if (k > 0) E.sweep(me, s, k, x.worst == null ? lim : s > 0 ? Math.min(lim, x.worst) : Math.max(lim, x.worst), 0, tag);
  }
  /** Quotes on both sides, around the middle of everybody else's prices; with `lean` they shift against the inventory. */
  private quotes() {
    const E = this.E, lot = this.s.conf.lot, FUT: Inst = { type: 'FUT' };
    for (const A of Object.values(this.s.accts)) {
      const q = A.tool.mm; if (A.out || !q?.on) continue; const me = own(A.uid), inv = E.lots(me), way: Side = inv > 0 ? 1 : -1, bad = Math.abs(inv) < q.max ? this.poor(A, FUT, way, lot, E.d.last) : null;
      if (bad) { q.on = false; q.why = bad; this.tell(A, `Quotes stopped. ${bad}`); continue; }
      const mid = E.midFor(me) + (q.lean ? -inv / q.max * (q.gap + 3) : 0);
      const want = new Map<number, number>(); for (let l = 0; l < q.levels; l++) for (const s of [1, -1] as Side[]) {
        const n = Math.min(q.size, q.max - s * inv - l * q.size), at = mid - s * (q.gap + l * Math.max(1, Math.round(q.gap / 2)));
        if (n > 0) want.set(s * (s > 0 ? Math.floor(at) : Math.ceil(at)), n);
      }
      for (const r of E.ordersOf(me)) if (r.tag === 'mm') { if (want.get(r.s * r.p) === r.q) want.delete(r.s * r.p); else E.cancel(r.id); }      // only what is different changes: the other quotes keep their place in the queue
      for (const [p, n] of want) E.limit(me, p > 0 ? 1 : -1, Math.abs(p), n, { tag: 'mm', post: true });
    }
  }

  // ================================================================ changes by the control roles: announced first, then they happen
  private happen(p: Plan) {
    const E = this.E;
    if (p.kind === 'vol' || p.kind === 'ctl') { Object.assign(E.d.ctl, p.ctl); this.say('ctl', p.text); }
    else if (p.kind === 'event') { this.say('ctl', p.text); E.fire(p.ev!, p.dir ?? 0); }
    else { const why = E.command(p.cmd!, p.dir as Side); this.say('ctl', why ? `${p.text} did not happen: ${why}` : p.text); }
  }
  /** A control role that only controls and does not trade loses its controls until it trades again. */
  private asleep(A: Acct): string | null { const idle = this.step - Math.max(A.last, A.since); return idle >= TRADE_EVERY_MIN * SPC ? `Your controls are locked: you have not traded for ${Math.floor(idle / SPC)} market minutes. Make a trade to unlock them (at least one every ${TRADE_EVERY_MIN} minutes).` : null; }
  private when(steps: number) { const at = this.step + steps, inDay = at % this.W.steps; return at < this.dayNo * this.W.steps + this.daySteps ? this.P.clock(Math.floor(inDay / SPC)) : 'the next open'; }

  // ---------------------------------------------------------------- sizes as people write them
  /** Lots that somebody sent, in units; null: no size that this market has, or not between a and b (units). */
  private units(v: unknown, a: number, b: number): number | null { const k = this.W.parts; if (k === 1) return int(v, a, b); const x = num(v), u = Math.round((x ?? NaN) * k); return x != null && Math.abs(u - x * k) < 1e-6 && u >= a && u <= b ? u : null; }
  /** "Enter 0.1 to 58,000 lots, in steps of 0.1." In whole lots it is said without the steps. */
  private between(a: number, b: number) { const W = this.W; return `Enter ${W.n(a)} to ${W.lots(b)}${W.parts > 1 ? `, in steps of ${W.n(1)}` : ''}.`; }
  /** As much in this market, in units, as n lots are in NIFTY. */
  private like(n: number) { return Math.round(scaled(n, this.s.conf.market, this.s.conf.fx?.lot) * this.W.parts); }
  /** The largest single order. */
  private get mostLots() { return largestOrder(this.s.conf.market, this.s.conf.fx?.lot) * this.W.parts; }

  // ================================================================ requests
  /** So many requests are remembered with their answers: one that comes a second time is not done twice. */
  ridsKept = 60;
  /** One request of one person. Everything a player or the Master can do goes through here. */
  req(w: Who, m: any, now: number, /** the market stands where it has to be (redo) */ still = false): Reply {
    const s = this.s, a = String(m?.a ?? ''), A = s.accts[w.uid], inIt = !!A && !A.out;
    const rid = typeof m?.rid === 'string' ? w.uid + ':' + m.rid.slice(0, 24) : ''; if (rid) { const old = s.rids.find(x => x[0] === rid); if (old) return old[1]; }
    const out = this.does(w, a, m, now, A, inIt, still); if (rid) { s.rids.push([rid, out]); if (s.rids.length > this.ridsKept) s.rids.shift(); } return out;
  }
  private does(w: Who, a: string, m: any, now: number, A: Acct, inIt: boolean, still: boolean): Reply {
    const s = this.s; if (s.st === 'ended') return no('This competition is over.');
    if (!still) this.tick(now); if ((s.st as Status) === 'ended') return no('This competition is over.'); this.P.last = this.E.d.last;      // a futures order in this same fifth of a second may have moved the price: an option order after it knows that, as it does after a restart (0.50.0)
    // days in which nobody looked are worked out in pieces: until then the prices are not those of now
    if ((this.real || s.conf.alone) && s.st === 'live' && s.clock.until == null && now - s.clock.at > 2 * STEP_MS && !['join', 'end', 'leave'].includes(a)) return no('The market is catching up with the time when nobody was here. Try again in a few seconds.');
    this.mark = s.on ?? 0; try { return this.ask(w, a, m, now, A, inIt); } finally { this.mark = Infinity; }
  }
  private ask(w: Who, a: string, m: any, now: number, A: Acct, inIt: boolean): Reply {
    const s = this.s; if (a === 'join') return this.join(w, m);
    if (MASTER.has(a)) { const x = w.admin ? m : this.asAdmin(inIt ? A : undefined, a, m); return typeof x === 'string' ? no(x) : this.master(w, a, x, now); }
    if (!inIt) return no('You are not in this competition yet.'); if (typeof m.dev === 'string') A.dev = m.dev.slice(0, 40);
    if (a === 'leave') { this.leave(A, 'left'); this.say('player', `${A.name} left.`); return { ok: true, msg: 'You left the competition. Your result stays in the ranking.' }; }
    if (a === 'askRole') { if (!isRole(m.role)) return no('Unknown role.'); if (m.role === A.role) return no(`You already are ${an(A.role)}.`); A.want = m.role as Role; A.ver++; return { ok: true, msg: `Asked for ${ROLES[m.role as Role].name}. The Master decides.` }; }
    if (a === 'seen') return { ok: true };
    if (a === 'cancel') return this.cancel(A, int(m.id, 1, 1e9) ?? 0);
    if (a === 'cancelAll') return this.barred(A) ? no(this.barred(A)!) : this.cancelAll(A, m.side === 1 || m.side === -1 ? m.side : null);
    if (a === 'adv' && ['pause', 'cancel'].includes(m.op)) return this.advanced(A, m); if (a === 'ord' && m.op === 'pause') return this.single(A, m);
    if (s.st === 'lobby') return no('The competition has not started yet.');
    if (a === 'exits') return this.setExits(A, String(m.key ?? ''), m);
    if (a === 'move') return this.move(A, int(m.id, 1, 1e9) ?? 0, m);
    if (s.st === 'paused') return no('The market is closed. Orders are possible again when it opens.');
    if (!this.open) return no('The market is closed. It opens again in a moment.');
    if (A.shut) return no('Your positions are being closed. Try again in a moment.');
    if (a === 'order') return this.order(A, m.o ?? {});
    if (a === 'exit') return this.exit(A, String(m.key ?? ''), m.lots == null ? undefined : this.units(m.lots, 1, 1e8) ?? 0);
    if (a === 'exitAll') return this.exitAll(A, m.cancel !== false);
    if (a === 'adv') return this.advanced(A, m); if (a === 'ord') return this.single(A, m); if (a === 'reverse') return this.reverse(A); if (a === 'trail') return this.trailing(A, String(m.key ?? ''), m.dist == null ? null : int(m.dist, 1, 2000) ?? 0);
    if (a === 'tool') return this.tool(A, m);
    return no('Unknown request.');
  }

  // ---------------------------------------------------------------- joining and leaving
  private join(w: Who, m: any): Reply {
    const s = this.s, A = s.accts[w.uid]; if (A && !A.out) return no('You are already in this competition.');
    const role: Role = isRole(m.role) ? m.role : 'retail', code = String(m.code ?? '').trim().toUpperCase();
    if (code) {
      if (!s.conf.codeOn || code !== s.conf.code) return no('This code is not valid for this competition.');
      if (A?.out === 'removed') return no('The Master removed you from this competition. Ask to join instead.');
      if (A) { this.back(A); return { ok: true, msg: `Welcome back: ${ROLES[A.role].name}, your account goes on where you left it.` }; }
      this.enter(w, 'retail', s.conf.caps.retail); if (role !== 'retail') { s.accts[w.uid].want = role; }
      return { ok: true, msg: `You are in: ${ROLES.retail.name} with ${inr(s.conf.caps.retail)}.${role !== 'retail' ? ` Your request for ${ROLES[role].name} is with the Master.` : ''}` };
    }
    if (!s.conf.ask) return no('This competition is open with an invitation code only.');
    s.asks[w.uid] = { uid: w.uid, name: w.name, lid: w.lid, role, at: this.step, ...(A ? { was: r2(((A.cap + A.real - A.ch - A.base) / A.cap - 1) * 100) } : {}) };
    return { ok: true, msg: 'Your request is with the Master. You are in as soon as it is approved.' };
  }
  /** Gives a player an account with capital, or an existing player a new role with its capital. */
  private enter(w: { uid: string; name: string; lid: string }, role: Role, cap: number, /** for the Master, when an admin did it: " by …" */ by = '') {
    const s = this.s; let A = s.accts[w.uid]; delete s.asks[w.uid];
    if (!A) {
      A = s.accts[w.uid] = { uid: w.uid, name: w.name, lid: w.lid, role, cap, base: 0, gone: 0, pos: {}, orders: [], closed: [], trades: [], real: 0, ch: 0, nid: 1, cid: 1, pn: 0, ver: 1, joined: this.step, since: this.step, last: this.step, n: 0, n0: 0, tool: {}, note: null };
      s.issued += cap; this.say('player', `${A.name} joined.`, `${A.name} joined as ${an(role)}${by}.`); s.bv++; return A;
    }
    // the present result is kept in the record, then the new capital starts from zero gain
    const wasOut = !!A.out, old = A.cap + A.real - A.ch - A.base; if (!wasOut) { A.gone += old - A.cap; s.issued += cap - old; } else s.issued += cap;
    A.base = A.real - A.ch; A.cap = cap; A.role = role; A.since = this.step; A.last = this.step; A.n0 = A.n; A.tool = {}; delete A.adv; delete A.wind; delete A.win; delete A.fast; delete A.out; delete A.want; A.shut = false; A.ver++;
    this.say('player', wasOut ? `${A.name} is back.` : '', wasOut ? `${A.name} is back as ${an(role)}${by}.` : `${A.name} is now ${an(role)}${by}.`); s.bv++; return A;
  }
  /** Somebody who left comes back to the same account, with the money it had. */
  private back(A: Acct) { const eq = A.cap + A.real - A.ch - A.base; delete A.out; delete this.s.asks[A.uid]; this.s.issued += eq; A.gone -= eq - A.cap; A.last = this.step; A.ver++; this.say('player', `${A.name} is back.`); this.s.bv++; }
  private leave(A: Acct, how: 'left' | 'removed') {
    const why = how === 'left' ? 'Left the competition' : 'Removed'; if (this.open) this.closeAll(A, why); else this.squareAtLast(A, why); if (Object.keys(A.pos).length) this.squareAtLast(A, why);
    const eq = A.cap + A.real - A.ch - A.base; A.gone += eq - A.cap; this.s.issued -= eq; A.out = how; A.shut = false; delete A.want; delete A.adm; A.ver++; this.s.bv++;
  }
  /** Closes at the last price without a trade in the book (after the close, or at the end of the competition): the other side are
   *  the option market makers (all futures settle at the same price), in a market without options the market makers. An option counts
   *  with the middle of its bid and ask: at which of the two it traded last is chance, and no result shall depend on it (0.51.0). */
  private squareAtLast(A: Acct, why: string) {
    A.orders = []; this.stopTools(A, why); this.tidy(A); const L = this.E.d.last;
    for (const k of Object.keys(A.pos)) { const p = A.pos[k]; if (!p) continue; const side = -Math.sign(p.q) as Side, qty = Math.abs(p.q);
      if (p.inst.type === 'FUT') { const n = side * qty / this.s.conf.lot, me = this.E.d.P[own(A.uid)], om = this.E.d.P[this.W.def.options ? 'om' : 'mm']; me[0] += n; me[1] -= n * L; om[0] -= n; om[1] += n * L; this.book(A, p.inst, side, qty, L, why); }
      else { const v = this.P.T(p.inst.exp) <= 0 ? settledValue(p.inst, this.P.ends(p.inst.exp), L) : this.quoteOf(p.inst).mid; this.O.hand('om', p.inst, -side as Side, qty / this.s.conf.lot, v); this.book(A, p.inst, side, qty, v, why); } }
  }

  // ---------------------------------------------------------------- the Master
  /** A competition that follows the real market begins with the session that is running now, or with the next one. What of the session is over already is traded by the
   *  bots at once (nobody has a position yet), so the clock is right from the start. */
  private follow1st(now: number): Reply {
    const c = this.s.clock, first = openMs(this.W.def, this.W.date(0)), x = sessionAt(this.W.def, now); c.speed = 1; c.at = first; if (now < first) c.until = first;
    return { ok: true, msg: x.open > now ? `It follows the real ${this.W.name} market. It opens on ${this.opening(x)}.` : `It follows the real ${this.W.name} market, which is open now.` };
  }
  /** "24 Dec at 09:15 (Kolkata time)". */
  private opening(x: { day: string }) { return `${dayLabel(x.day)} at ${this.P.clock(0)} (${this.W.def.zone.split('/').pop()!.replace('_', ' ')} time)`; }
  /** Forward time or Real time, at any moment (0.48.0). To Real time: a market day that is running goes on to its close (its speed can still be changed), then the market waits for the next opening of the real one;
   *  between two days it waits for it at once. Back to Forward time: the day that is running goes on from where it is, and the next one follows at once. The dates on the chart go on from where they are. */
  private setTime(real: boolean, now: number): Reply {
    const s = this.s, c = s.clock, name = this.W.name; if ((s.conf.hours === 'real') === real) return { ok: true, msg: 'Saved.' };
    if (!real) {
      delete s.conf.hours; delete c.own; if (s.st === 'live' && c.until != null) c.until = Math.min(c.until, now + s.conf.breakMs); if (s.st === 'lobby') return { ok: true, msg: 'Forward time: you open the market when you want.' };
      this.say('comp', `The Master chose Forward time: the market stays open, and the next market day follows ${s.conf.breakMs ? 'one minute after the close' : 'at once'}.`); return { ok: true, msg: 'Forward time: the market stays open.' };
    }
    s.conf.hours = 'real'; if (s.st === 'lobby') return { ok: true, msg: `Real time: once you open it, it follows the real ${name} market.` };
    if (c.until == null) { c.own = true; this.say('comp', `The Master chose Real time: when this market day is over, the market opens and closes with the real ${name} market.`); return { ok: true, msg: `Real time: this market day goes on to its close, then it follows the real ${name} market.` }; }
    s.st = 'live'; c.at = now; const x = this.waitReal(now), on = this.opening(x); this.say('comp', `The Master chose Real time: the market opens and closes with the real ${name} market, next on ${on}.`); return { ok: true, msg: `Real time: it opens with the real ${name} market on ${on}.` };
  }
  /** The part of the Master's work that he handed to this player (0.56.0): the request without anything that is not his to say, or why not. */
  private asAdmin(A: Acct | undefined, a: string, m: any): string | Record<string, unknown> {
    const can = A?.adm; if (!A || !can?.length) return 'Only the Master can do that.'; const uid = String(m.uid ?? ''), mine = uid === A.uid, B: Acct | undefined = this.s.accts[uid];
    const need = (c: Control) => (can.includes(c) ? null : `The Master did not give you this control: ${CONTROLS[c].name.toLowerCase()}.`);
    switch (a) {
      case 'speed': return need('speed') ?? { x: m.x };
      case 'start': case 'pause': case 'resume': return need('open') ?? (this.real && a !== 'start' ? 'This competition follows the real market: it opens and closes by itself.' : {});
      case 'assign': {
        if (!mine) return 'You can change your own role only.'; const bad = need('role'); if (bad) return bad; if (A.wind) return this.barred(A)!; if (!isRole(m.role)) return 'Choose a role.'; if (m.role === A.role) return `You already are ${an(A.role)}.`;
        return Object.keys(A.pos).length && !this.open ? 'Your positions can only be closed while the market is open. Change your role then.' : { uid, role: m.role };
      }
      case 'approve': case 'reject': {
        const bad = need('let'); if (bad) return bad; if (mine) return can.includes('role') ? 'Your own role: change it above.' : 'Your own request is for the Master to answer.'; const ask = this.s.asks[uid]?.role ?? (B && !B.out ? B.want : undefined); if (!ask) return 'That request no longer exists.';
        return a === 'reject' ? { uid } : m.role === ask || (m.role === 'retail' && this.s.asks[uid]) ? { uid, role: m.role } : 'You can give the role that was asked for, or let the player in as a Retail trader.';
      }
      case 'remove': return need('remove') ?? (mine ? 'To go yourself, leave the competition.' : B?.adm ? 'Another admin can only be removed by the Master.' : { uid });
    }
    return 'Only the Master can do that.';
  }
  private master(w: Who, a: string, m: any, now: number): Reply {
    const s = this.s, c = s.clock, A: Acct | undefined = s.accts[String(m.uid ?? '')], me = w.admin ? null : s.accts[w.uid].name, by = me ? ` by ${me}` : '';      // me: an admin does it
    const capOf = (role: Role) => { const v = m.cap == null || m.cap === '' ? s.conf.caps[role] : num(m.cap); return v != null && v >= 10_000 && v <= mostCapital(s.conf.market) ? v : null; };
    switch (a) {
      case 'start': if (s.st !== 'lobby') return no('It has already started.'); s.st = 'live'; c.at = now; c.until = null; this.say('comp', `${s.conf.name} started. Good luck!`); if (this.real) return this.follow1st(now); return { ok: true, msg: this.W.inr ? 'Started.' : `The market is open for everybody. Day 1 begins at ${this.P.clock(0)}.` };
      case 'pause': if (s.st !== 'live') return no('It is not running.'); if (this.real) return no(FOLLOWS); s.st = 'paused'; c.at = now - c.at; if (c.until != null) c.until -= now; this.say('comp', me ? `${me} closed the market.` : 'The Master paused the competition.'); return { ok: true, msg: 'Paused.' };      // while paused `at` keeps the part of a step already gone
      case 'resume': if (s.st !== 'paused') return no('It is not paused.'); s.st = 'live'; c.at = now - Math.max(0, Math.min(STEP_MS, c.at)); if (c.until != null) c.until += now; this.say('comp', me ? `${me} opened the market again.` : 'The competition goes on.'); return { ok: true, msg: 'Running again.' };
      case 'speed': { if (this.real) return no('This competition follows the real market: it always runs at 1x.'); const x = Number(m.x); if (!(SPEEDS as readonly number[]).includes(x)) return no('Choose 1x, 2x, 5x or 10x.'); if (x === c.speed) return { ok: true }; if (s.st === 'live' && c.until == null) c.at = now - (now - c.at) * c.speed / x; else if (s.st === 'paused' && c.until == null) c.at = c.at * c.speed / x; c.speed = x; this.say('comp', `${me ? `${me} set the speed to ${x}x` : `Speed is ${x}x now`}: one market day takes ${daysTake(x, this.W.DAY)}.`); return { ok: true, msg: `Speed ${x}x.` }; }
      case 'end': this.finish(now, 'The Master ended the competition.'); return { ok: true, msg: 'The competition is over. The results are saved.' };
      case 'approve': case 'assign': {
        const role: Role | null = isRole(m.role) ? m.role : null; if (!role) return no('Choose a role.'); const cap = capOf(role); if (cap == null) return no(`Capital must be between ₹10,000 and ₹${(mostCapital(s.conf.market) / 1e7).toLocaleString('en-IN')} crore.`);
        if (A?.out && A.role === role && (m.cap == null || m.cap === '')) { this.back(A); return { ok: true, msg: `${A.name} is back with the same account.` }; }
        const ask = s.asks[String(m.uid)], who = ask ?? (A ? { uid: A.uid, name: A.name, lid: A.lid } : m.name && m.uid ? { uid: String(m.uid), name: String(m.name).slice(0, 24), lid: String(m.lid ?? '') } : null); if (!who) return no('That request no longer exists.');
        if (A && !A.out && role === 'retail' && A.role !== 'retail' && Object.keys(A.pos).length && !(me && w.uid === A.uid)) {      // positions stay open, the tools and the capital for new ones go
          this.stopTools(A, 'The Master took your role back.'); A.orders = A.orders.filter(o => o.exit); this.tidy(A); A.wind = { cap }; delete A.want; this.tell(A, this.barred(A)!); this.say('player', '', `The role of ${A.name} was taken back; open positions stay.`); s.bv++;
          return { ok: true, msg: `${A.name} has no role any more. Open positions stay; when they are closed, the Retail account starts with ${inr(cap)}.` };
        }
        if (A && !A.out) { if (this.open) this.closeAll(A, 'Role changed'); if (Object.keys(A.pos).length || A.orders.length) this.squareAtLast(A, 'Role changed'); this.stopTools(A, 'Role changed'); A.shut = false; }
        this.enter(who, role, cap, me ? (who.uid === w.uid ? ', by own choice as an admin' : `, let in${by}`) : ''); return { ok: true, msg: `${who.uid === w.uid && me ? 'You are' : who.name + ' is'} ${an(role)} with ${inr(cap)}.` };
      }
      case 'reject': { const ask = s.asks[String(m.uid)]; if (ask) { delete s.asks[ask.uid]; return { ok: true, msg: `${ask.name}'s request was turned down.` }; } if (A?.want) { delete A.want; this.tell(A, `${me ?? 'The Master'} turned down your request for another role.`); return { ok: true, msg: `${A.name} keeps the role ${ROLES[A.role].name}.` }; } return no('That request no longer exists.'); }
      case 'remove': if (!A || A.out) return no('That player is not in the competition.'); this.leave(A, 'removed'); this.say('player', `${A.name} was removed by ${me ?? 'the Master'}.`); return { ok: true, msg: `${A.name} was removed.` };
      case 'admin': {
        if (!A || A.out) return no('That player is not in the competition.'); const can = CONTROL_LIST.filter(x => Array.isArray(m.can) && m.can.includes(x)), had = A.adm ?? []; if (can.join() === had.join()) return { ok: true, msg: 'Saved.' };
        const words = can.map(x => CONTROLS[x].name.toLowerCase()).join(', '); if (can.length) A.adm = can; else delete A.adm; s.bv++;
        this.tell(A, can.length ? `The Master ${had.length ? 'changed your controls' : 'made you an admin'}: ${words}.` : 'The Master took your admin controls back.', !can.length); if (!!can.length !== !!had.length) this.say('comp', can.length ? `${A.name} is an admin of this competition now.` : `${A.name} is not an admin any more.`);
        return { ok: true, msg: can.length ? `${A.name} is an admin: ${words}.` : `${A.name} is not an admin any more.` };
      }
      case 'conf': {
        const n = m.name == null ? null : String(m.name).replace(/[\u0000-\u001f<>]/g, '').trim(); if (n != null) { if (n.length < 2 || n.length > 40) return no('The name needs 2 to 40 characters.'); s.conf.name = n; }
        if (typeof m.ask === 'boolean') s.conf.ask = m.ask; if (typeof m.codeOn === 'boolean') s.conf.codeOn = m.codeOn; if (typeof m.code === 'string' && /^[A-Z0-9-]{4,20}$/.test(m.code)) s.conf.code = m.code;
        if (m.days != null) { const d = int(m.days, 0, 250); if (d == null) return no('0 to 250 market days.'); if (d > 0 && d <= this.s.days.length) return no(`${this.s.days.length} days are already over.`); s.conf.days = d; }
        if (m.range != null) { const r = int(m.range, 1, 100); if (r == null) return no('The range of a market order: 1 to 100 points.'); s.conf.range = r; }
        if (!this.W.inr && (m.rates !== undefined || m.vol !== undefined)) return no(`${this.W.name} has a commission and a number of contracts a day instead.`);
        if (m.fx !== undefined) { const bad = this.setFx(m.fx); if (bad) return no(bad); }
        if (m.rates !== undefined) { const r = m.rates === null ? NSE_RATES : readRates(m.rates); if (!r) return no('A charge is not a number in its range.'); const now0 = this.rates; if (!sameRates(r, now0)) { if (sameRates(r, NSE_RATES)) delete s.conf.rates; else s.conf.rates = r; this.say('comp', r.off ? 'The Master switched charges off. Trades from now on cost nothing beside their price.' : now0.off ? 'The Master switched charges on again.' : 'The Master changed the charges. They count for trades from now on.'); } }
        if (m.vol !== undefined) {
          const f = m.vol === null ? this.usual.fut : num(m.vol?.fut), o = m.vol === null ? this.usual.opt : num(m.vol?.opt); if (f == null || o == null || f < 500 || f > TURNOVER_MOST.fut || o < 1000 || o > TURNOVER_MOST.opt) return no(`Traded value a day: futures ₹500 to ${TURNOVER_MOST.fut.toLocaleString('en-IN')} crore, options ₹1,000 to ${TURNOVER_MOST.opt.toLocaleString('en-IN')} crore.`);
          if (f !== this.vol.fut || o !== this.vol.opt) { if (f === this.usual.fut && o === this.usual.opt) delete s.conf.vol; else s.conf.vol = { fut: Math.round(f), opt: Math.round(o) }; this.resize(); this.say('comp', `The Master set the size of the market: about ${inr(this.vol.fut)} crore a day in futures and ${inr(this.vol.opt)} crore in options.`); }
        }
        if (typeof m.alone === 'boolean' && m.alone !== !!s.conf.alone) { if (m.alone) s.conf.alone = true; else delete s.conf.alone; if (s.st !== 'lobby') this.say('comp', m.alone ? `From now on the market also goes on while nobody is connected, for up to ${ALONE} market days.` : 'From now on the market waits again while nobody is connected.'); }
        if (typeof m.timer === 'boolean') { s.conf.breakMs = m.timer ? BREAK_MS : 0; if (!m.timer && s.clock.until != null && s.st === 'live' && !this.real) s.clock.until = Math.min(s.clock.until, now); }
        return m.hours === 'real' || m.hours === 'own' ? this.setTime(m.hours === 'real', now) : { ok: true, msg: 'Saved.' };
      }
    }
    return no('Unknown request.');
  }
  /** What the Master can still change of a market in another currency while it is played: the commission and the contracts of an average day. The rate, the size of a lot
   *  and the margin stay as they were at the start, so every trade of the competition counts the same. */
  private setFx(m: any): string | null {
    const f = this.s.conf.fx; if (!f) return 'This market has no such settings.'; const L = fxLimits(this.W.def), was = { ...f };
    for (const k of ['fee', 'volume'] as const) if (m?.[k] != null) { const v = num(m[k]), [a, b] = L[k]; if (v == null || v < a || v > b) return k === 'fee' ? `The commission of one lot: $${a} to $${b}.` : `Contracts a day: ${a.toLocaleString('en-IN')} to ${b.toLocaleString('en-IN')}.`; f[k] = k === 'fee' ? r2(v) : Math.round(v); }
    if (f.fee !== was.fee) { this.W.fee = f.fee * f.rate / this.W.parts; this.say('comp', f.fee ? `The commission is $${f.fee} for one lot and one side from now on.` : 'There is no commission from now on.'); }
    if (f.volume !== was.volume) { this.resize(); this.say('comp', `The Master set the size of the market: about ${f.volume.toLocaleString('en-IN')} contracts a day.`); } return null;
  }
  /** The end: every open position is valued at the last price, the ranking is final. */
  private finish(now: number, text: string) {
    const s = this.s; s.st = 'ended'; s.clock.until = null; s.endedAt = now; s.plan = [];
    for (const A of Object.values(s.accts)) if (!A.out) { this.squareAtLast(A, 'Competition ended'); this.even(A); }
    s.asks = {}; s.results = this.rows(); s.bv++;
    const win = (g: Group) => { const r = s.results!.find(x => x.group === g && x.rank === 1 && x.n > 0); return r ? `${r.name} ${r.ret > 0 ? '+' : r.ret < 0 ? '−' : ''}${Math.abs(r.ret).toFixed(2)}% (${GROUPS[g]})` : ''; }, w = (['retail', 'inst', 'control'] as Group[]).map(win).filter(Boolean).join(' · ');
    this.say('comp', text + (w ? ` Best: ${w}.` : ''));
  }

  // ---------------------------------------------------------------- orders
  private contract(x: any): Inst | string {
    if (x?.type === 'FUT') return { type: 'FUT' }; if (!this.W.def.options || (x?.type !== 'CE' && x?.type !== 'PE')) return 'Unknown contract.';
    const K = Number(x.K), exp = Number(x.exp), last = this.E.d.last; if (!(K > 0) || K % 50 !== 0 || Math.abs(K - last) > 3000) return 'This strike cannot be traded now.';
    if (!this.P.expiries().some(e => e.d === exp) || this.P.T(exp) <= 0) return 'This expiry is over. Choose another one.'; return { type: x.type, K, exp };
  }
  private order(A: Acct, x: any): Reply {
    const inst = this.contract(x.inst); if (typeof inst === 'string') return no(inst);
    const side: Side | null = x.side === 1 || x.side === -1 ? x.side : null; if (!side) return no('Choose Buy or Sell.');
    const lots = this.units(x.lots, 1, this.mostLots); if (lots == null) return no(this.W.inr ? `Enter 1 to ${MAX_ORDER_LOTS} lots.` : this.between(1, this.mostLots));
    const type = x.type as Order['type']; if (type !== 'MKT' && type !== 'LMT' && type !== 'SL') return no('Unknown order type.');
    if ((A.tool.lab?.quiet ?? 0) > this.step) return no('You started a market event: you can trade again 1 minute after it.');
    if (A.wind) { const had = A.pos[keyOf(inst)]?.q ?? 0; if (Math.sign(had) !== -side || lots * this.s.conf.lot > Math.abs(had)) return no(this.barred(A)!); }
    const worst = x.worst == null ? null : num(x.worst); if (worst != null && (type !== 'MKT' || !(worst > 0))) return no('The worst price belongs to a market order: enter a price above 0.'); if (worst != null && this.barred(A)) return no(this.barred(A)!);
    if (A.orders.length >= MOST.orders) return no(`At most ${MOST.orders} orders can wait at the same time.`);
    const lot = this.s.conf.lot, fut = inst.type === 'FUT', q = this.quoteOf(inst), px = num(x.px), trig = num(x.trig), opt = (v: unknown) => { const y = num(v); return y != null && y > 0 ? y : null; };
    if (type === 'LMT' && !(px! > 0)) return no('Enter a limit price.');
    if (type === 'SL') { if (!(trig! > 0)) return no('Enter a trigger price.'); if (side > 0 ? trig! <= q.ltp : trig! >= q.ltp) return no(side > 0 ? 'A buy stop order needs a trigger above the LTP.' : 'A sell stop order needs a trigger below the LTP.'); }
    if (fut && ((type === 'LMT' && Math.abs(px! / q.ltp - 1) > 0.1) || (type === 'SL' && Math.abs(trig! / q.ltp - 1) > 0.1))) return no('The price is more than 10% away from the market.');
    let ref = type === 'LMT' ? px! : type === 'SL' ? trig! : side > 0 ? q.ask : q.bid; const qty = lots * lot;
    if (type === 'MKT') {                                       // a large order gets a worse price than the first one shown: the money check uses that price
      const at = inst.type === 'FUT' ? this.E.estimate(side, Math.min(lots, this.like(300))) : this.O.estimate(inst, side, lots); if (at != null) ref = at;
    }
    const bad = this.poor(A, inst, side, qty, ref) ?? this.tooMany(A, inst, side, lots); if (bad) return no(bad);
    // resting futures orders can all be filled at once: together they must fit the margin and the limits too
    if (fut) { const wait = this.waiting(A, side); if (wait) { const b2 = this.poor(A, inst, side, qty + wait * lot, ref) ?? this.tooMany(A, inst, side, lots + wait); if (b2) return no(`Together with your waiting orders: ${b2}`); } }
    const o: Order = { id: A.nid, inst, side, qty, lots, type, ...(type === 'LMT' ? { px: fut ? Math.round(px!) : r2(px!) } : {}), ...(type === 'SL' ? { trig: trig! } : {}), ...(worst != null ? { worst: fut ? Math.round(worst) : r2(worst) } : {}), ...(fut && type === 'MKT' && x.from != null && Math.abs(num(x.from)! / q.ltp - 1) < 0.01 ? { from: num(x.from)! } : {}), tgt: opt(x.tgt), sl: opt(x.sl), ulTP: opt(x.ulTP), ulSL: opt(x.ulSL), t: this.P.stamp(), src: String(x.src ?? '').slice(0, 40) };
    const wrong = this.badExits(o, ref, q.delta); if (wrong) return no(wrong);
    A.nid++; A.ver++;
    if (type === 'MKT' || (fut && type === 'LMT' && this.roles[A.role].burst != null && this.E.lotsTo(side, o.px!) > 0)) { if (type === 'LMT') o.hot = 1; this.go(A, o); return this.said(A, o); }
    A.orders.push(o); this.s.look = 1; if (fut && type === 'LMT') { this.rest(A, o); this.settle(); } return { ok: true, id: o.id, msg: A.orders.includes(o) ? 'Order placed.' : 'Order filled.' };
  }
  /** The answer to an order that takes lots at once. */
  private said(A: Acct, o: Order): Reply {
    const all = o.all ?? o.lots, done = o.done ?? 0, on = A.orders.includes(o), avg = done ? p2(o.val! / done) : '';
    if (done >= all) return { ok: true, id: o.id, msg: `Filled at ${avg}.` };
    if (!on) return done ? { ok: true, id: o.id, msg: `${this.W.n(done)} of ${this.W.lots(all)} filled at ${avg}. ${A.note?.text.split('. ').slice(1).join('. ') ?? ''}`.trim() } : no(A.note?.text ?? 'The order was cancelled.');
    return { ok: true, id: o.id, msg: done ? `${this.W.n(done)} of ${this.W.lots(all)} filled at ${avg} so far. The rest follows.` : o.worst != null ? `Order sent. It waits: the price is beyond your worst price (${o.inst.type === 'FUT' ? fmt(o.worst) : p2(o.worst)}).` : 'Order sent. It fills as soon as somebody takes the other side.' };
  }
  /** Targets and stops must be on their right sides, or they would trigger at once. */
  private badExits(o: Order, ref: number, delta: number): string | null {
    const S = this.E.d.last, up = o.side * (delta || 1) > 0, fut = o.inst.type === 'FUT', tp = fut ? o.tgt ?? o.ulTP : o.tgt, sl = fut ? o.sl ?? o.ulSL : o.sl;
    if (tp && (o.side > 0 ? tp <= ref : tp >= ref)) return `The target must be ${o.side > 0 ? 'above' : 'below'} the entry (${ref.toFixed(2)}).`; if (sl && (o.side > 0 ? sl >= ref : sl <= ref)) return `The stop must be ${o.side > 0 ? 'below' : 'above'} the entry (${ref.toFixed(2)}).`;
    if (!fut && o.ulTP && (up ? o.ulTP <= S : o.ulTP >= S)) return `This trade gains when NIFTY ${up ? 'rises' : 'falls'}: the NIFTY target must be ${up ? 'above' : 'below'} ${fmt(S)}.`; if (!fut && o.ulSL && (up ? o.ulSL >= S : o.ulSL <= S)) return `The NIFTY stop must be ${up ? 'below' : 'above'} ${fmt(S)}.`;
    return null;
  }
  private cancel(A: Acct, id: number): Reply {
    const o = A.orders.find(x => x.id === id); if (!o) return no('That order no longer exists.');
    A.orders = A.orders.filter(x => x !== o); this.tidy(A); if (o.adv) this.recount(A); A.ver++; return { ok: true, msg: taking(o) && o.done ? `The rest is cancelled: ${this.W.n(o.done)} of ${this.W.lots(o.all ?? o.done)} ${o.exit ? 'closed' : 'filled'}.` : o.exit && taking(o) ? 'Exit stopped.' : o.exit ? (isTarget(o) ? 'Target removed.' : 'Stop removed.') : 'Cancelled.' };      // only this one: a target without a stop is allowed, and the other way round (0.35.0)
  }
  /** Closes a position, or `part` lots of it. One press is enough: it goes on until it is done. What is still being bought for it stops first. */
  private exit(A: Acct, key: string, part?: number): Reply {
    const p = A.pos[key]; if (!p) return no('That position is already closed.');
    if ((A.tool.lab?.quiet ?? 0) > this.step) return no('You started a market event: you can trade again 1 minute after it.');
    const lot = this.s.conf.lot, all = Math.abs(p.q) / lot, lots = part == null ? all : part, side = -Math.sign(p.q) as Side; if (lots < 1 || lots > all) return no(this.W.inr ? `Enter 1 to ${all} lots: that is what you hold.` : `Enter ${this.W.n(1)} to ${this.W.lots(all)}: that is what you hold.`);
    if (p.inst.type === 'FUT' && lots >= all) this.quiet(A, 'You closed the position.');
    if (lots >= all) for (const o of A.orders.slice()) if (!o.exit && taking(o) && keyOf(o.inst) === key) this.end(A, o);
    const old = A.orders.find(o => o.exit && o.type === 'MKT' && keyOf(o.inst) === key); if (old) { old.all = (old.done ?? 0) + lots; old.lots = lots; old.qty = lots * lot; A.ver++; this.fillUp(A, old); return this.left(A, old, lots, all); }
    const o: Order = { id: A.nid++, inst: p.inst, side, qty: lots * lot, lots, type: 'MKT', exit: true, why: 'Manual exit', t: this.P.stamp() }; this.go(A, o); return this.left(A, o, lots, all);
  }
  /** Everything of this player that would go on trading futures by itself stops: quotes, and advanced orders. */
  private quiet(A: Acct, why: string) {
    const names: string[] = [], q = A.tool.mm; if (q?.on) { q.on = false; q.why = why; names.push('Quotes'); for (const r of this.E.ordersOf(own(A.uid))) if (r.tag === 'mm') this.E.cancel(r.id); }
    for (const x of A.adv ?? []) if (going(x)) { x.st = 'off'; x.why = why; this.clear(A, x); names.push(advName(x)); } if (names.length) { this.shelf(A); this.tell(A, `Stopped: ${names.join(', ')}. ${why}`, false); }
  }
  private left(A: Acct, o: Order, lots: number, all: number): Reply { return !A.orders.includes(o) ? { ok: true, msg: lots >= all ? 'Closed at market.' : `${this.W.lots(lots)} closed at market.` } : { ok: true, id: o.id, msg: `Exiting: ${this.W.n(o.done ?? 0)} of ${this.W.lots(o.all ?? lots)} closed. The rest follows.` }; }
  private exitAll(A: Acct, cancel: boolean): Reply {
    const k = Object.keys(A.pos); if (cancel) { for (const o of A.orders.slice()) if (!o.exit) { if (taking(o)) this.end(A, o); else A.orders = A.orders.filter(x => x !== o); } this.quiet(A, 'Cancelled by you.'); this.tidy(A); A.ver++; }
    if (!k.length) return cancel ? { ok: true, msg: 'All waiting orders are cancelled.' } : no('You have no open position.');
    let bad: Reply | null = null; for (const x of k) { const r = this.exit(A, x); if (!r.ok) bad = r; } const left = Object.keys(A.pos).length;
    return bad ?? { ok: true, msg: left ? `Closing ${left} position${left === 1 ? '' : 's'}. The rest follows.` : 'All positions closed at market.' };
  }

  // ---------------------------------------------------------------- advanced orders: only for players with a role
  /** Why this player cannot use them now (null: he can). A retail trader never can, whatever he sends. */
  private barred(A: Acct): string | null {
    if (A.wind) return `The Master took your role back. You can close your open positions; then your Retail account starts with ${inr(A.wind.cap)}.`;
    return this.roles[A.role].tools.includes('adv') ? null : `${an(A.role, true)} does not have advanced orders.`;
  }
  private advanced(A: Acct, m: any): Reply {
    const bar = this.barred(A), op = String(m.op ?? 'new'); if (bar) return no(bar); if (op === 'new') return this.newAdv(A, m);
    const x = A.adv?.find(y => y.id === Number(m.id) && going(y)); if (!x) return no('That order is over already.'); const name = advName(x), kids = () => A.orders.filter(o => o.adv === x.id);
    if (op === 'cancel') { x.st = 'off'; x.why = 'Cancelled by you.'; this.clear(A, x); this.shelf(A); return { ok: true, msg: `${name} cancelled: ${this.W.n(x.done)} of ${this.W.lots(x.lots)} done.` }; }
    if (op === 'pause') { if (x.st === 'paused') return no('It is paused already.'); x.st = 'paused'; x.why = ''; x.at = this.step; x.vp = this.dayVol(); for (const o of kids()) o.off = 1; this.tidy(A); A.ver++; return { ok: true, msg: `${name} paused: nothing of it stands in the book.` }; }
    if (op === 'resume') {
      if (x.st !== 'paused') return no('It is not paused.'); x.st = 'on'; for (const o of kids()) delete o.off; const bad = x.exit ? null : this.room(A, x.side); if (bad) { x.st = 'paused'; for (const o of kids()) o.off = 1; return no(bad); }
      if (x.to != null) { const by = this.step - x.at!; x.from! += by; x.to = Math.max(this.step + SPC, Math.min(x.to + by, this.dayNo * this.W.steps + this.daySteps)); x.v0! += this.dayVol() - x.vp!; }      // the pause does not count, neither its time nor its volume
      for (const o of kids()) this.stand(A, o); A.ver++; return { ok: true, msg: `${name} goes on.` };
    }
    if (op !== 'edit') return no('Unknown request.');
    const y = JSON.parse(JSON.stringify(x)) as Adv, bad = this.shape(A, y, m) ?? (y.exit ? this.tooFar(A, y, x.lots - x.done) : this.more(A, x.side, y.lots - x.lots)); if (bad) return no(bad);
    const was = JSON.stringify([x.px, x.show, x.vary, x.p1, x.p2, x.n, x.lots]), same = was === JSON.stringify([y.px, y.show, y.vary, y.p1, y.p2, y.n, y.lots]); for (const k of Object.keys(x)) delete (x as unknown as Record<string, unknown>)[k]; Object.assign(x, y);
    if (!same && x.k === 'lad') { A.orders = A.orders.filter(o => o.adv !== x.id); this.tidy(A); this.lay(A, x); } else if (!same && x.k === 'ice') { for (const r of this.E.ordersOf(own(A.uid))) if (r.tag === 'a' + x.id) this.E.cancel(r.id); if (x.st === 'on') this.iceberg(A, x); }
    this.settle(); A.ver++; return { ok: true, msg: `${name} changed.` };
  }
  private newAdv(A: Acct, m: any): Reply {
    const k = m.k as AdvKind, side: Side | null = m.side === 1 || m.side === -1 ? m.side : null; if (!Object.prototype.hasOwnProperty.call(ADV_NAMES, k)) return no('Unknown order type.'); if (!side) return no('Choose Buy or Sell.');
    if ((A.tool.lab?.quiet ?? 0) > this.step) return no('You started a market event: you can trade again 1 minute after it.'); if ((A.adv ?? []).filter(going).length >= MOST.adv) return no(`At most ${MOST.adv} advanced orders at the same time.`);
    const x: Adv = { id: A.nid, k, side, lots: 0, done: 0, val: 0, st: 'on', why: '', t: this.P.stamp(), ...(m.exit ? { exit: 1 as const } : {}) }, bad = this.shape(A, x, m) ?? (x.exit ? this.tooFar(A, x, 0) : this.more(A, side, x.lots)); if (bad) return no(bad);
    if (k === 'lad' && A.orders.length + x.n! > MOST.orders) return no(`At most ${MOST.orders} orders can wait at the same time.`);
    A.nid++; A.ver++; (A.adv ??= []).unshift(x); this.shelf(A); if (x.exit && k !== 'lad') { this.trim(A, 'FUT'); this.tidy(A); } if (k === 'lad') this.lay(A, x); else if (k === 'ice') this.iceberg(A, x); this.settle();
    const what = `${side > 0 ? 'buy' : 'sell'} ${this.W.lots(x.lots)}`; return { ok: true, id: x.id, msg: k === 'ice' ? `Iceberg placed: ${what} at ${fmt(x.px!)}, showing ${this.W.n(x.show!)}.` : k === 'lad' ? `Ladder placed: ${what} in ${x.n} orders from ${fmt(x.p1!)} to ${fmt(x.p2!)}.` : `${ADV_NAMES[k]} started: ${what} over ${Math.round((x.to! - x.from!) / SPC)} minutes.` };
  }
  /** `n` more lots than already wait: do they fit the money and the limit of the role? */
  private more(A: Acct, side: Side, n: number): string | null { if (!(n > 0)) return null; const all = this.waiting(A, side) + n, F: Inst = { type: 'FUT' }; return this.poor(A, F, side, all * this.s.conf.lot, this.E.d.last) ?? this.tooMany(A, F, side, all); }
  /** An order that only closes cannot close more than is held and not being closed already. `mine`: what it covers now. */
  private tooFar(A: Acct, x: Adv, mine: number): string | null {
    const p = A.pos.FUT, held = p && Math.sign(p.q) === -x.side ? Math.abs(p.q) / this.s.conf.lot : 0, free = held - this.advOut(A, 'FUT') + mine; if (!held) return 'You hold no futures that this order could close.';
    return x.lots - x.done <= free ? null : free > 0 ? `Enter at most ${this.W.lots(x.done + free)}: the rest of your position is already being closed.` : 'Your advanced exits already cover the whole position.';
  }
  /** Reads the details of an advanced order from a request; what a change does not name stays. Gives back what is wrong. */
  private shape(A: Acct, x: Adv, m: any): string | null {
    const W = this.W, show0 = this.like(MOST.show), R = this.roles[A.role], L = this.E.d.last, most = R.maxLots! * 2, lots = m.lots == null && x.lots ? x.lots : this.units(m.lots, 2, most), near = (v: unknown) => { const p = num(v); return p != null && p > 0 && Math.abs(p / L - 1) <= 0.05 ? Math.round(p) : null; };
    if (lots == null) return W.inr ? `Enter 2 to ${most.toLocaleString('en-IN')} lots.` : this.between(2, most); if (lots <= x.done) return `${W.lots(x.done)} are done already. Enter more than that, or cancel the rest.`; x.lots = lots;
    if (x.k === 'ice') {
      const px = m.px == null ? x.px ?? null : near(m.px), show = m.show == null ? x.show ?? null : this.units(m.show, 1, show0); if (px == null) return 'Enter a price within 5% of the market.'; if (show == null || show > lots) return `Show ${W.n(1)} to ${W.inr ? `${Math.min(MOST.show, lots)} lots` : W.lots(Math.min(show0, lots))}.`;
      if (m.px != null && this.E.lotsTo(x.side, px) > 0) return `An iceberg waits in the book: its price must be ${x.side > 0 ? 'below' : 'above'} the market (${fmt(L)}).`; x.px = px; x.show = show; if (m.vary != null) { if (m.vary) x.vary = 1; else delete x.vary; } return null;
    }
    if (x.k === 'lad') {
      const a = m.p1 == null ? x.p1 ?? null : near(m.p1), b = m.p2 == null ? x.p2 ?? null : near(m.p2), n = m.n == null ? x.n ?? null : int(m.n, 2, MOST.rungs); if (a == null || b == null) return 'Enter a first and a last price within 5% of the market.'; if (n == null) return `Enter 2 to ${MOST.rungs} orders.`;
      if (lots - x.done < n) return `${n} orders need at least ${W.inr ? `${n} lots` : W.lots(n)}.`; if (!rungs(a, b, n, lots - x.done)) return `The prices are too close together: ${n} orders need at least ${n - 1} points from the first to the last.`; x.p1 = a; x.p2 = b; x.n = n; return null;
    }
    const w = m.worst === undefined ? x.worst ?? null : m.worst == null || m.worst === '' ? null : near(m.worst); if (w == null && m.worst != null && m.worst !== '') return 'The worst price must be within 5% of the market, or empty.'; if (w == null) delete x.worst; else x.worst = w;
    if (m.mins == null && x.to != null) return null; const left = Math.floor((this.daySteps - this.inDay) / SPC), mins = int(m.mins, 2, 240); if (left < 2) return 'The market closes in a moment.'; if (mins == null) return 'Enter 2 to 240 market minutes.'; if (mins > left) return `Only ${left} market minutes are left today.`;
    const least = x.exit || !R.pace ? 0 : Math.ceil((lots - x.done) / (R.pace * 60)); if (mins < least) return `${W.lots(lots - x.done)} need at least ${least} minutes: ${an(A.role)} takes at most ${W.inr ? `${R.pace * 60} lots` : W.lots(R.pace * 60)} a minute.`;
    x.base = x.done; x.from = this.step; x.to = this.step + mins * SPC; x.v0 = this.dayVol(); return null;
  }
  /** The orders of a ladder, one by one, for what is still missing. */
  private lay(A: Acct, x: Adv) {
    const lot = this.s.conf.lot, L = rungs(x.p1!, x.p2!, x.n!, x.lots - x.done)!.map(([px, lots]): Order => ({ id: A.nid++, inst: { type: 'FUT' }, side: x.side, qty: lots * lot, lots, type: 'LMT', px, adv: x.id, t: this.P.stamp(), src: 'Ladder', ...(x.exit ? { exit: true, why: 'Ladder' } : {}), ...(x.st === 'paused' ? { off: 1 as const } : {}) }));
    A.orders.push(...L); if (x.exit) { this.trim(A, 'FUT'); this.tidy(A); } for (const o of L) if (!o.off && A.orders.includes(o)) this.stand(A, o);
  }
  /** A waiting order goes (back) to the market: into the book, or, when somebody already offers its price or a better one, it takes that first. */
  private stand(A: Acct, o: Order) {
    this.s.look = 1; if (o.inst.type !== 'FUT' || o.type !== 'LMT') return;
    if (this.open && this.E.lotsTo(o.side, o.px!) > 0) { this.s.on = (this.s.on ?? 0) + 1; o.hot = 1; o.at = this.s.on; o.all ??= o.lots + (o.done ?? 0); o.done ??= 0; o.val ??= 0; this.fillUp(A, o); } else this.rest(A, o); this.settle();
  }
  /** One ordinary order: pause it, let it go on, change its price or its lots. */
  private single(A: Acct, m: any): Reply {
    const bar = this.barred(A), op = String(m.op ?? ''), o = A.orders.find(x => x.id === Number(m.id)), lot = this.s.conf.lot; if (bar) return no(bar); if (!o) return no('That order no longer exists.'); const fixed = o.exit && !o.adv && !taking(o);
    if (op === 'pause') { if (fixed) return no('A target or a stop cannot be paused: move it or remove it.'); if (o.off) return no('It is paused already.'); o.off = 1; this.tidy(A); A.ver++; return { ok: true, msg: 'Paused: it waits until you let it go on.' }; }
    if (op === 'resume') { if (!o.off) return no('It is not paused.'); delete o.off; const q = this.quoteOf(o.inst), bad = o.exit ? null : o.inst.type === 'FUT' ? this.room(A, o.side) : this.poor(A, o.inst, o.side, o.qty, o.px ?? o.trig ?? (o.side > 0 ? q.ask : q.bid)); if (bad) { o.off = 1; return no(bad); } if (!taking(o)) this.stand(A, o); A.ver++; return { ok: true, msg: 'It goes on.' }; }
    if (op !== 'edit') return no('Unknown request.'); const lots = m.lots == null ? null : this.units(m.lots, 1, this.mostLots), done = o.done ?? 0;
    if (m.lots != null) {
      if (fixed) return no('A target and a stop always cover the whole position.'); if (lots == null) return no(this.between(1, this.mostLots)); if (lots <= done) return no(`${this.W.lots(done)} are filled already. Enter more than that, or cancel the rest.`); const more = lots - done - o.lots;
      if (more > 0) { const bad = o.exit ? (more > Math.abs(A.pos[keyOf(o.inst)]?.q ?? 0) / lot - (o.adv ? this.advOut(A, 'FUT') : o.lots) ? 'That is more than you hold.' : null) : o.inst.type === 'FUT' ? this.more(A, o.side, more) : this.poor(A, o.inst, o.side, (lots - done) * lot, o.px ?? this.quoteOf(o.inst).ask); if (bad) return no(bad); }
    }
    if (m.price != null) { const r = this.move(A, o.id, { price: m.price }); if (!r.ok) return r; } if (m.worst !== undefined && o.type === 'MKT') { const w = m.worst === null || m.worst === '' ? null : num(m.worst); if (w == null) delete o.worst; else o.worst = o.inst.type === 'FUT' ? Math.round(w) : r2(w); }
    if (lots != null && A.orders.includes(o)) { const up = lots - done > o.lots; o.lots = lots - done; o.qty = o.lots * lot; if (o.all != null || done) o.all = lots; if (up && o.inst.type === 'FUT' && o.type === 'LMT' && !o.hot && !o.off) { for (const r of this.E.ordersOf(own(A.uid))) if (!r.tag && r.ref === o.id) this.E.cancel(r.id); this.rest(A, o); this.settle(); } else this.tidy(A); if (o.exit) this.trim(A, keyOf(o.inst)); this.recount(A); }      // fewer lots keep their place in the queue, more go to its end
    A.ver++; return { ok: true, msg: 'Order changed.' };
  }
  /** Every waiting or filling order of one side, or of both. The targets and stops of open positions stay: without them a position would be unprotected. */
  private cancelAll(A: Acct, side: Side | null): Reply {
    let n = 0; for (const o of A.orders.slice()) if (!o.adv && (!o.exit || taking(o)) && (!side || o.side === side)) { n++; if (taking(o)) this.end(A, o); else A.orders = A.orders.filter(x => x !== o); }
    for (const x of A.adv ?? []) if (going(x) && (!side || x.side === side)) { n++; x.st = 'off'; x.why = 'Cancelled by you.'; this.clear(A, x); } this.shelf(A); this.tidy(A);
    return n ? { ok: true, msg: `${n} order${n === 1 ? '' : 's'} cancelled. Targets and stops of open positions stay.` } : no(side ? `No ${side > 0 ? 'buy' : 'sell'} order is waiting.` : 'No order is waiting.');
  }
  /** Out of the futures position and into the opposite one of the same size, with one order. */
  private reverse(A: Acct): Reply {
    const bar = this.barred(A), p = A.pos.FUT, lot = this.s.conf.lot, F: Inst = { type: 'FUT' }; if (bar) return no(bar); if (!p) return no('You hold no futures.'); if ((A.tool.lab?.quiet ?? 0) > this.step) return no('You started a market event: you can trade again 1 minute after it.');
    const n = Math.abs(p.q) / lot, side = -Math.sign(p.q) as Side, bad = this.poor(A, F, side, 2 * n * lot, this.E.d.last) ?? this.tooMany(A, F, side, 2 * n); if (bad) return no(bad);
    this.quiet(A, 'You reversed the position.'); for (const o of A.orders.slice()) if (taking(o) && o.inst.type === 'FUT') this.end(A, o); A.orders = A.orders.filter(o => !(o.exit && o.inst.type === 'FUT')); this.tidy(A);      // its target and stop belonged to the old position
    const o: Order = { id: A.nid++, inst: F, side, qty: 2 * n * lot, lots: 2 * n, type: 'MKT', t: this.P.stamp(), src: 'Reverse' }; this.go(A, o);
    return A.orders.includes(o) ? { ok: true, id: o.id, msg: `Reversing: ${this.W.n(o.done ?? 0)} of ${this.W.lots(2 * n)} done. The rest follows.` } : { ok: true, id: o.id, msg: `Reversed: you are ${side > 0 ? 'long' : 'short'} ${this.W.lots(n)} now.` };
  }
  /** A stop that follows the price at a distance in NIFTY points; null: it stays where it is now. */
  private trailing(A: Acct, k: string, dist: number | null): Reply {
    const bar = this.barred(A), p = A.pos[k], old = this.stopOf(A, k); if (bar) return no(bar); if (!p) return no('That position is already closed.'); if (dist == null) { if (!old?.trail) return no('This stop does not follow the price.'); delete old.trail; A.ver++; return { ok: true, msg: 'The stop stays where it is now.' }; }
    if (dist < 1) return no('Enter a distance of 1 to 2,000 points.'); const up = gainsUp(p.inst.type, p.q), L = this.E.d.last, at = L - (up ? dist : -dist), was = !old ? null : old.type === 'ULX' ? old.lvl! : p.inst.type === 'FUT' ? old.trig! : null, v = was == null ? at : up ? Math.max(at, was) : Math.min(at, was);
    this.put(A, k, { sl: { v } }); const o = this.stopOf(A, k); if (o) o.trail = { d: dist, top: L }; return { ok: true, msg: `The stop follows the price ${dist} points behind; now at ${fmt(v)}.` };
  }

  // ---------------------------------------------------------------- tools and controls of the roles
  private tool(A: Acct, m: any): Reply {
    if (A.wind) return no(this.barred(A)!); const R = this.roles[A.role], W = this.W, t = A.tool, kind = String(m.t ?? '');
    const drop = (tag: string) => { for (const r of this.E.ordersOf(own(A.uid))) if (r.tag === tag) this.E.cancel(r.id); };
    if (kind === 'program' || kind === 'iceberg') return no(R.tools.includes('adv') ? 'This page is older than the server. Refresh it: icebergs and orders over time are in the new panel.' : `${an(A.role, true)} does not have this tool.`);
    if (kind === 'quotes' && R.tools.includes('quotes')) {
      if (m.stop) { if (t.mm) { t.mm.on = false; t.mm.why = 'Stopped by you.'; } drop('mm'); A.ver++; return { ok: true, msg: 'Quotes withdrawn. Your inventory stays open.' }; }
      const biggest = this.like(50), gap = int(m.gap, 1, 25), size = this.units(m.size, 1, biggest), levels = int(m.levels, 1, 5), max = this.units(m.max, 5 * W.parts, R.maxLots!); if (gap == null) return no('Distance: 1 to 25 points from the price.'); if (size == null) return no(`Size: ${W.n(1)} to ${W.lots(biggest)} at each price.`); if (levels == null) return no('1 to 5 prices on each side.'); if (max == null) return no(`Inventory limit: 5 to ${W.inr ? `${R.maxLots} lots` : W.lots(R.maxLots!)}.`);
      t.mm = { on: true, gap, size, levels, max, lean: m.lean !== false, why: '' }; A.ver++; return { ok: true, msg: `Quoting ${W.inr ? `${size} lots` : W.lots(size)} × ${levels} on both sides, ${gap} point${gap === 1 ? '' : 's'} from the price.` };
    }
    if (['vol', 'event', 'lab'].includes(kind) && (R.tools as string[]).includes(kind)) { const lock = this.asleep(A); if (lock) return no(lock); return kind === 'vol' ? this.setVol(A, m) : kind === 'event' ? this.setEvent(A, m) : this.setLab(A, m); }
    return no(`${an(A.role, true)} does not have this tool.`);
  }
  /** To everybody, without the name of who did it: roles stay hidden. The Master reads the name. */
  private announce(p: Omit<Plan, 'at'>, note: string, steps = NOTICE_STEPS) { const A = this.s.accts[p.by]; if (p.ctl?.vol != null && this.W.prices) this.s.mins.lv = p.ctl.vol; this.s.plan.push({ ...p, at: this.step + steps }); this.say('ctl', note[0].toUpperCase() + note.slice(1), A ? `${A.name}: ${note}` : note); }
  private setVol(A: Acct, m: any): Reply {
    const level = String(m.level) as VolLevel; if (!Object.prototype.hasOwnProperty.call(VOL_LEVELS, level)) return no('Choose Calm, Normal or Active.');
    const v = A.tool.vol, wait = v ? VOL_EVERY_MIN * SPC - (this.step - v.at) : 0; if (wait > 0) return no(`One change in ${VOL_EVERY_MIN} market minutes. The next one is possible in ${Math.ceil(wait / SPC)}.`);
    A.tool.vol = { level, at: this.step }; A.ver++; this.announce({ kind: 'vol', ctl: { vol: VOL_LEVELS[level] }, by: A.uid, text: `Background volatility is ${level} now.` }, `background volatility goes to ${level} at ${this.when(NOTICE_STEPS)}.`);
    return { ok: true, msg: `Announced. It changes in 2 market minutes.` };
  }
  private setEvent(A: Acct, m: any): Reply {
    const ev = String(m.ev) as EventKind; if (!Object.prototype.hasOwnProperty.call(EVENT_NAMES, ev)) return no('Choose an event.');
    const day = this.dayNo, e = A.tool.ev && A.tool.ev.day === day ? A.tool.ev : { day, n: 0, at: -99999 }; if (e.n >= EVENTS_A_DAY) return no(`${EVENTS_A_DAY} events a day. You have used them.`);
    const wait = EVENT_GAP_MIN * SPC - (this.step - e.at); if (wait > 0) return no(`Events need ${EVENT_GAP_MIN} market minutes between them. The next one is possible in ${Math.ceil(wait / SPC)}.`);
    A.tool.ev = { day, n: e.n + 1, at: this.step }; A.ver++; this.announce({ kind: 'event', ev, dir: 0, by: A.uid, text: `${EVENT_NAMES[ev]} is out.` }, `${EVENT_NAMES[ev].toLowerCase()} is expected at ${this.when(NOTICE_STEPS)}. The direction is not known.`);
    return { ok: true, msg: 'Announced. It comes in 2 market minutes; the market decides the direction.' };
  }
  private setLab(A: Acct, m: any): Reply {
    if (m.ctl && typeof m.ctl === 'object') {
      const c: Partial<Controls> = {}, said: string[] = [], lim: Record<string, [number, number, string]> = { mm: [0.3, 2, 'market makers'], hfAgg: [0, 2, 'hedge funds'], bp: [0, 2, 'big institutions'], fomo: [0, 2, 'retail crowd'], vol: [0.3, 2, 'background volatility'], news: [0, 2, 'news'], events: [0, 2, 'sudden moves'] };
      for (const k of Object.keys(lim)) if (k in m.ctl) { const v = num(m.ctl[k]); if (v == null || v < lim[k][0] || v > lim[k][1]) return no(`${lim[k][2]}: ${lim[k][0] * 100}% to ${lim[k][1] * 100}%.`); if (k === 'hfAgg') { c.hfOn = v > 0; c.hfAgg = Math.max(0.1, v); } else (c as Record<string, number>)[k] = v; said.push(`${lim[k][2]} ${Math.round(v * 100)}%`); }
      if (m.ctl.reset) { Object.assign(c, NORMAL); said.length = 0; said.push('everything back to normal'); } if (!said.length) return no('Nothing to change.');
      this.announce({ kind: 'ctl', ctl: c, by: A.uid, text: `Market Lab: ${said.join(', ')}.` }, `Market Lab: ${said.join(', ')} from ${this.when(NOTICE_STEPS)}.`); A.ver++; return { ok: true, msg: 'Announced. It changes in 2 market minutes.' };
    }
    const ev = String(m.ev ?? ''), dir: Side | null = m.dir === 1 || m.dir === -1 ? m.dir : null, names: Record<string, string> = { ...EVENT_NAMES, program: 'A big institution starts to trade', hunt: 'A hedge fund goes after the stops' }; if (!names[ev] || !dir) return no('Unknown Market Lab action.');
    if (Object.keys(A.pos).length || A.orders.length) return no('Close your positions and orders first: you choose the direction of this event, so you cannot hold a position while it comes.');
    if (this.s.plan.some(p => p.by === A.uid && p.kind !== 'ctl')) return no('One event at a time. The last one is still to come.');
    A.tool.lab = { quiet: this.step + NOTICE_STEPS + SPC }; A.ver++; this.announce(ev === 'program' || ev === 'hunt' ? { kind: 'cmd', cmd: ev, dir, by: A.uid, text: names[ev] } : { kind: 'event', ev: ev as EventKind, dir, by: A.uid, text: `Market Lab: ${names[ev].toLowerCase()} is out.` }, `Market Lab: ${names[ev].toLowerCase()}, expected at ${this.when(NOTICE_STEPS)}. The direction is not known.`);
    return { ok: true, msg: 'Announced (without the direction). It comes in 2 market minutes. You can trade again 1 minute after it.' };
  }

  // ================================================================ what people see
  equity(A: Acct) { return this.money(A).equity; }
  /** Ranking: percent on the capital of the present role, inside the player's group. Whoever has not traded stands last. */
  rows(): Row[] {
    const all: Row[] = Object.values(this.s.accts).filter(A => !(A.out === 'removed' && !A.n)).map(A => { const eq = A.out ? A.cap + (A.real - A.ch - A.base) : this.equity(A); return { uid: A.uid, name: A.name, role: A.role, group: ROLES[A.role].group, eq: r2(eq), cap: A.cap, ret: Math.round((eq / A.cap - 1) * 1e5) / 1e3, n: A.n - A.n0, rank: 0, ...(A.out ? { out: A.out } : {}), ...(A.adm && this.s.st !== 'ended' ? { adm: true as const } : {}) }; });
    const g: Record<string, number> = {}; all.sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || b.ret - a.ret || a.name.localeCompare(b.name)); for (const r of all) r.rank = g[r.group!] = (g[r.group!] ?? 0) + 1; return all;
  }
  /** The ranking as this person may see it. Before the end nobody but the Master learns another player's role or capital: one list of all, by
   *  result. (nulls: the screen knows about hidden roles; one from before 0.36.0 gets the same in words it can read.) */
  private board(w: Who, nulls: boolean): Row[] {
    const all = this.s.results ?? this.rows(); if (w.admin || this.s.st === 'ended') return all;
    return all.slice().sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || b.ret - a.ret || a.name.localeCompare(b.name)).map((r, i) => (r.uid === w.uid ? { ...r, place: i + 1 } : { uid: r.uid, name: r.name, ret: r.ret, n: r.n, rank: i + 1, place: i + 1, ...(r.out ? { out: r.out } : {}), ...(r.adm ? { adm: r.adm } : {}), ...(nulls ? { role: null, group: null, eq: null, cap: null } : { role: 'retail' as Role, group: 'retail' as Group, eq: 0, cap: 0 }) }));
  }
  /** The ranking's version: it moves on with the clock (every 5 steps) and at once with a trade or a new player. A screen that has
   *  this version already gets no new ranking. */
  get bn() { return this.s.bv * 1e6 + Math.floor(this.step / 5); }
  /** Who gained and who lost since the start: the sum of all lines is always zero. Before the end the players are one line for everybody but the
   *  Master: "Institutions (players)" in a small group would tell who has a role. */
  flows(open = true) {
    const lot = this.s.conf.lot * this.W.pv, d = this.E.d, by: Record<Group, { n: number; v: number }> = { retail: { n: 0, v: 0 }, inst: { n: 0, v: 0 }, control: { n: 0, v: 0 } };
    for (const A of Object.values(this.s.accts)) { const g = by[ROLES[A.role].group]; g.n++; g.v += A.gone + (A.out ? 0 : this.equity(A) - A.cap); }
    const W = this.O.worth(), opt = (b: Bot) => (DESKS as string[]).includes(b) ? W[b as Desk] : 0;
    const rows = open ? (Object.keys(by) as Group[]).filter(g => by[g].n).map(g => ({ k: g as string, name: `${GROUPS[g]} (players)`, v: r2(by[g].v) })) : [{ k: 'players', name: 'Players', v: r2(by.retail.v + by.inst.v + by.control.v) }];
    for (const b of BOTS) if (b !== 'om' || this.W.def.options) rows.push({ k: b, name: BOT_NAMES[b], v: r2((d.P[b][1] + d.P[b][0] * d.last) * lot + opt(b)) });
    rows.push({ k: 'ex', name: 'Exchange (charges)', v: r2(this.s.fees - this.s.cover) }); return rows;
  }
  /** The money that is in the market, ₹: the bots' capital (as large as the market they keep going) and the players'. */
  pot(open = true): [number, number | null] { const sum = (o: Record<string, number>) => Object.values(o).reduce((a, x) => a + x, 0), v = this.vol, bots = this.W.inr ? sum(BOT_CAPITAL) * v.fut / TURNOVER_1.fut + sum(DESK_CAPITAL) * v.opt / TURNOVER_1.opt : (sum(BOT_CAPITAL) - BOT_CAPITAL.om) / 65 * this.E.d.z * this.W.pv; return [Math.round(bots), open ? this.live().reduce((a, A) => a + A.cap, 0) : null]; }
  /** All the money there is minus what was put in: 0, always. (Checked by the tests after every step.) */
  leak() { let v = this.s.fees - this.s.cover - this.s.issued; const lot = this.s.conf.lot * this.W.pv, W = this.O.worth(); for (const A of Object.values(this.s.accts)) if (!A.out) v += this.equity(A); for (const b of BOTS) v += this.E.pnl(b) * lot; for (const g of DESKS) v += W[g]; return v; }

  /** For everybody who is signed in: is there a competition, and what am I in it. */
  hello(w: Who) {
    const s = this.s, A = s.accts[w.uid]; if (s.st === 'ended' && !A && !w.admin) return null;
    return { id: s.conf.id, name: s.conf.name, st: s.st, ended: s.endedAt, players: this.live().length, ask: s.conf.ask, codeOn: s.conf.codeOn, speed: s.clock.speed, days: s.conf.days, day: this.P.k + (this.step ? 1 : 0), market: s.conf.market ?? 'nifty', ...(s.conf.gen ? { gen: s.conf.gen } : {}), ...(this.real ? { hours: 'real' as const, until: s.clock.until } : s.clock.own ? { then: 'real' as const } : {}),
      me: A && !A.out ? { role: A.wind ? 'retail' as Role : A.role, cap: A.cap, want: A.want ?? null, ...(A.wind ? { wind: true } : {}), ...(A.adm ? { adm: A.adm } : {}) } : null, asked: s.asks[w.uid]?.role ?? null, out: A?.out ?? null, ...(w.admin || A?.adm?.includes('let') ? { asks: Object.keys(s.asks).length + this.live().filter(x => x.want && (w.admin || x !== A)).length } : {}) };
  }
  private stepsFrom(T: Today, from: number): { steps: string; ok: boolean } {
    const mi = Math.floor(from / SPC), openOf = (i: number) => (i === 0 ? T.open : T.bars[i - 1][3]), out = { last: [] as number[], hi: [] as number[], lo: [] as number[], v: [] as number[] }; let before = from === 0 ? T.open : NaN;
    for (let i = mi; i < T.bars.length; i++) { if (!T.steps[i]) return { steps: '', ok: false }; const d = decodeSteps(openOf(i), T.steps[i]), skip = i === mi ? from % SPC : 0; if (i === mi) before = skip ? d.last[skip - 1] : openOf(i); for (let j = skip; j < d.last.length; j++) { out.last.push(d.last[j]); out.hi.push(d.hi[j]); out.lo.push(d.lo[j]); out.v.push(d.v[j]); } }
    const skip = mi >= T.bars.length ? from - T.bars.length * SPC : 0; if (mi >= T.bars.length) before = skip > 0 ? this.s.cur[skip - 1]?.[0] ?? NaN : openOf(T.bars.length);
    for (const x of this.s.cur.slice(skip)) { out.last.push(x[0]); out.hi.push(x[1]); out.lo.push(x[2]); out.v.push(x[3]); }
    return { steps: out.last.length ? encodeSteps(before, out) : '', ok: true };
  }
  /** Traded today: futures lots and ₹ crore, option lots and ₹ crore (premium); then what an average day should bring, ₹ crore. A market that counts contracts: those of
   *  today and those of an average day. */
  turnover(): number[] { const F = this.s.today?.fut ?? [0, 0], o = this.O.today; if (!this.W.inr) return [Math.round(F[0] * this.W.size * 10) / 10, this.s.conf.fx!.volume]; return [F[0], r2(F[1] * this.s.conf.lot / 1e7), o.lots, r2(o.crore), this.vol.fut, this.vol.opt]; }
  /** Everything that is new for this person since the cursor. Only players of the competition and the Master see the market. */
  view(w: Who, cur: Cursor, now: number) {
    const s = this.s, A = s.accts[w.uid], T = s.today, G = this.step; if ((!w.admin && !A) || (!this.W.inr && !cur.mk) || (this.W.prices && !(cur.mk! >= (this.W.def.mean ? 5 : this.W.index < this.W.DAY ? 4 : this.W.spread ? 3 : 2)))) return null;      // mk: a screen that knows more markets than NIFTY; 2: and the option prices since 0.46.0
    const out: Record<string, unknown> = { id: s.conf.id, name: s.conf.name, st: s.st, now, G, speed: s.clock.speed, can: 16, hours: this.time, range: s.conf.range ?? RANGE, rates: s.conf.rates ?? null, ...(this.W.inr ? {} : { fx: s.conf.fx }), ...(this.E.d.bt ? { part: [this.E.d.last, this.E.d.hi, this.E.d.lo, this.E.d.vol, this.E.d.bt] } : {}), until: s.clock.until, ivx: this.P.ivx, ...(this.W.prices ? { iv: this.P.news() } : {}), touch: [this.E.bestBid(), this.E.bestAsk()], dep: this.E.depth(cur.bk === 'FUT' ? 20 : 5), ...(cur.quick ? {} : { tv: this.turnover() }), players: this.live().length };
    if (cur.bk && cur.bk !== 'FUT') { const [e, K, t] = String(cur.bk).split('|'), i = this.contract({ type: t, K: Number(K), exp: Number(e) }); if (typeof i !== 'string' && i.type !== 'FUT') out.book = { k: keyOf(i), ...this.O.depth(i, 20) }; } if (cur.ch != null && !cur.quick) out.chain = { exp: Number(cur.ch), v: this.O.chain(Number(cur.ch)) };
    const dayStart = T ? T.k * this.W.steps : 0, late = this.late(now), picture = (from: number) => { out.days = from > 0 ? s.days.filter(d => d.k >= from) : s.days; if (T && s.days.length <= T.k) { const n = T.bars.length * SPC; out.today = { k: T.k, date: T.date, prev: T.prev, open: T.open, bars: T.bars, from: n, steps: this.stepsFrom(T, n).steps }; } };
    out.due = late > 200 && !cur.peek ? late : 0;      // a look that brings it up to now is not on its way
    if (cur.G === -2) { /* a control screen: no candles */ }
    else if (cur.G < 0) {
      out.mp = { id: s.conf.id, name: s.conf.name, start: s.conf.start, price0: s.conf.price0, lot: s.conf.lot, hseed: s.conf.hseed, created: s.conf.created, ...(s.conf.market ? { market: s.conf.market, fx: s.conf.fx } : {}), ...(s.conf.hours ? { hours: s.conf.hours } : {}), ...(s.conf.gen ? { gen: s.conf.gen } : {}) };
      picture(0);
    } else if (cur.G < G) {
      const x = T && cur.G >= dayStart ? this.stepsFrom(T, cur.G - dayStart) : null; if (x?.ok) { out.k = T!.k; out.from = cur.G - dayStart; out.open = T!.open; out.steps = x.steps; }
      else if (cur.join) picture(Math.floor(cur.G / this.W.steps)); else out.again = true;                          // the screen missed the end of a day: that day and those after it, or (a screen from before 0.67.0) it loads the market again
    } else if (cur.G > G) out.again = true;
    if (cur.F != null && !cur.quick && T && s.days.length <= T.k) {                                   // order flow: the minutes this screen does not have, and the one in progress
      const n = T.bars.length, from = Math.max(0, n - FLOW_MINUTES, Math.min(n, cur.F - T.k * this.W.DAY)), F = T.flow ?? [], H = T.heat ?? [], lo = this.E.d.last - HEAT_REACH;
      out.flow = { k: T.k, from, f: Array.from({ length: n - from }, (_, i) => F[from + i] ?? ''), h: Array.from({ length: n - from }, (_, i) => H[from + i] ?? ''), now: packFoot(this.E.d.fp), book: packHeat({ lo, q: this.E.bookAt(lo, 2 * HEAT_REACH + 1) }, this.heatStep) };
    }
    if (cur.fn < s.fn) out.feed = s.feed.filter(f => f.n > cur.fn && (w.admin || f.text)).map(f => ({ n: f.n, step: f.step, k: f.k, text: w.admin ? f.full ?? f.text : f.text }));
    const bn = this.bn; if (bn !== cur.bn && !cur.quick) { out.bn = bn; out.board = this.board(w, cur.F != null); out.flows = this.flows(w.admin || s.st === 'ended'); out.pot = this.pot(w.admin || s.st === 'ended'); }
    if (A) { const m = this.money(A); out.bal = { cash: r2(m.cash), free: r2(m.free), need: r2(m.need), equity: r2(m.equity), take: this.takeLeft(A), lock: ROLES[A.role].group === 'control' ? this.asleep(A) : null }; if (A.ver !== cur.ver && cur.ver !== -2) out.acct = this.acctView(A, cur.cid ?? 0, cur.ver); }
    if (A?.adm && !cur.quick) out.caps = s.conf.caps; if (A?.adm?.includes('let') && !cur.quick) out.asks = [...Object.values(s.asks).map(x => ({ uid: x.uid, name: x.name, lid: x.lid, role: x.role, ...(x.was != null ? { was: x.was } : {}) })), ...this.live().filter(x => x.want && x !== A).map(x => ({ uid: x.uid, name: x.name, lid: x.lid, role: x.want!, inside: true }))];      // an admin who answers them; what role a player has now stays hidden
    if (w.admin && !cur.quick) out.master = { admins: true, code: s.conf.code, codeOn: s.conf.codeOn, ask: s.conf.ask, days: s.conf.days, range: s.conf.range ?? RANGE, ...(this.W.inr ? { rates: this.rates, vol: this.vol } : { fx: s.conf.fx }), timer: s.conf.breakMs > 0, alone: !!s.conf.alone, hours: this.time, caps: s.conf.caps, asks: Object.values(s.asks), ctl: this.E.d.ctl, players: Object.values(s.accts).map(x => ({ uid: x.uid, name: x.name, lid: x.lid, role: x.role, cap: x.cap, ...(x.wind ? { wind: true } : {}), ...(x.adm ? { adm: x.adm } : {}), want: x.want ?? null, out: x.out ?? null, eq: r2(x.out ? x.cap + x.real - x.ch - x.base : this.equity(x)), n: x.n - x.n0, held: this.lotsHeld(x), on: now - (this.seen[x.uid] ?? 0) < 30_000, idle: this.step - Math.max(x.last, x.since) })) };
    return out;
  }
  private acctView(A: Acct, cid: number, ver: number) { return { ver: A.ver, role: A.wind ? 'retail' as Role : A.role, cap: A.cap, ...(A.wind ? { wind: A.wind.cap } : {}), ...(A.adm ? { adm: A.adm } : {}), ...(this.barred(A) ? {} : { adv: (A.adv ?? []).map(x => (x.k === 'ice' && x.st === 'on' ? { ...x, now: this.E.ordersOf(own(A.uid)).reduce((n, r) => n + (r.tag === 'a' + x.id ? r.q : 0), 0) } : x)) }), base: A.base, want: A.want ?? null, out: A.out ?? null, since: A.since, dev: A.dev, note: A.note, tool: A.tool, ctl: ROLES[A.role].tools.includes('lab') ? this.E.d.ctl : undefined, state: { real: A.real, ch: A.ch, pos: A.pos, orders: A.orders, closed: A.closed.filter(c => c.id >= cid || (c.u ?? 0) > ver), trades: A.trades.slice(0, 60), nid: A.nid, cid: A.cid } }; }
}

/** "24 Dec". */
const dayLabel = (day: string) => `${day.slice(8)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(day.slice(5, 7)) - 1]}`;
const FOLLOWS = 'This competition follows the real market: it opens and closes by itself. You can end it at any time.';
/** What everybody in the market can see. The bots' hidden moves (stop hunts, icebergs, programs) stay hidden. */
const PUBLIC = new Set(['open', 'news', 'bignews', 'flash', 'cascade', 'liq']);
const MASTER = new Set(['start', 'pause', 'resume', 'speed', 'end', 'approve', 'reject', 'assign', 'remove', 'conf', 'admin']);
const sideWord = (s: number) => (s > 0 ? 'Buy' : 'Sell');
const an = (r: Role, cap = false) => (cap ? 'A' : 'a') + (/^[AEIOU]/.test(ROLES[r].name) ? 'n ' : ' ') + ROLES[r].name;
/** How long one market day (6 hours 15 minutes) takes at a speed. */
export const daysTake = (x: number, DAY = 375) => { const m = Math.round(DAY / x); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; };
export { IDLE_MS };
