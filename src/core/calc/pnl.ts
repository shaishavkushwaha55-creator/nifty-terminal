// One P&L rule for open positions (0.26.0): the Positions card, the chart's position line, the live monitor and the daily
// limits all show the same ₹.
import { futuresCharges, roundTripCharges } from './charges';

/** An open position's P&L now; when withCharges, after what its entry cost and what closing it at this price would cost (0.41.0: `paid` and
 *  `toClose` come with the position; without them one order in and one out at Zerodha's rates). */
export function openPnl(p: { qty: number; avg: number; ltp: number; pnl: number; type?: string; paid?: number; toClose?: number }, withCharges: boolean): number {
  if (!withCharges || !p.qty) return p.pnl; if (p.paid != null) return p.pnl - p.paid - (p.toClose ?? 0);
  const c = p.type === 'CE' || p.type === 'PE' ? roundTripCharges : p.type === 'FUT' ? futuresCharges : null; if (!c) return p.pnl;
  return p.pnl - c(p.qty > 0 ? p.avg : p.ltp, p.qty > 0 ? p.ltp : p.avg, Math.abs(p.qty)).total;
}
