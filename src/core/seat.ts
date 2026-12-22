// One tab of a browser runs the SIM market (0.33.1). Two tabs of the same browser are one device for Google Drive, so each of them believed that
// it runs the market, and each saved its own copy over the other's: a trade made in one tab could disappear a few seconds later. A Web Lock
// belongs to one tab, and it is free again in the moment that tab is closed or crashes.
type LockApi = { request(name: string, o: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }, f: (lock: unknown) => Promise<void> | void): Promise<unknown> };

export class Seat {
  private release: (() => void) | null = null;
  private wait: AbortController | null = null;
  /** Another tab took it over: stop the market here, save it, follow. */
  onLost: () => void = () => undefined;
  /** The other tab was closed: this one has it now. */
  onFree: () => void = () => undefined;
  constructor(readonly name: string, private locks: LockApi | null = typeof navigator !== 'undefined' && navigator.locks ? navigator.locks as unknown as LockApi : null) {}
  get mine() { return !this.locks || !!this.release; }

  private hold(o: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }): Promise<boolean> {
    const locks = this.locks!;
    return new Promise(resolve => {
      let let_go = () => undefined as void; const kept = new Promise<void>(r => { let_go = r; });
      locks.request(this.name, o, lock => { if (!lock) { resolve(false); return; } this.release = let_go; resolve(true); return kept; })
        .catch(() => { if (this.release === let_go) { this.release = null; this.onLost(); } resolve(false); });      // taken by another tab, or the wait was called off
    });
  }
  /** Takes the seat if it is free. */
  async ask(): Promise<boolean> { if (this.mine) return true; return this.hold({ ifAvailable: true }); }
  /** Tells (onFree) when the tab that has it is gone. */
  watch() {
    if (this.mine || this.wait) return; const w = this.wait = new AbortController();
    void this.hold({ signal: w.signal }).then(got => { if (this.wait === w) this.wait = null; if (got) this.onFree(); });
  }
  /** Takes it from the other tab. */
  async take(): Promise<void> { this.wait?.abort(); this.wait = null; if (!this.mine) await this.hold({ steal: true }); }
  leave() { this.wait?.abort(); this.wait = null; const r = this.release; this.release = null; r?.(); }
}
