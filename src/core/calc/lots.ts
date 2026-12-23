// Lots ka hisaab (tay hua, 20 Dec 2026):
//   Risk ki seema: sabse bada N jisme (entry premium − SL premium) × lotSize × N ≤ maxLoss.  Charges NAHI gine jaate.
//   Paise ki seema: sabse bada N jisme N × lotSize × entry premium ≤ balance.              Charges NAHI.
//   Lots = dono mein chhota. Balance na ho (Kite na juda) to sirf risk ki seema.
// Slippage nahi jodna (user ka faisla).

export interface LotInput {
  entryPrem: number;      // entry pe premium (1 unit)
  slPrem: number;         // SL pe premium (patch end ke time pe, theta ke saath)
  lotSize: number;        // Kite instrument list se (abhi 65)
  maxLoss: number;        // range ka upar wala (jaise 30,000)
  minLoss: number;        // range ka neeche wala (jaise 20,000)
  balance: number | null; // available balance; null = pata nahi
  freezeQty: number;      // ek order mein max qty (abhi 1,800)
  perLot?: number;        // futures (0.35.0): ek lot ka margin; bina iske entry premium × lot size
  step?: number;          // sabse chhota kadam lots ka (0.43.0: NAS100 mein 0.1); bina iske poore lots
}
export interface LotResult {
  lots: number; nRisk: number; nFund: number | null; bind: 'risk' | 'paise';
  riskPerLot: number; risk: number; need: number; inRange: boolean; below: boolean;
  lotsPerOrder: number; orders: number;
}

export function suggestLots(i: LotInput): LotResult {
  const riskPerLot = (i.entryPrem - i.slPrem) * i.lotSize;
  const st = i.step ?? 1, whole = (x: number) => (st === 1 ? Math.floor(x) : Math.round(Math.floor(x / st + 1e-9) * st * 1e4) / 1e4);
  const nRisk = riskPerLot > 0 ? whole(i.maxLoss / riskPerLot) : 0;
  const cost = i.perLot ?? i.entryPrem * i.lotSize, nFund = i.balance == null ? null : whole(i.balance / cost);
  const lots = Math.max(0, nFund == null ? nRisk : Math.min(nRisk, nFund));
  const bind = nFund != null && nFund < nRisk ? 'paise' : 'risk';
  const risk = Math.round(riskPerLot * lots);
  const lotsPerOrder = Math.floor(i.freezeQty / i.lotSize);
  return {
    lots, nRisk, nFund, bind, riskPerLot, risk, need: Math.round(cost * lots),
    inRange: risk >= i.minLoss && risk <= i.maxLoss, below: risk < i.minLoss,
    lotsPerOrder, orders: lots > 0 ? Math.ceil(lots / lotsPerOrder) : 0
  };
}
