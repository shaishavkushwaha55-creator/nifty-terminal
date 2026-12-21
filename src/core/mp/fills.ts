// Multiplayer trading (0.21.1): the gatekeeper's view of the shared market at any step, and each player's paper
// account kept up to date against it. Prices come from the same option model (pricing.ts) and the same account code
// (paper.ts) as the terminal, from the same candles, so a fill is the price the chain showed at that moment.
import { DAY, DAY_STEPS, SPC, barsOf, dateOfDay, decodeSteps, isTradingDay, type Steps } from './tape';
import { expiryDays, ivAtMinute, ivAtmAt, optionQuote, timeToExpiry } from '../sim/pricing';
import { available, check, ikey, newAccount, setState, stateOf, type PaperMarket } from '../sim/paper';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The last minutes of the history before the first day (closes and day numbers): option IV looks back 100 minutes. */
export interface Tail { c: number[]; d: number[] }
export interface TapeDay { k: number; date: string; prev: number; open: number; close: number; steps: string }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (m: number) => { const t = 555 + m; return pad(Math.floor(t / 60)) + ':' + pad(t % 60); };
const localDate = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const keyOf = (x: Date) => x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());

/** Steps of the competition so far (G): after step s (1…7,500) of day k is G = k × 7,500 + s. */
export const kOf = (G: number) => Math.floor((G - 1) / DAY_STEPS);
export const sOf = (G: number) => G - kOf(G) * DAY_STEPS;

export class MpMarket implements PaperMarket {
  private closes: number[];
  private dayOf: number[];
  private readonly base: number;
  private steps = new Map<number, Steps>();
  private dates = new Map<number, string>();
  private ivCache = new Map<number, number>();
  private fullDays = 0;
  k = 0; s = 0; m = 0; i = 0; price = 0; hi = 0; lo = 0;

  constructor(tail: Tail, readonly start: string, private tape: (k: number) => TapeDay) {
    this.closes = tail.c.slice(); this.dayOf = tail.d.slice(); this.base = tail.c.length;
  }
  private stepsOf(k: number) {
    let st = this.steps.get(k);
    if (!st) { const t = this.tape(k); st = decodeSteps(t.open, t.steps); this.steps.set(k, st); (st as any).open = t.open; }
    return st;
  }
  date(k: number) { let d = this.dates.get(k); if (!d) { d = dateOfDay(this.start, k); this.dates.set(k, d); } return d; }

  /** Puts the market just after step s (1 … 7,500) of day k. */
  at(k: number, s: number) {
    if (!(s >= 1 && s <= DAY_STEPS)) throw new Error('bad step');
    const dayStart = this.base + k * DAY, m = Math.floor((s - 1) / SPC), want = dayStart + m;
    if (this.closes.length > dayStart && this.fullDays > k) this.fullDays = k;
    if (this.closes.length > this.base + this.fullDays * DAY) { this.closes.length = this.base + this.fullDays * DAY; this.dayOf.length = this.closes.length; }
    while (this.fullDays < k) {                                       // whole days before k
      const st = this.stepsOf(this.fullDays), bars = barsOf((st as any).open, st);
      for (const b of bars) { this.closes.push(b[3]); this.dayOf.push(this.fullDays); }
      this.fullDays++;
    }
    const st = this.stepsOf(k);
    for (let mm = 0; mm < m; mm++) { this.closes.push(st.last[mm * SPC + SPC - 1]); this.dayOf.push(k); }   // finished minutes today
    this.closes.push(st.last[s - 1]); this.dayOf.push(k);             // the minute in progress, closing at the price now
    this.k = k; this.s = s; this.m = m; this.i = want; this.price = st.last[s - 1]; this.hi = st.hi[s - 1]; this.lo = st.lo[s - 1];
    return this;
  }
  atG(G: number) { return this.at(kOf(G), sOf(G)); }

  ivAtm() {
    const i = this.i, c = (j: number) => this.closes[j], dd = (j: number) => this.dayOf[j];
    return ivAtmAt(i, kk => {
      const done = kk < i; let v = done ? this.ivCache.get(kk) : undefined;
      if (v === undefined) { v = ivAtMinute(kk, c, dd); if (done) this.ivCache.set(kk, v); }
      return v;
    });
  }
  // ----- PaperMarket: what the account code needs -----
  spot() { return this.price; }
  quote(inst: any) {
    const Sp = this.price;
    if (inst.type === 'FUT') return { mid: Sp, bid: Sp - 0.5, ask: Sp + 0.5, ltp: Sp };
    return optionQuote(inst.type, inst.K, inst.exp, Sp, this.k, this.m, this.ivAtm());
  }
  T(exp: number) { return timeToExpiry(exp, this.k, this.m); }
  dlabel(k: number) { const [, mo, d] = this.date(k).split('-').map(Number); return pad(d) + ' ' + MON[mo - 1]; }
  stamp() { return this.dlabel(this.k) + ' ' + hhmm(this.m); }
  cursor() { return this.k * DAY + this.m; }
  iname(inst: any) { return inst.type === 'FUT' ? 'NIFTY SIM FUT' : `NIFTY ${this.dlabel(inst.exp)} ${inst.K} ${inst.type}`; }
  /** The expiries that can be traded now (day numbers of the competition). */
  expiries() { return expiryDays(this.k, this.m, i => localDate(this.date(i)), x => isTradingDay(keyOf(x))); }
}

/** A player's Multiplayer account as the gatekeeper keeps it. */
export interface MpAccount { uid: string; name: string; state: any; lot: number; cash0: number; upTo: number; ver: number; dev: string; n: number }
export const newMpAccount = (uid: string, name: string, lot: number, cash0: number, upTo: number): MpAccount =>
  ({ uid, name, state: stateOf(newAccount(lot, cash0)), lot, cash0, upTo, ver: 0, dev: '', n: 0 });
export function accountOf(a: MpAccount) { const A = newAccount(a.lot, a.cash0); setState(A, a.state); A.ver = 0; return A; }
/** Plays every step after the account's last one up to G: its orders (a NIFTY-level exit triggers on any price traded in
 *  a step) and the expiry settlement, with the terminal's own account code. Returns the trade lines it added. */
export function advance(a: MpAccount, mk: MpMarket, G: number): any[] {
  if (G <= a.upTo) return [];
  const A = accountOf(a), t0 = A.trades.length;
  const anyPos = () => Object.keys(A.pos).some(k => A.pos[k].q);
  for (let g = a.upTo + 1; g <= G && (A.orders.length || anyPos()); g++) { mk.atG(g); check(A, mk, Math.max(mk.price, mk.hi), Math.min(mk.price, mk.lo)); }
  a.upTo = G;
  if (!A.ver) return [];
  a.state = stateOf(A); a.ver++;
  return A.trades.slice(0, Math.max(0, A.trades.length - t0));
}

/** Equity after charges: capital + closed P&L − charges + open P&L at the price now. */
export function equity(a: MpAccount, mk: MpMarket | null) {
  const A = accountOf(a);
  let charges = 0; for (const c of A.closed) charges += c.charges || 0;
  let open = 0;
  if (mk) for (const k in A.pos) { const p = A.pos[k]; if (p.q) { const q = mk.quote(p.inst); open += (q.ltp - p.avg) * p.q; } }
  return Math.round((a.cash0 + A.real - charges + open) * 100) / 100;
}
export { available, ikey };
