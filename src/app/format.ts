import { USUAL, tfName, type TF } from '../chart/timeframes';
import { amount, amountWords } from '../core/money';
/** An amount of an account (it comes in ₹) as this player reads it: ₹5,00,000, or in the currency he chose (0.55.0, core/money.ts). */
export const inr = (v: number) => amount(v);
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
/** Large amounts in the words people use: ₹5 lakh, ₹2.5 crore; below one lakh the full number; with every digit when he chose that. */
export const inrWords = (v: number) => amountWords(v);
/** The sign of a closed market as part of a sentence: "opens Thu 24 Dec, 20:00 · in 0:55". */
export const opensWords = (sign: string) => sign.replace(/^(MARKET )?CLOSED · (opens )?/, 'opens ');
/** A number of lots: 0.5, 12, 36,000 (parts of a lot without the dust of binary fractions). */
export const lots1 = (n: number) => (Math.round(n * 1e4) / 1e4).toLocaleString('en-IN');
/** What is left of an expiry on its last day, in minutes: "2 h 5 min left". */
export const leftText = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return `${h ? `${h} h ` : ''}${m || !h ? `${m} min ` : ''}left`; };
