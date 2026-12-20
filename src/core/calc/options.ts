// Option ka price aur Greeks: Black-Scholes (European, dividend nahi).
// T saal mein, calendar din / 365. r = risk-free rate. Sab "1 unit" ke liye.
// Note: Phase 6 mein Black-76 (forward pe, put-call parity se) aur chain se IV aayega.

const erf = (x: number) => {
  const sn = x < 0 ? -1 : 1; x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  return sn * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x));
};
export const normCdf = (x: number) => 0.5 * (1 + erf(x / Math.SQRT2));
const normPdf = (x: number) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);

export type OptType = 'CE' | 'PE';
export interface OptInput { type: OptType; spot: number; strike: number; days: number; iv: number; rate: number }

/** Option premium (1 unit). days = expiry tak calendar din. */
export function optionPrice(o: OptInput): number {
  const T = o.days / 365, sq = o.iv * Math.sqrt(T);
  const d1 = (Math.log(o.spot / o.strike) + (o.rate + o.iv * o.iv / 2) * T) / sq, d2 = d1 - sq;
  return o.type === 'CE'
    ? o.spot * normCdf(d1) - o.strike * Math.exp(-o.rate * T) * normCdf(d2)
    : o.strike * Math.exp(-o.rate * T) * normCdf(-d2) - o.spot * normCdf(-d1);
}

export interface Greeks { delta: number; gamma: number; vega: number; thetaPerDay: number; iv: number }

/** Greeks (1 unit). vega = 1% IV badalne pe ₹. thetaPerDay = 1 calendar din baad premium ka farak. */
export function greeks(o: OptInput): Greeks {
  const T = o.days / 365, sq = o.iv * Math.sqrt(T);
  const d1 = (Math.log(o.spot / o.strike) + (o.rate + o.iv * o.iv / 2) * T) / sq;
  const pdf = normPdf(d1);
  return {
    delta: o.type === 'CE' ? normCdf(d1) : normCdf(d1) - 1,
    gamma: pdf / (o.spot * sq),
    vega: o.spot * pdf * Math.sqrt(T) / 100,
    thetaPerDay: optionPrice({ ...o, days: o.days - 1 }) - optionPrice(o),
    iv: o.iv
  };
}
