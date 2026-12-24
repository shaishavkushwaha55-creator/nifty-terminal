// What a trade with real money costs at an Indian broker (0.54.0), for the Journal: options, futures, shares and commodities. Zerodha's list of charges, read on 24 Dec 2026 (Fact);
// NIFTY's own rates stay in charges.ts. STT changed on 1 Oct 2024 and on 1 Apr 2026: an older trade gets the rate of its day. It is worked out, not a contract note: whoever wants
// the exact amount types it into the trade. Forex, crypto and CFDs: every broker has his own, so nothing is worked out.
import { NSE_RATES, addFees, brokerage, noFees, roundFees, sumFees, type Fees, type Rates } from './charges';

export interface Deal { kind: 'option' | 'future' | 'stock' | 'forex' | 'crypto' | 'commodity' | 'other'; symbol: string; opt?: unknown; dir: 1 | -1; /** units; a commodity: lots */ qty: number; /** worth of one point */ unit?: number; entry: number; exit: number | null; cur: string; at0: number; at1: number | null; /** how many orders it took: [in, out] */ orders?: [number, number] }
const day = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(0, 10);
/** STT on what is sold: [options, futures], as shares of the value. */
const sttAt = (d: string): [number, number] => (d >= '2026-04-01' ? [0.0015, 0.0005] : d >= '2024-10-01' ? [0.001, 0.0002] : [0.000625, 0.000125]);
/** The exchange that the index options of Mumbai trade on charges less. */
const BSE = /^(SENSEX|BANKEX|SENSEX50)$/;
const INTRADAY: Rates = { flat: 20, pct: 0.0003, stt: 0.00025, ex: 0.0000307, sebi: 0.000001, stamp: 0.00003, gst: 0.18 }, DELIVERY: Rates = { flat: 0, pct: 0, stt: 0.001, ex: 0.0000307, sebi: 0.000001, stamp: 0.00015, gst: 0.18 };
const MCX_FUT: Rates = { flat: 20, pct: 0.0003, stt: 0.0001, ex: 0.000021, sebi: 0.000001, stamp: 0.00002, gst: 0.18 }, MCX_OPT: Rates = { flat: 20, pct: 0, stt: 0.0005, ex: 0.000418, sebi: 0.000001, stamp: 0.00003, gst: 0.18 };
/** Taking shares out of the account: once for each share that is sold, GST included. */
export const DP_FEE = 15.34;

/** One side of a trade (₹): `n` orders that together traded `value`. */
function side(value: number, n: number, sold: boolean, r: Rates, bothStt = false): Fees {
  if (!(value > 0)) return noFees(); const b = r.flat ? brokerage(value / n, r) * n : 0, ex = value * r.ex, se = value * r.sebi;
  return [b, sold || bothStt ? Math.round(value * r.stt) : 0, ex, se, sold ? 0 : value * r.stamp, (b + ex + se) * r.gst];
}
/** Whether charges can be worked out for it at all. */
export const knowsCharges = (d: Pick<Deal, 'kind' | 'cur'>) => d.cur === '₹' && (d.kind === 'option' || d.kind === 'future' || d.kind === 'stock' || d.kind === 'commodity');
/** The charges of a closed trade, one by one (₹); null: not known for this kind. dp: also taking the shares out of the account. */
export function realCharges(d: Deal): { fees: Fees; dp: number; total: number } | null {
  if (!knowsCharges(d) || d.exit == null || d.at1 == null) return null; const u = d.unit ?? 1, a = d.entry * d.qty * u, b = d.exit * d.qty * u, [n0, n1] = d.orders ?? [1, 1], short = d.dir < 0;
  const stt = sttAt(day(short ? d.at0 : d.at1)), sameDay = day(d.at0) === day(d.at1), r: Rates = d.kind === 'stock' ? (sameDay ? INTRADAY : DELIVERY) : d.kind === 'commodity' ? (d.opt ? MCX_OPT : MCX_FUT)
    : d.kind === 'option' ? { ...NSE_RATES.opt, stt: stt[0], ...(BSE.test(d.symbol) ? { ex: 0.000325 } : {}) } : { ...NSE_RATES.fut, stt: stt[1], ...(BSE.test(d.symbol) ? { ex: 0 } : {}) };
  const long = d.kind === 'stock' && !sameDay, fees = roundFees(addFees(side(a, n0, short, r, long), side(b, n1, !short, r, long))), dp = long && !short ? DP_FEE : 0; return { fees, dp, total: Math.round((sumFees(fees) + dp) * 100) / 100 };
}
