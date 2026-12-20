// Zerodha ke option charges (NSE, buy + sell, ek round trip).
// Rates Zerodha ki charges list se, 20 Dec 2026 ko check kiye (Fact):
//   brokerage ₹20 har executed order; STT 0.15% sell side premium pe (1 April 2026 se);
//   NSE transaction 0.03553% premium pe; SEBI ₹10/crore; GST 18% (brokerage + SEBI + transaction);
//   stamp duty 0.003% buy side. STT rupee mein round hota hai.
// Ye rates badalte rehte hain: badlav pe sirf yahi file badlegi.
export const ZERODHA_OPTIONS = {
  brokeragePerOrder: 20,
  sttSell: 0.0015,
  exchangeTxn: 0.0003553,
  sebiPerRupee: 10 / 1e7,
  gst: 0.18,
  stampBuy: 0.00003,
  asOf: '2026-12-20'
};

export interface ChargeBreakup { brokerage: number; stt: number; exchange: number; sebi: number; gst: number; stamp: number; total: number }

/** Ek round trip (buy phir sell) ke charges. buyPrem/sellPrem = premium per unit, qty = units. */
export function roundTripCharges(buyPrem: number, sellPrem: number, qty: number, orders = 2, r = ZERODHA_OPTIONS): ChargeBreakup {
  const bv = buyPrem * qty, sv = sellPrem * qty;
  const brokerage = r.brokeragePerOrder * orders;
  const stt = Math.round(sv * r.sttSell);
  const exchange = (bv + sv) * r.exchangeTxn;
  const sebi = (bv + sv) * r.sebiPerRupee;
  const gst = r.gst * (brokerage + exchange + sebi);
  const stamp = bv * r.stampBuy;
  return { brokerage, stt, exchange, sebi, gst, stamp, total: brokerage + stt + exchange + sebi + gst + stamp };
}

/** Option buy ka P&L ₹ mein. withCharges = false to sirf premium ka farak. */
export function buyPnl(entryPrem: number, exitPrem: number, qty: number, withCharges: boolean): number {
  const gross = (exitPrem - entryPrem) * qty;
  return Math.round(withCharges ? gross - roundTripCharges(entryPrem, exitPrem, qty).total : gross);
}
