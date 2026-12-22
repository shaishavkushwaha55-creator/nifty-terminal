// Runs one competition (0.30.0): its clock, its market (engine.ts), every player's account, roles and tools, who may do what.
// Pure code without a clock, a network or storage of its own: a server calls tick(now), req(who, message) and view(who), and keeps
// what dump() returns. Same saved state + same requests = same result, so a server that restarts goes on exactly where it was.
//
// Money: every rupee belongs to somebody. A futures trade moves money between two traders in the book. An option is bought from
// and sold to the option market maker, who covers himself in the same futures book, so option trades reach NIFTY too.
// Charges go to the exchange. New money comes in only when the Master gives somebody capital (`issued`).
import { ArenaEngine, BEATS, BOTS, DAY, DAY_STEPS, NORMAL, SPC, fmt, type Controls, type EngineData, type Fill, type Side } from './engine';
import { FLOW_MINUTES, HEAT_REACH, packFoot, packHeat, type Heat } from './flow';
import { Prices, hhmm, keyOf, type Inst, type Minutes } from './prices';
import {
  BREAK_MS, BOT_CAPITAL, BOT_NAMES, CLOSE_OUT, EVENTS_A_DAY, EVENT_GAP_MIN, EVENT_NAMES, EXPOSURE, FREE_LOTS, GROUPS, IDLE_MS, MAX_ORDER_LOTS, NOTICE_STEPS, RANGE, RETAIL_OPTION_LOTS, ROLES, SCAN, SPEEDS,
  TRADE_EVERY_MIN, VOL_EVERY_MIN, VOL_LEVELS, type EventKind, type Group, type Role, type VolLevel
} from './rules';
import { decodeSteps, encodeSteps } from '../mp/tape';
import { futuresCharges, roundTripCharges } from '../calc/charges';
import { crossed, crossedPrem, gainsUp, isTarget, levelText, wrongSide, type ExitAt, type ExitChange } from '../exits';
import { bracketOf } from '../sim/paper';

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
}
export type Status = 'lobby' | 'live' | 'paused' | 'ended';
export interface Order { id: number; inst: Inst; side: Side; qty: number; lots: number; type: 'MKT' | 'LMT' | 'SL' | 'ULX'; px?: number; trig?: number; lvl?: number; dir?: number; tgt?: number | null; sl?: number | null; ulTP?: number | null; ulSL?: number | null; t: string; src?: string; exit?: boolean; grp?: string; why?: string; /** its target and stop were set with its first fill (0.35.0) */ set?: 1;
  /** An order that fills until it is done (0.36.0): its place in the queue, the lots it was sent for, what is filled and that times the price.
   *  `lots` are the ones still missing. hot: a limit order that is still taking lots that already stand at its price or better. */
  at?: number; all?: number; done?: number; val?: number; hot?: 1 }
export interface Pos { inst: Inst; q: number; avg: number; real: number; /** its number in the account */ n: number; t0: string; why0: string; s0: number; g0: number; sAvg: number }
/** oid: the order that closed it (all its fills are one line); u: the account's version at the last change of the line. */
export interface Closed { oid?: number; u?: number; id: number; name: string; inst: Inst; dir: number; qty: number; lots: number; entry: number; exit: number; pts: number; gross: number; charges: number; openedAt: string; closedAt: string; entryWhy: string; exitWhy: string; spotIn: number | null; spotOut: number; /** the number of the position it belongs to */ pn: number }
export interface TradeLine { t: string; name: string; side: Side; qty: number; px: number; why: string; /** the order and its single fills [time, quantity, price] (0.36.0) */ oid?: number; fills?: [string, number, number][] }
/** A large order worked in small pieces. val: lots × price so far (for the average). */
export interface Program { side: Side; lots: number; done: number; val: number; from: number; to: number; on: boolean; why: string }
export interface Iceberg { side: Side; px: number; lots: number; show: number; done: number; val: number; on: boolean; why: string }
export interface Quotes { on: boolean; gap: number; size: number; levels: number; max: number; lean: boolean; why: string }
export interface Tools { prog?: Program; ice?: Iceberg; mm?: Quotes; vol?: { level: VolLevel; at: number }; ev?: { day: number; n: number; at: number }; lab?: { quiet: number } }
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
  /** The device that sent the last request (it keeps the patches of new trades). */
  dev?: string;
}
export interface Ask { uid: string; name: string; lid: string; role: Role; at: number; /** was in the competition before: result in % */ was?: number }
/** full: how the Master reads it (with names of roles); text '' : only the Master reads it. */
export interface Feed { n: number; step: number; k: string; text: string; full?: string }
interface Plan { at: number; kind: 'vol' | 'ctl' | 'event' | 'cmd'; ctl?: Partial<Controls>; ev?: EventKind; dir?: Side | 0; cmd?: 'hunt' | 'program'; by: string; text: string }
export interface DayRec { k: number; date: string; prev: number; open: number; close: number; bars: string }
interface Today { k: number; date: string; prev: number; open: number; bars: number[][]; steps: string[]; /** order flow and the book of each minute (0.36.0) */ flow?: string[]; heat?: string[] }
/** One line of the ranking. rank: inside the own group. Roles and capital of others stay hidden until the end (null; 0.36.0), then `rank` is the
 *  place among all players. place: among all. */
export interface Row { uid: string; name: string; role: Role | null; group: Group | null; ret: number; eq: number | null; cap: number | null; n: number; rank: number; place?: number; out?: string }
export interface State {
  v: 1; conf: Conf; st: Status; clock: { at: number; speed: number; until: number | null }; E: EngineData; mins: Minutes; ivx: number;
  om: { cash: number; pos: Record<string, { inst: Inst; q: number }> }; fees: number; cover: number; issued: number;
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
export interface Cursor { G: number; ver: number; fn: number; bn: number; /** the newest closed trade the screen has */ cid?: number; /** order flow (0.36.0): the first minute the screen does not have yet, counted from the start; absent: it does not want any */ F?: number }

const STEP_MS = 3000, BEAT_MS = STEP_MS / BEATS, no = (msg: string): Reply => ({ ok: false, msg });
const inr = (v: number) => (v < 0 ? '−' : '') + '₹' + Math.abs(Math.round(v)).toLocaleString('en-IN'), r2 = (x: number) => Math.round(x * 100) / 100;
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
  s: State; E: ArenaEngine; P: Prices;
  /** When somebody was last connected, by player; not saved: after a restart everybody is new. */
  seen: Record<string, number> = {};
  /** Requests so far (the server's own count) and where an account's older closed trades go. */
  seq = 0; spill: ((uid: string, old: Closed[]) => void) | null = null;
  private deal: { uid: string; id: number; f: number; val: number } | null = null;     // the market order being filled now

  constructor(saved: State) {
    this.s = JSON.parse(JSON.stringify(saved)) as State; this.E = new ArenaEngine(this.s.E); this.P = new Prices(this.s.conf.start, this.s.mins);
    this.P.ivx = this.s.ivx; this.P.at(this.E.d.step + (this.E.d.bt ? 1 : 0), this.E.d.last);
  }
  static create(x: Setup): ArenaHost {
    const last = x.before.slice(-130), E = new ArenaEngine({ seed: x.conf.seed, price: x.conf.price0, caps: BOT_CAPITAL, lot: x.conf.lot, before: last }).dump();
    const h = new ArenaHost({ v: 1, conf: x.conf, st: 'lobby', clock: { at: x.now, speed: 1, until: null }, E, mins: { c: last.map(b => b[3]), d: last.map(b => b[5]), v: last.map(() => null) }, ivx: 0, om: { cash: 0, pos: {} }, fees: 0, cover: 0, issued: 0,
      accts: {}, asks: {}, days: [], today: null, cur: [], feed: [], fn: 0, plan: [], results: null, endedAt: null, bv: 1, rids: [] });
    h.say('comp', `${x.conf.name} was created.`); return h;
  }
  dump(): State { return JSON.parse(JSON.stringify({ ...this.s, E: this.E.dump(), ivx: this.P.ivx })) as State; }

  // ================================================================ time
  get step() { return this.E.d.step; }
  /** Trading is possible now. */
  get open() { return this.s.st === 'live' && this.s.clock.until == null && (this.step % DAY_STEPS !== 0 || this.E.d.bt > 0); }
  /** Runs the market up to now (a day at most 7,500 steps; at most `max` steps in one call). Returns the steps run. */
  tick(now: number, max = 20_000): number {
    const s = this.s, c = s.clock, from = this.step; let n = 0;
    while (s.st === 'live' && n < max * BEATS) {
      if (c.until != null) { if (now < c.until) break; c.at = c.until; c.until = null; }
      const per = BEAT_MS / c.speed, due = Math.floor((now - c.at) / per + 1e-6); if (due <= 0) break;
      const left = (DAY_STEPS - (this.step % DAY_STEPS)) * BEATS - this.E.d.bt, run = Math.min(due, left, max * BEATS - n);
      for (let i = 0; i < run; i++) this.one();
      n += run; c.at += run * per;
      if (run === left) { this.closeDay(c.at); if ((s.st as Status) !== 'live') break; c.until = c.at + s.conf.breakMs; } else if (run === due) break;
    }
    return this.step - from;
  }
  /** Nobody has been connected since `from`: the market waited until `to` (called by the server before the first request afterwards). */
  waited(from: number, to: number) {
    const c = this.s.clock; if (this.s.st !== 'live' || to <= from) return;
    this.tick(from); if (c.until != null) c.until += to - from; else c.at += to - from;
    const min = Math.round((to - from) / 60_000); this.say('comp', `The market waited ${min >= 120 ? Math.round(min / 60) + ' hours' : min + ' minutes'}: nobody was connected.`);
  }
  /** What the players' orders and tools do in every beat: before the bots, and right after the market makers have set their prices. */
  private hooks = {
    start: () => { if (this.E.d.bt === 0 && this.step % DAY_STEPS === 0) this.openDay(); this.tools(); this.work(); this.settle(); },
    quote: () => { this.quotes(); this.settle(); }
  };
  /** One beat: 0.2 seconds of market. */
  private one() {
    const s = this.s, E = this.E, P = this.P, at = this.step;
    if (E.d.bt === 0) {
      if (at > 0 && at % SPC === 0) P.push(E.d.cs[E.d.cs.length - 1][3], Math.floor((at - 1) / DAY_STEPS));      // the minute before this one is finished
      P.at(at + 1, E.d.last);
      if (s.plan.length) for (const p of s.plan.filter(x => at >= x.at)) { s.plan = s.plan.filter(x => x !== p); this.happen(p); }
    }
    const rec = E.beat(this.hooks), end = !!rec && this.step % DAY_STEPS === 0;
    this.settle(); P.last = E.d.last;
    if (rec) { s.cur.push([rec.last, rec.hi, rec.lo, rec.v]); if (this.step % 5 === 0) this.lookAtBook(); if (this.step % SPC === 0) this.minuteDone(); }
    if (E.events.length) this.events();
    this.after(!!rec, end); P.last = E.d.last;
  }
  private openDay() {
    const s = this.s, d = this.E.d; this.P.last = d.last;
    s.today = { k: this.P.k, date: this.P.date(this.P.k), prev: d.prevClose, open: d.open, bars: [], steps: [] }; s.cur = [];
    for (const A of Object.values(s.accts)) for (const o of A.orders.slice()) if (o.inst.type === 'FUT' && o.type === 'LMT') this.rest(A, o);
  }
  /** Four times a minute: what stands in the book around the price. The heatmap shows the average of the minute. */
  private lookAtBook() {
    const s = this.s, n = 2 * HEAT_REACH + 1, h = s.ht ?? (s.ht = { lo: this.E.d.last - HEAT_REACH, q: new Array(n).fill(0), n: 0 }), q = this.E.bookAt(h.lo, n); for (let i = 0; i < n; i++) h.q[i] += q[i]; h.n++;
  }
  private flowDone(T: Today) {
    const s = this.s, h = s.ht, F = T.flow ?? (T.flow = []), H = T.heat ?? (T.heat = []), at = T.bars.length - 1; while (F.length < at) { F.push(''); H.push(''); }
    F[at] = this.E.d.fpo; H[at] = h && h.n ? packHeat({ lo: h.lo, q: h.q.map(x => x / h.n) }) : ''; delete s.ht; if (at >= FLOW_MINUTES) F[at - FLOW_MINUTES] = H[at - FLOW_MINUTES] = '';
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
    s.cur = []; for (const A of this.live()) for (const o of A.orders.slice()) if (taking(o)) this.end(A, o, 'The market closed.');
    this.say('close', `Market closed: day ${T.k + 1} ended at ${fmt(b[b.length - 1][3])}.`);
    if (s.conf.days > 0 && T.k + 1 >= s.conf.days) this.finish(now, `${s.conf.name} is over after ${s.conf.days} market day${s.conf.days === 1 ? '' : 's'}.`);
  }
  private say(k: string, text: string, full?: string) { const s = this.s; s.feed.push({ n: ++s.fn, step: this.E ? this.step : 0, k, text, ...(full ? { full } : {}) }); if (s.feed.length > 120) s.feed.splice(0, s.feed.length - 120); }
  private events() { for (const e of this.E.events) if (PUBLIC.has(e.k)) this.say(e.k, e.msg + (/[.!]$/.test(e.msg) ? '' : '.')); this.E.events = []; }

  // ================================================================ accounts
  private live() { return Object.values(this.s.accts).filter(A => !A.out); }
  private quoteOf(i: Inst, spot?: number) {
    if (i.type === 'FUT') { const L = this.E.d.last; return { ltp: L, bid: this.E.bestBid() ?? L - 1, ask: this.E.bestAsk() ?? L + 1, delta: 1 }; }
    const q = this.P.option(i, spot); return { ltp: q.ltp, bid: q.bid, ask: q.ask, delta: q.delta ?? 0 };
  }
  /** Cash, equity and what is still free. free: cash, or less while futures or sold options need margin. need: that margin.
   *  `add` asks the same with one more trade in the account. */
  money(A: Acct, add?: { inst: Inst; q: number; px: number }) {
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
    const need = Math.max(0, now.free - m.free);
    return `Not enough ${side > 0 && inst.type !== 'FUT' ? 'balance' : 'margin'}: this order needs about ${inr(need)}, available ${inr(Math.max(0, now.free))}.`;
  }
  private lotsHeld(A: Acct) { let fut = 0, opt = 0; for (const p of Object.values(A.pos)) if (p.q) { if (p.inst.type === 'FUT') fut = p.q / this.s.conf.lot; else opt += Math.abs(p.q) / this.s.conf.lot; } return { fut, opt }; }
  /** Position limits of the role. */
  private tooMany(A: Acct, inst: Inst, side: Side, lots: number): string | null {
    const R = ROLES[A.role], h = this.lotsHeld(A), had = (A.pos[keyOf(inst)]?.q ?? 0) / this.s.conf.lot;
    if (inst.type === 'FUT') { const to = Math.abs(h.fut + side * lots); return R.maxLots != null && to > R.maxLots && to > Math.abs(h.fut) ? `A ${R.name} can hold at most ${lotsWord(R.maxLots)} of futures (you hold ${h.fut}).` : null; }
    const max = R.maxLots == null ? RETAIL_OPTION_LOTS : R.maxLots * 2, to = h.opt - Math.abs(had) + Math.abs(had + side * lots);
    return to > max && to > h.opt ? `A ${R.name} can hold at most ${lotsWord(max)} of options (you hold ${h.opt}).` : null;
  }
  /** Lots of futures entries on one side that wait for their price. */
  private waiting(A: Acct, side: Side) { let n = 0; for (const o of A.orders) if (!o.exit && o.inst.type === 'FUT' && o.side === side) n += o.lots; return n; }
  /** Futures lots this player may take from the book at this moment (null: no limit). More comes with every second, so an order is never
   *  refused for its size: it only fills more slowly. */
  takeLeft(A: Acct): number | null {
    const R = ROLES[A.role]; if (R.burst == null) return null;
    return Math.max(0, Math.floor(this.speed(A, R.burst, R.pace)[0]));
  }
  private speed(A: Acct, burst: number, pace: number): [number, number] { const now = this.step * BEATS + this.E.d.bt, f = A.fast ?? [burst, now]; return [Math.min(burst, f[0] + (now - f[1]) * pace * BEAT_MS / 1000), now]; }
  private took(A: Acct, lots: number) { if (!(lots > 0)) return; const R = ROLES[A.role]; if (R.burst != null) { A.fast = this.speed(A, R.burst, R.pace); A.fast[0] -= lots; } }
  /** The time of the market to the second. */
  private clock() { const s = (this.step % DAY_STEPS) * 3 + Math.floor(this.E.d.bt / 5); return hhmm(Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0'); }
  private tell(A: Acct, text: string, bad = true) { A.note = { n: (A.note?.n ?? 0) + 1, step: this.step, text, bad }; A.ver++; }

  /** One fill goes into the account: position, average, realised result, charges, closed trade. */
  private book(A: Acct, inst: Inst, side: Side, qty: number, px: number, why: string, tool = false, oid?: number) {
    const k = keyOf(inst), P = this.P, S = this.E.d.last, lot = this.s.conf.lot, p = A.pos[k] || (A.pos[k] = { inst, q: 0, avg: 0, real: 0, n: 0, t0: '', why0: '', s0: S, g0: 0, sAvg: S }), q = p.q, stamp = P.stamp();
    const start = () => { p.n = ++A.pn; p.t0 = stamp; p.why0 = why; p.s0 = S; p.g0 = P.cursor(); p.sAvg = S; };
    if (q === 0 || Math.sign(q) === side) { if (q === 0) start(); else p.sAvg = (p.sAvg * Math.abs(q) + S * qty) / (Math.abs(q) + qty); p.avg = (p.avg * Math.abs(q) + px * qty) / (Math.abs(q) + qty); }
    else {
      const cl = Math.min(qty, Math.abs(q)), dir = Math.sign(q), gross = (px - p.avg) * cl * dir, buy = dir > 0 ? p.avg : px, sell = dir > 0 ? px : p.avg;
      const ch = !ROLES[A.role].charges && why === 'Quotes' ? 0 : r2((inst.type === 'FUT' ? futuresCharges(buy, sell, cl) : roundTripCharges(buy, sell, cl)).total);
      p.real += gross; A.real += gross; A.ch += ch; this.s.fees += ch;
      const same = oid != null ? A.closed.slice(0, 12).find(c => c.oid === oid && c.pn === p.n) : undefined, c0 = same ?? A.closed[0];
      if (same || (tool && c0 && c0.exitWhy === why && c0.dir === dir && keyOf(c0.inst) === k && c0.closedAt.slice(0, 6) === stamp.slice(0, 6))) {      // the fills of one order are one line, and so are a tool's many small fills of a day
        const n = c0.qty + cl; c0.entry = r2((c0.entry * c0.qty + p.avg * cl) / n); c0.exit = r2((c0.exit * c0.qty + px * cl) / n); c0.qty = n; c0.lots = n / lot; c0.gross = r2(c0.gross + gross); c0.charges = r2(c0.charges + ch); c0.pts = r2(c0.gross / n); c0.closedAt = stamp; c0.spotOut = S; c0.u = A.ver + 1;
      } else {
        A.closed.unshift({ ...(oid != null ? { oid } : {}), u: A.ver + 1, id: A.cid++, name: P.name(inst), inst, dir, qty: cl, lots: cl / lot, entry: r2(p.avg), exit: r2(px), pts: r2((px - p.avg) * dir), gross: r2(gross), charges: ch, openedAt: p.t0, closedAt: stamp, entryWhy: p.why0, exitWhy: why, spotIn: p.s0, spotOut: S, pn: p.n });
        if (this.spill && A.closed.length > 60) this.spill(A.uid, A.closed.splice(40)); else if (A.closed.length > 1000) A.closed.pop();
      }
      if (qty > Math.abs(q)) { p.avg = px; start(); }
    }
    p.q += side * qty; A.ver++; A.n++; A.last = this.step; if (!tool) this.s.bv++;
    const mine = oid != null ? A.trades.slice(0, 20).find(x => x.oid === oid) : undefined, t0 = mine ?? A.trades[0];
    if (mine || (tool && t0 && t0.why === why && t0.side === side && t0.t === stamp)) {
      t0.px = r2((t0.px * t0.qty + px * qty) / (t0.qty + qty)); t0.qty += qty; const f = mine?.fills, l = f?.[f.length - 1];
      if (f && l) { if (l[0] === this.clock() || f.length > 39) { l[2] = r2((l[2] * l[1] + px * qty) / (l[1] + qty)); l[1] += qty; } else f.push([this.clock(), qty, r2(px)]); }
    } else { A.trades.unshift({ t: stamp, name: P.name(inst), side, qty, px: r2(px), why, ...(oid != null ? { oid, fills: [[this.clock(), qty, r2(px)]] } : {}) }); if (A.trades.length > 100) A.trades.pop(); }
    if (p.q === 0) delete A.pos[k];
    if (A.orders.some(o => o.exit)) this.trim(A, k); this.tidy(A);
  }
  /** The option market maker takes the other side of every option trade. Up to 20 lots a minute he deals at the price shown; for
   *  more he covers himself in futures first, and the price he gets there counts. He covers the rest right after the trade. */
  private optionFill(A: Acct, inst: Extract<Inst, { K: number }>, side: Side, lots: number, why: string, limit?: number, oid?: number) {
    const lot = this.s.conf.lot, q0 = this.quoteOf(inst); A.easy = (A.easy ?? []).filter(x => this.step - x[0] < SPC);
    const free = Math.min(lots, Math.max(0, FREE_LOTS - A.easy.reduce((n, x) => n + x[1], 0))), rest = lots - free; let px = side > 0 ? q0.ask : q0.bid;
    if (rest > 0) {
      const n = Math.round(Math.abs(q0.delta) * lots), r = n > 0 ? this.E.market('om', (Math.sign(q0.delta) * side) as Side, n) : { f: 0, val: 0 };
      if (r.f) { const q = this.quoteOf(inst, r.val / r.f), p2 = side > 0 ? Math.max(px, q.ask) : Math.min(px, q.bid); px = Math.max(0.05, Math.round((px * free + p2 * rest) / lots * 20) / 20); }
    }
    if (free) A.easy.push([this.step, free]); if (limit != null) px = side > 0 ? Math.min(px, limit) : Math.max(px, limit);
    this.omTakes(inst, -side as Side, lots * lot, px); this.book(A, inst, side, lots * lot, px, why, false, oid); this.cover(); this.settle(); return px;
  }
  /** The option market maker keeps himself neutral: he trades the difference in the futures book. Returns the volatility he has sold. */
  private cover(most = 200) {
    let delta = this.E.lots('om'), vega = 0; const om = this.s.om;
    for (const p of Object.values(om.pos)) if (p.inst.type !== 'FUT') { const q = this.P.option(p.inst); delta += p.q / this.s.conf.lot * (q.delta ?? 0); vega += p.q * (q.vega ?? 0); }
    if (Math.abs(delta) >= 1) this.E.market('om', -Math.sign(delta) as Side, Math.min(most, Math.floor(Math.abs(delta)))); return vega;
  }
  private omTakes(inst: Inst, side: Side, qty: number, px: number) {
    const om = this.s.om, k = keyOf(inst), p = om.pos[k] || (om.pos[k] = { inst, q: 0 }); p.q += side * qty; om.cash -= side * qty * px; if (!p.q) delete om.pos[k];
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
    let W: [Acct, Order][] | null = null; for (const A of Object.values(this.s.accts)) if (!A.out && A.orders.length) for (const o of A.orders) if (taking(o)) (W ??= []).push([A, o]); if (!W) return;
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
    const q = this.quoteOf(o.inst), d = fut ? 1 : Math.max(0.02, Math.abs(q.delta)), way = (fut ? o.side : Math.sign(q.delta || 1) * o.side) as Side, R = this.s.conf.range ?? RANGE, best = way > 0 ? E.bestAsk() : E.bestBid(), lim = fut && o.type === 'LMT' ? Math.round(o.px!) : (best ?? E.d.last) + way * (R - 1);
    if (!fut && o.type === 'LMT' && (o.side > 0 ? q.ask > o.px! : q.bid < o.px!)) return;
    const h = A.pos[k]?.q ?? 0, out = Math.sign(h) === -o.side ? Math.abs(h) / lot : 0, fast = this.takeLeft(A), there = E.lotsTo(way, lim), free = fut ? 0 : Math.max(0, FREE_LOTS - (A.easy ?? []).reduce((n, x) => n + (this.step - x[0] < SPC ? x[1] : 0), 0));
    let n = Math.min(o.lots, fut ? there : free + Math.floor(there / d)); if (fast != null) n = Math.min(n, out + Math.floor(fast / d));
    if (n >= 1 && !o.exit) { const at = fut ? E.estimate(o.side, n) ?? q.ltp : o.side > 0 ? q.ask : q.bid, bad = this.poor(A, o.inst, o.side, n * lot, at) ?? this.tooMany(A, o.inst, o.side, n); if (bad) { this.end(A, o, bad); return; } }
    if (n >= 1) {
      const had = o.lots; let f = n, px: number; if (fut) { const r = this.futuresFill(A, o.side, n, why, { lim, oid: o.id, out }); f = r.f; px = r.px; } else { px = this.optionFill(A, o.inst as Extract<Inst, { K: number }>, o.side, n, why, o.type === 'LMT' ? o.px : undefined, o.id); this.took(A, Math.max(0, n - out) * d); }
      if (f) { o.lots = Math.min(had - f, o.exit ? Math.abs(A.pos[k]?.q ?? 0) / lot : had); o.qty = o.lots * lot;      // booking an exit has already made it smaller with the position: counted once
        o.done = (o.done ?? 0) + f; o.val = (o.val ?? 0) + f * px; A.ver++; if (!o.exit) this.exits(A, o, f); }
    }
    if (o.lots <= 0) this.end(A, o, undefined, true); else if (fut && o.hot && !E.lotsTo(o.side, lim)) { delete o.hot; this.rest(A, o); this.settle(); }      // nobody is left at its price or better: now it waits in the book like any other
  }
  /** An order that took lots is over: full, or stopped (then `why` says for what reason, and the rest is cancelled). */
  private end(A: Acct, o: Order, why?: string, full = false) {
    const some = full || A.orders.includes(o), all = o.all ?? o.lots, done = o.done ?? 0; A.orders = A.orders.filter(x => x !== o); A.ver++; if (!some) return;
    const what = `${sideWord(o.side)} ${this.P.name(o.inst)}`, avg = done ? ` at ${p2(o.val! / done)} on average` : '';
    if (why) this.tell(A, `${what}: ${done ? `${done} of ${lotsWord(all)} filled${avg}. The rest was cancelled` : 'the order was cancelled'}. ${why}`); else if (o.at! <= this.mark && o.lots <= 0 && done) this.tell(A, `${what}: all ${lotsWord(done)} filled${avg}.`, false);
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
      if (!f.f) { A.orders = A.orders.filter(x => x !== o); this.tell(A, `${sideWord(o.side)} order at ${fmt(o.px!)} was cancelled: it would have traded with your own order.`); continue; }
      o.all ??= o.lots; o.lots -= f.f; o.qty -= f.f * lot; o.done = (o.done ?? 0) + f.f; o.val = (o.val ?? 0) + f.f * f.px; if (o.lots <= 0) A.orders = A.orders.filter(x => x !== o);
      if (o.exit) this.less(A, o, f.f);
      this.book(A, o.inst, f.s, f.f * lot, f.px, o.exit ? o.why! : o.src || 'Limit', false, o.id); if (!o.exit) this.exits(A, o, f.f);
    }
  }
  /** A resting futures order of the account goes into the book. */
  private rest(A: Acct, o: Order) { this.E.limit(own(A.uid), o.side, o.px!, o.lots, { ref: o.id }); }
  /** The book keeps exactly the futures orders the account has. */
  private tidy(A: Acct) {
    const have = new Map(A.orders.filter(o => o.inst.type === 'FUT' && o.type === 'LMT' && !o.hot).map(o => [o.id, o.lots]));
    for (const r of this.E.ordersOf(own(A.uid))) if (!r.tag) { const n = have.get(r.ref ?? -1) ?? 0; if (n <= 0) this.E.cancel(r.id); else { if (n < r.q) r.q = n; have.set(r.ref!, n - r.q); } }
  }
  /** Targets and stops never cover more than the position (after a part of it was closed by hand): the newest entries keep theirs. */
  private trim(A: Acct, k: string) {
    const lot = this.s.conf.lot, p = A.pos[k], max = p ? Math.abs(p.q) / lot : 0, side = p ? -Math.sign(p.q) : 0;
    for (const f of [(o: Order) => o.type === 'MKT', (o: Order) => o.type === 'LMT', (o: Order) => o.type === 'SL', (o: Order) => o.type === 'ULX' && /target/i.test(o.why ?? ''), (o: Order) => o.type === 'ULX' && !/target/i.test(o.why ?? '')]) {
      let left = max; for (const o of A.orders.filter(x => x.exit && keyOf(x.inst) === k && f(x)).reverse()) { const n = o.side === side ? Math.min(o.lots, left) : 0; if (n !== o.lots) { o.lots = n; o.qty = n * lot; } left -= n; }
    }
    if (A.orders.some(o => o.exit && o.lots <= 0)) A.orders = A.orders.filter(o => !(o.exit && o.lots <= 0));
  }
  /** Target and stop of a filled entry: one of each for the whole position (0.35.0), the newest order's count. Its later parts, and orders
   *  without a target or stop, only make the ones that are there larger. */
  private exits(A: Acct, o: Order, lots: number) {
    const k = keyOf(o.inst), held = A.pos[k]; if (!held || !(lots > 0) || Math.sign(held.q) !== o.side) return;      // an order that only closed a position needs no target or stop
    const b = o.set ? null : bracketOf(o); if (b) { o.set = 1; this.put(A, k, b); } else this.grow(A, k);
  }
  /** Puts the target and the stop of a position where `e` says, for all of it; what `e` does not name stays. */
  private put(A: Acct, k: string, e: ExitChange) {
    const p = A.pos[k], lot = this.s.conf.lot, fut = p.inst.type === 'FUT', side = -Math.sign(p.q) as Side, lots = Math.abs(p.q) / lot, up = gainsUp(p.inst.type, p.q), grp = 'p' + p.n;
    A.orders = A.orders.filter(o => !(o.exit && !taking(o) && keyOf(o.inst) === k && (isTarget(o) ? e.tp : e.sl) !== undefined)); this.tidy(A);
    const add = (x: Partial<Order> & { type: Order['type']; why: string }) => { const n: Order = { id: A.nid++, inst: p.inst, side, qty: lots * lot, lots, exit: true, grp, t: this.P.stamp(), ...x }; A.orders.push(n); if (fut && n.type === 'LMT') this.rest(A, n); };
    if (e.sl) add(e.sl.prem || fut ? { type: 'SL', trig: fut ? Math.round(e.sl.v) : r2(e.sl.v), why: 'Stop-loss hit' } : { type: 'ULX', lvl: r2(e.sl.v), dir: up ? -1 : 1, why: 'Nifty stop level hit' });
    if (e.tp) add(e.tp.prem || fut ? { type: 'LMT', px: fut ? Math.round(e.tp.v) : r2(e.tp.v), why: 'Target hit' } : { type: 'ULX', lvl: r2(e.tp.v), dir: up ? 1 : -1, why: 'Nifty target level hit' });
    const mine = A.orders.filter(o => o.exit && !taking(o) && keyOf(o.inst) === k); if (mine.length === 2 && isTarget(mine[0]) !== isTarget(mine[1])) for (const o of mine) o.grp = grp;      // one pair: when one is hit the other one goes
    this.s.look = 1; this.trim(A, k); this.tidy(A); A.ver++; this.settle();
  }
  /** Exits cover all of a position that became larger (trim() makes them smaller with it). */
  private grow(A: Acct, k: string) {
    const lot = this.s.conf.lot, want = Math.abs(A.pos[k].q) / lot;
    for (const tp of [true, false]) {
      const L = A.orders.filter(o => o.exit && !taking(o) && keyOf(o.inst) === k && isTarget(o) === tp), more = want - L.reduce((n, o) => n + o.lots, 0); if (!L.length || more <= 0) continue;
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
    this.put(A, k, e); return { ok: true, msg: 'Saved.' };
  }
  /** Moves an order that waits: its price, and the target and stop it will bring along. */
  private move(A: Acct, id: number, m: any): Reply {
    const o = A.orders.find(x => x.id === id && !x.exit); if (!o) return no('That order no longer exists. It may have been filled.');
    const fut = o.inst.type === 'FUT', q = this.quoteOf(o.inst), sl = o.type === 'SL', up = gainsUp(o.inst.type, o.side), f = (x: number) => (fut ? fmt(x) : levelText(x)), at = sl ? q.ltp : o.side > 0 ? q.ask : q.bid;
    let price = m.price == null ? (sl ? o.trig! : o.px!) : num(m.price) ?? 0; if (fut) price = Math.round(price); if (!(price > 0)) return no('Enter a price.');
    if (m.price != null) {
      if (sl === o.side > 0 ? price <= at : price >= at) return no(sl ? `A ${o.side > 0 ? 'buy' : 'sell'} stop order must stay ${o.side > 0 ? 'above' : 'below'} the price (${f(q.ltp)}).` : `That would fill at once. A ${o.side > 0 ? 'buy' : 'sell'} limit stays ${o.side > 0 ? 'below' : 'above'} the price (${f(at)}).`);
      if (fut && Math.abs(price / q.ltp - 1) > 0.1) return no('The price is more than 10% away from the market.');
      const all = A.orders; A.orders = all.filter(x => x !== o); const bad = this.poor(A, o.inst, o.side, o.qty, price); A.orders = all; if (bad) return no(bad);
    }
    const tp = this.exitAt(m.tp), st = this.exitAt(m.sl), b = { ...bracketOf(o), ...(tp !== undefined ? { tp } : {}), ...(st !== undefined ? { sl: st } : {}) } as ExitChange;
    if (fut) for (const kind of ['tp', 'sl'] as const) { const x = b[kind]; if (x) { const bad = wrongSide(kind, x.v, price, up, f); if (bad) return no(bad); } }
    if (tp !== undefined) { o.tgt = tp && (tp.prem || fut) ? tp.v : null; o.ulTP = tp && !(tp.prem || fut) ? tp.v : null; } if (st !== undefined) { o.sl = st && (st.prem || fut) ? st.v : null; o.ulSL = st && !(st.prem || fut) ? st.v : null; }
    if (m.price != null) {
      if (sl) o.trig = fut ? price : r2(price); else o.px = fut ? price : r2(price);
      if (fut && !sl) { for (const r of this.E.ordersOf(own(A.uid))) if (!r.tag && r.ref === o.id) this.E.cancel(r.id); this.rest(A, o); this.settle(); }      // to the end of the queue at its new price, like at an exchange
    }
    A.ver++; return { ok: true, msg: 'Order moved.' };
  }
  /** One exit order was filled: the other one of the pair gets smaller by the same lots. */
  private less(A: Acct, o: Order, lots: number) {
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
  /** An expiry is over with the last trade of its day (15:30). In its last minute the option is already worth only its intrinsic value. */
  private over(exp: number, atClose: boolean) { return this.P.T(exp) <= 0 && (atClose || this.P.k > exp); }
  /** Stops, targets and waiting orders whose price was reached. Nothing was traded in this beat: only once a step. */
  private after(step: boolean, atClose: boolean) {
    const s = this.s, E = this.E, hi = E.d.bh, lo = E.d.bl, moved = hi !== lo || s.look; E.d.bh = E.d.bl = E.d.last; if (!step && !moved) return; s.look = 0;
    for (const A of Object.values(s.accts)) {
      const keys = Object.keys(A.pos); if (!keys.length && !A.orders.length && !A.shut) continue;
      for (const k of keys) { const p = A.pos[k]; if (p && p.inst.type !== 'FUT' && this.over(p.inst.exp, atClose)) { const i = p.inst, v = Math.max(0, i.type === 'CE' ? E.d.last - i.K : i.K - E.d.last), q = p.q; this.omTakes(i, Math.sign(q) as Side, Math.abs(q), v); this.book(A, i, -Math.sign(q) as Side, Math.abs(q), v, 'Expiry settlement (intrinsic value)'); } }
      if (A.orders.some(o => o.inst.type !== 'FUT' && this.over(o.inst.exp, atClose))) { A.orders = A.orders.filter(o => !(o.inst.type !== 'FUT' && this.over(o.inst.exp, atClose))); A.ver++; }
      if (atClose) continue;                                                              // after the last trade of the day: orders wait for the next morning
      const hit: Order[] = [];
      for (const o of A.orders) {
        if (taking(o)) continue;
        if (o.type === 'ULX') { if (o.dir! > 0 ? hi >= o.lvl! : lo <= o.lvl!) hit.push(o); continue; }
        if (o.inst.type === 'FUT') { if (o.type === 'SL' && (o.side > 0 ? hi >= o.trig! : lo <= o.trig!)) hit.push(o); continue; }
        const q = this.quoteOf(o.inst); if (o.type === 'LMT' ? (o.side > 0 ? q.ask <= o.px! : q.bid >= o.px!) : (o.side > 0 ? q.ltp >= o.trig! : q.ltp <= o.trig!)) hit.push(o);
      }
      hit.sort((a, b) => Number(/stop/i.test(b.why ?? '')) - Number(/stop/i.test(a.why ?? '')));         // both levels in one step: the stop counts, like a careful broker
      for (const o of hit) this.fire(A, o);
      if ((step && this.step % 5 === 0) || A.shut) this.risk(A);
    }
    if (atClose || !step) return;
    // the option market maker keeps himself neutral; the more volatility he has sold, the more he asks for it
    const om = s.om, vega = this.cover(40);
    if (Object.keys(om.pos).length || this.P.ivx) this.P.ivx = Math.round(Math.max(-0.04, Math.min(0.04, -vega / 4e6 * 0.04)) * 1e5) / 1e5;
    this.settle(); for (const k of Object.keys(om.pos)) { const p = om.pos[k]; if (p.inst.type !== 'FUT' && this.over(p.inst.exp, false)) delete om.pos[k]; }
  }
  /** Margin: too little left → the exchange closes the positions. Players who left or were removed are closed the same way. */
  private risk(A: Acct) {
    if (!Object.keys(A.pos).length) { if (A.shut) { A.shut = false; A.ver++; } if (!A.out) this.even(A); return; }
    if (!A.shut) { const m = this.money(A); const need = m.need || Math.max(0, -m.cash); if (need > 0 && m.equity < need * CLOSE_OUT) { A.shut = true; this.tell(A, `Margin call: your equity (${inr(m.equity)}) fell below half of what it must cover (${inr(need)}). The exchange closes your positions.`); this.say('margin', `Margin call for ${A.name}: the exchange closes the positions.`); } }
    if (A.shut) this.closeAll(A, 'Margin call');
  }
  /** An account that ends below zero is covered by the exchange. */
  private even(A: Acct) { const eq = A.cap + A.real - A.ch - A.base; if (eq < -0.005) { this.s.cover += -eq; A.base += eq; A.ver++; this.tell(A, `Your account ended below zero. The exchange covered ${inr(-eq)}.`); } }
  private stopTools(A: Acct, why: string) {
    const t = A.tool; for (const x of [t.prog, t.ice, t.mm]) if (x?.on) { x.on = false; x.why = why; } for (const r of this.E.ordersOf(own(A.uid))) if (r.tag) this.E.cancel(r.id);
  }
  /** Everything at market now, whatever the size. What the book cannot take yet goes in the next steps. */
  private closeAll(A: Acct, why: string) {
    this.stopTools(A, why); A.orders = []; this.tidy(A);
    for (const k of Object.keys(A.pos)) { const p = A.pos[k]; if (!p) continue; const lots = Math.abs(p.q) / this.s.conf.lot, side = -Math.sign(p.q) as Side; if (p.inst.type === 'FUT') this.futuresFill(A, side, lots, why, { band: 0.03 }); else this.optionFill(A, p.inst, side, lots, why); }
    A.ver++; if (!Object.keys(A.pos).length) { A.shut = false; this.even(A); } else A.shut = true;
  }

  // ================================================================ players' own tools: programs, icebergs, quotes
  private toolFill(A: Acct, f: Fill) {
    const t = A.tool, x = f.tag === 'prog' ? t.prog : f.tag === 'ice' ? t.ice : null; if (x) { x.done += f.f; x.val += f.f * f.px; }
    if (f.taker) this.took(A, f.f);
    this.book(A, { type: 'FUT' }, f.s, f.f * this.s.conf.lot, f.px, f.tag === 'prog' ? 'Program' : f.tag === 'ice' ? 'Iceberg' : 'Quotes', true);
    if (x && x.done >= x.lots) { x.on = false; x.why = ''; this.tell(A, `${f.tag === 'prog' ? 'Program' : 'Iceberg'} finished: ${sideWord(x.side).toLowerCase()} ${lotsWord(x.done)} at ${fmt(x.val / x.done)} on average.`, false); }
  }
  private tools() {
    const E = this.E, lot = this.s.conf.lot, FUT: Inst = { type: 'FUT' };
    for (const A of Object.values(this.s.accts)) {
      const t = A.tool; if (A.out || !(t.prog?.on || t.ice?.on || t.mm?.on)) continue;
      const me = own(A.uid), mine = E.ordersOf(me), drop = (tag: string) => { for (const r of mine) if (r.tag === tag) E.cancel(r.id); };
      const halt = (x: { on: boolean; why: string }, name: string, why: string) => { x.on = false; x.why = why; this.tell(A, `${name} stopped. ${why}`); };
      const blocked = (side: Side, n: number) => { const all = n + this.waiting(A, side); return this.poor(A, FUT, side, all * lot, E.d.last) ?? this.tooMany(A, FUT, side, all); };
      const p = t.prog;
      if (p?.on && this.E.d.bt === 0) {
        drop('prog'); const left = p.lots - p.done, plan = p.lots * Math.min(1, (this.step + 1 - p.from) / (p.to - p.from)), late = p.done < plan * 0.85 - 2 || this.step >= p.to - 20;
        if (this.step > p.to + 200) halt(p, 'Program', `Time is over with ${p.done} of ${lotsWord(p.lots)} done.`);
        else if (plan > p.done || late) {
          const n = Math.min(left, Math.max(1, Math.ceil(plan - p.done))), room = this.takeLeft(A), bad = blocked(p.side, n);
          if (bad) halt(p, 'Program', bad);
          else if (late) { const k = Math.min(n, room ?? n); if (k > 0) E.market(me, p.side, k, 0, 'prog'); }
          else E.limit(me, p.side, p.side > 0 ? E.bestBid() ?? E.d.last - 1 : E.bestAsk() ?? E.d.last + 1, n, { tag: 'prog' });      // on time: waits at the best price instead of paying the spread
        }
      }
      const i = t.ice;
      if (i?.on) {
        const cur = mine.find(r => r.tag === 'ice'), n = Math.min(i.show, i.lots - i.done);
        if (!cur || cur.q < n) { drop('ice'); const bad = n > 0 ? blocked(i.side, n) : null; if (bad) halt(i, 'Iceberg', bad); else if (n > 0) E.limit(me, i.side, i.px, n, { tag: 'ice', post: true }); }
      }
    }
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
  private when(steps: number) { const at = this.step + steps, inDay = at % DAY_STEPS; return at < (Math.floor(this.step / DAY_STEPS) + 1) * DAY_STEPS ? hhmm(Math.floor(inDay / SPC)) : 'the next open'; }

  // ================================================================ requests
  /** One request of one person. Everything a player or the Master can do goes through here. */
  req(w: Who, m: any, now: number): Reply {
    const s = this.s, a = String(m?.a ?? ''), A = s.accts[w.uid], inIt = !!A && !A.out;
    const rid = typeof m?.rid === 'string' ? w.uid + ':' + m.rid.slice(0, 24) : ''; if (rid) { const old = s.rids.find(x => x[0] === rid); if (old) return old[1]; }
    const out = this.does(w, a, m, now, A, inIt); if (rid) { s.rids.push([rid, out]); if (s.rids.length > 60) s.rids.shift(); } return out;
  }
  private does(w: Who, a: string, m: any, now: number, A: Acct, inIt: boolean): Reply {
    const s = this.s; if (s.st === 'ended') return no('This competition is over.');
    this.tick(now); if ((s.st as Status) === 'ended') return no('This competition is over.');
    this.mark = s.on ?? 0; try { return this.ask(w, a, m, now, A, inIt); } finally { this.mark = Infinity; }
  }
  private ask(w: Who, a: string, m: any, now: number, A: Acct, inIt: boolean): Reply {
    const s = this.s; if (a === 'join') return this.join(w, m);
    if (MASTER.has(a)) return w.admin ? this.master(w, a, m, now) : no('Only the Master can do that.');
    if (!inIt) return no('You are not in this competition yet.'); if (typeof m.dev === 'string') A.dev = m.dev.slice(0, 40);
    if (a === 'leave') { this.leave(A, 'left'); this.say('player', `${A.name} left.`); return { ok: true, msg: 'You left the competition. Your result stays in the ranking.' }; }
    if (a === 'askRole') { if (!isRole(m.role)) return no('Unknown role.'); if (m.role === A.role) return no(`You already are ${an(A.role)}.`); A.want = m.role as Role; A.ver++; return { ok: true, msg: `Asked for ${ROLES[m.role as Role].name}. The Master decides.` }; }
    if (a === 'seen') return { ok: true };
    if (a === 'cancel') return this.cancel(A, int(m.id, 1, 1e9) ?? 0);
    if (s.st === 'lobby') return no('The competition has not started yet.');
    if (a === 'exits') return this.setExits(A, String(m.key ?? ''), m);
    if (a === 'move') return this.move(A, int(m.id, 1, 1e9) ?? 0, m);
    if (s.st === 'paused') return no('The Master paused the competition. Orders are possible again when it goes on.');
    if (!this.open) return no('The market is closed. It opens again in a moment.');
    if (A.shut) return no('Your positions are being closed. Try again in a moment.');
    if (a === 'order') return this.order(A, m.o ?? {});
    if (a === 'exit') return this.exit(A, String(m.key ?? ''), m.lots == null ? undefined : int(m.lots, 1, 1e6) ?? 0);
    if (a === 'exitAll') return this.exitAll(A, m.cancel !== false);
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
  private enter(w: { uid: string; name: string; lid: string }, role: Role, cap: number) {
    const s = this.s; let A = s.accts[w.uid]; delete s.asks[w.uid];
    if (!A) {
      A = s.accts[w.uid] = { uid: w.uid, name: w.name, lid: w.lid, role, cap, base: 0, gone: 0, pos: {}, orders: [], closed: [], trades: [], real: 0, ch: 0, nid: 1, cid: 1, pn: 0, ver: 1, joined: this.step, since: this.step, last: this.step, n: 0, n0: 0, tool: {}, note: null };
      s.issued += cap; this.say('player', `${A.name} joined.`, `${A.name} joined as ${an(role)}.`); s.bv++; return A;
    }
    // the present result is kept in the record, then the new capital starts from zero gain
    const wasOut = !!A.out, old = A.cap + A.real - A.ch - A.base; if (!wasOut) { A.gone += old - A.cap; s.issued += cap - old; } else s.issued += cap;
    A.base = A.real - A.ch; A.cap = cap; A.role = role; A.since = this.step; A.last = this.step; A.n0 = A.n; A.tool = {}; delete A.win; delete A.fast; delete A.out; delete A.want; A.shut = false; A.ver++;
    this.say('player', wasOut ? `${A.name} is back.` : '', wasOut ? `${A.name} is back as ${an(role)}.` : `${A.name} is now ${an(role)}.`); s.bv++; return A;
  }
  /** Somebody who left comes back to the same account, with the money it had. */
  private back(A: Acct) { const eq = A.cap + A.real - A.ch - A.base; delete A.out; delete this.s.asks[A.uid]; this.s.issued += eq; A.gone -= eq - A.cap; A.last = this.step; A.ver++; this.say('player', `${A.name} is back.`); this.s.bv++; }
  private leave(A: Acct, how: 'left' | 'removed') {
    const why = how === 'left' ? 'Left the competition' : 'Removed'; if (this.open) this.closeAll(A, why); else this.squareAtLast(A, why); if (Object.keys(A.pos).length) this.squareAtLast(A, why);
    const eq = A.cap + A.real - A.ch - A.base; A.gone += eq - A.cap; this.s.issued -= eq; A.out = how; A.shut = false; delete A.want; A.ver++; this.s.bv++;
  }
  /** Closes at the last price without a trade in the book (after the close, or at the end of the competition): the other side is
   *  the option market maker, or for futures whoever holds the opposite position (all futures settle at the same price). */
  private squareAtLast(A: Acct, why: string) {
    A.orders = []; this.stopTools(A, why); this.tidy(A); const L = this.E.d.last;
    for (const k of Object.keys(A.pos)) { const p = A.pos[k]; if (!p) continue; const side = -Math.sign(p.q) as Side, qty = Math.abs(p.q);
      if (p.inst.type === 'FUT') { const n = side * qty / this.s.conf.lot, me = this.E.d.P[own(A.uid)], om = this.E.d.P.om; me[0] += n; me[1] -= n * L; om[0] -= n; om[1] += n * L; this.book(A, p.inst, side, qty, L, why); }
      else { const v = this.P.T(p.inst.exp) <= 0 ? Math.max(0, p.inst.type === 'CE' ? L - p.inst.K : p.inst.K - L) : this.quoteOf(p.inst).ltp; this.omTakes(p.inst, -side as Side, qty, v); this.book(A, p.inst, side, qty, v, why); } }
  }

  // ---------------------------------------------------------------- the Master
  private master(w: Who, a: string, m: any, now: number): Reply {
    const s = this.s, c = s.clock, A: Acct | undefined = s.accts[String(m.uid ?? '')];
    const capOf = (role: Role) => { const v = m.cap == null || m.cap === '' ? s.conf.caps[role] : num(m.cap); return v != null && v >= 10_000 && v <= 1e10 ? v : null; };
    switch (a) {
      case 'start': if (s.st !== 'lobby') return no('It has already started.'); s.st = 'live'; c.at = now; c.until = null; this.say('comp', `${s.conf.name} started. Good luck!`); return { ok: true, msg: 'Started.' };
      case 'pause': if (s.st !== 'live') return no('It is not running.'); s.st = 'paused'; c.at = now - c.at; if (c.until != null) c.until -= now; this.say('comp', 'The Master paused the competition.'); return { ok: true, msg: 'Paused.' };      // while paused `at` keeps the part of a step already gone
      case 'resume': if (s.st !== 'paused') return no('It is not paused.'); s.st = 'live'; c.at = now - Math.max(0, Math.min(STEP_MS, c.at)); if (c.until != null) c.until += now; this.say('comp', 'The competition goes on.'); return { ok: true, msg: 'Running again.' };
      case 'speed': { const x = Number(m.x); if (!(SPEEDS as readonly number[]).includes(x)) return no('Choose 1x, 2x, 5x or 10x.'); if (x === c.speed) return { ok: true }; if (s.st === 'live' && c.until == null) c.at = now - (now - c.at) * c.speed / x; else if (s.st === 'paused' && c.until == null) c.at = c.at * c.speed / x; c.speed = x; this.say('comp', `Speed is ${x}x now: one market day takes ${daysTake(x)}.`); return { ok: true, msg: `Speed ${x}x.` }; }
      case 'end': this.finish(now, 'The Master ended the competition.'); return { ok: true, msg: 'The competition is over. The results are saved.' };
      case 'approve': case 'assign': {
        const role: Role | null = isRole(m.role) ? m.role : null; if (!role) return no('Choose a role.'); const cap = capOf(role); if (cap == null) return no('Capital must be between ₹10,000 and ₹1,000 crore.');
        if (A?.out && A.role === role && (m.cap == null || m.cap === '')) { this.back(A); return { ok: true, msg: `${A.name} is back with the same account.` }; }
        const ask = s.asks[String(m.uid)], who = ask ?? (A ? { uid: A.uid, name: A.name, lid: A.lid } : m.name && m.uid ? { uid: String(m.uid), name: String(m.name).slice(0, 24), lid: String(m.lid ?? '') } : null); if (!who) return no('That request no longer exists.');
        if (A && !A.out) { if (this.open) this.closeAll(A, 'Role changed'); if (Object.keys(A.pos).length || A.orders.length) this.squareAtLast(A, 'Role changed'); this.stopTools(A, 'Role changed'); A.shut = false; }
        this.enter(who, role, cap); return { ok: true, msg: `${who.name} is ${an(role)} with ${inr(cap)}.` };
      }
      case 'reject': { const ask = s.asks[String(m.uid)]; if (ask) { delete s.asks[ask.uid]; return { ok: true, msg: `${ask.name}'s request was turned down.` }; } if (A?.want) { delete A.want; this.tell(A, 'The Master turned down your request for another role.'); return { ok: true, msg: `${A.name} keeps the role ${ROLES[A.role].name}.` }; } return no('That request no longer exists.'); }
      case 'remove': if (!A || A.out) return no('That player is not in the competition.'); this.leave(A, 'removed'); this.say('player', `${A.name} was removed by the Master.`); return { ok: true, msg: `${A.name} was removed.` };
      case 'conf': {
        const n = m.name == null ? null : String(m.name).replace(/[\u0000-\u001f<>]/g, '').trim(); if (n != null) { if (n.length < 2 || n.length > 40) return no('The name needs 2 to 40 characters.'); s.conf.name = n; }
        if (typeof m.ask === 'boolean') s.conf.ask = m.ask; if (typeof m.codeOn === 'boolean') s.conf.codeOn = m.codeOn; if (typeof m.code === 'string' && /^[A-Z0-9-]{4,20}$/.test(m.code)) s.conf.code = m.code;
        if (m.days != null) { const d = int(m.days, 0, 250); if (d == null) return no('0 to 250 market days.'); if (d > 0 && d <= this.s.days.length) return no(`${this.s.days.length} days are already over.`); s.conf.days = d; }
        if (m.range != null) { const r = int(m.range, 1, 100); if (r == null) return no('The range of a market order: 1 to 100 points.'); s.conf.range = r; }
        if (typeof m.timer === 'boolean') { s.conf.breakMs = m.timer ? BREAK_MS : 0; if (!m.timer && s.clock.until != null && s.st === 'live') s.clock.until = Math.min(s.clock.until, now); }
        return { ok: true, msg: 'Saved.' };
      }
    }
    return no('Unknown request.');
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
    if (x?.type === 'FUT') return { type: 'FUT' }; if (x?.type !== 'CE' && x?.type !== 'PE') return 'Unknown contract.';
    const K = Number(x.K), exp = Number(x.exp), last = this.E.d.last; if (!(K > 0) || K % 50 !== 0 || Math.abs(K - last) > 3000) return 'This strike cannot be traded now.';
    if (!this.P.expiries().some(e => e.d === exp) || this.P.T(exp) <= 0) return 'This expiry is over. Choose another one.'; return { type: x.type, K, exp };
  }
  private order(A: Acct, x: any): Reply {
    const inst = this.contract(x.inst); if (typeof inst === 'string') return no(inst);
    const side: Side | null = x.side === 1 || x.side === -1 ? x.side : null; if (!side) return no('Choose Buy or Sell.');
    const lots = int(x.lots, 1, MAX_ORDER_LOTS); if (lots == null) return no(`Enter 1 to ${MAX_ORDER_LOTS} lots.`);
    const type = x.type as Order['type']; if (type !== 'MKT' && type !== 'LMT' && type !== 'SL') return no('Unknown order type.');
    if ((A.tool.lab?.quiet ?? 0) > this.step) return no('You started a market event: you can trade again 1 minute after it.');
    const lot = this.s.conf.lot, fut = inst.type === 'FUT', q = this.quoteOf(inst), px = num(x.px), trig = num(x.trig), opt = (v: unknown) => { const y = num(v); return y != null && y > 0 ? y : null; };
    if (type === 'LMT' && !(px! > 0)) return no('Enter a limit price.');
    if (type === 'SL') { if (!(trig! > 0)) return no('Enter a trigger price.'); if (side > 0 ? trig! <= q.ltp : trig! >= q.ltp) return no(side > 0 ? 'A buy stop order needs a trigger above the LTP.' : 'A sell stop order needs a trigger below the LTP.'); }
    if (fut && ((type === 'LMT' && Math.abs(px! / q.ltp - 1) > 0.1) || (type === 'SL' && Math.abs(trig! / q.ltp - 1) > 0.1))) return no('The price is more than 10% away from the market.');
    let ref = type === 'LMT' ? px! : type === 'SL' ? trig! : side > 0 ? q.ask : q.bid; const qty = lots * lot;
    if (type === 'MKT') {                                       // a large order gets a worse price than the first one shown: the money check uses that price
      const n = fut ? lots : lots > FREE_LOTS ? Math.round(Math.abs(q.delta) * lots) : 0, at = n ? this.E.estimate((fut ? side : Math.sign(q.delta) * side) as Side, Math.min(n, 300)) : null;
      if (at != null) { if (fut) ref = at; else { const y = this.quoteOf(inst, at); ref = side > 0 ? Math.max(ref, y.ask) : Math.min(ref, y.bid); } }
    }
    const bad = this.poor(A, inst, side, qty, ref) ?? this.tooMany(A, inst, side, lots); if (bad) return no(bad);
    // resting futures orders can all be filled at once: together they must fit the margin and the limits too
    if (fut) { const wait = this.waiting(A, side); if (wait) { const b2 = this.poor(A, inst, side, qty + wait * lot, ref) ?? this.tooMany(A, inst, side, lots + wait); if (b2) return no(`Together with your waiting orders: ${b2}`); } }
    const o: Order = { id: A.nid, inst, side, qty, lots, type, ...(type === 'LMT' ? { px: fut ? Math.round(px!) : r2(px!) } : {}), ...(type === 'SL' ? { trig: trig! } : {}), tgt: opt(x.tgt), sl: opt(x.sl), ulTP: opt(x.ulTP), ulSL: opt(x.ulSL), t: this.P.stamp(), src: String(x.src ?? '').slice(0, 40) };
    const wrong = this.badExits(o, ref, q.delta); if (wrong) return no(wrong);
    A.nid++; A.ver++;
    if (type === 'MKT' || (fut && type === 'LMT' && ROLES[A.role].burst != null && this.E.lotsTo(side, o.px!) > 0)) { if (type === 'LMT') o.hot = 1; this.go(A, o); return this.said(A, o); }
    A.orders.push(o); this.s.look = 1; if (fut && type === 'LMT') { this.rest(A, o); this.settle(); } return { ok: true, id: o.id, msg: A.orders.includes(o) ? 'Order placed.' : 'Order filled.' };
  }
  /** The answer to an order that takes lots at once. */
  private said(A: Acct, o: Order): Reply {
    const all = o.all ?? o.lots, done = o.done ?? 0, on = A.orders.includes(o), avg = done ? p2(o.val! / done) : '';
    if (done >= all) return { ok: true, id: o.id, msg: `Filled at ${avg}.` };
    if (!on) return done ? { ok: true, id: o.id, msg: `${done} of ${lotsWord(all)} filled at ${avg}. ${A.note?.text.split('. ').slice(1).join('. ') ?? ''}`.trim() } : no(A.note?.text ?? 'The order was cancelled.');
    return { ok: true, id: o.id, msg: done ? `${done} of ${lotsWord(all)} filled at ${avg} so far. The rest follows.` : 'Order sent. It fills as soon as somebody takes the other side.' };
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
    A.orders = A.orders.filter(x => x !== o); this.tidy(A); A.ver++; return { ok: true, msg: taking(o) && o.done ? `The rest is cancelled: ${o.done} of ${lotsWord(o.all ?? o.done)} ${o.exit ? 'closed' : 'filled'}.` : o.exit && taking(o) ? 'Exit stopped.' : o.exit ? (isTarget(o) ? 'Target removed.' : 'Stop removed.') : 'Cancelled.' };      // only this one: a target without a stop is allowed, and the other way round (0.35.0)
  }
  /** Closes a position, or `part` lots of it. One press is enough: it goes on until it is done. What is still being bought for it stops first. */
  private exit(A: Acct, key: string, part?: number): Reply {
    const p = A.pos[key]; if (!p) return no('That position is already closed.');
    if ((A.tool.lab?.quiet ?? 0) > this.step) return no('You started a market event: you can trade again 1 minute after it.');
    const lot = this.s.conf.lot, all = Math.abs(p.q) / lot, lots = part == null ? all : part, side = -Math.sign(p.q) as Side; if (lots < 1 || lots > all) return no(`Enter 1 to ${all} lots: that is what you hold.`);
    if (p.inst.type === 'FUT' && lots >= all) for (const [x, name] of [[A.tool.prog, 'Program'], [A.tool.ice, 'Iceberg'], [A.tool.mm, 'Quotes']] as const) if (x?.on) { x.on = false; x.why = 'You closed the position.'; for (const r of this.E.ordersOf(own(A.uid))) if (r.tag) this.E.cancel(r.id); this.tell(A, `${name} stopped: you closed the position.`, false); }
    if (lots >= all) for (const o of A.orders.slice()) if (!o.exit && taking(o) && keyOf(o.inst) === key) this.end(A, o);
    const old = A.orders.find(o => o.exit && o.type === 'MKT' && keyOf(o.inst) === key); if (old) { old.all = (old.done ?? 0) + lots; old.lots = lots; old.qty = lots * lot; A.ver++; this.fillUp(A, old); return this.left(A, old, lots, all); }
    const o: Order = { id: A.nid++, inst: p.inst, side, qty: lots * lot, lots, type: 'MKT', exit: true, why: 'Manual exit', t: this.P.stamp() }; this.go(A, o); return this.left(A, o, lots, all);
  }
  private left(A: Acct, o: Order, lots: number, all: number): Reply { return !A.orders.includes(o) ? { ok: true, msg: lots >= all ? 'Closed at market.' : `${lotsWord(lots)} closed at market.` } : { ok: true, id: o.id, msg: `Exiting: ${o.done ?? 0} of ${lotsWord(o.all ?? lots)} closed. The rest follows.` }; }
  private exitAll(A: Acct, cancel: boolean): Reply {
    const k = Object.keys(A.pos); if (cancel) { for (const o of A.orders.slice()) if (!o.exit) { if (taking(o)) this.end(A, o); else A.orders = A.orders.filter(x => x !== o); } this.tidy(A); A.ver++; }
    if (!k.length) return cancel ? { ok: true, msg: 'All waiting orders are cancelled.' } : no('You have no open position.');
    let bad: Reply | null = null; for (const x of k) { const r = this.exit(A, x); if (!r.ok) bad = r; } const left = Object.keys(A.pos).length;
    return bad ?? { ok: true, msg: left ? `Closing ${left} position${left === 1 ? '' : 's'}. The rest follows.` : 'All positions closed at market.' };
  }

  // ---------------------------------------------------------------- tools and controls of the roles
  private tool(A: Acct, m: any): Reply {
    const R = ROLES[A.role], t = A.tool, d = this.E.d, kind = String(m.t ?? ''), side: Side | null = m.side === 1 || m.side === -1 ? m.side : null;
    const drop = (tag: string) => { for (const r of this.E.ordersOf(own(A.uid))) if (r.tag === tag) this.E.cancel(r.id); };
    if (kind === 'program' && R.tools.includes('program')) {
      if (m.stop) { if (!t.prog?.on) return no('No program is running.'); t.prog.on = false; t.prog.why = 'Stopped by you.'; drop('prog'); A.ver++; return { ok: true, msg: `Program stopped: ${t.prog.done} of ${lotsWord(t.prog.lots)} done.` }; }
      if (t.prog?.on) return no('A program is already running. Stop it first.'); if (t.ice?.on) return no('An iceberg is running. Stop it first.');
      const lots = int(m.lots, 2, R.maxLots! * 2), mins = int(m.mins, 2, 240); if (!side) return no('Choose Buy or Sell.'); if (lots == null) return no(`Enter 2 to ${R.maxLots! * 2} lots.`); if (mins == null) return no('Enter 2 to 240 market minutes.');
      const bad = this.tooMany(A, { type: 'FUT' }, side, lots); if (bad) return no(bad);
      const least = Math.ceil(lots / (R.pace * 60)); if (mins < least) return no(`${lotsWord(lots)} need at least ${least} minutes: ${an(A.role)} takes at most ${R.pace * 60} lots a minute.`);
      t.prog = { side, lots, done: 0, val: 0, from: this.step, to: this.step + mins * SPC, on: true, why: '' }; A.ver++; return { ok: true, msg: `Program started: ${side > 0 ? 'buy' : 'sell'} ${lotsWord(lots)} over ${mins} minutes.` };
    }
    if (kind === 'iceberg' && R.tools.includes('iceberg')) {
      if (m.stop) { if (!t.ice?.on) return no('No iceberg is running.'); t.ice.on = false; t.ice.why = 'Stopped by you.'; drop('ice'); A.ver++; return { ok: true, msg: `Iceberg stopped: ${t.ice.done} of ${lotsWord(t.ice.lots)} done.` }; }
      if (t.ice?.on) return no('An iceberg is already running. Stop it first.'); if (t.prog?.on) return no('A program is running. Stop it first.');
      const lots = int(m.lots, 2, R.maxLots! * 2), show = int(m.show, 1, 50), px = num(m.px); if (!side) return no('Choose Buy or Sell.'); if (lots == null) return no(`Enter 2 to ${R.maxLots! * 2} lots.`); if (show == null || show > lots) return no('Show 1 to 50 lots, not more than the whole order.');
      if (px == null || Math.abs(px / d.last - 1) > 0.05) return no('Enter a price within 5% of the market.'); if (side > 0 ? px >= (this.E.bestAsk() ?? d.last) : px <= (this.E.bestBid() ?? d.last)) return no(`An iceberg waits in the book: its price must be ${side > 0 ? 'below' : 'above'} the market (${fmt(d.last)}).`);
      const bad = this.tooMany(A, { type: 'FUT' }, side, lots); if (bad) return no(bad);
      t.ice = { side, px: Math.round(px), lots, show, done: 0, val: 0, on: true, why: '' }; A.ver++; return { ok: true, msg: `Iceberg placed: ${side > 0 ? 'buy' : 'sell'} ${lotsWord(lots)} at ${fmt(px)}, showing ${show}.` };
    }
    if (kind === 'quotes' && R.tools.includes('quotes')) {
      if (m.stop) { if (t.mm) { t.mm.on = false; t.mm.why = 'Stopped by you.'; } drop('mm'); A.ver++; return { ok: true, msg: 'Quotes withdrawn. Your inventory stays open.' }; }
      const gap = int(m.gap, 1, 25), size = int(m.size, 1, 50), levels = int(m.levels, 1, 5), max = int(m.max, 5, R.maxLots!); if (gap == null) return no('Distance: 1 to 25 points from the price.'); if (size == null) return no('Size: 1 to 50 lots at each price.'); if (levels == null) return no('1 to 5 prices on each side.'); if (max == null) return no(`Inventory limit: 5 to ${R.maxLots} lots.`);
      t.mm = { on: true, gap, size, levels, max, lean: m.lean !== false, why: '' }; A.ver++; return { ok: true, msg: `Quoting ${size} lots × ${levels} on both sides, ${gap} point${gap === 1 ? '' : 's'} from the price.` };
    }
    if (['vol', 'event', 'lab'].includes(kind) && (R.tools as string[]).includes(kind)) { const lock = this.asleep(A); if (lock) return no(lock); return kind === 'vol' ? this.setVol(A, m) : kind === 'event' ? this.setEvent(A, m) : this.setLab(A, m); }
    return no(`${an(A.role, true)} does not have this tool.`);
  }
  /** To everybody, without the name of who did it: roles stay hidden. The Master reads the name. */
  private announce(p: Omit<Plan, 'at'>, note: string, steps = NOTICE_STEPS) { const A = this.s.accts[p.by]; this.s.plan.push({ ...p, at: this.step + steps }); this.say('ctl', note[0].toUpperCase() + note.slice(1), A ? `${A.name}: ${note}` : note); }
  private setVol(A: Acct, m: any): Reply {
    const level = String(m.level) as VolLevel; if (!Object.prototype.hasOwnProperty.call(VOL_LEVELS, level)) return no('Choose Calm, Normal or Active.');
    const v = A.tool.vol, wait = v ? VOL_EVERY_MIN * SPC - (this.step - v.at) : 0; if (wait > 0) return no(`One change in ${VOL_EVERY_MIN} market minutes. The next one is possible in ${Math.ceil(wait / SPC)}.`);
    A.tool.vol = { level, at: this.step }; A.ver++; this.announce({ kind: 'vol', ctl: { vol: VOL_LEVELS[level] }, by: A.uid, text: `Background volatility is ${level} now.` }, `background volatility goes to ${level} at ${this.when(NOTICE_STEPS)}.`);
    return { ok: true, msg: `Announced. It changes in 2 market minutes.` };
  }
  private setEvent(A: Acct, m: any): Reply {
    const ev = String(m.ev) as EventKind; if (!Object.prototype.hasOwnProperty.call(EVENT_NAMES, ev)) return no('Choose an event.');
    const day = Math.floor(this.step / DAY_STEPS), e = A.tool.ev && A.tool.ev.day === day ? A.tool.ev : { day, n: 0, at: -99999 }; if (e.n >= EVENTS_A_DAY) return no(`${EVENTS_A_DAY} events a day. You have used them.`);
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
    const all: Row[] = Object.values(this.s.accts).filter(A => !(A.out === 'removed' && !A.n)).map(A => { const eq = A.out ? A.cap + (A.real - A.ch - A.base) : this.equity(A); return { uid: A.uid, name: A.name, role: A.role, group: ROLES[A.role].group, eq: r2(eq), cap: A.cap, ret: Math.round((eq / A.cap - 1) * 1e5) / 1e3, n: A.n - A.n0, rank: 0, ...(A.out ? { out: A.out } : {}) }; });
    const g: Record<string, number> = {}; all.sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || b.ret - a.ret || a.name.localeCompare(b.name)); for (const r of all) r.rank = g[r.group!] = (g[r.group!] ?? 0) + 1; return all;
  }
  /** The ranking as this person may see it. Before the end nobody but the Master learns another player's role or capital: one list of all, by
   *  result. (nulls: the screen knows about hidden roles; one from before 0.36.0 gets the same in words it can read.) */
  private board(w: Who, nulls: boolean): Row[] {
    const all = this.s.results ?? this.rows(); if (w.admin || this.s.st === 'ended') return all;
    return all.slice().sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || b.ret - a.ret || a.name.localeCompare(b.name)).map((r, i) => (r.uid === w.uid ? { ...r, place: i + 1 } : { uid: r.uid, name: r.name, ret: r.ret, n: r.n, rank: i + 1, place: i + 1, ...(r.out ? { out: r.out } : {}), ...(nulls ? { role: null, group: null, eq: null, cap: null } : { role: 'retail' as Role, group: 'retail' as Group, eq: 0, cap: 0 }) }));
  }
  /** The ranking's version: it moves on with the clock (every 5 steps) and at once with a trade or a new player. A screen that has
   *  this version already gets no new ranking. */
  get bn() { return this.s.bv * 1e6 + Math.floor(this.step / 5); }
  /** Who gained and who lost since the start: the sum of all lines is always zero. Before the end the players are one line for everybody but the
   *  Master: "Institutions (players)" in a small group would tell who has a role. */
  flows(open = true) {
    const lot = this.s.conf.lot, d = this.E.d, by: Record<Group, { n: number; v: number }> = { retail: { n: 0, v: 0 }, inst: { n: 0, v: 0 }, control: { n: 0, v: 0 } };
    for (const A of Object.values(this.s.accts)) { const g = by[ROLES[A.role].group]; g.n++; g.v += A.gone + (A.out ? 0 : this.equity(A) - A.cap); }
    let om = this.s.om.cash + this.E.pnl('om') * lot; for (const p of Object.values(this.s.om.pos)) om += p.q * this.quoteOf(p.inst).ltp;
    const rows = open ? (Object.keys(by) as Group[]).filter(g => by[g].n).map(g => ({ k: g as string, name: `${GROUPS[g]} (players)`, v: r2(by[g].v) })) : [{ k: 'players', name: 'Players', v: r2(by.retail.v + by.inst.v + by.control.v) }];
    for (const b of BOTS) rows.push({ k: b, name: BOT_NAMES[b], v: r2(b === 'om' ? om : (d.P[b][1] + d.P[b][0] * d.last) * lot) });
    rows.push({ k: 'ex', name: 'Exchange (charges)', v: r2(this.s.fees - this.s.cover) }); return rows;
  }
  /** All the money there is minus what was put in: 0, always. (Checked by the tests after every step.) */
  leak() { let v = this.s.fees - this.s.cover - this.s.issued; const lot = this.s.conf.lot; for (const A of Object.values(this.s.accts)) if (!A.out) v += this.equity(A); for (const b of BOTS) v += this.E.pnl(b) * lot; v += this.s.om.cash; for (const p of Object.values(this.s.om.pos)) v += p.q * this.quoteOf(p.inst).ltp; return v; }

  /** For everybody who is signed in: is there a competition, and what am I in it. */
  hello(w: Who) {
    const s = this.s, A = s.accts[w.uid]; if (s.st === 'ended' && !A && !w.admin) return null;
    return { id: s.conf.id, name: s.conf.name, st: s.st, ended: s.endedAt, players: this.live().length, ask: s.conf.ask, codeOn: s.conf.codeOn, speed: s.clock.speed, days: s.conf.days, day: this.P.k + (this.step ? 1 : 0),
      me: A && !A.out ? { role: A.role, cap: A.cap, want: A.want ?? null } : null, asked: s.asks[w.uid]?.role ?? null, out: A?.out ?? null, ...(w.admin ? { asks: Object.keys(s.asks).length + this.live().filter(x => x.want).length } : {}) };
  }
  private stepsFrom(T: Today, from: number): { steps: string; ok: boolean } {
    const mi = Math.floor(from / SPC), openOf = (i: number) => (i === 0 ? T.open : T.bars[i - 1][3]), out = { last: [] as number[], hi: [] as number[], lo: [] as number[], v: [] as number[] }; let before = from === 0 ? T.open : NaN;
    for (let i = mi; i < T.bars.length; i++) { if (!T.steps[i]) return { steps: '', ok: false }; const d = decodeSteps(openOf(i), T.steps[i]), skip = i === mi ? from % SPC : 0; if (i === mi) before = skip ? d.last[skip - 1] : openOf(i); for (let j = skip; j < d.last.length; j++) { out.last.push(d.last[j]); out.hi.push(d.hi[j]); out.lo.push(d.lo[j]); out.v.push(d.v[j]); } }
    const skip = mi >= T.bars.length ? from - T.bars.length * SPC : 0; if (mi >= T.bars.length) before = skip > 0 ? this.s.cur[skip - 1]?.[0] ?? NaN : openOf(T.bars.length);
    for (const x of this.s.cur.slice(skip)) { out.last.push(x[0]); out.hi.push(x[1]); out.lo.push(x[2]); out.v.push(x[3]); }
    return { steps: out.last.length ? encodeSteps(before, out) : '', ok: true };
  }
  /** Everything that is new for this person since the cursor. Only players of the competition and the Master see the market. */
  view(w: Who, cur: Cursor, now: number) {
    const s = this.s, A = s.accts[w.uid], T = s.today, G = this.step; if (!w.admin && !A) return null;
    const out: Record<string, unknown> = { id: s.conf.id, name: s.conf.name, st: s.st, now, G, speed: s.clock.speed, can: 6, range: s.conf.range ?? RANGE, ...(this.E.d.bt ? { part: [this.E.d.last, this.E.d.hi, this.E.d.lo, this.E.d.vol] } : {}), until: s.clock.until, ivx: this.P.ivx, touch: [this.E.bestBid(), this.E.bestAsk()], dep: this.E.depth(5), players: this.live().length };
    const dayStart = T ? T.k * DAY_STEPS : 0;
    if (cur.G === -2) { /* a control screen: no candles */ }
    else if (cur.G < 0) {
      out.mp = { id: s.conf.id, name: s.conf.name, start: s.conf.start, price0: s.conf.price0, lot: s.conf.lot, hseed: s.conf.hseed, created: s.conf.created };
      out.days = s.days; if (T && s.days.length <= T.k) { const n = T.bars.length * SPC; out.today = { k: T.k, date: T.date, prev: T.prev, open: T.open, bars: T.bars, from: n, steps: this.stepsFrom(T, n).steps }; }
    } else if (cur.G < G) {
      if (T && cur.G >= dayStart) { const x = this.stepsFrom(T, cur.G - dayStart); if (x.ok) { out.k = T.k; out.from = cur.G - dayStart; out.open = T.open; out.steps = x.steps; } else out.again = true; }
      else out.again = true;                                                          // the screen missed the end of a day: it loads the market again
    } else if (cur.G > G) out.again = true;
    if (cur.F != null && T && s.days.length <= T.k) {                                   // order flow: the minutes this screen does not have, and the one in progress
      const n = T.bars.length, from = Math.max(0, n - FLOW_MINUTES, Math.min(n, cur.F - T.k * DAY)), F = T.flow ?? [], H = T.heat ?? [], lo = this.E.d.last - HEAT_REACH;
      out.flow = { k: T.k, from, f: Array.from({ length: n - from }, (_, i) => F[from + i] ?? ''), h: Array.from({ length: n - from }, (_, i) => H[from + i] ?? ''), now: packFoot(this.E.d.fp), book: packHeat({ lo, q: this.E.bookAt(lo, 2 * HEAT_REACH + 1) }) };
    }
    if (cur.fn < s.fn) out.feed = s.feed.filter(f => f.n > cur.fn && (w.admin || f.text)).map(f => ({ n: f.n, step: f.step, k: f.k, text: w.admin ? f.full ?? f.text : f.text }));
    const bn = this.bn; if (bn !== cur.bn) { out.bn = bn; out.board = this.board(w, cur.F != null); out.flows = this.flows(w.admin || s.st === 'ended'); }
    if (A) { const m = this.money(A); out.bal = { cash: r2(m.cash), free: r2(m.free), need: r2(m.need), equity: r2(m.equity), take: this.takeLeft(A), lock: ROLES[A.role].group === 'control' ? this.asleep(A) : null }; if (A.ver !== cur.ver && cur.ver !== -2) out.acct = this.acctView(A, cur.cid ?? 0, cur.ver); }
    if (w.admin) out.master = { code: s.conf.code, codeOn: s.conf.codeOn, ask: s.conf.ask, days: s.conf.days, range: s.conf.range ?? RANGE, timer: s.conf.breakMs > 0, caps: s.conf.caps, asks: Object.values(s.asks), ctl: this.E.d.ctl, players: Object.values(s.accts).map(x => ({ uid: x.uid, name: x.name, lid: x.lid, role: x.role, cap: x.cap, want: x.want ?? null, out: x.out ?? null, eq: r2(x.out ? x.cap + x.real - x.ch - x.base : this.equity(x)), n: x.n - x.n0, held: this.lotsHeld(x), on: now - (this.seen[x.uid] ?? 0) < 30_000, idle: this.step - Math.max(x.last, x.since) })) };
    return out;
  }
  private acctView(A: Acct, cid: number, ver: number) { return { ver: A.ver, role: A.role, cap: A.cap, base: A.base, want: A.want ?? null, out: A.out ?? null, since: A.since, dev: A.dev, note: A.note, tool: A.tool, ctl: ROLES[A.role].tools.includes('lab') ? this.E.d.ctl : undefined, state: { real: A.real, ch: A.ch, pos: A.pos, orders: A.orders, closed: A.closed.filter(c => c.id >= cid || (c.u ?? 0) > ver), trades: A.trades.slice(0, 60), nid: A.nid, cid: A.cid } }; }
}

/** What everybody in the market can see. The bots' hidden moves (stop hunts, icebergs, programs) stay hidden. */
const PUBLIC = new Set(['open', 'news', 'bignews', 'flash', 'cascade', 'liq']);
const MASTER = new Set(['start', 'pause', 'resume', 'speed', 'end', 'approve', 'reject', 'assign', 'remove', 'conf']);
const sideWord = (s: number) => (s > 0 ? 'Buy' : 'Sell');
const an = (r: Role, cap = false) => (cap ? 'A' : 'a') + (/^[AEIOU]/.test(ROLES[r].name) ? 'n ' : ' ') + ROLES[r].name;
/** How long one market day (6 hours 15 minutes) takes at a speed. */
export const daysTake = (x: number) => { const m = Math.round(DAY / x); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; };
export { IDLE_MS };
