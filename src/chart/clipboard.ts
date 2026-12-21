// Copy, paste and clone drawings (0.23.0), like TradingView: Ctrl+C / Ctrl+V on the chart, or Clone in the menu.
// A copy keeps the look, levels, text and timeframes, and sits a few candles to the right so it can be seen at once.
// A copied Long/Short patch is a new, planned patch (its own P#), not linked to any trade.
import { newId, type Drawing, type Folder } from './drawings';
import type { TF } from './Chart';
import { nextPid } from '../core/patch';

/** Ten candles of the timeframe the copy is made on, in market minutes (a session is 375 minutes). */
export function pasteShift(tf: TF, day = 375): number {
  if (typeof tf === 'number') return 10 * tf;
  return (tf === 'D' ? 10 : tf === 'W' ? 50 : 210) * day;
}

export interface CloneOpts {
  /** The copy goes to the top level when its folder is hidden or locked (or gone), so it can be seen and moved. */
  folders?: Record<string, Folder>;
  /** The timeframe it is pasted on: the copy always shows there. */
  tf?: TF;
}
export function cloneDrawings(src: Drawing[], shift: number, existingPids: (string | undefined)[], now = new Date().toISOString(), o: CloneOpts = {}): Drawing[] {
  const pids = [...existingPids];
  return src.map(d => {
    const c: Drawing = JSON.parse(JSON.stringify(d));
    c.id = newId();
    c.pts = c.pts.map(a => ({ g: a.g + shift, p: a.p }));
    c.created = c.updated = now;
    c.hidden = false; c.locked = false;
    if (c.name) c.name = c.name + ' (copy)';
    if (o.folders && c.folder) { const f = o.folders[c.folder]; if (!f || f.hidden || f.locked) c.folder = null; }
    if (o.tf != null && c.tfs && !c.tfs.includes(o.tf)) c.tfs = [...c.tfs, o.tf];
    if (c.patch) {
      const pid = nextPid(pids); pids.push(pid);
      c.patch = { ...c.patch, pid, inTrade: false };
      delete c.patch.pos; delete c.patch.pending; delete c.patch.closed;
    }
    return c;
  });
}

/** Typed timeframe (TradingView's "type an interval"): "1", "5", "15", "60" or "1h", "240" or "4h", "D", "W", "M". */
export function parseInterval(text: string): TF | null {
  const t = text.trim().toUpperCase();
  const map: Record<string, TF> = { '1': 1, '5': 5, '15': 15, '60': 60, '1H': 60, 'H': 60, '240': 240, '4H': 240, 'D': 'D', '1D': 'D', 'W': 'W', '1W': 'W', 'M': 'M', '1M': 'M' };
  return map[t] ?? null;
}
