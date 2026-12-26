// What has not reached Google Drive yet, kept on this device (0.33.0). Google needs one to two seconds for a save, and the internet can be
// away; the device needs a few milliseconds. So every change is written here first and forgotten as soon as Drive has it. When the browser
// closes, the power fails or the internet is away, the next opening of the terminal finds it here and sends it to Drive (SyncStore.restore).
//
// Only for the person who is signed in, only what is still on its way, and nothing after signing out: whoever can open this browser's
// terminal can read it, nobody else.
import type { Envelope } from './Store';

/** env null: the document was removed. at: the time of the save or the removal. soft: only where something that runs was at the moment.
 *  base: it was changed before Drive had answered (0.66.0), and this is what the person saw then: Drive may have had something later (SyncStore.restore). */
export interface OutItem { path: string; env: Envelope | null; at: string; soft?: boolean; base?: Envelope }
export interface Outbox {
  all(): Promise<OutItem[]>;
  /** A soft item is written twice a second; it may stay in the computer's own write buffer for a moment. */
  put(item: OutItem): Promise<void>;
  /** Drive has this copy: forget it, unless a newer one is waiting. */
  done(path: string, at: string): Promise<void>;
  /** Forget everything under a prefix ('' = all of this person). */
  clear(prefix?: string): Promise<void>;
  /** The page is closing: written before this call returns, next to what was written so. An empty list: all of that is done with. */
  last(items: OutItem[]): void;
}

/** The later copy of each document, from several places. */
export function merge(lists: OutItem[][]): OutItem[] {
  const m = new Map<string, OutItem>(); for (const l of lists) for (const x of l) { const o = m.get(x.path); if (!o || x.at > o.at) m.set(x.path, x); } return [...m.values()];
}

/** For tests, and to show what an outbox must do. */
export class MemoryOutbox implements Outbox {
  items = new Map<string, OutItem>(); writes = 0; words: OutItem[] = [];
  async all() { return merge([[...this.items.values()], this.words]).map(x => JSON.parse(JSON.stringify(x)) as OutItem); }
  async put(item: OutItem) { this.writes++; this.items.set(item.path, JSON.parse(JSON.stringify(item)) as OutItem); }
  async done(path: string, at: string) { const o = this.items.get(path); if (o && o.at <= at) this.items.delete(path); this.words = this.words.filter(x => x.path !== path || x.at > at); }
  async clear(prefix = '') { for (const p of [...this.items.keys()]) if (p.startsWith(prefix)) this.items.delete(p); this.words = this.words.filter(x => !x.path.startsWith(prefix)); }
  last(items: OutItem[]) { this.words = items.length ? merge([this.words, JSON.parse(JSON.stringify(items)) as OutItem[]]) : []; }
}

const DB = 'maarg-unsent', TABLE = 'items', WORDS = 'maarg-unsent:';
interface Row { env: Envelope | null; at: string; soft?: boolean; base?: Envelope }
/** In the browser's database; at closing time in localStorage, which is the only place that is written at once. */
export class BrowserOutbox implements Outbox {
  private constructor(private db: IDBDatabase, private who: string) {}
  static open(who: string): Promise<BrowserOutbox | null> {
    return new Promise(resolve => {
      try {
        const req = indexedDB.open(DB, 1), give = setTimeout(() => resolve(null), 4000);                // a browser that never answers must not keep the terminal closed
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(TABLE)) req.result.createObjectStore(TABLE); };
        req.onsuccess = () => { clearTimeout(give); req.result.onversionchange = () => req.result.close(); const b = new BrowserOutbox(req.result, who.toLowerCase()); b.others(); resolve(b); };
        req.onerror = req.onblocked = () => { clearTimeout(give); resolve(null); };
      } catch { resolve(null); }                                                                      // storage switched off
    });
  }
  /** What another person left in this browser (killed in the middle of signing out) goes: only the one who is signed in has something here. */
  private others() {
    void this.run(true, s => { s.delete(IDBKeyRange.upperBound(this.key(''), true)); s.delete(IDBKeyRange.lowerBound(this.key('') + '\uffff', true)); }).catch(() => undefined);
    try { for (const k of Object.keys(localStorage)) if (k.startsWith(WORDS) && k !== WORDS + this.who) localStorage.removeItem(k); } catch { /* storage off */ }
  }
  private key(path: string) { return this.who + '\n' + path; }
  private range(prefix = '') { return IDBKeyRange.bound(this.key(prefix), this.key(prefix) + '\uffff'); }
  private run(soft: boolean, f: (s: IDBObjectStore) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const t = this.db.transaction(TABLE, 'readwrite', { durability: soft ? 'relaxed' : 'strict' }); t.oncomplete = () => resolve(); t.onerror = t.onabort = () => reject(t.error ?? new Error('not saved on this device')); f(t.objectStore(TABLE));
    });
  }
  async all(): Promise<OutItem[]> {
    const out = await new Promise<OutItem[]>((resolve, reject) => {
      const s = this.db.transaction(TABLE, 'readonly').objectStore(TABLE), k = s.getAllKeys(this.range()), v = s.getAll(this.range()); v.onerror = k.onerror = () => reject(v.error ?? k.error);
      v.onsuccess = () => resolve((v.result as Row[]).map((r, i) => ({ path: String(k.result[i]).slice(this.who.length + 1), env: r.env, at: r.at, ...(r.soft ? { soft: true } : {}), ...(r.base ? { base: r.base } : {}) })));
    });
    return merge([out, this.words()]);
  }
  put(item: OutItem) { return this.run(!!item.soft, s => { s.put({ env: item.env, at: item.at, ...(item.soft ? { soft: true } : {}), ...(item.base ? { base: item.base } : {}) } satisfies Row, this.key(item.path)); }); }
  done(path: string, at: string) { return this.run(true, s => { const k = this.key(path), g = s.get(k); g.onsuccess = () => { const r = g.result as Row | undefined; if (r && r.at <= at) s.delete(k); }; }); }
  async clear(prefix = '') { const w = prefix ? this.words().filter(x => !x.path.startsWith(prefix)) : []; this.last([]); if (w.length) this.last(w); await this.run(false, s => { s.delete(this.range(prefix)); }); }
  private words(prefix = ''): OutItem[] { try { const l = JSON.parse(localStorage.getItem(WORDS + this.who) ?? '[]') as OutItem[]; return Array.isArray(l) ? l.filter(x => x && typeof x.path === 'string' && typeof x.at === 'string' && x.path.startsWith(prefix)) : []; } catch { return []; } }
  last(items: OutItem[]) { try { if (items.length) localStorage.setItem(WORDS + this.who, JSON.stringify(merge([this.words(), items]))); else localStorage.removeItem(WORDS + this.who); } catch { /* full or off: the database has all but the last moment */ } }
}
