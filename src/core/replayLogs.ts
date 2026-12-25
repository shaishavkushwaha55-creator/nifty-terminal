// The logs of Bar Replay (0.64.0). Every instrument has three. A log is a replay that goes on where it was left, with its trades, drawings, speed and a name of his own; it saves itself.
// Which replay stands open on this screen is remembered here too, so that a reload, or a look at another market, does not end it.
import type { ReplayDoc } from './storage/schemas';

export const LOGS = 3;
export type LogNo = 1 | 2 | 3;
type Paper = { orders?: unknown[]; trades?: unknown[]; pos?: Record<string, { q?: number }> } | null;
/** A position is open in it. */
export const holds = (d: Pick<ReplayDoc, 'paper'>) => Object.values((d.paper as Paper)?.pos ?? {}).some(p => !!p?.q);
/** No trade, no order, no drawing. */
export const hasNothing = (d: Pick<ReplayDoc, 'paper' | 'trades' | 'drawings'>) => { const p = d.paper as Paper; return !d.trades && !d.drawings.length && !(p?.orders?.length) && !(p?.trades?.length); };
const byUse = (a: ReplayDoc, b: ReplayDoc) => (a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : 0);

/** Log 1 to 3 of a market. A replay from before has no number: while there is room, those used last are logs too. Two devices may have given one number twice: whoever was used last has it. */
export function logsOf(l: ReplayDoc[]): (ReplayDoc | null)[] {
  const s = [...l].sort(byUse), out: (ReplayDoc | null)[] = Array(LOGS).fill(null);
  for (const d of s) if (d.slot && d.slot <= LOGS && !out[d.slot - 1]) out[d.slot - 1] = d;
  for (const d of s) if (d.slot == null) { const i = out.indexOf(null); if (i < 0) break; out[i] = d; }
  return out;
}
/** Those whose number is not written down as it is, with the right one. From then on "Log 2" stays Log 2, whatever is used next. */
export function numbered(l: ReplayDoc[]): ReplayDoc[] { const L = logsOf(l); return l.flatMap(d => { const n = (L.findIndex(x => x?.id === d.id) + 1) as 0 | LogNo; return d.slot === n ? [] : [{ ...d, slot: n }]; }); }
/** The other replays, the one used last first: their logs were given to newer ones. */
export function olderOf(l: ReplayDoc[]): ReplayDoc[] { const n = new Set(logsOf(l).map(d => d?.id)); return l.filter(d => !n.has(d.id)).sort(byUse); }
/** The first empty log. null: he has to say which one makes room. */
export const freeLog = (l: ReplayDoc[]): LogNo | null => ((logsOf(l).indexOf(null) + 1) || null) as LogNo | null;
export const NAME_MAX = 24;
/** "Opening range", or "Log 2" while it has no name. */
export const logName = (no: number, d?: { name?: string } | null) => d?.name?.trim() || (no ? `Log ${no}` : 'Older replay');

// ---------- which replay stands open here ----------
export interface Box { getItem(k: string): string | null; setItem(k: string, v: string): void }
const KEY = 'maarg-replay-open', MOST = 40;
/** A tab keeps its own; a new tab begins with what was open last on this device. */
const boxes = (): Box[] => { const out: Box[] = []; for (const f of [() => sessionStorage, () => localStorage]) try { out.push(f()); } catch { /* not allowed here: nothing is remembered */ } return out; };
const read = (b: Box): Record<string, string> => { try { const x = JSON.parse(b.getItem(KEY) ?? '{}') as unknown; return x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, string> : {}; } catch { return {}; } };
/** The replay that was open in a market, and whether it was open in this tab; null: none. */
export function openReplay(wk: string, from: Box[] = boxes()): { id: string; own: boolean } | null { for (const [i, b] of from.entries()) { const id = read(b)[wk]; if (typeof id === 'string') return id ? { id, own: from.length > 1 && !i } : null; } return null; }
/** A new tab goes on with it when it was used within these hours. Whoever comes back the next day sees his market, and the logs are one click away. */
export const FRESH_MS = 12 * 3_600_000;
/** id: it is open now. null: he left it himself. */
export function keepOpen(wk: string, id: string | null, to: Box[] = boxes()): void {
  for (const b of to) try { const m = Object.entries(read(b)).filter(([k]) => k !== wk).slice(1 - MOST); b.setItem(KEY, JSON.stringify(Object.fromEntries([...m, [wk, id ?? '']]))); } catch { /* full, or not allowed */ }
}
/** Signing out: nothing of the account stays on this device. */
export function forgetOpen(): void { for (const f of [() => sessionStorage, () => localStorage]) try { f().removeItem(KEY); } catch { /* nothing was kept */ } }
