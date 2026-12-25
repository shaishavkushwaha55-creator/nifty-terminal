// Paper trading on real prices (0.58.0): an account with paper money that buys at the exchange's ask and sells at its bid. For the owner alone, and only when his broker allows it:
// Upstox does with its prices, for one's own private use (its API usage policy, read on 24 December 2026); Zerodha's people call it restricted, so it is off with theirs.
//
//  - The rules are those of every account here (sim/paper.ts): orders, one target and one stop for a position, Zerodha's charges, settlement at expiry. Only options: a future stands
//    some points above the index, and this chart is the index.
//  - What happens while nobody looks is worked out afterwards from the candles of the exchange, minute by minute: a target or a stop that was passed was reached then, at that price.
//    The same is done every minute while MAARG runs, for what a live line has left out.
//  - One account for all his screens. Each of them sees the same prices; the one that acted last writes what was filled, and another one only when that one stays silent.
import type { Store } from '../storage/Store';
import { loadDoc, saveDoc, type DocDef } from '../storage/docs';
import { check, freeCash, tidy, type PaperMarket } from '../sim/paper';
import { marginOf } from '../arena/margin';
import type { Bar, Instrument } from '../sim/market';
import type { ClosedTrade } from '../data/SimSource';
import type { Candle, Contract } from '../broker/types';
import { dateIn } from '../broker/types';
import { INDEX_DAY, PAPER_CASH, type RealMarket } from './market';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface PaperDoc { /** ₹ it began with */ cash: number; /** the screen that wrote it */ dev: string; /** when, ms */ at: number; /** every order was held against what was traded until then, ms */ seen: number; /** the account; days and minutes as dates and times, because two brokers do not count the same days */ state: any }
export const PAPER_DOC: DocDef<PaperDoc> = { schema: 'real-paper', version: 1, defaults: () => ({ cash: PAPER_CASH, dev: '', at: 0, seen: 0, state: null }), migrations: {} }, paperPath = 'real/paper';
export { PAPER_CASH };
/** Something waits in it: a position, or an order. */
export const paperBusy = (d: PaperDoc | null | undefined) => !!d?.state && (d.state.orders?.length > 0 || Object.values(d.state.pos ?? {}).some((p: any) => p.q));

/** A calendar of trading days: that of a broker's candles, or that of a file (0.59.0). dayOn: the place of a date, or nothing. */
export interface Cal { keys: string[]; dayOn(iso: string): number | null; utc(g: number): number; gAt(ms: number): number; ikey(i: any): string }
const MIN = 60_000, floor = (ms: number) => Math.floor(ms / MIN) * MIN, r05 = (x: number) => Math.max(0.05, Math.round(x * 20) / 20), copy = (x: any) => JSON.parse(JSON.stringify(x));
/** The account as it is saved, and as the chart has it. A contract whose day is not on this calendar keeps its trade, without the link to a contract. */
export function packed(mk: Cal, state: any): any {
  const s = copy(state), day = (i: any) => (i?.exp == null || i.type === 'FUT' ? i : { ...i, exp: mk.keys[i.exp] ?? null }), pos: any = {};
  for (const p of Object.values(s.pos ?? {}) as any[]) if (p.q) { const i = day(p.inst); pos[`${i.exp}|${i.K}|${i.type}`] = { ...p, inst: i, g0: p.g0 == null ? null : mk.utc(p.g0) }; }
  return { ...s, pos, orders: (s.orders ?? []).map((o: any) => ({ ...o, inst: day(o.inst) })), closed: (s.closed ?? []).map((c: any) => ({ ...c, inst: day(c.inst) })) };
}
export function unpacked(mk: Cal, state: any): any {
  if (!state) return { pos: {}, orders: [], trades: [], closed: [] }; const s = copy(state), day = (i: any) => { if (i?.type === 'FUT') return i; const d = i ? mk.dayOn(String(i.exp)) : null; return d == null ? null : { ...i, exp: d }; }, pos: any = {};      // a future names no day (0.59.0: in a backtest they are traded too)
  for (const p of Object.values(s.pos ?? {}) as any[]) { const i = day(p.inst); if (i) pos[mk.ikey(i)] = { ...p, inst: i, g0: p.g0 == null ? null : mk.gAt(p.g0) }; }
  return { ...s, pos, orders: (s.orders ?? []).map((o: any) => ({ ...o, inst: day(o.inst) })).filter((o: any) => o.inst), closed: (s.closed ?? []).map((c: any) => { const i = day(c.inst), { inst: _, ...rest } = c; void _; return i ? { ...rest, inst: i } : rest; }) };
}

/** Its closed trades as the Journal keeps them: the last day of an option as a number that means the same day for ever (days since 1970), and the dates behind these numbers. On the
 *  chart a day is counted from the first candle that the broker sent, which is another one next month. dateOf: the date of an expiry as it stands in these trades. */
export function paperBook(l: ClosedTrade[], dateOf: (exp: number) => string | undefined): { trades: ClosedTrade[]; exp: Record<number, string> } {
  const exp: Record<number, string> = {}; return { exp, trades: l.map(t => { const k = t.inst?.type === 'FUT' || t.inst?.exp == null ? undefined : dateOf(t.inst.exp), n = k ? Math.round(Date.parse(k + 'T00:00:00Z') / 86_400_000) : NaN; if (Number.isNaN(n)) return t; exp[n] = k!; return { ...t, inst: { ...t.inst!, exp: n } }; }) };
}

export interface PaperPlace {
  /** this screen */ me: string; now(): number; store(): Store | null;
  /** One-minute candles of a contract, from one date to another. */ candles(c: Contract, from: string, to: string): Promise<Candle[]>;
  /** The account is different: draw it. */ changed(): void; /** something was filled by itself: in words */ told(text: string): void;
  later(f: () => void, ms: number): unknown; never(t: unknown): void;
}
/** "Nifty stop level hit", "Stop-loss hit": inside a sentence. */
const whyText = (w: string) => (/^nifty/i.test(w) ? 'NIFTY' + w.slice(5) : (w || 'filled').replace(/^[A-Z](?=[a-z])/, x => x.toLowerCase()));
/** Without a look for so long, what was traded meanwhile is read first. */
const GAP_MS = 75_000, /** the screen that acted last has so long to write what was filled */ WAIT_MS = 12_000;
interface Path { /** the premium with the index at s */ p(s: number): number; gap: number; lo: number; hi: number }

export class RealPaper {
  private doc: PaperDoc = PAPER_DOC.defaults(); loaded = false; /** what was traded while nobody looked has to be read first */ behind = true;
  private liveAt = 0; private wait: unknown = null; private reading: Promise<void> | null = null; private said = 0;
  constructor(readonly mk: RealMarket, private o: PaperPlace) {}
  private get A(): any { return this.mk.A; }
  /** This screen writes what is filled by itself, and draws the patches of new trades. */
  get lead() { return this.loaded && (!this.doc.dev || this.doc.dev === this.o.me); }
  get cash(): number { return this.A.cash0; }
  /** A position or an order is there. */
  get open(): boolean { return this.A.orders.length > 0 || Object.values(this.A.pos).some((p: any) => p.q); }
  /** The contracts whose prices it needs. */
  contracts(): Contract[] { const out = new Map<string, Contract>(); for (const x of [...Object.values(this.A.pos).filter((p: any) => p.q), ...this.A.orders] as any[]) { const c = this.mk.contractOf(x.inst); if (c) out.set(c.id, c); } return [...out.values()]; }

  // ---------------------------------------------------------------- where it is kept
  async load(): Promise<void> { const s = this.o.store(); if (!s) return; this.take((await loadDoc(s, PAPER_DOC, paperPath)).data); this.loaded = true; this.o.changed(); }
  private take(d: PaperDoc) { this.doc = d; this.A.cash0 = d.cash; this.mk.setPaperState(unpacked(this.mk, d.state)); this.said = this.A.closed[0]?.id ?? 0; this.sure = Math.max(this.sure, floor(d.seen)); }
  /** Another screen of his wrote it. */
  adopt(d: PaperDoc) { if (this.wait) this.o.never(this.wait); this.wait = null; const was = this.sure; this.take({ ...PAPER_DOC.defaults(), ...d }); this.sure = Math.max(was, this.sure); this.o.changed(); }
  private save(): void {
    if (this.wait) this.o.never(this.wait); this.wait = null; const s = this.o.store(); if (!s || !this.loaded) return; const now = this.o.now();
    this.doc = { cash: this.A.cash0, dev: this.o.me, at: now, seen: this.open ? Math.min(this.sure, floor(now)) : floor(now), state: packed(this.mk, this.mk.paperState()) }; void saveDoc(s, PAPER_DOC, paperPath, this.doc).catch(() => undefined);
  }
  stop() { if (this.wait) this.save(); this.loaded = false; }

  // ---------------------------------------------------------------- what he does
  /** An order, an exit, a change of target or stop: written at once. */
  act<T>(f: () => T): T { const v = this.A.ver, r = f(); if (this.A.ver !== v) { this.stamp(this.o.now()); this.said = this.A.closed[0]?.id ?? 0; if (!this.open) this.sure = floor(this.o.now()); this.save(); this.o.changed(); } return r; }
  /** When each order was given: what was traded before that does not count for it. */
  private stamp(at: number) { for (const o of this.A.orders) o.at ??= at; }
  /** Begins again with so much. The trades that are closed stay in the list, for the Journal. */
  again(cash: number) { this.act(() => { const A = this.A; A.pos = {}; A.orders = []; A.real = 0; A.ch = 0; A.cash0 = cash; A.ver++; }); }
  /** ₹ that sold options tie up: each on its own, with the rule of the competitions (NIFTY 10% against it, and 2% of the value). */
  margin(): number { let sum = 0; for (const p of Object.values(this.A.pos) as any[]) if (p.q < 0) sum += this.unit(p.inst) * -p.q; for (const o of this.A.orders) if (!o.exit && o.side < 0) sum += this.unit(o.inst) * Math.max(0, o.qty - Math.max(0, this.A.pos[this.mk.ikey(o.inst)]?.q ?? 0)); return sum; }
  /** … for one unit. */
  unit(i: { type: 'CE' | 'PE'; K: number; exp: number }): number { return marginOf({ K: i.K, type: i.type, prem: this.mk.quote(i).bid, value: S => this.mk.worthIf(i, S) }, this.mk.spot()); }
  /** Free for new trades, ₹. */
  free(): number { return freeCash(this.A) - this.margin(); }

  // ---------------------------------------------------------------- live
  /** Prices have come, or a second has gone by. */
  live(on: boolean): void {
    if (!this.loaded || this.behind) return; const now = this.o.now(); if (this.open && on && this.liveAt && now - this.liveAt > GAP_MS) { this.behind = true; return; } this.liveAt = now;
    if (!on && !(Object.values(this.A.pos) as any[]).some(p => p.q && this.mk.over(p.inst.exp))) return; const v = this.A.ver; this.mk.look(); if (this.A.ver !== v) this.auto(now);
  }
  /** Something was filled by itself. */
  private auto(now: number) {
    this.stamp(now); const l = (this.A.closed as any[]).filter(c => c.id > this.said).reverse(); this.said = this.A.closed[0]?.id ?? this.said;
    for (const c of l) this.o.told(`Paper: ${c.name} closed at ${c.exit.toFixed(2)}, ${whyText(c.exitWhy)}. ${c.gross - c.charges >= 0 ? '+' : '−'}\u2060₹${Math.abs(Math.round(c.gross - c.charges)).toLocaleString('en-IN')} after charges.`);
    if (this.lead) this.save(); else this.wait ??= this.o.later(() => { this.wait = null; this.save(); this.o.changed(); }, WAIT_MS); this.o.changed();
  }

  // ---------------------------------------------------------------- what nobody looked at
  /** The first minute that was not yet held against the exchange's own candles, ms. */
  private sure = 0;
  /** Goes through the minutes that are over, on the exchange's own candles. Asked when MAARG opens, after a sleep of this device, and once a minute. */
  past(): Promise<void> { return (this.reading ??= this.read().finally(() => { this.reading = null; })); }
  private async read(): Promise<void> {
    if (!this.loaded) return; const mk = this.mk, now = this.o.now(); if (!this.open) { this.sure = floor(now); this.caught(now); return; }
    const M = mk.M, i0 = M.findIndex(b => mk.utc(b.g) >= this.sure); let end = M.length - 1; while (end >= 0 && mk.utc(M[end].g) + MIN > now) end--;
    if (i0 >= 0 && i0 <= end) {
      const C = new Map<string, Map<number, Candle>>(), from = dateIn(mk.utc(M[i0].g)), to = dateIn(mk.utc(M[end].g)); if (this.needs(M.slice(i0, end + 1))) await Promise.all(this.contracts().map(async c => { try { C.set(c.id, new Map((await this.o.candles(c, from, to)).map(x => [x.t, x]))); } catch { /* its premium is worked out */ } }));
      const v = this.A.ver; let day = M[i0].d; for (let i = i0; i <= end && this.open; i++) { const b = M[i]; if (b.d !== day) { this.expire(day, b.o); day = b.d; } this.minute(b, C); } this.sure = mk.utc(M[end].g) + MIN; if (this.A.ver !== v) this.auto(now);
    }
    // options whose last day ended while nobody looked, also when that day has no minutes here
    const v = this.A.ver; for (const d of new Set((Object.values(this.A.pos) as any[]).filter(p => p.q && mk.over(p.inst.exp) && this.sure >= mk.openAt(p.inst.exp) + INDEX_DAY * MIN).map(p => p.inst.exp as number))) this.expire(d, null); if (this.A.ver !== v) this.auto(now); this.caught(now);
  }
  private caught(now: number) { if (!this.behind) return; this.behind = false; this.liveAt = now; this.o.changed(); }
  /** A target or a stop may have been passed in these minutes: an order on the premium is waiting, or one on NIFTY whose level was traded. */
  private needs(l: Bar[]): boolean { let hi = -Infinity, lo = Infinity; for (const b of l) { hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); } return this.A.orders.some((o: any) => o.type !== 'ULX' || (o.dir > 0 ? hi >= o.lvl : lo <= o.lvl)); }

  /** How the premium went with the index in one minute: between its own lowest and highest price, which are real. Without a candle of its own it is worked out. */
  private path(i: { type: 'CE' | 'PE'; K: number; exp: number }, b: Bar, c: Candle | undefined): Path {
    const mk = this.mk, q = mk.contractOf(i) ? mk.quoteOf(i) : undefined, up = i.type === 'CE', wide = b.h - b.l, old = !mk.contractOf(i), model = (s: number) => (old ? mk.past.prem(i, s, b.g, b.g).p : mk.premAt(i, s, b.g).p);
    const p = c ? (s: number) => (wide < 0.05 ? c.c : c.l + (up ? s - b.l : b.h - s) / wide * (c.h - c.l)) : model, now = q?.bid && q.ask && q.ask > q.bid ? q.ask - q.bid : 0, mid = p(b.c);
    return { p: s => Math.max(0.05, p(Math.min(b.h, Math.max(b.l, s)))), gap: Math.max(0.05, Math.min(now || 0.002 * mid, 0.02 * mid)), lo: up ? b.l : b.h, hi: up ? b.h : b.l };
  }
  /** One minute of the past: from its first price to the nearer extreme, to the other one, to the last. Orders that were given in it, or later, wait. */
  private minute(b: Bar, C: Map<string, Map<number, Candle>>): void {
    const mk = this.mk, A = this.A, t0 = mk.utc(b.g), late = A.orders.filter((o: any) => (o.at ?? 0) > t0); A.orders = A.orders.filter((o: any) => !((o.at ?? 0) > t0)); if (!A.orders.length) { A.orders = late; return; }
    const paths = new Map<string, Path>(), of = (i: any): Path => { const k = mk.ikey(i); let x = paths.get(k); if (!x) paths.set(k, x = this.path(i, b, C.get(mk.contractOf(i)?.id ?? '')?.get(t0))); return x; };
    // the prices of the index at which something can happen
    const marks: number[] = []; for (const o of A.orders) { if (o.type === 'ULX') { marks.push(o.lvl); continue; } const x = of(o.inst), down = (o.type === 'SL') === (o.side < 0), far = (o.type === 'SL' ? 0 : x.gap / 2) + 0.03, want = (o.type === 'SL' ? o.trig : o.px) + (down ? -far : far), a = x.p(x.lo), z = x.p(x.hi); if (want <= a || want >= z) continue;      // down: it fills when the premium falls to its price
      let l = x.lo, h = x.hi; for (let n = 0; n < 40; n++) { const m = (l + h) / 2; if (x.p(m) < want) l = m; else h = m; } marks.push(down ? l : h); }
    const legs = b.h - b.o < b.o - b.l ? [b.o, b.h, b.l, b.c] : [b.o, b.l, b.h, b.c], pts = [legs[0]]; for (let n = 1; n < 4; n++) { const x = legs[n - 1], y = legs[n]; pts.push(...marks.filter(s => s > Math.min(x, y) && s < Math.max(x, y)).sort((p, q) => (y > x ? p - q : q - p)), y); }
    let s = pts[0], was = s; const view: PaperMarket = { spot: () => s, quote: (i: any) => { const x = of(i), p = x.p(s); return { ltp: r05(p), bid: r05(p - x.gap / 2), ask: r05(p + x.gap / 2) }; }, T: e => Math.max(1e-9, mk.timeAt(e, b.g)), over: () => false, stamp: () => `${mk.dlabel(b.d)} ${mk.hhmm(b.m)}`, utc: () => t0, cursor: () => b.g, iname: mk.iname, strict: true };
    for (const x of pts) { s = x; const v = A.ver; check(A, view, Math.max(was, s), Math.min(was, s)); was = s; if (A.ver !== v) { const born = A.orders.filter((o: any) => o.at == null); for (const o of born) o.at = t0 + MIN; if (born.length) { late.push(...born); A.orders = A.orders.filter((o: any) => !born.includes(o)); } } }
    A.orders = [...A.orders, ...late]; tidy(A); this.stamp(t0 + MIN);
  }
  /** Half past three on the last day of an option: it is settled at what it is worth against the average of the index from 15:00 to 15:30 (0.63.0), or against its close when the minutes of that half hour are not here. */
  private expire(d: number, next: number | null): void {
    const mk = this.mk, A = this.A; if (!(Object.values(A.pos) as any[]).some(p => p.q && p.inst.exp === d) && !A.orders.some((o: any) => o.inst.exp === d)) return;
    const l = mk.bars('D').bars.find(b => b.d === d), S = l?.c ?? next ?? mk.spot(), g = d * mk.DAY + INDEX_DAY - 1, view: PaperMarket = { spot: () => S, quote: () => ({ ltp: 0.05, bid: 0.05, ask: 0.05 }), T: e => (e <= d ? 0 : 1), over: e => e <= d, stamp: () => `${mk.dlabel(d)} 15:30`, utc: () => mk.openAt(d) + INDEX_DAY * MIN, cursor: () => g, iname: mk.iname, strict: true, settles: mk.settles };
    const others = A.orders.filter((o: any) => o.inst.exp !== d); A.orders = A.orders.filter((o: any) => o.inst.exp === d); check(A, view, S, S); A.orders = [...A.orders, ...others];
  }
  /** Charges paid so far, and the booked result before them, ₹. */
  sums(): { real: number; charges: number; open: number } { let open = 0; for (const p of Object.values(this.A.pos) as any[]) if (p.q) open += (this.mk.quote(p.inst).ltp - p.avg) * p.q; return { real: this.A.real, charges: this.A.ch || 0, open }; }
}
export type PaperInst = Extract<Instrument, { K: number }>;
