// Saved layouts (0.32.0, TradingView's "Save layout"): how the chart and the page look, under a name. Drawings, favourites, templates and
// money settings are not part of a layout: they stay the same in every one.
import type { SettingsV2 } from './storage/schemas';

const KEYS = ['tf', 'type', 'layout', 'tf2', 'type2', 'split', 'look', 'ranges', 'indicators', 'tfs', 'volume', 'vwap', 'xray', 'monitor', 'favBar', 'favPos', 'selPos'] as const;
type ChartPart = Partial<Pick<SettingsV2['chart'], (typeof KEYS)[number]>>;
export interface Workspace { id: string; name: string; chart: ChartPart; theme: SettingsV2['theme']; colors: SettingsV2['customColors']; layout: SettingsV2['layout'] }
const copy = <T,>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)) as T);

export function takeWorkspace(s: SettingsV2, name: string, id = 'w' + Date.now().toString(36)): Workspace {
  const chart: Record<string, unknown> = {}; for (const k of KEYS) if (s.chart[k] !== undefined) chart[k] = copy(s.chart[k]); return { id, name, chart: chart as ChartPart, theme: s.theme, colors: copy(s.customColors), layout: copy(s.layout) };
}
/** Everything a layout has comes from it; what it does not have goes back to the way it came (a layout without indicators has none). */
export function openWorkspace(s: SettingsV2, w: Workspace): SettingsV2 {
  const chart = { ...s.chart } as Record<string, unknown>; for (const k of KEYS) { if (w.chart[k] !== undefined) chart[k] = copy(w.chart[k]); else if (k !== 'tf' && k !== 'type' && k !== 'volume' && k !== 'vwap' && k !== 'xray') delete chart[k]; }
  return { ...s, theme: w.theme, customColors: copy(w.colors), layout: { ...(s.layout ?? {}), ...copy(w.layout) } as SettingsV2['layout'], chart: chart as unknown as SettingsV2['chart'], workspace: w.id };
}
const plain = (x: unknown): unknown => (Array.isArray(x) ? x.map(plain) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, plain(v)])) : x);
/** Something changed since it was saved. */
export const changedSince = (s: SettingsV2, w: Workspace) => { const t = takeWorkspace(s, w.name, w.id); return JSON.stringify(plain({ c: t.chart, t: t.theme, k: t.colors, l: t.layout })) !== JSON.stringify(plain({ c: w.chart, t: w.theme, k: w.colors, l: w.layout })); };
