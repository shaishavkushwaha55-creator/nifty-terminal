// Canvas chart: TypeScript port of v2's chart.js (pan, zoom, axis scaling, pinch, crosshair,
// volume, VWAP, footprint, X-ray) plus drawing tools (Stage 1, app 0.9.0; model in drawings.ts).
// The chart reads data only through ChartFeed, so a Kite feed can replace the sim later.
import type { ChartPalette } from './themes';
import { geoOf, movePatchHandle, movePatchSide, patchProgress, pts as ptsText } from '../core/patch';
import { boxesOverlap, dashOf, hasTextPos, isPatch, spanText, textPosOf, constrain45, extendRay, fibPrice, gannPrice, gOfIndex, indexOfG, isLocked, levelsOf, levelText, magnetPrice, moveRectCorner, newId, tickP, tlevelsOf, toolPoints, visibleOn, type Anchor, type Drawing, type DrawingSet, type DrawStyle, type Level, type MagnetMode, type Pt, type ToolDefault, type ToolKind } from './drawings';

import { boxOf, cornerCursor, emptyShape, MOUSE, moveEdge, nudgeStep, pickZone, smallestFill, squareFrom, TOUCH, type Box, type Candidate, type Edge, type Pick as Hit, type Shape } from './hit';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Narrowest candle in pixels when zoomed out (about 2,500 candles across a 1,000 px chart). */
const MIN_BW = 0.4;

export type TF = 1 | 5 | 15 | 60 | 240 | 'D' | 'W' | 'M';
export interface FeedBar { g: number; d: number; m: number; o: number; h: number; l: number; c: number; v: number; buyV?: number; sellV?: number; stopV?: number; fp?: Record<number, [number, number]> | null; ev?: string[]; i1?: number }
export interface ChartFeed {
  TF: Record<string, number>;
  bars(tf: TF): { bars: FeedBar[]; n: number };
  days: Date[]; MON: string[]; WD: string[];
  hhmm(m: number): string; dlabel(d: number): string;
  spot(): number; isLive(): boolean; vwapAt(i: number): number;
  stops(): { trig: number; s: number; q: number }[] | null;
  label: string;
}
export interface Overlay { p: number; color?: string; dash?: number[]; label?: string }
/** What the chart writes on a Long/Short patch; the numbers come from src/core/patch.ts. */
export interface PatchView {
  pid: string; inTrade: boolean; warn: boolean; isDefault: boolean;
  tpL1: string; tpL2: string; tpPos: boolean; slL1: string; slL2: string; slPos: boolean; chip: string; chipMode: string;
  tpAvgG: number | null; slAvgG: number | null; ruler: string;
  /** an open paper position belongs to this patch: its entry line is drawn by the position, not by the patch */
  linked: boolean; closed: boolean;
  /** a closed trade: its result in ₹ (0.30.0) */
  result?: { text: string; up: boolean } | null;
}
/** An open paper position on the NIFTY chart (0.13.0): a thin line at the NIFTY level where it was entered, with live P&L. */
export interface PositionLine { g0: number | null; p: number; text: string; pnl: number; pnlText: string }
export const TP_COL = '#089981', SL_COL = '#f23645';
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
  onContext?: (info: { x: number; y: number; price: number | null; g: number | null; drawing?: string }) => void;
  /** Ctrl + drag on a drawing: make copies at the same place and give their ids (0.29.0). */
  onClone?: (ids: string[]) => string[];
  onViewChange?: () => void;
  /** Drawing tools: selection changed, a tool finished, or a text drawing needs its words. */
  onDrawingSelect?: (ids: string[]) => void;
  onToolDone?: () => void;
  onTextRequest?: (req: { anchor: Anchor } | { id: string }) => void;
  /** The latest candle went out of view, or came back (0.29.0): for the button that scrolls to it. */
  onAway?: (away: boolean) => void;
  /** Open positions to mark on the chart, and seconds since 09:15 for the candle countdown (null = closed or history). */
  positionLines?: () => PositionLine[];
  sessionSeconds?: () => number | null;
  /** NIFTY levels a point snaps to while Ctrl is held (0.14.0): the entry levels of open trades. */
  snapLevels?: () => number[];
}
/** end = index of the bar at the right edge (fractional; past the last bar = empty space).
 *  follow = the last bar is on screen, so the view moves with new bars keeping `off` bars of space on the right. */
interface View { bw: number; end: number | null; follow: boolean; off: number; autoY: boolean; ymin: number; ymax: number }

export interface ChartState { tf: TF; type: 'candle' | 'flow'; vol: boolean; vwap: boolean; xray: boolean; magnet: boolean; magnetMode: MagnetMode; /** Space for a bar at the top of the chart (px, 0.30.0): on a phone the favourites bar lies there, and the candles stay below it. */ topPad?: number }

export class Chart {
  readonly st: ChartState & { views: Record<string, View>; cross: { x: number; y: number } | null; ext: { g: number; p: number } | null } = {
    tf: 5, type: 'candle', vol: true, vwap: true, xray: false, magnet: false, magnetMode: 'off', views: {}, cross: null, ext: null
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
  private lastP: Pt | null = null;
  private glide = 0;
  private press: { timer: ReturnType<typeof setTimeout>; e: { clientX: number; clientY: number } } | null = null;
  private offKeys: () => void = () => undefined;
  private area: { x0: number; y0: number; x1: number; y1: number; add: boolean; right: boolean } | null = null;
  private suppressMenu = false;
  private away = false;
  private creating: { kind: ToolKind; a: Anchor; b: Anchor; moved: boolean; x0: number; y0: number } | null = null;
  /** A template picked for the next drawing only. */
  /** Long/Short patch: where a new patch goes (points and data) and what to write on it. Set by the app. */
  patchFactory: ((kind: 'long' | 'short', at: Anchor) => Pick<Drawing, 'pts' | 'patch'>) | null = null;
  patchView: ((d: Drawing) => PatchView | null) | null = null;
  oneShot: ({ style: DrawStyle } & Partial<Pick<Drawing, 'extend' | 'extendLeft' | 'extendRight' | 'text' | 'levels' | 'tlevels' | 'reverse' | 'textH' | 'textV'>>) | null = null;
  /** Stay in drawing mode (0.24.0, TradingView's pencil lock): after a drawing the tool stays on (not for text and patches). */
  stay = false;
  /** Bar Replay (0.27.0): while set, a click chooses the candle to start from (its first minute); dragging still scrolls. */
  private pick: ((g: number) => void) | null = null;
  setPick(f: ((g: number) => void) | null) { if (!f === !this.pick) { this.pick = f; return; } this.pick = f; if (f) { this.quick = null; this.hover = null; } this.setCursor(this.st.cross); this.requestDraw(); }
  /** Quick measure (0.24.0): Shift + click, then click; the next click or Esc clears it. Never saved. */
  private quick: { a: Anchor; b: Anchor; done: boolean; x0: number; y0: number; dragged: boolean } | null = null;
  /** Each tool's saved default (0.18.0): used for a new drawing when no template was picked. */
  toolDefaults: Partial<Record<ToolKind, ToolDefault>> = {};
  private defaultFor(k: ToolKind): Chart['oneShot'] {
    const t = this.toolDefaults[k]; if (!t) return null;
    return { ...t, style: { ...this.style, ...(t.style ?? {}) } as DrawStyle };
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
    this.ctx = this.cv.getContext('2d')!;
    this.bind();
    this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(host);
  }
  destroy() { this.ro.disconnect(); cancelAnimationFrame(this.raf); this.stopGlide(); this.endPress(); this.offKeys(); this.cv.remove(); }
  setPalette(p: ChartPalette) { this.pal = p; this.draw(); }
  setFeed(f: ChartFeed) { this.feed = f; this.st.views = {}; this.draw(); }
  set(s: Partial<ChartState>) { Object.assign(this.st, s); this.draw(); }
  setDrawings(ds: DrawingSet | null) { this.ds = ds; this.draw(); }
  /** Show the crosshair of another chart (same time and price), or remove it (0.17.1). */
  setExternalCross(at: { g: number; p: number } | null) { const a = this.st.ext, b = at; if (a === b || (a && b && a.g === b.g && a.p === b.p)) return; this.st.ext = at; this.requestDraw(); }
  /** The other chart's crosshair, in this chart's pixels; null when there is none or it is outside this chart's plot. */
  private extCross(): { x: number; y: number } | null {
    const e = this.st.ext, G = this.G; if (!e || !G || !this.NB) return null;
    const x = this.xOfI(Math.round(indexOfG(this.B, this.NB, e.g, this.span()))), y = this.yOfP(e.p);
    return x >= 0 && x < G.pw && y >= G.top && y <= G.bot ? { x, y } : null;
  }
  setTool(t: ToolKind | null) { this.tool = t; this.creating = null; this.hover = null; if (!t) this.oneShot = null; if (t) this.select(null); this.setCursor(this.st.cross); this.draw(); }
  select(ids: string[] | string | null) {
    const next = ids == null ? [] : typeof ids === 'string' ? [ids] : ids;
    if (next.length === this.sel.length && next.every((x, i) => x === this.sel[i])) return;
    this.sel = [...next]; this.cb.onDrawingSelect?.(this.sel); this.requestDraw();
  }
  /** Where a drawing is on screen as a share of the plot width (0 = left edge), for placing panels beside it. */
  drawingSpan(id: string): { x0: number; x1: number } | null {
    const d = this.ds?.items[id]; if (!d || !this.G) return null;
    const e = this.extent(d); return { x0: e.x0 / this.G.pw, x1: e.x1 / this.G.pw };
  }
  /** Esc: a drawing that is being made is dropped; one that is being dragged goes back to where it was (0.29.0). */
  cancelDrawing() {
    if (this.creating) { this.creating = null; this.draw(); return true; }
    const g = this.drag; if (g && (g.k === 'part' || g.k === 'move')) { this.drag = null; if (g.on) this.ds?.cancelStep(); this.draw(); return !!g.on; }
    return false;
  }
  cancelQuick() { if (this.quick) { this.quick = null; this.draw(); return true; } return false; }
  /** Coalesce redraws to one per animation frame. */
  requestDraw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }

  // ----- helpers -----
  private fmtP = (p: number) => p.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  private fmt0 = (p: number) => Math.round(p).toLocaleString('en-IN');
  private isMobile = () => this.W < 560;
  private getView(): View {
    const k = this.st.tf + '|' + this.st.type;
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
  private yOfP = (p: number) => this.G.top + (this.G.ymax - p) / (this.G.ymax - this.G.ymin) * (this.G.bot - this.G.top);
  private pOfY = (y: number) => this.G.ymax - (y - this.G.top) / (this.G.bot - this.G.top) * (this.G.ymax - this.G.ymin);
  private niceStep(range: number, target: number) { const raw = range / target, p = Math.pow(10, Math.floor(Math.log10(raw))); for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p; return 10 * p; }
  private timeLabel(b: FeedBar, first: boolean, coarse = false) {
    const d = this.feed.days[b.d], tf = this.st.tf, MON = this.feed.MON;
    if (tf === 'M') return d.getMonth() === 0 ? String(d.getFullYear()) : MON[d.getMonth()];
    if ((tf === 'D' || tf === 'W') && coarse) return MON[d.getMonth()] + " '" + String(d.getFullYear()).slice(2);
    if (tf === 'W' || tf === 'D') return (d.getDate() <= 7 && tf === 'W') || first ? MON[d.getMonth()] + " '" + String(d.getFullYear()).slice(2) : d.getDate() + ' ' + MON[d.getMonth()];
    return b.m === 0 || first ? d.getDate() + ' ' + MON[d.getMonth()] : this.feed.hhmm(b.m);
  }
  priceAt(y: number) { return this.G ? this.pOfY(y) : null; }
  private span = () => this.feed.TF[String(this.st.tf)] || 1;
  /** Magnet now: the chosen mode, flipped while Ctrl (⌘ on Mac) is held (off ↔ strong), as in TradingView. */
  private magnetNow(): MagnetMode { const m = this.st.magnetMode; return this.mods.ctrl ? (m === 'off' ? 'strong' : 'off') : m; }
  private ppp() { return (this.G.bot - this.G.top) / (this.G.ymax - this.G.ymin); }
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
  /** The moving point while Shift is held: a line stays level, upright or at 45° from the fixed point; a box becomes a square. */
  private linePoint(kind: ToolKind, fixed: Anchor, x: number, y: number): Anchor {
    if (!this.mods.shift) return this.anchorAt(x, y);
    const f = this.px(fixed);
    if (kind === 'rect' || kind === 'gann') { const q = squareFrom(f, { x, y }); return this.anchorAt(q.x, q.y, false); }
    if (!(kind === 'trend' || kind === 'ray' || kind === 'arrow')) return this.anchorAt(x, y);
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
    const box = d.kind === 'rect' || d.kind === 'gann' || d.kind === 'range' || d.kind === 'fib';
    const use = isPatch(d.kind) || (box && on[0] === on[1] && d.pts[0].g !== d.pts[1].g) ? idx : on;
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
    const res = feed.bars(st.tf); this.B = res.bars; this.NB = res.n;
    const B = this.B, NB = this.NB;
    const axisW = this.isMobile() ? 70 : 74, axisH = 24, pw = W - axisW, ph = H - axisH;
    if (view.end == null) { view.off = this.margin(); view.follow = true; }
    if (view.end == null || view.follow) view.end = NB - 1 + Math.min(view.off, this.maxOff(pw));
    const G = this.G = { pw, ph, axisW, axisH, top: 0, bot: 0, ymin: 0, ymax: 1 };
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
    const i0 = Math.max(0, Math.floor(this.iOfX(0)) - 1), i1 = Math.min(NB - 1, Math.ceil(this.iOfX(pw)) + 1);
    const showVol = st.vol && st.type === 'candle', flowFoot = st.type === 'flow' ? 34 : 0;
    G.top = 28 + (st.topPad ?? 0); G.bot = ph - (showVol ? ph * 0.2 : 10) - flowFoot;
    if (view.autoY) {
      let hi = -Infinity, lo = Infinity;
      for (let i = i0; i <= i1; i++) { const b = B[i]; if (b.h > hi) hi = b.h; if (b.l < lo) lo = b.l; }
      if (!isFinite(hi) && view.ymax > view.ymin + 1) { G.ymin = view.ymin; G.ymax = view.ymax; }   // blank screen: keep the last price range
      else {
        if (!isFinite(hi)) { hi = feed.spot() + 10; lo = feed.spot() - 10; }
        if (hi - lo < 4) { hi += 2; lo -= 2; }
        const pad = (hi - lo) * 0.06; G.ymax = hi + pad; G.ymin = lo - pad; view.ymin = G.ymin; view.ymax = G.ymax;
      }
    } else { G.ymin = view.ymin; G.ymax = view.ymax; }
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    const pstep = this.niceStep(G.ymax - G.ymin, Math.max(3, (G.bot - G.top) / 60));
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
    for (let p = Math.ceil(G.ymin / pstep) * pstep; p <= G.ymax; p += pstep) { const y = Math.round(this.yOfP(p)) + 0.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke(); }
    const lstep = Math.max(1, Math.ceil(90 / view.bw));
    // The first candle of a day always carries its date, like TradingView: with 75 candles a day the regular steps rarely fell on it (0.30.0).
    const tlabels: [number, string, boolean][] = [], intra = typeof st.tf === 'number'; let dayX = -1e9;
    if (intra) for (let i = Math.max(1, i0); i <= i1; i++) if (B[i - 1].d !== B[i].d) { const x = Math.round(this.xOfI(i)) + 0.5; if (x - dayX > 60) { tlabels.push([x, this.timeLabel(B[i], true), true]); dayX = x; } }
    const nd = tlabels.length; let k = 0;
    for (let i = Math.max(0, i0); i <= i1; i++) if (i % lstep === 0) {
      const x = Math.round(this.xOfI(i)) + 0.5; while (k < nd - 1 && tlabels[k + 1][0] <= x) k++;
      if (nd && (Math.abs(x - tlabels[k][0]) <= 60 || (k < nd - 1 && tlabels[k + 1][0] - x <= 60))) continue;   // no room next to a date
      tlabels.push([x, this.timeLabel(B[i], i > 0 && B[i - 1].d !== B[i].d && intra, lstep >= (st.tf === 'W' ? 4 : 15)), false]);
    }
    tlabels.sort((p, q) => p[0] - q[0]);
    for (const [x] of tlabels) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ph); ctx.stroke(); }
    if (showVol) {
      let mv = 1; for (let i = i0; i <= i1; i++) mv = Math.max(mv, B[i].v);
      const vh = ph * 0.18, bw = Math.max(1, view.bw * 0.7);
      for (let i = i0; i <= i1; i++) {
        const b = B[i], h = b.v / mv * vh; ctx.fillStyle = b.c >= b.o ? C.up : C.dn; ctx.globalAlpha = 0.35; ctx.fillRect(this.xOfI(i) - bw / 2, ph - h, bw, h);
        if (st.xray && b.stopV) { ctx.globalAlpha = 0.9; ctx.fillStyle = C.ink; const sh = b.stopV / mv * vh; ctx.fillRect(this.xOfI(i) - bw / 2, ph - sh, bw, sh); }
      }
      ctx.globalAlpha = 1;
    }
    if (st.type === 'flow') this.drawFlow(i0, i1); else this.drawCandles(i0, i1);
    if (st.vwap && typeof st.tf === 'number') {
      ctx.strokeStyle = C.vwap; ctx.lineWidth = 1.5; ctx.beginPath(); let started = false, lastD: number | null = null;
      for (let i = i0; i <= i1; i++) {
        const b = B[i], idx = st.tf === 1 ? i : b.i1; if (idx == null) continue;
        const v = feed.vwapAt(idx), x = this.xOfI(i), y = this.yOfP(v);
        if (!started || b.d !== lastD) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y); lastD = b.d;
      }
      ctx.stroke();
    }
    for (let i = i0; i <= i1; i++) {
      const b = B[i]; if (!b.ev || !b.ev.length) continue;
      const x = this.xOfI(i); ctx.font = '600 11px Manrope, Inter, sans-serif'; ctx.textAlign = 'center';
      const pub = b.ev.includes('flash') ? 'F' : b.ev.includes('news') || b.ev.includes('bignews') ? 'N' : b.ev.includes('open') ? 'O' : '';
      if (pub) { ctx.fillStyle = C.you; ctx.fillText(pub, x, Math.min(G.bot + 14, this.yOfP(b.l) + 14)); }   // N news, F flash move, O open
      if (st.xray && view.bw >= 5) { const k = ['push', 'absorb', 'ice', 'leak'].filter(e => b.ev!.includes(e)).pop(); if (k) { ctx.fillStyle = C.hf; ctx.fillText(({ push: 'P', absorb: 'A', ice: 'I', leak: 'L' } as any)[k], x, Math.max(10, this.yOfP(b.h) - 8)); } }
      ctx.textAlign = 'left';
    }
    const stops = st.xray && feed.isLive() && typeof st.tf === 'number' ? feed.stops() : null;
    if (stops) {
      const agg: Record<string, number> = {}; let mq = 1;
      stops.forEach(s => { if (s.trig < G.ymin || s.trig > G.ymax) return; const k = s.trig + '|' + s.s; agg[k] = (agg[k] || 0) + s.q; mq = Math.max(mq, agg[k]); });
      const wmax = Math.min(90, pw * 0.16), hh = Math.max(2, (G.bot - G.top) / (G.ymax - G.ymin) * 0.9);
      for (const k in agg) { const [p, s] = k.split('|').map(Number), len = agg[k] / mq * wmax; ctx.fillStyle = s < 0 ? C.dn : C.up; ctx.globalAlpha = 0.55; ctx.fillRect(pw - len, this.yOfP(p) - hh / 2, len, hh); }
      ctx.globalAlpha = 1; ctx.fillStyle = C.text; ctx.font = '11px Manrope, Inter, sans-serif'; ctx.textAlign = 'right'; ctx.fillText('Hidden stop orders (X-ray)', pw - 4, G.bot - 6); ctx.textAlign = 'left';
    }
    this.drawDrawings();
    const posLines = this.cb.positionLines ? this.cb.positionLines() : [];
    for (const l of posLines) this.drawPositionLine(l);
    const ov = this.cb.overlays ? this.cb.overlays() : [];
    ov.forEach(o => this.hline(o.p, o.color || C.you, o.dash || [], o.label));
    const lastP = feed.spot(), lb = B[NB - 1], lastCol = lb && lb.c >= lb.o ? C.up : C.dn;
    if (lastP >= G.ymin && lastP <= G.ymax) { ctx.strokeStyle = lastCol; ctx.setLineDash([1, 2]); const y = Math.round(this.yOfP(lastP)) + 0.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke(); ctx.setLineDash([]); }
    ctx.restore();
    ctx.fillStyle = C.bg; ctx.fillRect(pw, 0, axisW, H); ctx.fillRect(0, ph, W, axisH);
    ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(pw + 0.5, 0); ctx.lineTo(pw + 0.5, ph); ctx.moveTo(0, ph + 0.5); ctx.lineTo(pw, ph + 0.5); ctx.stroke();
    ctx.fillStyle = C.axis; ctx.font = '11px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle';
    for (let p = Math.ceil(G.ymin / pstep) * pstep; p <= G.ymax; p += pstep) { const y = this.yOfP(p); if (y > 8 && y < ph - 8) ctx.fillText(pstep < 1 ? this.fmtP(p) : this.fmt0(p), pw + 6, y); }
    ctx.textAlign = 'center';
    let lastX = -1e9; tlabels.forEach(([x, t, day]) => { if (x - lastX > 60 && x > 20 && x < pw - 10) { ctx.fillStyle = day ? C.text : C.axis; ctx.fillText(t, x, ph + axisH / 2); lastX = x; } });
    ctx.textAlign = 'left';
    this.axisMarks();
    ov.forEach(o => { if (o.p >= G.ymin && o.p <= G.ymax) this.axisTag(o.p, o.color || C.you, this.fmt0(o.p)); });
    for (const d of this.visibleDrawings()) {                       // price tags for horizontal lines and the selected drawing
      if (isPatch(d.kind)) {                                           // selected patch: entry, TP and SL on the axis
        if (this.sel.length === 1 && d.id === this.sel[0]) ([[d.pts[0].p, C.lbl], [d.pts[1].p, TP_COL], [d.pts[2].p, SL_COL]] as [number, string][])
          .forEach(([p, col]) => { if (p >= G.ymin && p <= G.ymax) this.axisTag(p, col, this.fmtP(p), false, this.asideY(p)); });
        continue;
      }
      const tags = d.kind === 'hline' || d.kind === 'hray' ? [d.pts[0].p] : this.sel.length === 1 && d.id === this.sel[0] ? d.pts.map(q => q.p) : [];
      for (const p of tags) if (p >= G.ymin && p <= G.ymax) this.axisTag(p, d.style.color, this.fmtP(p), false, this.sel.includes(d.id) ? this.asideY(p) : undefined);
    }
    for (const l of posLines) if (l.p >= G.ymin && l.p <= G.ymax) this.axisTag(l.p, C.you, this.fmtP(l.p));
    if (lastP >= G.ymin && lastP <= G.ymax) {
      this.axisTag(lastP, lastCol, this.fmtP(lastP));
      const cd = this.countdown();                                   // time left in the forming candle, like TradingView
      if (cd) { const y = this.yOfP(lastP) + 18; ctx.fillStyle = C.bg; ctx.fillRect(G.pw + 1, y - 9, G.axisW - 2, 18); ctx.fillStyle = lastCol; ctx.globalAlpha = 0.85; ctx.fillRect(G.pw + 1, y - 9, G.axisW - 2, 18); ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff'; ctx.font = '11px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle'; ctx.fillText(cd, G.pw + 5, y); }
    }
    if (this.pick && st.cross && st.cross.x < pw && st.cross.y < ph && NB) {      // choosing where a replay starts: what comes after is dimmed
      const bi = Math.max(0, Math.min(NB - 1, Math.round(this.iOfX(st.cross.x)))), x = Math.round(this.xOfI(bi) + view.bw / 2) + 0.5;
      ctx.save(); ctx.fillStyle = C.bg; ctx.globalAlpha = 0.65; ctx.fillRect(x, 0, Math.max(0, pw - x), ph); ctx.globalAlpha = 1;
      ctx.strokeStyle = '#2962ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ph); ctx.stroke();
      ctx.font = '600 11px Manrope, Inter, sans-serif'; ctx.textBaseline = 'middle'; const t = 'Replay from here', w = ctx.measureText(t).width + 14, lx = x + w + 6 < pw ? x + 6 : x - w - 6;
      ctx.fillStyle = '#2962ff'; ctx.fillRect(lx, 34, w, 20); ctx.fillStyle = '#fff'; ctx.fillText(t, lx + 7, 44); ctx.restore();
    }
    const ext = st.cross ? null : this.extCross(), cr = st.cross ?? ext;
    if (cr && cr.x < pw && cr.y < ph) {
      const x = cr.x, bi = Math.round(this.iOfX(x)), cx = this.xOfI(bi);
      let y = cr.y;
      if (!ext && bi >= 0 && bi < NB) { const s = magnetPrice(B[bi], this.pOfY(y), this.magnetNow(), this.ppp()); if (s != null) y = this.yOfP(s); }
      ctx.strokeStyle = C.cross; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(Math.round(cx) + 0.5, 0); ctx.lineTo(Math.round(cx) + 0.5, ph); ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(pw, Math.round(y) + 0.5); ctx.stroke(); ctx.setLineDash([]);
      this.axisTag(this.pOfY(y), C.lbl, this.fmtP(this.pOfY(y)), true);
      if (bi >= 0 && bi < NB) {
        const b = B[bi], dt = feed.days[b.d], yr = " '" + String(dt.getFullYear()).slice(2);
        const t = typeof st.tf === 'number' ? feed.WD[dt.getDay()] + ' ' + feed.dlabel(b.d) + yr + '  ' + feed.hhmm(b.m) : feed.WD[dt.getDay()] + ' ' + feed.dlabel(b.d) + yr;
        ctx.font = '11px "JetBrains Mono", Consolas, monospace'; const tw = ctx.measureText(t).width + 12;
        ctx.fillStyle = C.lbl; ctx.fillRect(Math.min(pw - tw, Math.max(0, cx - tw / 2)), ph + 2, tw, axisH - 4);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(t, Math.min(pw - tw / 2, Math.max(tw / 2, cx)), ph + axisH / 2); ctx.textAlign = 'left';
      }
    }
    this.legend();
    const lx = NB ? this.xOfI(NB - 1) : 0, away = NB > 0 && (lx > pw + view.bw / 2 || lx < 0); if (away !== this.away) { this.away = away; this.cb.onAway?.(away); }
  }
  /** The selected drawing on both axes (0.29.0, like TradingView): the price and time it covers, and the time of its ends. */
  private axisMarks() {
    const d = this.sel.length === 1 ? this.ds?.items[this.sel[0]] : null, { ctx, G } = this;
    if (!d || !this.showDrawings || !visibleOn(d, this.st.tf, this.ds!.folders) || d.kind === 'text') return;
    const P = this.pxs(d), ys = P.map(q => q.y), xs = P.map(q => q.x), clampY = (y: number) => Math.max(0, Math.min(G.ph, y)), clampX = (x: number) => Math.max(0, Math.min(G.pw, x));
    ctx.save(); ctx.fillStyle = GRIP; ctx.globalAlpha = 0.2;
    if (d.kind !== 'vline') { const y0 = clampY(Math.min(...ys)), y1 = clampY(Math.max(...ys)); if (y1 > y0) ctx.fillRect(G.pw + 1, y0, G.axisW - 2, y1 - y0); }
    if (d.kind === 'hline') { ctx.restore(); return; }
    const x0 = clampX(Math.min(...xs)), x1 = clampX(Math.max(...xs)); if (x1 > x0) ctx.fillRect(x0, G.ph + 1, x1 - x0, G.axisH - 2);
    ctx.globalAlpha = 1; ctx.font = '11px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const ends = [...new Map(P.map((q, i) => [Math.round(q.x), { x: q.x, g: d.pts[i].g }])).values()].sort((a, b) => a.x - b.x);
    let right = -1e9;
    for (const e of ends) {
      if (e.x < -40 || e.x > G.pw + 40) continue;
      const day = this.feed.days[Math.floor(e.g / 375)]; if (!day) continue;
      const m = ((Math.round(e.g) % 375) + 375) % 375, t = `${day.getDate()} ${this.feed.MON[day.getMonth()]}` + (typeof this.st.tf === 'number' ? ' ' + this.feed.hhmm(m) : " '" + String(day.getFullYear()).slice(2)), w = ctx.measureText(t).width + 10;
      let x = Math.max(w / 2, Math.min(G.pw - w / 2, e.x)); if (x - w / 2 < right + 2) x = right + 2 + w / 2; if (x + w / 2 > G.pw + 1) continue;
      right = x + w / 2;
      ctx.fillStyle = GRIP; ctx.fillRect(x - w / 2, G.ph + 3, w, G.axisH - 6); ctx.fillStyle = '#fff'; ctx.fillText(t, x, G.ph + G.axisH / 2 + 0.5);
    }
    ctx.restore();
  }
  /** Time left in the forming candle of this timeframe (sim clock; candles start at 09:15). Intraday and D only. */
  private countdown(): string | null {
    const sec = this.cb.sessionSeconds?.(); if (sec == null) return null;
    const tf = this.st.tf, n = tf === 'D' ? 375 : typeof tf === 'number' ? tf : 0; if (!n) return null;
    const m = Math.floor(sec / 60), start = Math.floor(m / n) * n, end = Math.min(start + n, 375);
    const left = Math.max(0, end * 60 - sec), h = Math.floor(left / 3600), mm = Math.floor(left % 3600 / 60), ss = left % 60;
    const two = (x: number) => String(Math.floor(x)).padStart(2, '0');
    return h ? `${h}:${two(mm)}:${two(ss)}` : `${two(mm)}:${two(ss)}`;
  }
  private drawPositionLine(l: PositionLine) {
    const { ctx, G, C } = this;
    if (l.p < G.ymin || l.p > G.ymax) return;
    const y = Math.round(this.yOfP(l.p)) + 0.5, x0 = l.g0 == null ? 0 : Math.max(0, this.px({ g: l.g0, p: l.p }).x);
    if (x0 >= G.pw) return;
    ctx.save(); ctx.strokeStyle = C.you; ctx.lineWidth = 1; ctx.globalAlpha = 0.9; ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(G.pw, y); ctx.stroke();
    if (l.g0 != null && x0 > 0) { ctx.fillStyle = C.you; ctx.beginPath(); ctx.arc(x0, y, 2.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1; ctx.font = '600 10.5px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle';
    const w1 = ctx.measureText(l.text).width, w2 = ctx.measureText(l.pnlText).width, w = w1 + w2 + 22, x = Math.max(4, G.pw - w - 8);   // at the right edge, left of the axis
    ctx.fillStyle = C.bg; ctx.globalAlpha = 0.9; ctx.fillRect(x, y - 9, w, 18); ctx.globalAlpha = 1;
    ctx.strokeStyle = C.you; ctx.strokeRect(x + 0.5, y - 8.5, w - 1, 17);
    ctx.fillStyle = C.ink; ctx.fillText(l.text, x + 6, y);
    ctx.fillStyle = l.pnl > 0 ? TP_COL : l.pnl < 0 ? SL_COL : C.text; ctx.fillText(l.pnlText, x + 16 + w1, y);
    ctx.restore();
  }
  /** A selected drawing's price next to the last price: its tag moves aside instead of hiding under it (0.29.0). */
  private asideY(p: number): number {
    const y = this.yOfP(p), l = this.yOfP(this.feed.spot()), low = l + (this.countdown() ? 27 : 9); if (l < this.G.top || l > this.G.bot || y < l - 18 || y > low + 9) return y;
    return y <= l ? l - 18 : low + 9;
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
  private legend() {
    const { ctx, st, B, NB, C } = this;
    const cr = st.cross ?? this.extCross();
    const ci = cr && cr.x < this.G.pw ? Math.round(this.iOfX(cr.x)) : NB - 1;
    const b = B[Math.max(0, Math.min(NB - 1, ci))]; if (!b) return;
    const prev = B[Math.max(0, Math.min(NB - 1, ci) - 1)], ch = prev ? b.c - prev.c : 0, col = b.c >= b.o ? C.up : C.dn;
    const tfName = ({ 1: '1m', 5: '5m', 15: '15m', 60: '1h', 240: '4h', D: '1D', W: '1W', M: '1M' } as any)[st.tf];
    ctx.font = '12px Manrope, Inter, sans-serif'; ctx.textBaseline = 'middle';
    let x = 8; const y = 12;
    const put = (t: string, c: string) => { ctx.fillStyle = c; ctx.fillText(t, x, y); x += ctx.measureText(t).width + 6; };
    put(this.feed.label + ' · ' + tfName + (this.feed.isLive() ? '' : ' · REPLAY'), C.text);
    if (!this.isMobile() || this.W > 420) { put('O', C.text); put(this.fmt0(b.o), col); put('H', C.text); put(this.fmt0(b.h), col); put('L', C.text); put(this.fmt0(b.l), col); put('C', C.text); put(this.fmt0(b.c), col); put((ch >= 0 ? '+' : '') + this.fmt0(ch), col); }
    else put('C ' + this.fmt0(b.c), col);
    if (b.fp && b.buyV != null && b.sellV != null) put('Δ ' + (b.buyV - b.sellV >= 0 ? '+' : '') + (b.buyV - b.sellV), b.buyV >= b.sellV ? C.up : C.dn);
  }
  private drawCandles(i0: number, i1: number) {
    const { ctx, B, C } = this, bw = Math.max(1, Math.round(this.view.bw * 0.72));
    for (let i = i0; i <= i1; i++) {
      const b = B[i], x = Math.round(this.xOfI(i)), col = b.c >= b.o ? C.up : C.dn;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + 0.5, this.yOfP(b.h)); ctx.lineTo(x + 0.5, this.yOfP(b.l)); ctx.stroke();
      const yo = this.yOfP(b.o), yc = this.yOfP(b.c); ctx.fillRect(x - Math.floor(bw / 2), Math.min(yo, yc), bw, Math.max(1, Math.abs(yc - yo)));
    }
  }
  private drawFlow(i0: number, i1: number) {
    const { ctx, B, C, G, view } = this;
    const ppp = (G.bot - G.top) / (G.ymax - G.ymin);
    let row = 1; for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 250, 500]) { row = s; if (s * ppp >= 15) break; }
    const numbers = view.bw >= 62 && row * ppp >= 12;
    ctx.font = '11px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle';
    for (let i = i0; i <= i1; i++) {
      const b = B[i], xc = this.xOfI(i), x0 = xc - view.bw / 2 + 1, col = b.c >= b.o ? C.up : C.dn;
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x0 + 3.5, this.yOfP(b.h)); ctx.lineTo(x0 + 3.5, this.yOfP(b.l)); ctx.stroke();
      ctx.fillRect(x0 + 1, Math.min(this.yOfP(b.o), this.yOfP(b.c)), 5, Math.max(1, Math.abs(this.yOfP(b.c) - this.yOfP(b.o))));
      if (!b.fp) { if (view.bw > 40) { ctx.fillStyle = C.text; ctx.globalAlpha = 0.6; ctx.textAlign = 'center'; ctx.fillText('no flow data', xc + 3, this.yOfP(b.h) - 8); ctx.textAlign = 'left'; ctx.globalAlpha = 1; } continue; }
      const rows: Record<number, [number, number]> = {}; let mx = 1, poc: number | null = null, pv = 0;
      for (const k in b.fp) { const p = +k, key = Math.floor(p / row) * row, r = rows[key] || (rows[key] = [0, 0]); r[0] += b.fp[k as any][0]; r[1] += b.fp[k as any][1]; }
      for (const k in rows) { const t = rows[k][0] + rows[k][1]; if (t > mx) mx = t; if (t > pv) { pv = t; poc = +k; } }
      const cx0 = x0 + 9, cw = Math.max(2, view.bw - 12);
      for (const k in rows) {
        const p = +k, r = rows[k], yTop = this.yOfP(p + row), yb = this.yOfP(p), hh = Math.max(1, yb - yTop - 1), t = r[0] + r[1];
        ctx.fillStyle = r[0] >= r[1] ? C.up : C.dn; ctx.globalAlpha = 0.12 + 0.5 * t / mx; ctx.fillRect(cx0, yTop + 0.5, cw * (numbers ? 1 : t / mx), hh); ctx.globalAlpha = 1;
        if (p === poc) { ctx.strokeStyle = C.poc; ctx.lineWidth = 1.2; ctx.strokeRect(cx0 + 0.5, yTop + 0.5, cw - 1, hh); }
        if (numbers) {
          const below = rows[p - row], above = rows[p + row];
          const buyImb = below && r[0] >= 3 * Math.max(1, below[1]) && r[0] >= 5, sellImb = above && r[1] >= 3 * Math.max(1, above[0]) && r[1] >= 5;
          const ym = yTop + hh / 2 + 0.5, mid = cx0 + cw / 2;
          ctx.textAlign = 'right'; ctx.fillStyle = sellImb ? C.dn : C.text; ctx.fillText(String(r[1]), mid - 6, ym);
          ctx.textAlign = 'center'; ctx.fillStyle = C.text; ctx.fillText('×', mid, ym);
          ctx.textAlign = 'left'; ctx.fillStyle = buyImb ? C.up : C.text; ctx.fillText(String(r[0]), mid + 6, ym);
        }
      }
      ctx.textAlign = 'center';
      if (view.bw >= 34 && b.buyV != null && b.sellV != null) { const d = b.buyV - b.sellV; ctx.fillStyle = d >= 0 ? C.up : C.dn; ctx.fillText('Δ ' + (d >= 0 ? '+' : '') + d, xc, G.ph - 24); ctx.fillStyle = C.text; ctx.fillText('V ' + b.v, xc, G.ph - 10); }
      ctx.textAlign = 'left';
    }
  }

  // ----- drawings -----
  private visibleDrawings(): Drawing[] {
    if (!this.ds || !this.showDrawings) return [];
    return this.ds.order().filter(d => visibleOn(d, this.st.tf, this.ds!.folders));
  }
  private drawDrawings() {
    const list = this.visibleDrawings(); this.tags = []; this.tagPaint = [];
    if (this.creating) {
      const c = this.creating;
      const os0 = this.oneShot ?? this.defaultFor(c.kind);
      list.push({ ...(os0 ?? {}), id: '_new', kind: c.kind, pts: toolPoints(c.kind) === 2 ? [c.a, c.b] : [c.a], style: os0?.style ?? this.style, folder: null, hidden: false, locked: false, tfs: null, tf0: this.st.tf, created: '', updated: '' });
    }
    for (const d of list) this.drawOne(d, this.sel.includes(d.id) || d.id === '_new');
    for (const paint of this.tagPaint) { this.ctx.save(); paint(); this.ctx.restore(); }
    if (this.quick) {                                                 // quick measure: blue up, red down, like TradingView
      const q = this.quick, col = q.b.p >= q.a.p ? '#2962ff' : '#f23645';
      this.drawOne({ id: '_quick', kind: 'range', pts: [q.a, q.b], style: { color: col, width: 1, dash: false, fill: true }, folder: null, hidden: false, locked: false, tfs: null, tf0: this.st.tf, created: '', updated: '' }, false);
    }
    if (this.area) {                                                  // selection by area (Ctrl + drag)
      const { ctx } = this, a = this.area, x = Math.min(a.x0, a.x1), y = Math.min(a.y0, a.y1), w = Math.abs(a.x1 - a.x0), h = Math.abs(a.y1 - a.y0);
      ctx.save(); ctx.fillStyle = '#2962ff'; ctx.globalAlpha = 0.12; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 0.9; ctx.strokeStyle = '#2962ff'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w, h); ctx.restore();
    }
  }
  private drawOne(d: Drawing, sel: boolean) {
    const { ctx, G } = this, s = d.style, P = this.pxs(d);
    ctx.save();
    const alpha = Math.max(0.05, Math.min(1, s.opacity ?? 1));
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
        ctx.fillStyle = s.textColor ?? s.color;
        ctx.fillText(d.text || 'Text', a.x, a.y);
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
    }
    if (d.text && d.kind !== 'text' && d.kind !== 'range' && !isPatch(d.kind)) this.drawLabel(d, P);
    if (sel || (this.hover?.id === d.id && this.hover.z.k !== 'fill')) this.drawGrips(d);
    ctx.restore();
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
  private drawPatch(d: Drawing, sel: boolean) {
    const { ctx, C } = this, b = this.patchBox(d), v = this.patchView?.(d) ?? null, inTrade = !!d.patch?.inTrade;
    const a = inTrade || sel ? 1 : 0.6, w = Math.max(1, b.x1 - b.x0);
    ctx.setLineDash([]);
    const zone = (y: number, col: string) => {
      const top = Math.min(b.yE, y), h = Math.abs(y - b.yE);
      ctx.globalAlpha = a * (sel ? 0.24 : 0.13); ctx.fillStyle = col; ctx.fillRect(b.x0, top, w, h);
      if (sel) { ctx.globalAlpha = 0.85; ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(b.x0 + 0.5, top + 0.5, w - 1, Math.max(0, h - 1)); }
    };
    zone(b.yT, TP_COL); zone(b.yS, SL_COL);
    const decided = this.patchProgressDraw(d, b, v, sel);
    ctx.globalAlpha = a;
    if (!inTrade && !sel) { ctx.strokeStyle = C.axis; ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.strokeRect(b.x0 + 0.5, b.top + 0.5, w - 1, b.bot - b.top - 1); ctx.setLineDash([]); }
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
    for (const [g, yZ, col] of [[v.tpAvgG, b.yT, TP_COL], [v.slAvgG, b.yS, SL_COL]] as [number | null, number, string][]) {   // average time to TP / SL
      if (g == null) continue; const x = this.px({ g, p: 0 }).x; if (x <= b.x0 || x >= b.x1) continue;
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, b.yE); ctx.lineTo(x, yZ); ctx.stroke(); ctx.setLineDash([]);
    }
    label(b.yT, v.tpL1, v.tpL2, v.tpPos, TP_COL); label(b.yS, v.slL1, v.slL2, v.slPos, SL_COL);
    ctx.font = '700 10.5px Manrope, Inter, sans-serif';                                              // contract chip on the entry line
    const mode = ` ${v.chipMode} `, cw = ctx.measureText(v.chip).width + ctx.measureText(mode).width + 22, cx = b.x0 + 4, cy = b.yE;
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
    const { ctx, C } = this, feed = this.feed;
    const geo = geoOf(d.kind as 'long' | 'short', d.pts), up = geo.side === 'long', dir = up ? 1 : -1, out = this.endedAt(d); if (out != null) geo.g1 = Math.min(geo.g1, Math.max(geo.g0 + 1, out + 1));      // what came after the exit does not count
    const m1 = feed.bars(1 as TF), last1 = m1.bars[m1.n - 1]; if (!last1) return null;
    const lo1 = lowerG(m1.bars, m1.n, geo.g0), hi1 = lowerG(m1.bars, m1.n, geo.g1);
    if (lo1 >= m1.n || lo1 >= hi1) return null;                                                // the patch has not started yet
    const running = last1.g >= geo.g0 && last1.g < geo.g1;
    const pr = patchProgress(geo, m1.bars.slice(lo1, hi1), !!v?.linked || !!d.patch?.pos, running ? feed.spot() : null);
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
    for (const [dist, toward, col, lvl] of [[a, 1, TP_COL, geo.tp], [bb, -1, SL_COL, geo.sl]] as [number, number, string, number][]) {
      if (iEnd < iE || !(dist > 0)) continue;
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
      const yL = this.yOfP(lvl), gr = ctx.createLinearGradient(0, b.yE, 0, yL);
      gr.addColorStop(0, col + '1f'); gr.addColorStop(1, col + (sel ? 'cc' : '99'));
      ctx.globalCompositeOperation = dark ? 'screen' : 'source-over'; ctx.fillStyle = gr; ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.beginPath(); ctx.moveTo(steps[0][0], b.yE);                                      // the level line itself
      for (const [xa, xb, r] of steps) { ctx.lineTo(xa, yOf(r)); ctx.lineTo(xb, yOf(r)); }
      ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.95; ctx.shadowColor = col; ctx.shadowBlur = dark ? 6 : 0; ctx.stroke();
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
      const t = pr.decided === 'both' ? 'TP and SL in one minute' : `${pr.decided === 'tp' ? 'TP' : 'SL'} hit ${this.feed.hhmm(((pr.gHit as number) % 375 + 375) % 375)}`;
      const tw = ctx.measureText(t).width + 12, ty = pr.decided === 'sl' ? b.yS : b.yT, bx = Math.min(Math.max(b.x0, xHitEnd - tw / 2), b.x1 - tw);
      const byy = (ty === b.top ? ty - 11 : ty + 11);
      ctx.fillStyle = col; ctx.fillRect(bx, byy - 8, tw, 16); ctx.fillStyle = '#fff'; ctx.fillText(t, bx + 6, byy);
      ctx.restore();
      return pr.decided;
    }
    if (pr.nowPct != null && running) {                                                     // running: NIFTY now through the patch
      const xNow = Math.min(b.x1, this.xOfI(NB - 1)), yNow = this.yOfP(feed.spot()), toTP = pr.nowPct >= 0, col = toTP ? TP_COL : SL_COL;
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
    ctx.strokeStyle = s.color; ctx.setLineDash([]); ctx.globalAlpha = alpha; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.globalAlpha = 1;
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
    }
    if (d.text && d.kind !== 'text' && d.kind !== 'range' && !isPatch(d.kind)) { const r = this.labelBox(d, P); if (r) s.labels.push({ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h }); }
    return s;
  }
  /** Drawings on screen, from the top one down, as the mouse sees them. */
  private candidates(only?: string[]): Candidate[] {
    if (!this.ds) return [];
    return this.visibleDrawings().filter(d => !only || only.includes(d.id)).reverse().map(d => ({ id: d.id, shape: this.shapeOf(d), selected: this.sel.includes(d.id), locked: isLocked(d, this.ds!.folders) }));
  }
  /** Does pressing here drag the drawing? Its inside only when it is selected (a patch or a text always); otherwise the chart scrolls. */
  private grabs(h: Hit | null) { return !!h && (h.z.k !== 'fill' || h.selected || !!this.ds && ['long', 'short', 'text'].includes(this.ds.items[h.id]?.kind) && this.endedAt(this.ds.items[h.id]) == null); }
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
      default: { const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; return { x: Math.min(G.pw - w - 4, Math.max(4, mx - w / 2)), y: my - h - 6, w, h }; }
    }
  }
  private drawLabel(d: Drawing, P: Pt[]) {
    const r = this.labelBox(d, P); if (!r) return;
    const { ctx } = this;
    ctx.save(); ctx.setLineDash([]);
    const pos = textPosOf(d), onLine = hasTextPos(d.kind) && (d.kind === 'vline' ? pos.h === 'center' : d.kind !== 'rect' && pos.v === 'middle');
    if (onLine) { const a0 = ctx.globalAlpha; ctx.globalAlpha = 1; ctx.fillStyle = this.C.bg; ctx.fillRect(r.x - 4, r.y - 1, r.w + 8, r.h + 1); ctx.globalAlpha = a0; }   // the line breaks around the text
    ctx.font = this.labelFont(d); ctx.textBaseline = 'top'; ctx.fillStyle = d.style.textColor ?? d.style.color;
    ctx.fillText(d.text || '', r.x, r.y + 1); ctx.restore();
  }
  private finishCreate() {
    const c = this.creating; if (!c || !this.ds) return;
    this.creating = null;
    if (c.kind === 'text') { this.cb.onTextRequest?.({ anchor: c.a }); this.oneShot = null; this.tool = null; this.cb.onToolDone?.(); this.setCursor(this.st.cross); this.draw(); return; }
    const now = new Date().toISOString();
    const keep = this.stay && !isPatch(c.kind);
    const os: Chart['oneShot'] = this.oneShot ?? this.defaultFor(c.kind); if (!keep) this.oneShot = null;
    const d: Drawing = { id: newId(), kind: c.kind, pts: toolPoints(c.kind) === 2 ? [c.a, c.b] : [c.a], style: { ...(os?.style ?? this.style) }, folder: null,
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
    if (isPatch(c.kind) && this.patchFactory) Object.assign(d, this.patchFactory(c.kind, c.a));
    if (keep) { this.ds.add(d); this.draw(); return; }               // stay in drawing mode: the next click starts the next one
    this.ds.add(d); this.tool = null; this.select(d.id); this.cb.onToolDone?.(); this.setCursor(this.st.cross); this.draw();
  }

  // ----- interactions (0.29.0: checked against TradingView's own chart, step by step) -----
  reset() { const v = this.view || this.getView(); v.bw = this.st.type === 'flow' ? (this.isMobile() ? 70 : 96) : (this.isMobile() ? 6 : 8); v.end = null; v.autoY = true; this.draw(); }
  /** Back to the latest candle with the normal right margin. */
  goLive() { this.getView().end = null; this.draw(); }
  /** The days this timeframe has candles for, as yyyy-mm-dd. */
  dateRange(): { first: string; last: string } | null {
    const b = this.feed.bars(this.st.tf), day = (i: number) => isoDay(this.feed.days[b.bars[i].d]); return b.n ? { first: day(0), last: day(b.n - 1) } : null;
  }
  /** Go to date (Alt+G): that day and time in the middle, with the crosshair on its candle until the mouse moves. A weekend or a
   *  holiday goes to the next trading day. */
  goToDate(date: string, time: string) {
    this.draw(); const days = this.feed.days, B = this.B, NB = this.NB; if (!NB) return;
    const [h, m] = time.split(':').map(Number), min = Math.max(0, Math.min(374, (h || 0) * 60 + (m || 0) - 555)), end = B[NB - 1].d; let d = B[0].d; while (d < end && isoDay(days[d]) < date) d++;
    const i = Math.max(0, Math.min(NB - 1, Math.floor(indexOfG(B, NB, d * 375 + min, this.span()) + 1e-6)));
    this.stopGlide(); this.view.autoY = true; this.setEnd(i + this.G.pw / this.view.bw / 2); this.draw(); this.st.cross = { x: this.xOfI(i), y: this.yOfP(B[i].c) }; this.draw();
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
    const step = nudgeStep(1 / this.ppp()); ds.updateMany(ids, d => ({ pts: this.shifted(d, d.pts, dx, dy * step) }), false); this.requestDraw(); return true;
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
    this.hover = this.ds && this.showDrawings && !this.tool && !this.pick && G && p.x < G.pw && p.y < G.ph ? pickZone(this.candidates(), p, MOUSE) : null;
  }
  /** The mouse pointer says what a press would do: scroll (cross), move, resize a side or a corner, copy (Ctrl), scale an axis. */
  private setCursor(p: Pt | null) {
    const G = this.G, g = this.drag, h = this.hover; let c = 'crosshair';
    if (g?.k === 'pan') c = g.moved ? 'grabbing' : 'crosshair';
    else if (g?.k === 'move') c = g.on ? 'grabbing' : 'move';
    else if (g?.k === 'part') c = g.cur;
    else if (g?.k === 'y') c = 'ns-resize';
    else if (g?.k === 'x') c = 'ew-resize';
    else if (p && G && p.x > G.pw && p.y <= G.ph) c = 'ns-resize';
    else if (p && G && p.y > G.ph) c = 'ew-resize';
    else if (this.tool || this.pick) c = 'crosshair';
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
      g.on = true;
    }
    if (g.k === 'move') {
      let dx = p.x - g.x0, dy = p.y - g.y0;
      if (this.mods.shift) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }         // Shift: only sideways or only up and down
      let dP = tickP(this.pOfY(g.y0 + dy) - this.pOfY(g.y0));
      const lead = (g.ids as string[]).map(id => ds.items[id]).find(d => d && isPatch(d.kind));     // Ctrl: a patch's entry snaps to an open trade's entry level (0.14.0)
      if (lead && !g.copy) { const e0 = (g.pts[lead.id] as Anchor[])[0].p, s = this.snapToEntry(e0 + dP); if (s != null) dP = s - e0; }
      const dI = Math.round(dx / this.view.bw);
      ds.updateMany(g.ids, d => ({ pts: this.shifted(d, g.pts[d.id], dI, dP) }), false); return;
    }
    const d = ds.items[g.id], from = g.pts as Anchor[]; if (!d) { this.drag = null; return; }
    const q = { x: p.x + g.ox, y: p.y + g.oy }, k = d.kind; let pts: Anchor[];
    if (g.e) { const at = this.anchorAt(q.x, q.y); pts = isPatch(k) ? movePatchSide(k, from, g.e, at) : moveEdge(from, g.e, at); }
    else if (isPatch(k)) { const at = this.anchorAt(q.x, q.y); pts = g.h === 0 ? movePatchSide(k, from, 'r', at) : movePatchHandle(k, from, g.h, at); }
    else if (k === 'rect' || k === 'gann' || k === 'range') {
      const [a, b] = from, fixed: Anchor = g.h === 0 ? b : g.h === 1 ? a : g.h === 2 ? { g: b.g, p: a.p } : { g: a.g, p: b.p };
      pts = moveRectCorner(from, g.h, this.linePoint(k, fixed, q.x, q.y));
    } else {
      const at = from.length === 2 ? this.linePoint(k, from[1 - g.h], q.x, q.y) : this.anchorAt(q.x, q.y);
      pts = from.map(x => ({ ...x }));
      if (k === 'hline') pts[0].p = at.p; else if (k === 'vline') pts[0].g = at.g; else pts[g.h] = at;
    }
    ds.update(d.id, { pts }, false);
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
    if (!this.G) return;
    if (p.x > this.G.pw) { this.view.autoY = true; this.draw(); } else if (p.y > this.G.ph) this.reset();
    else if (this.ds && this.showDrawings && !this.tool && !this.pick) {
      const hit = pickZone(this.candidates(), p, this.pointerTouch ? TOUCH : MOUSE), d = hit && this.ds.items[hit.id]; if (!d || isPatch(d.kind)) return;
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
      if (this.tool) { if (!this.cancelDrawing()) { this.setTool(null); this.cb.onToolDone?.(); } return; }     // right-click puts the tool down, like Esc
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
      if (p.x > G.pw) { this.drag = { k: 'y', y0: p.y, a: view.autoY ? G.ymin : view.ymin, b: view.autoY ? G.ymax : view.ymax }; this.setCursor(p); return; }
      if (p.y > G.ph) { this.drag = { k: 'x', x0: p.x, bw0: view.bw }; this.setCursor(p); return; }
      const pan = (click: string | null = null) => { this.drag = { k: 'pan', x0: p.x, y0: p.y, end0: view.end, a: G.ymin, b: G.ymax, moved: false, click, touch, trail: [[performance.now(), view.end]] }; };
      if (touch && !this.tool && !this.pick) {                          // long press: the crosshair under the finger; let go without moving: the menu
        this.press = { e: { clientX: e.clientX, clientY: e.clientY }, timer: setTimeout(() => {
          const at = this.press; this.press = null; if (!at || !this.drag || this.drag.on || this.drag.moved) return;
          this.drag = { k: 'cross', x0: p.x, y0: p.y, moved: false, e: at.e }; this.st.cross = p; navigator.vibrate?.(12); this.draw();
        }, 450) };
      }
      if (e.button === 1) { e.preventDefault(); pan(); return; }        // the middle button always scrolls, whatever is under it
      if (this.pick) { pan(); return; }                                 // choosing a replay start: drag scrolls, a click chooses
      if (this.quick && !this.quick.done) { this.quick.b = this.anchorAt(p.x, p.y); this.quick.done = true; this.draw(); return; }   // quick measure: second click
      if (this.quick) { this.quick = null; this.requestDraw(); }                                                                     // any later click clears it
      if (this.ds && this.tool) {                                      // drawing: by dragging, or click then click
        const a = this.anchorAt(p.x, p.y);
        if (this.creating) {
          if (Math.hypot(p.x - this.creating.x0, p.y - this.creating.y0) < 4) return;                 // a double click is not a second point
          this.creating.b = this.linePoint(this.creating.kind, this.creating.a, p.x, p.y); this.finishCreate(); return;
        }
        this.creating = { kind: this.tool, a, b: a, moved: false, x0: p.x, y0: p.y };
        if (toolPoints(this.tool) === 1) { this.finishCreate(); return; }
        this.drag = { k: 'create' }; this.draw(); return;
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
          if (z.k === 'grip') { const q = s.grips.find(x => x.h === z.h)!; ox = q.x - p.x; oy = q.y - p.y; }
          else { const q = s.sides.find(x => x.e === z.e)!; if (q.a.y === q.b.y) oy = q.a.y - p.y; else ox = q.a.x - p.x; }
          this.drag = { k: 'part', id: hit.id, h: z.k === 'grip' ? z.h : -1, e: z.k === 'edge' ? z.e : null, cur: z.cur, ox, oy, x0: p.x, y0: p.y, pts: this.pointsOf([hit.id])[hit.id], on: false, touch };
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
      if (this.cb.onCross && G && mouse) this.cb.onCross(p.x < G.pw && p.y > G.top && p.y < G.bot && this.NB ? { g: gOfIndex(this.B, this.NB, this.iOfX(p.x), this.span()), p: this.pOfY(p.y) } : null);
      if (drag?.k === 'cross') { if (Math.hypot(p.x - drag.x0, p.y - drag.y0) > 8) drag.moved = true; this.requestDraw(); return; }
      if (this.creating && G && (drag?.k === 'create' || !drag)) {          // the second point follows the pointer
        this.creating.b = this.linePoint(this.creating.kind, this.creating.a, p.x, p.y);
        if (Math.hypot(p.x - this.creating.x0, p.y - this.creating.y0) > 4) this.creating.moved = true;
        this.requestDraw(); return;
      }
      if (this.quick && !this.quick.done && G) {
        this.quick.b = this.anchorAt(p.x, p.y);
        if ((e.buttons & 1) && Math.hypot(p.x - this.quick.x0, p.y - this.quick.y0) > 4) this.quick.dragged = true;   // press, drag, release also measures
        this.requestDraw(); return;
      }
      if (drag?.k === 'area' && this.area) { this.area.x1 = p.x; this.area.y1 = p.y; this.requestDraw(); return; }
      if (drag && (drag.k === 'move' || drag.k === 'part' || drag.k === 'ctrl')) { this.dragTo(p); this.setCursor(p); this.requestDraw(); return; }
      if (!drag) { if (mouse) { this.updateHover(p); this.setCursor(p); } this.requestDraw(); return; }
      if (drag.k === 'pan') {
        const dx = p.x - drag.x0, dy = p.y - drag.y0;
        if (!drag.moved) { if (Math.abs(dx) + Math.abs(dy) <= (drag.touch ? 8 : 4)) return; drag.moved = true; if (drag.touch) this.st.cross = null; }
        this.setEnd(drag.end0 - dx / view.bw);
        if (!view.autoY) { const pp = (drag.b - drag.a) / (G.bot - G.top); view.ymin = drag.a + dy * pp; view.ymax = drag.b + dy * pp; }
        const now = performance.now(); drag.trail.push([now, view.end]); while (drag.trail.length > 2 && now - drag.trail[0][0] > 90) drag.trail.shift();
        this.setCursor(p);
      } else if (drag.k === 'y') {
        const f = Math.exp((p.y - drag.y0) * 0.006), mid = (drag.a + drag.b) / 2, half = (drag.b - drag.a) / 2 * f;
        view.autoY = false; view.ymin = mid - half; view.ymax = mid + half;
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
      if (drag.k === 'create') { if (lost) this.creating = null; if (this.creating?.moved) this.finishCreate(); else this.draw(); return; }   // no drag: wait for the second click
      if (drag.k === 'part' || drag.k === 'move') {
        if (!drag.on && drag.inside && !lost) { const id = smallestFill(this.candidates(), p); if (id && !this.sel.includes(id)) this.select(id); }   // a click inside: the smallest zone there
        if (!mouse && !drag.on && !lost) this.tapped(p);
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
      if (p.x > G.pw && !e.ctrlKey) { const f = Math.exp((dy || dx) * 0.0012), mid = (G.ymin + G.ymax) / 2, half = (G.ymax - G.ymin) / 2 * f; view.autoY = false; view.ymin = mid - half; view.ymax = mid + half; this.requestDraw(); return; }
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
      else if (this.creating) this.creating.b = this.linePoint(this.creating.kind, this.creating.a, p.x, p.y);
      this.setCursor(p); this.requestDraw();
    };
    const blur = () => { this.mods = { ctrl: false, shift: false }; };
    window.addEventListener('keydown', key); window.addEventListener('keyup', key); window.addEventListener('blur', blur);
    this.offKeys = () => { window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); window.removeEventListener('blur', blur); };
  }
}
