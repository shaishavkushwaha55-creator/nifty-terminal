// What the mouse can grab on a drawing (0.29.0). Pure geometry in screen pixels, the same for every tool:
//   grip  a point (end of a line, corner of a box): drags that point
//   edge  a whole side of a box, or the TP, SL or entry line of a patch: resizes that side, wherever it is grabbed
//   line  the body of a line, a level line, a label: moves the whole drawing
//   fill  the inside of a box: moves it when it is selected (a patch or a text always)
// Nothing here needs a tiny corner: the whole side works, and the points work on a drawing that is not selected yet.
import { distToSegment, type Anchor, type Pt } from './drawings';

export interface Box { x0: number; y0: number; x1: number; y1: number }
/** x0/x1: the time of the first/second point; y0/y1: their price; the others are the sides of a Long/Short patch. */
export type Edge = 'x0' | 'x1' | 'y0' | 'y1' | 'tp' | 'sl' | 'en' | 'l' | 'r';
export interface Grip { h: number; x: number; y: number; cur: string; /** drags the whole drawing (the middle of a circle, a mark on the chart), 0.31.0 */ all?: boolean; /** its point is this far above or below it */ dy?: number }
export interface Side { e: Edge; a: Pt; b: Pt; cur: string }
export interface Shape {
  grips: Grip[]; sides: Side[]; lines: [Pt, Pt][];
  /** the inside; null = nothing to grab there (a line, or a box without background) */
  fill: Box | null;
  /** outline of the inside when it is not a box (0.31.0): a circle, a triangle, a channel */
  poly?: Pt[];
  /** the inside moves the drawing even when it is not selected (patch, text) */
  solid: boolean;
  /** cursor on its lines */
  cur: string;
  /** labels: a click there selects it, a drag moves it */
  labels: Box[];
}
export type Zone =
  | { k: 'grip'; h: number; cur: string; d: number; all?: boolean }
  | { k: 'edge'; e: Edge; cur: string; d: number }
  | { k: 'line'; cur: string; d: number }
  | { k: 'fill'; cur: string; d: number };
export interface Tol { grip: number; line: number }
export const MOUSE: Tol = { grip: 9, line: 6 }, TOUCH: Tol = { grip: 22, line: 14 };

export const emptyShape = (cur = 'pointer'): Shape => ({ grips: [], sides: [], lines: [], fill: null, solid: false, cur, labels: [] });
export const boxOf = (a: Pt, b: Pt): Box => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });
export const inBox = (b: Box, p: Pt, pad = 0) => p.x >= b.x0 - pad && p.x <= b.x1 + pad && p.y >= b.y0 - pad && p.y <= b.y1 + pad;
/** Is a point inside a closed outline? */
export function inPoly(q: Pt[], p: Pt): boolean {
  let inside = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i].y > p.y) !== (q[j].y > p.y) && p.x < (q[j].x - q[i].x) * (p.y - q[i].y) / (q[j].y - q[i].y) + q[i].x) inside = !inside;
  return inside;
}
const inFill = (s: Shape, p: Pt) => !!s.fill && inBox(s.fill, p) && (!s.poly || inPoly(s.poly, p));
export const areaOf = (b: Box) => Math.max(1, b.x1 - b.x0) * Math.max(1, b.y1 - b.y0);
/** The diagonal resize cursor for a corner of a box. */
export const cornerCursor = (c: Pt, mid: Pt) => ((c.x < mid.x) === (c.y < mid.y) ? 'nwse-resize' : 'nesw-resize');

/** The part of one drawing under a point. In a small box the points and sides reach less far inwards, so there is always
 *  room left in the middle to grab the whole drawing. */
export function zoneAt(s: Shape, p: Pt, t: Tol): Zone | null {
  const f = s.fill, inside = inFill(s, p), w = f ? f.x1 - f.x0 : Infinity, h = f ? f.y1 - f.y0 : Infinity;
  const rGrip = inside ? Math.min(t.grip, Math.max(4, Math.min(w, h) / 3)) : t.grip;
  let g: Zone | null = null;
  for (const q of s.grips) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d <= rGrip && (!g || d < g.d)) g = { k: 'grip', h: q.h, cur: q.cur, d, ...(q.all ? { all: true } : {}) }; }
  if (g) return g;
  let best: Zone | null = null;
  for (const e of s.sides) {
    const flat = e.a.y === e.b.y, tol = inside ? Math.min(t.line, Math.max(2, (flat ? h : w) / 4)) : t.line, d = distToSegment(p, e.a, e.b);
    if (d <= tol && (!best || d < best.d)) best = { k: 'edge', e: e.e, cur: e.cur, d };
  }
  for (const [a, b] of s.lines) { const d = distToSegment(p, a, b); if (d <= t.line && (!best || d < best.d)) best = { k: 'line', cur: s.cur, d }; }
  if (best) return best;
  if (s.labels.some(l => inBox(l, p, 2))) return { k: 'line', cur: s.cur, d: 0 };
  return inside ? { k: 'fill', cur: 'move', d: 0 } : null;
}

export interface Candidate { id: string; shape: Shape; selected: boolean; locked: boolean }
export interface Pick { id: string; z: Zone; locked: boolean; selected: boolean }
/** Which drawing, and which part of it, a point grabs. `list` is from the top one down.
 *  1 points, 2 sides and lines (the nearest; a selected drawing wins near ties), 3 the inside: the selected drawing first,
 *  then the smallest box, so a small zone inside a big one can always be reached.
 *  onlySelected (fingers): points, sides and lines of drawings that are not selected do not react to a drag. */
export function pickZone(list: Candidate[], p: Pt, t: Tol): Pick | null {
  let grip: Pick | null = null, line: Pick | null = null, lineScore = Infinity, gripScore = Infinity, fill: Pick | null = null, fillScore = Infinity;
  for (const c of list) {
    const z = zoneAt(c.shape, p, t); if (!z) continue;
    const one: Pick = { id: c.id, z, locked: c.locked, selected: c.selected };
    if (z.k === 'grip') { const s = z.d - (c.selected ? 1000 : 0); if (s < gripScore) { grip = one; gripScore = s; } }
    else if (z.k === 'fill') { const s = areaOf(c.shape.fill!) - (c.selected ? 1e12 : 0); if (s < fillScore) { fill = one; fillScore = s; } }
    else { const s = z.d - (c.selected ? 3 : 0); if (s < lineScore) { line = one; lineScore = s; } }
  }
  return grip ?? line ?? fill;
}
/** The smallest box under a point: what a click selects when it hits no line. */
export function smallestFill(list: Candidate[], p: Pt): string | null {
  let id: string | null = null, a = Infinity;
  for (const c of list) if (inFill(c.shape, p) && areaOf(c.shape.fill!) < a) { a = areaOf(c.shape.fill!); id = c.id; }
  return id;
}

/** Drag one side of a box drawing: only the time or only the price of one point changes. */
export function moveEdge(pts: Anchor[], e: Edge, to: Anchor): Anchor[] {
  const out = pts.map(q => ({ ...q }));
  if (e === 'x0' || e === 'x1') out[e === 'x0' ? 0 : 1].g = to.g;
  else if (e === 'y0' || e === 'y1') out[e === 'y0' ? 0 : 1].p = to.p;
  return out;
}
/** Shift while a corner is dragged: a square on screen, like TradingView. */
export function squareFrom(fixed: Pt, p: Pt): Pt {
  const dx = p.x - fixed.x, dy = p.y - fixed.y, s = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: fixed.x + (dx < 0 ? -s : s), y: fixed.y + (dy < 0 ? -s : s) };
}
/** One arrow-key step in points: about one pixel, as a round number of NIFTY points (0.05 is not visible at 24,000). */
export function nudgeStep(pointsPerPixel: number): number {
  for (const s of [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50]) if (s >= pointsPerPixel * 0.95) return s;
  return 100;
}
