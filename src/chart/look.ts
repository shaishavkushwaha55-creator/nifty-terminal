// How the chart looks and measures (0.32.0): what TradingView has in its chart settings window (Symbol, Status line, Scales and lines,
// Canvas, Trading). Everything is optional in the saved settings; a missing value is the default below, so older settings look the same.
import type { ChartColors, ThemeName } from '../core/storage/schemas';

export type ChartType = 'candle' | 'hollow' | 'bar' | 'line' | 'area' | 'ha' | 'flow';
export const CHART_TYPES: { v: ChartType; label: string; hint: string }[] = [
  { v: 'candle', label: 'Candles', hint: 'Open, high, low and close of each candle' }, { v: 'hollow', label: 'Hollow candles', hint: 'Empty when it closed above its open; the colour compares with the candle before' }, { v: 'bar', label: 'Bars', hint: 'Open on the left, close on the right' },
  { v: 'line', label: 'Line', hint: 'Closing prices only' }, { v: 'area', label: 'Area', hint: 'Closing prices, filled below' }, { v: 'ha', label: 'Heikin Ashi', hint: 'Averaged candles: smoother, but their open and close are not traded prices' }, { v: 'flow', label: 'Footprint', hint: 'Bought and sold volume at each price (simulator only)' }
];
export type ScaleMode = 'linear' | 'log' | 'percent' | 'index';
export type LineKind = 'solid' | 'dashed' | 'dotted';
export interface FullLook {
  // Symbol
  body: boolean; border: boolean; wick: boolean; byPrev: boolean;
  // Status line (the words at the top left of the chart)
  sTitle: boolean; sOhlc: boolean; sChange: boolean; sVol: boolean; sFlow: boolean;
  // Scales and lines
  scale: ScaleMode; invert: boolean; lastLine: boolean; lastTag: boolean; countdown: boolean; hiLo: boolean; plus: boolean;
  // Canvas
  vGrid: boolean; hGrid: boolean; breaks: boolean; /** N, F and O under the candles: news, a flash move, the day's open (0.48.1; before, they were always there) */ marks: boolean; cross: LineKind; crossWidth: number; top: number; bottom: number;
  // Trading
  positions: boolean; closedBoxes: boolean; /** Buy CE and Buy PE under the chart: they fill the ticket */ quick: boolean;
}
/** Colours that follow the theme until the user picks his own. */
export interface LookColors { upBorder?: string; dnBorder?: string; upWick?: string; dnWick?: string; line?: string; bg2?: string; crossColor?: string; axisText?: string; breakColor?: string }
export type ChartLook = Partial<FullLook> & LookColors;
export const DEFAULT_LOOK: FullLook = {
  body: true, border: true, wick: true, byPrev: false, sTitle: true, sOhlc: true, sChange: true, sVol: false, sFlow: true,
  scale: 'linear', invert: false, lastLine: true, lastTag: true, countdown: true, hiLo: false, plus: true,
  vGrid: true, hGrid: true, breaks: false, marks: false, cross: 'dashed', crossWidth: 1, top: 6, bottom: 6, positions: true, closedBoxes: false, quick: true
};
export const lookOf = (l?: ChartLook | null): FullLook & LookColors => ({ ...DEFAULT_LOOK, ...(l ?? {}) });
export const dashFor = (k: LineKind, w = 1) => (k === 'solid' ? [] : k === 'dotted' ? [w, 3 * w] : [4 * w, 4 * w]);

const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), lum = (c: string) => { const [r, g, b] = rgb(c); return 0.299 * r + 0.587 * g + 0.114 * b; };
export const isLight = (c: string) => lum(c) > 140;
/** A colour that would vanish on this background is painted in the chart's ink instead (0.48.1): black on a dark chart, white on a light one. So a
 *  template made on a white chart can be read on a dark one, and the other way round. Every other colour stays what it is. */
export function seenOn(c: string, bg: string, ink: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(c) || !/^#[0-9a-f]{6}$/i.test(bg)) return c; const v = rgb(c);
  return (Math.max(...v) <= 24 && lum(bg) < 70) || (Math.min(...v) >= 231 && lum(bg) > 200) ? ink : c;
}
/** The same for words and signs outside the chart: a colour with too little contrast to the panel under it becomes the panel's text colour. */
export function readOn(c: string, bg: string, ink: string, min = 2): string {
  if (!/^#[0-9a-f]{6}$/i.test(c)) return c; const L = (x: string) => { const [r, g, b] = rgb(x).map(v => { const q = v / 255; return q <= 0.03928 ? q / 12.92 : ((q + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const a = L(c), b = L(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) < min ? ink : c;
}

/** A saved look: theme, colours and settings together (TradingView's chart template). */
export interface ChartTemplate { id: string; name: string; theme: ThemeName; colors: Partial<ChartColors> | null; look: ChartLook }
/** Ready ones. The white one has the exact colours of the owner's TradingView chart (read from his screenshot of 20 Dec 2026). */
export const READY_TEMPLATES: ChartTemplate[] = [
  { id: 't-tv-white', name: 'TradingView white (blue and grey)', theme: 'paper', colors: { bg: '#ffffff', grid: '#f0f1f4', text: '#131722', up: '#3179f5', down: '#7d8089' }, look: { upBorder: '#000000', dnBorder: '#000000', upWick: '#000000', dnWick: '#000000', vGrid: false, hGrid: false, crossColor: '#9c9c9c' } },
  { id: 't-tv-dark', name: 'TradingView dark (green and red)', theme: 'graphite', colors: { bg: '#131722', grid: '#1f2430', text: '#d1d4dc', up: '#089981', down: '#f23645' }, look: {} }
];

/** Prices ↔ the height of the chart, for a normal, logarithmic or upside-down scale. */
export interface Scale { y(p: number): number; p(y: number): number; /** pixels per point at a price */ ppp(p: number): number; /** the range moved by dy pixels, or stretched by f around its middle */ shift(a: number, b: number, dy: number): [number, number]; stretch(a: number, b: number, f: number): [number, number] }
export function makeScale(mode: ScaleMode, invert: boolean, ymin: number, ymax: number, top: number, bot: number): Scale {
  const log = mode === 'log' && ymin > 0, T = (p: number) => (log ? Math.log(Math.max(1e-6, p)) : p), U = (v: number) => (log ? Math.exp(v) : v), a = T(ymin), b = T(ymax), h = bot - top, k = h / (b - a || 1);
  return {
    y: p => (invert ? bot - (b - T(p)) * k : top + (b - T(p)) * k), p: y => U(b - (invert ? bot - y : y - top) / k), ppp: p => (log ? k / Math.max(1e-6, p) : k),
    shift: (lo, hi, dy) => { const l = T(lo), u = T(hi), d = dy * (u - l) / h * (invert ? -1 : 1); return [U(l + d), U(u + d)]; },
    stretch: (lo, hi, f) => { const l = T(lo), u = T(hi), m = (l + u) / 2, r = (u - l) / 2 * f; return [U(m - r), U(m + r)]; }
  };
}
/** What the price axis writes: a price, or the change since the first candle on screen in % or as an index of 100. */
export const axisValue = (mode: ScaleMode, p: number, base: number) => (mode === 'percent' ? (p / base - 1) * 100 : mode === 'index' ? p / base * 100 : p);
export const priceOfAxis = (mode: ScaleMode, v: number, base: number) => (mode === 'percent' ? base * (1 + v / 100) : mode === 'index' ? base * v / 100 : v);

export interface OHLC { o: number; h: number; l: number; c: number }
/** Heikin Ashi candles i0…i1. Each one needs the one before; after 60 candles the start no longer matters (its weight is 1 in 2^60). */
export function heikinAshi(b: OHLC[], i0: number, i1: number): OHLC[] {
  const out: OHLC[] = []; let o = 0, c = 0; const s = Math.max(0, i0 - 60);
  for (let i = s; i <= i1; i++) { const x = b[i], k = (x.o + x.h + x.l + x.c) / 4, q = i === s ? (x.o + x.c) / 2 : (o + c) / 2; o = q; c = k; if (i >= i0) out.push({ o, c, h: Math.max(x.h, o, c), l: Math.min(x.l, o, c) }); }
  return out;
}
/** The buttons under the chart: how far back, and the timeframe that shows it well (TradingView does the same). */
export const RANGES: { id: string; label: string; title: string; tf: 1 | 5 | 15 | 60 | 240 | 'D' | 'W' | 'M'; from(last: Date): Date | null; days?: number }[] = [
  { id: '1D', label: '1D', title: '1 day in 1 minute candles', tf: 1, days: 1, from: () => null },
  { id: '5D', label: '5D', title: '5 days in 5 minute candles', tf: 5, days: 5, from: () => null },
  { id: '1M', label: '1M', title: '1 month in 15 minute candles', tf: 15, from: d => new Date(d.getFullYear(), d.getMonth() - 1, d.getDate()) },
  { id: '3M', label: '3M', title: '3 months in 1 hour candles', tf: 60, from: d => new Date(d.getFullYear(), d.getMonth() - 3, d.getDate()) },
  { id: '6M', label: '6M', title: '6 months in 4 hour candles', tf: 240, from: d => new Date(d.getFullYear(), d.getMonth() - 6, d.getDate()) },
  { id: 'YTD', label: 'YTD', title: 'Since 1 January in daily candles', tf: 'D', from: d => new Date(d.getFullYear(), 0, 1) },
  { id: '1Y', label: '1Y', title: '1 year in daily candles', tf: 'D', from: d => new Date(d.getFullYear() - 1, d.getMonth(), d.getDate()) },
  { id: '5Y', label: '5Y', title: '5 years in weekly candles', tf: 'W', from: d => new Date(d.getFullYear() - 5, d.getMonth(), d.getDate()) },
  { id: 'All', label: 'All', title: 'Everything, in monthly candles', tf: 'M', from: () => new Date(1900, 0, 1) }
];
