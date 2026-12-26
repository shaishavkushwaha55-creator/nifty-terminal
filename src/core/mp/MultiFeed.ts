// Multiplayer (0.21.0): brings the shared market from the gatekeeper into this terminal. At the start it takes every
// finished minute so far; then it asks every 2.5 s for the steps that have happened since (each step is 3 seconds of
// market). The gatekeeper never sends a step from the future, so nobody can see a price before it happens.
import { GatewayError, type Gateway } from '../storage/Gateway';
import type { OrderResult } from '../data/DataSource';
import { DAY } from './tape';
import type { SimSource } from '../data/SimSource';
import type { TapeEngine } from './TapeEngine';
import type { MpClock } from './tape';

export interface MpPublic { id: string; name: string; start: string; price0: number; capital: number; lot: number; hseed: number; on: boolean; created: number }
export interface MpBoard { players: number; top: { name: string; equity: number }[]; me?: { rank: number; equity: number } | null }
/** This player's account as the gatekeeper keeps it (0.21.1); day numbers are the competition's (0 = the first day). */
export interface MpAcct { state: any; ver: number; lot: number; cash0: number; dev: string; n: number }
interface Day { k: number; date: string; prev: number; open: number; bars: number[][] }
interface BarsAnswer { mp: MpPublic | null; clock?: MpClock; days: Day[]; today: (Day & { from: number; steps: string }) | null; board?: MpBoard; acct?: MpAcct | null }
interface TickAnswer { clock?: MpClock; board?: MpBoard; k: number; from: number; open?: number; steps: string; acct?: MpAcct }

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The gatekeeper numbers days from the competition's first day; this market numbers them after its history. minutes: those of a full session. */
export function accountToLocal(state: any, live0: number, minutes = DAY): any {
  const s = JSON.parse(JSON.stringify(state || {}));
  const fix = (inst: any) => { if (inst && inst.type !== 'FUT' && typeof inst.exp === 'number') inst.exp += live0; return inst; };
  const pos: any = {};
  for (const k of Object.keys(s.pos || {})) {
    const p = s.pos[k]; fix(p.inst); if (typeof p.g0 === 'number') p.g0 += live0 * minutes;
    pos[p.inst.type === 'FUT' ? 'FUT' : `${p.inst.exp}|${p.inst.K}|${p.inst.type}`] = p;
  }
  s.pos = pos;
  for (const o of s.orders || []) fix(o.inst);
  for (const c of s.closed || []) fix(c.inst);
  return s;
}
export const instToServer = (inst: any, live0: number) => (inst.type === 'FUT' ? { type: 'FUT' } : { type: inst.type, K: inst.K, exp: inst.exp - live0 });

export type FeedStatus = 'loading' | 'on' | 'error' | 'stopped';

export class MultiFeed {
  readonly kind = 'tape' as const;
  status: FeedStatus = 'loading';
  clock: MpClock | null = null;
  board: MpBoard | null = null;
  acct: MpAcct | null = null;
  /** After new steps, a new clock or a new board. */
  onUpdate: () => void = () => undefined;
  /** The device was signed out. */
  onSignedOut: () => void = () => undefined;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true; private run = 0;
  private busy = false;

  constructor(private gate: Gateway, readonly eng: TapeEngine, readonly src: SimSource, readonly mp: MpPublic, readonly device = '') {
    src.setCapital(mp.capital);
    src.remote = {
      place: o => this.send('mpOrder', { o: { ...o, inst: instToServer(o.inst, src.mk.LIVE0) } }),
      cancel: id => this.send('mpCancel', { id }),
      exit: key => this.send('mpExit', { key: this.serverKey(key) })
    };
  }
  /** The same questions the newer competitions answer (ArenaFeed, 0.30.0). */
  get name() { return this.mp.name; }
  get dev() { return this.acct?.dev ?? null; }
  get open() { return this.status !== 'error' && this.clock?.status === 'open'; }
  get closedText() { return this.status === 'error' ? 'Reconnecting to the gatekeeper… Orders wait until it answers.' : `The Multiplayer market is closed. ${this.label().text.replace('CLOSED · ', '').replace(/^o/, 'O')} (IST).`; }
  /** A position's key in the gatekeeper's numbering. */
  private serverKey(key: string) { const [e, K, t] = key.split('|'); return t ? `${Number(e) - this.src.mk.LIVE0}|${K}|${t}` : key; }
  private applyAcct(a: MpAcct | null | undefined) {
    if (!a) return;
    this.acct = a;
    this.src.applyRemote(accountToLocal(a.state, this.src.mk.LIVE0), a.lot, a.cash0);
  }
  private async send(op: string, body: Record<string, unknown>): Promise<OrderResult> {
    try {
      const r = await this.gate.call<{ acct: MpAcct }>(op, { ...body, device: this.device });
      this.applyAcct(r.acct); this.onUpdate();
      return { ok: true, message: null };
    } catch (e) {
      if ((e as GatewayError).code === 'signed_out') { this.stop(); this.onSignedOut(); }
      return { ok: false, message: (e as Error).message };
    }
  }

  /** Everything up to now, at the start. */
  async load() {
    const r = await this.gate.call<BarsAnswer>('mpBars');
    if (!r.mp || !r.mp.on || r.mp.id !== this.mp.id) throw new Error('The Multiplayer market is not running.');
    for (const d of r.days) this.eng.addBars(d.k, d.bars);
    if (r.today) { this.eng.addBars(r.today.k, r.today.bars); this.eng.addSteps(r.today.k, r.today.from, r.today.open, r.today.steps); }
    this.src.advance(this.eng.waiting);
    this.clock = r.clock ?? null; this.board = r.board ?? null; this.status = 'on';
    this.applyAcct(r.acct);
  }

  /** One round: the steps since the last one. */
  async poll() {
    if (this.busy) return;
    this.busy = true;
    try {
      const n = this.eng.next;
      const r = await this.gate.call<TickAnswer>('mpTick', { k: n.day, step: n.step, ver: this.acct ? this.acct.ver : -1 }, 20_000);
      if (r.steps) { this.eng.addSteps(r.k, r.from, r.open ?? 0, r.steps); this.src.advance(this.eng.waiting); }
      if (r.acct) this.applyAcct(r.acct);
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
    if (!this.stopped) return; this.stopped = false; const my = ++this.run, over = () => this.stopped || this.run !== my;
    const loop = async () => {
      if (over()) return;
      await this.poll();
      if (over()) return;
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const closed = this.clock && this.clock.status !== 'open';
      this.timer = setTimeout(loop, hidden ? hiddenMs : closed ? Math.max(visibleMs, Math.min(30_000, this.clock!.toOpenMs ?? 30_000)) : visibleMs);
    };
    void loop();
  }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.timer = null; if (this.status !== 'error') this.status = 'stopped'; }

  /** A one-line state for the chart toolbar. */
  label(): { state: 'live' | 'closed' | 'wait'; text: string; extra?: string } {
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
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' });
};
