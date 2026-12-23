// The live server on Cloudflare (0.49.0): the hall in a Durable Object, one for all competitions. Built into cloud/worker.js by scripts/build-live.mjs; wrangler.jsonc says how it is put online.
// It has no secret of its own in any file: the key that it shares with the gatekeeper on Google comes when the Master pairs the two, and stays in its private storage.
import { DurableObject, type DurableState } from 'cloudflare:workers';
import { Hall, type Sock, type Store } from './hall';

interface Env { LIVE: { idFromName(n: string): unknown; get(id: unknown, o?: { locationHint?: string }): { fetch(r: Request): Promise<Response> } }; /** the gatekeeper's web address */ GATE: string; /** the websites that may connect, with a space between them */ SITES: string }
type ServerSocket = WebSocket & { accept(): void };
const PIECE = 500_000, BEAT_MS = 200;

/** Texts by name, in the object's own SQLite. A long text lies in several rows: one may hold 2 MB. */
class SqlStore implements Store {
  private rows = new Map<string, number>();
  constructor(private q: DurableState['storage']['sql']) { q.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT NOT NULL, i INTEGER NOT NULL, v TEXT NOT NULL, PRIMARY KEY (k, i)) WITHOUT ROWID'); }
  get(k: string) { const r = [...this.q.exec('SELECT v FROM kv WHERE k = ? ORDER BY i', k)]; this.rows.set(k, r.length); return r.length ? r.map(x => String(x.v)).join('') : null; }
  put(k: string, v: string) {
    let n = 0; for (let at = 0; at < v.length || !n; n++) { let end = Math.min(v.length, at + PIECE); if (end < v.length && (v.charCodeAt(end - 1) & 0xfc00) === 0xd800) end--; this.q.exec('INSERT INTO kv (k, i, v) VALUES (?, ?, ?) ON CONFLICT (k, i) DO UPDATE SET v = excluded.v', k, n, v.slice(at, end)); at = end; }
    if ((this.rows.get(k) ?? 99) > n) this.q.exec('DELETE FROM kv WHERE k = ? AND i >= ?', k, n); this.rows.set(k, n);
  }
  del(k: string) { this.q.exec('DELETE FROM kv WHERE k = ?', k); this.rows.set(k, 0); }
  keys(prefix: string) { return [...this.q.exec('SELECT k FROM kv WHERE k >= ? AND k < ? AND i = 0 ORDER BY k', prefix, prefix + '\uffff')].map(x => String(x.k)); }
}
const hex = (b: Uint8Array) => [...b].map(x => x.toString(16).padStart(2, '0')).join('');

export class Live extends DurableObject<Env> {
  private hall: Hall; private timer: ReturnType<typeof setInterval> | null = null; private key: { text: string; key: Promise<CryptoKey> } | null = null;
  constructor(ctx: DurableState, env: Env) {
    super(ctx, env);
    this.hall = new Hall({
      now: () => Date.now(), random: () => crypto.getRandomValues(new Uint32Array(1))[0], hex: n => hex(crypto.getRandomValues(new Uint8Array(Math.ceil(n / 2)))).slice(0, n), store: new SqlStore(ctx.storage.sql),
      sign: async (k, text) => { const E = new TextEncoder(); if (this.key?.text !== k) this.key = { text: k, key: crypto.subtle.importKey('raw', E.encode(k), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) }; return hex(new Uint8Array(await crypto.subtle.sign('HMAC', await this.key.key, E.encode(text)))); },
      google: async body => (await (await fetch(env.GATE, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), redirect: 'follow', signal: AbortSignal.timeout(60_000) })).json()) as Record<string, unknown>,
      alarm: ms => void ctx.storage.setAlarm(Date.now() + ms)
    });
  }
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return Response.json(this.hall.status());
    const [client, server] = Object.values(new (globalThis as unknown as { WebSocketPair: new () => Record<string, ServerSocket> }).WebSocketPair()), sock = server as unknown as Sock; server.accept(); this.hall.open(sock); this.run();
    server.addEventListener('message', e => void this.hall.message(sock, typeof e.data === 'string' ? e.data : '')); const off = () => this.hall.close(sock); server.addEventListener('close', off); server.addEventListener('error', off);
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }
  /** The market runs while somebody is connected. After that the object may sleep, and costs nothing. */
  private run() { this.timer ??= setInterval(() => { this.hall.beat(); if (this.hall.size) return; clearInterval(this.timer!); this.timer = null; this.hall.rest(); }, BEAT_MS); }
  async alarm() { await this.hall.wake(); }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname, from = req.headers.get('Origin') ?? '', mine = env.SITES.split(' ').includes(from), cors = { 'Access-Control-Allow-Origin': mine ? from : env.SITES.split(' ')[0], Vary: 'Origin' };
    if (path !== '/live' && path !== '/status') return new Response('MAARG live server', { headers: cors });
    // the object is made once, near whoever asks first: from India as near as possible, from anywhere else in Asia
    const near = (req as unknown as { cf?: { country?: string } }).cf?.country === 'IN' ? undefined : { locationHint: 'apac' }, hall = env.LIVE.get(env.LIVE.idFromName('maarg'), near);
    if (path === '/status') { const r = await hall.fetch(new Request(req.url)); return new Response(r.body, { headers: { ...cors, 'Content-Type': 'application/json' } }); }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('This address is for the terminal.', { status: 426, headers: cors });
    return mine ? hall.fetch(req) : new Response('This website may not connect.', { status: 403 });
  }
};
