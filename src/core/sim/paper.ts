// The paper account (0.21.1): orders, fills, brackets, NIFTY-level exits, expiry settlement and the closed-trade
// records, as plain functions over an account object and a view of the market. The terminal's own market (market.ts)
// and the gatekeeper's Multiplayer fills use this same code. Moved here unchanged from market.ts.
// 0.30.0: a target or stop never covers more than what is held, an order that only closes gets no target or stop of its own,
// charges of futures, and (the private account) cash that waiting buy orders need is not offered twice.
// 0.35.0: one target and one stop for a whole position (exits.ts): they can be set, moved and taken away while the trade runs, and grow and shrink with it.
import { NSE_RATES, addFees, fillFees, noFees, roundFees, sumFees, type ChargeRates, type Fees } from '../calc/charges';
import { crossed, crossedPrem, exitsOf, gainsUp, isTarget, levelText, wrongSide, type ExitAt, type ExitChange } from '../exits';
import { settledValue, settledWhy } from './pricing';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface PaperMarket {
  /** NIFTY now. */
  spot(): number;
  /** An instrument's quote now (ltp, bid, ask). */
  quote(inst: any): { ltp: number; bid: number; ask: number };
  /** The lowest and the highest price an option traded at since a waiting stop looked last (0.51.0): it hears every one of them. Absent: only its last price now. */
  range?(inst: any): [number, number];
  /** Time to an expiry day in years (≤ 0: expired). */
  T(exp: number): number;
  /** 'dd Mon HH:MM' now, in the market's own time. */
  stamp(): string;
  /** The moment of that stamp in UTC (ms), kept with every trade (0.39.0): the stamp has no year and belongs to one time zone. */
  utc?(): number;
  /** The minute now (global), kept with a position for the chart. */
  cursor(): number;
  iname(inst: any): string;
  /** The expiry's last trade is over (15:30), 0.30.0. Without it: as soon as T is 0, at the start of the last minute. */
  over?(exp: number): boolean;
  /** What the options of an expiry that is over are settled at, where it is not the price now: the average of its last half hour (0.62.0). */
  settles?(exp: number): number | null;
  /** What a market order of this size pays on average, and that it was done (0.42.0): best is the best price on the other side. Absent: the best price, whatever the size. */
  deal?(inst: any, side: number, qty: number, best: number): number;
  /** What an order costs here (0.41.0); without it Zerodha's rates. */
  rates?: ChargeRates;
  /** Money is checked again when a waiting order's price comes (the private account and Bar Replay; 0.30.0). */
  strict?: boolean;
}
/** The price of an order that takes what is there. */
const taken = (m: PaperMarket, inst: any, side: number, qty: number, q: { bid: number; ask: number }) => { const best = side > 0 ? q.ask : q.bid; return m.deal ? m.deal(inst, side, qty, best) : best; };
export const ikey = (i: any) => i.type === 'FUT' ? 'FUT' : `${i.exp}|${i.K}|${i.type}`;
/** A market priced in another currency and traded in parts of a lot (0.40.0). The account stays in ₹: a point of one lot is worth `value` ₹ at the rate the market
 *  started with. Quantities are lots here. */
export interface Fx { rate: number; value: number; min: number; step: number; max: number; /** margin as a part of the position's value; the part of it below which everything is closed */ margin: number; closeOut: number; /** $ for one lot and one side */ fee: number }
export const newAccount = (lot = 65, cash0 = 500000, fx?: Fx): any => ({ lot, cash0, real: 0, ch: 0, pos: {}, orders: [], trades: [], closed: [], nid: 1, cid: 1, ver: 0, log: [], ...(fx ? { fx } : {}) });
/** Parts of a lot without the dust of binary fractions. */
const q4 = (x: number) => Math.round(x * 1e4) / 1e4;
/** ₹ per point and unit: 1 in NIFTY (a unit is one of the 65 of a lot). */
const worth = (A: any): number => A.fx?.value ?? 1;
/** The margin account of such a market, in ₹: what the open positions tie up at the price now, equity, and what is left for new ones. */
export function marginState(A: any, m: Pick<PaperMarket, 'quote'>): { balance: number; equity: number; used: number; free: number } {
  let used = 0, open = 0; for (const k in A.pos) { const p = A.pos[k]; if (!p.q) continue; const px = m.quote(p.inst).ltp; used += Math.abs(p.q) * px * A.fx.value * A.fx.margin; open += (px - p.avg) * p.q * A.fx.value; }
  const balance = A.cash0 + A.real - (A.ch || 0), equity = balance + open; return { balance, equity, used, free: equity - used };
}

/** Charges are booked when an order fills (0.41.0): what the entry cost stays with the position (`fee`) and goes to its closed parts by quantity.
 *  `due`: the entry of a position from before that, which is booked when it is closed, as it was then. Gives the closed part's charges, entry and exit. */
export function closeFees(p: { q: number; fee?: number[]; due?: number[] }, cl: number, exit: Fees): { all: Fees; /** to be booked now */ now: Fees } {
  const k = cl / Math.abs(p.q), a = (p.fee ?? noFees()).map(x => x * k) as Fees, d = (p.due ?? noFees()).map(x => x * k) as Fees; if (p.fee) p.fee = addFees(p.fee, a, -1); if (p.due) p.due = addFees(p.due, d, -1);
  return { all: addFees(addFees(a, d), exit), now: addFees(d, exit) };
}
/** Positions from before 0.41.0 get what their entry cost: one order. */
export function owed(p: { inst: any; q: number; avg: number; fee?: number[]; due?: number[] }, R: ChargeRates) { if (p.q && !p.fee && !p.due) p.due = fillFees(p.inst.type, Math.sign(p.q), p.avg * Math.abs(p.q), 0, R); }
/** Targets and stops never cover more than what is held: after a part of the position was closed by hand the newest entries keep
 *  theirs. Without this a target could sell more than was left and open a new position the other way. */
function trim(A: any, k: string) {
  const p = A.pos[k], side = p && p.q ? -Math.sign(p.q) : 0, over = (o: any) => o.type === 'LMT' ? 0 : o.type === 'SL' ? 1 : /target/i.test(o.why || '') ? 2 : 3;
  for (let f = 0; f < 4; f++) {
    let left = p ? Math.abs(p.q) : 0;
    for (const o of A.orders.filter((x: any) => x.exit && ikey(x.inst) === k && over(x) === f).reverse()) { const n = o.side === side ? Math.min(o.qty, left) : 0; if (n !== o.qty) { o.qty = n; o.lots = q4(n / A.lot); } left = q4(left - n); }
  }
  A.orders = A.orders.filter((o: any) => !(o.exit && ikey(o.inst) === k && o.qty <= 0));
}

/** What one order costs: in a market with its own currency only its commission, which stands where the brokerage stands. */
const cost = (A: any, inst: any, side: number, value: number, qty: number, R: ChargeRates): Fees => (A.fx ? [A.fx.fee * qty * A.fx.rate, 0, 0, 0, 0, 0] : fillFees(inst.type, side, value, 0, R));
export function fill(A: any, m: PaperMarket, inst: any, side: number, qty: number, px: number, why?: string) {
  const spot = () => m.spot(), stamp = () => m.stamp(), at = m.utc?.();
  const k = ikey(inst), p = A.pos[k] || (A.pos[k] = { inst, q: 0, avg: 0, real: 0 }), q = p.q, R = m.rates ?? NSE_RATES, fees = cost(A, inst, side, px * qty, qty, R), part = (n: number) => fees.map(x => x * n / qty) as Fees, pay = (f: Fees) => { A.ch = Math.round(((A.ch || 0) + sumFees(f)) * 1e4) / 1e4; };
  const open = () => { A.pn = (A.pn || 0) + 1; p.n = A.pn; };                   // every position has its own number (0.30.0): the chart tells two trades in one contract apart
  if (!A.fx) owed(p, R); if (q === 0 || Math.sign(q) === side) { p.fee = addFees(p.fee ?? noFees(), fees); pay(fees); if (q === 0) { open(); p.t0 = stamp(); p.at0 = at; p.why0 = why || ''; p.s0 = spot(); p.g0 = m.cursor(); p.sAvg = spot(); } else p.sAvg = ((p.sAvg ?? p.s0 ?? spot()) * Math.abs(q) + spot() * qty) / (Math.abs(q) + qty); p.avg = (p.avg * Math.abs(q) + px * qty) / (Math.abs(q) + qty); }
  else {
    const cl = Math.min(qty, Math.abs(q)), dir = Math.sign(q), r = (px - p.avg) * cl * dir * worth(A), ch = closeFees(p, cl, part(cl)); p.real += r; A.real += r; pay(ch.now);
    A.closed.unshift({ id: A.cid++, name: m.iname(inst), inst, dir, qty: cl, lots: q4(cl / A.lot), entry: Math.round(p.avg * 100) / 100, exit: px,
      pts: Math.round((px - p.avg) * dir * 100) / 100, gross: Math.round(r * 100) / 100, charges: Math.round(sumFees(ch.all) * 100) / 100, fees: roundFees(ch.all), ...(A.fx ? { usd: Math.round((px - p.avg) * cl * dir * 100) / 100, rate: A.fx.rate } : {}),
      openedAt: p.t0 || '', closedAt: stamp(), entryWhy: p.why0 || '', exitWhy: why || '', spotIn: p.s0 ?? null, spotOut: spot(), ...(p.n ? { pn: p.n } : {}), ...(at != null ? { at0: p.at0, at1: at } : {}) });
    if (A.closed.length > 5000) A.closed.pop();
    if (qty > Math.abs(q)) { p.fee = part(qty - cl); delete p.due; pay(p.fee as Fees); open(); p.avg = px; p.t0 = stamp(); p.at0 = at; p.why0 = why || ''; p.s0 = spot(); p.g0 = m.cursor(); p.sAvg = spot(); }
  }
  p.q = q4(p.q + side * qty); if (p.q === 0) { p.avg = 0; delete p.fee; delete p.due; }
  A.ver++;
  A.trades.unshift({ t: stamp(), name: m.iname(inst), side, qty, px, why: why || '', ch: Math.round(sumFees(fees) * 100) / 100, ...(at != null ? { at } : {}) }); if (A.trades.length > 200) A.trades.pop();
  if (A.orders.some((o: any) => o.exit && ikey(o.inst) === k)) trim(A, k);
}

/** A new order: null when accepted (a market order fills at once), or why not. */
export function place(A: any, m: PaperMarket, o: any): string | null {
  const fx: Fx | undefined = A.fx, lots = fx ? q4(Math.round(+o.lots / fx.step) * fx.step) : Math.floor(+o.lots);
  if (fx ? !(lots >= fx.min && lots <= fx.max) : !(lots >= 1 && lots <= 200)) return fx ? `Enter ${fx.min} to ${fx.max.toLocaleString('en-IN')} lots, in steps of ${fx.step}.` : 'Enter 1 to 200 lots.';
  if (o.inst.type !== 'FUT' && m.T(o.inst.exp) <= 0) return 'This expiry is over. Choose another one.';
  const q = m.quote(o.inst), qty = lots * A.lot;
  if (o.type === 'LMT' && !(o.px > 0)) return 'Enter a limit price.';
  if (o.type === 'SL') { if (!(o.trig > 0)) return 'Enter a trigger price.'; if (o.side > 0 ? o.trig <= q.ltp : o.trig >= q.ltp) return o.side > 0 ? 'A buy stop order needs a trigger above the LTP.' : 'A sell stop order needs a trigger below the LTP.'; }
  const ord = { id: A.nid++, inst: o.inst, side: o.side, qty, lots, type: o.type, px: o.px, trig: o.trig, tgt: o.tgt || null, sl: o.sl || null, ulTP: o.ulTP || null, ulSL: o.ulSL || null, t: m.stamp(), src: o.src || '' };
  if (fx) { const bad = short(A, m, ord, o.type === 'MKT' ? (o.side > 0 ? q.ask : q.bid) : o.type === 'SL' ? o.trig : o.px); if (bad) return bad; }
  if (o.type === 'MKT') { exec(A, m, ord, taken(m, o.inst, o.side, qty, q)); return null; }
  A.orders.push(ord); A.ver++; return null;
}

/** Margin of an order beyond what the account has free: why not, or null. What only closes a position needs none. */
function short(A: any, m: PaperMarket, ord: any, px: number): string | null {
  const had = A.pos[ikey(ord.inst)]?.q || 0, more = Math.abs(had + ord.side * ord.qty) - Math.abs(had), need = more * px * A.fx.value * A.fx.margin, free = marginState(A, m).free; if (!(more > 0) || need <= free + 0.5) return null;
  return `Not enough margin: this order needs about ₹${Math.round(need).toLocaleString('en-IN')}, free ₹${Math.max(0, Math.round(free)).toLocaleString('en-IN')}.`;
}
export function exec(A: any, m: PaperMarket, ord: any, px: number) {
  const k = ikey(ord.inst), had = A.pos[k]?.q || 0;
  if (ord.exit) { A.orders = A.orders.filter((o: any) => o.grp !== ord.grp); const n = Math.sign(had) === -ord.side ? Math.min(ord.qty, Math.abs(had)) : 0; if (n > 0) fill(A, m, ord.inst, ord.side, n, px, ord.why); return; }
  if (A.fx && ord.type !== 'MKT') { const bad = short(A, m, ord, px); if (bad) { A.ver++; A.note = { n: (A.note?.n || 0) + 1, text: `Your waiting order was cancelled when its price came. ${bad}` }; return; } }
  else if (m.strict && ord.type !== 'MKT') {                          // its price came: is the money (still) there? A broker refuses it the same way
    const opens = ord.inst.type === 'FUT' || ord.side < 0 ? 0 : had < 0 ? Math.max(0, ord.qty + had) : ord.qty, free = freeCash(A);
    if (opens * px > free + 0.5) { A.ver++; A.note = { n: (A.note?.n || 0) + 1, text: `Your waiting order (buy ${m.iname(ord.inst)}) was cancelled when its price came: it needed ₹${Math.round(opens * px).toLocaleString('en-IN')}, available ₹${Math.max(0, Math.round(free)).toLocaleString('en-IN')}.` }; return; }
  }
  fill(A, m, ord.inst, ord.side, ord.qty, px, ord.src);
  const now = A.pos[k]?.q || 0, opened = Math.sign(now) === ord.side ? Math.min(ord.qty, Math.abs(now)) : 0; if (!(opened > 0)) return;      // it only closed something: no target or stop needed
  grow(A, k); const b = bracketOf(ord); if (b) put(A, m, k, b);                                                 // the newest target and stop count for the whole position
}
/** The target and stop an order brings along; null: none. */
export function bracketOf(o: any): ExitChange | null {
  const fut = o.inst.type === 'FUT', one = (prem: any, lvl: any): ExitAt | undefined => (prem ? { v: +prem, ...(fut ? {} : { prem: true }) } : lvl ? { v: +lvl } : undefined), tp = one(o.tgt, o.ulTP), sl = one(o.sl, o.ulSL);
  return tp || sl ? { ...(tp ? { tp } : {}), ...(sl ? { sl } : {}) } : null;
}
/** Exits cover all of a position that became larger (trim() makes them smaller with it). */
function grow(A: any, k: string) {
  const p = A.pos[k], want = p ? Math.abs(p.q) : 0;
  for (const tp of [true, false]) { const L = A.orders.filter((o: any) => o.exit && ikey(o.inst) === k && isTarget(o) === tp), sum = L.reduce((n: number, o: any) => n + o.qty, 0); if (!L.length || sum >= want) continue; const o = L[L.length - 1]; o.qty = q4(o.qty + want - sum); o.lots = q4(o.qty / A.lot); }
}
/** Puts the target and the stop of a position where `e` says, for all of it; what `e` does not name stays. */
function put(A: any, m: PaperMarket, k: string, e: ExitChange) {
  const p = A.pos[k], up = gainsUp(p.inst.type, p.q), fut = p.inst.type === 'FUT', q = Math.abs(p.q);
  A.orders = A.orders.filter((o: any) => !(o.exit && ikey(o.inst) === k && (isTarget(o) ? e.tp : e.sl) !== undefined));
  const base = { inst: p.inst, side: -Math.sign(p.q), qty: q, lots: q4(q / A.lot), exit: true, grp: 'p' + (p.n || 0), t: m.stamp() };
  if (e.tp) A.orders.push({ id: A.nid++, ...(e.tp.prem || fut ? { type: 'LMT', px: e.tp.v, why: 'Target hit' } : { type: 'ULX', lvl: e.tp.v, dir: up ? 1 : -1, why: 'Nifty target level hit' }), ...base });
  if (e.sl) A.orders.push({ id: A.nid++, ...(e.sl.prem || fut ? { type: 'SL', trig: e.sl.v, why: 'Stop-loss hit' } : { type: 'ULX', lvl: e.sl.v, dir: up ? -1 : 1, why: 'Nifty stop level hit' }), ...base });
  A.ver++;
}
/** The target and the stop of a position now. */
export const exits = (A: any, k: string) => exitsOf(A.orders.filter((o: any) => o.exit && ikey(o.inst) === k));
/** Sets, moves or takes away the target or the stop of an open position; null when done, or why not. */
export function setExits(A: any, m: PaperMarket, k: string, e: ExitChange): string | null {
  const p = A.pos[k]; if (!p || !p.q) return 'That position is already closed.'; const fut = p.inst.type === 'FUT', q = m.quote(p.inst), now = fut ? q.ltp : m.spot();
  for (const kind of ['tp', 'sl'] as const) { const x = e[kind]; if (!x) continue; const bad = x.prem && !fut ? crossedPrem(kind, x.v, q.ltp, p.q > 0) : crossed(kind, x.v, now, gainsUp(p.inst.type, p.q), levelText); if (bad) return bad; }
  put(A, m, k, e); return null;
}
/** Moves an order that waits: its price, and the target and stop it will bring along. */
export function moveOrder(A: any, m: PaperMarket, id: number, e: ExitChange & { price?: number }): string | null {
  const o = A.orders.find((x: any) => x.id === id && !x.exit); if (!o) return 'That order no longer exists.';
  const q = m.quote(o.inst), sl = o.type === 'SL', price = e.price ?? (sl ? o.trig : o.px), fut = o.inst.type === 'FUT', up = gainsUp(o.inst.type, o.side);
  if (!(price > 0)) return 'Enter a price.';
  if (e.price != null && (sl === o.side > 0 ? price <= (sl ? q.ltp : q.bid) : price >= (sl ? q.ltp : q.ask))) return sl ? `A ${o.side > 0 ? 'buy' : 'sell'} stop order must stay ${o.side > 0 ? 'above' : 'below'} the price (${levelText(q.ltp)}).` : `That would fill at once. A ${o.side > 0 ? 'buy' : 'sell'} limit stays ${o.side > 0 ? 'below' : 'above'} the price (${levelText(q.ltp)}).`;
  const b = { ...bracketOf(o), ...(e.tp !== undefined ? { tp: e.tp } : {}), ...(e.sl !== undefined ? { sl: e.sl } : {}) };
  if (fut) for (const kind of ['tp', 'sl'] as const) { const x = b[kind]; if (x) { const bad = wrongSide(kind, x.v, price, up, levelText); if (bad) return bad; } }
  if (sl) o.trig = price; else o.px = price;
  if (e.tp !== undefined) { o.tgt = e.tp && (e.tp.prem || fut) ? e.tp.v : null; o.ulTP = e.tp && !(e.tp.prem || fut) ? e.tp.v : null; } if (e.sl !== undefined) { o.sl = e.sl && (e.sl.prem || fut) ? e.sl.v : null; o.ulSL = e.sl && !(e.sl.prem || fut) ? e.sl.v : null; }
  A.ver++; return null;
}

/** Settles expired options at their intrinsic value and fills every order whose condition is met now. hi/lo: the
 *  highest and lowest NIFTY traded in the step just played (a NIFTY-level order triggers on any of them, 0.15.1). */
/** An exit never trades more than what is held. */
const held = (A: any, o: any) => (o.exit ? Math.min(o.qty, Math.abs(A.pos[ikey(o.inst)]?.q || 0)) : o.qty);
export function check(A: any, m: PaperMarket, hi: number, lo: number) {
  const sp = m.spot(), over = (exp: number) => m.T(exp) <= 0 && (m.over ? m.over(exp) : true);
  for (const k in A.pos) { const p = A.pos[k]; if (p.q && p.inst.type !== 'FUT' && over(p.inst.exp)) { const avg = m.settles?.(p.inst.exp) ?? null; fill(A, m, p.inst, -Math.sign(p.q), Math.abs(p.q), settledValue(p.inst, avg, sp), settledWhy(avg)); } }
  const stopFirst = (o: any) => (o.exit && !isTarget(o) ? 0 : 1);           // target and stop level both inside one step: the stop counts
  for (const o of A.orders.slice().sort((a: any, b: any) => stopFirst(a) - stopFirst(b))) {
    if (!A.orders.includes(o)) continue;
    if (o.inst.type !== 'FUT' && over(o.inst.exp)) { A.orders = A.orders.filter((x: any) => x !== o); A.ver++; continue; }
    if (o.type === 'ULX') {
      if (o.dir > 0 ? hi >= o.lvl : lo <= o.lvl) { const q = m.quote(o.inst); A.orders = A.orders.filter((x: any) => x !== o); exec(A, m, o, taken(m, o.inst, o.side, held(A, o), q)); }
      continue;
    }
    const q = m.quote(o.inst), fut = o.inst.type === 'FUT';                     // futures trade at the chart's price: every price of the step counts, not only its last one (0.35.0)
    if (o.type === 'LMT') { const now = o.side > 0 ? q.ask <= o.px : q.bid >= o.px; if (now || (fut && (o.side > 0 ? lo <= o.px : hi >= o.px))) { A.orders = A.orders.filter((x: any) => x !== o); exec(A, m, o, !now ? o.px : o.side > 0 ? Math.min(q.ask, o.px) : Math.max(q.bid, o.px)); } }
    else if (o.type === 'SL') { const [low, high] = fut ? [lo, hi] : m.range?.(o.inst) ?? [q.ltp, q.ltp]; if (o.side > 0 ? high >= o.trig : low <= o.trig) { A.orders = A.orders.filter((x: any) => x !== o); const px = taken(m, o.inst, o.side, held(A, o), q); exec(A, m, o, !fut ? px : o.side > 0 ? Math.max(px, o.trig) : Math.min(px, o.trig)); } }      // futures: a stop trades when its level trades, so a price that came back inside the step does not make it better than its level (0.40.0)
  }
  if (A.fx) { const s = marginState(A, m); if (s.used > 0 && s.equity < s.used * A.fx.closeOut) {      // the exchange closes everything
    A.orders = []; for (const k of Object.keys(A.pos)) { const p = A.pos[k]; if (p.q) { const q = m.quote(p.inst); fill(A, m, p.inst, -Math.sign(p.q), Math.abs(p.q), p.q > 0 ? q.bid : q.ask, 'Margin call'); } }
    A.note = { n: (A.note?.n || 0) + 1, text: `Margin call: your equity (₹${Math.round(s.equity).toLocaleString('en-IN')}) fell below half of the margin in use (₹${Math.round(s.used).toLocaleString('en-IN')}). Every position was closed.` }; A.ver++;
  } }
}
export function cancelOrder(A: any, id: number) { const o = A.orders.find((x: any) => x.id === id); if (!o) return; A.orders = A.orders.filter((x: any) => x !== o); A.ver++; }      // only this one (0.35.0): a target without a stop is allowed, and the other way round
/** Closes a position at market, or `qty` of it: its target and stop stay for the rest (0.36.0). */
export function closePos(A: any, m: PaperMarket, k: string, qty = Infinity) { const p = A.pos[k]; if (!p || !p.q) return; const q = m.quote(p.inst), n = Math.min(qty, Math.abs(p.q)); if (n >= Math.abs(p.q)) A.orders = A.orders.filter((o: any) => !(o.exit && ikey(o.inst) === k)); fill(A, m, p.inst, -Math.sign(p.q), n, taken(m, p.inst, -Math.sign(p.q), n, q), 'Manual exit'); }
export function mtm(A: any, m: PaperMarket) { let u = 0; for (const k in A.pos) { const p = A.pos[k]; if (p.q) { const q = m.quote(p.inst); u += (q.ltp - p.avg) * p.q * worth(A); } } return { real: A.real, unreal: u, total: A.real + u }; }
/** The account as plain data, and putting it back. */
export function stateOf(A: any) { return JSON.parse(JSON.stringify({ real: A.real, ch: A.ch || 0, pn: A.pn || 0, pos: A.pos, orders: A.orders, trades: A.trades, closed: A.closed, nid: A.nid, cid: A.cid })); }
export function setState(A: any, s: any) {
  if (!s) return;
  const c = JSON.parse(JSON.stringify(s));
  A.real = +c.real || 0; A.pos = c.pos || {}; A.orders = c.orders || []; A.trades = c.trades || []; A.closed = c.closed || [];
  A.nid = c.nid || 1; A.cid = c.cid || 1; A.ver++;
  A.pn = c.pn || [...Object.values(A.pos).map((p: any) => p.n || 0), ...A.closed.map((x: any) => x.pn || 0)].reduce((m: number, n: number) => Math.max(m, n), 0);      // saved in between by a device with an older version: go on after the highest number
  A.ch = c.ch != null ? +c.ch : Math.round((A.closed.reduce((n: number, x: any) => n + (x.charges || 0), 0) + Object.values(A.pos).reduce((n: number, p: any) => n + sumFees(p.fee ?? []), 0)) * 100) / 100;      // saved before 0.30.0: the charges of its trades
}
/** An account saved before 0.30.0 can hold targets and stops for more lots than are left, or for a position that is gone: put right when it is opened. */
export function tidy(A: any, R: ChargeRates = NSE_RATES) { if (!A.fx) for (const p of Object.values(A.pos) as any[]) owed(p, R); for (const k of new Set<string>(A.orders.filter((o: any) => o.exit).map((o: any) => ikey(o.inst)))) trim(A, k); }
/** Cash: starting capital + booked P&L − premium locked in open option buys (as the terminal shows it). */
export function available(A: any) {
  let locked = 0;
  for (const k in A.pos) { const p = A.pos[k]; if (p.q > 0 && p.inst.type !== 'FUT') locked += p.avg * p.q; }
  return A.cash0 + A.real - locked;
}
/** The private account's cash for a new order (0.30.0): after charges, and without what the waiting buy orders will need, so two
 *  waiting orders can never spend the same money. */
export function freeCash(A: any) {
  let wait = 0;
  for (const o of A.orders) if (!o.exit && o.side > 0 && o.inst.type !== 'FUT') { const had = A.pos[ikey(o.inst)]?.q || 0; wait += (o.type === 'SL' ? o.trig : o.px) * Math.max(0, had < 0 ? o.qty + had : o.qty); }
  return available(A) - (A.ch || 0) - wait;
}
