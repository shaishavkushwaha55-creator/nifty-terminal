// Drawing tools (Stage 1, app 0.9.0). The model only: the chart renders and edits it, React lists it.
// Every point is anchored to time and price, not to a bar number: g = global minute (trading day × 375 + minute
// of the session, the same g the bars carry). So a line drawn on 5m sits at the same time on 15m, 1h or D.
import type { TF } from './Chart';

export type ToolKind = 'trend' | 'ray' | 'arrow' | 'hline' | 'hray' | 'vline' | 'rect' | 'text' | 'range';
export interface Anchor { g: number; p: number }
export interface DrawStyle { color: string; width: 1 | 2 | 3; dash: boolean; fill: boolean }
export interface Drawing {
  id: string; kind: ToolKind; pts: Anchor[]; style: DrawStyle;
  text?: string;               // the text tool's words, or a label on any other drawing
  extend?: boolean;            // rectangle: continue to the right edge (zones)
  name?: string;               // user's name in the Object tree
  folder: string | null;       // folder id
  hidden: boolean; locked: boolean;
  tfs: TF[] | null;            // timeframes it shows on; null = all
  tf0: TF;                     // timeframe it was drawn on
  created: string; updated: string;
}
export interface Folder { id: string; name: string; hidden: boolean; locked: boolean; collapsed?: boolean }

export const TOOLS: { kind: ToolKind; label: string; points: 1 | 2; key?: string }[] = [
  { kind: 'trend', label: 'Trend line', points: 2, key: 'Alt+T' },
  { kind: 'ray', label: 'Ray', points: 2 },
  { kind: 'arrow', label: 'Arrow', points: 2 },
  { kind: 'hline', label: 'Horizontal line', points: 1, key: 'Alt+H' },
  { kind: 'hray', label: 'Horizontal ray', points: 1 },
  { kind: 'vline', label: 'Vertical line', points: 1, key: 'Alt+V' },
  { kind: 'rect', label: 'Rectangle (zone)', points: 2 },
  { kind: 'text', label: 'Text', points: 1 },
  { kind: 'range', label: 'Price range', points: 2 }
];
export const toolPoints = (k: ToolKind) => TOOLS.find(t => t.kind === k)!.points;
export const toolLabel = (k: ToolKind) => TOOLS.find(t => t.kind === k)!.label;
export const ALL_TFS: TF[] = [1, 5, 15, 60, 240, 'D', 'W', 'M'];
export const TF_NAME: Record<string, string> = { 1: '1m', 5: '5m', 15: '15m', 60: '1h', 240: '4h', D: 'D', W: 'W', M: 'M' };
/** Saved documents: one row per drawing (drawings/sim/<market>/<id>) and one for the folders. */
export const drawingsPrefix = (wk: string) => `drawings/sim/${wk}/`;
export const drawingPath = (wk: string, id: string) => `${drawingsPrefix(wk)}${id}`;
export const foldersPath = (wk: string) => `${drawingsPrefix(wk)}folders`;
export type MagnetMode = 'off' | 'weak' | 'strong';
/** A saved style for one tool ("template" in TradingView). */
export interface Preset { id: string; name: string; kind: ToolKind; style: DrawStyle; extend?: boolean }
export const presetsPath = 'drawings/presets';
/** Starter templates in the user's terms; the user can change or delete them. */
export const STARTER_PRESETS: Preset[] = [
  { id: 'p-fvg', name: 'FVG', kind: 'rect', style: { color: '#089981', width: 1, dash: false, fill: true }, extend: true },
  { id: 'p-ob', name: 'OB', kind: 'rect', style: { color: '#2962ff', width: 1, dash: false, fill: true }, extend: true },
  { id: 'p-liq', name: 'Liquidity', kind: 'hray', style: { color: '#ff9800', width: 1, dash: true, fill: false } },
  { id: 'p-swh', name: 'Swing High', kind: 'hray', style: { color: '#f23645', width: 2, dash: false, fill: false } },
  { id: 'p-swl', name: 'Swing Low', kind: 'hray', style: { color: '#089981', width: 2, dash: false, fill: false } }
];
/** Favourite ids: "tool:<kind>" or "preset:<id>". */
export const favTool = (k: ToolKind) => `tool:${k}`;
export const favPreset = (id: string) => `preset:${id}`;

/** Snap a price to the nearest open/high/low/close of a bar. weak: only when within `px` pixels on screen. */
export function magnetPrice(bar: { o: number; h: number; l: number; c: number }, p: number, mode: MagnetMode, pxPerPoint: number, px = 12): number | null {
  if (mode === 'off') return null;
  let best = bar.c; for (const v of [bar.o, bar.h, bar.l, bar.c]) if (Math.abs(v - p) < Math.abs(best - p)) best = v;
  if (mode === 'weak' && Math.abs(best - p) * pxPerPoint > px) return null;
  return best;
}
/** Do two screen boxes overlap? (selection by area) */
export function boxesOverlap(a: { x0: number; y0: number; x1: number; y1: number }, b: { x0: number; y0: number; x1: number; y1: number }) {
  return Math.min(a.x0, a.x1) <= Math.max(b.x0, b.x1) && Math.max(a.x0, a.x1) >= Math.min(b.x0, b.x1)
    && Math.min(a.y0, a.y1) <= Math.max(b.y0, b.y1) && Math.max(a.y0, a.y1) >= Math.min(b.y0, b.y1);
}
/** Shift held: keep a line horizontal, vertical or at 45° (screen pixels). */
export function constrain45(a: Pt, b: Pt): Pt {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy); if (!len) return b;
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const ex = Math.round(Math.cos(ang) * 1e9) / 1e9, ey = Math.round(Math.sin(ang) * 1e9) / 1e9;
  if (ey === 0) return { x: b.x, y: a.y };            // horizontal: same price
  if (ex === 0) return { x: a.x, y: b.y };            // vertical: same time
  const l = (dx * ex + dy * ey);                       // 45°: project onto the diagonal
  return { x: a.x + ex * l, y: a.y + ey * l };
}
/** Rectangle corners: 0 and 1 are the anchors; 2 = (time of 0, price of 1), 3 = (time of 1, price of 0). */
export function moveRectCorner(pts: Anchor[], corner: number, to: Anchor): Anchor[] {
  const [a, b] = pts;
  switch (corner) {
    case 0: return [to, b];
    case 1: return [a, to];
    case 2: return [{ g: to.g, p: a.p }, { g: b.g, p: to.p }];
    default: return [{ g: a.g, p: to.p }, { g: to.g, p: b.p }];
  }
}
export const COLORS = ['#2962ff', '#f23645', '#089981', '#ff9800', '#9c27b0', '#00bcd4', '#e91e63', '#787b86', '#ffffff', '#000000'];
export const DEFAULT_STYLE: DrawStyle = { color: '#2962ff', width: 2, dash: false, fill: true };

export const visibleOn = (d: Drawing, tf: TF, folders: Record<string, Folder>) =>
  !d.hidden && !(d.folder && folders[d.folder]?.hidden) && (!d.tfs || d.tfs.includes(tf));
export const isLocked = (d: Drawing, folders: Record<string, Folder>) => d.locked || !!(d.folder && folders[d.folder]?.locked);

let seq = 0;
export const newId = (prefix = 'd') => prefix + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6);

/** Human name for a drawing: the user's name, else the tool and its main price. */
export function drawingTitle(d: Drawing): string {
  if (d.name) return d.name;
  const base = baseTitle(d);
  return d.text && d.kind !== 'text' ? `${base} “${d.text.slice(0, 24)}”` : base;
}
function baseTitle(d: Drawing): string {
  const p = (x: number) => x.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  switch (d.kind) {
    case 'hline': case 'hray': return `${toolLabel(d.kind)} ${p(d.pts[0].p)}`;
    case 'rect': return `Zone ${p(Math.min(d.pts[0].p, d.pts[1].p))}–${p(Math.max(d.pts[0].p, d.pts[1].p))}`;
    case 'text': return `Text “${(d.text || '').slice(0, 24)}”`;
    case 'range': return `Range ${p(Math.abs(d.pts[1].p - d.pts[0].p))} pts`;
    default: return toolLabel(d.kind);
  }
}

/** All drawings and folders of one market, with undo/redo. Every change says which drawings changed, for saving. */
export class DrawingSet {
  items: Record<string, Drawing> = {};
  folders: Record<string, Folder> = {};
  private past: string[] = []; private future: string[] = [];
  onChange: (changed: string[], removed: string[], foldersChanged: boolean) => void = () => undefined;
  version = 0;

  load(items: Drawing[], folders: Folder[]) {
    this.items = {}; for (const d of items) this.items[d.id] = d;
    this.folders = {}; for (const f of folders) this.folders[f.id] = f;
    this.past = []; this.future = []; this.version++;
  }
  list(): Drawing[] { return Object.values(this.items).sort((a, b) => a.created.localeCompare(b.created)); }
  folderList(): Folder[] { return Object.values(this.folders).sort((a, b) => a.name.localeCompare(b.name)); }
  private snap() { return JSON.stringify({ i: this.items, f: this.folders }); }
  /** Call before every user change (one undo step). */
  checkpoint() { this.past.push(this.snap()); if (this.past.length > 100) this.past.shift(); this.future = []; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  private restore(s: string) {
    const before = { i: this.items, f: JSON.stringify(this.folders) };
    const o = JSON.parse(s) as { i: Record<string, Drawing>; f: Record<string, Folder> };
    this.items = o.i; this.folders = o.f; this.version++;
    const changed: string[] = [], removed: string[] = [];
    for (const id in this.items) if (JSON.stringify(this.items[id]) !== JSON.stringify(before.i[id])) changed.push(id);
    for (const id in before.i) if (!this.items[id]) removed.push(id);
    this.onChange(changed, removed, JSON.stringify(this.folders) !== before.f);
  }
  undo() { const s = this.past.pop(); if (!s) return; this.future.push(this.snap()); this.restore(s); }
  redo() { const s = this.future.pop(); if (!s) return; this.past.push(this.snap()); this.restore(s); }

  add(d: Drawing) { this.checkpoint(); this.items[d.id] = d; this.version++; this.onChange([d.id], [], false); }
  /** Changes one drawing. checkpoint=false while dragging (the drag start made the undo step). */
  update(id: string, patch: Partial<Drawing>, checkpoint = true) {
    const d = this.items[id]; if (!d) return;
    if (checkpoint) this.checkpoint();
    this.items[id] = { ...d, ...patch, updated: new Date().toISOString() }; this.version++;
    this.onChange([id], [], false);
  }
  /** One change to several drawings (one undo step). */
  updateMany(ids: string[], patch: (d: Drawing) => Partial<Drawing>, checkpoint = true) {
    const real = ids.filter(id => this.items[id]); if (!real.length) return;
    if (checkpoint) this.checkpoint();
    const now = new Date().toISOString();
    for (const id of real) this.items[id] = { ...this.items[id], ...patch(this.items[id]), updated: now };
    this.version++; this.onChange(real, [], false);
  }
  /** New folder holding these drawings (TradingView: create a group from the selection). */
  groupInto(name: string, ids: string[]): Folder {
    this.checkpoint();
    const f = { id: newId('f'), name, hidden: false, locked: false }; this.folders[f.id] = f;
    const real = ids.filter(id => this.items[id]), now = new Date().toISOString();
    for (const id of real) this.items[id] = { ...this.items[id], folder: f.id, updated: now };
    this.version++; this.onChange(real, [], true); return f;
  }
  remove(ids: string[]) {
    const real = ids.filter(id => this.items[id]); if (!real.length) return;
    this.checkpoint(); for (const id of real) delete this.items[id]; this.version++;
    this.onChange([], real, false);
  }
  addFolder(name: string): Folder {
    this.checkpoint(); const f = { id: newId('f'), name, hidden: false, locked: false }; this.folders[f.id] = f; this.version++;
    this.onChange([], [], true); return f;
  }
  updateFolder(id: string, patch: Partial<Folder>) {
    if (!this.folders[id]) return; this.checkpoint(); this.folders[id] = { ...this.folders[id], ...patch }; this.version++; this.onChange([], [], true);
  }
  /** Deleting a folder keeps its drawings (they move out of it) unless withDrawings. */
  removeFolder(id: string, withDrawings = false) {
    if (!this.folders[id]) return; this.checkpoint();
    const inside = Object.values(this.items).filter(d => d.folder === id).map(d => d.id);
    delete this.folders[id];
    if (withDrawings) for (const d of inside) delete this.items[d];
    else for (const d of inside) this.items[d] = { ...this.items[d], folder: null, updated: new Date().toISOString() };
    this.version++;
    this.onChange(withDrawings ? [] : inside, withDrawings ? inside : [], true);
  }
}

// ---------- geometry (screen pixels) ----------
export interface Pt { x: number; y: number }
export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
/** Where the line a→b, continued past b, leaves the box [0,w]×[0,h]. */
export function extendRay(a: Pt, b: Pt, w: number, h: number): Pt {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (!dx && !dy) return b;
  let t = Infinity;
  if (dx > 0) t = Math.min(t, (w - a.x) / dx); else if (dx < 0) t = Math.min(t, -a.x / dx);
  if (dy > 0) t = Math.min(t, (h - a.y) / dy); else if (dy < 0) t = Math.min(t, -a.y / dy);
  if (!isFinite(t) || t < 1) t = 1;
  return { x: a.x + dx * t, y: a.y + dy * t };
}

// ---------- time anchors ----------
export interface BarLike { g: number }
/** Fractional bar index for a time (g). Past the last bar: continues at the last bar spacing. */
export function indexOfG(B: BarLike[], n: number, g: number, span: number): number {
  if (n <= 0) return 0;
  if (g <= B[0].g) return (g - B[0].g) / spanAt(B, n, 0, span);
  if (g >= B[n - 1].g) return n - 1 + (g - B[n - 1].g) / spanAt(B, n, n - 1, span);
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (B[mid].g <= g) lo = mid; else hi = mid; }
  return lo + (g - B[lo].g) / (B[hi].g - B[lo].g);
}
/** Time (g) for a fractional bar index. */
export function gOfIndex(B: BarLike[], n: number, idx: number, span: number): number {
  if (n <= 0) return 0;
  if (idx <= 0) return B[0].g + idx * spanAt(B, n, 0, span);
  if (idx >= n - 1) return B[n - 1].g + (idx - (n - 1)) * spanAt(B, n, n - 1, span);
  const i = Math.floor(idx);
  return B[i].g + (idx - i) * (B[i + 1].g - B[i].g);
}
function spanAt(B: BarLike[], n: number, i: number, span: number) {
  if (n >= 2) { const j = i >= n - 1 ? n - 2 : i; const s = B[j + 1].g - B[j].g; if (s > 0) return Math.min(s, span * 3); }
  return span;
}
