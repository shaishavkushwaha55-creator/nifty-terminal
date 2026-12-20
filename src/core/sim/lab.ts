// Market Lab: the user's controls over the simulated market (Release 3).
// Every change is stored with the engine step it happened at, so a saved market replays exactly.
import type { Controls } from './engine';

export type LabControls = Required<Pick<Controls, 'fomo' | 'mm' | 'hfAgg' | 'vol' | 'hfOn' | 'smart' | 'bp' | 'news' | 'events'>>;

/** Smart bots and real-like event frequencies, everything at normal strength. */
export const SMART_DEFAULTS: LabControls = { smart: true, bp: 1, news: 1, events: 1, fomo: 1, mm: 1, hfAgg: 1, vol: 1, hfOn: true };

export type WorldAction =
  | { step: number; kind: 'ctl'; data: Partial<LabControls> }
  | { step: number; kind: 'cmd'; name: 'bigNews' | 'flash' | 'bpProgram' | 'hunt' | 'ice' | 'leak' | 'exit' | 'newsNow'; a: number };

/** Event kinds anyone in the market can see; the rest are hidden moves, shown only with X-ray on. */
export const PUBLIC_EVENTS = new Set(['open', 'news', 'bignews', 'flash', 'cascade']);
