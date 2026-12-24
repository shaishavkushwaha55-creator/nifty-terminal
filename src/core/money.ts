// The money on this player's screen (0.55.0). Every account is counted in ₹ and stays so; here an amount of it becomes words: in the currency he reads, and in full
// (₹14,80,00,000) or short (₹14.8 crore). Prices are no amounts: an index level and a premium stay as the exchange has them, and so do the rules (₹20 an order). A market in $
// has a fixed rate of its own, so whoever reads in $ sees exactly the $ of that market.
export type MoneyId = 'INR' | 'USD' | 'EUR' | 'GBP' | 'JPY' | 'AED' | 'SGD' | 'AUD' | 'CAD' | 'CHF';
export interface Currency { id: MoneyId; sign: string; name: string; /** ₹ for one of it on 24 December 2026, until the rate of the day is here */ rate: number; /** places behind the point of a small amount */ dec: 0 | 2 }
export const CURRENCIES: Currency[] = [
  { id: 'INR', sign: '₹', name: 'Indian rupee', rate: 1, dec: 0 }, { id: 'USD', sign: '$', name: 'US dollar', rate: 92.74, dec: 2 }, { id: 'EUR', sign: '€', name: 'Euro', rate: 99.1, dec: 2 }, { id: 'GBP', sign: '£', name: 'British pound', rate: 118.47, dec: 2 },
  { id: 'AED', sign: 'AED ', name: 'UAE dirham', rate: 25.25, dec: 2 }, { id: 'SGD', sign: 'S$', name: 'Singapore dollar', rate: 71.3, dec: 2 }, { id: 'AUD', sign: 'A$', name: 'Australian dollar', rate: 60.25, dec: 2 }, { id: 'CAD', sign: 'C$', name: 'Canadian dollar', rate: 64.53, dec: 2 }, { id: 'CHF', sign: 'CHF ', name: 'Swiss franc', rate: 107.13, dec: 2 }, { id: 'JPY', sign: '¥', name: 'Japanese yen', rate: 0.573, dec: 0 }
];
export const currencyOf = (id: string | undefined): Currency => CURRENCIES.find(c => c.id === id) ?? CURRENCIES[0];
/** What he chose. full: large amounts with every digit. own: his own ₹ for one of a currency, in place of the rate of the day. */
export interface MoneyPrefs { cur?: MoneyId; full?: boolean; own?: Partial<Record<MoneyId, number>> }
/** The rates of a day: ₹ for one of each. */
export interface DayRates { day: string; /** when they were asked for (ms) */ at: number; r: Partial<Record<MoneyId, number>> }
export const rateOf = (id: MoneyId, p: MoneyPrefs | undefined, day: DayRates | null): number => (id === 'INR' ? 1 : p?.own?.[id] || day?.r[id] || currencyOf(id).rate);

let now = { c: CURRENCIES[0], rate: 1, full: false }, key = 'INR|1|';
/** Before anything is drawn. market: the fixed ₹ for one $ of the market on the screen, when it has one. */
export function showMoney(p: MoneyPrefs | undefined, day: DayRates | null = null, market: number | null = null): void {
  const c = currencyOf(p?.cur); now = { c, rate: c.id === 'USD' && market ? market : rateOf(c.id, p, day), full: !!p?.full }; key = `${c.id}|${now.rate}|${now.full ? 1 : ''}`;
}
/** Changes with everything that changes how an amount is written: for what is kept between two redraws. */
export const moneyKey = () => key;
export const shownMoney = () => now;
export const sign = () => now.c.sign;
/** Amounts are read in $: beside the $ of a market in $ nothing has to be said a second time. */
export const inDollars = () => now.c.id === 'USD';

const group = (v: number, d: number) => v.toLocaleString(now.c.id === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
/** ₹ → the number that is written, without its sign, and how many places it has: whole rupees; other money with cents while it is small. */
function digits(v: number, fine: boolean): string { const a = Math.abs(v) / now.rate; return group(a, now.c.id === 'INR' ? (fine ? 2 : 0) : now.c.dec && (fine || a < 999.995) ? 2 : 0); }
const minus = (v: number, words: string) => v < 0 && /[1-9]/.test(words);
/** ₹5,00,000 · −₹540 · $5,391 · $5.82. fine: also ₹ with two places (charges). plus: a gain says so. */
export function amount(v: number, o: { plus?: boolean; fine?: boolean } = {}): string { const d = digits(v, !!o.fine); return (minus(v, d) ? '−' : o.plus && v > 0 && /[1-9]/.test(d) ? '+' : '') + now.c.sign + d; }
/** The number alone: the second end of "₹20,000–30,000". */
export const bare = (v: number) => (v < 0 ? '−' : '') + digits(v, false);
/** Large amounts as people say them: ₹5 lakh, ₹2.5 crore, $1.6 million; with every digit when he wants them so. from: what counts as large (₹). */
export function amountWords(v: number, from = 0): string {
  if (now.full || Math.abs(v) < from) return amount(v); const a = Math.abs(v) / now.rate, n = (x: number) => x.toLocaleString(now.c.id === 'INR' ? 'en-IN' : 'en-US', { maximumFractionDigits: x < 10 ? 2 : x < 100 ? 1 : 0 }), s = (v < 0 ? '−' : '') + now.c.sign;
  if (now.c.id === 'INR') return a >= 9_999_500 ? `${s}${n(a / 1e7)} crore` : a >= 99_995 ? `${s}${n(a / 1e5)} lakh` : amount(v); return a >= 999_500_000 ? `${s}${n(a / 1e9)} billion` : a >= 999_500 ? `${s}${n(a / 1e6)} million` : amount(v);
}
/** 950 · 4.2k · 1.25L · 2.5Cr, or 1.25M: in the room of a small cell or on an axis. */
export function brief(v: number, plus = false): string {
  const a = Math.abs(v) / now.rate, t = (x: number, u: string) => (x >= 100 ? Math.round(x).toString() : x >= 10 ? x.toFixed(1).replace(/\.0$/, '') : x.toFixed(2).replace(/\.?0+$/, '')) + u, k = () => t(a / 1e3, 'k').replace(/(\.\d)\dk/, '$1k');
  const s = now.c.id === 'INR' ? (a >= 9_995_000 ? t(a / 1e7, 'Cr') : a >= 99_500 ? t(a / 1e5, 'L') : a >= 995 ? k() : String(Math.round(a))) : a >= 999_500_000 ? t(a / 1e9, 'B') : a >= 999_500 ? t(a / 1e6, 'M') : a >= 995 ? k() : a >= 9.95 || !now.c.dec ? String(Math.round(a)) : t(a, '') || '0'; return (minus(v, s) ? '−' : plus && v > 0 && /[1-9]/.test(s) ? '+' : '') + s;
}
/** A sentence of the server or the simulator, which count in ₹, as he reads it. An amount there is a whole number of ₹ (or lakh, crore); a price has two places and stays. */
export function moneyText(s: string): string {
  if (now.c.id === 'INR' && !now.full) return s;
  return s.replace(/([−-])?₹([−-])?(\d(?:[\d,]*\d)?)(?!\d)(\.\d+)?( lakh| crore)?(?! to [\d,]+ (?:lakh|crore))/g, (all, a: string, b: string, n: string, d: string, u: string) => { if (d && !u) return all; const v = Number(n.replace(/,/g, '') + (d ?? '')) * (u === ' crore' ? 1e7 : u === ' lakh' ? 1e5 : 1) * (a || b ? -1 : 1); return u ? amountWords(v) : amount(v); });
}

// ---------------------------------------------------------------- the rate of the day
const KEEP = 'maarg-rates', SITE = 'https://api.frankfurter.dev/v2/rates?base=INR&quotes=';
export function keptRates(): DayRates | null { try { const k = JSON.parse(localStorage.getItem(KEEP) ?? 'null') as DayRates | null; return k && k.r && typeof k.day === 'string' ? k : null; } catch { return null; } }
/** What the answer holds: ₹ for one of each currency. A number that is far from the known one is not believed. */
export function readRates(rows: unknown, at: number): DayRates | null {
  if (!Array.isArray(rows)) return null; const r: DayRates['r'] = {}; let day = ''; for (const x of rows as { date?: string; quote?: string; rate?: number }[]) { const c = CURRENCIES.find(k => k.id === x?.quote && k.id !== 'INR'), v = 1 / Number(x?.rate); if (!c || !Number.isFinite(v) || v < c.rate / 2 || v > c.rate * 2) continue; r[c.id] = Number(v.toPrecision(5)); if (/^\d{4}-\d\d-\d\d$/.test(x.date ?? '') && x.date! > day) day = x.date!; } return Object.keys(r).length && day ? { day, at, r } : null;
}
/** Reference rates of the central banks, once a day, from a free public service (frankfurter.dev). Nothing about the player is sent. null: no answer, the last known rates stay. */
export async function askRates(get: typeof fetch = fetch): Promise<DayRates | null> {
  try { const stop = new AbortController(), t = setTimeout(() => stop.abort(), 8_000), a = await get(SITE + CURRENCIES.slice(1).map(c => c.id).join(','), { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }).finally(() => clearTimeout(t)); if (!a.ok) return null; const r = readRates(await a.json(), Date.now()); if (r) try { localStorage.setItem(KEEP, JSON.stringify(r)); } catch { /* asked for again the next time */ } return r; } catch { return null; }
}
