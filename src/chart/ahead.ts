// The candles that are still to come (0.64.0). The time axis and the label at the cursor go on in the empty space on the right, as in TradingView: of these candles only the time is known,
// from the hours and the calendar of the market.
import type { TF } from './timeframes';

/** What a market knows of its days: their dates, the minutes of a full one, and utc(), which also makes the calendar as long as it is asked for. */
export interface Calendar { days: Date[]; DAY: number; utc(g: number): number }
export interface Place { g: number; d: number; m: number }
/** Weeks begin on a Monday, as those of the chart. */
const week = (x: Date) => Math.floor((Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86_400_000 + 3) / 7), month = (x: Date) => x.getFullYear() * 12 + x.getMonth();
/** Where the candle after this one begins. len: the minutes of a day. null: the calendar does not reach so far. */
export function nextCandle(f: Calendar, p: { d: number; m: number }, tf: TF, len: (d: number) => number): Place | null {
  const day = (d: number): Date | undefined => { if (!f.days[d]) f.utc(d * f.DAY); return f.days[d]; }; let d = p.d, m = 0;
  if (typeof tf === 'number') { m = (Math.floor(p.m / tf) + 1) * tf; if (m >= len(d)) { d++; m = 0; } }
  else if (tf === 'D') d++;
  else { const of = tf === 'W' ? week : month, a = day(p.d); if (!a) return null; const now = of(a); let x: Date | undefined; do x = day(++d); while (x && of(x) === now); }
  return day(d) ? { g: d * f.DAY + m, d, m } : null;
}
