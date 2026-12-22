export const inr = (v: number) => (v < 0 ? '−₹' : '₹') + Math.abs(Math.round(v)).toLocaleString('en-IN');
export const f2 = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** +1.25 / −1.25 / 0.00 (no "+-0.00" for tiny negatives that round to zero). */
export const sgn = (v: number, d = 2) => { const r = Number(v.toFixed(d)); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }); };
export const pct = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + '%';
/** Dates in the terminal are written one way everywhere, whatever the browser's language: "22 Dec, 07:37" and "22 Dec 2026". */
export const dayTime = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export const dayYear = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
export const clockTime = (d: Date) => d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
export const TF_LIST: { tf: 1 | 5 | 15 | 60 | 240 | 'D' | 'W' | 'M'; label: string }[] = [
  { tf: 1, label: '1m' }, { tf: 5, label: '5m' }, { tf: 15, label: '15m' }, { tf: 60, label: '1h' },
  { tf: 240, label: '4h' }, { tf: 'D', label: 'D' }, { tf: 'W', label: 'W' }, { tf: 'M', label: 'M' }
];
/** Simulation speeds as multiples of real time (1x = one sim minute per real minute). */
export const SPEEDS = [1, 5, 10, 60, 300, 3600, 18000];
export const speedLabel = (s: number) => s === 1 ? '1x (real)' : s.toLocaleString('en-IN') + 'x';
/** Large amounts in the words people use: ₹5 lakh, ₹2.5 crore; below one lakh the full number. */
export const inrWords = (v: number) => { const a = Math.abs(v), s = v < 0 ? '−' : '', n = (x: number) => x.toLocaleString('en-IN', { maximumFractionDigits: x < 10 ? 2 : x < 100 ? 1 : 0 }); return a >= 9_999_500 ? `${s}₹${n(a / 1e7)} crore` : a >= 99_995 ? `${s}₹${n(a / 1e5)} lakh` : inr(v); };
