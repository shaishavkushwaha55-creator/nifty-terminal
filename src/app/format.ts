import { USUAL, tfName, type TF } from '../chart/timeframes';
export const inr = (v: number) => (v < 0 ? '−₹' : '₹') + Math.abs(Math.round(v)).toLocaleString('en-IN');
export const f2 = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** $1, $0.50, $1,234: an amount in a sentence. */
export const usdText = (v: number) => '$' + v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 });
/** $1,234.50 / −$40.00; plus: +$40.00 (a result). */
export const usd = (v: number, plus = false) => { const r = Math.round(v * 100) / 100; return (r < 0 ? '−$' : plus && r > 0 ? '+$' : '$') + Math.abs(r).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
/** +1.25 / −1.25 / 0.00 (no "+-0.00" for tiny negatives that round to zero). */
export const sgn = (v: number, d = 2) => { const r = Number(v.toFixed(d)); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }); };
export const pct = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + '%';
/** Dates in the terminal are written one way everywhere, whatever the browser's language: "22 Dec, 07:37" and "22 Dec 2026". */
export const dayTime = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export const dayYear = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
export const clockTime = (d: Date) => d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
export const TF_LIST: { tf: TF; label: string }[] = USUAL.map(tf => ({ tf, label: tfName(tf) }));
/** Simulation speeds as multiples of real time (1x = one sim minute per real minute). */
export const SPEEDS = [1, 5, 10, 60, 300, 3600, 18000];
export const speedLabel = (s: number) => s === 1 ? '1x (real)' : s.toLocaleString('en-IN') + 'x';
/** Large amounts in the words people use: ₹5 lakh, ₹2.5 crore; below one lakh the full number. */
export const inrWords = (v: number) => { const a = Math.abs(v), s = v < 0 ? '−' : '', n = (x: number) => x.toLocaleString('en-IN', { maximumFractionDigits: x < 10 ? 2 : x < 100 ? 1 : 0 }); return a >= 9_999_500 ? `${s}₹${n(a / 1e7)} crore` : a >= 99_995 ? `${s}₹${n(a / 1e5)} lakh` : inr(v); };
/** The sign of a closed market as part of a sentence: "opens Thu 24 Dec, 20:00 · in 0:55". */
export const opensWords = (sign: string) => sign.replace(/^(MARKET )?CLOSED · (opens )?/, 'opens ');
/** A number of lots: 0.5, 12, 36,000 (parts of a lot without the dust of binary fractions). */
export const lots1 = (n: number) => (Math.round(n * 1e4) / 1e4).toLocaleString('en-IN');
