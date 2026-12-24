// Indicators (0.32.0): what they are, their settings, and their numbers. Pure logic: the chart draws them (Chart.ts), the windows are
// in src/app/Indicators.tsx. Every value uses only candles up to its own candle, so a Bar Replay never sees the future.
//
// A formula fills column values at candle i from the candles up to i and its own columns at i−1. So the last, still forming candle can be
// worked out again on every tick, and closed candles are worked out once (IndCache).
import type { FeedBar } from './Chart';
import type { LineKind } from './look';
import { tfClass, type TF } from './timeframes';

export type IndKind = 'ma' | 'bb' | 'vwapb' | 'st' | 'levels' | 'cpr' | 'vpvr' | 'rsi' | 'macd' | 'stoch' | 'atr' | 'adx';
export type Val = number | string | boolean;
export type Params = Record<string, Val>;
export interface LineStyle { c?: string; w?: number; l?: LineKind; off?: boolean }
/** One indicator on the chart. tfs: the timeframes it shows on (none = all). h: height of its own pane, as a share of the chart. */
export interface Indicator { id: string; kind: IndKind; p: Params; s?: Record<string, LineStyle>; hidden?: boolean; tfs?: string[] | null; h?: number }
export interface IndInput { k: string; label: string; type: 'num' | 'sel' | 'chk'; def: Val; min?: number; max?: number; step?: number; list?: [string, string][]; hint?: string }
export interface IndLine { k: string; label: string; c: string; w: number; l?: LineKind; /** the column it draws */ col?: number; off?: boolean; as?: 'line' | 'hist' | 'area' }
export interface IndDef {
  name: string; full: string; hint: string; group: string;
  /** drawn in its own pane under the candles */
  lower?: boolean; /** needs minutes: nothing on daily and higher candles */ intraday?: boolean;
  inputs: IndInput[]; lines: IndLine[]; cols: number;
  /** worked out on 1-minute candles, whatever the chart shows */ on1m?: boolean;
  calc?: (L: Float64Array[], i: number, B: FeedBar[], p: Params, first: number) => void;
  title(p: Params): string;
  /** a fixed range of its pane, and the level lines in it (names of number inputs) */
  range?: [number, number]; levels?: string[];
}

const SOURCES: [string, string][] = [['close', 'Close'], ['open', 'Open'], ['high', 'High'], ['low', 'Low'], ['hl2', '(H + L) / 2'], ['hlc3', '(H + L + C) / 3'], ['ohlc4', '(O + H + L + C) / 4']];
export function sourceOf(b: FeedBar, s: Val): number { return s === 'open' ? b.o : s === 'high' ? b.h : s === 'low' ? b.l : s === 'hl2' ? (b.h + b.l) / 2 : s === 'hlc3' ? (b.h + b.l + b.c) / 3 : s === 'ohlc4' ? (b.o + b.h + b.l + b.c) / 4 : b.c; }
const src: IndInput = { k: 'src', label: 'Source', type: 'sel', def: 'close', list: SOURCES };
const len = (def: number, label = 'Length', k = 'len', max = 500): IndInput => ({ k, label, type: 'num', def, min: 1, max });
/** Wilder's average (RMA): the plain average of the first n values, then (before × (n − 1) + x) / n. A[i] holds the sum while k < n. */
function rma(A: Float64Array, i: number, x: number, k: number, n: number) { const a = i ? A[i - 1] : 0; A[i] = k < n ? (k === 1 ? 0 : a) + x : k === n ? ((n === 1 ? 0 : a) + x) / n : (a * (n - 1) + x) / n; return k >= n ? A[i] : NaN; }
const trueRange = (B: FeedBar[], i: number) => (i ? Math.max(B[i].h - B[i].l, Math.abs(B[i].h - B[i - 1].c), Math.abs(B[i].l - B[i - 1].c)) : B[i].h - B[i].l);
const MA_NAME: Record<string, string> = { ema: 'EMA', sma: 'SMA', wma: 'WMA', rma: 'RMA', vwma: 'VWMA' };

export const INDS: Record<IndKind, IndDef> = {
  ma: {
    name: 'Moving average', full: 'Moving average', hint: 'EMA, SMA, WMA, RMA or volume-weighted, of any length', group: 'Trend', cols: 2,
    inputs: [{ k: 'type', label: 'Type', type: 'sel', def: 'ema', list: [['ema', 'EMA: exponential'], ['sma', 'SMA: simple'], ['wma', 'WMA: weighted'], ['rma', 'RMA: Wilder'], ['vwma', 'VWMA: by volume']] }, len(20), src],
    lines: [{ k: 'ma', label: 'Line', c: '#2962ff', w: 1.5, col: 0 }], title: p => `${MA_NAME[String(p.type)] ?? 'MA'} ${p.len}${p.src === 'close' ? '' : ' ' + p.src}`,
    calc(L, i, B, p, first) {
      const n = Number(p.len), x = sourceOf(B[i], p.src), V = L[0], A = L[1], t = p.type;
      if (t === 'sma') { if (i > first) A[i] = A[i - 1] + x - (i >= n ? sourceOf(B[i - n], p.src) : 0); else { let s = 0; for (let k = Math.max(0, i - n + 1); k <= i; k++) s += sourceOf(B[k], p.src); A[i] = s; } V[i] = i >= n - 1 ? A[i] / n : NaN; }
      else if (t === 'rma') V[i] = rma(A, i, x, i + 1, n);
      else if (t === 'wma' || t === 'vwma') { if (i < n - 1) { V[i] = NaN; return; } let s = 0, w = 0, e = 0; for (let k = 0; k < n; k++) { const b = B[i - k], q = t === 'wma' ? n - k : b.v, y = sourceOf(b, p.src); s += y * q; w += q; e += y; } V[i] = w ? s / w : e / n; }
      else { A[i] = i ? A[i - 1] + 2 / (n + 1) * (x - A[i - 1]) : x; V[i] = i >= n - 1 ? A[i] : NaN; }
    }
  },
  bb: {
    name: 'Bollinger Bands', full: 'Bollinger Bands', hint: 'An average with bands at a number of standard deviations', group: 'Volatility', cols: 3,
    inputs: [len(20), { k: 'mult', label: 'Standard deviations', type: 'num', def: 2, min: 0.1, max: 10, step: 0.1 }, src],
    lines: [{ k: 'mid', label: 'Middle', c: '#ff6d00', w: 1, col: 0 }, { k: 'up', label: 'Upper', c: '#2962ff', w: 1, col: 1 }, { k: 'dn', label: 'Lower', c: '#2962ff', w: 1, col: 2 }, { k: 'fill', label: 'Fill', c: '#2196f3', w: 0, as: 'area' }],
    title: p => `BB ${p.len} ${p.mult}`,
    calc(L, i, B, p) {
      const n = Number(p.len); if (i < n - 1) { L[0][i] = L[1][i] = L[2][i] = NaN; return; }
      let s = 0, q = 0; const o = B[i].c; for (let k = 0; k < n; k++) { const x = sourceOf(B[i - k], p.src) - o; s += x; q += x * x; }
      const m = s / n, sd = Math.sqrt(Math.max(0, q / n - m * m)) * Number(p.mult); L[0][i] = o + m; L[1][i] = o + m + sd; L[2][i] = o + m - sd;
    }
  },
  vwapb: {
    name: 'VWAP with bands', full: 'VWAP with standard deviation bands', hint: 'Session VWAP and bands at 1, 2 and 3 standard deviations, from 1-minute candles', group: 'Volume', cols: 6, on1m: true, intraday: true,
    inputs: [{ k: 'b1', label: 'Band 1', type: 'num', def: 1, min: 0, max: 10, step: 0.1 }, { k: 'b2', label: 'Band 2', type: 'num', def: 2, min: 0, max: 10, step: 0.1 }, { k: 'b3', label: 'Band 3 (0 = off)', type: 'num', def: 0, min: 0, max: 10, step: 0.1 }],
    lines: [{ k: 'v', label: 'VWAP', c: '#2962ff', w: 1.5, col: 0 }, { k: 's1', label: 'Band 1', c: '#4caf50', w: 1 }, { k: 's2', label: 'Band 2', c: '#808000', w: 1 }, { k: 's3', label: 'Band 3', c: '#00897b', w: 1 }],
    title: p => `VWAP ±${[p.b1, p.b2, p.b3].filter(Boolean).join(' ±') || 0}`,
    calc(L, i, B) {                                                          // 0 VWAP, 1 deviation, 2 price × volume, 3 volume, 4 price² × volume, 5 the day's first price (keeps the squares small)
      const b = B[i], t = (b.h + b.l + b.c) / 3, day = i === 0 || B[i - 1].d !== b.d, q = Math.max(1e-9, b.v), o = L[5][i] = day ? t : L[5][i - 1], x = t - o;
      const pv = L[2][i] = (day ? 0 : L[2][i - 1]) + x * q, v = L[3][i] = (day ? 0 : L[3][i - 1]) + q, p2 = L[4][i] = (day ? 0 : L[4][i - 1]) + x * x * q; L[0][i] = o + pv / v; L[1][i] = Math.sqrt(Math.max(0, p2 / v - (pv / v) ** 2));
    }
  },
  st: {
    name: 'Supertrend', full: 'Supertrend', hint: 'A trailing line from ATR that changes sides when a candle closes through it', group: 'Trend', cols: 6,
    inputs: [len(10, 'ATR length'), { k: 'mult', label: 'Factor', type: 'num', def: 3, min: 0.1, max: 20, step: 0.1 }],
    lines: [{ k: 'up', label: 'Up trend', c: '#4caf50', w: 1.5, col: 0 }, { k: 'dn', label: 'Down trend', c: '#ff5252', w: 1.5, col: 1 }], title: p => `Supertrend ${p.len} ${p.mult}`,
    calc(L, i, B, p) {                                                       // 0 line in an up trend, 1 line in a down trend, 2 ATR (state), 3 upper, 4 lower, 5 direction (1 up)
      const n = Number(p.len), b = B[i], atr = rma(L[2], i, trueRange(B, i), i + 1, n); L[0][i] = L[1][i] = NaN;
      if (!(atr === atr)) { L[3][i] = Infinity; L[4][i] = -Infinity; L[5][i] = 0; return; }
      const m = (b.h + b.l) / 2, d = atr * Number(p.mult), c1 = i ? B[i - 1].c : b.c, u1 = i ? L[3][i - 1] : Infinity, l1 = i ? L[4][i - 1] : -Infinity;
      const u = L[3][i] = m + d < u1 || c1 > u1 ? m + d : u1, l = L[4][i] = m - d > l1 || c1 < l1 ? m - d : l1, was = i ? L[5][i - 1] : 0;
      const up = was === 1 ? b.c >= l : was === -1 ? b.c > u : false; L[5][i] = up ? 1 : -1; if (up) L[0][i] = l; else L[1][i] = u;
    }
  },
  levels: {
    name: 'Day, week and month levels', full: 'Previous day, week and month levels', hint: 'High, low and close of the day before, week and month levels, today’s open, opening range', group: 'Levels', cols: 0, intraday: true,
    inputs: [{ k: 'day', label: 'Previous day high and low', type: 'chk', def: true }, { k: 'dc', label: 'Previous day close', type: 'chk', def: true }, { k: 'open', label: 'Open of the day', type: 'chk', def: false }, { k: 'week', label: 'Previous week high and low', type: 'chk', def: false }, { k: 'month', label: 'Previous month high and low', type: 'chk', def: false },
      { k: 'or', label: 'Opening range', type: 'sel', def: '0', list: [['0', 'Off'], ['5', 'First 5 minutes'], ['15', 'First 15 minutes'], ['30', 'First 30 minutes'], ['60', 'First hour']] }, { k: 'past', label: 'Also on past days', type: 'chk', def: true }, { k: 'names', label: 'Names at the lines', type: 'chk', def: true }],
    lines: [{ k: 'day', label: 'Previous day', c: '#2962ff', w: 1 }, { k: 'dc', label: 'Previous close', c: '#787b86', w: 1, l: 'dashed' }, { k: 'open', label: 'Open', c: '#ff9800', w: 1, l: 'dotted' }, { k: 'week', label: 'Previous week', c: '#9c27b0', w: 1 }, { k: 'month', label: 'Previous month', c: '#e91e63', w: 1 }, { k: 'or', label: 'Opening range', c: '#00bcd4', w: 1 }],
    title: () => 'Levels'
  },
  cpr: {
    name: 'CPR and pivots', full: 'Central pivot range and pivot points', hint: 'Pivot, top and bottom of the central range, and classic R1 to R3, S1 to S3', group: 'Levels', cols: 0, intraday: true,
    inputs: [{ k: 'of', label: 'Made from the previous', type: 'sel', def: 'D', list: [['D', 'Day'], ['W', 'Week'], ['M', 'Month']] }, { k: 'rs', label: 'Resistance and support', type: 'sel', def: '1', list: [['0', 'Off'], ['1', 'R1 and S1'], ['2', 'R1, R2, S1, S2'], ['3', 'R1 to R3, S1 to S3']] }, { k: 'past', label: 'Also on past days', type: 'chk', def: true }, { k: 'names', label: 'Names at the lines', type: 'chk', def: true }],
    lines: [{ k: 'p', label: 'Pivot', c: '#ff9800', w: 1.5 }, { k: 'c', label: 'Top and bottom of the range', c: '#2962ff', w: 1 }, { k: 'r', label: 'Resistance', c: '#ef5350', w: 1 }, { k: 's', label: 'Support', c: '#26a69a', w: 1 }], title: p => `CPR ${p.of === 'W' ? 'weekly' : p.of === 'M' ? 'monthly' : 'daily'}`
  },
  vpvr: {
    name: 'Volume profile, visible range', full: 'Visible range volume profile', hint: 'Volume at each price of the candles on the screen, with POC and value area', group: 'Volume', cols: 0,
    inputs: [{ k: 'rows', label: 'Rows', type: 'num', def: 48, min: 6, max: 300 }, { k: 'width', label: 'Width (% of the chart)', type: 'num', def: 25, min: 5, max: 80 }, { k: 'va', label: 'Value area (%)', type: 'num', def: 70, min: 10, max: 100 }, { k: 'side', label: 'Side', type: 'sel', def: 'right', list: [['right', 'Right'], ['left', 'Left']] }, { k: 'split', label: 'Bought and sold in two colours', type: 'chk', def: true }],
    lines: [{ k: 'up', label: 'Bought', c: '#26c6da', w: 0, as: 'area' }, { k: 'dn', label: 'Sold', c: '#ec407a', w: 0, as: 'area' }, { k: 'poc', label: 'POC: most volume', c: '#ffb74d', w: 1.5 }, { k: 'val', label: 'Value area edges', c: '#90a4ae', w: 1, l: 'dashed', off: true }], title: p => `VPVR ${p.rows}`
  },
  rsi: {
    name: 'RSI', full: 'Relative strength index', hint: 'Speed of gains against losses, 0 to 100 (Wilder)', group: 'Momentum', lower: true, cols: 5, range: [0, 100], levels: ['hi', 'mid', 'lo'],
    inputs: [len(14), src, { k: 'ma', label: 'Average of the RSI', type: 'num', def: 14, min: 0, max: 200, hint: '0 = off' }, { k: 'hi', label: 'Upper level', type: 'num', def: 70, min: 1, max: 99 }, { k: 'mid', label: 'Middle level', type: 'num', def: 50, min: 1, max: 99 }, { k: 'lo', label: 'Lower level', type: 'num', def: 30, min: 1, max: 99 }],
    lines: [{ k: 'rsi', label: 'RSI', c: '#7e57c2', w: 1.5, col: 0 }, { k: 'avg', label: 'Average', c: '#ffb300', w: 1, col: 3 }, { k: 'fill', label: 'Between the levels', c: '#7e57c2', w: 0, as: 'area' }], title: p => `RSI ${p.len}`,
    calc(L, i, B, p) {                                                       // 0 RSI, 1 gains, 2 losses, 3 its average, 4 sum of the average
      const n = Number(p.len), m = Number(p.ma), ch = i ? sourceOf(B[i], p.src) - sourceOf(B[i - 1], p.src) : 0; if (!i) { L[1][0] = L[2][0] = L[4][0] = 0; L[0][0] = L[3][0] = NaN; return; }
      const u = rma(L[1], i, Math.max(0, ch), i, n), d = rma(L[2], i, Math.max(0, -ch), i, n), r = L[0][i] = i < n ? NaN : d === 0 ? 100 : u === 0 ? 0 : 100 - 100 / (1 + u / d);
      if (i < n || !m) { L[4][i] = 0; L[3][i] = NaN; return; }
      L[4][i] = L[4][i - 1] + r - (i - n >= m ? L[0][i - m] : 0); L[3][i] = i - n >= m - 1 ? L[4][i] / m : NaN;
    }
  },
  macd: {
    name: 'MACD', full: 'Moving average convergence divergence', hint: 'Fast EMA minus slow EMA, its signal line and the difference', group: 'Momentum', lower: true, cols: 5,
    inputs: [len(12, 'Fast length', 'fast'), len(26, 'Slow length', 'slow'), len(9, 'Signal length', 'sig', 100), src],
    lines: [{ k: 'hist', label: 'Histogram', c: '#26a69a', w: 0, col: 2, as: 'hist' }, { k: 'hdn', label: 'Histogram below zero', c: '#ef5350', w: 0, as: 'hist' }, { k: 'macd', label: 'MACD', c: '#2962ff', w: 1.5, col: 0 }, { k: 'sig', label: 'Signal', c: '#ff6d00', w: 1.5, col: 1 }], title: p => `MACD ${p.fast} ${p.slow} ${p.sig}`,
    calc(L, i, B, p) {                                                       // 0 MACD, 1 signal, 2 histogram, 3 fast EMA, 4 slow EMA
      const x = sourceOf(B[i], p.src), ema = (A: Float64Array, n: number) => (A[i] = i ? A[i - 1] + 2 / (n + 1) * (x - A[i - 1]) : x), f = ema(L[3], Number(p.fast)), s = ema(L[4], Number(p.slow)), from = Math.max(Number(p.fast), Number(p.slow)) - 1;
      if (i < from) { L[0][i] = L[1][i] = L[2][i] = NaN; return; }
      const m = L[0][i] = f - s, g = L[1][i] = i === from ? m : L[1][i - 1] + 2 / (Number(p.sig) + 1) * (m - L[1][i - 1]); L[2][i] = m - g;
    }
  },
  stoch: {
    name: 'Stochastic', full: 'Stochastic oscillator', hint: 'Where the close stands in the range of the last candles, 0 to 100', group: 'Momentum', lower: true, cols: 3, range: [0, 100], levels: ['hi', 'lo'],
    inputs: [len(14, '%K length'), len(3, '%K smoothing', 'sm', 50), len(3, '%D length', 'd', 50), { k: 'hi', label: 'Upper level', type: 'num', def: 80, min: 1, max: 99 }, { k: 'lo', label: 'Lower level', type: 'num', def: 20, min: 1, max: 99 }],
    lines: [{ k: 'k', label: '%K', c: '#2962ff', w: 1.5, col: 0 }, { k: 'd', label: '%D', c: '#ff6d00', w: 1, col: 1 }, { k: 'fill', label: 'Between the levels', c: '#2196f3', w: 0, as: 'area' }], title: p => `Stoch ${p.len} ${p.sm} ${p.d}`,
    calc(L, i, B, p) {                                                       // 0 %K, 1 %D, 2 %K before smoothing
      const n = Number(p.len), s = Number(p.sm), d = Number(p.d); if (i < n - 1) { L[0][i] = L[1][i] = L[2][i] = NaN; return; }
      let h = -Infinity, l = Infinity; for (let k = 0; k < n; k++) { const b = B[i - k]; if (b.h > h) h = b.h; if (b.l < l) l = b.l; }
      L[2][i] = h > l ? (B[i].c - l) / (h - l) * 100 : 50; const avg = (A: Float64Array, m: number, from: number) => { if (i < from + m - 1) return NaN; let x = 0; for (let k = 0; k < m; k++) x += A[i - k]; return x / m; };
      L[0][i] = avg(L[2], s, n - 1); L[1][i] = avg(L[0], d, n - 1 + s - 1);
    }
  },
  atr: {
    name: 'ATR', full: 'Average true range', hint: 'How many points a candle moves on average (Wilder)', group: 'Volatility', lower: true, cols: 2,
    inputs: [len(14)], lines: [{ k: 'atr', label: 'ATR', c: '#b71c1c', w: 1.5, col: 0 }], title: p => `ATR ${p.len}`,
    calc(L, i, B, p) { L[0][i] = rma(L[1], i, trueRange(B, i), i + 1, Number(p.len)); }
  },
  adx: {
    name: 'ADX and DI', full: 'Average directional index', hint: 'Strength of a trend, with +DI and −DI (Wilder)', group: 'Trend', lower: true, cols: 7, levels: ['lv'],
    inputs: [len(14, 'DI length'), len(14, 'ADX smoothing', 'sm', 100), { k: 'lv', label: 'Level', type: 'num', def: 25, min: 1, max: 99 }],
    lines: [{ k: 'adx', label: 'ADX', c: '#ff5252', w: 1.5, col: 0 }, { k: 'p', label: '+DI', c: '#2962ff', w: 1, col: 1 }, { k: 'm', label: '−DI', c: '#ff6d00', w: 1, col: 2 }], title: p => `ADX ${p.len} ${p.sm}`,
    calc(L, i, B, p) {                                                       // 0 ADX, 1 +DI, 2 −DI, 3 range, 4 +DM, 5 −DM, 6 ADX (state)
      const n = Number(p.len), s = Number(p.sm); if (!i) { for (const A of L) A[0] = 0; L[0][0] = L[1][0] = L[2][0] = NaN; return; }
      const b = B[i], a = B[i - 1], u = b.h - a.h, d = a.l - b.l, tr = rma(L[3], i, trueRange(B, i), i, n), pm = rma(L[4], i, u > d && u > 0 ? u : 0, i, n), mm = rma(L[5], i, d > u && d > 0 ? d : 0, i, n);
      if (i < n) { L[0][i] = L[1][i] = L[2][i] = NaN; L[6][i] = 0; return; }
      const x = L[1][i] = tr ? pm / tr * 100 : 0, y = L[2][i] = tr ? mm / tr * 100 : 0; L[0][i] = rma(L[6], i, x + y ? Math.abs(x - y) / (x + y) * 100 : 0, i - n + 1, s);
    }
  }
};

/** What the window offers. One entry can be a ready form of an indicator (EMA is a moving average). */
export const CATALOG: { id: string; kind: IndKind; name: string; hint: string; group: string; p?: Params; words?: string }[] = [
  { id: 'ema', kind: 'ma', name: 'EMA: exponential moving average', hint: 'Follows the price closely', group: 'Trend', p: { type: 'ema' }, words: 'moving average ma' },
  { id: 'sma', kind: 'ma', name: 'SMA: simple moving average', hint: 'Plain average of the last closes', group: 'Trend', p: { type: 'sma' }, words: 'moving average ma' },
  { id: 'wma', kind: 'ma', name: 'WMA: weighted moving average', hint: 'Newer candles count more', group: 'Trend', p: { type: 'wma' }, words: 'moving average ma vwma rma' },
  ...(['st', 'adx', 'levels', 'cpr', 'vwapb', 'vpvr', 'rsi', 'macd', 'stoch', 'bb', 'atr'] as IndKind[]).map(k => ({ id: k as string, kind: k, name: INDS[k].name === INDS[k].full || k === 'levels' || k === 'cpr' || k === 'vpvr' || k === 'vwapb' ? INDS[k].name : `${INDS[k].name}: ${INDS[k].full.toLowerCase()}`, hint: INDS[k].hint, group: INDS[k].group,
    words: ({ levels: 'pdh pdl previous high low opening range orb', cpr: 'pivot support resistance central', vpvr: 'poc value area', vwapb: 'standard deviation', bb: 'bollinger', st: 'super trend' } as Record<string, string>)[k] }))
];
export const IND_GROUPS = ['Trend', 'Levels', 'Volume', 'Momentum', 'Volatility'];

const MA_COLORS = ['#2962ff', '#ff9800', '#e91e63', '#00bcd4', '#9c27b0', '#4caf50', '#ff5252', '#795548'], MA_LENGTHS = [20, 50, 200, 9, 100, 13, 21];
export const defaultParams = (k: IndKind): Params => Object.fromEntries(INDS[k].inputs.map(i => [i.k, i.def]));
/** Saved settings with every missing or impossible value replaced by the default (a file from an older or newer version). */
export function paramsOf(ind: Pick<Indicator, 'kind' | 'p'>): Params {
  return Object.fromEntries(INDS[ind.kind].inputs.map(i => { const v = ind.p?.[i.k]; const ok = i.type === 'chk' ? typeof v === 'boolean' : i.type === 'sel' ? i.list!.some(x => x[0] === v) : typeof v === 'number' && Number.isFinite(v) && v >= (i.min ?? -Infinity) && v <= (i.max ?? Infinity); return [i.k, ok ? v as Val : i.def]; }));
}
export const styleOf = (ind: Pick<Indicator, 'kind' | 's'>, k: string): Required<LineStyle> => { const d = INDS[ind.kind].lines.find(l => l.k === k)!, s = ind.s?.[k]; return { c: s?.c ?? d.c, w: s?.w ?? d.w, l: s?.l ?? d.l ?? 'solid', off: s?.off ?? d.off ?? false }; };
export const titleOf = (ind: Pick<Indicator, 'kind' | 'p'>) => INDS[ind.kind].title(paramsOf(ind));
export const showsOn = (ind: Indicator, tf: TF) => !ind.hidden && (!ind.tfs || ind.tfs.includes(String(tf)) || ind.tfs.includes(String(tfClass(tf)))) && !(INDS[ind.kind].intraday && typeof tf !== 'number');
/** A new one: the user's own default for its kind if he saved one; a moving average takes the next common length and a colour that is still free. */
export function newIndicator(entry: { kind: IndKind; p?: Params }, have: Indicator[], own?: Partial<Record<IndKind, Pick<Indicator, 'p' | 's'>>>): Indicator {
  const d = own?.[entry.kind], p: Params = { ...defaultParams(entry.kind), ...(d?.p ?? {}), ...(entry.p ?? {}) }; let s = d?.s ? JSON.parse(JSON.stringify(d.s)) as Indicator['s'] : undefined;
  if (entry.kind === 'ma') {
    const mine = have.filter(x => x.kind === 'ma'), n = MA_LENGTHS.find(l => !mine.some(x => x.p.type === p.type && x.p.len === l)); if (!d && n) p.len = n;
    const used = mine.map(x => styleOf(x, 'ma').c), c = MA_COLORS.find(x => !used.includes(x)); if (c && (!s?.ma?.c || used.includes(s.ma.c))) s = { ...s, ma: { ...s?.ma, c } };
  }
  return { id: 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind: entry.kind, p, ...(s ? { s } : {}) };
}
/** Only what this version knows: a saved list can come from another version. */
export const readIndicators = (l: unknown): Indicator[] => (Array.isArray(l) ? (l as Indicator[]).filter(x => x && typeof x.id === 'string' && !!INDS[x.kind]) : []);

interface Entry { key: string; prev: FeedBar[]; /** worked out from here… */ from: number; /** …up to here */ done: number; g: number; c: number; L: Float64Array[] }
/** Candles before the first one on the screen. An average that starts from nothing is off by less than one millionth after 30 times its
 *  length, and Supertrend has changed sides many times by then; so five years of 1-minute candles need not be worked out for one screen. */
const warmUp = (p: Params) => Math.max(5000, 30 * Math.max(...Object.values(p).map(v => (typeof v === 'number' ? v : 0)))), CHUNK = 20_000;
/** The numbers of the indicators, kept between ticks. A closed candle is worked out once; when the market behind the candles changes (another
 *  one, a replay, a rebuilt one), everything is worked out again. Going back in a replay keeps what is still true. */
export class IndCache {
  private m = new Map<string, Entry>(); /** for tests: how many candles were worked out */ work = 0;
  /** i0: the first candle that is needed. */
  get(ind: Pick<Indicator, 'id' | 'kind' | 'p'>, series: string, B: FeedBar[], n: number, i0 = 0): Float64Array[] {
    const def = INDS[ind.kind], p = paramsOf(ind), key = ind.kind + JSON.stringify(p), id = ind.id + '|' + series, need = Math.max(0, i0 - warmUp(p)); let e = this.m.get(id);
    if (e && (need < e.from || Math.min(e.done, n - 1) <= e.from) && e.from > 0) e = undefined;                  // scrolled further back than ever
    if (e && e.key === key && e.done > 0 && n > 0) {
      const j = Math.min(e.done, n - 1), same = j === 0 || (e.prev[0] === B[0] && e.prev[j - 1] === B[j - 1] && (j !== e.done || (B[j - 1].g === e.g && B[j - 1].c === e.c))); if (same) e.done = j; else e = undefined;
    } else if (e && (e.key !== key || n === 0)) e = undefined;
    if (!e) { const from = need > CHUNK ? need - CHUNK : 0; e = { key, prev: B, from, done: from, g: 0, c: 0, L: Array.from({ length: def.cols }, () => new Float64Array(Math.max(256, Math.ceil(n * 1.1)))) }; this.m.set(id, e); }
    if (e.L[0] && e.L[0].length < n) e.L = e.L.map(a => { const b = new Float64Array(Math.ceil(n * 1.25) + 64); b.set(a); return b; });
    if (def.calc) for (let i = e.done; i < n; i++) { def.calc(e.L, i, B, p, e.from); this.work++; }
    e.done = Math.max(e.from, n - 1); e.prev = B; if (e.done) { e.g = B[e.done - 1].g; e.c = B[e.done - 1].c; }
    return e.L;
  }
  /** Forget indicators that are gone. */
  keep(ids: string[]) { for (const k of [...this.m.keys()]) if (!ids.includes(k.split('|')[0])) this.m.delete(k); }
}

/** Pivot, central range and classic supports and resistances from one candle. */
export function pivots(b: { h: number; l: number; c: number }) {
  const p = (b.h + b.l + b.c) / 3, m = (b.h + b.l) / 2, t = 2 * p - m, r = b.h - b.l;
  return { p, tc: Math.max(m, t), bc: Math.min(m, t), r: [2 * p - b.l, p + r, b.h + 2 * (p - b.l)], s: [2 * p - b.h, p - r, b.l - 2 * (b.h - p)] };
}
