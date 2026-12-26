// Live sync between devices (0.14.0). Every few seconds this device asks the gatekeeper what changed since the last
// time, and takes the newer documents (drawings, patches, templates, settings, and the market for a following device).
// Needs the gatekeeper v2 ("changes"); with an older gatekeeper it switches itself off and everything works as before.
import type { Envelope } from './Store';
import type { Gateway, GatewayStore } from './Gateway';
import type { SyncStore } from './SyncStore';

export interface LiveChange { path: string; env: Envelope | null }
export type LiveStatus = 'starting' | 'on' | 'unsupported' | 'error';
interface ChangesAnswer { now: number; items: { path: string; t: number; json?: string; removed?: boolean }[]; reset?: boolean }

export class LiveSync {
  private since = -1;
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true; private run = 0;
  private wake: (() => void) | null = null;
  status: LiveStatus = 'starting';
  onChanges: (c: LiveChange[]) => void | Promise<void> = () => undefined;
  /** Between two screens (0.66.0: the market is being changed) nobody listens: what comes in that moment is kept for the next one. */
  private missed: LiveChange[] = [];
  listen(f: ((c: LiveChange[]) => void | Promise<void>) | null) { this.onChanges = f ?? (c => { this.missed.push(...c); }); if (f && this.missed.length) { const c = this.missed; this.missed = []; void f(c); } }
  /** The gatekeeper's list did not reach back far enough: everything was loaded again. */
  onReset: () => void | Promise<void> = () => undefined;
  onStatus: (s: LiveStatus) => void = () => undefined;
  /** This device's pass no longer works (signed out on another device or by the organizer, 0.20.0): stop and say so. */
  onSignedOut: () => void = () => undefined;
  /** overlapMs: ask a little further back each time, so a write that finished during the last question is not missed. */
  constructor(readonly gate: Gateway, readonly remote: GatewayStore, readonly store: SyncStore, readonly overlapMs = 5_000) {}

  private set(s: LiveStatus) { if (this.status !== s) { this.status = s; this.onStatus(s); } }

  /** One round: ask, take what is new and not this device's own, report it. */
  async poll(): Promise<void> {
    if (this.busy) return; this.busy = true;
    try {
      const first = this.since < 0;
      const r = await this.gate.call<ChangesAnswer>('changes', first ? { since: -1 } : { since: Math.max(0, this.since - this.overlapMs), seen: this.since }, 20_000);
      if (first) { this.since = r.now; this.set('on'); return; }
      const out: LiveChange[] = [];
      if (r.reset) {
        // The gatekeeper's short list does not reach back far enough: read everything again and pass on only what
        // differs from what this device knew (0.15.2). Nobody restarts: the device that runs the market keeps it.
        const before = new Map((await this.remote.list('')).map(p => [p, this.remote.jsonOf(p)] as const));
        await this.remote.load(); this.since = r.now;
        const paths = new Set([...before.keys(), ...(await this.remote.list(''))]);
        for (const path of paths) {
          const json = this.remote.jsonOf(path);
          if (json === (before.get(path) ?? null)) continue;
          const env = json == null ? null : JSON.parse(json) as Envelope;
          if (await this.store.acceptRemote(path, env)) out.push({ path, env });
        }
        this.set('on');
        if (out.length) await this.onChanges(out);
        await this.onReset();
        return;
      }
      this.since = r.now;
      for (const it of r.items || []) {
        let env: Envelope | null = null;
        if (!it.removed) { try { env = JSON.parse(it.json || '') as Envelope; } catch { continue; } }
        const known = this.remote.jsonOf(it.path);
        if (env ? known === it.json : known == null) continue;            // this device's own write, or already taken
        if (env && this.store.isEcho(it.path, env.savedAt)) continue;     // an earlier save of this device, and a later one is on its way (0.33.0: it saves every half second)
        this.remote.setRemote(it.path, env);
        if (await this.store.acceptRemote(it.path, env)) out.push({ path: it.path, env });
      }
      this.set('on');
      if (out.length) await this.onChanges(out);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'bad_request') { this.set('unsupported'); this.stop(); }     // gatekeeper v1: no live sync
      else if (code === 'signed_out') { this.set('error'); this.stop(); this.onSignedOut(); }
      else this.set('error');
    } finally { this.busy = false; }
  }

  /** Every 2.5 s while the page is visible, every 15 s when it is in the background. */
  start(visibleMs = 2_500, hiddenMs = 15_000) {
    if (!this.stopped) return; this.stopped = false; const my = ++this.run, over = () => this.stopped || this.run !== my;      // stopped and started again while an answer was on its way (0.66.0): the round of before ends there
    const loop = async () => {
      this.timer = null;                                             // set only while waiting: wake() never starts a second round next to a running one
      if (over()) return;
      await this.poll();
      if (over()) return;
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      this.timer = setTimeout(loop, hidden ? hiddenMs : visibleMs);
    };
    // back on the screen (a phone taken out of the pocket): ask at once, not up to 15 s later (0.27.1)
    if (typeof document !== 'undefined') {
      this.wake = () => { if (document.visibilityState === 'visible' && this.timer) { clearTimeout(this.timer); this.timer = null; void loop(); } };
      document.addEventListener('visibilitychange', this.wake);
    }
    void loop();
  }
  stop() {
    this.stopped = true; if (this.timer) clearTimeout(this.timer); this.timer = null;
    if (this.wake) { document.removeEventListener('visibilitychange', this.wake); this.wake = null; }
  }
}
