// Canvas chart: TypeScript port of v2's chart.js (pan, zoom, axis scaling, pinch, crosshair,
// volume, VWAP, footprint, X-ray) plus drawing tools (Stage 1, app 0.9.0; model in drawings.ts).
// The chart reads data only through ChartFeed, so a Kite feed can replace the sim later.
import { HeatMap, type HeatShown, type HeatView } from './heat';
import type { Heat } from '../core/arena/flow';
import { nextCandle } from './ahead';
import { SESSION, setSession, tfMinutes, tfName, type TF } from './timeframes';
import { INDS, IndCache, showsOn, titleOf, type Indicator } from './indicators';
import { drawOnPrice, drawPane, lineNear, paneRange, valuesAt, type IndEnv, type LowPane } from './drawInd';
import type { ChartPalette } from './themes';
import { drawSwitches, drawTrades, hitSwitch, hitTrade, layoutSwitches, type PatchSwitch, type SwitchBox, type TradeDrag, type TradeHit, type TradeLayout, type TradeMark } from './tradeLines';
export type { TradeMark } from './tradeLines';
import { MON as MON_, WD, shownZone, two, wallOf } from '../core/time';
import { geoOf, movePatchHandle, movePatchSide, patchProgress, pts as ptsText, sinceFill } from '../core/patch';
import { alphaOf, SL_COL, TP_COL, boxesOverlap, dashOf, hasTextPos, isBox, isFree, isLiney, isMark, isPatch, isTimeOnly, KIND_STYLE, spanText, textPosOf, constrain45, extendRay, fibPrice, gannPrice, gOfIndex, indexOfG, isLocked, levelsOf, levelText, magnetPrice, moveRectCorner, newId, optOf, tickP, tlevelsOf, toolPoints, visibleOn, type Anchor, type Drawing, type DrawingSet, type DrawStyle, type Level, type MagnetMode, type Pt, type ToolDefault, type ToolKind } from './drawings';

import { axisValue, dashFor, heikinAshi, lookOf, makeScale, priceOfAxis, RANGES, seenOn, type ChartType, type FullLook, type LookColors, type OHLC, type Scale } from './look';
import { figureOf, moveGrip, simplify, tidyPoints, type BarSet, type Fig, type FigEnv } from './tools';
import { boxOf, cornerCursor, emptyShape, MOUSE, moveEdge, nudgeStep, pickZone, smallestFill, squareFrom, TOUCH, type Box, type Candidate, type Edge, type Pick as Hit, type Shape } from './hit';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Narrowest candle in pixels when zoomed out (about 2,500 candles across a 1,000 px chart). */
const MIN_BW = 0.4;

export type { TF } from './timeframes';
export interface FeedBar { g: number; d: number; m: number; o: number; h: number; l: number; c: number; v: number; buyV?: number; sellV?: number; stopV?: number; fp?: Record<number, [number, number]> | null; ev?: string[]; i1?: number }
export interface ChartFeed {
  TF: Record<string, number>;
  bars(tf: TF): { bars: FeedBar[]; n: number };
  /** Trading days (their dates in the market's own zone); minutes of a full session: g = day × DAY + minute; of a day that ends early (0.43.0). */
  days: Date[]; DAY: number; dayLen?(day: number): number; MON: string[]; WD: string[];
  /** The market's price step: drawings stand on it (0.43.0). */
  step?: number;
  /** The moment a minute begins (UTC, ms), the first minute at or after a moment, and clock and date of a minute as the player reads them (0.39.0). */
  utc(g: number): number; gAt(ms: number): number; clock(g: number): string; date(g: number, year?: boolean): string;
  /** The minute for a date and a time as the player writes them: before the opening the first of that day, after the close its last, on a holiday the next opening. */
  minuteAt(date: string, time: string): number;
  /** The calendar day of a minute as the player reads it (yyyy-mm-dd). */
  dayOf(g: number): string;
  spot(): number; isLive(): boolean; vwapAt(i: number): number;
  stops(): { trig: number; s: number; q: number }[] | null;
  /** the order book of this moment (0.36.0) */
  book?(): Heat | null;
  /** The market of a file (0.59.0): of its minutes only some months are here. edge: the first or the last of them is about to be seen, more may come. still: nothing goes on in it, so what
   *  comes at its end does not pull the view along. */
  edge?(side: 'old' | 'new'): void; still?: boolean; /** its candles have no volume: neither bars nor the VWAP can be drawn */ dry?(): boolean;
  label: string;
}
/** So many candles after the last one are named on the time axis. */
const MOST_AHEAD = 3000;
/** A price label on the axis, 18 pixels high. */
export interface AxisTag { y: number; col: string; txt: string }
/** Where the labels stand (0.43.0): the last price keeps its place (low: how far its label and countdown reach down), the others move just so far that they stand
 *  clear of it and of each other. The same price is written once; a label that would have to go more than 60 pixels stays where it is, under the others. */
export function placeTags(tags: AxisTag[], last: { y: number; low: number; txt: string } | null): AxisTag[] {
  const seen = new Set(last ? [last.txt] : []), list = tags.filter(t => !seen.has(t.txt) && !!seen.add(t.txt)).map((t, i) => ({ t, i })), out: AxisTag[] = [], far: AxisTag[] = [], put = (t: AxisTag, y: number) => { if (Math.abs(y - t.y) > 60) { far.push(t); return false; } out.push({ ...t, y }); return true; };
  const split = last ? last.y : -1e9; let edge = last ? last.y - 9 : 0;
  for (const { t } of list.filter(x => x.t.y <= split).sort((a, b) => b.t.y - a.t.y || b.i - a.i)) { const y = Math.min(t.y, edge - 9); if (put(t, y)) edge = y - 9; }
  edge = last ? last.y + last.low : -1e9;
  for (const { t } of list.filter(x => x.t.y > split).sort((a, b) => a.t.y - b.t.y || a.i - b.i)) { const y = Math.max(t.y, edge + 9); if (put(t, y)) edge = y + 9; }
  return [...far, ...out];
}
export interface Overlay { p: number; color?: string; dash?: number[]; label?: string }
/** What the chart writes on a Long/Short patch; the numbers come from src/core/patch.ts. */
export interface PatchView {
  pid: string; inTrade: boolean; warn: boolean; isDefault: boolean;
  tpL1: string; tpL2: string; tpPos: boolean; slL1: string; slL2: string; slPos: boolean; chip: string; chipMode: string;
  tpAvgG: number | null; slAvgG: number | null; ruler: string;
  /** an open paper position belongs to this patch: its entry line is drawn by the position, not by the patch */
  linked: boolean; closed: boolean;
  /** The patch of an open trade (0.40.0): which of its sides have a real order (busy: the server has not answered yet), and why they cannot be
   *  switched here. Absent: a plan, or a trade that is over. */
  live?: { key: string; tp: boolean; sl: boolean; busyTp: boolean; busySl: boolean; can: boolean; why: string };
  /** The stop stands beyond the entry and locks in profit. */
  slLock?: boolean;
  /** a closed trade: its result in ₹ (0.30.0) */
  result?: { text: string; up: boolean } | null;
}
/** What the player did with a trade's line (0.35.0). level absent: a click on the button, the owner chooses the level; null: take it away. */
export type TradeAction = { op: 'tp' | 'sl'; key: string; level?: number | null } | { op: 'price'; key: string; level: number; tp?: number; sl?: number } | { op: 'close'; key: string }
  /** a switch of its patch (0.40.0): a real order at that side, or only the drawing; and the patch itself on the chart or not */
  | { op: 'live'; key: string; kind: 'tp' | 'sl'; on: boolean } | { op: 'patch'; key: string; on: boolean };
export { TP_COL, SL_COL };
/** Black or white text, whichever can be read on this colour (a white line has a white tag). */
const inkOn = (col: string) => { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(col); if (!m) return '#fff'; const [r, g, b] = m.slice(1).map(x => parseInt(x, 16)); return r * 0.299 + g * 0.587 + b * 0.114 > 170 ? '#10131a' : '#fff'; };
const GRIP = '#2962ff';
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** First bar index whose start minute is at or after g (binary search on sorted g). */
function lowerG(bars: { g: number }[], n: number, g: number) { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (bars[m].g < g) lo = m + 1; else hi = m; } return lo; }
export interface ChartCallbacks {
  overlays?: () => Overlay[];
  /** The crosshair moved (time as a global minute, price), or left the chart: for a second chart (0.17.1). */
  onCross?: (at: { g: number; p: number } | null) => void;
  /** Double-click on a drawing: open its settings (0.18.0). */
  onDrawingSettings?: (id: string, tab: 'style' | 'text') => void;
  /** Right-click (or a long press): `drawing` is the drawing under the pointer, already selected (0.29.0). */
  onContext?: (info: { x: number; y: number; price: number | null; g: number | null; drawing?: string; /** from the ⊕ at the price axis */ plus?: boolean }) => void;
  /** Ctrl + drag on a drawing: make copies at the same place and give their ids (0.29.0). */
  onClone?: (ids: string[]) => string[];
  onViewChange?: () => void;
  /** Drawing tools: selection changed, a tool finished, or a text drawing needs its words. */
  onDrawingSelect?: (ids: string[]) => void;
  onToolDone?: () => void;
  /** Measure or Zoom in from the rail is finished (0.31.0). */
  onAidDone?: () => void;
  onTextRequest?: (req: { anchor: Anchor } | { id: string }) => void;
  /** Where the names of the indicators stand (the middle of each row), when that changes; a pane was made higher or lower (share of the
   *  chart); a double-click on an indicator's line or in its pane (0.32.0). */
  onIndRows?: (rows: { id: string; y: number }[]) => void; onPaneHeight?: (id: string, share: number) => void; onIndicator?: (id: string) => void;
  /** The candle under the crosshair changed or its numbers did: for the data window, only while somebody reads it. */
  onData?: (d: ChartData) => void; wantsData?: () => boolean;
  /** The latest candle went out of view, or came back (0.29.0): for the button that scrolls to it. */
  onAway?: (away: boolean) => void;
  /** Open positions to mark on the chart, and seconds since 09:15 for the candle countdown (null = closed or history). */
  trades?: () => TradeMark[]; onTrade?: (a: TradeAction) => void; onTradeNote?: (text: string) => void;
  /** A drawing was let go after a drag (0.40.0): what waited for it can go on. */
  onDropped?: () => void;
  sessionSeconds?: () => number | null;
  /** NIFTY levels a point snaps to while Ctrl is held (0.14.0): the entry levels of open trades. */
  snapLevels?: () => number[];
}
/** What the data window shows (0.32.0). */
export interface ChartData { when: string; bar: { o: number; h: number; l: number; c: number; v: number; ch: number; pct: number; delta: number | null } | null; rows: { id: string; title: string; vals: { label: string; text: string; color: string }[] }[] }
/** end = index of the bar at the right edge (fractional; past the last bar = empty space).
 *  follow = the last bar is on screen, so the view moves with new bars keeping `off` bars of space on the right. */
interface View { bw: number; end: number | null; follow: boolean; off: number; autoY: boolean; ymin: number; ymax: number }

export interface ChartState { /** liquidity heatmap (0.36.0) */ heat?: boolean; tf: TF; type: ChartType; /** what the chart shows and how it measures (0.32.0) */ look: FullLook & LookColors; /** indicators (0.32.0) */ inds: Indicator[]; vol: boolean; vwap: boolean; xray: boolean; magnet: boolean; magnetMode: MagnetMode; /** Space for a bar at the top of the chart (px, 0.30.0): on a phone the favourites bar lies there, and the candles stay below it. */ topPad?: number }

export class Chart {
  readonly st: ChartState & { views: Record<string, View>; cross: { x: number; y: number } | null; ext: { g: number; p: number } | null } = {
    tf: 5, type: 'candle', look: lookOf(), inds: [], vol: true, vwap: true, xray: false, magnet: false, magnetMode: 'off', views: {}, cross: null, ext: null
  };
  private cv: HTMLCanvasElement; private ctx: CanvasRenderingContext2D;
  private G: any = null; private B: FeedBar[] = []; private NB = 0; private W = 0; private H = 0;
  private view!: View; private C!: ChartPalette;
  private drag: any = null; private pinch: any = null; private pointers = new Map<number, { x: number; y: number }>();
  private ro: ResizeObserver; private raf = 0;
  // drawing tools
  private ds: DrawingSet | null = null;
  tool: ToolKind | null = null;
  style: DrawStyle = { color: '#2962ff', width: 2, dash: false, fill: true };
  showDrawings = true;
  /** Selected drawings (several with Ctrl+click or Ctrl+drag over an area). */
  sel: string[] = [];
  get selected(): string | null { return this.sel.length ? this.sel[this.sel.length - 1] : null; }
  /** The drawing part under the mouse (0.29.0): its points show and work without selecting it first. */
  private hover: Hit | null = null;
  /** "Lock vertical cursor line by time" (0.32.0): the minute it stands at. */
  lockG: number | null = null;
  private lastP: Pt | null = null;
  private glide = 0;
  private press: { timer: ReturnType<typeof setTimeout>; e: { clientX: number; clientY: number } } | null = null;
  private offKeys: () => void = () => undefined;
  private area: { x0: number; y0: number; x1: number; y1: number; add: boolean; right: boolean } | null = null;
  private suppressMenu = false;
  private away = false;
  /** The drawing that is being made: the points so far, and the one that follows the pointer. free: a stroke by hand. */
  private creating: { kind: ToolKind; pts: Anchor[]; cur: Anchor; moved: boolean; x0: number; y0: number; free?: boolean } | null = null;
  /** "Measure" and "Zoom in" from the drawing rail (0.31.0): the next drag or two clicks measure, or show that part larger. */
  aid: 'measure' | 'zoom' | null = null;
  private zoomBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private zoomed: { k: string; v: View }[] = [];
  private endedAtMs = 0;
  /** A template picked for the next drawing only. */
  /** Long/Short patch: where a new patch goes (points and data) and what to write on it. Set by the app. */
  patchFactory: ((kind: 'long' | 'short', at: Anchor) => Pick<Drawing, 'pts' | 'patch'>) | null = null;
  patchView: ((d: Drawing) => PatchView | null) | null = null;
  oneShot: ({ style: DrawStyle } & Partial<Pick<Drawing, 'extend' | 'extendLeft' | 'extendRight' | 'text' | 'levels' | 'tlevels' | 'reverse' | 'textH' | 'textV' | 'opt'>>) | null = null;
  /** Stay in drawing mode (0.24.0, TradingView's pencil lock): after a drawing the tool stays on (not for text and patches). */
  stay = false;
  /** Bar Replay (0.27.0): while set, a click chooses the candle to start from (its first minute); dragging still scrolls. */
  private pick: ((g: number) => void) | null = null;
  private pickText = '';
  setPick(f: ((g: number) => void) | null, text = 'Replay from here') { this.pickText = text; if (!f === !this.pick) { this.pick = f; return; } this.pick = f; if (f) { this.quick = null; this.hover = null; } this.setCursor(this.st.cross); this.requestDraw(); }
  /** Quick measure (0.24.0): Shift + click, then click; the next click or Esc clears it. Never saved. */
  private quick: { a: Anchor; b: Anchor; done: boolean; x0: number; y0: number; dragged: boolean } | null = null;
  /** Each tool's saved default (0.18.0): used for a new drawing when no template was picked. */
  toolDefaults: Partial<Record<ToolKind, ToolDefault>> = {};
  private defaultFor(k: ToolKind): Chart['oneShot'] {
    const t = this.toolDefaults[k], own = KIND_STYLE[k]; if (!t && !own) return null;
    return { ...t, style: { ...this.style, ...own, ...(t?.style ?? {}) } as DrawStyle };
  }
  /** Keys held during the last pointer event (Ctrl flips the magnet, Shift keeps lines at 0/45/90°). */
  private mods = { ctrl: false, shift: false };
  private setMods(e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) { this.mods = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }; }

  constructor(private host: HTMLElement, private feed: ChartFeed, private pal: ChartPalette, private cb: ChartCallbacks = {}) {
    this.cv = document.createElement('canvas');
    this.cv.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
    this.cv.setAttribute('role', 'img');
    this.cv.setAttribute('aria-label', 'Price chart');
    host.appendChild(this.cv);
    this.ctx = this.cv.getContext('2d')!; this.market();
    this.bind();
    this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(host);
  }
  destroy() { this.hold([]); this.ro.disconnect(); cancelAnimationFrame(this.raf); this.stopGlide(); this.endPress(); this.offKeys(); this.cv.remove(); }
  setPalette(p: ChartPalette) { this.pal = p; this.draw(); }
  setFeed(f: ChartFeed) { this.feed = f; this.market(); this.st.views = {}; this.front = {}; this.draw(); }
  /** The time axis counts candles in the sessions of this market (0.43.0). */
  private market() { const f = this.feed; setSession(f.DAY, f.dayLen, f.step); }
  set(s: Partial<ChartState>) { Object.assign(this.st, s); this.draw(); }
  setDrawings(ds: DrawingSet | null) { this.ds = ds; this.draw(); }
  /** Show the crosshair of another chart (same time and price), or remove it (0.17.1). */
  setExternalCross(at: { g: number; p: number } | null) { const a = this.st.ext, b = at; if (a === b || (a && b && a.g === b.g && a.p === b.p)) return; this.st.ext = at; this.requestDraw(); }
  /** The other chart's crosshair, in this chart's pixels; null when there is none or it is outside this chart's plot. */
  private extCross(): { x: number; y: number } | null {
    const e = this.st.ext, G = this.G; if (!e || !G || !this.NB) return null;
    const x = this.xOfI(Math.round(indexOfG(this.B, this.NB, e.g, this.span()))), y = this.yOfP(e.p);
    return x >= 0 && x < G.pw ? { x, y: y >= G.top && y <= G.ph ? y : NaN } : null;
  }
  setTool(t: ToolKind | null) { this.tool = t; this.creating = null; this.hover = null; if (t) this.aid = null; if (!t) this.oneShot = null; if (t) this.select(null); this.setCursor(this.st.cross); this.draw(); }
  select(ids: string[] | string | null) {
    const next = ids == null ? [] : typeof ids === 'string' ? [ids] : ids;
    if (next.length === this.sel.length && next.every((x, i) => x === this.sel[i])) return;
    this.sel = [...next]; this.cb.onDrawingSelect?.(this.sel); this.requestDraw();
  }
  /** Where a drawing is on screen as a share of the plot width (0 = left edge), for placing panels beside it. */
  drawingSpan(id: string): { x0: number; x1: number } | null {
    const d = this.ds?.items[id]; if (!d || !this.G || !this.NB || !this.B[this.NB - 1]) return null;
    const e = this.extent(d); return { x0: e.x0 / this.G.pw, x1: e.x1 / this.G.pw };
  }
  /** Esc: a drawing that is being made is dropped; one that is being dragged goes back to where it was (0.29.0). */
  cancelDrawing() {
    if (this.zoomBox) { this.zoomBox = null; this.drag = null; this.draw(); return true; }
    if (this.creating) { this.creating = null; this.drag = null; this.draw(); return true; }
    if (this.drag?.k === 'trade') { this.drag = null; this.tradeDrag = null; this.draw(); return true; }
    const g = this.drag; if (g && (g.k === 'part' || g.k === 'move')) { this.drag = null; this.tradeDrag = null; this.hold([]); if (g.on) this.ds?.cancelStep(); this.draw(); return !!g.on; }
    return false;
  }
  /** Enter, a double-click or a right-click ends a path or polyline (0.31.0). */
  finishPath(): boolean { const c = this.creating; if (!c || toolPoints(c.kind) !== 0 || c.pts.length < 2) return false; this.endedAtMs = performance.now(); this.finishCreate(); return true; }
  /** The rail's "Measure" and "Zoom in". */
  setAid(a: 'measure' | 'zoom' | null) { this.aid = a; if (a) { this.quick = null; this.hover = null; } this.setCursor(this.st.cross); this.requestDraw(); }
  get canZoomOut() { return this.zoomed.length > 0; }
  /** Back to the view before the last "Zoom in". */
  zoomOut() { const z = this.zoomed.pop(); if (!z) return; this.st.views[z.k] = z.v; this.draw(); this.cb.onViewChange?.(); }
  private zoomTo(b: { x0: number; y0: number; x1: number; y1: number }) {
    const v = this.view, G = this.G, x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.max(0, Math.min(b.y0, b.y1)), y1 = Math.min(G.ph, Math.max(b.y0, b.y1)); if (x1 - x0 < 8 || y1 - y0 < 8) return;
    this.zoomed.push({ k: this.viewKey(), v: { ...v } }); if (this.zoomed.length > 20) this.zoomed.shift();
    const i1 = this.iOfX(x1), hi = this.pOfY(y0), lo = this.pOfY(y1); v.bw = Math.max(MIN_BW, Math.min(220, v.bw * G.pw / (x1 - x0))); this.setEnd(i1 - 0.5); v.autoY = false; v.ymax = Math.max(hi, lo); v.ymin = Math.min(hi, lo); this.cb.onViewChange?.();
  }
  cancelQuick() { if (this.quick) { this.quick = null; this.draw(); return true; } return false; }
  /** Coalesce redraws to one per animation frame. */
  requestDraw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }

  // ----- helpers -----
  private fmtP = (p: number) => p.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  private fmt0 = (p: number) => Math.round(p).toLocaleString('en-IN');
  private isMobile = () => this.W < 560;
  /** Of each timeframe when it was drawn last: its first and last candle, and one that was on the screen, with its place in the list. */ private front: Record<string, { g0: number; g1: number; g: number; i: number }> = {};
  /** Candles have come in front of the others, or left there (real prices arrive piece by piece, 0.57.0; the months of a file come and go, 0.59.0): what he looks at stays where it is. */
  private inFront(v: View) {
    const was = this.front[this.viewKey()], B = this.B, NB = this.NB; if (!NB || !was || v.end == null) return; const more = !!this.feed.still && B[NB - 1].g > was.g1; if (B[0].g === was.g0 && !more) return;
    if (was.g < B[0].g || was.g > B[NB - 1].g) { v.end = null; return; } let lo = 0, hi = NB; while (lo < hi) { const m = (lo + hi) >> 1; if (B[m].g < was.g) lo = m + 1; else hi = m; }
    const by = lo - was.i; if (more) v.follow = false; if (!by) return; v.end += by; const d = this.drag; if (d?.k === 'pan') { d.end0 += by; for (const t of d.trail) t[1] += by; }
  }
  private viewKey = () => this.st.tf + '|' + (this.st.type === 'flow' ? 'flow' : 'candle');       // the other types are the same candles in another dress: the view stays
  private getView(): View {
    const k = this.viewKey();
    if (!this.st.views[k]) this.st.views[k] = { bw: this.st.type === 'flow' ? (this.isMobile() ? 70 : 96) : (this.isMobile() ? 6 : 8), end: null, follow: true, off: 0, autoY: true, ymin: 0, ymax: 1 };
    return this.st.views[k];
  }
  /** Empty space right of the last candle, as a share of the chart; a replay leaves more, for planning a patch (0.27.0). */
  rightSpace = 0.08;
  private margin = () => Math.max(3, (this.W - 70) / this.view.bw * this.rightSpace);
  /** Most empty space allowed on the right: the last candle can go past the left edge (a blank chart). */
  private maxOff = (pw: number) => Math.ceil(pw / this.view.bw) + 1;
  /** Free scroll in both directions: from the first bar at the right edge to a blank screen after the last bar. */
  private setEnd(e: number) {
    const v = this.view, pw = this.G ? this.G.pw : this.W - 70;
    v.end = Math.max(0, Math.min(this.NB - 1 + this.maxOff(pw), e));
    v.follow = v.end >= this.NB - 1;
    if (v.follow) v.off = v.end - (this.NB - 1);
  }
  private xOfI = (i: number) => this.G.pw - ((this.view.end as number) - i + 0.5) * this.view.bw;
  private iOfX = (x: number) => (this.view.end as number) + 0.5 - (this.G.pw - x) / this.view.bw;
  private sc!: Scale;
  private yOfP = (p: number) => this.sc.y(p);
  private pOfY = (y: number) => this.sc.p(y);
  /** The first candle on screen: what the % scale counts from. */
  private base = 1;
  private axisText = (p: number) => { const m = this.st.look.scale; return m === 'percent' ? (v => `${v < -0.004 ? '−' : v > 0.004 ? '+' : ''}${Math.abs(v).toFixed(2)}%`)(axisValue(m, p, this.base)) : this.fmtP(axisValue(m, p, this.base)); };
  private niceStep(range: number, target: number) { const raw = range / target, p = Math.pow(10, Math.floor(Math.log10(raw))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p; return 10 * p; }
  private timeLabel(b: FeedBar, first: boolean, coarse = false) {
    const d = this.feed.days[b.d], tf = this.st.tf, MON = this.feed.MON;
    if (tf === 'M') return d.getMonth() === 0 ? String(d.getFullYear()) : MON[d.getMonth()] + " '" + String(d.getFullYear()).slice(2);      // always with its year: a label at every twelfth month was "Aug" all along the axis
    if ((tf === 'D' || tf === 'W') && coarse) return MON[d.getMonth()] + " '" + String(d.getFullYear()).slice(2);
    if (tf === 'W' || tf === 'D') return (d.getDate() <= 7 && tf === 'W') || first ? MON[d.getMonth()] + " '" + String(d.getFullYear()).slice(2) : d.getDate() + ' ' + MON[d.getMonth()];
    if (b.m !== 0 && !first) return this.feed.clock(b.g); const w = wallOf(shownZone(), this.feed.utc(b.g)); return w.d + ' ' + MON[w.mo - 1];      // the day of its opening, as the player's clock shows it
  }
  /** "Fri 06 Mar '26  20:00": the moment of an intraday candle in the player's zone, the trading day of a larger one. */
  private whenOf(b: FeedBar, gap = '  '): string {
    const f = this.feed; if (typeof this.st.tf === 'number') { const u = f.utc(b.g); return `${WD[wallOf(shownZone(), u).wd]} ${f.date(b.g, true)}${gap}${f.clock(b.g)}`; }
    const d = f.days[b.d]; return `${WD[d.getDay()]} ${two(d.getDate())} ${MON_[d.getMonth()]} '${two(d.getFullYear() % 100)}`;
  }
  /** Candles that are still to come (0.64.0): the time axis and the label at the cursor go on in the empty space on the right, as in TradingView. Only their time is known: the hours and the calendar of the
   *  market say where the next ones will stand. n: how many after the last candle, from 1 on. */
  private coming(n: number): FeedBar | null {
    const z = this.B[this.NB - 1], f = this.feed, tf = this.st.tf; if (!z || n < 1 || n > MOST_AHEAD) return null; const c = this.ahead; if (c.feed !== f || c.g !== z.g || c.tf !== tf) this.ahead = { feed: f, g: z.g, tf, l: [] };
    const l = this.ahead.l; while (l.length < n) { const x = nextCandle(f, l[l.length - 1] ?? z, tf, SESSION.len); if (!x) return null; l.push({ ...z, ...x }); } return l[n - 1];
  }
  private ahead: { feed: ChartFeed | null; g: number; tf: TF | null; l: FeedBar[] } = { feed: null, g: -1, tf: null, l: [] };
  /** The candle at a place of the time axis, also one that is still to come. */
  private slot(i: number): FeedBar | null { return i < 0 ? null : i < this.NB ? this.B[i] : this.coming(i - this.NB + 1); }
  priceAt(y: number) { return this.G ? this.pOfY(y) : null; }
  private span = () => tfMinutes(this.st.tf);
  /** Magnet now: the chosen mode, flipped while Ctrl (⌘ on Mac) is held (off ↔ strong), as in TradingView. */
  private magnetNow(): MagnetMode { const m = this.st.magnetMode; return this.mods.ctrl ? (m === 'off' ? 'strong' : 'off') : m; }
  private ppp() { return this.sc.ppp((this.G.ymax + this.G.ymin) / 2); }
  /** With Ctrl held: the nearest trade-entry level within 12 px, if any (free movement otherwise). */
  private snapToEntry(p: number): number | null {
    if (!this.mods.ctrl || !this.cb.snapLevels) return null;
    const y = this.yOfP(p); let best: number | null = null, dy = 12;
    for (const l of this.cb.snapLevels()) { const d = Math.abs(this.yOfP(l) - y); if (d <= dy) { dy = d; best = l; } }
    return best;
  }
  /** Pixel → time and price of a point. The time is always a candle, where the crosshair is (0.29.0, as in TradingView; also in
   *  the empty space on the right); the price is a trade's entry (Ctrl), the candle's open/high/low/close (magnet) or a 0.05 step. */
  private anchorAt(x: number, y: number, magnet = true): Anchor {
    const idx = Math.max(0, Math.round(this.iOfX(x))), g = gOfIndex(this.B, this.NB, idx, this.span()), p = this.pOfY(y);
    if (magnet) {
      const e = this.snapToEntry(p); if (e != null) return { g, p: e };
      if (idx < this.NB) { const s = magnetPrice(this.B[idx], p, this.magnetNow(), this.ppp()); if (s != null) return { g, p: s }; }
    }
    return { g, p: tickP(p) };
  }
  /** The price under the mouse, on the chart; the last price when the mouse is elsewhere (Alt+A). */
  crossPrice(): number | null { const c = this.st.cross; return !this.G || !this.NB ? null : c && c.x < this.G.pw && c.y < this.G.ph ? tickP(this.magnetY(c)) : tickP(this.feed.spot()); }
  /** The price of the crosshair (with the magnet). */
  private magnetY(p: Pt) { const i = Math.round(this.iOfX(p.x)), s = i >= 0 && i < this.NB ? magnetPrice(this.B[i], this.pOfY(p.y), this.magnetNow(), this.ppp()) : null; return s ?? this.pOfY(p.y); }
  /** The exact place of the pen, between candles too (brush, highlighter). */
  private freeAt(p: Pt): Anchor { return { g: gOfIndex(this.B, this.NB, Math.max(0, this.iOfX(p.x)), this.span()), p: Math.round(this.pOfY(p.y) * 100) / 100 }; }
  /** The moving point while Shift is held: a line stays level, upright or at 45° from the fixed point; a box becomes a square. */
  private linePoint(kind: ToolKind, fixed: Anchor, x: number, y: number): Anchor {
    if (!this.mods.shift) return this.anchorAt(x, y);
    const f = this.px(fixed);
    if (kind === 'rect' || kind === 'gann' || kind === 'ellipse') { const q = squareFrom(f, { x, y }); return this.anchorAt(q.x, q.y, false); }
    if (!isLiney(kind)) return this.anchorAt(x, y);
    const q = constrain45(f, { x, y }), a = this.anchorAt(q.x, q.y, false);
    if (Math.abs(q.y - f.y) < 0.01) a.p = fixed.p;                       // exactly level
    else if (Math.abs(q.x - f.x) < 0.01) a.g = fixed.g;                  // exactly upright
    else a.p = tickP(this.pOfY(f.y + Math.sign(q.y - f.y) * Math.abs(this.px(a).x - f.x)));   // 45° at the candle it is on
    return a;
  }
  private px(a: Anchor): Pt { return { x: this.xOfI(indexOfG(this.B, this.NB, a.g, this.span())), y: this.yOfP(a.p) }; }
  /** A drawing's points in pixels. On a bigger timeframe than it was drawn on, a point sits on the candle that contains its time
   *  (0.29.0, as in TradingView). A box whose two ends fall into one candle keeps its real width; a patch keeps its minutes. */
  private pxs(d: Pick<Drawing, 'kind' | 'pts'>): Pt[] {
    const sp = this.span(), idx = d.pts.map(a => indexOfG(this.B, this.NB, a.g, sp)), on = idx.map(i => Math.floor(i + 1e-6));
    const narrow = d.pts.length > 1 && !isTimeOnly(d.kind) && on.every(i => i === on[0]) && d.pts.some(q => q.g !== d.pts[0].g);       // all in one candle: the drawing would become a line
    const use = isPatch(d.kind) || isFree(d.kind) || (narrow && (isBox(d.kind) || d.kind === 'fib' || d.pts.length > 2 || d.kind === 'circle')) ? idx : on;
    return d.pts.map((a, k) => ({ x: this.xOfI(use[k]), y: this.yOfP(a.p) }));
  }

  // ----- draw -----
  draw() {
    const { ctx, feed, st } = this;
    const r = this.host.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    this.W = Math.max(50, r.width); this.H = Math.max(50, r.height);
    const W = this.W, H = this.H;
    if (this.cv.width !== Math.round(W * dpr) || this.cv.height !== Math.round(H * dpr)) { this.cv.width = Math.round(W * dpr); this.cv.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const C = this.C = this.pal; const view = this.view = this.getView();
    const res = feed.bars(st.tf); this.B = res.bars; this.NB = res.n; this.inFront(view);
    const B = this.B, NB = this.NB;
    const axisW = this.isMobile() ? 70 : 74, axisH = 24, pw = W - axisW, ax = H - axisH;
    // the panes of the oscillators under the candles: at most two thirds of the chart together
    this.frame.clear(); const shown = this.shownInds(), low = shown.filter(x => INDS[x.kind].lower), want = low.map(x => Math.max(44, Math.min(0.6, x.h ?? (this.isMobile() ? 0.15 : 0.17)) * H)), sum = want.reduce((a, b) => a + b, 0), f = Math.min(1, Math.max(0, ax - Math.max(110, H * 0.34)) / (sum || 1)), ph = Math.round(ax - sum * f);
    if (view.end == null) { view.off = this.margin(); view.follow = true; }
    if (view.end == null || view.follow) view.end = NB - 1 + Math.min(view.off, this.maxOff(pw));
    const G = this.G = { pw, ph, ax, axisW, axisH, top: 0, bot: 0, ymin: 0, ymax: 1 };
    const K = st.look; ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
    const i0 = Math.max(0, Math.floor(this.iOfX(0)) - 1), i1 = Math.min(NB - 1, Math.ceil(this.iOfX(pw)) + 1);
    if (NB) { const i = Math.max(0, Math.min(NB - 1, Math.round(view.end as number))); this.front[this.viewKey()] = { g0: B[0].g, g1: B[NB - 1].g, g: B[i].g, i }; if (feed.edge && typeof st.tf === 'number') { if (i0 < Math.max(60, i1 - i0) / 2) feed.edge('old'); if (feed.still && i1 >= NB - 1) feed.edge('new'); } }
    const dry = !!feed.dry?.(), showVol = st.vol && st.type !== 'flow' && !dry, flowFoot = st.type === 'flow' ? 34 : 0;
    G.top = 28 + (st.topPad ?? 0); G.bot = ph - (showVol ? ph * 0.2 : 10) - flowFoot;
    this.trades = K.positions && this.cb.trades ? this.cb.trades() : []; this.switches = [];
    if (view.autoY) {
      let hi = -Infinity, lo = Infinity;
      const byClose = st.type === 'line' || st.type === 'area'; for (let i = i0; i <= i1; i++) { const b = B[i], h = byClose ? b.c : b.h, l = byClose ? b.c : b.l; if (h > hi) hi = h; if (l < lo) lo = l; }
      if (!isFinite(hi) && view.ymax > view.ymin + 1) { G.ymin = view.ymin; G.ymax = view.ymax; }   // blank screen: keep the last price range
      else {
        if (!isFinite(hi)) { hi = feed.spot() + 10; lo = feed.spot() - 10; }
        if (hi - lo < 4) { hi += 2; lo -= 2; }
        // an open trade's lines stay in sight, unless they are far away (0.35.0)
        if (this.trades.length) { const far = (hi - lo) * 0.9, a = hi, b = lo; for (const t of this.trades) for (const p of [t.level, t.tp?.level, t.sl?.level]) if (p != null) { if (p > hi && p < a + far) hi = p; else if (p < lo && p > b - far) lo = p; } }
        // room above and below the candles, as a share of the height (Settings › Canvas; 6% each unless changed)
        const up = K.top / 100, dn = K.bottom / 100, room = (hi - lo) / Math.max(0.2, 1 - up - dn) * ((1 - up - dn) < 0.2 ? 0.2 : 1); G.ymax = hi + room * (K.invert ? dn : up); G.ymin = lo - room * (K.invert ? up : dn); view.ymin = G.ymin; view.ymax = G.ymax;
      }
    } else { G.ymin = view.ymin; G.ymax = view.ymax; }
    this.sc = makeScale(K.scale, K.invert, G.ymin, G.ymax, G.top, G.bot); this.base = NB ? B[Math.max(0, Math.min(NB - 1, i0 + 1))].c : 1;
    const E = this.indEnv(i0, i1); { let y = ph; this.panes = low.map((ind, k) => { const top = Math.round(y), h = Math.round(y + want[k] * f) - top; y += want[k] * f; const [lo, hi] = paneRange(E, ind), a = top + 5, z = top + h - 5, w = hi - lo || 1; return { ind, top, h, lo, hi, y: (v: number) => a + (hi - v) / w * (z - a), v: (yy: number) => hi - (yy - a) / (z - a) * w }; }); }
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    if (K.bg2) { const g = ctx.createLinearGradient(0, 0, 0, ph); g.addColorStop(0, C.bg); g.addColorStop(1, K.bg2); ctx.fillStyle = g; ctx.fillRect(0, 0, pw, ph); }
    // the marks of the price axis: round prices, or round % when the scale counts in %
    const av = (p: number) => axisValue(K.scale, p, this.base), v0 = av(G.ymin), v1 = av(G.ymax), pstep = this.niceStep(v1 - v0, Math.max(3, (G.bot - G.top) / 60)), marks: number[] = [];
    for (let v = Math.ceil(v0 / pstep) * pstep; v <= v1 && marks.length < 60; v += pstep) marks.push(priceOfAxis(K.scale, v, this.base));
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
    if (K.hGrid) for (const p of marks) { const y = Math.round(this.yOfP(p)) + 0.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke(); }
    const lstep = Math.max(1, Math.ceil(90 / view.bw));
    // The first candle of a day always carries its date, like TradingView: with 75 candles a day the regular steps rarely fell on it (0.30.0).
    const tlabels: [number, string, boolean][] = [], intra = typeof st.tf === 'number'; let dayX = -1e9, i2 = i1; { const r = Math.ceil(this.iOfX(pw)); if (NB && r >= NB && this.coming(Math.min(MOST_AHEAD, r - NB + 1))) i2 = Math.min(r, NB - 1 + MOST_AHEAD); }      // i2: the last place, also after the last candle
    if (intra) for (let i = Math.max(1, i0); i <= i2; i++) { const a = this.slot(i - 1)!, b = this.slot(i)!; if (a.d !== b.d) { const x = Math.round(this.xOfI(i)) + 0.5; if (x - dayX > 60) { tlabels.push([x, this.timeLabel(b, true), true]); dayX = x; } } }
    const nd = tlabels.length; let k = 0;
    for (let i = Math.max(0, i0); i <= i2; i++) if (i % lstep === 0) {
      const x = Math.round(this.xOfI(i)) + 0.5; while (k < nd - 1 && tlabels[k + 1][0] <= x) k++;
      if (nd && (Math.abs(x - tlabels[k][0]) <= 60 || (k < nd - 1 && tlabels[k + 1][0] - x <= 60))) continue;   // no room next to a date
      const b = this.slot(i)!, was = this.slot(i - (intra ? 1 : lstep)), turn = !!was && (intra ? was.d !== b.d : st.tf === 'D' && this.feed.days[was.d].getFullYear() !== this.feed.days[b.d].getFullYear());      // the first label of a year says which one
      tlabels.push([x, this.timeLabel(b, turn, lstep >= (st.tf === 'W' ? 4 : 15)), false]);
    }
    tlabels.sort((p, q) => p[0] - q[0]);
    if (K.vGrid) for (const [x] of tlabels) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ph); ctx.stroke(); }
    if (K.breaks && intra) { ctx.save(); ctx.strokeStyle = K.breakColor ?? C.axis; ctx.globalAlpha = 0.7; ctx.setLineDash([4, 4]); let last = -1e9; for (let i = Math.max(1, i0); i <= i1; i++) if (B[i - 1].d !== B[i].d) { const x = Math.round(this.xOfI(i) - view.bw / 2) + 0.5; if (x - last < 6) continue; last = x; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ph); ctx.stroke(); } ctx.restore(); }
    if (showVol) {
      let mv = 1; for (let i = i0; i <= i1; i++) mv = Math.max(mv, B[i].v);
      const vh = ph * 0.18, bw = Math.max(1, view.bw * 0.7);
      for (let i = i0; i <= i1; i++) {
        const b = B[i], h = b.v / mv * vh; ctx.fillStyle = b.c >= b.o ? C.up : C.dn; ctx.globalAlpha = 0.35; ctx.fillRect(this.xOfI(i) - bw / 2, ph - h, bw, h);
        if (st.xray && b.stopV) { ctx.globalAlpha = 0.9; ctx.fillStyle = C.ink; const sh = b.stopV / mv * vh; ctx.fillRect(this.xOfI(i) - bw / 2, ph - sh, bw, sh); }
      }
      ctx.globalAlpha = 1;
    }
    const heat = st.heat && typeof st.tf === 'number' ? this.drawHeat(i0, i1) : null;
    const over = shown.filter(x => !INDS[x.kind].lower); drawOnPrice(E, over, true);
    if (st.type === 'flow') this.drawFlow(i0, i1, !!heat); else this.drawCandles(i0, i1);
    drawOnPrice(E, over, false);
    if (st.vwap && !dry && typeof st.tf === 'number') {
      ctx.strokeStyle = C.vwap; ctx.lineWidth = 1.5; ctx.beginPath(); let started = false, lastD: number | null = null;
      for (let i = i0; i <= i1; i++) {
        const b = B[i], idx = st.tf === 1 ? i : b.i1; if (idx == null) continue;
        const v = feed.vwapAt(idx), x = this.xOfI(i), y = this.yOfP(v);
        if (!started || b.d !== lastD) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y); lastD = b.d;
      }
      ctx.stroke();
    }
    // 0.48.1: off unless the user wants them (Chart settings), and up to the 1-hour chart: a day has an open and some news every time, so there every candle had a letter
    const letters = K.marks && typeof st.tf === 'number' && st.tf <= 60;
    if (letters || st.xray) for (let i = i0; i <= i1; i++) {
      const b = B[i]; if (!b.ev || !b.ev.length) continue;
      const x = this.xOfI(i); ctx.font = '600 11px Manrope, Inter, sans-serif'; ctx.textAlign = 'center';
      const pub = b.ev.includes('flash') ? 'F' : b.ev.includes('news') || b.ev.includes('bignews') ? 'N' : b.ev.includes('open') ? 'O' : '';
      if (pub && letters) { ctx.fillStyle = C.you; ctx.fillText(pub, x, Math.min(G.bot + 14, this.yOfP(b.l) + 14)); }   // N news, F flash move, O open
      if (st.xray && view.bw >= 5) { const k = ['push', 'absorb', 'ice', 'leak'].filter(e => b.ev!.includes(e)).pop(); if (k) { ctx.fillStyle = C.hf; ctx.fillText(({ push: 'P', absorb: 'A', ice: 'I', leak: 'L' } as any)[k], x, Math.max(10, this.yOfP(b.h) - 8)); } }
      ctx.textAlign = 'left';
    }
    const stops = st.xray && feed.isLive() && typeof st.tf === 'number' ? feed.stops() : null;
    if (stops) {
      const agg: Record<string, number> = {}; let mq = 1;
      stops.forEach(s => { if (s.trig < G.ymin || s.trig > G.ymax) return; const k = s.trig + '|' + s.s; agg[k] = (agg[k] || 0) + s.q; mq = Math.max(mq, agg[k]); });
      const wmax = Math.min(90, pw * 0.16), hh = Math.max(2, this.ppp() * 0.9);
      for (const k in agg) { const [p, s] = k.split('|').map(Number), len = agg[k] / mq * wmax; ctx.fillStyle = s < 0 ? C.dn : C.up; ctx.globalAlpha = 0.55; ctx.fillRect(pw - len, this.yOfP(p) - hh / 2, len, hh); }
      ctx.globalAlpha = 1; ctx.fillStyle = C.text; ctx.font = '11px Manrope, Inter, sans-serif'; ctx.textAlign = 'right'; ctx.fillText('Hidden stop orders (X-ray)', pw - 4, G.bot - 6); ctx.textAlign = 'left';
    }
    this.drawDrawings();
    if (K.hiLo) this.drawHiLo(i0, i1);
    const ov = this.cb.overlays ? this.cb.overlays() : [];
    ov.forEach(o => this.hline(o.p, o.color || C.you, o.dash || [], o.label));
    const lastP = feed.spot(), lb = B[NB - 1], lastCol = lb && lb.c >= lb.o ? C.up : C.dn;
    if (K.lastLine && lastP >= G.ymin && lastP <= G.ymax) { ctx.strokeStyle = lastCol; ctx.setLineDash([1, 2]); const y = Math.round(this.yOfP(lastP)) + 0.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke(); ctx.setLineDash([]); }
    ctx.restore();
    ctx.fillStyle = C.bg; ctx.fillRect(pw, 0, axisW, H); ctx.fillRect(0, ph, W, H - ph);
    ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(pw + 0.5, 0); ctx.lineTo(pw + 0.5, ax); ctx.moveTo(0, ax + 0.5); ctx.lineTo(pw, ax + 0.5); ctx.stroke();
    this.drawLowPanes(E, tlabels.map(t => t[0]));
    ctx.fillStyle = C.axis; ctx.font = '11px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle';
    if (K.axisText) ctx.fillStyle = K.axisText;
    for (const p of marks) { const y = this.yOfP(p); if (y > 8 && y < ph - 8) ctx.fillText(K.scale === 'percent' ? this.axisText(p) : K.scale === 'index' || pstep < 1 ? this.fmtP(av(p)) : this.fmt0(p), pw + 6, y); }
    ctx.textAlign = 'center';
    let lastX = -1e9; tlabels.forEach(([x, t, day]) => { if (x - lastX > 60 && x > 20 && x < pw - 10) { ctx.fillStyle = day ? C.text : K.axisText ?? C.axis; ctx.fillText(t, x, ax + axisH / 2); lastX = x; } });
    ctx.textAlign = 'left';
    this.axisMarks();
    const tags: AxisTag[] = [], tag = (p: number | undefined, col: string, txt?: string) => { if (p != null && p >= G.ymin && p <= G.ymax) tags.push({ y: this.yOfP(p), col, txt: txt ?? this.axisText(p) }); };      // drawn together, so that none covers another one (0.43.0)
    ov.forEach(o => tag(o.p, o.color || C.you, K.scale === 'linear' || K.scale === 'log' ? this.fmt0(o.p) : undefined));
    for (const d of this.visibleDrawings()) {                       // price tags for horizontal lines and the selected drawing
      if (isPatch(d.kind)) {                                           // selected patch: entry, TP and SL on the axis
        if (this.sel.length === 1 && d.id === this.sel[0]) { tag(d.pts[0].p, C.lbl); { const q = this.patchCols(d); tag(d.pts[1].p, q.tp); tag(d.pts[2].p, q.sl); } }
        continue;
      }
      const ps = d.kind === 'hline' || d.kind === 'hray' || d.kind === 'cross' ? [d.pts[0].p] : this.sel.length === 1 && d.id === this.sel[0] && !isFree(d.kind) && !isTimeOnly(d.kind) && d.pts.length < 9 ? d.pts.map(q => q.p) : [];
      for (const p of ps) tag(p, d.style.color);
    }
    for (const t of this.trades) if (!t.small || this.tradeSel === t.key || this.tradeHover?.key === t.key) for (const [p, col] of [[t.level, t.kind === 'order' ? '#2962ff' : C.you], [this.tradeDrag?.key === t.key && this.tradeDrag.what === 'tp' ? this.tradeDrag.level : t.tp?.level, TP_COL], [this.tradeDrag?.key === t.key && this.tradeDrag.what === 'sl' ? this.tradeDrag.level : t.sl?.level, SL_COL]] as [number | undefined, string][]) tag(p, col);
    const showLast = K.lastTag && lastP >= G.ymin && lastP <= G.ymax, cd = showLast && K.countdown ? this.countdown() : null;
    for (const t of placeTags(tags, showLast ? { y: this.yOfP(lastP), low: cd ? 27 : 9, txt: this.axisText(lastP) } : null)) this.axisTag(0, t.col, t.txt, false, t.y);
    if (showLast) {
      this.axisTag(lastP, lastCol, this.axisText(lastP));                                   // time left in the forming candle, like TradingView
      if (cd) { const y = this.yOfP(lastP) + 18; ctx.fillStyle = C.bg; ctx.fillRect(G.pw + 1, y - 9, G.axisW - 2, 18); ctx.fillStyle = lastCol; ctx.globalAlpha = 0.85; ctx.fillRect(G.pw + 1, y - 9, G.axisW - 2, 18); ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff'; ctx.font = '11px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle'; ctx.fillText(cd, G.pw + 5, y); }
    }
    if (this.pick && st.cross && st.cross.x < pw && st.cross.y < ax && NB) {      // choosing where a replay starts: what comes after is dimmed
      const bi = Math.max(0, Math.min(NB - 1, Math.round(this.iOfX(st.cross.x)))), x = Math.round(this.xOfI(bi) + view.bw / 2) + 0.5;
      ctx.save(); ctx.fillStyle = C.bg; ctx.globalAlpha = 0.65; ctx.fillRect(x, 0, Math.max(0, pw - x), ax); ctx.globalAlpha = 1;
      ctx.strokeStyle = '#2962ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ax); ctx.stroke();
      ctx.font = '600 11px Manrope, Inter, sans-serif'; ctx.textBaseline = 'middle'; const t = this.pickText, w = ctx.measureText(t).width + 14, lx = x + w + 6 < pw ? x + 6 : x - w - 6;
      ctx.fillStyle = '#2962ff'; ctx.fillRect(lx, 34, w, 20); ctx.fillStyle = '#fff'; ctx.fillText(t, lx + 7, 44); ctx.restore();
    }
    const ext = st.cross ? null : this.extCross(), cr = st.cross ?? ext;
    if (cr && cr.x < pw && !(cr.y >= ax)) {                              // y is no number when the other chart's pointer is not at a price
      const bi = this.lockG != null && !ext ? Math.floor(indexOfG(B, NB, this.lockG, this.span()) + 1e-6) : Math.round(this.iOfX(cr.x)), cx = this.xOfI(bi);
      let y = cr.y; const pane = this.panes.find(q => y >= q.top && y < q.top + q.h), here = Number.isFinite(y) && !pane;
      if (!ext && here && bi >= 0 && bi < NB) { const s = magnetPrice(B[bi], this.pOfY(y), this.magnetNow(), this.ppp()); if (s != null) y = this.yOfP(s); }
      ctx.strokeStyle = K.crossColor ?? C.cross; ctx.lineWidth = K.crossWidth; ctx.setLineDash(dashFor(K.cross, K.crossWidth)); ctx.beginPath(); ctx.moveTo(Math.round(cx) + 0.5, 0); ctx.lineTo(Math.round(cx) + 0.5, ax); if (Number.isFinite(y)) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(pw, Math.round(y) + 0.5); } ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
      if (pane) this.axisTag(0, C.lbl, this.fmtP(pane.v(y)), true, y); else if (here) this.axisTag(this.pOfY(y), C.lbl, this.axisText(tickP(this.pOfY(y))), true);
      if (heat && here && !ext && !this.drag && !this.tool) this.heatNote(heat);
      if (K.plus && here && !ext && !this.tool && !this.drag && !this.pointerTouch) this.drawPlus(y);
      const at = this.slot(bi); if (at) {      // after the last candle too: when the one of this place will stand there (0.64.0)
        const t = this.whenOf(at);
        ctx.font = '11px "JetBrains Mono", Consolas, monospace'; const tw = ctx.measureText(t).width + 12;
        ctx.fillStyle = C.lbl; ctx.fillRect(Math.min(pw - tw, Math.max(0, cx - tw / 2)), ax + 2, tw, axisH - 4);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(t, Math.min(pw - tw / 2, Math.max(tw / 2, cx)), ax + axisH / 2); ctx.textAlign = 'left';
      }
    }
    this.drawTradeLines();
    const ci = this.legend(); this.drawIndNames(E, shown, ci, heat); this.sayData(E, shown, ci);
    const lx = NB ? this.xOfI(NB - 1) : 0, away = NB > 0 && (lx > pw + view.bw / 2 || lx < 0); if (away !== this.away) { this.away = away; this.cb.onAway?.(away); }
  }
  /** The selected drawing on both axes (0.29.0, like TradingView): the price and time it covers, and the time of its ends. */
  private axisMarks() {
    const d = this.sel.length === 1 ? this.ds?.items[this.sel[0]] : null, { ctx, G } = this;
    if (!d || !this.showDrawings || !visibleOn(d, this.st.tf, this.ds!.folders) || isMark(d.kind) || isFree(d.kind)) return;
    const P = this.pxs(d), ys = P.map(q => q.y), xs = P.map(q => q.x), clampY = (y: number) => Math.max(0, Math.min(G.ph, y)), clampX = (x: number) => Math.max(0, Math.min(G.pw, x));
    ctx.save(); ctx.fillStyle = GRIP; ctx.globalAlpha = 0.2;
    if (!isTimeOnly(d.kind)) { const y0 = clampY(Math.min(...ys)), y1 = clampY(Math.max(...ys)); if (y1 > y0) ctx.fillRect(G.pw + 1, y0, G.axisW - 2, y1 - y0); }
    if (d.kind === 'hline' || d.pts.length > 8) { ctx.restore(); return; }
    const x0 = clampX(Math.min(...xs)), x1 = clampX(Math.max(...xs)); if (x1 > x0) ctx.fillRect(x0, G.ax + 1, x1 - x0, G.axisH - 2);
    ctx.globalAlpha = 1; ctx.font = '11px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const ends = [...new Map(P.map((q, i) => [Math.round(q.x), { x: q.x, g: d.pts[i].g }])).values()].sort((a, b) => a.x - b.x);
    let right = -1e9;
    for (const e of ends) {
      if (e.x < -40 || e.x > G.pw + 40) continue;
      const day = this.feed.days[Math.floor(e.g / this.feed.DAY)]; if (!day) continue;
      const t = typeof this.st.tf === 'number' ? `${this.feed.date(Math.round(e.g)).replace(/^0/, '')} ${this.feed.clock(Math.round(e.g))}` : `${day.getDate()} ${MON_[day.getMonth()]} '${two(day.getFullYear() % 100)}`, w = ctx.measureText(t).width + 10;
      let x = Math.max(w / 2, Math.min(G.pw - w / 2, e.x)); if (x - w / 2 < right + 2) x = right + 2 + w / 2; if (x + w / 2 > G.pw + 1) continue;
      right = x + w / 2;
      ctx.fillStyle = GRIP; ctx.fillRect(x - w / 2, G.ax + 3, w, G.axisH - 6); ctx.fillStyle = '#fff'; ctx.fillText(t, x, G.ax + G.axisH / 2 + 0.5);
    }
    ctx.restore();
  }
  /** Time left in the forming candle of this timeframe (sim clock; candles start at 09:15). Intraday and D only. */
  private countdown(): string | null {
    const sec = this.cb.sessionSeconds?.(); if (sec == null) return null;
    const tf = this.st.tf, last = this.B[this.NB - 1], full = this.feed.dayLen?.(last?.d ?? 0) ?? this.feed.DAY, n = tf === 'D' ? full : typeof tf === 'number' ? tf : 0; if (!n) return null;
    const lb = this.B[this.NB - 1], m = lb && typeof tf === 'number' ? lb.m : 0, end = Math.min(Math.floor(m / n) * n + n, full);      // of the last candle on the chart
    const left = end * 60 - sec; if (left <= 0) return null;                                    // it is finished (a replay that stands between two candles)
    const h = Math.floor(left / 3600), mm = Math.floor(left % 3600 / 60), ss = left % 60;
    const two = (x: number) => String(Math.floor(x)).padStart(2, '0');
    return h ? `${h}:${two(mm)}:${two(ss)}` : `${two(mm)}:${two(ss)}`;
  }
  /** Open trades and waiting orders (tradeLines.ts): painted, and remembered for the pointer. */
  private trades: TradeMark[] = []; private tradeAt: TradeLayout | null = null; private tradeHover: TradeHit | null = null; private tradeDrag: TradeDrag | null = null;
  tradeSel: string | null = null;
  /** The TP and SL switches of the patches of open trades (0.40.0). */
  private switches: PatchSwitch[] = []; private swBoxes: SwitchBox[] = []; private swHover: string | null = null;
  private drawTradeLines() {
    const { ctx, G } = this; this.swBoxes = this.switches.length ? layoutSwitches(ctx, this.switches, G, this.pointerTouch) : [];
    if (!this.trades.length) { this.tradeAt = null; this.tradeHover = null; if (this.swBoxes.length) this.paintSwitches(); return; }
    if (this.tradeSel && !this.trades.some(t => t.key === this.tradeSel)) this.tradeSel = null;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, G.pw, G.ph); ctx.clip();                      // over everything else, also the price line and the crosshair: they are read and pressed
    this.tradeAt = drawTrades(ctx, this.trades, G, this.C, { taken: this.swBoxes, right: this.st.look.plus && !this.pointerTouch ? 26 : 6, yOf: p => this.yOfP(p), xOfG: g => this.px({ g, p: 0 }).x, sel: this.tradeSel, hover: this.drag ? null : this.tradeHover, drag: this.tradeDrag, touch: this.pointerTouch }); ctx.restore(); if (this.swBoxes.length) this.paintSwitches();
  }
  private paintSwitches() { const { ctx, G } = this; ctx.save(); ctx.beginPath(); ctx.rect(0, 0, G.pw, G.ph); ctx.clip(); drawSwitches(ctx, this.swBoxes, this.C, this.drag ? null : this.swHover); ctx.restore(); }
  /** The price under the pointer for a trade's line: on the market's price step, at a candle's price when the magnet is on. */
  private tradeLevel(p: Pt, step: number) { const v = this.magnetY(p); return Math.round(Math.round(v / step) * step * 100) / 100; }
  private startTrade(p: Pt, h: TradeHit, touch: boolean) { this.drag = { k: 'trade', key: h.key, act: h.act, button: h.button, x0: p.x, y0: p.y, on: false, touch }; }
  private dragTrade(p: Pt) {
    const g = this.drag, t = this.trades.find(x => x.key === g.key); if (!t) { this.drag = null; this.tradeDrag = null; return; }
    if (!g.on) { if (Math.abs(p.y - g.y0) < (g.touch ? 8 : 4) || g.act === 'close' || g.act === 'tpx' || g.act === 'slx' || g.act === 'patch' || g.act === 'none' || !t.can) return; g.on = true; if (!g.touch) this.tradeSel = t.key; }
    const level = this.tradeLevel(p, t.step), what = g.act === 'entry' ? ((level - t.level) * t.dir > 0 ? 'tp' : 'sl') : g.act as 'tp' | 'sl' | 'price';      // from the entry line: towards profit a target, towards loss a stop
    this.tradeDrag = { key: t.key, what, level, all: what === 'price' && this.mods.shift };
  }
  private dropTrade(lost: boolean) {
    const g = this.drag, d = this.tradeDrag, t = this.trades.find(x => x.key === g.key); this.drag = null; this.tradeDrag = null; if (lost || !t) return;
    if (!g.on) {                                                       // a click: a button does its work, a line is selected
      if (g.act === 'close') this.cb.onTrade?.({ op: 'close', key: t.key }); else if (g.act === 'patch') this.cb.onTrade?.({ op: 'patch', key: t.key, on: true }); else if (g.act === 'tpx' || g.act === 'slx') this.cb.onTrade?.({ op: g.act === 'tpx' ? 'tp' : 'sl', key: t.key, level: null }); else if (g.button && (g.act === 'tp' || g.act === 'sl')) this.cb.onTrade?.({ op: g.act, key: t.key }); else { this.tradeSel = this.tradeSel === t.key ? null : t.key; if (this.sel.length) this.select(null); }
      return;
    }
    if (g.touch) this.tradeSel = null;                                  // the next swipe scrolls again; a tap takes the line up
    if (!d) return;
    if (d.what === 'price') { const by = d.level - t.level; this.cb.onTrade?.({ op: 'price', key: t.key, level: d.level, ...(d.all ? { tp: t.tp ? t.tp.level + by : undefined, sl: t.sl ? t.sl.level + by : undefined } : {}) }); return; }
    const x = t.at(d.what, d.level); if (x.bad) this.cb.onTradeNote?.(x.bad); else this.cb.onTrade?.({ op: d.what, key: t.key, level: d.level });
  }
  private axisTag(p: number, col: string, txt: string, cross?: boolean, at?: number) {
    const { ctx, G } = this, y = at ?? this.yOfP(p);
    ctx.fillStyle = col; ctx.fillRect(G.pw + 1, y - 9, G.axisW - 2, 18);
    ctx.fillStyle = inkOn(col); ctx.font = (cross ? '' : '600 ') + '11px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle'; ctx.fillText(txt, G.pw + 5, y);
  }
  private hline(p: number, col: string, dash: number[], label?: string) {
    const { ctx, G } = this;
    if (p < G.ymin || p > G.ymax) return; const y = Math.round(this.yOfP(p)) + 0.5;
    ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash(dash); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(G.pw, y); ctx.stroke(); ctx.setLineDash([]);
    if (label) { ctx.font = '11px Manrope, Inter, sans-serif'; const w = ctx.measureText(label).width + 10; ctx.fillStyle = col; ctx.fillRect(G.pw - w - 4, y - 9, w, 18); ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(label, G.pw - w + 1, y); }
  }
  private legend(): number {
    const { ctx, st, B, NB, C } = this;
    const cr = st.cross ?? this.extCross();
    const ci = cr && cr.x < this.G.pw ? (this.lockG != null && st.cross ? Math.floor(indexOfG(B, NB, this.lockG, this.span()) + 1e-6) : Math.round(this.iOfX(cr.x))) : NB - 1;
    const b = B[Math.max(0, Math.min(NB - 1, ci))]; if (!b) return -1;
    const prev = B[Math.max(0, Math.min(NB - 1, ci) - 1)], ch = prev ? b.c - prev.c : 0, col = b.c >= b.o ? C.up : C.dn;
    const name = typeof st.tf === 'number' ? tfName(st.tf) : '1' + st.tf;
    ctx.font = '12px Manrope, Inter, sans-serif'; ctx.textBaseline = 'middle';
    let x = 8; const y = 12;
    const put = (t: string, c: string) => { ctx.fillStyle = c; ctx.fillText(t, x, y); x += ctx.measureText(t).width + 6; };
    const K = st.look; if (K.sTitle) put(this.feed.label + ' · ' + name + (this.feed.isLive() || this.feed.still ? '' : ' · REPLAY'), C.text);
    const wide = !this.isMobile() || this.W > 420, d2 = this.fmt0;
    if (K.sOhlc && wide) { put('O', C.text); put(d2(b.o), col); put('H', C.text); put(d2(b.h), col); put('L', C.text); put(d2(b.l), col); put('C', C.text); put(d2(b.c), col); } else if (K.sOhlc) put('C ' + d2(b.c), col);
    if (K.sChange && wide) put(`${ch >= 0 ? '+' : ''}${d2(ch)}${prev && prev.c ? ` (${ch >= 0 ? '+' : '−'}${Math.abs(ch / prev.c * 100).toFixed(2)}%)` : ''}`, ch >= 0 ? C.up : C.dn);
    if (K.sVol && wide) { put('Vol', C.text); put(Math.round(b.v).toLocaleString('en-IN'), col); }
    if (K.sFlow && b.fp && b.buyV != null && b.sellV != null) put('Δ ' + (b.buyV - b.sellV >= 0 ? '+' : '') + (b.buyV - b.sellV), b.buyV >= b.sellV ? C.up : C.dn);
    return Math.max(0, Math.min(NB - 1, ci));
  }
  private drawCandles(i0: number, i1: number) {
    const { ctx, B, C } = this, K = this.st.look, type = this.st.type, bw = Math.max(1, Math.round(this.view.bw * 0.72)), half = Math.floor(bw / 2);
    if (i1 < i0) return;
    if (type === 'line' || type === 'area') {
      const col = K.line ?? '#2962ff'; ctx.beginPath(); for (let i = i0; i <= i1; i++) { const x = this.xOfI(i), y = this.yOfP(B[i].c); if (i === i0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke(); ctx.lineJoin = 'miter';
      if (type === 'area') { ctx.lineTo(this.xOfI(i1), this.G.ph); ctx.lineTo(this.xOfI(i0), this.G.ph); ctx.closePath(); const g = ctx.createLinearGradient(0, this.G.top, 0, this.G.ph); g.addColorStop(0, col); g.addColorStop(1, C.bg); ctx.globalAlpha = 0.22; ctx.fillStyle = g; ctx.fill(); ctx.globalAlpha = 1; }
      return;
    }
    const H: OHLC[] | null = type === 'ha' ? heikinAshi(B, i0, i1) : null, hollow = type === 'hollow', upB = K.upBorder ?? C.up, dnB = K.dnBorder ?? C.dn, upW = K.upWick ?? K.upBorder ?? C.up, dnW = K.dnWick ?? K.dnBorder ?? C.dn, edged = !!(K.upBorder || K.dnBorder);
    ctx.lineWidth = 1;
    for (let i = i0; i <= i1; i++) {
      const b: OHLC = H ? H[i - i0] : B[i], prev = i > 0 ? B[i - 1].c : b.o, up = hollow || K.byPrev ? b.c >= (i > 0 ? prev : b.o) : b.c >= b.o, x = Math.round(this.xOfI(i)), yo = this.yOfP(b.o), yc = this.yOfP(b.c), yh = this.yOfP(b.h), yl = this.yOfP(b.l), t = Math.min(yo, yc), h = Math.max(1, Math.abs(yc - yo));
      if (type === 'bar') { ctx.strokeStyle = up ? C.up : C.dn; const w = Math.max(1, half); ctx.lineWidth = bw >= 5 ? 2 : 1; const xx = bw >= 5 ? x : x + 0.5; ctx.beginPath(); ctx.moveTo(xx, yh); ctx.lineTo(xx, yl); ctx.moveTo(xx - w, yo); ctx.lineTo(xx, yo); ctx.moveTo(xx, yc); ctx.lineTo(xx + w, yc); ctx.stroke(); continue; }
      const open = hollow && b.c > b.o && bw > 2;                                              // hollow: nothing inside, so the wick stops at the body
      if (K.wick || bw < 3) { ctx.strokeStyle = up ? upW : dnW; ctx.beginPath(); if (open || !K.body) { ctx.moveTo(x + 0.5, yh); ctx.lineTo(x + 0.5, t); ctx.moveTo(x + 0.5, t + h); ctx.lineTo(x + 0.5, yl); } else { ctx.moveTo(x + 0.5, yh); ctx.lineTo(x + 0.5, yl); } ctx.stroke(); }
      if (K.body && !open) { ctx.fillStyle = up ? C.up : C.dn; ctx.fillRect(x - half, t, bw, h); }
      if (K.border && bw > 2 && (edged || open || !K.body)) { ctx.strokeStyle = up ? upB : dnB; const yy = Math.round(t) + 0.5, hh = Math.max(0, Math.round(t + h) - Math.round(t) - 1); if (hh < 1) { ctx.beginPath(); ctx.moveTo(x - half, yy); ctx.lineTo(x - half + bw, yy); ctx.stroke(); } else ctx.strokeRect(x - half + 0.5, yy, bw - 1, hh); }
    }
  }
  /** The highest and the lowest price on screen, written at their candles. */
  private drawHiLo(i0: number, i1: number) {
    const { ctx, B, C, G } = this; let h = -1, l = -1; for (let i = Math.max(0, i0 + 1); i <= i1; i++) { const x = this.xOfI(i); if (x < 0 || x > G.pw) continue; if (h < 0 || B[i].h > B[h].h) h = i; if (l < 0 || B[i].l < B[l].l) l = i; }
    if (h < 0) return; ctx.save(); ctx.font = '600 11px Manrope, Inter, sans-serif'; ctx.textBaseline = 'middle'; ctx.strokeStyle = ctx.fillStyle = C.text; ctx.lineWidth = 1;
    for (const [i, p, up] of [[h, B[h].h, true], [l, B[l].l, false]] as [number, number, boolean][]) { const x = this.xOfI(i), y = this.yOfP(p) + (up !== this.st.look.invert ? -7 : 7), t = `${up ? 'High' : 'Low'} ${this.fmtP(p)}`, w = ctx.measureText(t).width, right = x + 26 + w < G.pw; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (right ? 18 : -18), y); ctx.stroke(); ctx.fillText(t, right ? x + 22 : x - 22 - w, y); }
    ctx.restore();
  }
  /** The ⊕ at the crosshair's price, left of the axis: a click opens what can be done at that price (0.32.0, like TradingView). */
  private drawPlus(y: number) {
    const { ctx, G, C } = this, x = G.pw - 11; ctx.save(); ctx.fillStyle = C.lbl; ctx.beginPath(); ctx.roundRect(x - 9, y - 9, 20, 18, 3); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.moveTo(x - 2.8, y); ctx.lineTo(x + 2.8, y); ctx.moveTo(x, y - 2.8); ctx.lineTo(x, y + 2.8); ctx.stroke(); ctx.restore();
  }
  private heatMap = new HeatMap();
  private drawHeat(i0: number, i1: number): HeatShown | null {
    const { ctx, B, G, view, feed, st } = this, M = feed.bars(1).bars as unknown as { d: number; m: number }[], bg = this.C.bg, rgb = /^#([0-9a-f]{6})/i.exec(bg)?.[1], dark = !rgb || parseInt(rgb.slice(0, 2), 16) + parseInt(rgb.slice(2, 4), 16) + parseInt(rgb.slice(4, 6), 16) < 384;
    const v: HeatView = { bars: B as unknown as HeatView['bars'], minutes: M, i0: Math.max(0, i0), i1, per: st.tf as number, bw: view.bw, lo: G.ymin, hi: G.ymax, w: G.pw, h: G.bot - G.top, x: i => this.xOfI(i), y: p => this.yOfP(p), p: y => this.pOfY(y), dark, shift: st.type === 'flow' ? 0.5 : 0, tick: Math.round(feed.spot() * 20) + (feed.bars(1).n << 8) };
    const got = this.heatMap.draw(ctx, v), book = got && feed.isLive() ? feed.book?.() ?? null : null; if (book) this.heatMap.book(ctx, v, book, feed.spot(), got!.max, { up: this.C.up, dn: this.C.dn }); return got;
  }
  /** At the crosshair: how many lots stood there. */
  private heatNote(h: HeatShown) {
    const c = this.st.cross, { ctx, C, G } = this; if (!c || c.x > G.pw || c.y > G.ph) return; const at = h.at(c.x, c.y); if (!at) return; const p = (v: number) => v.toLocaleString('en-IN'), t = `${at.price === at.to ? '' : 'up to '}${at.lots} lot${at.lots === 1 ? '' : 's'} at ${at.price === at.to ? p(at.price) : `one price, ${p(at.price)} to ${p(at.to)}`}`;
    ctx.save(); ctx.font = '600 11px Manrope, Inter, sans-serif'; ctx.textBaseline = 'middle'; const w = ctx.measureText(t).width + 14, x = c.x + 14 + w < G.pw ? c.x + 14 : c.x - 14 - w, y = Math.max(12, c.y - 18); ctx.globalAlpha = 0.92; ctx.fillStyle = C.lbl; ctx.beginPath(); ctx.roundRect(x, y - 10, w, 20, 5); ctx.fill(); ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.fillText(t, x + 7, y + 0.5); ctx.restore();
  }
  private drawFlow(i0: number, i1: number, overHeat = false) {
    const { ctx, B, C, G, view } = this;
    const ppp = this.ppp();
    let row = 1; for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 250, 500]) { row = s; if (s * ppp >= 15) break; }
    const numbers = view.bw >= 62 && row * ppp >= 12;
    ctx.font = '11px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle';
    for (let i = i0; i <= i1; i++) {
      const b = B[i], xc = this.xOfI(i), x0 = xc - view.bw / 2 + 1, col = b.c >= b.o ? C.up : C.dn;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x0 + 3.5, this.yOfP(b.h)); ctx.lineTo(x0 + 3.5, this.yOfP(b.l)); ctx.stroke();
      ctx.fillRect(x0 + 1, Math.min(this.yOfP(b.o), this.yOfP(b.c)), 5, Math.max(1, Math.abs(this.yOfP(b.c) - this.yOfP(b.o))));
      if (!b.fp) { if (view.bw > 40 && i < this.NB - 1) { ctx.fillStyle = C.text; ctx.globalAlpha = 0.6; ctx.textAlign = 'center'; ctx.fillText('no flow data', xc + 3, this.yOfP(b.h) - 8); ctx.textAlign = 'left'; ctx.globalAlpha = 1; } continue; }
      const rows: Record<number, [number, number]> = {}; let mx = 1, poc: number | null = null, pv = 0;
      for (const k in b.fp) { const p = +k, key = Math.floor(p / row) * row, r = rows[key] || (rows[key] = [0, 0]); r[0] += b.fp[k as any][0]; r[1] += b.fp[k as any][1]; }
      for (const k in rows) { const t = rows[k][0] + rows[k][1]; if (t > mx) mx = t; if (t > pv) { pv = t; poc = +k; } }
      const cx0 = x0 + 9, cw = Math.max(2, view.bw - 12);
      for (const k in rows) {
        const p = +k, r = rows[k], yTop = Math.min(this.yOfP(p + row), this.yOfP(p)), yb = Math.max(this.yOfP(p), this.yOfP(p + row)), hh = Math.max(1, yb - yTop - 1), t = r[0] + r[1];
        if (overHeat) { ctx.fillStyle = C.bg; ctx.fillRect(cx0, yTop + 0.5, cw * (numbers ? 1 : t / mx), hh); }      // the numbers stay readable on the heatmap
        ctx.fillStyle = r[0] >= r[1] ? C.up : C.dn; ctx.globalAlpha = 0.12 + 0.5 * t / mx; ctx.fillRect(cx0, yTop + 0.5, cw * (numbers ? 1 : t / mx), hh); ctx.globalAlpha = 1;
        if (p === poc) { ctx.strokeStyle = C.poc; ctx.lineWidth = 1.2; ctx.strokeRect(cx0 + 0.5, yTop + 0.5, cw - 1, hh); }
        if (numbers) {
          const below = rows[p - row], above = rows[p + row];
          const buyImb = below && r[0] >= 3 * Math.max(1, below[1]) && r[0] >= 5, sellImb = above && r[1] >= 3 * Math.max(1, above[0]) && r[1] >= 5;
          const ym = yTop + hh / 2 + 0.5, mid = cx0 + cw / 2;
          // three times as many as the other side: that half is filled, and its number stands out
          if (sellImb) { ctx.fillStyle = C.dn; ctx.fillRect(cx0 + 1, yTop + 1.5, cw / 2 - 6, hh - 2); } if (buyImb) { ctx.fillStyle = C.up; ctx.fillRect(mid + 5, yTop + 1.5, cw / 2 - 6, hh - 2); }
          ctx.textAlign = 'right'; ctx.fillStyle = sellImb ? inkOn(C.dn) : C.text; ctx.fillText(String(r[1]), mid - 8, ym);
          ctx.textAlign = 'center'; ctx.fillStyle = C.text; ctx.fillText('×', mid, ym);
          ctx.textAlign = 'left'; ctx.fillStyle = buyImb ? inkOn(C.up) : C.text; ctx.fillText(String(r[0]), mid + 8, ym);
        }
      }
      ctx.textAlign = 'center';
      if (view.bw >= 34 && b.buyV != null && b.sellV != null) { const d = b.buyV - b.sellV; ctx.fillStyle = d >= 0 ? C.up : C.dn; ctx.fillText('Δ ' + (d >= 0 ? '+' : '') + d, xc, G.ph - 24); ctx.fillStyle = C.text; ctx.fillText('V ' + Math.round(b.v), xc, G.ph - 10); }
      ctx.textAlign = 'left';
    }
  }

  // ----- drawings -----
  private visibleDrawings(): Drawing[] {
    if (!this.ds || !this.showDrawings) return [];
    return this.ds.order().filter(d => visibleOn(d, this.st.tf, this.ds!.folders) && (this.st.look.closedBoxes || !d.patch?.closed || this.sel.includes(d.id))).map(d => this.asDragged(d));
  }
  /** While the target or stop of a trade is dragged by its own line, that side of its patch goes along (0.40.0). */
  private asDragged(d: Drawing): Drawing {
    const t = this.tradeDrag; if (!t || t.what === 'price' || !this.tradeOf(d) || d.patch!.pos!.key !== t.key) return d;
    return { ...d, pts: d.pts.map((q, i) => (i === (t.what === 'tp' ? 1 : 2) ? { g: q.g, p: t.level } : q)) };
  }
  private drawDrawings() {
    const list = this.visibleDrawings(); this.tags = []; this.tagPaint = [];
    if (this.creating) {
      const c = this.creating;
      const os0 = this.oneShot ?? this.defaultFor(c.kind);
      list.push({ ...(os0 ?? {}), id: '_new', kind: c.kind, pts: c.free ? c.pts : [...c.pts, c.cur], style: os0?.style ?? this.style, folder: null, hidden: false, locked: false, tfs: null, tf0: this.st.tf, created: '', updated: '' });
    }
    for (const d of list) this.drawOne(d, this.sel.includes(d.id) || d.id === '_new');
    for (const paint of this.tagPaint) { this.ctx.save(); paint(); this.ctx.restore(); }
    if (this.quick) {                                                 // quick measure: blue up, red down, like TradingView
      const q = this.quick, col = q.b.p >= q.a.p ? '#2962ff' : '#f23645';
      this.drawOne({ id: '_quick', kind: 'range', pts: [q.a, q.b], style: { color: col, width: 1, dash: false, fill: true }, folder: null, hidden: false, locked: false, tfs: null, tf0: this.st.tf, created: '', updated: '' }, false);
    }
    const box = this.area ?? this.zoomBox;
    if (box) {                                                        // selection by area (Ctrl + drag), or the part to zoom in to
      const { ctx } = this, a = box, x = Math.min(a.x0, a.x1), y = Math.min(a.y0, a.y1), w = Math.abs(a.x1 - a.x0), h = Math.abs(a.y1 - a.y0);
      ctx.save(); ctx.fillStyle = '#2962ff'; ctx.globalAlpha = 0.12; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 0.9; ctx.strokeStyle = '#2962ff'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w, h); ctx.restore();
    }
  }
  /** Black on a dark chart and white on a light one are painted in the chart's ink (0.48.1, look.ts seenOn): the drawing itself keeps its colour. */
  private inked(d: Drawing): Drawing {
    const { bg, ink } = this.C, see = (c: string) => seenOn(c, bg, ink), s = d.style, lv = (l?: Level[]) => (l?.some(x => see(x.color) !== x.color) ? l.map(x => ({ ...x, color: see(x.color) })) : l);
    const color = see(s.color), textColor = s.textColor && see(s.textColor), fillColor = s.fillColor && see(s.fillColor), levels = lv(d.levels), tlevels = lv(d.tlevels);
    return color === s.color && textColor === s.textColor && fillColor === s.fillColor && levels === d.levels && tlevels === d.tlevels ? d : { ...d, levels, tlevels, style: { ...s, color, textColor, fillColor } };
  }
  private drawOne(d0: Drawing, sel: boolean) {
    const d = this.inked(d0), { ctx, G } = this, s = d.style, P = this.pxs(d);
    ctx.save();
    const alpha = alphaOf(d);
    ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = s.width; ctx.setLineDash(dashOf(s)); ctx.globalAlpha = alpha;
    const line = (a: Pt, b: Pt) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); };
    const [a, b] = P;
    switch (d.kind) {
      case 'trend': line(d.extendLeft && b ? extendRay(b, a, G.pw, G.ph) : a, d.extendRight && b ? extendRay(a, b, G.pw, G.ph) : b); break;
      case 'ray': line(a, extendRay(a, b, G.pw, G.ph)); break;
      case 'arrow': {
        line(a, b); const ang = Math.atan2(b.y - a.y, b.x - a.x), L = 8 + s.width * 2;
        ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - L * Math.cos(ang - 0.45), b.y - L * Math.sin(ang - 0.45)); ctx.lineTo(b.x - L * Math.cos(ang + 0.45), b.y - L * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fill();
        break;
      }
      case 'hline': line({ x: 0, y: a.y }, { x: G.pw, y: a.y }); break;
      case 'hray': line(a, { x: G.pw, y: a.y }); break;
      case 'vline': line({ x: a.x, y: 0 }, { x: a.x, y: G.ph }); break;
      case 'rect': {
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = d.extend ? Math.max(0, G.pw - x) : Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        if (s.fill) { ctx.fillStyle = s.fillColor ?? s.color; ctx.globalAlpha = Math.max(0, Math.min(1, s.fillOpacity ?? 0.16)); ctx.fillRect(x, y, w, h); ctx.globalAlpha = alpha; ctx.fillStyle = s.color; }
        ctx.strokeRect(x, y, w, h); break;
      }
      case 'text': {
        const q = this.textBox(d, a); ctx.font = this.textFont(d); ctx.textBaseline = 'bottom';
        if (optOf(d, 'bg')) { ctx.globalAlpha = Math.max(0, Math.min(1, Number(optOf(d, 'bgo')) / 100)); ctx.fillStyle = String(optOf(d, 'bgc')); ctx.beginPath(); ctx.roundRect(q.x0 - 2, q.y0, q.x1 - q.x0 + 4, q.y1 - q.y0, 3); ctx.fill(); }      // 0.48.1
        ctx.globalAlpha = s.textOpacity ?? alpha; ctx.fillStyle = s.textColor ?? s.color;
        ctx.fillText(d.text || 'Text', a.x, a.y); ctx.globalAlpha = alpha;
        if (sel || this.hover?.id === d.id) { ctx.globalAlpha = sel ? 0.9 : 0.5; ctx.strokeStyle = GRIP; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.strokeRect(q.x0, q.y0, q.x1 - q.x0, q.y1 - q.y0); ctx.globalAlpha = alpha; }
        break;
      }
      case 'range': {
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        ctx.globalAlpha = 0.12; ctx.fillRect(x, y, w, h); ctx.globalAlpha = alpha;
        const xm = (a.x + b.x) / 2, ym = (a.y + b.y) / 2; line({ x: xm, y: a.y }, { x: xm, y: b.y }); if (w > 1) line({ x: a.x, y: ym }, { x: b.x, y: ym });
        ctx.setLineDash([]); const tip = (px: number, py: number, dx: number, dy: number) => { ctx.beginPath(); ctx.moveTo(px - dx * 6 - dy * 4, py - dy * 6 - dx * 4); ctx.lineTo(px, py); ctx.lineTo(px - dx * 6 + dy * 4, py - dy * 6 + dx * 4); ctx.stroke(); };
        if (h > 12) tip(xm, b.y, 0, Math.sign(b.y - a.y)); if (w > 12) tip(b.x, ym, Math.sign(b.x - a.x), 0);        // arrows from the first point to the second
        const dp = d.pts[1].p - d.pts[0].p, pct = dp / d.pts[0].p * 100;
        // bars and time from the same candles (the candle each end is in), so 19 bars on 5m read 1h 35m
        const i0 = Math.round(indexOfG(this.B, this.NB, d.pts[0].g, this.span())), i1 = Math.round(indexOfG(this.B, this.NB, d.pts[1].g, this.span()));
        const bars = Math.abs(i1 - i0), mins = gOfIndex(this.B, this.NB, i1, this.span()) - gOfIndex(this.B, this.NB, i0, this.span());
        const t = `${dp >= 0 ? '+' : '−'}${Math.abs(dp).toFixed(2)} (${dp >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(2)}%) · ${bars} bar${bars === 1 ? '' : 's'} · ${spanText(mins)}`;
        ctx.font = '600 11px Manrope, Inter, sans-serif'; ctx.setLineDash([]);
        const tw = ctx.measureText(t).width + 12, ty = dp >= 0 ? y - 22 : y + h + 4;
        ctx.fillStyle = s.color; ctx.fillRect(xm - tw / 2, ty, tw, 18); ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillText(t, xm, ty + 9); ctx.textAlign = 'left';
        break;
      }
      case 'fib': this.drawFib(d, a, b); break;
      case 'long': case 'short': this.drawPatch(d, sel); break;
      case 'gann': this.drawGann(d, a, b); break;
      default: this.paint(this.figure(d, P, sel));
    }
    if (this.hasLabel(d)) this.drawLabel(d, P);
    if (d.alert) this.drawBell(d, P);
    if (sel || (this.hover?.id === d.id && this.hover.z.k !== 'fill')) this.drawGrips(d);
    ctx.restore();
  }
  /** A bell on a line that rings: at its right end, or left of the axis when it runs on. */
  private drawBell(d: Drawing, P: Pt[]) {
    const { ctx, G, C } = this, [a, b] = P, on = d.kind === 'hline' || d.kind === 'hray' || (d.kind === 'rect' && d.extend), e = on || !b ? { x: G.pw - 34, y: a.y } : d.kind === 'rect' ? { x: Math.max(a.x, b.x) - 9, y: Math.min(a.y, b.y) } : a.x > b.x ? a : b, x = Math.max(12, Math.min(G.pw - 34, e.x + (on || d.kind === 'rect' ? 0 : 14))), y = e.y;
    ctx.save(); ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = C.bg; ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = ctx.fillStyle = d.style.color; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 4.5, y + 2.5); ctx.quadraticCurveTo(x - 3, y + 1, x - 3, y - 1.5); ctx.arc(x, y - 1.5, 3, Math.PI, 0); ctx.quadraticCurveTo(x + 3, y + 1, x + 4.5, y + 2.5); ctx.closePath(); ctx.fill(); ctx.beginPath(); ctx.arc(x, y + 3.6, 1.2, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  private hasLabel(d: Drawing) { return !!d.text && d.kind !== 'range' && !isPatch(d.kind) && !isMark(d.kind); }
  /** The tools of 0.31.0 (tools.ts): the same figure is painted and tested against the pointer. */
  private figure(d: Drawing, P: Pt[], sel: boolean): Fig { return figureOf(d, P, this.env(d), sel); }
  private memos = new Map<string, { key: string; val: unknown }>();
  // ----- indicators (0.32.0) -----
  private ic = new IndCache(); private panes: LowPane[] = []; private indSaid = ''; private frame = new Map<string, unknown>(); private lastMemo = new Map<string, { key: string; val: unknown }>();
  private shownInds() { return this.st.inds.filter(x => showsOn(x, this.st.tf)); }
  private indEnv(i0: number, i1: number): IndEnv {
    const feed = this.feed;
    return { ctx: this.ctx, C: this.C, feed, tf: this.st.tf, B: this.B, n: this.NB, i0, i1, bw: this.view.bw, pw: this.G.pw, ph: this.G.ph, xOfI: this.xOfI, yOfP: this.yOfP, cache: this.ic,
      coarse: m => (typeof this.st.tf !== 'number' ? { bars: this.B, n: this.NB } : feed.bars((m <= 12_000 ? 1 : m <= 60_000 ? 5 : this.st.tf) as TF)),
      // a volume profile is kept until its candles change; everything else (levels of the day) for one frame
      memo: <T,>(key: string, make: () => T): T => { if (key.startsWith('vp|')) { const m = this.lastMemo.get('vp'); if (m?.key === key) return m.val as T; const val = make(); this.lastMemo.set('vp', { key, val }); return val; } if (this.frame.has(key)) return this.frame.get(key) as T; const v = make(); this.frame.set(key, v); return v; } };
  }
  /** The names of the indicators with their values at the crosshair, under the first line and at the top of each pane. Its buttons are in the app. */
  private drawIndNames(E: IndEnv, shown: Indicator[], ci: number, heat: HeatShown | null) {
    const { ctx, G, C, st } = this, rows: { id: string; y: number }[] = []; let y = 30 + (st.topPad ? st.topPad + 9 : 0); ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    if (heat) { ctx.font = '600 11.5px Manrope, Inter, sans-serif'; ctx.fillStyle = C.text; ctx.globalAlpha = 0.95; ctx.fillText('Heatmap', 8, y); let x = 16 + ctx.measureText('Heatmap').width; HeatMap.strip(ctx, x, y - 4, 60, 8, heat.dark); x += 66; ctx.font = '11.5px "JetBrains Mono", Consolas, monospace'; ctx.fillText(`${heat.max}+ lots`, x, y); ctx.globalAlpha = 1; y += 18; }
    const names = [...st.inds.filter(x => !INDS[x.kind].lower && (x.hidden || showsOn(x, st.tf))).map(ind => ({ ind, y: 0, low: false })), ...this.panes.map(q => ({ ind: q.ind, y: q.top + 13, low: true }))];
    for (const r of names) {
      const at = r.low ? r.y : y; if (!r.low) { y += 18; if (at > G.ph - 12) continue; } rows.push({ id: r.ind.id, y: at }); const off = r.ind.hidden || !shown.includes(r.ind);
      ctx.font = '600 11.5px Manrope, Inter, sans-serif'; ctx.fillStyle = C.text; ctx.globalAlpha = off ? 0.45 : 0.95; const t = titleOf(r.ind) + (E.feed.dry?.() && (r.ind.kind === 'vpvr' || r.ind.kind === 'vwapb') ? ' by time (no volume)' : ''); ctx.fillText(t, 8, at); let x = 8 + ctx.measureText(t).width + 8; ctx.globalAlpha = 1; if (off || r.ind.kind === 'levels' || r.ind.kind === 'cpr') continue;
      ctx.font = '11.5px "JetBrains Mono", Consolas, monospace'; for (const v of valuesAt(E, r.ind, ci)) { const w = ctx.measureText(v.text).width; if (x + w > G.pw - 6) break; ctx.fillStyle = v.color; ctx.fillText(v.text, x, at); x += w + 9; }
    }
    ctx.restore(); const say = JSON.stringify(rows); if (say !== this.indSaid) { this.indSaid = say; this.cb.onIndRows?.(rows); }
  }
  /** An oscillator's pane: its own scale at the right, its lines, and the border that can be dragged. */
  private drawLowPanes(E: IndEnv, vx: number[]) {
    const { ctx, G, C } = this, K = this.st.look;
    for (const q of this.panes) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, q.top, G.pw, q.h); ctx.clip(); if (K.bg2) { ctx.fillStyle = K.bg2; ctx.fillRect(0, q.top, G.pw, q.h); }
      if (K.vGrid) { ctx.strokeStyle = C.grid; ctx.lineWidth = 1; for (const x of vx) { ctx.beginPath(); ctx.moveTo(x, q.top); ctx.lineTo(x, q.top + q.h); ctx.stroke(); } }
      drawPane(E, q); ctx.restore();
      ctx.strokeStyle = C.axis; ctx.globalAlpha = 0.45; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, q.top + 0.5); ctx.lineTo(this.W, q.top + 0.5); ctx.stroke(); ctx.globalAlpha = 1;
      const step = this.niceStep(q.hi - q.lo, Math.max(2, q.h / 34)); ctx.font = '11px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle'; ctx.fillStyle = K.axisText ?? C.axis;
      for (let v = Math.ceil(q.lo / step) * step; v <= q.hi + 1e-9; v += step) { const y = q.y(v); if (y > q.top + 8 && y < q.top + q.h - 7) ctx.fillText(step >= 1 ? this.fmt0(v) : this.fmtP(v), G.pw + 6, y); }
      const used: number[] = []; for (const v of valuesAt(E, q.ind, this.NB - 1)) if (Number.isFinite(v.v)) { const y = Math.max(q.top + 9, Math.min(q.top + q.h - 9, q.y(v.v))); if (used.some(u => Math.abs(u - y) < 17)) continue; used.push(y); this.axisTag(0, v.color, this.fmtP(v.v), false, y); }
    }
  }
  /** What the data window shows for the candle under the crosshair, or the last one. */
  private sayData(E: IndEnv, shown: Indicator[], ci: number) {
    if (!this.cb.onData || !this.cb.wantsData?.()) return; const { B, NB, feed, st } = this, i = Math.max(0, Math.min(NB - 1, ci)), b = B[i]; if (!b) { this.cb.onData({ when: '', bar: null, rows: [] }); return; }
    const pc = i > 0 ? B[i - 1].c : b.o, rows = shown.map(x => ({ id: x.id, title: titleOf(x), vals: valuesAt(E, x, i).map(v => ({ label: v.label, text: v.text, color: v.color })) }));
    if (st.vwap && !feed.dry?.() && typeof st.tf === 'number') { const k = st.tf === 1 ? i : b.i1; if (k != null) rows.unshift({ id: 'vwap', title: 'VWAP', vals: [{ label: 'VWAP', text: this.fmtP(feed.vwapAt(k)), color: this.C.vwap }] }); }
    this.cb.onData({ when: this.whenOf(b, ' '), bar: { o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, ch: b.c - pc, pct: pc ? (b.c / pc - 1) * 100 : 0, delta: b.fp && b.buyV != null && b.sellV != null ? b.buyV - b.sellV : null }, rows });
  }
  private env(d: Drawing): FigEnv {
    const G = this.G, sp = this.span(), feed = this.feed;
    return { w: G.pw, h: G.ph, top: G.top, bg: this.C.bg, ink: this.C.ink, axis: this.C.axis,
      xOfG: g => this.xOfI(indexOfG(this.B, this.NB, g, sp)), xOfI: this.xOfI, yOfP: this.yOfP, iOfG: g => indexOfG(this.B, this.NB, g, sp), gOfI: i => gOfIndex(this.B, this.NB, i, sp),
      i0: Math.max(0, Math.floor(this.iOfX(0))), i1: Math.min(this.NB - 1, Math.ceil(this.iOfX(G.pw))), span0: tfMinutes(d.tf0),
      bars: { bars: this.B, n: this.NB }, m1: () => feed.bars(1) as BarSet,
      coarse: m => feed.bars((m <= 30_000 ? 1 : m <= 150_000 ? 5 : m <= 400_000 ? 15 : 60) as TF) as BarSet,        // a long range does not need every minute
      measure: (font, t) => { this.ctx.font = font; return this.ctx.measureText(t).width; }, price: this.fmtP,
      memo: <T,>(key: string, make: () => T): T => { const k = this.st.tf + key, m = this.memos.get(d.id); if (m?.key === k) return m.val as T; const val = make(); if (this.memos.size > 60) this.memos.clear(); this.memos.set(d.id, { key: k, val }); return val; } };
  }
  private paint(f: Fig) {
    const { ctx } = this;
    for (const q of f.prims) {
      if (q.k === 'box') { ctx.globalAlpha = q.alpha; ctx.fillStyle = q.color; ctx.fillRect(q.x, q.y, q.w, q.h); continue; }
      if (q.k === 'text') {
        ctx.globalAlpha = 1; ctx.font = q.font; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const w = ctx.measureText(q.t).width, x = q.align === 'center' ? q.x - w / 2 : q.align === 'right' ? q.x - w : q.x, pad = q.pad ?? 0, h = 16;
        if (q.bg) { ctx.globalAlpha = q.bgAlpha ?? 1; ctx.fillStyle = q.bg; ctx.fillRect(x - pad, q.y - h / 2 - 0.5, w + pad * 2, h); ctx.globalAlpha = 1; }
        ctx.fillStyle = q.color; ctx.fillText(q.t, x, q.y + 0.5); continue;
      }
      if (q.pts.length < 1) continue;
      ctx.beginPath(); ctx.moveTo(q.pts[0].x, q.pts[0].y);
      if (q.smooth && q.pts.length > 2) { for (let i = 1; i < q.pts.length - 1; i++) ctx.quadraticCurveTo(q.pts[i].x, q.pts[i].y, (q.pts[i].x + q.pts[i + 1].x) / 2, (q.pts[i].y + q.pts[i + 1].y) / 2); ctx.lineTo(q.pts[q.pts.length - 1].x, q.pts[q.pts.length - 1].y); }
      else for (let i = 1; i < q.pts.length; i++) ctx.lineTo(q.pts[i].x, q.pts[i].y);
      if (q.close) ctx.closePath();
      if (q.fill) { ctx.globalAlpha = q.fillAlpha ?? 0.16; ctx.fillStyle = q.fill; ctx.fill(); }
      if (q.color && q.width) { ctx.globalAlpha = q.alpha ?? 1; ctx.strokeStyle = q.color; ctx.lineWidth = q.width; ctx.setLineDash(q.dash ?? []); ctx.lineJoin = ctx.lineCap = q.smooth ? 'round' : 'miter' as CanvasLineJoin & CanvasLineCap; if (!q.smooth) { ctx.lineJoin = 'round'; ctx.lineCap = 'butt'; } ctx.stroke(); }
    }
    ctx.globalAlpha = 1; ctx.textAlign = 'left'; ctx.setLineDash([]);
  }
  /** The points of a drawing: round ones for its ends and corners, small squares in the middle of a box's sides (the whole side can
   *  be dragged, the square only shows it). Grey when it is locked. They also show while the mouse is on its lines (0.29.0). */
  private drawGrips(d: Drawing) {
    const { ctx } = this, S = this.shapeOf(d), locked = d.id !== '_new' && !!this.ds && isLocked(d, this.ds.folders), col = locked ? this.C.axis : GRIP, z = this.hover?.id === d.id ? this.hover.z : null;
    ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = this.C.bg; ctx.strokeStyle = col;
    if (!locked && d.kind !== 'fib') for (const e of S.sides) {
      const len = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y), on = z?.k === 'edge' && z.e === e.e;
      if (len < 48 && !on) continue;
      const x = (Math.max(0, Math.min(this.G.pw, e.a.x)) + Math.max(0, Math.min(this.G.pw, e.b.x))) / 2, y = (e.a.y + e.b.y) / 2;
      if (S.grips.some(q => Math.hypot(q.x - x, q.y - y) < 14)) continue;
      ctx.lineWidth = on ? 2.2 : 1.5; ctx.beginPath(); ctx.roundRect(x - 4, y - 4, 8, 8, 2); ctx.fill(); ctx.stroke();
    }
    for (const q of S.grips) { const on = z?.k === 'grip' && z.h === q.h; ctx.lineWidth = on ? 2.4 : 1.8; ctx.beginPath(); ctx.arc(q.x, q.y, on ? 6 : 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  }
  /** Long/Short patch: TP zone, SL zone and entry line from start to end. Selected: labels with ₹, contract chip,
   *  average TP/SL times and the time ruler. Not selected: light colour and a small tag (design "Real desk"). */
  private patchBox(d: Drawing) {
    const E = d.pts[0], T = d.pts[1], S = d.pts[2], a = this.px(E).x, b = this.px(T).x, x0 = Math.min(a, b), out = this.endedAt(d); let x1 = Math.max(a, b);
    if (out != null) { const bw = this.view.bw, x = this.xOfI(Math.floor(indexOfG(this.B, this.NB, out, this.span()) + 1e-6)) + bw / 2; x1 = Math.max(x0 + Math.max(7, bw), Math.min(x1, x)); }
    const yE = this.yOfP(E.p), yT = this.yOfP(T.p), yS = this.yOfP(S.p);
    return { x0, x1, yE, yT, yS, top: Math.min(yT, yS), bot: Math.max(yT, yS) };
  }
  /** A closed trade's patch ends where the trade ended (0.30.0), so finished trades do not cover the chart up to 15:15. Selected it
   *  shows its whole plan. null: not closed, or closed before this was remembered. */
  private endedAt(d: Drawing): number | null { return d.patch?.closed && d.patch.pos?.out != null && !this.sel.includes(d.id) ? d.patch.pos.out : null; }
  /** Small tags drawn in this frame: a new one goes below the ones already there instead of over them. */
  private tags: Box[] = [];
  private tagPaint: (() => void)[] = [];
  /** The two colours of a patch (0.48.1): its own, else the default the user saved for that direction, else green and red. */
  private patchCols(d: Drawing) { const own = this.toolDefaults[d.kind]?.opt, of = (k: 'tp' | 'sl', def: string) => seenOn(String(d.opt?.[k] ?? own?.[k] ?? def), this.C.bg, this.C.ink); return { tp: of('tp', TP_COL), sl: of('sl', SL_COL) }; }
  private drawPatch(d: Drawing, sel: boolean) {
    const { ctx, C } = this, b = this.patchBox(d), col2 = this.patchCols(d), v = this.patchView?.(d) ?? null, inTrade = !!d.patch?.inTrade;
    const a = inTrade || sel ? 1 : 0.6, w = Math.max(1, b.x1 - b.x0);
    ctx.setLineDash([]);
    // 0.40.0: a side that is only drawn is faded with a dashed edge; one with a real order is solid (and its switch says LIVE); a trade that is over looks as before
    const zone = (y: number, col: string, live: boolean | null) => {
      const top = Math.min(b.yE, y), h = Math.abs(y - b.yE); ctx.fillStyle = ctx.strokeStyle = col; ctx.lineWidth = 1;
      ctx.globalAlpha = live === null ? a * (sel ? 0.24 : 0.13) : live ? (sel ? 0.3 : 0.22) : sel ? 0.12 : 0.075; ctx.fillRect(b.x0, top, w, h);
      if (live === null) { if (sel) { ctx.globalAlpha = 0.85; ctx.strokeRect(b.x0 + 0.5, top + 0.5, w - 1, Math.max(0, h - 1)); } return; }
      ctx.globalAlpha = live ? 1 : sel ? 0.9 : 0.6; if (!live) ctx.setLineDash([4, 4]); ctx.strokeRect(b.x0 + 0.5, top + 0.5, w - 1, Math.max(0, h - 1)); ctx.setLineDash([]);
      if (live) { ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(b.x0, y); ctx.lineTo(b.x1, y); ctx.stroke(); ctx.lineWidth = 1; }
    };
    const L = v?.live, slCol = v?.slLock ? '#ffb020' : col2.sl, over = !!d.patch?.closed;
    zone(b.yT, col2.tp, over ? null : !!L?.tp); zone(b.yS, slCol, over ? null : !!L?.sl);
    if (L) for (const [kind, y] of [['tp', b.yT], ['sl', b.yS]] as const) this.switches.push({ id: d.id, key: L.key, kind, x: b.x0, y, live: L[kind], busy: kind === 'tp' ? L.busyTp : L.busySl, can: L.can, ...(kind === 'sl' && v?.slLock && L.sl ? { lock: true } : {}) });
    const decided = this.patchProgressDraw(d, b, v, sel);
    ctx.globalAlpha = a;
    if (!v?.linked) {                                                                              // entry line (a position draws its own)
      ctx.strokeStyle = sel ? C.ink : C.axis; ctx.lineWidth = sel ? 1.5 : 1;
      ctx.beginPath(); ctx.moveTo(b.x0, b.yE); ctx.lineTo(b.x1, b.yE); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (!v) return;
    ctx.font = '600 10.5px Manrope, Inter, sans-serif'; ctx.textBaseline = 'middle';
    if (!sel) {                                                                                       // small tag under the patch
      const done = v.closed && v.result, warn = v.warn && !v.closed, t0 = v.pid + (decided === 'tp' ? ' TP ✓' : decided === 'sl' ? ' SL ✗' : decided ? ' TP+SL' : '') + (warn ? ' ⚠' : '') + (done ? ' ' : v.closed ? ' closed' : v.inTrade ? '' : ' idea'), t1 = done ? v.result!.text : '';
      const w0 = ctx.measureText(t0).width, tw = w0 + ctx.measureText(t1).width + 10, x = Math.max(0, Math.min(b.x0, this.G.pw - tw)), free = (y: number) => !this.tags.some(q => x < q.x1 + 2 && x + tw > q.x0 - 2 && y < q.y1 + 1 && y + 16 > q.y0 - 1);
      let y = b.bot + 4; for (let k = 0; k < 8 && !free(y); k++) y += 17; if (!free(y) || y > this.G.ph - 16) { y = b.top - 20; for (let k = 0; k < 8 && !free(y); k++) y -= 17; } if (!free(y)) return;
      this.tags.push({ x0: x, y0: y, x1: x + tw, y1: y + 16 });
      this.tagPaint.push(() => {                                                                      // on top of all patches: another trade's box lay over the ₹
        ctx.font = '600 10.5px Manrope, Inter, sans-serif'; ctx.textBaseline = 'middle'; ctx.setLineDash([]);
        ctx.fillStyle = C.bg; ctx.globalAlpha = 0.9; ctx.fillRect(x, y, tw, 16); ctx.globalAlpha = 1;
        ctx.strokeStyle = warn ? '#ffb020' : done ? (v.result!.up ? TP_COL : SL_COL) : C.lbl; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, tw - 1, 15);
        ctx.fillStyle = C.text; ctx.fillText(t0, x + 5, y + 8); if (done) { ctx.fillStyle = v.result!.up ? TP_COL : SL_COL; ctx.fillText(t1, x + 5 + w0, y + 8); }
      });
      return;
    }
    const mono = '600 11px "JetBrains Mono", Consolas, monospace';
    const label = (yZone: number, l1: string, l2: string, pos: boolean, col: string) => {        // two lines in the middle of a zone
      const top = Math.min(b.yE, yZone), h = Math.abs(yZone - b.yE), inside = h >= 34;
      const cy = inside ? top + h / 2 : (yZone < b.yE ? top - 20 : top + h + 20);
      ctx.font = mono; const tw = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width) + 14;
      const x = Math.max(b.x0 + 2, Math.min(b.x0 + w / 2 - tw / 2, this.G.pw - tw - 4));
      ctx.fillStyle = C.bg; ctx.globalAlpha = 0.82; ctx.fillRect(x, cy - 17, tw, 34); ctx.globalAlpha = 1;
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, cy - 16.5, tw - 1, 33);
      ctx.textAlign = 'center'; ctx.fillStyle = C.ink; ctx.fillText(l1, x + tw / 2, cy - 7);
      ctx.fillStyle = pos ? TP_COL : SL_COL; ctx.fillText(l2, x + tw / 2, cy + 8); ctx.textAlign = 'left';
    };
    for (const [g, yZ, col] of [[v.tpAvgG, b.yT, col2.tp], [v.slAvgG, b.yS, col2.sl]] as [number | null, number, string][]) {   // average time to TP / SL
      if (g == null) continue; const x = this.px({ g, p: 0 }).x; if (x <= b.x0 || x >= b.x1) continue;
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, b.yE); ctx.lineTo(x, yZ); ctx.stroke(); ctx.setLineDash([]);
    }
    label(b.yT, v.tpL1, v.tpL2, v.tpPos, col2.tp); label(b.yS, v.slL1, v.slL2, v.slPos, col2.sl);
    ctx.font = '700 10.5px Manrope, Inter, sans-serif';                                              // contract chip on the entry line
    const mode = ` ${v.chipMode} `, cw = ctx.measureText(v.chip).width + ctx.measureText(mode).width + 22, cx = v.live ? Math.max(4, Math.min(b.x0 + 4, this.G.pw - cw - 4)) : b.x0 + 4, cy = v.live ? Math.max(this.G.top + 12, b.top - 15) : b.yE;      // a trade has its own line and label at the entry: there the chip is a title over the patch
    ctx.fillStyle = C.bg; ctx.fillRect(cx, cy - 10, cw, 20);
    ctx.strokeStyle = '#7c6cff'; ctx.lineWidth = 1; ctx.setLineDash(v.isDefault ? [4, 3] : []); ctx.strokeRect(cx + 0.5, cy - 9.5, cw - 1, 19); ctx.setLineDash([]);
    ctx.fillStyle = C.ink; ctx.fillText(v.chip, cx + 7, cy);
    const mx = cx + 12 + ctx.measureText(v.chip).width, mw = ctx.measureText(mode).width;
    ctx.fillStyle = v.chipMode === 'AUTO' ? 'rgba(8,153,129,0.25)' : 'rgba(124,108,255,0.3)'; ctx.fillRect(mx, cy - 7, mw, 14);
    ctx.fillStyle = C.ink; ctx.fillText(mode, mx, cy);
    ctx.font = '600 10.5px "JetBrains Mono", Consolas, monospace'; ctx.fillStyle = C.axis;            // the time ruler
    ctx.fillText(v.ruler, b.x0, b.bot + 13);
  }
  /** Where the market has got to inside a patch (0.13.1). Decided by 1-minute bars (patchProgress), drawn on this timeframe:
   *  - a "water level" in the TP zone and in the SL zone: the furthest NIFTY has reached since the entry, as a rising step line
   *    with a soft fill from the entry (brighter near the level), so the patch shows how far the market got and when;
   *  - while it runs: a "now" line through the patch, NIFTY now to the patch end, and how far it is to TP or SL in %;
   *  - when TP or SL trades first: that line lights up with a badge, and the rest of the patch dims (it no longer counts);
   *  - before price trades at the entry of an idea patch: nothing fills, the panel says "entry pending". */
  private patchProgressDraw(d: Drawing, b: { x0: number; x1: number; yE: number; yT: number; yS: number; top: number; bot: number }, v: PatchView | null, sel: boolean): 'tp' | 'sl' | 'both' | null {
    const { ctx, C } = this, feed = this.feed, col2 = this.patchCols(d);
    const geo = sinceFill(geoOf(d.kind as 'long' | 'short', d.pts), d.patch), up = geo.side === 'long', dir = up ? 1 : -1, out = this.endedAt(d); if (out != null) geo.g1 = Math.min(geo.g1, Math.max(geo.g0 + 1, out + 1));      // what came after the exit does not count
    const m1 = feed.bars(1 as TF), last1 = m1.bars[m1.n - 1]; if (!last1) return null;
    const lo1 = lowerG(m1.bars, m1.n, geo.g0), hi1 = lowerG(m1.bars, m1.n, geo.g1);
    if (lo1 >= m1.n || lo1 >= hi1) return null;                                                // the patch has not started yet
    const running = last1.g >= geo.g0 && last1.g < geo.g1;
    const pr = patchProgress(geo, m1.bars.slice(lo1, hi1), !!v?.linked || !!d.patch?.pos, running ? feed.spot() : null, this.tradeOf(d));
    if (out != null) { pr.decided = d.patch!.pos!.how ?? null; pr.gHit = pr.decided ? Math.min(geo.g1 - 1, out) : null; pr.nowPct = null; }      // a closed trade: what really closed it
    if (!pr.started) {
      if (sel) { ctx.font = '600 10.5px Manrope, Inter, sans-serif'; ctx.fillStyle = C.axis; ctx.textBaseline = 'bottom'; ctx.fillText(`entry pending · ${ptsText(Math.abs(feed.spot() - geo.en))} pts away`, b.x0 + 6, b.yE - 12); }
      return null;
    }
    const sp = this.span(), B = this.B, NB = this.NB, bw = this.view.bw;
    const iE = Math.max(0, Math.floor(indexOfG(B, NB, pr.gEntry as number, sp)));
    const iEnd = Math.min(NB - 1, Math.floor(indexOfG(B, NB, (pr.gHit ?? Math.min(geo.g1 - 1, last1.g)), sp)));
    const dark = parseInt(C.bg.slice(1, 3), 16) < 128, a = Math.abs(geo.tp - geo.en), bb = Math.abs(geo.sl - geo.en);
    const xHitEnd = iEnd >= iE ? Math.min(b.x1, this.xOfI(iEnd) + bw / 2) : b.x0;
    // the two water levels, step by step on this timeframe's candles (capped at TP / SL, after the entry, until the hit)
    for (const [dist, toward, col, lvl] of [[a, 1, col2.tp, geo.tp], [bb, -1, col2.sl, geo.sl]] as [number, number, string, number][]) {
      if (iEnd < iE || !(dist > 0) || (lvl - geo.en) * dir * toward <= 0) continue;                       // a stop beyond the entry (or a target before it) has no way to fill
      let run = 0; const steps: [number, number, number][] = [];
      for (let i = iE; i <= iEnd; i++) {
        const x = B[i]; if (!x) continue;
        const reach = toward > 0 ? (up ? x.h - geo.en : geo.en - x.l) : (up ? geo.en - x.l : x.h - geo.en);
        run = Math.min(dist, Math.max(run, reach));
        const xa = Math.max(b.x0, this.xOfI(i) - bw / 2), xb = Math.min(b.x1, this.xOfI(i) + bw / 2);
        if (xb > xa) steps.push([xa, xb, run]);
      }
      if (!steps.length || run <= 0) continue;
      const yOf = (r: number) => this.yOfP(geo.en + dir * toward * r);
      ctx.save();
      ctx.beginPath(); ctx.moveTo(steps[0][0], b.yE);
      for (const [xa, xb, r] of steps) { ctx.lineTo(xa, yOf(r)); ctx.lineTo(xb, yOf(r)); }
      ctx.lineTo(steps[steps.length - 1][1], b.yE); ctx.closePath();
      const yL = this.yOfP(lvl), gr = ctx.createLinearGradient(0, b.yE, 0, yL), soft = d.patch?.closed || (toward > 0 ? v?.live?.tp : v?.live?.sl) ? 1 : 0.5;      // softer where nothing happens at the level
      gr.addColorStop(0, col + '1f'); gr.addColorStop(1, col + (sel ? 'cc' : '99')); ctx.globalAlpha = soft;
      ctx.globalCompositeOperation = dark ? 'screen' : 'source-over'; ctx.fillStyle = gr; ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.beginPath(); ctx.moveTo(steps[0][0], b.yE);                                      // the level line itself
      for (const [xa, xb, r] of steps) { ctx.lineTo(xa, yOf(r)); ctx.lineTo(xb, yOf(r)); }
      ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.95 * soft; ctx.shadowColor = col; ctx.shadowBlur = dark ? 6 * soft : 0; ctx.stroke(); ctx.globalAlpha = 0.95;
      if (sel) {                                                                            // how far it got, at the end of the level
        const [, xb, r] = steps[steps.length - 1], t = `max ${Math.round(r / dist * 100)}%`;
        ctx.shadowBlur = 0; ctx.font = '700 10px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = toward > 0 === up ? 'bottom' : 'top';
        ctx.fillStyle = col; ctx.fillText(t, Math.min(xb + 4, b.x1 - ctx.measureText(t).width - 3), yOf(r) + (ctx.textBaseline === 'bottom' ? -2 : 2));
      }
      ctx.restore();
    }
    // first touch of the entry
    if (!v?.linked && pr.gEntry != null) { const x = this.px({ g: pr.gEntry, p: geo.en }).x; ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(x, b.yE, 2.5, 0, Math.PI * 2); ctx.fill(); }
    if (pr.decided) {                                                                       // decided: the line that traded lights up, the rest dims
      const col = pr.decided === 'tp' ? TP_COL : pr.decided === 'sl' ? SL_COL : '#ffb020', y = pr.decided === 'sl' ? b.yS : b.yT;
      ctx.save(); ctx.fillStyle = C.bg; ctx.globalAlpha = 0.45; ctx.fillRect(xHitEnd, b.top, Math.max(0, b.x1 - xHitEnd), b.bot - b.top); ctx.restore();
      ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.shadowColor = col; ctx.shadowBlur = 8;
      const lines = pr.decided === 'both' ? [b.yT, b.yS] : [y];
      for (const yy of lines) { ctx.beginPath(); ctx.moveTo(b.x0, yy); ctx.lineTo(xHitEnd, yy); ctx.stroke(); }
      if (out != null && !sel) { ctx.restore(); return pr.decided; }                        // a closed trade: its tag says "TP ✓ +₹540", the time comes with a click
      ctx.shadowBlur = 0; ctx.font = '700 10.5px Manrope, Inter, sans-serif'; ctx.textBaseline = 'middle';
      const t = pr.decided === 'both' ? 'TP and SL in one minute' : `${pr.decided === 'tp' ? 'TP' : 'SL'} hit ${this.feed.clock(pr.gHit as number)}`;
      const tw = ctx.measureText(t).width + 12, ty = pr.decided === 'sl' ? b.yS : b.yT, bx = Math.min(Math.max(b.x0, xHitEnd - tw / 2), b.x1 - tw);
      const byy = (ty === b.top ? ty - 11 : ty + 11);
      ctx.fillStyle = col; ctx.fillRect(bx, byy - 8, tw, 16); ctx.fillStyle = '#fff'; ctx.fillText(t, bx + 6, byy);
      ctx.restore();
      return pr.decided;
    }
    if (pr.nowPct != null && running) {                                                     // running: NIFTY now through the patch
      const xNow = Math.min(b.x1, this.xOfI(NB - 1)), yNow = this.yOfP(feed.spot()), toTP = pr.nowPct >= 0, col = toTP ? col2.tp : col2.sl;
      ctx.save(); ctx.strokeStyle = '#7c6cff'; ctx.globalAlpha = 0.7; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(xNow, b.top); ctx.lineTo(xNow, b.bot); ctx.stroke();
      ctx.strokeStyle = col; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.moveTo(xNow, yNow); ctx.lineTo(b.x1, yNow); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 1; ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 8; ctx.beginPath(); ctx.arc(xNow, yNow, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      if (sel || v?.inTrade) {
        ctx.font = '700 10.5px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle';
        const t = `${Math.round(Math.abs(pr.nowPct) * 100)}% → ${toTP ? 'TP' : 'SL'}`, tw = ctx.measureText(t).width + 10, tx = Math.max(xNow + 6, b.x1 - tw - 4);
        ctx.fillStyle = C.bg; ctx.globalAlpha = 0.85; ctx.fillRect(tx, yNow - 8, tw, 16); ctx.globalAlpha = 1;
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(tx + 0.5, yNow - 7.5, tw - 1, 15); ctx.fillStyle = col; ctx.fillText(t, tx + 5, yNow);
      }
      ctx.restore();
    }
    return null;
  }
  /** Fib levels on screen: the level, its price and y, lowest value first. */
  private fibLines(d: Drawing): { l: Level; p: number; y: number }[] {
    return levelsOf(d).filter(l => l.on).sort((x, y) => x.v - y.v).map(l => { const p = fibPrice(d.pts, l.v, d.reverse); return { l, p, y: this.yOfP(p) }; });
  }
  private fibX(d: Drawing, a: Pt, b: Pt) { return { x0: Math.min(a.x, b.x), x1: d.extend ? this.G.pw : Math.max(a.x, b.x) }; }
  private drawFib(d: Drawing, a: Pt, b: Pt) {
    const { ctx } = this, s = d.style, lines = this.fibLines(d), { x0, x1 } = this.fibX(d, a, b);
    if (s.fill) for (let i = 0; i + 1 < lines.length; i++) {                       // background between levels
      const y0 = lines[i].y, y1 = lines[i + 1].y;
      ctx.globalAlpha = 0.09; ctx.fillStyle = lines[i + 1].l.color; ctx.fillRect(x0, Math.min(y0, y1), x1 - x0, Math.abs(y1 - y0));
    }
    ctx.globalAlpha = 0.75; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); ctx.strokeStyle = s.color;     // the swing it was drawn on
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.globalAlpha = Math.max(0.05, Math.min(1, s.opacity ?? 1)); ctx.lineWidth = s.width; ctx.setLineDash(dashOf(s));
    ctx.font = '600 11px Manrope, Inter, sans-serif'; ctx.textBaseline = 'middle';
    const fmt = (p: number) => p.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    let lastY = -1e9;
    for (const { l, p, y } of [...lines].sort((q, r) => q.y - r.y)) {
      ctx.strokeStyle = l.color; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
      if (y - lastY < 12) continue;                                  // zoomed out: skip a label that would sit on the one above
      lastY = y;
      const t = `${levelText(l.v)} (${fmt(p)})`, w = ctx.measureText(t).width;
      ctx.fillStyle = l.color;
      if (x0 - w - 6 >= 2) { ctx.textAlign = 'right'; ctx.fillText(t, x0 - 6, y); ctx.textAlign = 'left'; }   // left of the levels, like TradingView
      else { ctx.textBaseline = 'bottom'; ctx.fillText(t, x0 + 4, y - 2); ctx.textBaseline = 'middle'; }
    }
  }
  private gannLines(d: Drawing) {
    const prices = levelsOf(d).filter(l => l.on).sort((x, y) => x.v - y.v).map(l => ({ l, y: this.yOfP(gannPrice(d.pts, l.v, d.reverse)) }));
    const [a, b] = this.pxs(d), times = tlevelsOf(d).filter(l => l.on).sort((x, y) => x.v - y.v).map(l => ({ l, x: a.x + (b.x - a.x) * l.v }));   // between the two ends, as they are on this timeframe
    return { prices, times };
  }
  private drawGann(d: Drawing, a: Pt, b: Pt) {
    const { ctx } = this, s = d.style, { prices, times } = this.gannLines(d);
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    if (s.fill) for (let i = 0; i + 1 < prices.length; i++) {
      ctx.globalAlpha = 0.08; ctx.fillStyle = prices[i + 1].l.color;
      ctx.fillRect(x0, Math.min(prices[i].y, prices[i + 1].y), x1 - x0, Math.abs(prices[i + 1].y - prices[i].y));
    }
    const alpha = ctx.globalAlpha = Math.max(0.05, Math.min(1, s.opacity ?? 1));
    ctx.font = '600 10px Manrope, Inter, sans-serif';
    let lastY = -1e9;                                                 // labels that would overlap are skipped (zoomed out)
    for (const { l, y } of [...prices].sort((q, r) => q.y - r.y)) {
      ctx.strokeStyle = l.color; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
      if (y - lastY < 11) continue; lastY = y;
      ctx.fillStyle = l.color; ctx.textBaseline = 'middle'; ctx.textAlign = 'right'; ctx.fillText(levelText(l.v), x0 - 4, y);
      ctx.textAlign = 'left'; ctx.fillText(levelText(l.v), x1 + 4, y);
    }
    let lastX = -1e9;
    for (const { l, x } of [...times].sort((q, r) => q.x - r.x)) {
      ctx.strokeStyle = l.color; ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke();
      const t = levelText(l.v), w = ctx.measureText(t).width;
      if (x - w / 2 < lastX + 3) continue; lastX = x + w / 2;
      ctx.fillStyle = l.color; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(t, x, y0 - 3);
      ctx.textBaseline = 'top'; ctx.fillText(t, x, y1 + 3);
    }
    ctx.textAlign = 'left';
    if (optOf(d, 'frame')) { ctx.strokeStyle = s.color; ctx.setLineDash([]); ctx.globalAlpha = alpha; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); } ctx.globalAlpha = 1;
  }
  private textFont(d: Drawing) { const s = d.style; return `${s.italic ? 'italic ' : ''}${s.bold === false ? 400 : s.bold ? 800 : 600} ${s.textSize ?? 12 + s.width}px Manrope, Inter, sans-serif`; }
  /** The box around a text drawing, from the font it is written in (before 0.29.0 a big text could only be grabbed at its foot). */
  private textBox(d: Drawing, a: Pt): Box {
    this.ctx.font = this.textFont(d); const fs = d.style.textSize ?? 12 + d.style.width, w = this.ctx.measureText(d.text || 'Text').width;
    return { x0: a.x - 3, y0: a.y - fs - 5, x1: a.x + w + 3, y1: a.y + 3 };
  }
  /** What can be grabbed on a drawing (hit.ts): the same description for the mouse, fingers, the points shown and area selection. */
  private shapeOf(d: Drawing): Shape {
    const G = this.G, P = this.pxs(d), [a, b] = P, s = emptyShape(), chosen = this.sel.includes(d.id);
    const grip = (h: number, q: Pt, cur = 'pointer') => s.grips.push({ h, x: q.x, y: q.y, cur });
    const side = (e: Edge, x0: number, y0: number, x1: number, y1: number) => s.sides.push({ e, a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, cur: y0 === y1 ? 'ns-resize' : 'ew-resize' });
    switch (d.kind) {
      case 'trend': case 'ray': case 'arrow': {
        const right = d.kind === 'ray' || (d.kind === 'trend' && d.extendRight), left = d.kind === 'trend' && d.extendLeft;
        s.lines.push([left ? extendRay(b, a, G.pw, G.ph) : a, right ? extendRay(a, b, G.pw, G.ph) : b]); grip(0, a); grip(1, b); break;
      }
      case 'hline': s.cur = 'ns-resize'; s.lines.push([{ x: 0, y: a.y }, { x: G.pw, y: a.y }]); grip(0, { x: Math.min(G.pw - 12, Math.max(12, a.x)), y: a.y }, 'ns-resize'); break;
      case 'hray': s.lines.push([a, { x: G.pw, y: a.y }]); grip(0, a, 'move'); break;
      case 'vline': s.cur = 'ew-resize'; s.lines.push([{ x: a.x, y: 0 }, { x: a.x, y: G.ph }]); grip(0, { x: a.x, y: Math.min(G.ph - 12, Math.max(12, a.y)) }, 'ew-resize'); break;
      case 'rect': case 'gann': case 'range': {
        const q = boxOf(a, b), on = d.kind === 'rect' && !!d.extend, x1 = on ? Math.max(q.x1, G.pw) : q.x1, mid = { x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2 };
        const far = on ? (a.x >= b.x ? 0 : 1) : -1;                       // a zone that runs on to the right edge has no right side to drag
        [a, b, { x: a.x, y: b.y }, { x: b.x, y: a.y }].forEach((c, h) => { if ((h === 0 || h === 2 ? 0 : 1) !== far) grip(h, c, cornerCursor(c, mid)); });
        side('y0', q.x0, a.y, x1, a.y); side('y1', q.x0, b.y, x1, b.y);
        if (far !== 0) side('x0', a.x, q.y0, a.x, q.y1); if (far !== 1) side('x1', b.x, q.y0, b.x, q.y1);
        if (d.kind === 'gann') { const L = this.gannLines(d); for (const l of L.prices) s.lines.push([{ x: q.x0, y: l.y }, { x: q.x1, y: l.y }]); for (const l of L.times) s.lines.push([{ x: l.x, y: q.y0 }, { x: l.x, y: q.y1 }]); }
        if (d.kind === 'range' || d.style.fill || chosen) s.fill = { ...q, x1 };
        break;
      }
      case 'fib': {
        const L = this.fibLines(d), { x0, x1 } = this.fibX(d, a, b), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        grip(0, a, cornerCursor(a, mid)); grip(1, b, cornerCursor(b, mid)); s.lines.push([a, b]);
        for (const l of L) { if (Math.abs(l.y - a.y) < 0.5) side('y0', x0, a.y, x1, a.y); else if (Math.abs(l.y - b.y) < 0.5) side('y1', x0, b.y, x1, b.y); else s.lines.push([{ x: x0, y: l.y }, { x: x1, y: l.y }]); }
        if (d.style.fill || chosen) { const ys = [a.y, b.y, ...L.map(l => l.y)]; s.fill = { x0, x1, y0: Math.min(...ys), y1: Math.max(...ys) }; }
        break;
      }
      case 'long': case 'short': {
        const q = this.patchBox(d); if (this.endedAt(d) != null) { s.fill = { x0: q.x0, x1: q.x1, y0: q.top, y1: q.bot }; s.solid = true; break; }      // a closed trade: a click selects it, then its plan can be seen and changed
        const xs = P[0].x, xe = P[1].x, mid = { x: (xs + xe) / 2, y: (q.top + q.bot) / 2 };
        [{ x: xe, y: q.yE }, { x: xs, y: q.yT }, { x: xe, y: q.yT }, { x: xs, y: q.yS }, { x: xe, y: q.yS }, { x: xs, y: q.yE }].forEach((c, h) => grip(h, c, h === 0 ? 'ew-resize' : h === 5 ? 'move' : cornerCursor(c, mid)));
        side('tp', xs, q.yT, xe, q.yT); side('sl', xs, q.yS, xe, q.yS); side('en', xs, q.yE, xe, q.yE); side('l', xs, q.top, xs, q.bot); side('r', xe, q.top, xe, q.bot);
        s.fill = { x0: q.x0, x1: q.x1, y0: q.top, y1: q.bot }; s.solid = true; break;
      }
      case 'text': s.fill = this.textBox(d, a); s.solid = true; break;
      default: {
        const f = this.figure(d, P, chosen); s.cur = f.cur; s.grips = f.grips; s.sides = f.sides; s.solid = isMark(d.kind);
        for (const q of f.prims) if (q.k === 'path' && q.hit !== false && q.color && q.width) { for (let i = 1; i < q.pts.length; i++) s.lines.push([q.pts[i - 1], q.pts[i]]); if (q.close && q.pts.length > 2) s.lines.push([q.pts[q.pts.length - 1], q.pts[0]]); }
        if (f.areas) s.labels.push(...f.areas);
        if (f.body?.length) { const xs = f.body.map(q => q.x), ys = f.body.map(q => q.y); s.fill = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }; if (!s.solid) s.poly = f.body; }
      }
    }
    if (this.hasLabel(d)) { const r = this.labelBox(d, P); if (r) s.labels.push({ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h }); }
    return s;
  }
  /** Drawings on screen, from the top one down, as the mouse sees them. */
  private candidates(only?: string[]): Candidate[] {
    if (!this.ds) return [];
    return this.visibleDrawings().filter(d => !only || only.includes(d.id)).reverse().map(d => ({ id: d.id, shape: this.shapeOf(d), selected: this.sel.includes(d.id), locked: isLocked(d, this.ds!.folders) }));
  }
  /** Does pressing here drag the drawing? Its inside only when it is selected (a patch or a text always); otherwise the chart scrolls. */
  private grabs(h: Hit | null) { return !!h && (h.z.k !== 'fill' || h.selected || !!this.ds && !!this.ds.items[h.id] && (isPatch(this.ds.items[h.id].kind) || isMark(this.ds.items[h.id].kind)) && this.endedAt(this.ds.items[h.id]) == null); }
  /** A drawing's extent on screen, for selection by area. */
  private extent(d: Drawing): Box {
    const s = this.shapeOf(d), q: Pt[] = [...s.grips, ...s.sides.flatMap(e => [e.a, e.b]), ...s.lines.flat(), ...(s.fill ? [{ x: s.fill.x0, y: s.fill.y0 }, { x: s.fill.x1, y: s.fill.y1 }] : [])];
    return { x0: Math.min(...q.map(v => v.x)), y0: Math.min(...q.map(v => v.y)), x1: Math.max(...q.map(v => v.x)), y1: Math.max(...q.map(v => v.y)) };
  }
  /** Where a drawing's label goes (its words above a line, inside a zone's top-left corner). */
  /** The font of a drawing's label (0.18.0: size, bold, italic from its settings; 12 px semi-bold before). */
  private labelFont(d: Drawing) { const s = d.style; return `${s.italic ? 'italic ' : ''}${s.bold === false ? 400 : s.bold ? 800 : 600} ${s.textSize ?? 12}px Manrope, Inter, sans-serif`; }
  private labelBox(d: Drawing, P: Pt[]): { x: number; y: number; w: number; h: number } | null {
    const G = this.G, [a, b] = P, t = d.text || '';
    this.ctx.font = this.labelFont(d);
    const w = this.ctx.measureText(t).width, h = (d.style.textSize ?? 12) + 4;
    const pos = textPosOf(d);                                         // 0.24.0: left / center / right, above / on / below
    const along = (xl: number, xr: number) => pos.h === 'left' ? xl : pos.h === 'center' ? (xl + xr) / 2 - w / 2 : xr - w;
    const off = (y: number, gap: number) => pos.v === 'top' ? y - h - gap : pos.v === 'middle' ? y - h / 2 : y + gap;
    switch (d.kind) {
      case 'rect': {
        const x0 = Math.min(a.x, b.x), x1 = d.extend ? G.pw : Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
        return { x: along(x0 + 5, x1 - 5), y: pos.v === 'top' ? y0 + 3 : pos.v === 'middle' ? (y0 + y1) / 2 - h / 2 : y1 - h - 3, w, h };
      }
      case 'long': case 'short': return null;
      case 'gann': return { x: Math.min(a.x, b.x) + 5, y: Math.min(a.y, b.y) + 3, w, h };
      case 'fib': return { x: Math.min(a.x, b.x) + 5, y: Math.min(...this.fibLines(d).map(l => l.y), a.y, b.y) - h - 8, w, h };
      case 'hline': return { x: along(8, G.pw - 8), y: off(a.y, 2), w, h };
      case 'hray': return { x: along(a.x + 6, G.pw - 8), y: off(a.y, 2), w, h };
      case 'vline': return { x: pos.h === 'left' ? a.x - w - 5 : pos.h === 'center' ? a.x - w / 2 : a.x + 5,
        y: pos.v === 'top' ? 30 : pos.v === 'middle' ? (G.top + G.bot) / 2 - h / 2 : G.bot - h - 8, w, h };
      case 'trend': case 'ray': case 'arrow': {
        const [l, r] = a.x <= b.x ? [a, b] : [b, a], y = pos.h === 'left' ? l.y : pos.h === 'right' ? r.y : (a.y + b.y) / 2;
        const x = pos.h === 'left' ? l.x : pos.h === 'right' ? r.x - w : (a.x + b.x) / 2 - w / 2;
        return { x: Math.min(G.pw - w - 4, Math.max(4, x)), y: off(y, 6), w, h };
      }
      case 'circle': case 'ellipse': case 'tri': case 'rrect': case 'poly': case 'path': case 'arc': case 'channel': case 'xabcd': case 'abcd': case 'hs': {     // in the middle of the shape
        const f = this.figure(d, P, true), q = f.body ?? P, xs = q.map(v => v.x), ys = q.map(v => v.y), cx = d.kind === 'tri' ? xs.reduce((u, v) => u + v, 0) / xs.length : (Math.min(...xs) + Math.max(...xs)) / 2, cy = d.kind === 'tri' ? ys.reduce((u, v) => u + v, 0) / ys.length : (Math.min(...ys) + Math.max(...ys)) / 2;
        return d.kind === 'path' || (d.kind === 'poly' && !f.body) ? { x: cx - w / 2, y: Math.min(...ys) - h - 6, w, h } : { x: cx - w / 2, y: cy - h / 2, w, h };
      }
      case 'cross': case 'avwap': case 'cycle': case 'fibtime': return { x: Math.max(4, Math.min(G.pw - w - 4, a.x + 6)), y: Math.max(30, Math.min(G.bot - h, a.y - h - 6)), w, h };
      case 'frvp': case 'avp': { const f = this.figure(d, P, true).body; return { x: (f ? f[0].x : a.x) + 4, y: (f ? Math.min(f[0].y, f[2].y) : a.y) - h - 4, w, h }; }
      default: { const z = b ?? a, mx = (a.x + z.x) / 2, my = (a.y + z.y) / 2; return { x: Math.min(G.pw - w - 4, Math.max(4, mx - w / 2)), y: my - h - 6, w, h }; }
    }
  }
  private drawLabel(d: Drawing, P: Pt[]) {
    const r = this.labelBox(d, P); if (!r) return;
    const { ctx } = this;
    ctx.save(); ctx.setLineDash([]);
    const pos = textPosOf(d), onLine = hasTextPos(d.kind) && (d.kind === 'vline' ? pos.h === 'center' : d.kind !== 'rect' && pos.v === 'middle');
    ctx.globalAlpha = d.style.textOpacity ?? (alphaOf(d) || 1);      // a zone without a border still has its words
    if (onLine) { const a0 = ctx.globalAlpha; ctx.globalAlpha = 1; ctx.fillStyle = this.C.bg; ctx.fillRect(r.x - 4, r.y - 1, r.w + 8, r.h + 1); ctx.globalAlpha = a0; }   // the line breaks around the text
    ctx.font = this.labelFont(d); ctx.textBaseline = 'top'; ctx.fillStyle = d.style.textColor ?? d.style.color;
    ctx.fillText(d.text || '', r.x, r.y + 1); ctx.restore();
  }
  private finishCreate() {
    const c = this.creating; if (!c || !this.ds) return;
    this.creating = null; this.drag = null;
    const done = () => { this.tool = null; this.cb.onToolDone?.(); this.setCursor(this.st.cross); this.draw(); };
    if (c.kind === 'text') { this.cb.onTextRequest?.({ anchor: c.pts[0] }); this.oneShot = null; done(); return; }
    const n = toolPoints(c.kind); let raw = c.pts;
    if (c.free) { const px = c.pts.map(q => this.px(q)); raw = simplify(px, 0.8).map(i => c.pts[i]); }
    const pts = n === 1 ? [raw[0]] : tidyPoints(c.kind, raw); if (pts.length < (n > 0 ? n : 2)) { this.draw(); return; }         // two clicks at one place are not a drawing
    const now = new Date().toISOString();
    const keep = this.stay && !isPatch(c.kind);
    const picked = !!this.oneShot, os: Chart['oneShot'] = this.oneShot ?? this.defaultFor(c.kind); if (!keep) this.oneShot = null;
    const d: Drawing = { id: newId(), kind: c.kind, pts, style: { ...(os?.style ?? this.style) }, folder: null,
      hidden: false, locked: false, tfs: null, tf0: this.st.tf, created: now, updated: now };
    if (os?.extend) d.extend = true;
    if (os?.extendLeft) d.extendLeft = true;
    if (os?.extendRight) d.extendRight = true;
    if (os?.text) d.text = os.text;
    if (os?.levels) d.levels = os.levels.map(l => ({ ...l }));
    if (os?.tlevels) d.tlevels = os.tlevels.map(l => ({ ...l }));
    if (os?.reverse) d.reverse = true;
    if (os?.textH) d.textH = os.textH;
    if (os?.textV) d.textV = os.textV;
    if (os?.opt && (picked || !isPatch(c.kind))) d.opt = { ...os.opt };      // a patch without colours of its own follows the default, also later (patchCols)
    if (isPatch(c.kind) && this.patchFactory) Object.assign(d, this.patchFactory(c.kind, c.pts[0]));
    if (keep) { this.ds.add(d); this.draw(); return; }               // stay in drawing mode: the next click starts the next one
    this.ds.add(d); this.select(d.id); done();
    if ((c.kind === 'note' || c.kind === 'callout') && !d.text) this.cb.onTextRequest?.({ id: d.id });      // its words
  }

  // ----- interactions (0.29.0: checked against TradingView's own chart, step by step) -----
  reset() { const v = this.view || this.getView(); v.bw = this.st.type === 'flow' ? (this.isMobile() ? 70 : 96) : (this.isMobile() ? 6 : 8); v.end = null; v.autoY = true; this.draw(); }
  /** The price scale fits the candles on the screen again. */
  autoScale() { this.getView().autoY = true; this.draw(); }
  /** Back to the latest candle with the normal right margin. */
  goLive() { this.getView().end = null; this.draw(); }
  /** The days this timeframe has candles for, as yyyy-mm-dd. */
  dateRange(): { first: string; last: string } | null {
    const b = this.feed.bars(this.st.tf), day = (i: number) => (typeof this.st.tf === 'number' ? this.feed.dayOf(b.bars[i].g) : isoDay(this.feed.days[b.bars[i].d])); return b.n ? { first: day(0), last: day(b.n - 1) } : null;
  }
  /** Go to date (Alt+G): that day and time in the middle, with the crosshair on its candle until the mouse moves. A weekend or a
   *  holiday goes to the next trading day. */
  goToDate(date: string, time: string) {
    this.draw(); const days = this.feed.days, B = this.B, NB = this.NB; if (!NB) return; let g: number;
    if (typeof this.st.tf !== 'number') { const end = B[NB - 1].d; let d = B[0].d; while (d < end && isoDay(days[d]) < date) d++; g = d * this.feed.DAY; }      // a daily candle has the date of its trading day
    else g = this.feed.minuteAt(date, time);
    const i = Math.max(0, Math.min(NB - 1, Math.floor(indexOfG(B, NB, g, this.span()) + 1e-6)));
    this.stopGlide(); this.view.autoY = true; this.setEnd(i + this.G.pw / this.view.bw / 2); this.draw(); this.st.cross = { x: this.xOfI(i), y: this.yOfP(B[i].c) }; this.draw();
  }
  /** The buttons under the chart (0.32.0): the last day, month, year… fills the width. */
  showRange(id: string) {
    const r = RANGES.find(x => x.id === id); this.draw(); const B = this.B, NB = this.NB, G = this.G; if (!r || !NB) return;
    const days = this.feed.days, last = B[NB - 1].d, from = r.from(days[last]); let i0 = 0;
    if (r.days) { const d0 = last - r.days + 1; i0 = NB - 1; while (i0 > 0 && B[i0 - 1].d >= d0) i0--; } else if (from) { const f = isoDay(from); while (i0 < NB - 1 && isoDay(days[B[i0].d]) < f) i0++; }
    const v = this.view, n = NB - i0; this.stopGlide(); v.bw = Math.max(MIN_BW, Math.min(60, G.pw * 0.96 / Math.max(6, n))); v.autoY = true; this.setEnd(NB - 1 + Math.max(1, G.pw * 0.03 / v.bw)); this.draw(); this.cb.onViewChange?.();
  }
  /** The chart as a picture, without the crosshair (Alt+S). */
  snapshot(): Promise<Blob | null> {
    const cross = this.st.cross, hover = this.hover; this.st.cross = null; this.hover = null; this.draw();
    const p = new Promise<Blob | null>(done => this.cv.toBlob(done, 'image/png')); this.st.cross = cross; this.hover = hover; this.draw(); return p;
  }
  /** Keyboard: scroll by candles (negative = back in time) or by screens. */
  scrollBars(n: number) { if (!this.G) return; this.stopGlide(); this.setEnd((this.view.end as number) + n); this.requestDraw(); }
  scrollScreens(n: number) { if (this.G) this.scrollBars(Math.round(n * this.G.pw / this.view.bw)); }
  /** Zoom the time axis. The right edge stays where it is; with `atX` the candle under that pixel stays (Ctrl + wheel, pinch). */
  zoomBy(f: number, atX?: number) {
    const G = this.G, v = this.view; if (!G) return;
    this.stopGlide(); const x = atX == null ? 0 : Math.min(atX, G.pw), i = this.iOfX(x);
    v.bw = Math.max(MIN_BW, Math.min(220, v.bw * f));
    this.setEnd(atX == null ? v.end as number : i - 0.5 + (G.pw - x) / v.bw); this.requestDraw();
  }
  private nudged = { at: 0, ids: '' };
  /** Arrow keys with drawings selected: one candle sideways; up and down about one pixel, as a round number of points. False when
   *  nothing is selected (then the chart scrolls). Pressing again within a second belongs to the same undo step. */
  nudge(dx: number, dy: number): boolean {
    const ds = this.ds; if (!ds || !this.G || !this.sel.some(id => ds.items[id])) return false;
    const ids = this.sel.filter(id => ds.items[id] && !isLocked(ds.items[id], ds.folders)); if (!ids.length) return true;
    if (dx && ids.every(id => ds.items[id].kind === 'hline')) return false;
    const now = performance.now(), key = ids.join(); if (now - this.nudged.at > 1000 || this.nudged.ids !== key) ds.checkpoint();
    this.nudged = { at: now, ids: key };
    const step = nudgeStep(1 / this.ppp()); ds.updateMany(ids, d => ({ pts: this.shifted(d, d.pts, dx, this.tradeOf(d) ? 0 : dy * step) }), false); this.requestDraw(); return true;      // a trade's entry is where it was filled
  }
  /** Points moved by whole candles and by an amount of points. A patch keeps its length in minutes (on 1h and 4h the last candle of
   *  a day is shorter); nothing goes before the first candle. */
  private shifted(d: Drawing, pts: Anchor[], dIdx: number, dP: number): Anchor[] {
    const sp = this.span(), at = pts.map(q => indexOfG(this.B, this.NB, q.g, sp)), n = Math.max(dIdx, -Math.min(...at)), p = (x: number) => Math.round((x + dP) * 100) / 100;
    const g = (i: number) => (n ? gOfIndex(this.B, this.NB, at[i] + n, sp) : pts[i].g);
    if (isPatch(d.kind)) { const dG = Math.round(g(0) - pts[0].g); return pts.map(q => ({ g: q.g + dG, p: p(q.p) })); }
    return pts.map((q, i) => ({ g: g(i), p: p(q.p) }));
  }
  private stopGlide() { if (this.glide) { cancelAnimationFrame(this.glide); this.glide = 0; } }
  /** A finger that lets go while scrolling: the chart runs on a little and slows down. */
  private startGlide(v: number) {
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let t = performance.now();
    const step = () => {
      const now = performance.now(), dt = Math.min(50, now - t); t = now; v *= Math.exp(-dt / 325);
      if (Math.abs(v) * this.view.bw < 0.02) { this.glide = 0; this.cb.onViewChange?.(); return; }
      this.setEnd((this.view.end as number) + v * dt); this.draw(); this.glide = requestAnimationFrame(step);
    };
    this.glide = requestAnimationFrame(step);
  }
  private endPress() { if (this.press) { clearTimeout(this.press.timer); this.press = null; } }
  private pos = (e: { clientX: number; clientY: number }) => { const r = this.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  private updateHover(p: Pt) {
    const G = this.G;
    this.hover = this.ds && this.showDrawings && !this.tool && !this.aid && !this.pick && G && p.x < G.pw && p.y < G.ph ? pickZone(this.candidates(), p, MOUSE) : null;
  }
  /** The upper border of an oscillator's pane under the pointer. */
  private paneEdge(p: Pt): LowPane | null { return this.panes.find(q => Math.abs(p.y - q.top) <= (this.pointerTouch ? 9 : 4)) ?? null; }
  /** The mouse pointer says what a press would do: scroll (cross), move, resize a side or a corner, copy (Ctrl), scale an axis. */
  private setCursor(p: Pt | null) {
    const G = this.G, g = this.drag, h = this.hover; let c = 'crosshair';
    if (p && G && !g && !this.tool && !this.pick && !this.aid && !this.creating && p.x < G.pw && p.y < G.ph) { const t = this.tradeHover = hitTrade(this.tradeAt, p, false); if (t && t.act !== 'none') { c = t.act === 'close' || t.act === 'tpx' || t.act === 'slx' ? 'pointer' : t.button ? 'grab' : 'ns-resize'; if (this.cv.style.cursor !== c) this.cv.style.cursor = c; return; } } else if (!g) this.tradeHover = null;
    { const s = p && !g && !this.tool && !this.pick && !this.aid && !this.creating && this.swBoxes.length ? hitSwitch(this.swBoxes, p, false) : null; this.swHover = s ? s.id + s.kind : null; if (s || g?.k === 'switch') { c = s && !s.can ? 'not-allowed' : 'pointer'; if (this.cv.style.cursor !== c) this.cv.style.cursor = c; return; } }
    if (g?.k === 'trade') { c = g.on ? 'grabbing' : 'pointer'; if (this.cv.style.cursor !== c) this.cv.style.cursor = c; return; }
    if (g?.k === 'pan') c = g.moved ? 'grabbing' : 'crosshair';
    else if (g?.k === 'move') c = g.on ? 'grabbing' : 'move';
    else if (g?.k === 'part') c = g.cur;
    else if (g?.k === 'y') c = 'ns-resize';
    else if (g?.k === 'x') c = 'ew-resize';
    else if (g?.k === 'pane' || (p && G && !this.creating && this.paneEdge(p))) c = 'row-resize';
    else if (p && G && p.x > G.pw && p.y <= G.ph) c = 'ns-resize';
    else if (p && G && p.y > G.ax) c = 'ew-resize';
    else if (p && G && p.y > G.ph) c = 'crosshair';
    else if (this.aid === 'zoom') c = 'zoom-in';
    else if (this.tool || this.pick || this.aid) c = 'crosshair';
    else if (h && this.grabs(h)) c = h.locked ? 'pointer' : this.mods.ctrl ? 'copy' : h.z.cur;
    if (this.cv.style.cursor !== c) this.cv.style.cursor = c;
  }

  /** A drag on a drawing reached p. Everything is worked out from where it was at the start, so dragging back gives it back exactly.
   *  The undo step is made at the first real move, not at the press: a click on a drawing is not a change. */
  private dragTo(p: Pt) {
    let g = this.drag; const ds = this.ds; if (!g || !ds) return;
    if (!g.on) {
      if (Math.hypot(p.x - g.x0, p.y - g.y0) < (g.touch ? 8 : 3)) return;
      if (g.k === 'ctrl') {                                              // Ctrl + drag: the copy moves, the original stays
        const from = this.sel.includes(g.id) ? this.sel : [g.id], ids = this.cb.onClone?.(from) ?? [];
        if (!ids.length) { this.drag = null; return; }
        this.select(ids); g = this.drag = { k: 'move', ids, x0: g.x0, y0: g.y0, pts: this.pointsOf(ids), copy: true };
      } else ds.checkpoint();
      g.on = true; this.hold(g.k === 'part' ? [g.id] : g.ids);
    }
    if (g.k === 'move') {
      let dx = p.x - g.x0, dy = p.y - g.y0;
      if (this.mods.shift) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }         // Shift: only sideways or only up and down
      let dP = tickP(this.pOfY(g.y0 + dy) - this.pOfY(g.y0)); if ((g.ids as string[]).some(id => ds.items[id] && this.tradeOf(ds.items[id]))) dP = 0;      // the patch of an open trade stays at its fill: only its time moves
      const lead = (g.ids as string[]).map(id => ds.items[id]).find(d => d && isPatch(d.kind) && !this.tradeOf(d));     // Ctrl: a patch's entry snaps to an open trade's entry level (0.14.0)
      if (lead && !g.copy) { const e0 = (g.pts[lead.id] as Anchor[])[0].p, s = this.snapToEntry(e0 + dP); if (s != null) dP = s - e0; }
      const dI = Math.round(dx / this.view.bw);
      ds.updateMany(g.ids, d => ({ pts: this.shifted(d, g.pts[d.id], dI, dP) }), false); return;
    }
    const d = ds.items[g.id], from = g.pts as Anchor[]; if (!d) { this.drag = null; this.tradeDrag = null; this.hold([]); return; }
    const q = { x: p.x + g.ox, y: p.y + g.oy }, k = d.kind; let pts: Anchor[];
    if (g.e) { const at = this.anchorAt(q.x, q.y); pts = isPatch(k) ? movePatchSide(k, from, g.e, at, this.tradeOf(d), this.feed.step) : moveEdge(from, g.e, at); }
    else if (isPatch(k)) { const at = this.anchorAt(q.x, q.y); pts = g.h === 0 ? movePatchSide(k, from, 'r', at, this.tradeOf(d), this.feed.step) : movePatchHandle(k, from, g.h, at, this.tradeOf(d), this.feed.step); }
    else if (isBox(k)) {
      const [a, b] = from, fixed: Anchor = g.h === 0 ? b : g.h === 1 ? a : g.h === 2 ? { g: b.g, p: a.p } : { g: a.g, p: b.p };
      pts = moveRectCorner(from, g.h, this.linePoint(k, fixed, q.x, q.y));
    } else {
      const near = from[g.h - 1] ?? from[g.h + 1], at = near && isLiney(k) && !(k === 'channel' || k === 'fibchan') || from.length === 2 ? this.linePoint(k, near ?? from[1 - g.h], q.x, q.y) : this.anchorAt(q.x, q.y);
      pts = from.map(x => ({ ...x }));
      if (k === 'hline') pts[0].p = at.p; else if (k === 'vline') pts[0].g = at.g; else pts = moveGrip(d, from, g.h, at);
    }
    if (isPatch(k) && this.tradeOf(d)) {                                 // the sides of a trade's patch stand on the market's price step, so an order can stand exactly there; a live one takes the trade's line along (0.40.0)
      const step = this.trades.find(t => t.key === d.patch!.pos!.key)?.step ?? 0.05, L = this.patchView?.(d)?.live; this.tradeDrag = null;
      for (const [i, what] of [[1, 'tp'], [2, 'sl']] as const) if (Math.abs(pts[i].p - from[i].p) > 0.004) { pts[i] = { g: pts[i].g, p: Math.round(Math.round(pts[i].p / step) * step * 100) / 100 }; if (L?.[what] && L.can) this.tradeDrag = { key: L.key, what, level: pts[i].p }; }
    }
    ds.update(d.id, { pts }, false);
  }
  /** Nobody else moves what is under the pointer (0.40.0): not the account, not another device. */
  private hold(ids: string[]) { if (this.ds) this.ds.held = [...ids]; }
  /** The patch of a trade that is open now: its entry is the fill. */
  private tradeOf(d: Drawing) { return !!d.patch?.pos && !d.patch.closed && d.patch.inTrade; }
  /** A side of such a patch was let go. Only drawn: it stays where the player left it and nothing else happens. Live: its order goes to that level (0.40.0). */
  private patchDropped(id: string, from: Anchor[]) {
    const d = this.ds?.items[id], L = d && this.tradeOf(d) ? this.patchView?.(d)?.live : null; if (!d || !L) return;
    for (const [i, kind] of [[1, 'tp'], [2, 'sl']] as const) if (L[kind] && Math.abs(d.pts[i].p - from[i].p) > 0.004) {
      if (L.can) this.cb.onTrade?.({ op: kind, key: L.key, level: d.pts[i].p }); else { this.ds!.update(id, { pts: this.ds!.items[id].pts.map((q, n) => (n === i ? { g: q.g, p: from[i].p } : q)) }, false); this.cb.onTradeNote?.(L.why); }
    }
  }
  private pointsOf(ids: string[]) { return Object.fromEntries(ids.map(id => [id, this.ds!.items[id].pts.map(q => ({ ...q }))])); }

  /** The menu for a place on the chart; for a drawing when its lines, or a selected drawing or a patch, are under it. */
  private openMenu(e: { clientX: number; clientY: number }) {
    const p = this.pos(e), G = this.G, inside = !!G && p.x < G.pw && p.y < G.ph;
    const hit = inside && this.ds && this.showDrawings ? pickZone(this.candidates(), p, this.pointerTouch ? TOUCH : MOUSE) : null, id = hit && this.grabs(hit) ? hit.id : null;
    if (id && !this.sel.includes(id)) this.select(id);
    this.cb.onContext?.({ x: e.clientX, y: e.clientY, price: inside ? tickP(this.pOfY(p.y)) : null,
      g: inside && this.NB ? this.B[Math.max(0, Math.min(this.NB - 1, Math.round(this.iOfX(p.x))))].g : null, ...(id ? { drawing: id } : {}) });
  }
  private pointerTouch = false;
  private lastTap = { at: 0, x: 0, y: 0 };

  /** Double-click: settings of the drawing there; the price axis: automatic scale; the time axis: the normal view. */
  private twice(p: Pt) {
    if (!this.G || performance.now() - this.endedAtMs < 600) return;                      // that double-click ended a path
    if (p.x > this.G.pw) { this.view.autoY = true; this.draw(); } else if (p.y > this.G.ax) this.reset();
    else if (p.y > this.G.ph) { const q = this.panes.find(x => p.y >= x.top && p.y < x.top + x.h); if (q) this.cb.onIndicator?.(q.ind.id); }
    else if (this.ds && this.showDrawings && !this.tool && !this.pick) {
      const hit = pickZone(this.candidates(), p, this.pointerTouch ? TOUCH : MOUSE), d = hit && this.ds.items[hit.id];
      if (!d && this.st.inds.length) { const bi = Math.round(this.iOfX(p.x)), near = lineNear(this.indEnv(bi, bi), this.shownInds().filter(x => !INDS[x.kind].lower), bi, p.y); if (near) { this.cb.onIndicator?.(near); return; } }
      if (!d || isPatch(d.kind)) return;
      if (this.cb.onDrawingSettings) this.cb.onDrawingSettings(d.id, d.kind === 'text' ? 'text' : 'style');
      else if (d.kind === 'text' && !isLocked(d, this.ds.folders)) this.cb.onTextRequest?.({ id: d.id });
    }
  }
  /** A finger's tap; two quick ones at one place are a double-click. */
  private tapped(p: Pt) {
    const l = this.lastTap, now = performance.now();
    if (now - l.at < 350 && Math.hypot(p.x - l.x, p.y - l.y) < 24) { this.lastTap = { at: 0, x: 0, y: 0 }; this.twice(p); } else this.lastTap = { at: now, x: p.x, y: p.y };
  }

  private bind() {
    const cv = this.cv;
    cv.addEventListener('contextmenu', e => {
      e.preventDefault(); if (this.pointerTouch) return;                       // fingers: the long press below opens it
      if (this.suppressMenu || this.area) { this.suppressMenu = false; return; }       // the right button made an area selection
      if (this.aid) { this.setAid(null); this.cb.onAidDone?.(); return; }
      if (this.tool) { if (!this.finishPath() && !this.cancelDrawing()) { this.setTool(null); this.cb.onToolDone?.(); } return; }     // right-click ends a path, else puts the tool down, like Esc
      this.openMenu(e);
    });
    cv.addEventListener('pointerdown', e => {
      this.setMods(e); this.stopGlide(); this.pointerTouch = e.pointerType === 'touch';
      const p = this.pos(e), touch = this.pointerTouch; this.lastP = p;
      if (e.button === 2) {                                            // Ctrl + right-drag: select drawings in an area
        if (this.ds && this.showDrawings && !this.tool && this.mods.ctrl && this.G) {
          cv.setPointerCapture(e.pointerId);
          this.area = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: true, right: true }; this.drag = { k: 'area' };
        }
        return;
      }
      cv.setPointerCapture(e.pointerId); this.pointers.set(e.pointerId, p); this.endPress();
      if (touch) (document.activeElement as HTMLElement | null)?.blur?.();                         // the phone keyboard closes (touchend below keeps the browser from doing it)
      if (this.pointers.size === 2) {                                   // second finger: zoom; what the first one had started is taken back
        this.cancelDrawing(); const [a, b] = [...this.pointers.values()];
        this.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y), bw0: this.view.bw, ci: this.iOfX((a.x + b.x) / 2), cx: (a.x + b.x) / 2 }; this.drag = null; return;
      }
      if (!this.G) return;
      const G = this.G, view = this.view;
      const edge = this.creating ? null : this.paneEdge(p); if (edge && e.button === 0) { this.drag = { k: 'pane', id: edge.ind.id, y0: p.y, h0: edge.h }; this.setCursor(p); return; }
      if (p.x > G.pw && p.y <= G.ph) { this.drag = { k: 'y', y0: p.y, a: view.autoY ? G.ymin : view.ymin, b: view.autoY ? G.ymax : view.ymax }; this.setCursor(p); return; }
      if (p.y > G.ax || p.x > G.pw) { this.drag = { k: 'x', x0: p.x, bw0: view.bw }; this.setCursor(p); return; }
      if (this.st.look.plus && !touch && !this.tool && !this.aid && !this.pick && p.x > G.pw - 21 && p.y < G.ph && e.button === 0) { this.drag = { k: 'plus', price: tickP(this.magnetY(p)) }; return; }      // its menu opens when the button is let go
      const low = p.y > G.ph, pan = (click: string | null = null) => { this.drag = { k: 'pan', low, x0: p.x, y0: p.y, end0: view.end, a: G.ymin, b: G.ymax, moved: false, click, touch, trail: [[performance.now(), view.end]] }; };
      if (touch && !this.tool && !this.aid && !this.pick) {             // long press: the crosshair under the finger; let go without moving: the menu
        this.press = { e: { clientX: e.clientX, clientY: e.clientY }, timer: setTimeout(() => {
          const at = this.press; this.press = null; if (!at || !this.drag || this.drag.on || this.drag.moved) return;
          this.drag = { k: 'cross', x0: p.x, y0: p.y, moved: false, e: at.e }; this.st.cross = p; navigator.vibrate?.(12); this.draw();
        }, 450) };
      }
      if (e.button === 1) { e.preventDefault(); pan(); return; }        // the middle button always scrolls, whatever is under it
      if (low && !this.aid && !this.quick) { pan(); return; }           // the panes under the candles only scroll
      if (this.pick) { pan(); return; }                                 // choosing a replay start: drag scrolls, a click chooses
      if (this.quick && !this.quick.done) { this.quick.b = this.anchorAt(p.x, p.y); this.quick.done = true; this.draw(); return; }   // quick measure: second click
      if (this.quick) { this.quick = null; this.requestDraw(); }                                                                     // any later click clears it
      if (this.aid === 'zoom') { this.zoomBox = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; this.drag = { k: 'zoom' }; return; }
      if (this.aid === 'measure') { const q = this.anchorAt(p.x, p.y); this.quick = { a: q, b: { ...q }, done: false, x0: p.x, y0: p.y, dragged: false }; this.aid = null; this.cb.onAidDone?.(); this.draw(); return; }
      if (this.ds && this.tool) {                                      // drawing: by dragging, or click by click
        const n = toolPoints(this.tool), c = this.creating;
        if (c) {
          const near = Math.hypot(p.x - c.x0, p.y - c.y0) < (touch ? 14 : 4);
          if (near) { if (n === 0 && c.pts.length > 1) this.finishPath(); return; }                    // a double click is not another point; it ends a path
          if (c.kind === 'poly' && c.pts.length > 2) { const f = this.px(c.pts[0]); if (Math.hypot(f.x - p.x, f.y - p.y) < (touch ? 18 : 9)) { this.oneShot = { ...(this.oneShot ?? this.defaultFor('poly') ?? { style: this.style }), opt: { closed: true } }; this.finishPath(); return; } }   // back at the first point: a closed shape
          c.pts.push(this.linePoint(c.kind, c.pts[c.pts.length - 1], p.x, p.y)); c.cur = c.pts[c.pts.length - 1]; c.x0 = p.x; c.y0 = p.y; c.moved = false;
          if (n > 0 && c.pts.length >= n) this.finishCreate(); else this.draw();
          return;
        }
        if (n === -1) { const q = this.freeAt(p); this.creating = { kind: this.tool, pts: [q], cur: q, moved: false, x0: p.x, y0: p.y, free: true }; this.drag = { k: 'create' }; return; }
        const a = this.anchorAt(p.x, p.y); this.creating = { kind: this.tool, pts: [a], cur: a, moved: false, x0: p.x, y0: p.y };
        if (n === 1) { this.finishCreate(); return; }
        this.drag = { k: 'create' }; this.draw(); return;
      }
      const sw = this.mods.shift || this.mods.ctrl || !this.swBoxes.length ? null : hitSwitch(this.swBoxes, p, touch); if (sw) { this.endPress(); this.drag = { k: 'switch', sw }; this.draw(); return; }      // TP or SL of a patch: on or off (0.40.0)
      // a trade's button or line, unless a point of the selected drawing is under the pointer; a finger moves a line only after a tap has selected it
      const th = hitTrade(this.tradeAt, p, touch), grip = th && !th.button && this.ds && this.showDrawings ? pickZone(this.candidates().filter(c => c.selected), p, touch ? TOUCH : MOUSE) : null;
      if (th && !this.mods.shift && !this.mods.ctrl && !(grip && grip.z.k === 'grip') || (th && this.mods.shift && th.act === 'price')) {
        if (th!.button || !touch || this.tradeSel === th!.key) { this.endPress(); this.startTrade(p, th!, touch); this.draw(); return; }
        pan(); this.drag.trade = th!.key; return;
      }
      const usable = !!this.ds && this.showDrawings, all = usable ? this.candidates() : [];
      // a finger moves only what is selected (a tap selects), so scrolling on a phone never shifts a level by accident
      const hit = !usable ? null : touch ? pickZone(all.filter(c => c.selected), p, TOUCH) : pickZone(all, p, MOUSE);
      if (this.mods.shift && !touch && !(hit?.selected && this.grabs(hit))) {
        const q = this.anchorAt(p.x, p.y); this.quick = { a: q, b: { ...q }, done: false, x0: p.x, y0: p.y, dragged: false }; this.draw(); return;
      }
      if (usable && this.mods.ctrl && !touch) {                         // Ctrl on a drawing: click adds or removes it, drag makes a copy; on the empty chart: select an area
        if (this.grabs(hit)) { this.drag = { k: 'ctrl', id: hit!.id, x0: p.x, y0: p.y }; return; }
        this.area = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: true, right: false }; this.drag = { k: 'area', click: hit?.id }; return;
      }
      if (hit && this.grabs(hit)) {
        const many = this.sel.length > 1 && hit.selected; if (!many) this.select(hit.id);
        const ids = (many ? this.sel : [hit.id]).filter(id => this.ds!.items[id] && !isLocked(this.ds!.items[id], this.ds!.folders)), z = hit.z;
        if (!ids.length) { pan(hit.id); return; }                        // locked: the chart scrolls
        if (!many && (z.k === 'grip' || z.k === 'edge')) {
          const s = this.shapeOf(this.ds!.items[hit.id]); let ox = 0, oy = 0;   // from the finger or pointer to the point itself: it does not jump
          if (z.k === 'grip') { const q = s.grips.find(x => x.h === z.h)!; ox = q.x - p.x; oy = q.y + (q.dy ?? 0) - p.y; }
          else { const q = s.sides.find(x => x.e === z.e)!; if (q.a.y === q.b.y) oy = q.a.y - p.y; else ox = q.a.x - p.x; }
          if (z.k === 'grip' && z.all) this.drag = { k: 'move', ids, x0: p.x, y0: p.y, pts: this.pointsOf(ids), on: false, touch, inside: false };
          else this.drag = { k: 'part', id: hit.id, h: z.k === 'grip' ? z.h : -1, e: z.k === 'edge' ? z.e : null, cur: z.cur, ox, oy, x0: p.x, y0: p.y, pts: this.pointsOf([hit.id])[hit.id], on: false, touch };
        } else this.drag = { k: 'move', ids, x0: p.x, y0: p.y, pts: this.pointsOf(ids), on: false, touch, inside: z.k === 'fill' };
        this.draw(); return;
      }
      const tap = touch ? pickZone(all, p, { grip: 16, line: 12 }) : null;
      pan(tap && tap.z.k !== 'fill' ? tap.id : smallestFill(all, p));      // a click selects the zone under it, a drag scrolls the chart
    });
    cv.addEventListener('pointermove', e => {
      const p = this.pos(e), view = this.view, G = this.G, mouse = e.pointerType !== 'touch'; if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
      this.setMods(e); this.lastP = p;
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        view.bw = Math.max(MIN_BW, Math.min(220, this.pinch.bw0 * d / Math.max(10, this.pinch.d0)));
        this.setEnd(this.pinch.ci - 0.5 + (G.pw - this.pinch.cx) / view.bw); this.draw(); return;
      }
      const drag = this.drag;
      if (this.press && Math.hypot(e.clientX - this.press.e.clientX, e.clientY - this.press.e.clientY) > 8) this.endPress();
      if (mouse || (drag && drag.k !== 'pan')) this.st.cross = p;
      if (this.cb.onCross && G && mouse) this.cb.onCross(p.x < G.pw && p.y < G.ax && this.NB ? { g: gOfIndex(this.B, this.NB, this.iOfX(p.x), this.span()), p: p.y < G.ph ? this.pOfY(p.y) : NaN } : null);
      if (drag?.k === 'cross') { if (Math.hypot(p.x - drag.x0, p.y - drag.y0) > 8) drag.moved = true; this.requestDraw(); return; }
      if (this.creating && G && (drag?.k === 'create' || !drag)) {          // the second point follows the pointer
        const c = this.creating;
        if (c.free) { const l = this.px(c.pts[c.pts.length - 1]); if (Math.hypot(l.x - p.x, l.y - p.y) > 1.5 && c.pts.length < 3000) { c.pts.push(this.freeAt(p)); c.moved = true; } this.requestDraw(); return; }
        c.cur = this.linePoint(c.kind, c.pts[c.pts.length - 1], p.x, p.y);
        if (Math.hypot(p.x - c.x0, p.y - c.y0) > 4) c.moved = true;
        this.requestDraw(); return;
      }
      if (this.quick && !this.quick.done && G) {
        this.quick.b = this.anchorAt(p.x, p.y);
        if ((e.buttons & 1) && Math.hypot(p.x - this.quick.x0, p.y - this.quick.y0) > 4) this.quick.dragged = true;   // press, drag, release also measures
        this.requestDraw(); return;
      }
      if (drag?.k === 'zoom' && this.zoomBox) { this.zoomBox.x1 = p.x; this.zoomBox.y1 = p.y; this.requestDraw(); return; }
      if (drag?.k === 'area' && this.area) { this.area.x1 = p.x; this.area.y1 = p.y; this.requestDraw(); return; }
      if (drag?.k === 'trade') { this.dragTrade(p); this.setCursor(p); this.requestDraw(); return; }
      if (drag && (drag.k === 'move' || drag.k === 'part' || drag.k === 'ctrl')) { this.dragTo(p); this.setCursor(p); this.requestDraw(); return; }
      if (!drag) { if (mouse) { this.updateHover(p); this.setCursor(p); } this.requestDraw(); return; }
      if (drag.k === 'pan') {
        const dx = p.x - drag.x0, dy = p.y - drag.y0;
        if (!drag.moved) { if (Math.abs(dx) + Math.abs(dy) <= (drag.touch ? 8 : 4)) return; drag.moved = true; if (drag.touch) this.st.cross = null; }
        this.setEnd(drag.end0 - dx / view.bw);
        if (!view.autoY && !drag.low) [view.ymin, view.ymax] = this.sc.shift(drag.a, drag.b, dy);
        const now = performance.now(); drag.trail.push([now, view.end]); while (drag.trail.length > 2 && now - drag.trail[0][0] > 90) drag.trail.shift();
        this.setCursor(p);
      } else if (drag.k === 'y') {
        view.autoY = false; [view.ymin, view.ymax] = this.sc.stretch(drag.a, drag.b, Math.exp((p.y - drag.y0) * 0.006));
      } else if (drag.k === 'pane') {
        const H = this.H, h = Math.max(44, Math.min(H * 0.6, drag.h0 - (p.y - drag.y0))); this.st.inds = this.st.inds.map(x => (x.id === drag.id ? { ...x, h: h / H } : x)); drag.h = h / H; this.setCursor(p);
      } else if (drag.k === 'x') {
        view.bw = Math.max(MIN_BW, Math.min(220, drag.bw0 * Math.exp((p.x - drag.x0) * 0.008))); this.setEnd(view.end as number);
      }
      this.requestDraw();
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId); if (this.pointers.size < 2) this.pinch = null; this.endPress();
      if (this.quick && !this.quick.done && this.quick.dragged) { this.quick.done = true; this.draw(); return; }
      const drag = this.drag; if (!drag) return;
      const p = this.pos(e), mouse = e.pointerType !== 'touch', lost = e.type === 'pointercancel';
      this.drag = null;
      if (!mouse && drag.k !== 'pan' && drag.k !== 'cross') this.st.cross = null;                 // the finger is gone, and its crosshair
      const rest = () => { if (mouse) { this.updateHover(p); this.setCursor(p); } this.draw(); };
      if (drag.k === 'create') {
        const c = this.creating; if (lost || !c) { this.creating = null; this.draw(); return; }
        if (c.free) { if (c.pts.length > 1) this.finishCreate(); else { this.creating = null; this.draw(); } return; }
        if (c.moved) { c.pts.push(c.cur); c.x0 = p.x; c.y0 = p.y; c.moved = false; if (toolPoints(c.kind) === 2) { this.finishCreate(); return; } }      // dragged: that was the second point
        this.draw(); return;                                             // no drag, or a tool with more points: wait for the next click
      }
      if (drag.k === 'trade') { this.drag = drag; this.dropTrade(lost); rest(); return; }
      if (drag.k === 'switch') { const s = lost ? null : hitSwitch(this.swBoxes, p, !mouse), w = drag.sw as SwitchBox; if (s && s.id === w.id && s.kind === w.kind) { if (s.can) this.cb.onTrade?.({ op: 'live', key: s.key, kind: s.kind, on: !s.live }); else this.cb.onTradeNote?.(this.patchView?.(this.ds!.items[s.id])?.live?.why ?? ''); } rest(); return; }
      if (drag.k === 'plus') { if (!lost) this.cb.onContext?.({ x: e.clientX, y: e.clientY, price: drag.price, g: null, plus: true }); rest(); return; }
      if (drag.k === 'pane') { if (drag.h && !lost) this.cb.onPaneHeight?.(drag.id, Math.round(drag.h * 1000) / 1000); rest(); return; }
      if (drag.k === 'zoom') { const z = this.zoomBox; this.zoomBox = null; if (z && !lost) this.zoomTo(z); this.aid = null; this.cb.onAidDone?.(); rest(); return; }
      if (drag.k === 'part' || drag.k === 'move') {
        if (!drag.on && drag.inside && !lost) { const id = smallestFill(this.candidates(), p); if (id && !this.sel.includes(id)) this.select(id); }   // a click inside: the smallest zone there
        if (!mouse && !drag.on && !lost) this.tapped(p);
        this.tradeDrag = null; if (drag.on) { this.hold([]); if (drag.k === 'part') { if (!lost) this.patchDropped(drag.id, drag.pts); else if (this.ds?.items[drag.id] && this.tradeOf(this.ds.items[drag.id])) this.ds.cancelStep(); } this.cb.onDropped?.(); }
        rest(); return;
      }
      if (drag.k === 'ctrl') { if (!lost) this.select(this.sel.includes(drag.id) ? this.sel.filter(x => x !== drag.id) : [...this.sel, drag.id]); rest(); return; }
      if (drag.k === 'cross') { if (!drag.moved && !lost) this.openMenu(drag.e); this.draw(); return; }
      if (drag.k === 'area') {
        const a = this.area; this.area = null; if (!a) return;
        if (a.right) this.suppressMenu = true;
        if (Math.hypot(a.x1 - a.x0, a.y1 - a.y0) > 4) {
          const inside = this.visibleDrawings().filter(d => boxesOverlap(this.extent(d), a)).map(d => d.id);
          this.select([...new Set([...(a.add ? this.sel : []), ...inside])]);
        } else { const id = drag.click ?? null; if (a.right) this.suppressMenu = false; else if (id) this.select(this.sel.includes(id) ? this.sel.filter(x => x !== id) : [...this.sel, id]); }
        rest(); return;
      }
      if (drag.k === 'pan' && !drag.moved && !lost) {
        if (this.pick) { const i = Math.round(this.iOfX(p.x)); if (this.NB) this.pick(this.B[Math.max(0, Math.min(this.NB - 1, i))].g); return; }
        if (drag.trade) { this.tradeSel = this.tradeSel === drag.trade ? null : drag.trade; if (this.sel.length) this.select(null); this.draw(); return; }
        this.tradeSel = null;
        if (e.button !== 1) this.select(drag.click ?? null);               // a click: the drawing under it, or nothing; scrolling keeps the selection
        if (!mouse) { this.st.cross = drag.click || this.st.cross ? null : p; this.tapped(p); }      // a tap on a candle shows the crosshair, the next one takes it away
      } else if (drag.k === 'pan' && drag.touch && drag.trail.length > 1) {
        const [t0, e0] = drag.trail[0], dt = performance.now() - t0, v = (((this.view.end as number) - e0) / Math.max(1, dt)); if (dt < 160 && Math.abs(v) * this.view.bw > 0.15) this.startGlide(v);
      }
      if (!mouse && !lost && ((drag.k === 'y' && Math.abs(p.y - drag.y0) < 6) || (drag.k === 'x' && Math.abs(p.x - drag.x0) < 6))) this.tapped(p);
      rest(); if (this.cb.onViewChange) this.cb.onViewChange();
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    // no mouse events made up from a touch: one that comes after a window opened under the finger would press something in it
    cv.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    cv.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !this.drag) { this.st.cross = null; this.hover = null; this.requestDraw(); if (this.cb.onCross) this.cb.onCross(null); } });
    cv.addEventListener('wheel', e => {
      e.preventDefault(); if (!this.G) return; this.stopGlide();
      const p = this.pos(e), G = this.G, view = this.view, unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1, dy = e.deltaY * unit, dx = e.deltaX * unit;
      if (p.x > G.pw && p.y <= G.ph && !e.ctrlKey) { view.autoY = false; [view.ymin, view.ymax] = this.sc.stretch(G.ymin, G.ymax, Math.exp((dy || dx) * 0.0012)); this.requestDraw(); return; }
      if (!e.ctrlKey && (e.shiftKey || Math.abs(dx) > Math.abs(dy))) { this.setEnd((view.end as number) + (Math.abs(dx) > Math.abs(dy) ? dx : dy) / view.bw); this.requestDraw(); return; }   // Shift + wheel, or sideways on a touchpad: scroll
      // the wheel zooms with the right edge fixed; Ctrl + wheel (and a pinch on a touchpad) at the pointer, like TradingView
      this.zoomBy(Math.exp(-dy * (e.ctrlKey && Math.abs(dy) < 50 ? 0.01 : 0.0012)), e.ctrlKey ? p.x : undefined);
    }, { passive: false });
    cv.addEventListener('dblclick', e => this.twice(this.pos(e)));
    // Shift and Ctrl also work while the mouse stands still during a drag
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Meta') return;
      const m = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }; if (m.ctrl === this.mods.ctrl && m.shift === this.mods.shift) return;
      this.mods = m; const p = this.lastP; if (!p || !this.G || (!this.st.cross && !this.drag)) return;
      if (this.drag?.on && (this.drag.k === 'part' || this.drag.k === 'move')) this.dragTo(p);
      else if (this.creating && !this.creating.free) this.creating.cur = this.linePoint(this.creating.kind, this.creating.pts[this.creating.pts.length - 1], p.x, p.y);
      this.setCursor(p); this.requestDraw();
    };
    const blur = () => { this.mods = { ctrl: false, shift: false }; };
    window.addEventListener('keydown', key); window.addEventListener('keyup', key); window.addEventListener('blur', blur);
    this.offKeys = () => { window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); window.removeEventListener('blur', blur); };
  }
}
