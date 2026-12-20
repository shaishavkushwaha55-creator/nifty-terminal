// Chart and app themes (from the approved design: Graphite, Paper, Midnight, Contrast).
import type { ChartColors, ThemeName } from '../core/storage/schemas';

export interface ChartPalette {
  bg: string; grid: string; text: string; axis: string; up: string; dn: string; cross: string;
  ink: string; vwap: string; hf: string; you: string; poc: string; lbl: string;
}

const BASE: Record<ThemeName, ChartPalette> = {
  graphite: { bg: '#0e1116', grid: '#1a1f27', text: '#c9cfda', axis: '#8b94a5', up: '#1fc7a0', dn: '#ff5c72', cross: '#8b94a5', ink: '#e7eaf0', vwap: '#7c6cff', hf: '#ffb020', you: '#a99dff', poc: '#ffd27a', lbl: '#2c3340' },
  paper: { bg: '#fbfbfd', grid: '#eceef3', text: '#2a2f3a', axis: '#5d6474', up: '#3d5afe', dn: '#3a3f4b', cross: '#7d8597', ink: '#111318', vwap: '#7c6cff', hf: '#c77700', you: '#4a3cc9', poc: '#c77700', lbl: '#3a3f4b' },
  midnight: { bg: '#0a0f1f', grid: '#151c33', text: '#c8d3f0', axis: '#8794b8', up: '#4cc9f0', dn: '#f72585', cross: '#8794b8', ink: '#eef2ff', vwap: '#b5a8ff', hf: '#ffb020', you: '#b5a8ff', poc: '#ffd27a', lbl: '#26304f' },
  contrast: { bg: '#000000', grid: '#1c1c1c', text: '#ffffff', axis: '#bdbdbd', up: '#00e676', dn: '#ff1744', cross: '#bdbdbd', ink: '#ffffff', vwap: '#40c4ff', hf: '#ffd600', you: '#e040fb', poc: '#ffd600', lbl: '#333333' }
};

export const THEME_NAMES: { id: ThemeName; label: string }[] = [
  { id: 'graphite', label: 'Graphite' }, { id: 'paper', label: 'Paper' }, { id: 'midnight', label: 'Midnight' }, { id: 'contrast', label: 'Contrast' }
];

export function palette(theme: ThemeName, custom: Partial<ChartColors> | null): ChartPalette {
  const p = { ...BASE[theme] };
  if (custom) {
    if (custom.bg) p.bg = custom.bg;
    if (custom.grid) p.grid = custom.grid;
    if (custom.text) p.text = custom.text;
    if (custom.up) p.up = custom.up;
    if (custom.down) p.dn = custom.down;
  }
  return p;
}
