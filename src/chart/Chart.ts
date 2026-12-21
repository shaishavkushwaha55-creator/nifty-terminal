// Canvas chart: TypeScript port of v2's chart.js (pan, zoom, axis scaling, pinch, crosshair,
// volume, VWAP, footprint, X-ray) plus drawing tools (Stage 1, app 0.9.0; model in drawings.ts).
// The chart reads data only through ChartFeed, so a Kite feed can replace the sim later.
import type { ChartPalette } from './themes';
import { geoOf, movePatchHandle, patchProgress, pts as ptsText } from '../core/patch';
import { boxesOverlap, dashOf, hasTextPos, isPatch, spanText, textPosOf, constrain45, distToSegment, extendRay, fibPrice, gannPrice, gannTime, gOfIndex, indexOfG, isLocked, levelsOf, levelText, magnetPrice, moveRectCorner, newId, tlevelsOf, toolPoints, visibleOn, type Anchor, type Drawing, type DrawingSet, type DrawStyle, type Level, type MagnetMode, type Pt, type ToolDefault, type ToolKind } from './drawings';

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
}
/** An open paper position on the NIFTY chart (0.13.0): a thin line at the NIFTY level where it was entered, with live P&L. */
export interface PositionLine { g0: number | null; p: number; text: string; pnl: number; pnlText: string }
export const TP_COL = '#089981', SL_COL = '#f23645';
/** First bar index whose start minute is at or after g (binary search on sorted g). */
function lowerG(bars: { g: number }[], n: number, g: number) { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (bars[m].g < g) lo = m + 1; else hi = m; } return lo; }
export interface ChartCallbacks {
  overlays?: () => Overlay[];
  /** The crosshair moved (time as a global minute, price), or left the chart: for a second chart (0.17.1). */
  onCross?: (at: { g: number; p: number } | null) => void;
  /** Double-click on a drawing: open its settings (0.18.0). */
  onDrawingSettings?: (id: string, tab: 'style' | 'text') => void;
  onContext?: (info: { x: number; y: number; price: number | null; g: number | null }) => void;
  onBarSelect?: (bar: FeedBar | null) => void;
  onViewChange?: () => void;
  /** Drawing tools: selection changed, a tool finished, or a text drawing needs its words. */
  onDrawingSelect?: (ids: string[]) => void;
  onToolDone?: () => void;
  onTextRequest?: (req: { anchor: Anchor } | { id: string }) => void;
  /** Open positions to mark on the chart, and seconds since 09:15 for the candle countdown (null = closed or history). */
  positionLines?: () => PositionLine[];
  sessionSeconds?: () => number | null;
  /** NIFTY levels a point snaps to while Ctrl is held (0.14.0): the entry levels of open trades. */
  snapLevels?: () => number[];
}
/** end = index of the bar at the right edge (fractional; past the last bar = empty space).
 *  follow = the last bar is on screen, so the view moves with new bars keeping `off` bars of space on the right. */
interface View { bw: number; end: number | null; follow: boolean; off: number; autoY: boolean; ymin: number; ymax: number }

export interface ChartState { tf: TF; type: 'candle' | 'flow'; vol: boolean; vwap: boolean; xray: boolean; magnet: boolean; magnetMode: MagnetMode }

export class Chart {
  readonly st: ChartState & { views: Record<string, View>; cross: { x: number; y: number } | null; selBar: number | null; ext: { g: number; p: number } | null } = {
    tf: 5, type: 'candle', vol: true, vwap: true, xray: false, magnet: false, magnetMode: 'off', views: {}, cross: null, selBar: null, ext: null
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
  private area: { x0: number; y0: number; x1: number; y1: number; add: boolean; right: boolean } | null = null;
  private suppressMenu = false;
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
  setPick(f: ((g: number) => void) | null) { if (!f === !this.pick) { this.pick = f; return; } this.pick = f; if (f) this.quick = null; this.cv.style.cursor = f ? 'crosshair' : ''; this.requestDraw(); }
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
  destroy() { this.ro.disconnect(); cancelAnimationFrame(this.raf); this.cv.remove(); }
  setPalette(p: ChartPalette) { this.pal = p; this.draw(); }
  setFeed(f: ChartFeed) { this.feed = f; this.st.views = {}; this.draw(); }
  set(s: Partial<ChartState>) { Object.assign(this.st, s); this.st.selBar = null; this.draw(); }
  setDrawings(ds: DrawingSet | null) { this.ds = ds; this.draw(); }
  /** Show the crosshair of another chart (same time and price), or remove it (0.17.1). */
  setExternalCross(at: { g: number; p: number } | null) { const a = this.st.ext, b = at; if (a === b || (a && b && a.g === b.g && a.p === b.p)) return; this.st.ext = at; this.requestDraw(); }
  /** The other chart's crosshair, in this chart's pixels; null when there is none or it is outside this chart's plot. */
  private extCross(): { x: number; y: number } | null {
    const e = this.st.ext, G = this.G; if (!e || !G || !this.NB) return null;
    const x = this.xOfI(Math.round(indexOfG(this.B, this.NB, e.g, this.span()))), y = this.yOfP(e.p);
    return x >= 0 && x < G.pw && y >= G.top && y <= G.bot ? { x, y } : null;
  }
  setTool(t: ToolKind | null) { this.tool = t; this.creating = null; if (!t) this.oneShot = null; if (t) this.select(null); this.cv.style.cursor = t ? 'crosshair' : ''; this.draw(); }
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
  cancelDrawing() { if (this.creating) { this.creating = null; this.draw(); return true; } return false; }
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
  /** Pixel → time/price anchor, snapped to the nearest open/high/low/close by the magnet. */
  /** With Ctrl held: the nearest trade-entry level within 12 px, if any (free movement otherwise). */
  private snapToEntry(p: number): number | null {
    if (!this.mods.ctrl || !this.cb.snapLevels) return null;
    const y = this.yOfP(p); let best: number | null = null, dy = 12;
    for (const l of this.cb.snapLevels()) { const d = Math.abs(this.yOfP(l) - y); if (d <= dy) { dy = d; best = l; } }
    return best;
  }
  private anchorAt(x: number, y: number, magnet = true): Anchor {
    if (magnet) { const e = this.snapToEntry(this.pOfY(y)); if (e != null) return { g: gOfIndex(this.B, this.NB, this.iOfX(x), this.span()), p: e }; }
    let idx = this.iOfX(x), p = this.pOfY(y);
    const bi = Math.round(idx);
    if (magnet && bi >= 0 && bi < this.NB) { const s = magnetPrice(this.B[bi], p, this.magnetNow(), this.ppp()); if (s != null) { p = s; idx = bi; } }
    return { g: gOfIndex(this.B, this.NB, idx, this.span()), p: Math.round(p * 100) / 100 };
  }
  /** The moving point of a line: with Shift it stays horizontal, vertical or at 45° from the fixed point. */
  private linePoint(kind: ToolKind, fixed: Anchor, x: number, y: number): Anchor {
    if (!this.mods.shift || !(kind === 'trend' || kind === 'ray' || kind === 'arrow')) return this.anchorAt(x, y);
    const q = constrain45(this.px(fixed), { x, y });
    const a = this.anchorAt(q.x, q.y, false);
    if (Math.abs(q.y - this.px(fixed).y) < 0.01) a.p = fixed.p;          // exactly level
    if (Math.abs(q.x - this.px(fixed).x) < 0.01) a.g = fixed.g;          // exactly vertical
    return a;
  }
  private px(a: Anchor): Pt { return { x: this.xOfI(indexOfG(this.B, this.NB, a.g, this.span())), y: this.yOfP(a.p) }; }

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
    G.top = 28; G.bot = ph - (showVol ? ph * 0.2 : 10) - flowFoot;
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
    const tlabels: [number, string][] = [];
    for (let i = Math.max(0, i0); i <= i1; i++) { if (i % lstep === 0) { const x = Math.round(this.xOfI(i)) + 0.5; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ph); ctx.stroke(); tlabels.push([x, this.timeLabel(B[i], i > 0 && B[i - 1].d !== B[i].d && typeof st.tf === 'number', lstep >= (st.tf === 'W' ? 4 : 15))]); } }
    if (st.selBar != null && st.selBar >= i0 && st.selBar <= i1) { ctx.fillStyle = C.cross; ctx.globalAlpha = 0.12; ctx.fillRect(this.xOfI(st.selBar) - view.bw / 2, 0, view.bw, ph); ctx.globalAlpha = 1; }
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
    let lastX = -1e9; tlabels.forEach(([x, t]) => { if (x - lastX > 60 && x > 20 && x < pw - 10) { ctx.fillText(t, x, ph + axisH / 2); lastX = x; } });
    ctx.textAlign = 'left';
    ov.forEach(o => { if (o.p >= G.ymin && o.p <= G.ymax) this.axisTag(o.p, o.color || C.you, this.fmt0(o.p)); });
    for (const d of this.visibleDrawings()) {                       // price tags for horizontal lines and the selected drawing
      if (isPatch(d.kind)) {                                           // selected patch: entry, TP and SL on the axis
        if (this.sel.length === 1 && d.id === this.sel[0]) ([[d.pts[0].p, C.lbl], [d.pts[1].p, TP_COL], [d.pts[2].p, SL_COL]] as [number, string][])
          .forEach(([p, col]) => { if (p >= G.ymin && p <= G.ymax) this.axisTag(p, col, this.fmtP(p)); });
        continue;
      }
      const tags = d.kind === 'hline' || d.kind === 'hray' ? [d.pts[0].p] : this.sel.length === 1 && d.id === this.sel[0] ? d.pts.map(q => q.p) : [];
      for (const p of tags) if (p >= G.ymin && p <= G.ymax) this.axisTag(p, d.style.color, this.fmtP(p));
    }
    for (const l of posLines) if (l.p >= G.ymin && l.p <= G.ymax) this.axisTag(l.p, C.you, this.fmtP(l.p));
    if (lastP >= G.ymin && lastP <= G.ymax) {
      this.axisTag(lastP, lastCol, this.fmtP(lastP));
      const cd = this.countdown();                                   // time left in the forming candle, like TradingView
      if (cd) { const y = this.yOfP(lastP) + 18; ctx.fillStyle = lastCol; ctx.globalAlpha = 0.85; ctx.fillRect(G.pw + 1, y - 9, G.axisW - 2, 18); ctx.globalAlpha = 1;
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
  private axisTag(p: number, col: string, txt: string, cross?: boolean) {
    const { ctx, G } = this, y = this.yOfP(p);
    ctx.fillStyle = col; ctx.fillRect(G.pw + 1, y - 9, G.axisW - 2, 18);
    ctx.fillStyle = '#fff'; ctx.font = (cross ? '' : '600 ') + '11px "JetBrains Mono", Consolas, monospace'; ctx.textBaseline = 'middle'; ctx.fillText(txt, G.pw + 5, y);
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
    return this.ds.list().filter(d => visibleOn(d, this.st.tf, this.ds!.folders));
  }
  private drawDrawings() {
    const list = this.visibleDrawings();
    if (this.creating) {
      const c = this.creating;
      const os0 = this.oneShot ?? this.defaultFor(c.kind);
      list.push({ ...(os0 ?? {}), id: '_new', kind: c.kind, pts: toolPoints(c.kind) === 2 ? [c.a, c.b] : [c.a], style: os0?.style ?? this.style, folder: null, hidden: false, locked: false, tfs: null, tf0: this.st.tf, created: '', updated: '' });
    }
    for (const d of list) this.drawOne(d, this.sel.includes(d.id) || d.id === '_new');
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
    const { ctx, G } = this, s = d.style, P = d.pts.map(a => this.px(a));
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
        const fs = s.textSize ?? 12 + s.width;
        ctx.font = `${s.italic ? 'italic ' : ''}${s.bold === false ? 400 : s.bold ? 800 : 600} ${fs}px Manrope, Inter, sans-serif`; ctx.textBaseline = 'bottom';
        ctx.fillStyle = s.textColor ?? s.color;
        ctx.fillText(d.text || 'Text', a.x, a.y);
        if (sel) { const w = ctx.measureText(d.text || 'Text').width; ctx.globalAlpha = 0.5; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.strokeRect(a.x - 3, a.y - fs - 5, w + 6, fs + 8); ctx.globalAlpha = alpha; }
        break;
      }
      case 'range': {
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        ctx.globalAlpha = 0.12; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1; ctx.lineWidth = 1;
        const xm = (a.x + b.x) / 2; line({ x: xm, y: a.y }, { x: xm, y: b.y });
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
    if (sel) {
      ctx.setLineDash([]); ctx.lineWidth = 1.5;
      const hs = this.handles(d, P);
      for (const h of hs) { ctx.beginPath(); ctx.arc(h.x, h.y, 4.5, 0, Math.PI * 2); ctx.fillStyle = this.C.bg; ctx.fill(); ctx.strokeStyle = s.color; ctx.stroke(); }
    }
    ctx.restore();
  }
  /** Long/Short patch: TP zone, SL zone and entry line from start to end. Selected: labels with ₹, contract chip,
   *  average TP/SL times and the time ruler. Not selected: light colour and a small tag (design "Real desk"). */
  private patchBox(d: Drawing) {
    const E = d.pts[0], T = d.pts[1], S = d.pts[2], x0 = this.px(E).x, x1 = this.px(T).x;
    const yE = this.yOfP(E.p), yT = this.yOfP(T.p), yS = this.yOfP(S.p);
    return { x0: Math.min(x0, x1), x1: Math.max(x0, x1), yE, yT, yS, top: Math.min(yT, yS), bot: Math.max(yT, yS) };
  }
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
      const t = v.pid + (decided === 'tp' ? ' TP ✓' : decided === 'sl' ? ' SL ✗' : decided ? ' TP+SL' : '') + (v.warn ? ' ⚠' : '') + (v.closed ? ' closed' : v.inTrade ? '' : ' idea'), tw = ctx.measureText(t).width + 10;
      ctx.fillStyle = C.bg; ctx.globalAlpha = 0.9; ctx.fillRect(b.x0, b.bot + 4, tw, 16); ctx.globalAlpha = 1;
      ctx.strokeStyle = v.warn ? '#ffb020' : C.lbl; ctx.lineWidth = 1; ctx.strokeRect(b.x0 + 0.5, b.bot + 4.5, tw - 1, 15);
      ctx.fillStyle = C.text; ctx.fillText(t, b.x0 + 5, b.bot + 12); return;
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
    const geo = geoOf(d.kind as 'long' | 'short', d.pts), up = geo.side === 'long', dir = up ? 1 : -1;
    const m1 = feed.bars(1 as TF), last1 = m1.bars[m1.n - 1]; if (!last1) return null;
    const lo1 = lowerG(m1.bars, m1.n, geo.g0), hi1 = lowerG(m1.bars, m1.n, geo.g1);
    if (lo1 >= m1.n || lo1 >= hi1) return null;                                                // the patch has not started yet
    const running = last1.g >= geo.g0 && last1.g < geo.g1;
    const pr = patchProgress(geo, m1.bars.slice(lo1, hi1), !!v?.linked, running ? feed.spot() : null);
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
    ctx.globalAlpha = 1; ctx.lineWidth = s.width; ctx.setLineDash(s.dash ? [6, 4] : []);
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
    const times = tlevelsOf(d).filter(l => l.on).sort((x, y) => x.v - y.v).map(l => ({ l, x: this.px({ g: gannTime(d.pts, l.v), p: d.pts[0].p }).x }));
    return { prices, times };
  }
  private drawGann(d: Drawing, a: Pt, b: Pt) {
    const { ctx } = this, s = d.style, { prices, times } = this.gannLines(d);
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    if (s.fill) for (let i = 0; i + 1 < prices.length; i++) {
      ctx.globalAlpha = 0.08; ctx.fillStyle = prices[i + 1].l.color;
      ctx.fillRect(x0, Math.min(prices[i].y, prices[i + 1].y), x1 - x0, Math.abs(prices[i + 1].y - prices[i].y));
    }
    ctx.globalAlpha = 1;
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
    ctx.strokeStyle = s.color; ctx.setLineDash([]); ctx.lineWidth = 1; ctx.globalAlpha = 0.9; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.globalAlpha = 1;
  }
  /** Topmost drawing under a point: which handle (index) or the body (-1). */
  private hitDrawing(p: Pt): { d: Drawing; handle: number } | null {
    const list = this.visibleDrawings(), tol = 6, G = this.G;
    const chosen = list.filter(d => this.sel.includes(d.id));
    const order = [...chosen.reverse(), ...list.filter(d => !this.sel.includes(d.id)).reverse()];
    for (const d of order) {
      const P = d.pts.map(a => this.px(a)), [a, b] = P;
      const hp = this.handles(d, P);
      if (this.sel.includes(d.id)) { const h = hp.findIndex(q => Math.hypot(q.x - p.x, q.y - p.y) <= 8); if (h >= 0) return { d, handle: h }; }
      let hit = false;
      switch (d.kind) {
        case 'trend': case 'arrow': hit = distToSegment(p, a, b) <= tol; break;
        case 'ray': hit = distToSegment(p, a, extendRay(a, b, G.pw, G.ph)) <= tol; break;
        case 'hline': hit = Math.abs(p.y - a.y) <= tol; break;
        case 'hray': hit = p.x >= a.x - tol && Math.abs(p.y - a.y) <= tol; break;
        case 'vline': hit = Math.abs(p.x - a.x) <= tol; break;
        case 'rect': case 'range': {
          const x0 = Math.min(a.x, b.x), x1 = d.kind === 'rect' && d.extend ? G.pw : Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
          const inside = p.x >= x0 - tol && p.x <= x1 + tol && p.y >= y0 - tol && p.y <= y1 + tol;
          const edge = inside && (Math.abs(p.x - x0) <= tol || Math.abs(p.x - x1) <= tol || Math.abs(p.y - y0) <= tol || Math.abs(p.y - y1) <= tol);
          hit = d.kind === 'range' || d.style.fill ? inside : edge; break;
        }
        case 'fib': {
          const L = this.fibLines(d), { x0, x1 } = this.fibX(d, a, b), inX = p.x >= x0 - tol && p.x <= x1 + tol;
          const ys = L.map(q => q.y), top = Math.min(...ys), bot = Math.max(...ys);
          hit = distToSegment(p, a, b) <= tol || (inX && (L.some(q => Math.abs(q.y - p.y) <= tol) || (d.style.fill && L.length > 1 && p.y >= top && p.y <= bot)));
          break;
        }
        case 'long': case 'short': {
          const q = this.patchBox(d);
          hit = p.x >= q.x0 - tol && p.x <= q.x1 + tol && p.y >= q.top - tol && p.y <= q.bot + tol;
          break;
        }
        case 'gann': {
          const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
          const inside = p.x >= x0 - tol && p.x <= x1 + tol && p.y >= y0 - tol && p.y <= y1 + tol;
          const { prices, times } = this.gannLines(d);
          hit = inside && (d.style.fill || Math.abs(p.x - x0) <= tol || Math.abs(p.x - x1) <= tol || Math.abs(p.y - y0) <= tol || Math.abs(p.y - y1) <= tol
            || prices.some(q => Math.abs(q.y - p.y) <= tol) || times.some(q => Math.abs(q.x - p.x) <= tol));
          break;
        }
        case 'text': {
          this.ctx.font = `600 ${12 + d.style.width}px Manrope, Inter, sans-serif`;
          const w = this.ctx.measureText(d.text || 'Text').width;
          hit = p.x >= a.x - 3 && p.x <= a.x + w + 3 && p.y >= a.y - 18 - d.style.width && p.y <= a.y + 3; break;
        }
      }
      if (!hit && d.text && d.kind !== 'text' && d.kind !== 'range') { const r = this.labelBox(d, P); hit = !!r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; }
      if (hit) return { d, handle: -1 };
    }
    return null;
  }
  /** A drawing's extent on screen, for selection by area. */
  private extent(d: Drawing): { x0: number; y0: number; x1: number; y1: number } {
    const G = this.G, P = d.pts.map(a => this.px(a)), [a, b] = P;
    let q: Pt[] = P;
    if (d.kind === 'hline') q = [{ x: 0, y: a.y }, { x: G.pw, y: a.y }];
    else if (d.kind === 'hray') q = [a, { x: G.pw, y: a.y }];
    else if (d.kind === 'vline') q = [{ x: a.x, y: 0 }, { x: a.x, y: G.ph }];
    else if (d.kind === 'ray') q = [a, extendRay(a, b, G.pw, G.ph)];
    else if (d.kind === 'rect' && d.extend) q = [a, b, { x: G.pw, y: a.y }];
    else if (isPatch(d.kind)) { const q = this.patchBox(d); return { x0: q.x0, y0: q.top, x1: q.x1, y1: q.bot }; }
    else if (d.kind === 'fib') { const { x0, x1 } = this.fibX(d, a, b); q = [a, b, ...this.fibLines(d).flatMap(l => [{ x: x0, y: l.y }, { x: x1, y: l.y }])]; }
    else if (d.kind === 'text') { this.ctx.font = `600 ${12 + d.style.width}px Manrope, Inter, sans-serif`; q = [a, { x: a.x + this.ctx.measureText(d.text || 'Text').width, y: a.y - 16 }]; }
    return { x0: Math.min(...q.map(v => v.x)), y0: Math.min(...q.map(v => v.y)), x1: Math.max(...q.map(v => v.x)), y1: Math.max(...q.map(v => v.y)) };
  }
  /** Round handles of a drawing: rectangles have four corners. */
  private handles(d: Drawing, P: Pt[]): Pt[] {
    const G = this.G, [a, b] = P;
    if (d.kind === 'hline') return [{ x: Math.min(G.pw - 12, Math.max(12, a.x)), y: a.y }];
    if (d.kind === 'vline') return [{ x: a.x, y: Math.min(G.ph - 12, Math.max(12, a.y)) }];
    if (d.kind === 'rect' || d.kind === 'gann') return [a, b, { x: a.x, y: b.y }, { x: b.x, y: a.y }];
    if (isPatch(d.kind)) { const q = this.patchBox(d), xs = P[0].x, xe = P[1].x; return [{ x: xe, y: q.yE }, { x: xs, y: q.yT }, { x: xe, y: q.yT }, { x: xs, y: q.yS }, { x: xe, y: q.yS }, { x: xs, y: q.yE }]; }
    return P;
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
    if (c.kind === 'text') { this.cb.onTextRequest?.({ anchor: c.a }); this.oneShot = null; this.tool = null; this.cv.style.cursor = ''; this.cb.onToolDone?.(); this.draw(); return; }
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
    this.ds.add(d); this.tool = null; this.cv.style.cursor = ''; this.select(d.id); this.cb.onToolDone?.(); this.draw();
  }

  // ----- interactions -----
  reset() { const v = this.view || this.getView(); v.bw = this.st.type === 'flow' ? (this.isMobile() ? 70 : 96) : (this.isMobile() ? 6 : 8); v.end = null; v.autoY = true; this.draw(); }
  /** Back to the latest candle with the normal right margin. */
  goLive() { this.getView().end = null; this.draw(); }
  private pos = (e: { clientX: number; clientY: number }) => { const r = this.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  private bind() {
    const cv = this.cv;
    cv.addEventListener('contextmenu', e => {
      e.preventDefault(); const p = this.pos(e);
      if (this.suppressMenu || this.area) { this.suppressMenu = false; return; }       // the right button made an area selection
      if (this.cb.onContext) this.cb.onContext({ x: e.clientX, y: e.clientY, price: this.G && p.x < this.G.pw && p.y < this.G.ph ? this.pOfY(p.y) : null,
        g: this.G && this.NB && p.x < this.G.pw && p.y < this.G.ph ? this.B[Math.max(0, Math.min(this.NB - 1, Math.round(this.iOfX(p.x))))].g : null });
    });
    cv.addEventListener('pointerdown', e => {
      this.setMods(e);
      if (e.button === 2) {                                            // Ctrl + right-drag: select drawings in an area
        if (this.ds && this.showDrawings && !this.tool && this.mods.ctrl && this.G) {
          const p0 = this.pos(e); cv.setPointerCapture(e.pointerId);
          this.area = { x0: p0.x, y0: p0.y, x1: p0.x, y1: p0.y, add: true, right: true }; this.drag = { k: 'area' };
        }
        return;
      }
      cv.setPointerCapture(e.pointerId); const p = this.pos(e); this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 2) { const [a, b] = [...this.pointers.values()]; this.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y), bw0: this.view.bw, ci: this.iOfX((a.x + b.x) / 2), cx: (a.x + b.x) / 2 }; this.drag = null; return; }
      if (!this.G) return;
      const G = this.G, view = this.view;
      if (p.x > G.pw) { this.drag = { k: 'y', y0: p.y, a: view.autoY ? G.ymin : view.ymin, b: view.autoY ? G.ymax : view.ymax }; return; }
      if (p.y > G.ph) { this.drag = { k: 'x', x0: p.x, bw0: view.bw }; return; }
      if (this.pick) { this.drag = { k: 'pan', x0: p.x, y0: p.y, end0: view.end, a: G.ymin, b: G.ymax, moved: false, t0: performance.now() }; return; }   // choosing a replay start: drag scrolls, a click chooses
      if (this.quick && !this.quick.done) { this.quick.b = this.anchorAt(p.x, p.y); this.quick.done = true; this.draw(); return; }   // quick measure: second click
      if (this.quick) { this.quick = null; this.requestDraw(); }                                                                     // any later click clears it
      if (this.mods.shift && !this.tool && e.pointerType !== 'touch') { const q = this.anchorAt(p.x, p.y); this.quick = { a: q, b: { ...q }, done: false, x0: p.x, y0: p.y, dragged: false }; this.draw(); return; }
      if (this.ds && this.tool) {                                   // drawing: by dragging, or click then click
        const a = this.anchorAt(p.x, p.y);
        if (this.creating) { this.creating.b = this.linePoint(this.creating.kind, this.creating.a, p.x, p.y); this.finishCreate(); return; }
        this.creating = { kind: this.tool, a, b: a, moved: false, x0: p.x, y0: p.y };
        if (toolPoints(this.tool) === 1) { this.finishCreate(); return; }
        this.drag = { k: 'create' }; this.draw(); return;
      }
      if (this.ds && this.showDrawings) {
        const hit = this.hitDrawing(p);
        if (this.mods.ctrl) {                                          // Ctrl + click: add or remove; Ctrl + drag: select an area
          if (hit) { this.select(this.sel.includes(hit.d.id) ? this.sel.filter(x => x !== hit.d.id) : [...this.sel, hit.d.id]); return; }
          this.area = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: true, right: false }; this.drag = { k: 'area' }; return;
        }
        if (hit) {
          const group = this.sel.length > 1 && this.sel.includes(hit.d.id) && hit.handle < 0;
          if (!group) this.select(hit.d.id);
          const ids = (group ? this.sel : [hit.d.id]).filter(id => this.ds!.items[id] && !isLocked(this.ds!.items[id], this.ds!.folders));
          if (ids.length) {
            this.ds.checkpoint();
            this.drag = hit.handle >= 0 && ids.includes(hit.d.id) ? { k: 'handle', id: hit.d.id, h: hit.handle }
              : { k: 'move', ids, x0: p.x, y0: p.y, pts: Object.fromEntries(ids.map(id => [id, this.ds!.items[id].pts.map(q => ({ ...q }))])), moved: false };
            this.draw(); return;
          }
        } else if (this.sel.length) this.select(null);
      }
      this.drag = { k: 'pan', x0: p.x, y0: p.y, end0: view.end, a: G.ymin, b: G.ymax, moved: false, t0: performance.now() };
    });
    cv.addEventListener('pointermove', e => {
      const p = this.pos(e); if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
      this.setMods(e);
      const view = this.view, G = this.G;
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        view.bw = Math.max(MIN_BW, Math.min(220, this.pinch.bw0 * d / Math.max(10, this.pinch.d0)));
        this.setEnd(this.pinch.ci - 0.5 + (G.pw - this.pinch.cx) / view.bw); this.draw(); return;
      }
      if (e.pointerType === 'mouse' || this.drag) this.st.cross = p;
      if (this.cb.onCross && G && e.pointerType === 'mouse') this.cb.onCross(p.x < G.pw && p.y > G.top && p.y < G.bot && this.NB ? { g: gOfIndex(this.B, this.NB, this.iOfX(p.x), this.span()), p: this.pOfY(p.y) } : null);
      const drag = this.drag;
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
      if (drag && this.ds && drag.k === 'move') {
        if (Math.hypot(p.x - drag.x0, p.y - drag.y0) > 2) drag.moved = true;
        const dIdx = (p.x - drag.x0) / view.bw, sp = this.span();
        let dP = this.pOfY(p.y) - this.pOfY(drag.y0);
        // Ctrl: a patch's entry snaps to an open trade's entry level (0.14.0)
        const lead = (drag.ids as string[]).map(id => this.ds!.items[id]).find(d => d && isPatch(d.kind));
        if (lead) { const e0 = (drag.pts[lead.id] as Anchor[])[0].p, s = this.snapToEntry(e0 + dP); if (s != null) dP = s - e0; }
        const shift = (q: Anchor) => ({ g: gOfIndex(this.B, this.NB, indexOfG(this.B, this.NB, q.g, sp) + dIdx, sp), p: Math.round((q.p + dP) * 100) / 100 });
        // a patch moves as a whole by the same number of minutes, so it never shrinks (on 1h/4h the last candle of the day is shorter)
        const gFrom = gOfIndex(this.B, this.NB, this.iOfX(drag.x0), sp), dG = Math.round(gOfIndex(this.B, this.NB, this.iOfX(p.x), sp) - gFrom);
        const shiftPatch = (q: Anchor) => ({ g: Math.round(q.g + dG), p: Math.round((q.p + dP) * 100) / 100 });
        this.ds.updateMany(drag.ids, d => ({ pts: (drag.pts[d.id] as Anchor[]).map(isPatch(d.kind) ? shiftPatch : shift) }), false);
        this.requestDraw(); return;
      }
      if (drag && this.ds && drag.k === 'handle') {
        const d = this.ds.items[drag.id]; if (!d) return;
        {
          let pts = d.pts.map(q => ({ ...q }));
          const a = d.pts.length === 2 && drag.h < 2 ? this.linePoint(d.kind, d.pts[1 - drag.h], p.x, p.y) : this.anchorAt(p.x, p.y);
          if (d.kind === 'hline' || d.kind === 'hray') pts[0] = { g: d.kind === 'hray' ? a.g : pts[0].g, p: a.p };
          else if (d.kind === 'vline') pts[0] = { g: a.g, p: pts[0].p };
          else if (d.kind === 'rect' || d.kind === 'gann') pts = moveRectCorner(d.pts, drag.h, a);
          else if (isPatch(d.kind)) pts = movePatchHandle(d.kind, d.pts, drag.h, a);
          else pts[drag.h] = a;
          this.ds.update(d.id, { pts }, false);
        }
        this.requestDraw(); return;
      }
      if (!drag) {
        if (this.ds && this.showDrawings && !this.tool && e.pointerType === 'mouse' && G) {
          const hit = this.hitDrawing(p);
          this.cv.style.cursor = hit ? (hit.handle >= 0 ? 'pointer' : isLocked(hit.d, this.ds.folders) ? 'default' : 'move') : '';
        }
        this.requestDraw(); return;
      }
      if (drag.k === 'pan') {
        const dx = p.x - drag.x0, dy = p.y - drag.y0; if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
        this.setEnd(drag.end0 - dx / view.bw);
        if (!view.autoY) { const pp = (drag.b - drag.a) / (G.bot - G.top); view.ymin = drag.a + dy * pp; view.ymax = drag.b + dy * pp; }
      } else if (drag.k === 'y') {
        const f = Math.exp((p.y - drag.y0) * 0.006), mid = (drag.a + drag.b) / 2, half = (drag.b - drag.a) / 2 * f;
        view.autoY = false; view.ymin = mid - half; view.ymax = mid + half;
      } else if (drag.k === 'x') {
        view.bw = Math.max(MIN_BW, Math.min(220, drag.bw0 * Math.exp((p.x - drag.x0) * 0.008)));
      }
      this.requestDraw();
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId); if (this.pointers.size < 2) this.pinch = null;
      if (this.quick && !this.quick.done && this.quick.dragged) { this.quick.done = true; this.draw(); return; }
      const drag = this.drag; if (!drag) return;
      if (drag.k === 'create') { this.drag = null; if (this.creating?.moved) this.finishCreate(); else this.draw(); return; }   // no drag: wait for the second click
      if (drag.k === 'handle' || drag.k === 'move') { this.drag = null; this.draw(); return; }
      if (drag.k === 'area') {
        const a = this.area!; this.drag = null; this.area = null;
        if (a.right) this.suppressMenu = true;
        if (Math.hypot(a.x1 - a.x0, a.y1 - a.y0) > 4) {
          const inside = this.visibleDrawings().filter(d => boxesOverlap(this.extent(d), a)).map(d => d.id);
          this.select([...new Set([...(a.add ? this.sel : []), ...inside])]);
        }
        this.draw(); return;
      }
      if (drag.k === 'pan' && !drag.moved && performance.now() - drag.t0 < 500) {
        const p = this.pos(e), i = Math.round(this.iOfX(p.x));
        if (this.pick) { this.drag = null; if (this.NB) this.pick(this.B[Math.max(0, Math.min(this.NB - 1, i))].g); return; }
        if (i >= 0 && i < this.NB) { this.st.selBar = this.st.selBar === i ? null : i; if (this.cb.onBarSelect) this.cb.onBarSelect(this.st.selBar == null ? null : this.B[i]); }
        if (e.pointerType !== 'mouse') this.st.cross = p;
      }
      this.drag = null; this.draw(); if (this.cb.onViewChange) this.cb.onViewChange();
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !this.drag) { this.st.cross = null; this.requestDraw(); if (this.cb.onCross) this.cb.onCross(null); } });
    cv.addEventListener('wheel', e => {
      e.preventDefault(); if (!this.G) return; const p = this.pos(e), G = this.G, view = this.view;
      if (p.x > G.pw && !e.ctrlKey) { const f = Math.exp(e.deltaY * 0.0015), mid = (G.ymin + G.ymax) / 2, half = (G.ymax - G.ymin) / 2 * f; view.autoY = false; view.ymin = mid - half; view.ymax = mid + half; this.requestDraw(); return; }
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey) { this.setEnd((view.end as number) + e.deltaX / view.bw); this.requestDraw(); return; }
      const ci = this.iOfX(Math.min(p.x, G.pw)), f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
      view.bw = Math.max(MIN_BW, Math.min(220, view.bw * f));
      this.setEnd(ci - 0.5 + (G.pw - Math.min(p.x, G.pw)) / view.bw);
      this.requestDraw();
    }, { passive: false });
    cv.addEventListener('dblclick', e => {
      const p = this.pos(e); if (!this.G) return;
      if (p.x > this.G.pw) { this.view.autoY = true; this.draw(); } else if (p.y > this.G.ph) this.reset();
      else if (this.ds && !this.tool) {
        const hit = this.hitDrawing(p); if (!hit || isPatch(hit.d.kind)) return;
        if (this.cb.onDrawingSettings) this.cb.onDrawingSettings(hit.d.id, hit.d.kind === 'text' ? 'text' : 'style');
        else if (hit.d.kind === 'text' && !isLocked(hit.d, this.ds.folders)) this.cb.onTextRequest?.({ id: hit.d.id });
      }
    });
  }
}
