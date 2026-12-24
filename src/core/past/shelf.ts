// Where data sets lie (0.59.0): on this device, for what somebody loaded here for himself, and on the live server, for what the Master shares with everybody who signs in. What comes from
// the server is kept on the device, so it is asked for only once and opens without a connection the next time.
import { GatewayError } from '../storage/Gateway';
import type { LiveSpot } from '../live/LiveLink';
import { allParts, readSet, type Parts, type PastSet } from './sets';

export class ShelfError extends Error { constructor(readonly code: string, message: string) { super(message); } }

// ---------------------------------------------------------------- this device
/** Bytes and pages by name. */
export interface Box { get(k: string): Promise<unknown>; put(k: string, v: unknown): Promise<void>; del(k: string): Promise<void>; keys(prefix: string): Promise<string[]> }
export function memoryBox(): Box { const m = new Map<string, unknown>(); return { get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, del: async k => { m.delete(k); }, keys: async p => [...m.keys()].filter(k => k.startsWith(p)) }; }
/** The browser's own store for large things. Without one (a private window) everything is forgotten with the page. */
export function deviceBox(name = 'maarg-past'): Box {
  if (typeof indexedDB === 'undefined') return memoryBox(); let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise((ok, bad) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => { r.result.createObjectStore('x'); }; r.onsuccess = () => ok(r.result); r.onerror = () => { db = null; bad(new ShelfError('device', 'This browser does not let MAARG keep data on this device.')); }; }));
  const run = async <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => { const d = await open(); return new Promise((ok, bad) => { const t = d.transaction('x', mode), r = f(t.objectStore('x')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => bad(new ShelfError('full', t.error?.name === 'QuotaExceededError' ? 'This device has no room left for the data.' : 'The data could not be kept on this device.')); }); };
  return { get: k => run('readonly', s => s.get(k)), put: async (k, v) => { await run('readwrite', s => s.put(v, k)); }, del: async k => { await run('readwrite', s => s.delete(k)); }, keys: async p => (await run('readonly', s => s.getAllKeys(IDBKeyRange.bound(p, p + '\uffff')))) as string[] };
}
/** own/<id>: a set that was loaded here. at/<id>/<revision>/<part>: bytes of any set. far: the pages of the server's sets, as they were read last. */
export class DeviceShelf {
  constructor(private box: Box = deviceBox()) {}
  async own(): Promise<PastSet[]> { const out: PastSet[] = []; for (const k of await this.box.keys('own/')) { const s = readSet(await this.box.get(k)); if (s) out.push(s); } return out; }
  /** What the server had when it was asked last. */
  async far(): Promise<PastSet[]> { const l = await this.box.get('far'); return Array.isArray(l) ? l.map(readSet).filter((s): s is PastSet => !!s) : []; }
  async setFar(l: PastSet[]) { await this.box.put('far', l); await this.sweep(l); }
  async part(id: string, r: string, k: string): Promise<Uint8Array | null> { const b = await this.box.get(`at/${id}/${r}/${k}`); return b instanceof Uint8Array ? b : null; }
  async keep(id: string, r: string, k: string, b: Uint8Array) { await this.box.put(`at/${id}/${r}/${k}`, b); }
  /** A set that was made here: its parts first, then the page that names them. */
  async put(s: PastSet, parts: Parts) { for (const [k, b] of parts) await this.keep(s.id, s.rev, k, b); await this.box.put('own/' + s.id, s); await this.sweep(); }
  async drop(id: string) { await this.box.del('own/' + id); await this.sweep(); }
  /** Bytes that no page names any more. */
  private async sweep(far?: PastSet[]) { const need = new Set([...await this.own(), ...(far ?? await this.far())].flatMap(s => allParts(s).map(p => `at/${s.id}/${p.r}/${p.k}`))); for (const k of await this.box.keys('at/')) if (!need.has(k)) await this.box.del(k); }
}

// ---------------------------------------------------------------- the live server
interface Google { call<T>(op: string, body?: Record<string, unknown>, limit?: number): Promise<T> }
type Answer = { status: number; headers: { get(n: string): string | null }; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> };
type Http = (url: string, init: { method: string; headers: Record<string, string>; body?: string | Uint8Array; signal: AbortSignal }) => Promise<Answer>;
/** The first version of the live server that has a library. */
export const LIBRARY_FROM = 8;
const AWAY = 'The live server does not answer at the moment.', OLD = 'The live server has to be updated before it can keep market data.';
export class ServerShelf {
  private pass: string | null = null; private url: string | null = null; private entering: Promise<void> | null = null; /** he may share and delete */ master = false;
  constructor(private google: Google, private http: Http = (u, i) => fetch(u, i as RequestInit)) {}
  private async send(method: string, path: string, body?: string | Uint8Array, limit = 30_000): Promise<Answer> { try { return await this.http(this.url + '/data' + path, { method, headers: { ...(this.pass ? { Authorization: 'Bearer ' + this.pass } : {}), ...(typeof body === 'string' ? { 'Content-Type': 'application/json' } : body ? { 'Content-Type': 'application/octet-stream' } : {}) }, ...(body === undefined ? {} : { body }), signal: AbortSignal.timeout(limit) }); } catch { throw new ShelfError('offline', AWAY); } }
  private async read<T>(r: Answer): Promise<T> { let a: (T & { ok?: boolean; code?: string; msg?: string }) | null; try { a = JSON.parse(await r.text()) as T & { ok?: boolean }; } catch { a = null; } if (!a) throw new ShelfError(r.status === 404 ? 'old' : 'server', r.status === 404 ? OLD : AWAY); if (a.ok !== true) throw new ShelfError(String(a.code ?? 'server'), String(a.msg ?? AWAY)); return a; }
  private enter(): Promise<void> {
    return (this.entering ??= (async () => {
      let r: { live: LiveSpot | null }; try { r = await this.google.call<{ live: LiveSpot | null }>('live', {}, 20_000); } catch (e) { if ((e as GatewayError).code === 'signed_out') throw e; throw new ShelfError('offline', 'Google did not answer. Try again.'); }
      if (!r.live) throw new ShelfError('none', 'There is no live server.'); this.url = r.live.url.replace(/\/$/, ''); this.pass = null; const a = await this.read<{ pass: string; master: boolean }>(await this.send('POST', '', JSON.stringify({ op: 'enter', t: r.live.ticket }))); this.pass = a.pass; this.master = a.master === true;
    })().finally(() => { this.entering = null; }));
  }
  private async once<T>(f: () => Promise<T>): Promise<T> { for (let go = 0; ; go++) { if (!this.pass) await this.enter(); try { return await f(); } catch (e) { if ((e as ShelfError).code !== 'pass' || go) throw e; this.pass = null; } } }
  private say = <T,>(op: string, more: Record<string, unknown> = {}, limit?: number) => this.once(async () => this.read<T>(await this.send('POST', '', JSON.stringify({ ...more, op }), limit)));
  async list(): Promise<PastSet[]> { return (await this.say<{ sets: unknown[] }>('list')).sets.map(readSet).filter((s): s is PastSet => !!s); }
  async part(id: string, r: string, k: string): Promise<Uint8Array> { return this.once(async () => { const a = await this.send('GET', `/${id}/${r}/${k}`, undefined, 60_000); if (a.headers.get('Content-Type') === 'application/octet-stream' && a.status === 200) return new Uint8Array(await a.arrayBuffer()); await this.read(a); throw new ShelfError('server', AWAY); }); }
  /** The Master puts a set there: its page is announced, the new parts follow, and only when all of them are there the page counts. told: 0 to 1. */
  async put(s: PastSet, parts: Parts, told?: (x: number) => void): Promise<PastSet[]> {
    const { need } = await this.say<{ need: { k: string; r: string }[] }>('begin', { set: s }), all = need.reduce((n, p) => n + (parts.get(p.k)?.length ?? 0), 0) || 1; let done = 0;
    for (const p of need) { const b = parts.get(p.k); if (!b) throw new ShelfError('part', 'A part of the data is missing on this device. Choose the file again.'); for (let go = 0; ; go++) try { await this.once(async () => this.read(await this.send('POST', `/${s.id}/${p.r}/${p.k}`, b, 120_000))); break; } catch (e) { if (go >= 3 || (e as ShelfError).code !== 'offline') throw e; await new Promise(f => setTimeout(f, 1_500 * (go + 1))); } done += b.length; told?.(done / all); }
    return (await this.say<{ sets: unknown[] }>('done', { id: s.id, rev: s.rev })).sets.map(readSet).filter((x): x is PastSet => !!x);
  }
  async share(id: string, on: boolean): Promise<PastSet[]> { return (await this.say<{ sets: unknown[] }>('share', { id, on })).sets.map(readSet).filter((x): x is PastSet => !!x); }
  async drop(id: string): Promise<PastSet[]> { return (await this.say<{ sets: unknown[] }>('drop', { id })).sets.map(readSet).filter((x): x is PastSet => !!x); }
}
