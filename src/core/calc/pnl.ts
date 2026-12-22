// One P&L rule for open positions (0.26.0): the Positions card, the chart's position line, the live monitor and the daily
// limits all show the same ₹. Kept out of charges.ts so the gatekeeper's bundled market code (server/Code.gs) is unchanged.
import { futuresCharges, roundTripCharges } from './charges';

/** An open position's P&L now; when withCharges, after the round-trip charges of closing it at this price (futures too since 0.30.0). */
export function openPnl(p: { qty: number; avg: number; ltp: number; pnl: number; type?: string }, withCharges: boolean): number {
  const c = p.type === 'CE' || p.type === 'PE' ? roundTripCharges : p.type === 'FUT' ? futuresCharges : null;
  if (!withCharges || !c || !p.qty) return p.pnl;
  return p.pnl - c(p.qty > 0 ? p.avg : p.ltp, p.qty > 0 ? p.ltp : p.avg, Math.abs(p.qty)).total;
}
