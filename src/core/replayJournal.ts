// The trades of every Bar Replay of one market, as one list for the journal (0.28.0). A replay is a saved document with its own
// account and drawings; its trades are numbered from 1 in each replay, so each gets one number of its own over all replays.
import type { ClosedTrade } from './data/SimSource';
import type { ReplayDoc } from './storage/schemas';
import { plannedStops } from './journal';

/** Reviews of replay trades: journal/replay/<market>/<number>. */
export const replayJournalPrefix = (wk: string) => `journal/replay/${wk}/`;
/** From the replay's start (real time) and the trade's number in it: the same on every device and after a reload. */
export const replayTradeId = (created: string, n: number) => (Date.parse(created) - 1_700_000_000_000) * 10_000 + n;

export interface ReplayTrade extends ClosedTrade { /** the replay it belongs to */ replay: string; /** its number there */ n: number }
export interface ReplayBook { trades: ReplayTrade[]; stops: Record<number, number>; /** Running numbers 1, 2, 3… in the order practised. */ no: Record<number, number> }

/** Newest first, like the paper account: the latest replay first, and in each replay its latest trade first. */
export function replayBook(docs: Pick<ReplayDoc, 'id' | 'created' | 'paper' | 'drawings'>[]): ReplayBook {
  const trades: ReplayTrade[] = [], stops: Record<number, number> = {}, no: Record<number, number> = {};
  for (const d of [...docs].sort((a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : 0))) {
    const closed = (d.paper as { closed?: ClosedTrade[] } | null)?.closed;
    if (!Array.isArray(closed) || !closed.length || !Number.isFinite(Date.parse(d.created))) continue;
    const mine = closed.map(t => ({ ...t, id: replayTradeId(d.created, t.id), n: t.id, replay: d.id }));
    trades.push(...mine); Object.assign(stops, plannedStops(mine, d.drawings || []));
  }
  trades.forEach((t, i) => { no[t.id] = trades.length - i; });
  return { trades, stops, no };
}
