// Tools and templates as a file or a link (0.48.1): the default look of each drawing tool, the drawing templates and the saved looks of the
// chart. Used to bring them over from TradingView, to keep a copy, or to give them to a friend. Whatever comes in is checked piece by piece
// (known tools, real colours, numbers in their range); the rest is dropped, so a broken or foreign file can not harm a terminal.
import { TOOLS, TOOL_OPTIONS, canExtend, canExtendSides, hasLevels, hasTextPos, hasWords, newId, putPreset, sameTemplate, type DrawStyle, type Level, type OptValue, type Preset, type TextH, type TextV, type ToolDefault, type ToolKind } from './drawings';
import { DEFAULT_LOOK, type ChartLook, type ChartTemplate } from './look';
import type { ChartColors, SettingsV2, ThemeName } from '../core/storage/schemas';

export interface ToolPack { /** where it comes from, for the window that asks */ from: string; tools: Partial<Record<ToolKind, ToolDefault>>; templates: Preset[]; looks: ChartTemplate[] }
type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Raw) : null), list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const color = (x: unknown): string | undefined => (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) ? x.toLowerCase() : undefined), words = (x: unknown, max: number): string => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '');
const num = (x: unknown, lo: number, hi: number): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : undefined), one = <T extends string>(x: unknown, all: readonly T[]): T | undefined => (all.includes(x as T) ? (x as T) : undefined);
const KINDS = new Set<string>(TOOLS.map(t => t.kind)), LINES = ['solid', 'dashed', 'dotted'] as const, H: TextH[] = ['left', 'center', 'right'], V: TextV[] = ['top', 'middle', 'bottom'], THEMES: ThemeName[] = ['graphite', 'paper', 'midnight', 'contrast'];
/** Only what is there: a missing field stays missing. */
const some = <T extends object>(o: T): T => { for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]; return o; };

function styleOf(x: unknown): DrawStyle | null {
  const s = obj(x), c = color(s?.color); if (!s || !c) return null; const line = one(s.line, LINES) ?? (s.dash === true ? 'dashed' : 'solid');
  return some<DrawStyle>({ color: c, width: Math.round(num(s.width, 1, 4) ?? 1) as DrawStyle['width'], dash: line !== 'solid', fill: s.fill === true, line, opacity: num(s.opacity, 0, 1), fillColor: color(s.fillColor), fillOpacity: num(s.fillOpacity, 0, 1), textSize: num(s.textSize, 8, 120), bold: s.bold === false ? false : undefined, italic: s.italic === true ? true : undefined, textColor: color(s.textColor), textOpacity: num(s.textOpacity, 0, 1) });
}
const levelsIn = (x: unknown): Level[] | undefined => { const l = list(x).slice(0, 40).map(obj).filter((y): y is Raw => !!y && num(y.v, -1000, 1000) !== undefined && !!color(y.color)).map(y => ({ v: num(y.v, -1000, 1000)!, on: y.on === true, color: color(y.color)! })); return l.length ? l : undefined; };
function lookIn(k: ToolKind, r: Raw): Omit<ToolDefault, 'style'> {
  const opt: Record<string, OptValue> = {}; for (const o of TOOL_OPTIONS[k] ?? []) { const v = obj(r.opt)?.[o.key], ok = o.type === 'check' ? (typeof v === 'boolean' ? v : undefined) : o.type === 'color' ? color(v) : o.type === 'num' ? num(v, o.min!, o.max!) : one(v, o.choices!.map(c => c[0])); if (ok !== undefined) opt[o.key] = ok; }
  const lv = hasLevels(k), yes = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
  return some({ extend: canExtend(k) ? yes(r.extend) : undefined, extendLeft: canExtendSides(k) ? yes(r.extendLeft) : undefined, extendRight: canExtendSides(k) ? yes(r.extendRight) : undefined, opt: Object.keys(opt).length ? opt : undefined, levels: lv ? levelsIn(r.levels) : undefined, tlevels: k === 'gann' ? levelsIn(r.tlevels) : undefined, reverse: lv && r.reverse === true ? true : undefined, textH: hasTextPos(k) ? one(r.textH, H) : undefined, textV: hasTextPos(k) ? one(r.textV, V) : undefined });
}
function chartLookIn(x: unknown): ChartLook {
  const r = obj(x) ?? {}, o: Raw = {}; for (const [k, d] of Object.entries(DEFAULT_LOOK)) { const v = r[k]; if (typeof v === typeof d) { const n = typeof d === 'number' ? num(v, 0, 40) : k === 'cross' ? one(v, LINES) : k === 'scale' ? one(v, ['linear', 'log', 'percent', 'index'] as const) : v; if (n !== undefined) o[k] = n; } }
  for (const k of ['upBorder', 'dnBorder', 'upWick', 'dnWick', 'line', 'bg2', 'crossColor', 'axisText', 'breakColor']) { const c = color(r[k]); if (c) o[k] = c; } return o as ChartLook;
}
/** A pack that can be used, or null when there is nothing in it. */
export function readPack(x: unknown): ToolPack | null {
  const r = obj(x); if (!r || r.maarg !== 'tools') return null; const p: ToolPack = { from: words(r.from, 40) || 'a file', tools: {}, templates: [], looks: [] };
  for (const [k, v] of Object.entries(obj(r.tools) ?? {})) { const t = obj(v), style = t && styleOf(t.style); if (t && style && KINDS.has(k)) p.tools[k as ToolKind] = { style, ...lookIn(k as ToolKind, t) }; }
  for (const y of list(r.templates).slice(0, 300)) { const t = obj(y), kind = String(t?.kind), style = styleOf(t?.style), name = words(t?.name, 40); if (!t || !style || !name || !KINDS.has(kind)) continue; const k = kind as ToolKind, text = hasWords(k) ? words(t.text, 120) : ''; p.templates = putPreset(p.templates, { id: newId('p'), name, kind: k, style, ...lookIn(k, t), ...(text ? { text } : {}) }); }
  for (const y of list(r.looks).slice(0, 50)) { const t = obj(y), name = words(t?.name, 40), theme = one(t?.theme, THEMES); if (!t || !name || !theme) continue; const c = obj(t.colors), colors = c && some<Partial<ChartColors>>({ bg: color(c.bg), grid: color(c.grid), text: color(c.text), up: color(c.up), down: color(c.down) }); p.looks = [...p.looks.filter(l => l.name !== name), { id: newId('t'), name, theme, colors: colors && Object.keys(colors).length ? colors : null, look: chartLookIn(t.look) }]; }
  return p.templates.length || p.looks.length || Object.keys(p.tools).length ? p : null;
}
/** What goes into a file or a link: no ids, and nothing about trades or the account. */
export const packOf = (from: string, templates: Preset[], s: SettingsV2): Raw => ({ maarg: 'tools', v: 1, from, tools: s.chart.toolDefaults ?? {}, templates: templates.map(({ id, ...t }) => { void id; return t; }), looks: (s.chartTemplates ?? []).map(({ id, ...t }) => { void id; return t; }) });

export interface PackParts { tools: boolean; templates: boolean; looks: boolean }
/** Templates and looks of the same name are replaced (a star on the favourites bar stays); everything else of the user's stays as it is. */
export function mergePack(p: ToolPack, take: PackParts, presets: Preset[], s: SettingsV2): { presets: Preset[]; settings: SettingsV2 } {
  const looks = s.chartTemplates ?? [];
  return { presets: take.templates ? p.templates.reduce(putPreset, presets) : presets,
    settings: { ...s, ...(take.tools && Object.keys(p.tools).length ? { chart: { ...s.chart, toolDefaults: { ...s.chart.toolDefaults, ...p.tools } } } : {}), ...(take.looks && p.looks.length ? { chartTemplates: [...looks.map(l => { const n = p.looks.find(x => x.name === l.name); return n ? { ...n, id: l.id } : l; }), ...p.looks.filter(l => !looks.some(x => x.name === l.name))] } : {}) } };
}
/** How many of the pack's templates have a name the user already has for the same tool. */
export const sameNames = (p: ToolPack, presets: Preset[]) => p.templates.filter(t => presets.some(x => sameTemplate(x, t)));

// ----- the link: everything stands behind the #, so it is never sent to a server -----
const b64 = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }, unb64 = (t: string) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const through = async (b: Uint8Array, t: { readable: ReadableStream; writable: WritableStream }, max = Infinity): Promise<Uint8Array> => {
  const w = t.writable.getWriter(); void w.write(b).then(() => w.close()).catch(() => undefined); const r = t.readable.getReader(), out: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > max) { void r.cancel(); throw new Error('too long'); } out.push(value); }
  const all = new Uint8Array(n); let i = 0; for (const x of out) { all.set(x, i); i += x.length; } return all;
};
export const packCode = async (raw: Raw): Promise<string> => b64(await through(new TextEncoder().encode(JSON.stringify(raw)), new CompressionStream('deflate-raw')));
export async function packFrom(code: string): Promise<ToolPack | null> { try { return readPack(JSON.parse(new TextDecoder().decode(await through(unb64(code), new DecompressionStream('deflate-raw'), 2_000_000)))); } catch { return null; } }
/** The code in the address "…#tools=<code>", or null. */
export const packIn = (hash: string): string | null => /[#&]tools=([\w-]{8,60000})/.exec(hash)?.[1] ?? null;
