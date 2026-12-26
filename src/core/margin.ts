// Margin in the NIFTY accounts that are kept here (0.65.0): SIM, and the practice account of every Bar Replay and of BACKTEST. Before, only the premium of bought options was taken
// from the balance, so ₹5 lakh could hold 200 lots of futures. The rule is that of the competitions (arena/host.ts: money()), which stands close to what NSE Clearing asks for:
//
//  - All that is open is looked at together: what the account would lose if NIFTY stood up to 10% higher or lower now, and 2% of the value of every futures lot and every sold option (4% on
//    the day on which that option expires). An option that is bought beside a sold one lowers it; a bought option alone needs its premium and nothing else.
//  - What waits for its price ties up its money too, as at a broker. Of futures orders on both sides of the price only the larger side counts: they cannot both add to a position.
//  - Getting out is always possible. When equity falls below half of the margin, everything is closed. A position from before 0.65.0 is never closed for that: it was allowed when it was made.
//
// Not here: NAS100 (a fixed part of the value, sim/paper.ts), a competition (its server counts), the paper account on real prices (real/RealPaper.ts).
import { CLOSE_OUT, EXPOSURE, SCAN } from './arena/rules';
import { ikey } from './sim/paper';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** A sold option needs so much more of the value on its last day (NSE: since 20 November 2024). */
export const LAST_DAY = 0.02;
/** What it asks the market: NIFTY now, and what a contract is worth now or with NIFTY somewhere else. */
export interface MarginMarket { spot(): number; quote(inst: any, at?: number | null): { ltp: number; mid: number }; now(): { d: number } }
/** One more order: done at this price, or waiting for it. */
export interface Extra { inst: any; side: number; qty: number; px: number; waits?: boolean }
/** ₹. cash: what is there without the open positions; equity: with them, at the price now; need: their margin; wait: what waiting orders tie up beside it; free: left for new trades. */
export interface Purse { cash: number; equity: number; need: number; wait: number; free: number }
interface Item { inst: any; q: number; cost: number }

const list = (A: any) => Object.values(A.pos) as any[], risky = (p: { inst: any; q: number }) => p.q < 0 || (p.q > 0 && p.inst.type === 'FUT');
/** Something is open that needs margin. */
export const needsMargin = (A: any): boolean => list(A).some(risky);

/** The money with these positions, as the competition's server counts it. */
function sum(cash0: number, l: Item[], m: MarginMarket): { cash: number; equity: number; need: number; free: number } {
  const S = m.spot(), today = m.now().d; let cash = cash0, open = 0, risk = false, part = 0;
  for (const x of l) {
    if (x.inst.type === 'FUT') { open += S * x.q - x.cost; part += Math.abs(x.q) * EXPOSURE; } else { cash -= x.cost; if (x.q) open += m.quote(x.inst).ltp * x.q; if (x.q < 0) part -= x.q * (EXPOSURE + (x.inst.exp === today ? LAST_DAY : 0)); }
    if (risky(x)) risk = true;
  }
  const equity = cash + open; if (!risk) return { cash, equity, need: 0, free: cash }; let worst = Infinity;
  for (const mv of SCAN) { const at = S * (1 + mv); let v = cash; for (const x of l) v += x.inst.type === 'FUT' ? at * x.q - x.cost : x.q ? m.quote(x.inst, at).mid * x.q : 0; worst = Math.min(worst, v); }
  worst -= part * S; return { cash, equity, need: equity - worst, free: Math.min(cash, worst) };
}

/** The account's money now. add: with one more order in it. */
export function purse(A: any, m: MarginMarket, add?: Extra): Purse {
  const put = (l: Item[], inst: any, q: number, px: number) => { const k = ikey(inst), x = l.find(y => ikey(y.inst) === k); if (x) { x.q += q; x.cost += px * q; } else l.push({ inst, q, cost: px * q }); return l; };
  const cash0 = A.cash0 + A.real - (A.ch || 0), held: Item[] = list(A).filter(p => p.q).map(p => ({ inst: p.inst, q: p.q, cost: p.avg * p.q }));
  if (add && !add.waits) put(held, add.inst, add.side * add.qty, add.px); const now = sum(cash0, held, m);
  const W: Extra[] = (A.orders as any[]).filter(o => !o.exit).map(o => ({ inst: o.inst, side: o.side, qty: o.qty, px: o.type === 'SL' ? o.trig : o.px })); if (add?.waits) W.push(add); if (!W.length) return { ...now, wait: 0 };
  // Bought options: their premium, as before. All others at the price of now, so that an order that waits is no gain and no loss yet. What would only close something ties up nothing, and gives nothing before it is done
  let premium = 0, free = now.free; const by = new Map<string, { inst: any; side: number; q: number; had: number }>();
  for (const o of W) { const k = ikey(o.inst), had = held.find(x => ikey(x.inst) === k)?.q ?? 0; if (o.inst.type !== 'FUT' && o.side > 0) { premium += o.px * Math.max(0, had < 0 ? o.qty + had : o.qty); continue; } const x = by.get(k + o.side); if (x) x.q += o.qty; else by.set(k + o.side, { inst: o.inst, side: o.side, q: o.qty, had }); }
  const L = [...by.values()].filter(x => !(x.had * x.side < 0 && x.q <= Math.abs(x.had)));
  if (L.length) for (const side of L.some(x => x.inst.type === 'FUT') ? [1, -1] : [0]) { const l = held.map(x => ({ ...x })); for (const x of L) if (x.inst.type !== 'FUT') put(l, x.inst, x.side * x.q, m.quote(x.inst).ltp); else if (x.side === side) put(l, x.inst, side * x.q, m.spot()); free = Math.min(free, sum(cash0, l, m).free); }
  free -= premium; return { ...now, wait: now.free - free, free };
}

/** Does this order only make a position smaller? With what waits already on the same side. */
function closes(A: any, o: Extra): boolean {
  const k = ikey(o.inst), had = A.pos[k]?.q || 0; if (!had || Math.sign(had) !== -o.side) return false; let n = o.qty;
  if (o.waits) for (const x of A.orders) if (!x.exit && x.side === o.side && ikey(x.inst) === k) n += x.qty; return n <= Math.abs(had);
}
/** What an order takes from the money that is free, or what it sets free (a bought option beside a sold one), and whether it is possible: when enough is there, or when it lowers what is missing. What only closes takes nothing. */
export function costOf(A: any, m: MarginMarket, o: Extra): { ok: boolean; need: number; frees: number; free: number } {
  const now = purse(A, m); if (closes(A, o)) return { ok: true, need: 0, frees: 0, free: now.free }; const then = purse(A, m, o);
  return { ok: then.free >= -0.5 || (then.free >= now.free && then.cash >= -0.5), need: Math.max(0, now.free - then.free), frees: Math.max(0, then.free - now.free), free: now.free };
}
/** The most lots of such an order that the money is enough for. What is free after n lots has one top, so the lots that are possible are all those up to one number. */
export function mostLots(A: any, m: MarginMarket, o: Extra, lot: number, most: number): number {
  const ok = (n: number) => costOf(A, m, { ...o, qty: n * lot }).ok; if (!ok(1)) return 0; let lo = 1, hi = most; if (ok(hi)) return hi; while (hi - lo > 1) { const k = (lo + hi) >> 1; if (ok(k)) lo = k; else hi = k; } return lo;
}

/** Closing this position, or a part of it, would leave less than half of the margin of what stays open, and then all of that would be closed: a bought option that protects a sold one. null: it does no such harm. */
export function bares(A: any, m: MarginMarket, k: string, qty: number, px: number): { need: number; equity: number } | null {
  const p = A.pos[k]; if (!p?.q || !needsMargin(A) || spared(A)) return null; const B = { ...A, orders: [] }, { need, equity } = purse(B, m, { inst: p.inst, side: -Math.sign(p.q), qty: Math.min(qty, Math.abs(p.q)), px }); return need > purse(B, m).need + 1 && equity < need * CLOSE_OUT ? { need, equity } : null;
}

/** An account that was saved before margin was blocked: what is open in it stays as it is and is never closed for its margin. The number of the position says which one it was.
 *  Orders that wait for margin that is not there are taken away: filled, they would be closed for it a moment later. */
export function keepOld(A: any, m: MarginMarket): void {
  for (const p of list(A)) if (risky(p)) p.pre = p.n ?? 0; const wants = (o: any) => !o.exit && (o.inst.type === 'FUT' || o.side < 0) && !closes(A, { inst: o.inst, side: o.side, qty: o.qty, px: 0 }), n = A.orders.filter(wants).length; if (!n || purse(A, m).free >= -0.5) return;
  A.orders = A.orders.filter((o: any) => !wants(o)); A.ver++; A.note = { n: (A.note?.n || 0) + 1, text: `${n === 1 ? 'A waiting order was' : `${n} waiting orders were`} cancelled: futures and sold options need margin since version 0.65.0, and there is not enough for ${n === 1 ? 'it' : 'them'}.` };
}
/** One of those is still open. */
export const spared = (A: any): boolean => list(A).some(p => risky(p) && p.pre != null && p.pre === (p.n ?? 0));
/** Equity below half of the margin: the broker takes the orders away and closes everything at market. go: lets the account look at its orders. True: it happened. */
export function marginCall(A: any, m: MarginMarket, go: () => void): boolean {
  if (!needsMargin(A) || spared(A)) return false; const { need, equity } = purse({ ...A, orders: [] }, m); if (!(need > 0) || equity >= need * CLOSE_OUT) return false; const inr = (x: number) => `₹${Math.round(x).toLocaleString('en-IN')}`;
  A.orders = list(A).filter(p => p.q).map(p => ({ id: A.nid++, inst: p.inst, side: -Math.sign(p.q), qty: Math.abs(p.q), lots: Math.abs(p.q) / A.lot, type: 'ULX', lvl: 0, dir: 1, exit: true, grp: 'm' + ikey(p.inst), why: 'Margin call', t: '' }));      // an exit at whatever price there is
  go(); A.note = { n: (A.note?.n || 0) + 1, text: `Margin call: your equity (${inr(equity)}) fell below half of the margin in use (${inr(need)}). Every position was closed.` }; A.ver++; return true;
}
