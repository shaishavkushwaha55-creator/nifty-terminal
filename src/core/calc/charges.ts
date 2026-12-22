// What a trade costs beside its price: Zerodha's charges for NIFTY futures and options (NSE), December 2026.
// Checked on Zerodha's list of charges on 22 Dec 2026 and equal to the user's table of 23 Dec 2026 (Fact):
//   brokerage, once per order: futures 0.03% of the order or ₹20, whichever is lower; options ₹20
//   STT, on the sell side only: futures 0.05% of the contract, options 0.15% of the premium (since 1 April 2026)
//   exchange, both sides: futures 0.00183%, options 0.03553% of the premium · SEBI, both sides: ₹10 a crore
//   stamp duty, on the buy side only: futures 0.002%, options 0.003% · GST: 18% of brokerage + exchange + SEBI, nothing else
// When they change, only this file changes. A competition can have rates of its own (0.41.0).
// 0.41.0: counted fill by fill. Until then every part of a position that was closed paid the brokerage of a whole order, for both sides: an order
// that filled in 300 parts paid it 300 times.

/** Rates of one kind of contract, as shares of the value (0.05% = 0.0005). flat: ₹ per order at most; pct: of the order's value, when that is less (0: always the flat amount). */
export interface Rates { flat: number; pct: number; stt: number; ex: number; sebi: number; stamp: number; gst: number }
/** off: nobody pays charges. */
export interface ChargeRates { fut: Rates; opt: Rates; off?: boolean }
export const NSE_RATES: ChargeRates = {
  fut: { flat: 20, pct: 0.0003, stt: 0.0005, ex: 0.0000183, sebi: 0.000001, stamp: 0.00002, gst: 0.18 },
  opt: { flat: 20, pct: 0, stt: 0.0015, ex: 0.0003553, sebi: 0.000001, stamp: 0.00003, gst: 0.18 }
};
/** [brokerage, STT, exchange, SEBI, stamp duty, GST] in ₹. */
export type Fees = [number, number, number, number, number, number];
export const FEE_NAMES = ['Brokerage', 'STT', 'Exchange', 'SEBI', 'Stamp duty', 'GST'] as const;
export const noFees = (): Fees => [0, 0, 0, 0, 0, 0];
export const sumFees = (f: readonly number[]) => f.reduce((a, b) => a + b, 0);
export const addFees = (a: readonly number[], b: readonly number[], k = 1): Fees => a.map((x, i) => x + b[i] * k) as Fees;
export const roundFees = (f: readonly number[]): Fees => f.map(x => Math.round(x * 100) / 100) as Fees;

/** Brokerage of one order that has traded this much (₹). */
export const brokerage = (value: number, r: Rates) => (!(value > 0) ? 0 : r.pct > 0 ? Math.min(r.flat, value * r.pct) : r.flat);
/** One fill of an order. `before`: what the same order has traded already (₹), so its brokerage is counted once however many parts it takes. */
export function fillFees(kind: 'FUT' | 'CE' | 'PE' | string, side: number, value: number, before = 0, R: ChargeRates = NSE_RATES): Fees {
  if (R.off || !(value > 0)) return noFees(); const r = kind === 'FUT' ? R.fut : R.opt, b = brokerage(before + value, r) - brokerage(before, r), ex = value * r.ex, se = value * r.sebi;
  return [b, side < 0 ? Math.round((before + value) * r.stt) - Math.round(before * r.stt) : 0, ex, se, side > 0 ? value * r.stamp : 0, (b + ex + se) * r.gst];      // STT of an order comes in whole rupees, as on a contract note
}

export interface ChargeBreakup { brokerage: number; stt: number; exchange: number; sebi: number; gst: number; stamp: number; total: number }
const breakup = (f: Fees): ChargeBreakup => ({ brokerage: f[0], stt: f[1], exchange: f[2], sebi: f[3], stamp: f[4], gst: f[5], total: sumFees(f) });
/** A whole trade with one order in and one out: options. Prices for one unit, qty in units. */
export const roundTripCharges = (buyPrem: number, sellPrem: number, qty: number, R: ChargeRates = NSE_RATES): ChargeBreakup => breakup(addFees(fillFees('CE', 1, buyPrem * qty, 0, R), fillFees('CE', -1, sellPrem * qty, 0, R)));
/** The same for futures. */
export const futuresCharges = (buyPx: number, sellPx: number, qty: number, R: ChargeRates = NSE_RATES): ChargeBreakup => breakup(addFees(fillFees('FUT', 1, buyPx * qty, 0, R), fillFees('FUT', -1, sellPx * qty, 0, R)));

/** Option buy P&L in ₹. withCharges = false: only the difference of the premium. */
export function buyPnl(entryPrem: number, exitPrem: number, qty: number, withCharges: boolean): number {
  const gross = (exitPrem - entryPrem) * qty; return Math.round(withCharges ? gross - roundTripCharges(entryPrem, exitPrem, qty).total : gross);
}

// ---------------------------------------------------------------- rates that the Master of a competition sets
export const RATE_FIELDS = [['flat', 'Brokerage per order, at most', '₹'], ['pct', 'Brokerage of the order’s value, if less', '%'], ['stt', 'STT, sell side', '%'], ['ex', 'Exchange charge, both sides', '%'], ['sebi', 'SEBI fee, both sides', '%'], ['stamp', 'Stamp duty, buy side', '%'], ['gst', 'GST on brokerage + exchange + SEBI', '%']] as const satisfies readonly (readonly [keyof Rates, string, '₹' | '%'])[];
/** Highest value that is accepted: ₹1,000 an order, GST 50%, everything else 2% of the value. */
const MOST: Record<keyof Rates, number> = { flat: 1000, pct: 0.02, stt: 0.02, ex: 0.02, sebi: 0.02, stamp: 0.02, gst: 0.5 };
/** Reads rates that came from a screen: null when something is not a number in its range. */
export function readRates(x: unknown): ChargeRates | null {
  const o = x as { fut?: Record<string, unknown>; opt?: Record<string, unknown>; off?: unknown } | null; if (!o || typeof o !== 'object') return null;
  const one = (r: Record<string, unknown> | undefined): Rates | null => { if (!r) return null; const out = {} as Rates; for (const [k] of RATE_FIELDS) { const v = r[k]; if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > MOST[k]) return null; out[k] = Math.round(v * 1e10) / 1e10; } return out; };
  const fut = one(o.fut), opt = one(o.opt); return fut && opt ? { fut, opt, ...(o.off ? { off: true } : {}) } : null;
}
export const sameRates = (a: ChargeRates, b: ChargeRates) => !!a.off === !!b.off && RATE_FIELDS.every(([k]) => a.fut[k] === b.fut[k] && a.opt[k] === b.opt[k]);
