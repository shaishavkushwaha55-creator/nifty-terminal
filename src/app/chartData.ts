// The numbers under the crosshair of the active chart, for the data window (0.32.0). The chart only works them out while somebody reads them.
import { useSyncExternalStore } from 'react';
import type { ChartData } from '../chart/Chart';

let cur: ChartData | null = null, frame = 0; const subs = new Set<() => void>();
export const ask = { draw: null as (() => void) | null };
export const isRead = () => subs.size > 0;
export function sayChart(d: ChartData) { cur = d; if (!frame) frame = requestAnimationFrame(() => { frame = 0; subs.forEach(f => f()); }); }
export const useChartData = () => useSyncExternalStore(f => { subs.add(f); ask.draw?.(); return () => { subs.delete(f); }; }, () => cur);
