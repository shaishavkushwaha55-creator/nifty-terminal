// Sync layer (Release 2): this device keeps a fast local copy; Google Drive is the shared source of truth.
// Reads take whichever copy was saved later. Writes go to the device at once and to Google Drive within
// 5 seconds (Google allows a user about 60 writes a minute, so every second is not possible), and at once on
// Pause, on a Market Lab change and when the page closes. Nothing ever has to be saved by hand.
// "One device at a time": a small lock document says which device is running the market.
import type { Envelope, Store } from './Store';

/** The shared copy in Google Drive: through Claude's Sheets connector (SheetStore) or the gatekeeper (GatewayStore). */
export interface RemoteStore extends Store { load(): Promise<void> }

export type SyncState = { kind: 'off' } | { kind: 'ok'; at: Date | null } | { kind: 'saving' } | { kind: 'error'; message: string };
export interface Lock { deviceId: string; label: string; at: string }
export const LOCK_PATH = 'sync/lock';
export const LOCK_STALE_MS = 3 * 60_000;      // a device silent this long has let go of the market

const newer = (a: Envelope | null, b: Envelope | null) => (!a ? b : !b ? a : (a.savedAt > b.savedAt ? a : b));   // a tie: Drive's copy (no needless re-send)

export class SyncStore implements Store {
  readonly kind = 'drive' as const;
  private dirty = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flushing: Promise<void> | null = null;
  onState: (s: SyncState) => void = () => undefined;
  /** Another device took the market over: this device must stop changing it. */
  onLost: (lock: Lock | null) => void = () => undefined;
  /** The gatekeeper no longer knows this device (signed out elsewhere). */
  onSignedOut: () => void = () => undefined;

  constructor(readonly local: Store, readonly remote: RemoteStore) {}

  async get<T>(path: string): Promise<Envelope<T> | null> {
    const [l, r] = await Promise.all([this.local.get<T>(path), this.remote.get<T>(path)]);
    const best = newer(l as Envelope | null, r as Envelope | null) as Envelope<T> | null;
    if (best && best === r && best !== l) await this.local.put(path, best);   // Drive was newer: refresh this device
    if (best && best === l && l !== r && l) this.dirty.add(path);              // this device was newer: send it up
    return best;
  }
  async put<T>(path: string, env: Envelope<T>) {
    await this.local.put(path, env);
    this.dirty.add(path);
    this.schedule(this.flushDelay);
  }
  /** How long a change waits before it goes to Drive (several changes close together go in one round). */
  flushDelay = 1_500;
  /** A copy from another device (live sync, 0.14.0). The later save wins: if this device has an unsent change that was
   *  saved after the other device's copy, it is kept (and sent); otherwise the other device's copy replaces it. */
  async acceptRemote(path: string, env: Envelope | null): Promise<boolean> {
    if (this.dirty.has(path)) {
      const mine = await this.local.get(path);
      if (mine && (!env || mine.savedAt >= env.savedAt)) return false;
      this.dirty.delete(path);
    }
    if (env) await this.local.put(path, env); else await this.local.remove(path);
    return true;
  }
  async list(prefix: string) {
    const [a, b] = await Promise.all([this.local.list(prefix), this.remote.list(prefix)]);
    return [...new Set([...a, ...b])].sort();
  }
  async remove(path: string) { await Promise.all([this.local.remove(path), this.remote.remove(path)]); this.dirty.delete(path); }

  private schedule(ms: number) {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, ms);
  }
  get pending() { return this.dirty.size; }

  /** Send every changed document to Drive now. */
  async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (!this.dirty.size) return;
    this.flushing = (async () => {
      this.onState({ kind: 'saving' });
      try {
        for (const path of [...this.dirty]) {
          const env = await this.local.get(path);
          this.dirty.delete(path);
          try { if (env) await this.remote.put(path, env); }
          catch (e) { this.dirty.add(path); throw e; }     // keep it for the next try
        }
        this.onState({ kind: 'ok', at: new Date() });
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === 'not_holder') {               // the market moved to another device: drop our copy, never fight
          for (const p of [...this.dirty]) if (p.startsWith('sim/')) this.dirty.delete(p);
          this.onState({ kind: 'ok', at: null });
          this.onLost(((e as { extra?: { lock?: Lock } }).extra?.lock) ?? null);
        } else if (code === 'signed_out') {
          this.onState({ kind: 'error', message: errText(e) });
          this.onSignedOut();
        } else {
          this.onState({ kind: 'error', message: errText(e) });
          this.schedule(15_000);                   // try again soon (also after Google's "too many requests")
        }
      } finally { this.flushing = null; }
    })();
    return this.flushing;
  }

  // ----- device lock -----
  async readLock(fresh = true): Promise<Lock | null> {
    if (fresh) await this.remote.load();
    const env = await this.remote.get<Lock>(LOCK_PATH);
    return env ? env.data : null;
  }
  async claim(lock: Lock) {
    await this.remote.put(LOCK_PATH, { schema: 'lock', version: 1, savedAt: lock.at, app: '', data: lock });
  }
}

export function errText(e: unknown): string {
  const o = e as { code?: string; message?: string };
  if (o && o.code === 'consent_required') return 'Waiting for your permission to use Google Sheets.';
  if (o && (o.code === 'server_not_connected' || o.code === 'server_not_found')) return 'Google Sheets is not connected in Claude.';
  if (o && o.code === 'rate_limited') return 'Google is busy; trying again in a few seconds.';
  return (o && (o.message || o.code)) || String(e);
}
