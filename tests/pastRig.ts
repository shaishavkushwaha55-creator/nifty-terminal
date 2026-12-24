// The live server's library and some people around it, without a network: what src/live/worker.ts does between the two is done here in a few lines.
import { createHash, randomBytes } from 'node:crypto';
import { Library, PART_MAX } from '../src/live/library';
import { PastHub, type PastOptions } from '../src/core/past/PastHub';
import { DeviceShelf, ServerShelf, memoryBox, type Box } from '../src/core/past/shelf';

export const sha = (t: string) => createHash('sha256').update(t).digest('hex');
export function rig() {
  const store = new Map<string, string>(), shelves = new Map<string, Uint8Array>(), S = { t: Date.UTC(2026, 11, 25, 6), up: true, version: 8, slow: 0, asked: [] as string[] };
  const lib = new Library({ now: () => S.t, hex: n => randomBytes(Math.ceil(n / 2)).toString('hex').slice(0, n), sha: async t => sha(t), store: { get: k => store.get(k) ?? null, put: (k, v) => void store.set(k, v), del: k => void store.delete(k), keys: p => [...store.keys()].filter(k => k.startsWith(p)).sort() },
    shelves: { get: k => shelves.get(k) ?? null, put: (k, v) => void shelves.set(k, v.slice()), del: k => void shelves.delete(k), list: p => [...shelves].filter(([k]) => k.startsWith(p)).map(([k, b]) => ({ k, b: b.length })) } });
  const http = async (url: string, i: { method: string; headers: Record<string, string>; body?: string | Uint8Array }) => {
    const path = new URL(url).pathname.replace(/^\/data/, ''), pass = (i.headers.Authorization ?? '').slice(7), said = (o: unknown, status = 200) => ({ status, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(o), arrayBuffer: async () => new ArrayBuffer(0) }); S.asked.push(`${i.method} ${path || JSON.parse(i.body as string).op}`); if (S.slow) await new Promise(f => setTimeout(f, S.slow)); if (!S.up) throw new Error('no line');
    if (S.version < 8) return { ...said({}, 404), text: async () => 'MAARG live server' }; const [, id, r, k] = path.split('/');
    if (id && i.method === 'POST') { const b = i.body as Uint8Array; return said(b.length > PART_MAX ? { ok: false, code: 'size', msg: 'too large' } : await lib.take(pass, id, r, k, b)); }
    if (id) { const b = await lib.part(pass, id, r, k); return b instanceof Uint8Array ? { status: 200, headers: { get: () => 'application/octet-stream' }, text: async () => '', arrayBuffer: async () => b.slice().buffer as ArrayBuffer } : said(b); }
    const q = JSON.parse(i.body as string); if (q.op === 'enter') return said(await lib.enter(q.t ? JSON.parse(q.t) : null)); return said(await lib.serve(pass, q));
  };
  /** Somebody who is signed in, on a device of his own. */
  const person = (uid: string, admin = false, box: Box = memoryBox(), o?: PastOptions) => { const google = { call: async <T,>() => ({ live: { url: 'https://live.example', on: true, ticket: JSON.stringify({ uid, admin }) } }) as T }, device = new DeviceShelf(box), far = new ServerShelf(google, http as never); return { hub: new PastHub(google, device, far, o), device, far, box }; };
  return { S, lib, store, shelves, person, http };
}
/** Waits until nothing is asked for any more. */
export const quiet = async (f: () => boolean, ms = 4_000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('It did not get quiet.'); await new Promise(r => setTimeout(r, 5)); } };
