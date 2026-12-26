// Keeps the terminal's own SIM market on this device while it runs (0.66.0): the state at a close, and the days that are over. At most one write in ten seconds, however fast the
// market goes, and never while a session runs; a few days at a time, so that the screen does not notice.
import type { Device } from '../storage/Device';
import { dayEnds, packDay, type KeptDay, type KeptState } from '../sim/kept';
import type { SimSource } from './SimSource';

const SLICE = 6, breath = () => new Promise<void>(r => setTimeout(r, 0));
export class Keeper {
  private next: KeptState | null = null; private timer: ReturnType<typeof setTimeout> | null = null; private at: number; private busy = false; private off = false;
  /** Where the days end that this device has already. */ private ends: number[] = []; private last: number;
  /** from: the close from which the market went on. gap, first: ms between two writes, and before the first one. */
  constructor(private device: Pick<Device, 'keepMarket'>, readonly key: string, private src: SimSource, from: KeptState | null, private gap = 10_000, first = 1_500) {
    this.last = from?.step ?? 0; if (from) this.ends = dayEnds(src.mk.eng.candles, from.days); this.at = Date.now() + first - gap; src.onClose = () => this.mark();
  }
  /** A session has closed: this is the moment. */
  mark() { const k = this.off ? null : this.src.keepsake(); if (!k || k.step <= this.last) return; this.next = k; this.last = k.step; this.plan(); }
  private plan() { if (this.timer || this.busy || this.off || !this.next) return; this.timer = setTimeout(() => { this.timer = null; void this.write(); }, Math.max(0, this.at + this.gap - Date.now())); }
  private async write() {
    const k = this.next; if (!k || this.off) return; this.next = null; this.busy = true;
    try {
      // the last day that is there already once more: the opening of the day after it wrote its news into its last minute
      const c = this.src.mk.eng.candles, d0 = Math.max(0, this.ends.length - 1), ends = [...this.ends.slice(0, d0), ...dayEnds(c, k.days, d0 ? this.ends[d0 - 1] : 0)], days: KeptDay[] = [];
      for (let d = d0; d < ends.length; d++) { days.push(packDay(c, d ? ends[d - 1] : 0, ends[d])); if (days.length % SLICE === 0) { await breath(); if (this.off) return; } }
      await this.device.keepMarket(this.key, k, days); this.ends = ends;
    } catch { this.off = true; }      // no room, or storage taken away: this visit goes on without it
    finally { this.busy = false; this.at = Date.now(); this.plan(); }
  }
  stop() { this.off = true; if (this.timer) clearTimeout(this.timer); this.timer = null; this.src.onClose = null; }
}
