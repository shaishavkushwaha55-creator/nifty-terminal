// The paper account (0.21.1): orders, fills, brackets, NIFTY-level exits, expiry settlement and the closed-trade
// records, as plain functions over an account object and a view of the market. The terminal's own market (market.ts)
// and the gatekeeper's Multiplayer fills use this same code. Moved here unchanged from market.ts.
import { roundTripCharges } from '../calc/charges';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface PaperMarket {
  /** NIFTY now. */
  spot(): number;
  /** An instrument's quote now (ltp, bid, ask). */
  quote(inst: any): { ltp: number; bid: number; ask: number };
  /** Time to an expiry day in years (≤ 0: expired). */
  T(exp: number): number;
  /** 'dd Mon HH:MM' now. */
  stamp(): string;
  /** The minute now (global), kept with a position for the chart. */
  cursor(): number;
  iname(inst: any): string;
}
export const ikey = (i: any) => i.type === 'FUT' ? 'FUT' : `${i.exp}|${i.K}|${i.type}`;
export const newAccount = (lot = 65, cash0 = 500000): any => ({ lot, cash0, real: 0, pos: {}, orders: [], trades: [], closed: [], nid: 1, cid: 1, ver: 0, log: [] });

/** Zerodha option charges for one closed piece (buy + sell orders). Futures: not counted yet (null). */
export function closeCharges(inst: any, dir: number, entry: number, exit: number, qty: number): number | null {
  if (inst.type === 'FUT') return null;
  const c = dir > 0 ? roundTripCharges(entry, exit, qty) : roundTripCharges(exit, entry, qty);
  return Math.round(c.total * 100) / 100;
}

export function fill(A: any, m: PaperMarket, inst: any, side: number, qty: number, px: number, why?: string) {
  const spot = () => m.spot(), stamp = () => m.stamp();
  const k = ikey(inst), p = A.pos[k] || (A.pos[k] = { inst, q: 0, avg: 0, real: 0 }), q = p.q;
  if (q === 0 || Math.sign(q) === side) { if (q === 0) { p.t0 = stamp(); p.why0 = why || ''; p.s0 = spot(); p.g0 = m.cursor(); p.sAvg = spot(); } else p.sAvg = ((p.sAvg ?? p.s0 ?? spot()) * Math.abs(q) + spot() * qty) / (Math.abs(q) + qty); p.avg = (p.avg * Math.abs(q) + px * qty) / (Math.abs(q) + qty); }
  else {
    const cl = Math.min(qty, Math.abs(q)), dir = Math.sign(q), r = (px - p.avg) * cl * dir; p.real += r; A.real += r;
    A.closed.unshift({ id: A.cid++, name: m.iname(inst), inst, dir, qty: cl, lots: cl / A.lot, entry: Math.round(p.avg * 100) / 100, exit: px,
      pts: Math.round((px - p.avg) * dir * 100) / 100, gross: Math.round(r * 100) / 100, charges: closeCharges(inst, dir, p.avg, px, cl),
      openedAt: p.t0 || '', closedAt: stamp(), entryWhy: p.why0 || '', exitWhy: why || '', spotIn: p.s0 ?? null, spotOut: spot() });
    if (A.closed.length > 5000) A.closed.pop();
    if (qty > Math.abs(q)) { p.avg = px; p.t0 = stamp(); p.why0 = why || ''; p.s0 = spot(); p.g0 = m.cursor(); p.sAvg = spot(); }
  }
  p.q += side * qty; if (p.q === 0) p.avg = 0;
  A.ver++;
  A.trades.unshift({ t: stamp(), name: m.iname(inst), side, qty, px, why: why || '' }); if (A.trades.length > 200) A.trades.pop();
  if (p.q === 0) A.orders = A.orders.filter((o: any) => !(o.exit && ikey(o.inst) === k));
}

/** A new order: null when accepted (a market order fills at once), or why not. */
export function place(A: any, m: PaperMarket, o: any): string | null {
  const lots = Math.floor(+o.lots);
  if (!(lots >= 1 && lots <= 200)) return 'Enter 1 to 200 lots.';
  if (o.inst.type !== 'FUT' && m.T(o.inst.exp) <= 0) return 'This expiry is over. Choose another one.';
  const q = m.quote(o.inst), qty = lots * A.lot;
  if (o.type === 'LMT' && !(o.px > 0)) return 'Enter a limit price.';
  if (o.type === 'SL') { if (!(o.trig > 0)) return 'Enter a trigger price.'; if (o.side > 0 ? o.trig <= q.ltp : o.trig >= q.ltp) return o.side > 0 ? 'A buy stop order needs a trigger above the LTP.' : 'A sell stop order needs a trigger below the LTP.'; }
  const ord = { id: A.nid++, inst: o.inst, side: o.side, qty, lots, type: o.type, px: o.px, trig: o.trig, tgt: o.tgt || null, sl: o.sl || null, ulTP: o.ulTP || null, ulSL: o.ulSL || null, t: m.stamp(), src: o.src || '' };
  if (o.type === 'MKT') { exec(A, m, ord, o.side > 0 ? q.ask : q.bid); return null; }
  A.orders.push(ord); A.ver++; return null;
}

export function exec(A: any, m: PaperMarket, ord: any, px: number) {
  fill(A, m, ord.inst, ord.side, ord.qty, px, ord.exit ? ord.why : ord.src);
  if (ord.exit) { A.orders = A.orders.filter((o: any) => o.grp !== ord.grp); return; }
  const sp = m.spot(), grp = 'g' + ord.id, base = { inst: ord.inst, side: -ord.side, qty: ord.qty, exit: true, grp, t: m.stamp() };
  if (ord.tgt) A.orders.push(Object.assign({ id: A.nid++, type: 'LMT', px: ord.tgt, why: 'Target hit' }, base));
  if (ord.sl) A.orders.push(Object.assign({ id: A.nid++, type: 'SL', trig: ord.sl, why: 'Stop-loss hit' }, base));
  if (ord.ulTP) A.orders.push(Object.assign({ id: A.nid++, type: 'ULX', lvl: ord.ulTP, dir: Math.sign(ord.ulTP - sp) || 1, why: 'Nifty target level hit' }, base));
  if (ord.ulSL) A.orders.push(Object.assign({ id: A.nid++, type: 'ULX', lvl: ord.ulSL, dir: Math.sign(ord.ulSL - sp) || -1, why: 'Nifty stop level hit' }, base));
}

/** Settles expired options at their intrinsic value and fills every order whose condition is met now. hi/lo: the
 *  highest and lowest NIFTY traded in the step just played (a NIFTY-level order triggers on any of them, 0.15.1). */
export function check(A: any, m: PaperMarket, hi: number, lo: number) {
  const sp = m.spot();
  for (const k in A.pos) { const p = A.pos[k]; if (p.q && p.inst.type !== 'FUT' && m.T(p.inst.exp) <= 0) { const intr = p.inst.type === 'CE' ? Math.max(0, sp - p.inst.K) : Math.max(0, p.inst.K - sp); fill(A, m, p.inst, -Math.sign(p.q), Math.abs(p.q), intr, 'Expiry settlement (intrinsic value)'); } }
  for (const o of A.orders.slice()) {
    if (!A.orders.includes(o)) continue;
    if (o.inst.type !== 'FUT' && m.T(o.inst.exp) <= 0) { A.orders = A.orders.filter((x: any) => x !== o); A.ver++; continue; }
    if (o.type === 'ULX') {
      if (o.dir > 0 ? hi >= o.lvl : lo <= o.lvl) { const q = m.quote(o.inst); A.orders = A.orders.filter((x: any) => x !== o); exec(A, m, o, o.side > 0 ? q.ask : q.bid); }
      continue;
    }
    const q = m.quote(o.inst);
    if (o.type === 'LMT') { if (o.side > 0 ? q.ask <= o.px : q.bid >= o.px) { A.orders = A.orders.filter((x: any) => x !== o); exec(A, m, o, o.side > 0 ? Math.min(q.ask, o.px) : Math.max(q.bid, o.px)); } }
    else if (o.type === 'SL') { if (o.side > 0 ? q.ltp >= o.trig : q.ltp <= o.trig) { A.orders = A.orders.filter((x: any) => x !== o); exec(A, m, o, o.side > 0 ? q.ask : q.bid); } }
  }
}
export function cancelOrder(A: any, id: number) { const o = A.orders.find((x: any) => x.id === id); if (!o) return; A.orders = A.orders.filter((x: any) => x !== o && !(o.grp && x.grp === o.grp && o.exit)); A.ver++; }
export function closePos(A: any, m: PaperMarket, k: string) { const p = A.pos[k]; if (!p || !p.q) return; const q = m.quote(p.inst); A.orders = A.orders.filter((o: any) => ikey(o.inst) !== k); fill(A, m, p.inst, -Math.sign(p.q), Math.abs(p.q), p.q > 0 ? q.bid : q.ask, 'Manual exit'); }
export function mtm(A: any, m: PaperMarket) { let u = 0; for (const k in A.pos) { const p = A.pos[k]; if (p.q) { const q = m.quote(p.inst); u += (q.ltp - p.avg) * p.q; } } return { real: A.real, unreal: u, total: A.real + u }; }
/** The account as plain data, and putting it back. */
export function stateOf(A: any) { return JSON.parse(JSON.stringify({ real: A.real, pos: A.pos, orders: A.orders, trades: A.trades, closed: A.closed, nid: A.nid, cid: A.cid })); }
export function setState(A: any, s: any) {
  if (!s) return;
  const c = JSON.parse(JSON.stringify(s));
  A.real = +c.real || 0; A.pos = c.pos || {}; A.orders = c.orders || []; A.trades = c.trades || []; A.closed = c.closed || [];
  A.nid = c.nid || 1; A.cid = c.cid || 1; A.ver++;
}
/** Cash: starting capital + booked P&L − premium locked in open option buys (as the terminal shows it). */
export function available(A: any) {
  let locked = 0;
  for (const k in A.pos) { const p = A.pos[k]; if (p.q > 0 && p.inst.type !== 'FUT') locked += p.avg * p.q; }
  return A.cash0 + A.real - locked;
}
