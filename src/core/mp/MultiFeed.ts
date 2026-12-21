// Multiplayer (0.21.0): brings the shared market from the gatekeeper into this terminal. At the start it takes every
// finished minute so far; then it asks every 2.5 s for the steps that have happened since (each step is 3 seconds of
// market). The gatekeeper never sends a step from the future, so nobody can see a price before it happens.
import type { Gateway } from '../storage/Gateway';
import type { SimSource } from '../data/SimSource';
import type { TapeEngine } from './TapeEngine';
import type { MpClock } from './tape';

export interface MpPublic { id: string; name: string; start: string; price0: number; capital: number; lot: number; hseed: number; on: boolean; created: number }
export interface MpBoard { players: number; top: { name: string; equity: number }[]; me?: { rank: number; equity: number } | null }
interface Day { k: number; date: string; prev: number; open: number; bars: number[][] }
interface BarsAnswer { mp: MpPublic | null; clock?: MpClock; days: Day[]; today: (Day & { from: number; steps: string }) | null; board?: MpBoard }
interface TickAnswer { clock?: MpClock; board?: MpBoard; k: number; from: number; open?: number; steps: string }

export type FeedStatus = 'loading' | 'on' | 'error' | 'stopped';

export class MultiFeed {
  status: FeedStatus = 'loading';
  clock: MpClock | null = null;
  board: MpBoard | null = null;
  /** After new steps, a new clock or a new board. */
  onUpdate: () => void = () => undefined;
  /** The device was signed out. */
  onSignedOut: () => void = () => undefined;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private busy = false;

  constructor(private gate: Gateway, readonly eng: TapeEngine, readonly src: SimSource, readonly mp: MpPublic) {}

  /** Everything up to now, at the start. */
  async load() {
    const r = await this.gate.call<BarsAnswer>('mpBars');
    if (!r.mp || !r.mp.on || r.mp.id !== this.mp.id) throw new Error('The Multiplayer market is not running.');
    for (const d of r.days) this.eng.addBars(d.k, d.bars);
    if (r.today) { this.eng.addBars(r.today.k, r.today.bars); this.eng.addSteps(r.today.k, r.today.from, r.today.open, r.today.steps); }
    this.src.advance(this.eng.waiting);
    this.clock = r.clock ?? null; this.board = r.board ?? null; this.status = 'on';
  }

  /** One round: the steps since the last one. */
  async poll() {
    if (this.busy) return;
    this.busy = true;
    try {
      const n = this.eng.next;
      const r = await this.gate.call<TickAnswer>('mpTick', { k: n.day, step: n.step });
      if (r.steps) { this.eng.addSteps(r.k, r.from, r.open ?? 0, r.steps); this.src.advance(this.eng.waiting); }
      if (r.clock) this.clock = r.clock;
      if (r.board) this.board = r.board;
      this.status = 'on';
      this.onUpdate();
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'signed_out') { this.stop(); this.onSignedOut(); return; }
      this.status = 'error'; this.onUpdate();
    } finally { this.busy = false; }
  }

  /** Every 2.5 s while the page is visible (the market moves one step every 3 s), every 15 s in the background. */
  start(visibleMs = 2_500, hiddenMs = 15_000) {
    if (!this.stopped) return; this.stopped = false;
    const loop = async () => {
      if (this.stopped) return;
      await this.poll();
      if (this.stopped) return;
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const closed = this.clock && this.clock.status !== 'open';
      this.timer = setTimeout(loop, hidden ? hiddenMs : closed ? Math.max(visibleMs, Math.min(30_000, this.clock!.toOpenMs ?? 30_000)) : visibleMs);
    };
    void loop();
  }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.timer = null; if (this.status !== 'error') this.status = 'stopped'; }

  /** A one-line state for the chart toolbar. */
  label(): { state: 'live' | 'closed' | 'wait'; text: string } {
    const c = this.clock;
    if (!c) return { state: 'wait', text: 'Connecting…' };
    if (c.status === 'open') return { state: 'live', text: 'LIVE' };
    if (c.status === 'not_started') return { state: 'closed', text: 'Starts ' + day(c.next) + ' 09:15' };
    return { state: 'closed', text: 'CLOSED · opens ' + day(c.next) + ' 09:15' };
  }
}

const day = (key: string | null) => {
  if (!key) return '';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', day: '2-digit', month: 'short' });
};
