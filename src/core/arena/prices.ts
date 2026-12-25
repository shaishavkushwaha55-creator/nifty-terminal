// Time and option prices of a competition's market (0.30.0): the same calendar and option model as the terminal
// (core/sim/pricing.ts), so the server fills an option at the price the player's screen shows.
import { isTradingDay } from '../mp/tape';
import { EVEN, MEAN_FROM, MEAN_MIN, averaged, bsFull, expiryDays, ivAtMinute, ivAtmAt, lately, modelOf, newVol, optionQuote, r05, skewIv, stirOf, volAt, volNow, volStep, type OptModel, type OptQuote, type Vol } from '../sim/pricing';
import { SPC } from './engine';
import { openMs } from '../markets';
import { atAsk, wayOf } from './prints';
import type { World } from './world';

export type Inst = { type: 'FUT' } | { type: 'CE' | 'PE'; K: number; exp: number };
export const keyOf = (i: Inst) => i.type === 'FUT' ? 'FUT' : `${i.exp}|${i.K}|${i.type}`;
/** The last finished minutes: closing price, day number, and that minute's volatility once worked out. Since 0.46.0 (x): where volatility comes from, after the last one of
 *  them; n: its number, counted from the first minute of the competition; lv: how much the market is set to move, against normal, as it was announced last. */
export interface Minutes { c: number[]; d: number[]; v: (number | null)[]; x?: Vol; n?: number; lv?: number }
/** … as a screen gets it: f, s, e of `Vol`, then lv and n. */
export type VolNews = [number, number, number, number, number];

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], KEEP = 130;
const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const keyOfDate = (x: Date) => x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
export const hhmm = (m: number, open = 555) => { const t = open + m; return pad(Math.floor(t / 60)) + ':' + pad(t % 60); };

export class Prices {
  /** The day and the minute of the last finished step, the price now, and the option market maker's own shift of volatility. */
  k = 0; m = 0; last = 0; ivx = 0;
  /** The market's own clock (step, beat in it) and its minute so far: what an option's last trade follows from (0.51.0). */
  tape: { step: number; bt: number; cur: number[]; cs: number[][] } | null = null;
  private memo = { at: -1, last: NaN, ivx: NaN, n: -1, lv: 1, v: 0 };
  constructor(readonly W: World, readonly mins: Minutes) {}
  /** How the options of this market are priced now. */
  get M(): OptModel { const B = this.W.prices, P = B ? modelOf(B, this.mins.lv) : EVEN; if (!this.W.def.mean) return P; if (this.kept?.[0] !== P) this.kept = [P, averaged(P, d => this.means(d), (d, m) => this.sum(d, m))]; return this.kept![1]; }
  // ---------- expiries that are settled at the average from 15:00 to 15:30 (0.62.0: sim/pricing.ts) ----------
  private kept: [OptModel, OptModel] | null = null; private meant: boolean[] = [];
  private means(d: number): boolean { return this.meant[d] ??= this.W.def.mean!(this.date(d)); }
  /** What the closing prices of today add up to from 15:00 up to (without) minute m: the engine keeps the last 130 minutes. For a day before, NIFTY's price now stands in for each of them: nothing of it is held any more. */
  private sum(d: number, m: number): number {
    const n = Math.min(m - MEAN_FROM, MEAN_MIN), t = this.tape; if (n <= 0) return 0; if (d !== this.k || !t) return n * this.last;
    const i = t.cs.length - Math.floor((t.step - d * this.W.steps) / SPC) + MEAN_FROM; let s = 0; for (let j = 0; j < n; j++) s += t.cs[i + j]?.[3] ?? this.last; return s;
  }
  /** The average with which an expiry of today would end at NIFTY's price now, to 0.05: at 15:30 it is what the options are settled at. null: another day's, or this market settles at the last price. */
  ends(exp: number): number | null { const e = exp === this.k ? this.M.end?.(this.last, exp, this.k, this.m) : null; return e ? r05(e.F) : null; }

  /** Puts the clock just after `steps` steps of the competition. */
  at(steps: number, last: number) { const s = Math.max(1, steps), D = this.W.steps; this.k = Math.floor((s - 1) / D); this.m = Math.min(this.W.len(this.k) - 1, Math.floor((s - 1 - this.k * D) / SPC)); this.last = last; }      // after a day that closed early: its own last minute
  /** A minute is over: its closing price joins the history that option volatility looks back on. lv: how much the market was set to move in it. */
  push(close: number, day: number, lv = 1) {
    const M = this.mins, B = this.W.prices; if (B) { const n = M.c.length, p = n && M.d[n - 1] === day ? M.c[n - 1] : null, m = p == null ? 0 : (M.n ?? 0) + 1 - day * this.W.DAY; M.x = volStep(M.x ?? newVol(close, B), close, p, m, lv); M.n = day * this.W.DAY + m; M.c = [close]; M.d = [day]; M.v = []; return; }
    M.c.push(close); M.d.push(day); M.v.push(null); if (M.c.length > KEEP) { M.c.shift(); M.d.shift(); M.v.shift(); } }

  date(k: number) { return this.W.date(k); }
  label(k: number) { const [, mo, d] = this.date(k).split('-').map(Number); return pad(d) + ' ' + MON[mo - 1]; }
  /** A minute of the session by the market's own clock. */
  clock(m: number) { return hhmm(m, this.W.def.open); }
  stamp() { return this.label(this.k) + ' ' + this.clock(this.m); }
  /** The moment of that stamp in UTC (ms): where clocks change in spring and autumn a date and a time alone do not say it. */
  utc() { return openMs(this.W.def, this.date(this.k)) + this.m * 60_000; }
  /** The minute now, counted from the competition's first one. */
  cursor() { return this.k * this.W.DAY + this.m; }
  name(i: Inst) { return i.type === 'FUT' ? (this.W.inr ? 'NIFTY FUT' : this.W.name) : `NIFTY ${this.label(i.exp)} ${i.K} ${i.type}`; }
  T(exp: number) { return this.M.time(exp, this.k, this.m); }
  expiries(m = this.m) { return expiryDays(this.k, m, i => localDate(this.date(i)), x => isTradingDay(keyOfDate(x))); }

  /** At-the-money volatility: the terminal's own average of the last hour, plus the option market maker's shift. */
  atm() {
    const { c, d, v, x, lv = 1 } = this.mins, B = this.W.prices, n = B ? this.mins.n ?? -1 : c.length, q = this.memo;
    if (q.at === this.cursor() && q.last === this.last && q.ivx === this.ivx && q.n === n && q.lv === lv) return q.v;
    if (B) { const j = c.length - 1, iv = volNow(x ?? newVol(this.last, B), B, this.last, j >= 0 && d[j] === this.k ? c[j] : null, this.m, lv) + this.ivx; this.memo = { at: this.cursor(), last: this.last, ivx: this.ivx, n, lv, v: iv }; return iv; }
    const close = (j: number) => (j < n ? c[j] : this.last), day = (j: number) => (j < n ? d[j] : this.k);
    const iv = ivAtmAt(n, j => { if (j < n) return v[j] ?? (v[j] = ivAtMinute(j, close, day)); return ivAtMinute(j, close, day); }) + this.ivx;
    this.memo = { at: this.cursor(), last: this.last, ivx: this.ivx, n, lv, v: iv }; return iv;
  }
  /** Volatility if NIFTY stood there at this moment. */
  private ivIf(spot: number) { return this.W.prices ? volAt(this.atm(), this.last, spot) : this.atm(); }
  option(i: { type: 'CE' | 'PE'; K: number; exp: number }, spot = this.last): OptQuote { return optionQuote(i.type, i.K, i.exp, spot, this.k, this.m, this.ivIf(spot), this.M, this.W.spread ? this.stir : undefined); }
  /** How restless those are who quote options (0.52.0): worked out from what a screen knows too. */
  private get stir(): number {
    const t = this.tape, S = this.last; let move = 0; if (t) { const n = Math.floor((t.step % this.W.steps) / SPC), b = n && t.cs.length ? t.cs[t.cs.length - 1] : null; move = lately(S - t.cur[0], b ? b[3] - b[0] : 0, (t.step % SPC) / SPC) / S; }
    return stirOf(this.W.prices!, this.atm(), this.m, move);
  }
  /** The same with the price it traded at last: at the bid or at the ask (0.51.0). In a competition from before that it is the middle of the two. */
  traded(i: { type: 'CE' | 'PE'; K: number; exp: number }): OptQuote { const q = this.option(i), t = this.tape; if (t && this.W.prints && !q.expired) q.ltp = atAsk(i.type, i.K, i.exp, this.last, q.T!, wayOf(this.last, t.cur[0]), t.step * 15 + t.bt) ? q.ask : q.bid; return q; }
  /** An option's model price at another NIFTY level, now (for margins: at the volatility of now). */
  value(i: { type: 'CE' | 'PE'; K: number; exp: number }, spot: number) { return bsFull(spot, i.K, this.T(i.exp), skewIv(this.atm(), i.K, spot, i.exp, this.k, this.m, this.M), i.type).p; }
  /** What a screen needs to work out the same volatility; null: the model before 0.46.0. */
  news(): VolNews | null { const { x, lv = 1, n = -1 } = this.mins; return this.W.prices && x ? [x.f, x.s, x.e, lv, n] : null; }
}
