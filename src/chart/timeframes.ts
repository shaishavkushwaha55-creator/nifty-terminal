// Timeframes (0.32.0): any number of minutes, and D, W, M. The toolbar shows the user's own list.
export type TF = number | 'D' | 'W' | 'M';
/** On the toolbar until the user changes it. These eight are also the steps of "show on timeframes": a drawing for 1m shows on 2m and 3m too. */
export const USUAL: TF[] = [1, 5, 15, 60, 240, 'D', 'W', 'M'];
/** What the list offers (75 and 125 minutes cut a session of 375 into five and three equal candles). */
export const OFFERED: TF[] = [1, 2, 3, 5, 10, 15, 30, 45, 60, 75, 120, 125, 180, 240, 'D', 'W', 'M'];
export const MAX_MIN = 374;                                    // a session has 375 minutes: that is D
/** The market on the screen (0.43.0): the minutes of a full session, those of a day that ends early, and its price step. The chart shows one market at a time. */
export const SESSION = { day: 375, len: (_day: number): number => 375, step: 0.05 };
export function setSession(day = 375, len: (day: number) => number = () => day, step = 0.05) { SESSION.day = day; SESSION.len = len; SESSION.step = step; }
export const okTf = (x: unknown): x is TF => x === 'D' || x === 'W' || x === 'M' || (typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= MAX_MIN);
export const tfName = (tf: TF | string): string => { const n = Number(tf); return Number.isFinite(n) && n > 0 ? (n % 60 === 0 ? n / 60 + 'h' : n + 'm') : String(tf); };
/** How long a candle is, in minutes of trading. */
export const tfMinutes = (tf: TF) => (tf === 'D' ? SESSION.day : tf === 'W' ? SESSION.day * 5 : tf === 'M' ? SESSION.day * 21 : tf);
/** The one of the eight that a timeframe belongs to: 3m → 1m, 30m → 15m, 75m → 1h. */
export const tfClass = (tf: TF): TF => (typeof tf !== 'number' ? tf : (USUAL.filter(x => typeof x === 'number' && x <= tf).pop() ?? 1));
/** What one of the eight covers, in words. */
export const CLASS_SPAN: Record<string, string> = { 1: '1m to 4m', 5: '5m to 14m', 15: '15m to 59m', 60: '1h to 3h', 240: '4h and more, below D', D: 'D', W: 'W', M: 'M' };
export const sortTfs = (l: TF[]) => [...new Set(l)].filter(okTf).sort((a, b) => tfMinutes(a) - tfMinutes(b));
/** The user's list; an empty or broken one is the usual list. */
export const toolbarTfs = (l: unknown): TF[] => { const x = Array.isArray(l) ? sortTfs(l as TF[]) : []; return x.length ? x : USUAL; };
/** A typed timeframe (TradingView's "type an interval"): minutes ("3", "75"), hours ("1h", "4H"), "D", "W", "M". */
export function parseInterval(text: string): TF | null {
  const t = text.trim().toUpperCase(), letter = /^1?([DWM])$/.exec(t); if (letter) return letter[1] as TF;
  const h = /^(\d*)H$/.exec(t), n = h ? Number(h[1] || 1) * 60 : /^\d+$/.test(t) ? Number(t) : NaN; return okTf(n) ? n : null;
}
