// One P&L rule for open positions (0.26.0): the Positions card, the chart's position line, the live monitor and the daily
// limits all show the same ₹. Kept out of charges.ts so the gatekeeper's bundled market code (server/Code.gs) is unchanged.
import { roundTripCharges } from './charges';

/** An open position's P&L now: after the round-trip charges of closing it at this price when withCharges, for options
 *  (futures charges are not counted yet). */
export function openPnl(p: { qty: number; avg: number; ltp: number; pnl: number; type?: string }, withCharges: boolean): number {
  const opt = p.type === 'CE' || p.type === 'PE';
  if (!withCharges || !opt || !p.qty) return p.pnl;
  return p.pnl - roundTripCharges(p.qty > 0 ? p.avg : p.ltp, p.qty > 0 ? p.ltp : p.avg, Math.abs(p.qty)).total;
}
