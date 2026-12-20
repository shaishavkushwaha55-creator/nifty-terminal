// Diagnostics: the calculation core must reproduce the numbers shown in the approved design (P1 and P3 patches).
import { optionPrice, greeks, type OptType } from './core/calc/options';
import { roundTripCharges, buyPnl } from './core/calc/charges';
import { suggestLots } from './core/calc/lots';
import { hitTimes, pDecided } from './core/calc/timeModel';

export interface CheckRow { what: string; expected: string; got: string; ok: boolean }

export function selfCheck(): CheckRow[] {
  const SREF = 25032.4, RATE = 0.065, LOT = 65, SIGMA = 3.3;
  const ivOf = (K: number) => 0.132 + 0.11 * Math.pow((K - SREF) / 1000, 2) - 0.008 * (K - SREF) / 1000;
  const daysAt = (m: number) => 7.2 + (90 - m) / 1440;
  const prem = (type: OptType, S: number, K: number, m: number) => optionPrice({ type, spot: S, strike: K, days: daysAt(m), iv: ivOf(K), rate: RATE });
  const inr = (v: number) => (v < 0 ? '−₹' : '₹') + Math.abs(v).toLocaleString('en-IN');

  const pe = prem('PE', 25070, 25050, 15), slEnd = prem('PE', 25092, 25050, 165);
  const h = hitTimes(50, 22, SIGMA);
  const tpP = prem('PE', 25020, 25050, 15 + Math.min(h.tTP, 150)), slP = prem('PE', 25092, 25050, 15 + Math.min(h.tSL, 150));
  const q = 41 * LOT;
  const lotsP1 = suggestLots({ entryPrem: pe, slPrem: slEnd, lotSize: LOT, maxLoss: 30000, minLoss: 20000, balance: 236180, freezeQty: 1800 });
  const pe3 = prem('CE', 24990, 25000, 180), sl3 = prem('CE', 24960, 25000, 345);
  const lotsP3 = suggestLots({ entryPrem: pe3, slPrem: sl3, lotSize: LOT, maxLoss: 30000, minLoss: 20000, balance: 236180, freezeQty: 1800 });
  const g = greeks({ type: 'PE', spot: 25070, strike: 25050, days: daysAt(15), iv: ivOf(25050), rate: RATE });

  const rows: [string, string, string][] = [
    ['P1 entry premium (25,050 PE)', '₹160.75', '₹' + pe.toFixed(2)],
    ['P1 premium at stop-loss, patch end 12:00', '₹149.90', '₹' + slEnd.toFixed(2)],
    ['Charges for 1 lot (round trip)', '₹71.00', '₹' + roundTripCharges(pe, slEnd, LOT).total.toFixed(2)],
    ['P1 lots: by risk / by funds', '42 / 22', lotsP1.nRisk + ' / ' + lotsP1.nFund],
    ['Average time to target', '144 min', Math.round(h.tTP) + ' min'],
    ['Average time to stop-loss', '82 min', Math.round(h.tSL) + ' min'],
    ['Decided within patch (150 min)', '78%', Math.round(pDecided(50, 22, SIGMA, 150) * 100) + '%'],
    ['P1 P&L at target (41 lots, with charges)', '+₹59,016', '+' + inr(buyPnl(pe, tpP, q, true))],
    ['P1 P&L at stop-loss (41 lots, with charges)', '−₹28,568', inr(buyPnl(pe, slP, q, true))],
    ['Theta per 10 minutes (41 lots)', '₹198', inr(Math.round((pe - prem('PE', 25070, 25050, 25)) * q))],
    ['Delta / Gamma', '-0.452 / 0.00085', g.delta.toFixed(3) + ' / ' + g.gamma.toFixed(5)],
    ['P3 lots (limited by funds)', '18', String(lotsP3.lots)],
    ['P3 risk (without charges)', '₹19,913', inr(lotsP3.risk)]
  ];
  return rows.map(([what, expected, got]) => ({ what, expected, got, ok: expected === got }));
}
