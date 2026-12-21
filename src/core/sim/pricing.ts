// The option model, as plain functions (0.21.1). The terminal's market (market.ts) and the gatekeeper's Multiplayer
// fills use this same code, so a Multiplayer order fills at the price the chain shows. Moved here unchanged from
// market.ts; the Sim market's numbers are exactly as before (tests: engine parity, paper trading).
export const DAY = 375;
/** Trading minutes that one night (or weekend) before expiry counts as: 0.18 of a 375-minute day (0.19.1). */
export const NIGHT_MIN = 67;

export interface OptQuote { mid: number; ltp: number; bid: number; ask: number; iv?: number; delta?: number; gamma?: number; theta?: number; vega?: number; T?: number; expired?: boolean }

function N(x: number) { const t = 1 / (1 + 0.2316419 * Math.abs(x)), dd = 0.3989423 * Math.exp(-x * x / 2); const p = dd * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; }
export function bsFull(Sp: number, K: number, T: number, iv: number, type: 'CE' | 'PE') {
  if (T <= 0) { const intr = type === 'CE' ? Math.max(0, Sp - K) : Math.max(0, K - Sp); return { p: intr, d: type === 'CE' ? (Sp > K ? 1 : 0) : (Sp < K ? -1 : 0), g: 0, th: 0, vega: 0 }; }
  const v = iv * Math.sqrt(T), d1 = (Math.log(Sp / K) + iv * iv * T / 2) / v, d2 = d1 - v, nd = Math.exp(-d1 * d1 / 2) / 2.5066283;
  const c = Sp * N(d1) - K * N(d2), p = c - Sp + K;
  return { p: Math.max(0, type === 'CE' ? c : p), d: type === 'CE' ? N(d1) : N(d1) - 1, g: nd / (Sp * v), th: -Sp * nd * iv / (2 * Math.sqrt(T)) / 252, vega: Sp * nd * Math.sqrt(T) / 100 };
}
/** Trading minutes left to the end of expiry day `expD`, now being minute m of day d. */
export const minsLeftAt = (expD: number, d: number, m: number) => (expD - d) * DAY + (DAY - 1 - m);
// Time to expiry (0.19.1): trading minutes left plus, for every night or weekend still ahead, the share of a day's
// movement that the sim's own gaps carry (measured on 5 years + 12 sessions: 0.18 of a day a night, 0.19 a weekend).
export function timeToExpiry(expD: number, d: number, m: number) { const left = minsLeftAt(expD, d, m); return left <= 0 ? 0 : (left + Math.max(0, expD - d) * NIGHT_MIN) / (DAY * 252); }

/** Minute k's 40-minute realised volatility as an IV (c: closes, dd: day of each minute; minutes ≤ k). */
export function ivAtMinute(k: number, c: (j: number) => number, dd: (j: number) => number) {
  let sd = 0.0085 / Math.sqrt(DAY);
  if (k > 40) { const r: number[] = []; for (let j = k - 39; j <= k; j++) if (dd(j) === dd(j - 1)) r.push(Math.log(c(j) / c(j - 1))); if (r.length > 10) { const mu = r.reduce((a, b) => a + b, 0) / r.length; sd = Math.sqrt(r.reduce((a, b) => a + (b - mu) ** 2, 0) / r.length); } }
  return Math.min(0.6, Math.max(0.09, sd * Math.sqrt(DAY * 252) * 0.72 + 0.02));
}
/** ATM IV at minute i (0.15.1): a fixed average, 0.9 per minute over the last 60 minutes, of each minute's value. */
export function ivAtmAt(i: number, ivAt: (k: number) => number) {
  let num = 0, den = 0, w = 1;
  for (let k = i; k >= 0 && k > i - 60; k--, w *= 0.9) { num += w * ivAt(k); den += w; }
  return num / den;
}
/** IV for a strike: ATM IV with the sim's term structure and skew. */
export function skewIv(atm: number, K: number, Sp: number, expD: number, d: number, m: number) {
  const k = Math.log(K / Sp), td = Math.max(0.3, minsLeftAt(expD, d, m) / DAY);
  return Math.max(0.05, atm * (1 + 0.1 * Math.exp(-td / 2)) - 0.6 * k + 4 * k * k);
}
export const r05 = (x: number) => Math.round(x * 20) / 20;
/** An option's quote: mid (rounded to 0.05), a 0.4% spread, the Greeks; theta per day = a session and the night after it. */
export function optionQuote(type: 'CE' | 'PE', K: number, expD: number, Sp: number, d: number, m: number, atm: number): OptQuote {
  const t = timeToExpiry(expD, d, m), vol = skewIv(atm, K, Sp, expD, d, m), g = bsFull(Sp, K, t, vol, type);
  const mid = Math.max(0.05, r05(g.p)), sp = Math.max(0.05, r05(mid * 0.004));
  const perDay = expD > d ? (DAY + NIGHT_MIN) / DAY : 1;
  return { mid, ltp: mid, bid: Math.max(0.05, r05(mid - sp / 2)), ask: r05(mid + sp / 2), iv: vol, delta: g.d, gamma: g.g, theta: g.th * perDay, vega: g.vega, T: t, expired: t <= 0 };
}

/** The expiries listed from day d, minute m: the next 4 weeklies (Tuesday, or Monday when Tuesday is a holiday) and
 *  the next 2 monthlies (the month's last one). date(i): the date of day i; isTD: a trading day. */
export function expiryDays(d: number, m: number, date: (i: number) => Date, isTD: (x: Date) => boolean) {
  const out: { d: number; monthly: boolean }[] = [];
  const tues: number[] = []; for (let i = d; i < d + 75; i++) { const x = date(i); if (x.getDay() === 2 || (x.getDay() === 1 && !isTD(new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1)))) { if (i > d || m < DAY - 1) tues.push(i); } }
  const lastTue = (i: number) => { const x = date(i); return !tues.some(t => t > i && date(t).getMonth() === x.getMonth()); };
  tues.slice(0, 4).forEach(i => out.push({ d: i, monthly: lastTue(i) }));
  let months = 0; for (const i of tues) { if (lastTue(i) && !out.some(e => e.d === i)) { out.push({ d: i, monthly: true }); } if (lastTue(i) && ++months >= 2) break; }
  out.sort((a, b) => a.d - b.d);
  return out;
}
