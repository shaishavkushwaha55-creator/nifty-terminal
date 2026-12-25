// Alerts on lines (0.32.0): a horizontal line or ray, a trend line, a ray, an extended line or the edges of a zone with its bell on rings
// when NIFTY touches it. The same rules as the patch alerts: a line seen for the first time, moved, or lying on the price is only noted;
// after it rang, price must first move away from it before it can ring again; every minute since the last check is read. In the minute in which a line is drawn its candle is older than the line,
// so there the price itself is watched, from one look to the next (0.64.0): before, a line that was passed within its first minute stayed silent.
import type { Drawing } from '../chart/drawings';
import type { Bar1 } from './alerts';

export const canAlert = (k: Drawing['kind']) => k === 'hline' || k === 'hray' || k === 'trend' || k === 'ray' || k === 'xline' || k === 'rect';
/** The price levels of a line at a minute; none where the line is not. */
export function levelsAt(d: Pick<Drawing, 'kind' | 'pts' | 'extend' | 'extendLeft' | 'extendRight'>, g: number): number[] {
  const [a, b] = d.pts; if (!a) return [];
  if (d.kind === 'hline') return [a.p];
  if (d.kind === 'hray') return g >= a.g ? [a.p] : [];
  if (!b) return [];
  if (d.kind === 'rect') { const g0 = Math.min(a.g, b.g), g1 = Math.max(a.g, b.g); return g >= g0 && (d.extend || g <= g1) ? [a.p, b.p] : []; }
  if (a.g === b.g) return [];
  const t = (g - a.g) / (b.g - a.g), left = d.kind === 'xline' || (d.kind === 'trend' && !!d.extendLeft), right = d.kind === 'xline' || d.kind === 'ray' || (d.kind === 'trend' && !!d.extendRight);
  return (t < 0 && !left) || (t > 1 && !right) ? [] : [a.p + (b.p - a.p) * t];
}
export const AWAY = 5;
export interface LineEvent { id: string; g: number; level: number; edge: number }
interface S { sig: string; armed: boolean[]; nextG: number; /** the first minute that belongs to the line alone, and the price at the last look before it */ first: number; was: number | null }
export class LineAlerts {
  private st = new Map<string, S>(); private lastNow: number | null = null;
  reset() { this.st.clear(); this.lastNow = null; }
  check(list: Drawing[], bars: Bar1[], n: number, now: number, spot: number): LineEvent[] {
    if (this.lastNow != null && now < this.lastNow) this.st.clear();                     // time went backwards: another market
    this.lastNow = now; const out: LineEvent[] = [], seen = new Set<string>();
    for (const d of list) {
      if (!d.alert || !canAlert(d.kind)) continue; seen.add(d.id);
      const sig = JSON.stringify([d.pts, d.extend, d.extendLeft, d.extendRight]); let s = this.st.get(d.id);
      if (!s || s.sig !== sig) { s = { sig, armed: levelsAt(d, now).map(l => Math.abs(l - spot) > 0.5), nextG: now + 1, first: now + 1, was: spot }; this.st.set(d.id, s); continue; }   // the rest of this minute's range is older than the line
      const st = s, look = (g: number, lo: number, hi: number) => levelsAt(d, g).forEach((l, k) => {
        if (st.armed[k] == null) st.armed[k] = true;
        if (lo <= l && l <= hi) { if (st.armed[k]) { st.armed[k] = false; out.push({ id: d.id, g, level: Math.round(l * 100) / 100, edge: k }); } }
        else if (Math.min(Math.abs(lo - l), Math.abs(hi - l)) >= AWAY) st.armed[k] = true;
      });
      if (st.was != null && now < st.first) { look(now, Math.min(st.was, spot), Math.max(st.was, spot)); st.was = spot; continue; }
      let i = n - 1; while (i > 0 && bars[i - 1].g >= s.nextG) i--;
      for (; i < n; i++) {
        const b = bars[i]; if (b.g < s.nextG) continue;
        if (st.was != null) { look(b.g, Math.min(b.l, st.was), Math.max(b.h, st.was)); st.was = null; } else look(b.g, b.l, b.h);      // what happened between the last look and this minute counts too
      }
      s.nextG = Math.max(s.nextG, n ? bars[n - 1].g : s.nextG);                            // the last minute is still being made: look at it again
    }
    for (const id of [...this.st.keys()]) if (!seen.has(id)) this.st.delete(id);
    return out;
  }
}
