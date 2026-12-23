// Drawing tools (Stage 1, app 0.9.0). The model only: the chart renders and edits it, React lists it.
// Every point is anchored to time and price, not to a bar number: g = global minute (trading day × 375 + minute
// of the session, the same g the bars carry). So a line drawn on 5m sits at the same time on 15m, 1h or D.
import { SESSION, USUAL, tfClass } from './timeframes';
import type { TF } from './Chart';
import type { PatchData } from '../core/patch';

export type ToolKind = 'trend' | 'ray' | 'arrow' | 'hline' | 'hray' | 'vline' | 'rect' | 'text' | 'range' | 'fib' | 'gann' | 'long' | 'short'
  // 0.31.0: the rest of TradingView's tools (drawn by tools.ts)
  | 'info' | 'xline' | 'angle' | 'cross' | 'channel' | 'regress' | 'fork'
  | 'fibext' | 'fibchan' | 'fibtime' | 'fibfan' | 'fibcircle' | 'gannfan'
  | 'xabcd' | 'abcd' | 'hs' | 'ell5' | 'ell3' | 'cycle'
  | 'avwap' | 'frvp' | 'avp' | 'prange' | 'drange'
  | 'brush' | 'marker' | 'upm' | 'dnm' | 'rrect' | 'path' | 'circle' | 'ellipse' | 'poly' | 'tri' | 'arc' | 'curve'
  | 'note' | 'callout' | 'plabel' | 'flag' | 'icon';
export interface Anchor { g: number; p: number }
export interface DrawStyle {
  color: string; width: 1 | 2 | 3 | 4; dash: boolean; fill: boolean;
  /** 0.18.0 (TradingView-like settings; all optional, older drawings look the same): line style, line opacity 0–1,
   *  background colour and opacity, text size, bold, italic and colour. */
  line?: 'solid' | 'dashed' | 'dotted'; opacity?: number; fillColor?: string; fillOpacity?: number;
  textSize?: number; bold?: boolean; italic?: boolean; textColor?: string; /** 0.48.1: how strong the words are, 0–1; missing: as strong as the line */ textOpacity?: number;
}
/** The line style, also for drawings saved before 0.18.0 (dash on/off). */
export const lineOf = (s: DrawStyle): 'solid' | 'dashed' | 'dotted' => s.line ?? (s.dash ? 'dashed' : 'solid');
export const dashOf = (s: DrawStyle) => { const l = lineOf(s), w = s.width; return l === 'dashed' ? [6 + w, 4 + w] : l === 'dotted' ? [Math.max(1.5, w), 3 + w] : []; };
/** How strong the lines of a drawing are. Only a filled shape can have none (0.48.1): its colour still shows where it is. */
export const alphaOf = (d: Pick<Drawing, 'kind' | 'style'>) => (d.style.opacity === 0 && d.style.fill && hasZoneFill(d.kind) ? 0 : Math.max(0.05, Math.min(1, d.style.opacity ?? 1)));
/** A tool's own default (Save as default in the drawing's settings). */
export interface ToolDefault { style?: Partial<DrawStyle>; extend?: boolean; extendLeft?: boolean; extendRight?: boolean; textH?: TextH; textV?: TextV; opt?: ToolOpts; levels?: Level[]; tlevels?: Level[]; reverse?: boolean }
/** A tool's own settings (0.31.0): rows of a volume profile, arrow ends of a path… Missing = the default in TOOL_OPTIONS. */
export type OptValue = number | boolean | string;
export type ToolOpts = Record<string, OptValue>;
/** Where a drawing's label sits (0.24.0, like TradingView's text alignment): along the line, and above / on / below it
 *  (inside a rectangle: top / middle / bottom). Missing = where labels always were. */
export type TextH = 'left' | 'center' | 'right';
export type TextV = 'top' | 'middle' | 'bottom';
/** A time span in market minutes, as the measure shows it: 45m, 2h 15m, 3d 2h (d = trading sessions). */
export function spanText(min: number, day = SESSION.day): string {
  const m = Math.round(Math.abs(min)); if (m < 60) return `${m}m`;
  if (m < day) { const h = Math.floor(m / 60), r = m % 60; return r ? `${h}h ${r}m` : `${h}h`; }
  const d = Math.floor(m / day), h = Math.round((m % day) / 60); return h ? `${d}d ${h}h` : `${d}d`;
}
export const hasTextPos = (k: ToolKind) => k === 'hline' || k === 'hray' || k === 'trend' || k === 'ray' || k === 'arrow' || k === 'vline' || k === 'rect';
export function textPosOf(d: Pick<Drawing, 'kind' | 'textH' | 'textV'>): { h: TextH; v: TextV } {
  const h0: TextH = d.kind === 'vline' ? 'right' : d.kind === 'trend' || d.kind === 'ray' || d.kind === 'arrow' ? 'center' : 'left';
  return { h: d.textH ?? h0, v: d.textV ?? 'top' };
}
/** A Fib or Gann Box level: value (0.618 = 61.8%), shown or not, its colour. */
export interface Level { v: number; on: boolean; color: string }
export interface Drawing {
  id: string; kind: ToolKind; pts: Anchor[]; style: DrawStyle;
  text?: string;               // the text tool's words, or a label on any other drawing
  textH?: TextH; textV?: TextV; // where that label sits (0.24.0)
  extend?: boolean;            // rectangle: continue to the right edge (zones); Fib: level lines to the right edge
  extendLeft?: boolean; extendRight?: boolean;   // trend line: continue past its points (0.18.0)
  opt?: ToolOpts;              // the tool's own settings (0.31.0)
  levels?: Level[];            // Fib, Gann Box price levels (0.11.0); missing = the defaults
  tlevels?: Level[];           // Gann Box time levels
  reverse?: boolean;           // Fib, Gann Box: levels counted from the other end
  patch?: PatchData;           // Long/Short patch (0.12.0): pts = [entry (start), TP (end), SL (end)]
  name?: string;               // user's name in the Object tree
  folder: string | null;       // folder id
  hidden: boolean; locked: boolean;
  alert?: boolean;             // rings when NIFTY touches it (0.32.0; lines and zones)
  z?: number;                  // visual order (0.29.0): higher is in front; missing = 0, then by age
  tfs: TF[] | null;            // timeframes it shows on; null = all
  tf0: TF;                     // timeframe it was drawn on
  created: string; updated: string;
}
export interface Folder { id: string; name: string; hidden: boolean; locked: boolean; collapsed?: boolean }

/** points: how many clicks a drawing takes; 0 = as many as wanted (double-click or Enter ends it), -1 = drawn by hand. */
export const TOOLS: { kind: ToolKind; label: string; points: number; key?: string }[] = [
  { kind: 'trend', label: 'Trend line', points: 2, key: 'Alt+T' },
  { kind: 'ray', label: 'Ray', points: 2 },
  { kind: 'info', label: 'Info line', points: 2 },
  { kind: 'xline', label: 'Extended line', points: 2 },
  { kind: 'angle', label: 'Trend angle', points: 2 },
  { kind: 'hline', label: 'Horizontal line', points: 1, key: 'Alt+H' },
  { kind: 'hray', label: 'Horizontal ray', points: 1, key: 'Alt+J' },
  { kind: 'vline', label: 'Vertical line', points: 1, key: 'Alt+V' },
  { kind: 'cross', label: 'Cross line', points: 1, key: 'Alt+C' },
  { kind: 'channel', label: 'Parallel channel', points: 3 },
  { kind: 'regress', label: 'Regression trend', points: 2 },
  { kind: 'fork', label: 'Pitchfork', points: 3 },
  { kind: 'fib', label: 'Fib retracement', points: 2, key: 'Alt+F' },
  { kind: 'fibext', label: 'Trend-based Fib extension', points: 3 },
  { kind: 'fibchan', label: 'Fib channel', points: 3 },
  { kind: 'fibtime', label: 'Fib time zone', points: 2 },
  { kind: 'fibfan', label: 'Fib speed resistance fan', points: 2 },
  { kind: 'fibcircle', label: 'Fib circles', points: 2 },
  { kind: 'gann', label: 'Gann Box', points: 2 },
  { kind: 'gannfan', label: 'Gann fan', points: 2 },
  { kind: 'xabcd', label: 'XABCD pattern', points: 5 },
  { kind: 'abcd', label: 'ABCD pattern', points: 4 },
  { kind: 'hs', label: 'Head and shoulders', points: 7 },
  { kind: 'ell5', label: 'Elliott impulse wave (12345)', points: 6 },
  { kind: 'ell3', label: 'Elliott correction wave (ABC)', points: 4 },
  { kind: 'cycle', label: 'Cyclic lines', points: 2 },
  { kind: 'long', label: 'Long position', points: 1 },
  { kind: 'short', label: 'Short position', points: 1 },
  { kind: 'avwap', label: 'Anchored VWAP', points: 1 },
  { kind: 'frvp', label: 'Fixed range volume profile', points: 2 },
  { kind: 'avp', label: 'Anchored volume profile', points: 1 },
  { kind: 'prange', label: 'Price range', points: 2 },
  { kind: 'drange', label: 'Date range', points: 2 },
  { kind: 'range', label: 'Date and price range', points: 2 },
  { kind: 'brush', label: 'Brush', points: -1 },
  { kind: 'marker', label: 'Highlighter', points: -1 },
  { kind: 'arrow', label: 'Arrow', points: 2 },
  { kind: 'upm', label: 'Arrow mark up', points: 1 },
  { kind: 'dnm', label: 'Arrow mark down', points: 1 },
  { kind: 'rect', label: 'Rectangle (zone)', points: 2, key: 'Alt+Shift+R' },
  { kind: 'rrect', label: 'Rotated rectangle', points: 3 },
  { kind: 'path', label: 'Path', points: 0 },
  { kind: 'circle', label: 'Circle', points: 2 },
  { kind: 'ellipse', label: 'Ellipse', points: 2 },
  { kind: 'poly', label: 'Polyline', points: 0 },
  { kind: 'tri', label: 'Triangle', points: 3 },
  { kind: 'arc', label: 'Arc', points: 3 },
  { kind: 'curve', label: 'Curve', points: 3 },
  { kind: 'text', label: 'Text', points: 1 },
  { kind: 'note', label: 'Note', points: 1 },
  { kind: 'callout', label: 'Callout', points: 2 },
  { kind: 'plabel', label: 'Price label', points: 1 },
  { kind: 'flag', label: 'Flag mark', points: 1 },
  { kind: 'icon', label: 'Icon', points: 1 }
];
/** The drawing rail, like TradingView's: one button per group, its list opens beside it. */
export const TOOL_GROUPS: { id: string; label: string; sets: { label: string; kinds: ToolKind[] }[] }[] = [
  { id: 'lines', label: 'Lines', sets: [{ label: 'Lines', kinds: ['trend', 'ray', 'info', 'xline', 'angle', 'hline', 'hray', 'vline', 'cross'] }, { label: 'Channels and pitchfork', kinds: ['channel', 'regress', 'fork'] }] },
  { id: 'fib', label: 'Fibonacci and Gann', sets: [{ label: 'Fibonacci', kinds: ['fib', 'fibext', 'fibchan', 'fibtime', 'fibfan', 'fibcircle'] }, { label: 'Gann', kinds: ['gann', 'gannfan'] }] },
  { id: 'patterns', label: 'Patterns', sets: [{ label: 'Chart patterns', kinds: ['xabcd', 'abcd', 'hs'] }, { label: 'Elliott waves', kinds: ['ell5', 'ell3'] }, { label: 'Cycles', kinds: ['cycle'] }] },
  { id: 'plan', label: 'Trade plan, volume and measure', sets: [{ label: 'Trade plan', kinds: ['long', 'short'] }, { label: 'Volume', kinds: ['avwap', 'frvp', 'avp'] }, { label: 'Measure', kinds: ['prange', 'drange', 'range'] }] },
  { id: 'shapes', label: 'Shapes and brushes', sets: [{ label: 'Shapes', kinds: ['rect', 'rrect', 'path', 'circle', 'ellipse', 'poly', 'tri', 'arc', 'curve'] }, { label: 'Arrows', kinds: ['arrow', 'upm', 'dnm'] }, { label: 'Brushes', kinds: ['brush', 'marker'] }] },
  { id: 'text', label: 'Text and notes', sets: [{ label: 'Text and notes', kinds: ['text', 'note', 'callout', 'plabel', 'flag'] }] }
];
export const groupOf = (k: ToolKind) => TOOL_GROUPS.find(g => g.sets.some(x => x.kinds.includes(k)))?.id ?? 'icons';
/** Icons for the icon tool: marks a trader puts on a chart. */
export const ICONS = ['⭐', '🎯', '✅', '❌', '⚠️', '🔥', '💡', '📌', '🚩', '🟢', '🔴', '🔵', '⬆️', '⬇️', '💰', '🛑', '👀', '🧠', '⏰', '📰', '🐂', '🐻', '🐳', '🙂', '😡', '❓', '❗', '1️⃣', '2️⃣', '3️⃣'];
export const isPatch = (k: ToolKind): k is 'long' | 'short' => k === 'long' || k === 'short';
const BY_KIND = new Map(TOOLS.map(t => [t.kind, t]));
export const toolPoints = (k: ToolKind) => BY_KIND.get(k)?.points ?? 2;
export const toolLabel = (k: ToolKind) => BY_KIND.get(k)?.label ?? 'Drawing';
/** The tool's name inside a sentence: "rectangle", "rectangles", "Fib extension". */
export function toolWord(k: ToolKind, n = 1): string { const t = toolLabel(k).replace(/ \(.*\)$/, ''), w = /^(Fib|Gann|Elliott|XABCD|ABCD|VWAP|Head)/.test(t) ? t : t[0].toLowerCase() + t.slice(1); return n === 1 || /s$/.test(w) ? w : w + (/(sh|ch|x)$/.test(w) ? 'es' : 's'); }
/** Free-hand strokes keep the exact place of the pen, not whole candles. */
export const isFree = (k: ToolKind) => k === 'brush' || k === 'marker';
/** Tools whose two points are the corners of a box. */
export const isBox = (k: ToolKind) => k === 'rect' || k === 'gann' || k === 'range' || k === 'prange' || k === 'drange' || k === 'ellipse';
/** Small marks and words: they can be picked up anywhere, also when they are not selected. */
export const isMark = (k: ToolKind) => k === 'text' || k === 'note' || k === 'callout' || k === 'plabel' || k === 'flag' || k === 'icon' || k === 'upm' || k === 'dnm';
/** A background of its own colour and strength; the Fib and Gann tools colour the space between their levels instead. */
export const hasZoneFill = (k: ToolKind) => k === 'rect' || k === 'rrect' || k === 'circle' || k === 'ellipse' || k === 'poly' || k === 'tri' || k === 'arc' || k === 'channel' || k === 'regress' || k === 'fork' || k === 'xabcd' || k === 'abcd' || k === 'hs';
export const canExtendSides = (k: ToolKind) => k === 'trend' || k === 'channel' || k === 'fibchan';
export const canExtend = (k: ToolKind) => k === 'rect' || k === 'fib' || k === 'fibext' || k === 'regress' || k === 'frvp';
/** Shift keeps these level, upright or at 45°. */
export const isLiney = (k: ToolKind) => k === 'trend' || k === 'ray' || k === 'arrow' || k === 'info' || k === 'xline' || k === 'angle' || k === 'channel' || k === 'fibchan' || k === 'path' || k === 'poly' || k === 'rrect';
/** Only its time counts, not its price. */
export const isTimeOnly = (k: ToolKind) => k === 'vline' || k === 'drange' || k === 'fibtime' || k === 'cycle' || k === 'frvp' || k === 'regress' || k === 'avp' || k === 'avwap';
export interface ToolOption { key: string; label: string; type: 'check' | 'num' | 'choice' | 'color'; def: OptValue; min?: number; max?: number; choices?: [string, string][] }
const PROFILE: ToolOption[] = [
  { key: 'rows', label: 'Rows', type: 'num', def: 24, min: 5, max: 200 }, { key: 'width', label: 'Width (% of the range)', type: 'num', def: 30, min: 5, max: 100 },
  { key: 'va', label: 'Value area (%)', type: 'num', def: 70, min: 10, max: 100 }, { key: 'side', label: 'Bars start at', type: 'choice', def: 'left', choices: [['left', 'Left'], ['right', 'Right']] },
  { key: 'split', label: 'Buy and sell volume apart', type: 'check', def: true }, { key: 'poc', label: 'Point of control (POC) line', type: 'check', def: true }, { key: 'val', label: 'Value area high and low lines', type: 'check', def: false },
  { key: 'up', label: 'Up volume', type: 'color', def: '#26a69a' }, { key: 'dn', label: 'Down volume', type: 'color', def: '#ef5350' }
];
/** The colours of a patch until the user picks his own (0.48.1): the target green, the stop red. */
export const TP_COL = '#089981', SL_COL = '#f23645';
const PATCH: ToolOption[] = [{ key: 'tp', label: 'Target zone', type: 'color', def: TP_COL }, { key: 'sl', label: 'Stop zone', type: 'color', def: SL_COL }];
/** The tools' own settings, shown in the settings window under Style. */
export const TOOL_OPTIONS: Partial<Record<ToolKind, ToolOption[]>> = {
  long: PATCH, short: PATCH, gann: [{ key: 'frame', label: 'Frame around the box', type: 'check', def: true }],
  text: [{ key: 'bg', label: 'Background', type: 'check', def: false }, { key: 'bgc', label: 'Its colour', type: 'color', def: '#2962ff' }, { key: 'bgo', label: 'Its strength (%)', type: 'num', def: 15, min: 5, max: 100 }],
  path: [{ key: 'a0', label: 'Arrow at the start', type: 'check', def: false }, { key: 'a1', label: 'Arrow at the end', type: 'check', def: true }],
  poly: [{ key: 'closed', label: 'Closed shape', type: 'check', def: false }],
  channel: [{ key: 'mid', label: 'Middle line', type: 'check', def: true }],
  regress: [{ key: 'dev', label: 'Deviations', type: 'num', def: 2, min: 0, max: 5 }, { key: 'r', label: "Show Pearson's R", type: 'check', def: true }],
  fork: [{ key: 'type', label: 'Type', type: 'choice', def: 'std', choices: [['std', 'Standard'], ['schiff', 'Schiff'], ['mod', 'Modified Schiff']] }, { key: 'half', label: 'Lines at 0.5', type: 'check', def: true }],
  avwap: [{ key: 'bands', label: 'Bands (standard deviations)', type: 'choice', def: '0', choices: [['0', 'None'], ['1', '1'], ['2', '1, 2'], ['3', '1, 2, 3']] }],
  frvp: PROFILE, avp: PROFILE,
  xabcd: [{ key: 'ratio', label: 'Show the ratios', type: 'check', def: true }], abcd: [{ key: 'ratio', label: 'Show the ratios', type: 'check', def: true }]
};
export const optOf = (d: Pick<Drawing, 'kind' | 'opt'>, key: string): OptValue | undefined => d.opt?.[key] ?? TOOL_OPTIONS[d.kind]?.find(o => o.key === key)?.def;
/** The look a tool starts with when the user has not saved one of his own: only where the last used colour would be wrong. */
export const KIND_STYLE: Partial<Record<ToolKind, Partial<DrawStyle>>> = {
  upm: { color: '#089981' }, dnm: { color: '#f23645' }, marker: { color: '#ffd54f', width: 4 }, plabel: { color: '#2962ff' }, icon: { textSize: 26 }, frvp: { color: '#ff9800', width: 2 }, avp: { color: '#ff9800', width: 2 }, avwap: { color: '#00bcd4', width: 2 }
};
export const ALL_TFS: TF[] = USUAL;
/** Saved documents: one row per drawing (drawings/sim/<market>/<id>) and one for the folders. */
export const drawingsPrefix = (wk: string) => `drawings/sim/${wk}/`;
export const drawingPath = (wk: string, id: string) => `${drawingsPrefix(wk)}${id}`;
export const foldersPath = (wk: string) => `${drawingsPrefix(wk)}folders`;
export type MagnetMode = 'off' | 'weak' | 'strong';
/** A saved style for one tool ("template" in TradingView). text (0.48.1): the words it puts on the drawing. */
export interface Preset { id: string; name: string; kind: ToolKind; style: DrawStyle; text?: string; opt?: ToolOpts; extendLeft?: boolean; extendRight?: boolean; extend?: boolean; levels?: Level[]; tlevels?: Level[]; reverse?: boolean; textH?: TextH; textV?: TextV }
const copyLevels = (l?: Level[]) => (l ? l.map(x => ({ ...x })) : undefined);
/** What a template puts on a drawing (style, extend, levels, reverse), as fresh copies. */
export function presetPatch(p: Preset): Partial<Drawing> {
  const o: Partial<Drawing> = { style: { ...p.style } };
  if (canExtend(p.kind)) o.extend = !!p.extend;
  if (canExtendSides(p.kind) && (p.extendLeft != null || p.extendRight != null)) { o.extendLeft = !!p.extendLeft; o.extendRight = !!p.extendRight; }
  if (TOOL_OPTIONS[p.kind]) o.opt = p.opt ? { ...p.opt } : undefined;
  if (hasLevels(p.kind)) { o.levels = copyLevels(p.levels); o.reverse = !!p.reverse; if (p.kind === 'gann') o.tlevels = copyLevels(p.tlevels); }
  if (hasTextPos(p.kind) && (p.textH || p.textV)) { o.textH = p.textH; o.textV = p.textV; }
  if (p.text && hasWords(p.kind)) o.text = p.text;
  return o;
}
/** Tools that can carry words: a label, or the words themselves. */
export const hasWords = (k: ToolKind) => !isPatch(k) && k !== 'range' && k !== 'prange' && k !== 'drange' && k !== 'plabel' && k !== 'icon';
/** The templates one drawing can take: those of its tool, by name; a patch takes the ones of both directions (0.48.1). */
export const presetsFor = (list: Preset[], k: ToolKind): Preset[] => list.filter(p => p.kind === k || (isPatch(p.kind) && isPatch(k))).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
/** The same name for the same tool: saving it again replaces the old one, which keeps its star. */
export function putPreset(list: Preset[], p: Preset): Preset[] {
  const i = list.findIndex(x => sameTemplate(x, p)); return i < 0 ? [...list, p] : list.map((x, k) => (k === i ? { ...p, id: x.id } : x));
}
export const sameTemplate = (a: Pick<Preset, 'name' | 'kind'>, b: Pick<Preset, 'name' | 'kind'>) => a.kind === b.kind && a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
/** A new template from a drawing's look; words: with the words on it. */
export function presetFrom(name: string, d: Drawing, words = false): Preset {
  const p: Preset = { id: newId('p'), name, kind: d.kind, style: { ...d.style } };
  if (canExtend(d.kind)) p.extend = !!d.extend;
  if (canExtendSides(d.kind)) { p.extendLeft = !!d.extendLeft; p.extendRight = !!d.extendRight; }
  if (d.opt && TOOL_OPTIONS[d.kind]) p.opt = { ...d.opt };
  if (hasLevels(d.kind)) { p.levels = copyLevels(levelsOf(d)); p.reverse = !!d.reverse; if (d.kind === 'gann') p.tlevels = copyLevels(tlevelsOf(d)); }
  if (hasTextPos(d.kind) && (d.textH || d.textV)) { if (d.textH) p.textH = d.textH; if (d.textV) p.textV = d.textV; }
  if (words && d.text && hasWords(d.kind)) p.text = d.text;
  return p;
}

/** This drawing's look as the default of its tool ("Save as default"): new ones start like it. */
export function defaultFrom(d: Drawing): ToolDefault {
  const k = d.kind, t: ToolDefault = { style: { ...d.style } };
  if (canExtendSides(k)) { t.extendLeft = !!d.extendLeft; t.extendRight = !!d.extendRight; } if (canExtend(k)) t.extend = !!d.extend;
  if (d.opt && TOOL_OPTIONS[k]) t.opt = { ...d.opt }; if (hasLevels(k) && d.levels) t.levels = copyLevels(d.levels); if (k === 'gann' && d.tlevels) t.tlevels = copyLevels(d.tlevels); if (d.reverse) t.reverse = true;
  if (hasTextPos(k)) { if (d.textH) t.textH = d.textH; if (d.textV) t.textV = d.textV; } return t;
}
/** What "Use default" changes on a drawing: the look saved for its tool, else the one a new terminal starts with. Its words stay. */
export function defaultPatch(k: ToolKind, t: ToolDefault | undefined): Partial<Drawing> {
  const o: Partial<Drawing> = { style: { ...DEFAULT_STYLE, ...KIND_STYLE[k], ...t?.style } as DrawStyle };
  if (canExtendSides(k)) { o.extendLeft = !!t?.extendLeft; o.extendRight = !!t?.extendRight; } if (canExtend(k)) o.extend = !!t?.extend;
  if (TOOL_OPTIONS[k]) o.opt = t?.opt ? { ...t.opt } : undefined; if (hasLevels(k)) { o.levels = copyLevels(t?.levels); o.reverse = !!t?.reverse; if (k === 'gann') o.tlevels = copyLevels(t?.tlevels); }
  if (hasTextPos(k)) { o.textH = t?.textH; o.textV = t?.textV; } return o;
}

// ----- Fib retracement and Gann Box (Stage 2, app 0.11.0) -----
export const hasLevels = (k: ToolKind) => k === 'fib' || k === 'gann' || k === 'fibext' || k === 'fibchan' || k === 'fibtime' || k === 'fibfan' || k === 'fibcircle';
const L = (v: number, color: string, on = true): Level => ({ v, on, color });
/** TradingView's Fib levels: 1 at the first point, 0 at the second. Extensions beyond 1 are off except 1.618. */
export const FIB_LEVELS: Level[] = [
  L(0, '#787b86'), L(0.236, '#f23645'), L(0.382, '#ff9800'), L(0.5, '#4caf50'), L(0.618, '#089981'), L(0.786, '#00bcd4'), L(1, '#787b86'),
  L(1.272, '#9c27b0', false), L(1.618, '#2962ff'), L(2, '#e91e63', false), L(2.618, '#f23645', false), L(-0.272, '#9c27b0', false), L(-0.618, '#2962ff', false)
];
/** TradingView's Gann Box levels, for price and for time: 0 at the first point, 1 at the second. */
export const GANN_LEVELS: Level[] = [L(0, '#787b86'), L(0.25, '#ff9800'), L(0.382, '#00bcd4'), L(0.5, '#4caf50'), L(0.618, '#089981'), L(0.75, '#2962ff'), L(1, '#787b86')];
/** 0.31.0. Extension: 0 at the third point, 1 = as far as the first move went. Time zone: the Fibonacci numbers, in steps of the first two points. */
export const EXT_LEVELS: Level[] = [L(0, '#787b86'), L(0.236, '#f23645', false), L(0.382, '#ff9800', false), L(0.5, '#4caf50', false), L(0.618, '#089981'), L(0.786, '#00bcd4', false), L(1, '#787b86'), L(1.272, '#9c27b0'), L(1.618, '#2962ff'), L(2, '#e91e63', false), L(2.618, '#f23645'), L(3.618, '#9c27b0', false), L(4.236, '#e91e63', false)];
export const CHAN_LEVELS: Level[] = [L(0, '#787b86'), L(0.236, '#f23645', false), L(0.382, '#ff9800'), L(0.5, '#4caf50'), L(0.618, '#089981'), L(0.786, '#00bcd4', false), L(1, '#787b86'), L(1.618, '#2962ff'), L(2.618, '#f23645', false)];
export const TIME_LEVELS: Level[] = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89].map((v, i) => L(v, ['#787b86', '#2962ff', '#2962ff', '#2962ff', '#089981', '#089981', '#ff9800', '#ff9800', '#f23645', '#f23645', '#9c27b0'][i]));
export const FAN_LEVELS: Level[] = [L(0.25, '#ff9800'), L(0.382, '#00bcd4'), L(0.5, '#4caf50'), L(0.618, '#089981'), L(0.75, '#2962ff'), L(1, '#787b86')];
export const CIRCLE_LEVELS: Level[] = [L(0.236, '#f23645'), L(0.382, '#ff9800'), L(0.5, '#4caf50'), L(0.618, '#089981'), L(0.786, '#00bcd4'), L(1, '#787b86'), L(1.618, '#2962ff'), L(2.618, '#f23645', false)];
export const defaultLevels = (k: ToolKind): Level[] => (k === 'fib' ? FIB_LEVELS : k === 'fibext' ? EXT_LEVELS : k === 'fibchan' ? CHAN_LEVELS : k === 'fibtime' ? TIME_LEVELS : k === 'fibfan' ? FAN_LEVELS : k === 'fibcircle' ? CIRCLE_LEVELS : GANN_LEVELS);
export const levelsOf = (d: Pick<Drawing, 'kind' | 'levels'>): Level[] => d.levels ?? defaultLevels(d.kind);
export const tlevelsOf = (d: Pick<Drawing, 'tlevels'>): Level[] => d.tlevels ?? GANN_LEVELS;
/** Fib: level 1 = first point, 0 = second point (TradingView); reverse swaps the ends. */
export function fibPrice(pts: Anchor[], v: number, reverse = false): number {
  const [a, b] = pts, zero = reverse ? a.p : b.p, one = reverse ? b.p : a.p;
  return Math.round((zero + (one - zero) * v) * 100) / 100;
}
/** Gann Box price: 0 = first point, 1 = second point; reverse swaps. */
export function gannPrice(pts: Anchor[], v: number, reverse = false): number {
  const [a, b] = pts, zero = reverse ? b.p : a.p, one = reverse ? a.p : b.p;
  return Math.round((zero + (one - zero) * v) * 100) / 100;
}
/** Gann Box time (global minute): 0 at the first point's time, 1 at the second's. */
export const gannTime = (pts: Anchor[], v: number) => pts[0].g + (pts[1].g - pts[0].g) * v;
export const levelText = (v: number) => String(Math.round(v * 1000) / 1000);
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
  !d.hidden && !(d.folder && folders[d.folder]?.hidden) && (!d.tfs || d.tfs.includes(tf) || d.tfs.includes(tfClass(tf)));
/** "Lock all drawings" (0.31.0): nothing can be moved or deleted while it is on; each drawing keeps its own lock. */
export const lockAll = { on: false };
export const isLocked = (d: Drawing, folders: Record<string, Folder>) => lockAll.on || d.locked || !!(d.folder && folders[d.folder]?.locked);

let seq = 0;
export const newId = (prefix = 'd') => prefix + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6);

/** Human name for a drawing: the user's name, else the tool and its main price. */
export function drawingTitle(d: Drawing): string {
  if (d.name) return d.name;
  const base = baseTitle(d);
  return d.text && !['text', 'note', 'callout', 'icon'].includes(d.kind) ? `${base} “${d.text.slice(0, 24)}”` : base;
}
function baseTitle(d: Drawing): string {
  const p = (x: number) => x.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  switch (d.kind) {
    case 'hline': case 'hray': return `${toolLabel(d.kind)} ${p(d.pts[0].p)}`;
    case 'rect': return `Zone ${p(Math.min(d.pts[0].p, d.pts[1].p))}–${p(Math.max(d.pts[0].p, d.pts[1].p))}`;
    case 'text': return `Text “${(d.text || '').slice(0, 24)}”`;
    case 'range': return `Range ${p(Math.abs(d.pts[1].p - d.pts[0].p))} pts`;
    case 'fib': return `Fib ${p(d.pts[0].p)} → ${p(d.pts[1].p)}`;
    case 'long': case 'short': return `${d.patch?.pid ?? ''} ${d.kind === 'long' ? 'Long' : 'Short'} ${p(d.pts[0].p)} · TP ${p(d.pts[1].p)} · SL ${p(d.pts[2].p)}${d.patch?.inTrade ? ' · IN' : ''}`.trim();
    case 'gann': return `Gann Box ${p(Math.min(d.pts[0].p, d.pts[1].p))}–${p(Math.max(d.pts[0].p, d.pts[1].p))}`;
    case 'cross': case 'plabel': return `${toolLabel(d.kind)} ${p(d.pts[0].p)}`;
    case 'fibext': return `Fib extension ${p(d.pts[0].p)} → ${p(d.pts[1]?.p ?? d.pts[0].p)}`;
    case 'prange': return `Price range ${p(Math.abs(d.pts[1].p - d.pts[0].p))} pts`;
    case 'note': case 'callout': return `${toolLabel(d.kind)} “${(d.text || 'Text').slice(0, 24)}”`;
    case 'icon': return `Icon ${d.text || ICONS[0]}`;
    default: return toolLabel(d.kind);
  }
}

/** The patch of a trade that is open now. */
export const openTrade = (d: Drawing | undefined): boolean => !!d?.patch?.pos && !d.patch.closed && d.patch.inTrade;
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
  /** Live sync (0.14.0): a drawing or the folders from another device. No undo step, nothing saved again. */
  putRemote(d: Drawing) { this.items[d.id] = d; this.version++; }
  dropRemote(id: string) { if (this.items[id]) { delete this.items[id]; this.version++; } }
  foldersRemote(list: Folder[]) { this.folders = {}; for (const f of list) this.folders[f.id] = f; this.version++; }
  /** Everything, also the patches of open trades that the player took off the chart (0.40.0). */
  every(): Drawing[] { return Object.values(this.items).sort((a, b) => (a.created ?? '').localeCompare(b.created ?? '')); }
  list(): Drawing[] { return this.every().filter(d => !d.patch?.off); }
  /** How often an undo or redo has put drawings back. */
  restored = 0;
  /** Under the pointer now: nobody else may move these (0.40.0). */
  held: string[] = [];
  private ord: { v: number; l: Drawing[] } | null = null;
  /** From the back to the front: the order they are drawn in (0.29.0). */
  order(): Drawing[] { if (this.ord?.v !== this.version) this.ord = { v: this.version, l: this.list().sort((a, b) => (a.z ?? 0) - (b.z ?? 0)) }; return this.ord.l; }
  /** Bring drawings to the front or send them to the back (one undo step). */
  stack(ids: string[], to: 'front' | 'back') {
    const zs = Object.values(this.items).filter(d => !ids.includes(d.id)).map(d => d.z ?? 0), z = to === 'front' ? Math.max(0, ...zs) + 1 : Math.min(0, ...zs) - 1;
    this.updateMany(ids, () => ({ z }));
  }
  folderList(): Folder[] { return Object.values(this.folders).sort((a, b) => a.name.localeCompare(b.name)); }
  private snap() { return JSON.stringify({ i: this.items, f: this.folders }); }
  /** Call before every user change (one undo step). */
  checkpoint() { this.past.push(this.snap()); if (this.past.length > 100) this.past.shift(); this.future = []; }
  /** Esc during a drag (0.29.0): back to the last checkpoint, without a redo step. */
  cancelStep() { const s = this.past.pop(); if (s) this.restore(s); }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  private restore(s: string) {
    const before = { i: this.items, f: JSON.stringify(this.folders) };
    const o = JSON.parse(s) as { i: Record<string, Drawing>; f: Record<string, Folder> };
    this.items = o.i; this.folders = o.f; this.version++; this.restored++;
    const changed: string[] = [], removed: string[] = [];
    for (const id in this.items) if (JSON.stringify(this.items[id]) !== JSON.stringify(before.i[id])) changed.push(id);
    for (const id in before.i) if (!this.items[id]) removed.push(id);
    this.onChange(changed, removed, JSON.stringify(this.folders) !== before.f);
  }
  undo() { const s = this.past.pop(); if (!s) return; this.future.push(this.snap()); this.restore(s); }
  redo() { const s = this.future.pop(); if (!s) return; this.past.push(this.snap()); this.restore(s); }

  /** checkpoint=false for drawings the app makes by itself (a trade's patch): not an undo step. */
  add(d: Drawing, checkpoint = true) { if (checkpoint) this.checkpoint(); this.items[d.id] = d; this.version++; this.onChange([d.id], [], false); }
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
    const real = ids.filter(id => this.items[id]); if (!real.length) return; const now = new Date().toISOString();
    // the patch of an open trade is only taken off the chart: its trade goes on, and no new one is made for it (0.40.0)
    this.checkpoint(); const off = real.filter(id => openTrade(this.items[id])), gone = real.filter(id => !off.includes(id)); for (const id of gone) delete this.items[id]; for (const id of off) this.items[id] = { ...this.items[id], patch: { ...this.items[id].patch!, off: true }, updated: now }; this.version++;
    this.onChange(off, gone, false);
  }
  /** Takes a drawing away for good, without an undo step (a trade's patch that is not on the chart, when the trade is over). */
  drop(id: string) { if (!this.items[id]) return; delete this.items[id]; this.version++; this.onChange([], [id], false); }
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
/** A session of NIFTY has 375 minutes. On 1h and 4h its last candle is shorter (15 and 135 minutes), so candles that are still to
 *  come are counted session by session: a point in the empty space on the right sits exactly on a coming candle (0.29.0). A day that ends early has
 *  fewer of them (0.43.0). */
const barsIn = (day: number, span: number) => Math.max(1, Math.ceil(SESSION.len(day) / span));
function slotOf(g: number, span: number) {
  const day = Math.floor(g / SESSION.day), m = g - day * SESSION.day, s = Math.floor(m / span), start = s * span;
  return { day, s, f: (m - start) / Math.max(1, Math.min(span, SESSION.len(day) - start)) };
}
/** The time `k` candles after the candle that starts at g0 (k may have a fraction). */
export function gAfter(g0: number, k: number, span: number): number {
  const a = slotOf(g0, span), k0 = Math.floor(k); let n = a.s + k0, day = a.day, per = barsIn(day, span);
  while (n >= per) { n -= per; per = barsIn(++day, span); }
  while (n < 0) n += barsIn(--day, span);
  const start = n * span; return day * SESSION.day + start + (k - k0) * Math.min(span, SESSION.len(day) - start);
}
/** How many candles after g0 (a candle's start) a time is. */
export function candlesAfter(g0: number, g: number, span: number): number {
  const a = slotOf(g0, span), b = slotOf(g, span); let n = b.s - a.s + b.f;
  for (let d = a.day; d < b.day; d++) n += barsIn(d, span); for (let d = b.day; d < a.day; d++) n -= barsIn(d, span); return n;
}
/** Prices move in steps (NIFTY: 0.05): every point of a drawing sits on such a price (0.29.0). */
export const tickP = (p: number) => { const k = Math.round(1 / SESSION.step); return Math.round(Math.round(p * k) * (100 / k)) / 100; };
export interface BarLike { g: number }
/** Fractional bar index for a time (g). Past the last bar: continues at the last bar spacing. */
export function indexOfG(B: BarLike[], n: number, g: number, span: number): number {
  if (n <= 0) return 0;
  if (g <= B[0].g) return (g - B[0].g) / spanAt(B, n, 0, span);
  if (g >= B[n - 1].g) return n - 1 + (span < SESSION.day ? candlesAfter(B[n - 1].g, g, span) : (g - B[n - 1].g) / spanAt(B, n, n - 1, span));
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (B[mid].g <= g) lo = mid; else hi = mid; }
  return lo + (g - B[lo].g) / (B[hi].g - B[lo].g);
}
/** Time (g) for a fractional bar index. */
export function gOfIndex(B: BarLike[], n: number, idx: number, span: number): number {
  if (n <= 0) return 0;
  if (idx <= 0) return B[0].g + idx * spanAt(B, n, 0, span);
  if (idx >= n - 1) return span < SESSION.day ? gAfter(B[n - 1].g, idx - (n - 1), span) : B[n - 1].g + (idx - (n - 1)) * spanAt(B, n, n - 1, span);
  const i = Math.floor(idx);
  return B[i].g + (idx - i) * (B[i + 1].g - B[i].g);
}
function spanAt(B: BarLike[], n: number, i: number, span: number) {
  if (n >= 2) { const j = i >= n - 1 ? n - 2 : i; const s = B[j + 1].g - B[j].g; if (s > 0) return Math.min(s, span * 3); }
  return span;
}
