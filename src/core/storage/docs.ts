// Versioned documents. Every saved document carries its schema version.
// When the app is upgraded and a document's shape changes, a migration converts old data.
// Before any migration, the original is copied to backups/ so nothing is ever lost.
import type { Envelope, Store } from './Store';

export const APP_VERSION = '0.61.0';

export interface DocDef<T> {
  schema: string;
  version: number;
  defaults: () => T;
  /** migrations[n] converts data of version n to version n + 1 */
  migrations: Record<number, (old: any) => any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export interface Loaded<T> { data: T; status: 'new' | 'ok' | 'migrated' | 'newer'; fromVersion?: number }

export async function loadDoc<T>(store: Store, def: DocDef<T>, path: string, now = () => new Date().toISOString()): Promise<Loaded<T>> {
  const env = await store.get<unknown>(path);
  if (!env) return { data: def.defaults(), status: 'new' };
  if (env.schema !== def.schema) throw new Error(`Document ${path} is a "${env.schema}", expected "${def.schema}"`);
  if (env.version === def.version) return { data: { ...def.defaults(), ...(env.data as object) } as T, status: 'ok' };
  if (env.version > def.version) {
    // Written by a newer app version: use it read-only, never overwrite.
    return { data: { ...def.defaults(), ...(env.data as object) } as T, status: 'newer', fromVersion: env.version };
  }
  await store.put(`backups/${path}@v${env.version}@${now().replace(/[:.]/g, '-')}`, env);
  let data: unknown = env.data;
  for (let v = env.version; v < def.version; v++) {
    const step = def.migrations[v];
    if (!step) throw new Error(`No migration for ${def.schema} v${v} → v${v + 1}`);
    data = step(data);
  }
  await store.put(path, { schema: def.schema, version: def.version, savedAt: now(), app: APP_VERSION, data });
  return { data: data as T, status: 'migrated', fromVersion: env.version };
}

export async function saveDoc<T>(store: Store, def: DocDef<T>, path: string, data: T, now = () => new Date().toISOString()) {
  const cur = await store.get<unknown>(path);
  if (cur && cur.version > def.version) throw new Error(`${path} was saved by a newer version; not overwriting.`);
  await store.put(path, { schema: def.schema, version: def.version, savedAt: now(), app: APP_VERSION, data });
}

/** Only on this device (0.33.0), for what changes all the time: where the running market is, twice a second. Google Drive gets it with the next saveDoc. */
export async function keepDoc<T>(store: Store, def: DocDef<T>, path: string, data: T, now = () => new Date().toISOString()) {
  await store.keep?.(path, { schema: def.schema, version: def.version, savedAt: now(), app: APP_VERSION, data });
}

/** One JSON file with every document: a manual backup the user can keep anywhere. The key to the lock of his broker's keys stays out of it (0.57.0): such a file is passed on easily. */
const PRIVATE = 'broker/';
export interface BackupFile { kind: 'nifty-terminal-backup'; app: string; exportedAt: string; docs: Record<string, Envelope> }

export async function exportAll(store: Store): Promise<BackupFile> {
  const docs: Record<string, Envelope> = {};
  for (const p of await store.list('')) { if (p.startsWith(PRIVATE)) continue; const e = await store.get(p); if (e) docs[p] = e; }
  return { kind: 'nifty-terminal-backup', app: APP_VERSION, exportedAt: new Date().toISOString(), docs };
}

export async function importAll(store: Store, file: BackupFile): Promise<number> {
  if (file.kind !== 'nifty-terminal-backup') throw new Error('This is not a MAARG backup file.');
  let n = 0; const at = new Date().toISOString();                     // a restore is a new save: with its old time every other copy would look later (0.33.0)
  for (const [p, e] of Object.entries(file.docs)) {
    if (p.startsWith('backups/') || p.startsWith(PRIVATE)) continue;
    const cur = await store.get(p);
    if (cur) await store.put(`backups/${p}@before-import@${new Date().toISOString().replace(/[:.]/g, '-')}`, cur);
    await store.put(p, { ...e, savedAt: at }); n++;
  }
  return n;
}
