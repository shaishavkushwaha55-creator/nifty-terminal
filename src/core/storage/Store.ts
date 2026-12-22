// Storage plug. The app never talks to IndexedDB or Google Drive directly; it talks to a Store.
// R1: LocalStore (this computer's browser storage). R2: DriveStore + a sync layer that keeps a
// local cache and makes Google Drive the source of truth. Same interface, so nothing else changes.

export interface Envelope<T = unknown> {
  schema: string;      // document type, e.g. "settings"
  version: number;     // schema version of `data`
  savedAt: string;     // ISO time
  app: string;         // app version that wrote it
  data: T;
}

export interface Store {
  readonly kind: 'memory' | 'local' | 'drive';
  get<T = unknown>(path: string): Promise<Envelope<T> | null>;
  put<T>(path: string, env: Envelope<T>): Promise<void>;
  list(prefix: string): Promise<string[]>;
  remove(path: string): Promise<void>;
  /** Only on this device, for what changes all the time (0.33.0, SyncStore). */
  keep?<T>(path: string, env: Envelope<T>): Promise<void>;
}

/** In-memory store: used by tests and as a fallback when browser storage is blocked. */
export class MemoryStore implements Store {
  readonly kind = 'memory' as const;
  private m = new Map<string, string>();
  async get<T>(path: string) { const s = this.m.get(path); return s ? (JSON.parse(s) as Envelope<T>) : null; }
  async put<T>(path: string, env: Envelope<T>) { this.m.set(path, JSON.stringify(env)); }
  async list(prefix: string) { return [...this.m.keys()].filter(k => k.startsWith(prefix)).sort(); }
  async remove(path: string) { this.m.delete(path); }
}

/** Browser IndexedDB store (this computer only). */
export class LocalStore implements Store {
  readonly kind = 'local' as const;
  private dbp: Promise<IDBDatabase>;
  constructor(name = 'nifty-terminal') {
    this.dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('docs')) req.result.createObjectStore('docs'); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  private async tx<R>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> {
    const db = await this.dbp;
    return new Promise((resolve, reject) => {
      const t = db.transaction('docs', mode), r = fn(t.objectStore('docs'));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async get<T>(path: string) { const v = await this.tx('readonly', s => s.get(path)); return (v as Envelope<T>) ?? null; }
  async put<T>(path: string, env: Envelope<T>) { await this.tx('readwrite', s => s.put(env, path)); }
  async list(prefix: string) { const keys = await this.tx('readonly', s => s.getAllKeys()); return (keys as string[]).filter(k => k.startsWith(prefix)).sort(); }
  async remove(path: string) { await this.tx('readwrite', s => s.delete(path)); }
}

export async function openBestStore(): Promise<Store> {
  try { const s = new LocalStore(); await s.list(''); return s; } catch { return new MemoryStore(); }
}
