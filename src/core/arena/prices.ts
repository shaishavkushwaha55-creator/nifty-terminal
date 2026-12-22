// Time and option prices of a competition's market (0.30.0): the same calendar and option model as the terminal
// (core/sim/pricing.ts), so the server fills an option at the price the player's screen shows.
import { dateOfDay, isTradingDay } from '../mp/tape';
import { bsFull, expiryDays, ivAtMinute, ivAtmAt, optionQuote, skewIv, timeToExpiry, type OptQuote } from '../sim/pricing';
import { DAY, DAY_STEPS, SPC } from './engine';

export type Inst = { type: 'FUT' } | { type: 'CE' | 'PE'; K: number; exp: number };
export const keyOf = (i: Inst) => i.type === 'FUT' ? 'FUT' : `${i.exp}|${i.K}|${i.type}`;
/** The last finished minutes: closing price, day number, and that minute's volatility once worked out. */
export interface Minutes { c: number[]; d: number[]; v: (number | null)[] }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], KEEP = 130;
const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const keyOfDate = (x: Date) => x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
export const hhmm = (m: number) => { const t = 555 + m; return pad(Math.floor(t / 60)) + ':' + pad(t % 60); };

export class Prices {
  /** The day and the minute of the last finished step, the price now, and the option market maker's own shift of volatility. */
  k = 0; m = 0; last = 0; ivx = 0;
  private dates = new Map<number, string>();
  private memo = { at: -1, last: NaN, ivx: NaN, n: -1, v: 0 };
  constructor(readonly start: string, readonly mins: Minutes) {}

  /** Puts the clock just after `steps` steps of the competition. */
  at(steps: number, last: number) { const s = Math.max(1, steps); this.k = Math.floor((s - 1) / DAY_STEPS); this.m = Math.floor((s - 1 - this.k * DAY_STEPS) / SPC); this.last = last; }
  /** A minute is over: its closing price joins the history that option volatility looks back on. */
  push(close: number, day: number) { const M = this.mins; M.c.push(close); M.d.push(day); M.v.push(null); if (M.c.length > KEEP) { M.c.shift(); M.d.shift(); M.v.shift(); } }

  date(k: number) { let d = this.dates.get(k); if (!d) { d = dateOfDay(this.start, k); this.dates.set(k, d); } return d; }
  label(k: number) { const [, mo, d] = this.date(k).split('-').map(Number); return pad(d) + ' ' + MON[mo - 1]; }
  stamp() { return this.label(this.k) + ' ' + hhmm(this.m); }
  /** The minute now, counted from the competition's first one. */
  cursor() { return this.k * DAY + this.m; }
  name(i: Inst) { return i.type === 'FUT' ? 'NIFTY FUT' : `NIFTY ${this.label(i.exp)} ${i.K} ${i.type}`; }
  T(exp: number) { return timeToExpiry(exp, this.k, this.m); }
  expiries(m = this.m) { return expiryDays(this.k, m, i => localDate(this.date(i)), x => isTradingDay(keyOfDate(x))); }

  /** At-the-money volatility: the terminal's own average of the last hour, plus the option market maker's shift. */
  atm() {
    const { c, d, v } = this.mins, n = c.length, q = this.memo;
    if (q.at === this.cursor() && q.last === this.last && q.ivx === this.ivx && q.n === n) return q.v;
    const close = (j: number) => (j < n ? c[j] : this.last), day = (j: number) => (j < n ? d[j] : this.k);
    const iv = ivAtmAt(n, j => { if (j < n) return v[j] ?? (v[j] = ivAtMinute(j, close, day)); return ivAtMinute(j, close, day); }) + this.ivx;
    this.memo = { at: this.cursor(), last: this.last, ivx: this.ivx, n, v: iv }; return iv;
  }
  option(i: { type: 'CE' | 'PE'; K: number; exp: number }, spot = this.last): OptQuote { return optionQuote(i.type, i.K, i.exp, spot, this.k, this.m, this.atm()); }
  /** An option's model price at another NIFTY level, now (for margins). */
  value(i: { type: 'CE' | 'PE'; K: number; exp: number }, spot: number) { return bsFull(spot, i.K, this.T(i.exp), skewIv(this.atm(), i.K, spot, i.exp, this.k, this.m), i.type).p; }
}
