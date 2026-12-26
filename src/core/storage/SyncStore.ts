// Sync layer (Release 2): Google Drive is the shared source of truth. Reads take whichever copy was saved later.
//
// Writes (0.33.0) go to two places. On this device at once: what has not reached Drive yet is kept in the browser's database (Outbox), so a
// closed browser, a power cut or a lost connection costs at most half a second. To Drive right after: everything that changed goes in one
// request, one request after another, as fast as Google answers (one to two seconds). Nothing ever has to be saved by hand.
// Through Claude's Sheets connector (about 60 writes a minute) several changes close together still wait 1.5 s for each other.
// "One device at a time": a small lock document says which device is running the market.
import type { Outbox, OutItem } from './Outbox';
import type { Envelope, Store } from './Store';
import { merge3 } from './merge';

/** The shared copy in Google Drive: through Claude's Sheets connector (SheetStore) or the gatekeeper (GatewayStore). */
export interface RemoteStore extends Store {
  load(): Promise<void>;
  /** Many documents in one request (the gatekeeper). Without it they go one by one. */
  putMany?(docs: { path: string; env: Envelope }[]): Promise<void>;
  removeMany?(paths: string[]): Promise<void>;
  /** Forgets this device's copy of a document without telling Drive (it was removed here; Drive hears it with the next round). */
  forget?(path: string): void;
  /** What is known of Drive, without asking or waiting (0.66.0). */
  names?(): string[]; peek?(path: string): Envelope | null;
}

export type SyncState = { kind: 'off' } | { kind: 'ok'; at: Date | null } | { kind: 'saving' } | { kind: 'error'; message: string };
export interface Lock { deviceId: string; label: string; at: string }
export const LOCK_PATH = 'sync/lock';
export const LOCK_STALE_MS = 3 * 60_000;      // a device silent this long has let go of the market

const newer = (a: Envelope | null, b: Envelope | null) => (!a ? b : !b ? a : (a.savedAt > b.savedAt ? a : b));   // a tie: Drive's copy (no needless re-send)
const isMarket = (p: string) => p.startsWith('sim/'), wait = (n: number) => Math.min(15_000, 1_000 * 2 ** n);       // after the n-th try that failed: 2, 4, 8, 15 s
const codeOf = (e: unknown) => (e as { code?: string } | null)?.code ?? '';
/** The gatekeeper read the document and will not take it, today or in a minute: the others must not wait behind it. */
const refusal = (e: unknown) => ['too_large', 'too_many_docs', 'bad_request'].includes(codeOf(e));
/** One request: at most this many documents and characters. */
const ROUND_DOCS = 40, ROUND_CHARS = 400_000;
interface Out { path: string; env: Envelope; n: number }
/** Documents with many separate things in them: when two devices changed different ones, both changes stay (merge.ts). */
const mixed = (p: string) => p === 'settings/main' || p === 'drawings/presets' || p.endsWith('/folders');
export interface Arrival { /** what is different from what the first screen showed */ changed: { path: string; env: Envelope | null }[]; /** changes of the last visit that had not reached Drive and go up now */ late: number }

export class SyncStore implements Store {
  readonly kind = 'drive' as const;
  /** Changed here, and not sent yet; and what is on its way in this moment. */
  private dirty = new Set<string>(); private sending = new Map<string, Envelope>();
  /** Removed here (and when), and Drive does not know it yet. away: every removal of this visit, so that an older copy still arriving cannot bring the document back. */
  private gone = new Map<string, string>(); private away = new Map<string, string>();
  private refused = new Map<string, string>();
  /** The times of this device's own saves that went to Drive: live sync brings them back a moment later. */
  private own = new Map<string, string[]>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private due = 0; private notBefore = 0; private fails = 0;
  private flushing: Promise<void> | null = null;
  private closing = false; private over: '' | 'retired' | 'stopped' = '';
  /** The screen began with what this device kept, and Drive has not answered yet (0.66.0): nothing is sent, and nothing that is read here is known to be the latest. */
  early: Promise<void> | null = null; /** removed here the last time, and Drive does not know it yet */ private hidden = new Set<string>(); /** what he saw before he changed it */ private bases = new Map<string, Envelope>();
  private off: () => void = () => undefined;
  onState: (s: SyncState) => void = () => undefined;
  /** Another device took the market over: this device must stop changing it. */
  onLost: (lock: Lock | null) => void = () => undefined;
  /** The gatekeeper no longer knows this device (signed out elsewhere). */
  onSignedOut: () => void = () => undefined;
  /** Whoever saves a moment after a change (a drawing, a review, the settings, a replay) saves it now when it is called: gather, when the page is left and before signing out. */
  readonly before = new Set<() => unknown>();
  async gather() { await Promise.all([...this.before].map(f => f())); }
  /** When this device last wrote something down, and since when something is waiting for Drive (null: nothing is). */
  keptAt: number | null = null; since: number | null = null;
  /** False when this browser refuses to keep anything: then only Drive has the data, as before 0.33.0. */
  keeps: boolean;
  /** How long a change waits before it goes to Drive (several changes close together go in one round). */
  flushDelay: number;

  constructor(readonly local: Store, readonly remote: RemoteStore, readonly box: Outbox | null = null) {
    this.keeps = !!box; this.flushDelay = remote.putMany ? 100 : 1_500;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const bye = () => { this.closing = true; this.lastWords(); }, online = () => { this.notBefore = 0; this.fails = 0; if (!this.over) void this.flush(); };
    const back = () => { if (!this.closing) return; this.closing = false; this.box?.last([]); void this.rewrite(); };       // the page was put away and taken out again
    window.addEventListener('pagehide', bye); window.addEventListener('pageshow', back); window.addEventListener('online', online);
    this.off = () => { window.removeEventListener('pagehide', bye); window.removeEventListener('pageshow', back); window.removeEventListener('online', online); };
  }
  /** Another market is opened on this device: what is not sent yet is on the device, and the next store sends it (restore). */
  retire() { if (this.over) return; if (!this.keeps) { void this.settle(); return; } this.over = 'retired'; this.off(); if (this.timer) clearTimeout(this.timer); this.timer = null; }
  /** Signed out: nothing more is written, here or in Drive. */
  stop() { this.retire(); this.over = 'stopped'; this.off(); if (this.timer) clearTimeout(this.timer); this.timer = null; }

  /** At opening, after Drive was read: what this device had not sent the last time. A later copy in Drive wins. device: this one; while another
   *  one runs the market, the market's documents stay where they are. Gives the documents that go up now. */
  async restore(device = ''): Promise<string[]> {
    if (!this.box) return [];
    let items: OutItem[]; try { items = await this.box.all(); } catch { return []; }
    const lock = (await this.remote.get<Lock>(LOCK_PATH))?.data ?? null, theirs = !!lock && lock.deviceId !== device && Date.now() - Date.parse(lock.at) < LOCK_STALE_MS;
    const up: string[] = [];
    for (let x of items) {
      const r = await this.remote.get(x.path), l = this.dirty.has(x.path) ? await this.local.get(x.path) : null;
      if (l && l.savedAt > x.at) continue;                                                       // changed again since, and this browser could not write it down: it goes up from the memory
      if (x.base) { this.bases.delete(x.path); x = x.env && r && r.savedAt > x.base.savedAt ? this.join(x.path, x.env, x.base, r) : { path: x.path, env: x.env, at: x.at }; }      // changed before Drive had answered: what another device had changed there stays too (0.66.0)
      if ((r && r.savedAt >= x.at) || (!r && !x.env)) { void this.box.done(x.path, x.at).catch(() => undefined); continue; }
      await this.box.put(x).catch(() => undefined);                                             // also what was only written at closing time
      if (theirs && isMarket(x.path)) continue;
      if (x.env) await this.local.put(x.path, x.env); else { this.gone.set(x.path, x.at); this.away.set(x.path, x.at); this.remote.forget?.(x.path); }
      if (x.soft) continue;                                                                      // where the market was: it goes up with the next save
      if (x.env) this.dirty.add(x.path); up.push(x.path);
    }
    this.box.last([]);
    if (up.length) { this.since = Date.now(); this.schedule(1_000); }                            // after the first question of the opening terminal: who runs the market
    return up;
  }

  // ----- the first seconds (0.66.0) -----
  /** The terminal opens with this device's copy of what Drive had, and what this device had not sent the last time. until: resolved when Drive has answered (arrived). */
  async begin(until: Promise<void>) {
    this.early = until; for (const x of (await this.box?.all().catch(() => [])) ?? []) { const r = this.remote.peek?.(x.path); if (r && r.savedAt >= x.at) continue; if (x.env) { await this.local.put(x.path, x.env); if (x.base) this.bases.set(x.path, x.base); } else this.hidden.add(x.path); }
  }
  /** Two changes of a document with many separate things in it: both stay; of the same thing, the later one. */
  private join(path: string, mine: Envelope, base: Envelope, r: Envelope): OutItem {
    const env: Envelope = { ...mine, savedAt: new Date(Math.max(Date.now(), Date.parse(r.savedAt) + 1)).toISOString(), data: mine.savedAt > r.savedAt ? merge3(base.data, mine.data, r.data) : merge3(base.data, r.data, mine.data) }; return { path, env, at: env.savedAt };
  }
  /** What the screens see of a document now. */
  private async seen(path: string): Promise<Envelope | null> { return this.gone.has(path) || this.hidden.has(path) ? null : newer(await this.local.get(path), this.remote.peek?.(path) ?? null); }
  /** Drive has answered. put: puts its documents in place. back: what this device had not sent goes on from there (restore). Whatever is different now from what was shown is given back, for the screen.
   *  What he changed in these seconds stays: in the settings, the templates and the folders beside what another device had changed there. */
  async arrived(held: (path: string) => boolean, put: () => void, back: () => Promise<number>): Promise<Arrival> {
    const all = async () => { const m = new Map<string, Envelope | null>(); for (const p of new Set([...await this.local.list(''), ...(this.remote.names?.() ?? []), ...this.hidden])) if (held(p)) m.set(p, await this.seen(p)); return m; };
    const before = await all(); put(); this.hidden.clear(); for (const p of await this.local.list('')) if (!this.dirty.has(p)) await this.local.remove(p); const late = await back();
    for (const [p, base] of [...this.bases]) { const mine = this.dirty.has(p) ? await this.local.get(p) : null, r = this.remote.peek?.(p); if (mine && r && r.savedAt > base.savedAt) await this.put(p, this.join(p, mine, base, r).env!); }      // a browser that keeps nothing: restore did not know them
    this.bases.clear(); this.early = null; const now = await all(), changed: Arrival['changed'] = []; for (const p of new Set([...before.keys(), ...now.keys()])) { const env = now.get(p) ?? null; if (JSON.stringify(before.get(p) ?? null) !== JSON.stringify(env)) changed.push({ path: p, env }); }
    if (this.pending) this.schedule(0); return { changed, late };
  }

  async get<T>(path: string): Promise<Envelope<T> | null> {
    if (this.gone.has(path) || this.hidden.has(path)) return null;
    const [l, r] = await Promise.all([this.local.get<T>(path), this.remote.get<T>(path)]);
    const best = newer(l as Envelope | null, r as Envelope | null) as Envelope<T> | null;
    if (best && best === r && best !== l) await this.local.put(path, best);   // Drive was newer: refresh this device
    if (best && best === l && l !== r && l && !this.early) this.dirty.add(path);              // this device was newer: send it up
    return best;
  }
  async put<T>(path: string, env: Envelope<T>) {
    if (this.early && mixed(path) && !this.bases.has(path)) { const was = await this.seen(path); if (was) this.bases.set(path, was); } this.hidden.delete(path);
    await this.local.put(path, env);
    this.gone.delete(path); this.away.delete(path); this.refused.delete(path); this.dirty.add(path); this.since ??= Date.now();
    this.write({ path, env: env as Envelope, at: env.savedAt, ...this.based(path) });
    this.schedule(this.flushDelay);
  }
  /** Only on this device, for what changes all the time (where the running market is, twice a second): Drive gets it with the next put. */
  async keep<T>(path: string, env: Envelope<T>) {
    if (!this.keeps || this.gone.has(path)) return;
    const soft = !this.dirty.has(path) && !this.sending.has(path);                               // a real change of the same document may still be waiting
    await this.local.put(path, env); this.write({ path, env: env as Envelope, at: env.savedAt, ...(soft ? { soft } : {}) });
  }
  private write(x: OutItem) {
    if (!this.box || !this.keeps || this.over === 'stopped') return;
    this.box.put(x).then(() => { this.keptAt = Date.now(); }, () => { this.keeps = false; });       // storage full or taken away: Drive alone, as before
    if (this.closing) this.lastWords();
  }
  private based(path: string) { const base = this.early ? this.bases.get(path) : undefined; return base ? { base } : {}; }
  private async rewrite() { for (const x of await this.unsent()) this.write(x); }
  private async unsent(): Promise<OutItem[]> {
    const out: OutItem[] = [...this.gone].map(([path, at]) => ({ path, env: null, at }));
    for (const p of new Set([...this.dirty, ...this.sending.keys(), ...this.refused.keys()])) { const env = await this.local.get(p); if (env) out.push({ path: p, env, at: env.savedAt, ...this.based(p) }); }
    return out;
  }
  /** The page is closing: everything that Drive has not confirmed, written before the browser goes on. */
  private lastWords() { const box = this.box; if (box && this.keeps && this.over !== 'stopped') void this.unsent().then(l => { if (l.length) box.last(l); }); }

  /** A copy from another device (live sync, 0.14.0). What waits here and was saved later is kept (and sent); what is on its way in this moment
   *  is kept too, because it will be the last one in Drive. Otherwise the other device's copy replaces it. Clocks of two devices are never
   *  compared for anything else: one that is a minute fast must not make this device deaf. */
  async acceptRemote(path: string, env: Envelope | null): Promise<boolean> {
    if ((env && this.isEcho(path, env.savedAt)) || this.sending.has(path)) return false;
    const mine = this.dirty.has(path) ? await this.local.get(path) : null;
    if (mine && (!env || mine.savedAt >= env.savedAt)) return false;
    this.dirty.delete(path); this.gone.delete(path); this.refused.delete(path);
    if (env) await this.local.put(path, env); else await this.local.remove(path);
    if (this.box) void this.box.done(path, env ? env.savedAt : new Date().toISOString()).catch(() => undefined);
    return true;
  }
  /** This device saved that copy itself, or removed the document after it: no news. */
  isEcho(path: string, savedAt: string): boolean { const at = this.away.get(path); return (at != null && at >= savedAt) || !!this.own.get(path)?.includes(savedAt); }
  async list(prefix: string) {
    const [a, b] = await Promise.all([this.local.list(prefix), this.remote.list(prefix)]);
    return [...new Set([...a, ...b])].filter(p => !this.gone.has(p) && !this.hidden.has(p)).sort();
  }
  async remove(path: string) {
    const at = new Date().toISOString(); await this.local.remove(path);
    this.dirty.delete(path); this.refused.delete(path); this.gone.set(path, at); this.away.set(path, at); this.remote.forget?.(path); this.since ??= Date.now();
    this.write({ path, env: null, at }); this.schedule(this.flushDelay);
  }
  /** The market went to another device: what this one still had to say about it no longer counts. */
  forgetMarket() { for (const p of [...this.dirty]) if (isMarket(p)) this.dirty.delete(p); if (this.box) void this.box.clear('sim/').catch(() => undefined); }

  private schedule(ms: number) {
    if (this.over) return;
    const at = Math.max(Date.now() + ms, this.notBefore); if (this.timer && this.due <= at) return;
    if (this.timer) clearTimeout(this.timer);
    this.due = at; this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, Math.max(0, at - Date.now()));
  }
  /** Changes and removals that Drive does not have yet. */
  get pending() { return this.dirty.size + this.gone.size; }
  /** The same with what is on its way or was refused: what would be lost if this device forgot it now. */
  get unsaved() { return new Set([...this.dirty, ...this.gone.keys(), ...this.sending.keys(), ...this.refused.keys()]).size; }

  /** Everything to Drive now, before this device forgets it (signing out). Gives how many changes did not get there. */
  async settle(ms = 10_000): Promise<number> {
    if (!this.over) await this.gather();
    const end = Date.now() + ms, n = this.fails; if (this.early) await Promise.race([this.early, new Promise(r => setTimeout(r, ms))]); if (this.early) return this.unsaved;
    while (!this.over && (this.pending || this.flushing) && Date.now() < end && this.fails === n) await Promise.race([this.flush(), new Promise(r => setTimeout(r, end - Date.now()))]);
    return this.unsaved;
  }

  /** Send every changed document to Drive now. */
  async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (!this.pending || this.over || this.early) return;      // Drive has not answered yet: what it has could be later than what is here
    this.flushing = (async () => {
      const began = Date.now(); let again = false; this.onState({ kind: 'saving' });
      try {
        await this.sendRemovals();
        await this.sendDocs();
        this.fails = 0; this.notBefore = 0; again = this.pending > 0; this.since = again ? began : null;      // changed while Google was answering: the next round follows at once
        const no = [...this.refused.values()][0];
        this.onState(no ? { kind: 'error', message: no } : { kind: 'ok', at: new Date() });
      } catch (e) {
        if (codeOf(e) === 'not_holder') {               // the market moved to another device: drop our copy, never fight
          this.forgetMarket(); again = this.pending > 0; if (!again) this.since = null;
          this.onState({ kind: 'ok', at: null });
          this.onLost(((e as { extra?: { lock?: Lock } }).extra?.lock) ?? null);
        } else if (codeOf(e) === 'signed_out') {
          this.onState({ kind: 'error', message: errText(e) });
          this.onSignedOut();
        } else {
          this.onState({ kind: 'error', message: errText(e) });
          this.notBefore = Date.now() + wait(++this.fails); this.schedule(0);                       // try again soon (also after Google's "too many requests")
        }
      } finally { this.flushing = null; if (again) this.schedule(0); }
    })();
    return this.flushing;
  }
  private forgetSent(path: string, at: string) { if (this.box) void this.box.done(path, at).catch(() => undefined); }
  private async sendRemovals() {
    const list = [...this.gone]; if (!list.length) return;
    const said = (part: [string, string][]) => { for (const [p, at] of part) { if (this.gone.get(p) === at) this.gone.delete(p); this.forgetSent(p, at); } };
    if (this.remote.removeMany) { await this.remote.removeMany(list.map(x => x[0])); said(list); } else for (const x of list) { await this.remote.remove(x[0]); said([x]); }
    for (const p of this.refused.keys()) this.dirty.add(p); this.refused.clear();                      // there may be room now
  }
  private async sendDocs() {
    const docs: Out[] = [];
    for (const path of [...this.dirty].sort((a, b) => Number(isMarket(a)) - Number(isMarket(b)))) {       // the market last: if it is refused, the rest has gone through
      const env = await this.local.get(path); if (env) docs.push({ path, env, n: this.remote.putMany ? JSON.stringify(env).length : 0 }); else this.dirty.delete(path);
    }
    while (docs.length) {
      const part = [docs.shift()!]; let n = part[0].n; if (this.remote.putMany) while (docs.length && part.length < ROUND_DOCS && n + docs[0].n < ROUND_CHARS) { n += docs[0].n; part.push(docs.shift()!); }
      try { await this.send(part); }
      catch (e) {
        if (!refusal(e)) throw e;                                                                         // no internet, Google busy, signed out, another device: the round is over
        for (const d of part) try { if (part.length > 1) await this.send([d]); else throw e; } catch (x) { if (!refusal(x)) throw x; this.dirty.delete(d.path); this.refused.set(d.path, errText(x)); }
      }
    }
  }
  private async send(part: Out[]) {
    for (const d of part) { this.dirty.delete(d.path); this.sending.set(d.path, d.env); this.own.set(d.path, [...(this.own.get(d.path) ?? []).slice(-20), d.env.savedAt]); }                  // changed again meanwhile: it comes back into the list
    try {
      if (this.remote.putMany) await this.remote.putMany(part.map(({ path, env }) => ({ path, env }))); else await this.remote.put(part[0].path, part[0].env);
      for (const d of part) this.forgetSent(d.path, d.env.savedAt);
    } catch (e) {
      const partly = codeOf(e) === 'not_holder';                                                          // the documents before the market's are written
      for (const d of part) if (partly && !isMarket(d.path)) this.forgetSent(d.path, d.env.savedAt); else if (!this.gone.has(d.path)) this.dirty.add(d.path);
      throw e;
    } finally { for (const d of part) if (this.sending.get(d.path) === d.env) this.sending.delete(d.path); }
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
