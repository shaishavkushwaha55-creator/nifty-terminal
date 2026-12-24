// The live server on Cloudflare (0.49.0): the hall in a Durable Object, one for all competitions. Built into cloud/worker.js by scripts/build-live.mjs; wrangler.jsonc says how it is put online.
// It has no secret of its own in any file: the key that it shares with the gatekeeper on Google comes when the Master pairs the two, and stays in its private storage.
// Since 0.57.0 a second object beside it keeps the keys of the owner's broker (vault.ts), and this worker carries his questions there and back. Prices and candles go through it as they are.
// Since 0.59.0 a third one is the library (library.ts): market data that the Master loaded from his files, for whoever signs in.
import { DurableObject, type DurableState } from 'cloudflare:workers';
import { SERVERS, type Call, type Keys, type Session } from './brokers';
import { Hall, type Sock, type Store } from './hall';
import { Library, PART_MAX, type Shelves } from './library';
import { Vault } from './vault';

interface Space { idFromName(n: string): unknown; get(id: unknown, o?: { locationHint?: string }): { fetch(r: Request): Promise<Response> } }
interface Env { LIVE: Space; /** the keys of the owner's broker (0.57.0) */ BROKER: Space; /** market data from files (0.59.0) */ LIBRARY: Space; /** the gatekeeper's web address */ GATE: string; /** the websites that may connect, with a space between them */ SITES: string }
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
    if (new URL(req.url).pathname === '/who') return Response.json(await this.hall.who(await req.text()));      // only the worker below asks this: from outside, /live and /status come through
    if (req.headers.get('Upgrade') !== 'websocket') return Response.json(this.hall.status());
    const [client, server] = Object.values(new (globalThis as unknown as { WebSocketPair: new () => Record<string, ServerSocket> }).WebSocketPair()), sock = server as unknown as Sock; server.accept(); this.hall.open(sock); this.run();
    server.addEventListener('message', e => void this.hall.message(sock, typeof e.data === 'string' ? e.data : '')); const off = () => this.hall.close(sock); server.addEventListener('close', off); server.addEventListener('error', off);
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }
  /** The market runs while somebody is connected. After that the object may sleep, and costs nothing. */
  private run() { this.timer ??= setInterval(() => { this.hall.beat(); if (this.hall.size) return; clearInterval(this.timer!); this.timer = null; this.hall.rest(); }, BEAT_MS); }
  async alarm() { await this.hall.wake(); }
}

// ---------------------------------------------------------------- the owner's broker (0.57.0)
const E = new TextEncoder(), b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), bytes = (t: string) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const lock = (key: string, use: 'encrypt' | 'decrypt') => crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, [use]);
const asked = (c: Call, more: Record<string, string> = {}): RequestInit => ({ method: c.method, headers: { ...c.headers, ...more }, ...(c.body == null ? {} : { body: c.body }), redirect: 'manual', signal: AbortSignal.timeout(25_000) });
/** Where the keys lie. It is reached only through the worker below. */
export class Broker extends DurableObject<Env> {
  private vault: Vault;
  constructor(ctx: DurableState, env: Env) {
    super(ctx, env);
    this.vault = new Vault({
      now: () => Date.now(), hex: n => hex(crypto.getRandomValues(new Uint8Array(Math.ceil(n / 2)))).slice(0, n), store: new SqlStore(ctx.storage.sql), sha: async t => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', E.encode(t)))),
      seal: async (key, name, text) => { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: E.encode(name) }, await lock(key, 'encrypt'), E.encode(text))), all = new Uint8Array(12 + c.length); all.set(iv); all.set(c, 12); return b64(all); },
      unseal: async (key, name, box) => { try { const all = bytes(box); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12), additionalData: E.encode(name) }, await lock(key, 'decrypt'), all.slice(12))); } catch { return null; } },
      call: async c => { const r = await fetch(c.url, asked(c)); return { status: r.status, text: await r.text() }; }
    });
  }
  async fetch(req: Request): Promise<Response> {
    const m = await req.json() as { pass?: string; key?: string; q?: Record<string, unknown> }, V = this.vault, q = m.q ?? {}, pass = String(m.pass ?? ''), key = String(m.key ?? '');
    switch (new URL(req.url).pathname) {
      case '/enter': return Response.json(await V.enter(q)); case '/serve': return Response.json(await V.serve(pass, key, q)); case '/give': return Response.json(await V.give(pass, key, String(q.b ?? '')));
      case '/take': return Response.json(V.take(String(q.code ?? ''))); case '/back': return Response.json(await V.back(String(q.b ?? ''), (q.q ?? {}) as Record<string, string>));
    }
    return new Response(null, { status: 404 });
  }
}
/** What he sees when he comes back from the broker's login page. */
function backPage(ok: boolean, name: string, site: string): Response {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(12))), to = /^https:\/\/[\w./-]+$/.test(site) ? site : '';
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MAARG</title><style nonce="${nonce}">body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1319;color:#e8ecf3;font:16px/1.5 system-ui,sans-serif}main{max-width:26rem;padding:2rem}h1{font-size:1.4rem;margin:0 0 .5rem}p{margin:.4rem 0;color:#b6bfcd}a{display:inline-block;margin-top:1rem;padding:.7rem 1.2rem;border-radius:10px;background:#e8ecf3;color:#0f1319;text-decoration:none;font-weight:600}</style><main><h1>${ok ? `${name} let you in` : 'This login did not work'}</h1><p>${ok ? 'MAARG finishes it in the window you came from. You can close this one.' : `It was too old, or ${name} said no. Go back to MAARG and press the login button again.`}</p>${to ? `<a href="${to}#broker">Back to MAARG</a>` : ''}</main>${ok && to ? `<script nonce="${nonce}">if(opener){opener.postMessage({maarg:'broker'},${JSON.stringify(new URL(to).origin)});setTimeout(function(){close()},1500)}</script>` : ''}</html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` } });
}
const NAMES: Record<string, string> = { zerodha: 'Zerodha', upstox: 'Upstox' };
/** No live prices: a browser cannot see why a connection was refused, so it is opened and closed with the broker's answer (0.57.1). 4429: too many lines at once; 4403: the session is over. */
function shut(status: number): Response { const [client, server] = Object.values(new (globalThis as unknown as { WebSocketPair: new () => Record<string, ServerSocket> }).WebSocketPair()); server.accept(); server.close(4000 + (status >= 400 && status < 600 ? status : 502), 'no live prices'); return new Response(null, { status: 101, webSocket: client } as ResponseInit); }
/** Everything below /broker. mine: the question comes from one of the websites that may connect. */
async function broker(req: Request, env: Env, url: URL, mine: boolean, cors: Record<string, string>): Promise<Response> {
  const near = (req as unknown as { cf?: { country?: string } }).cf?.country === 'IN' ? undefined : { locationHint: 'apac' }, path = url.pathname;
  const vault = async <T>(at: string, m: unknown) => (await env.BROKER.get(env.BROKER.idFromName('owner'), near).fetch(new Request('https://vault' + at, { method: 'POST', body: JSON.stringify(m) }))).json() as Promise<T>;
  const say = (o: unknown, status = 200) => Response.json({ ...(o as object), now: Date.now() }, { status, headers: { ...cors, 'Cache-Control': 'no-store', 'X-Maarg': 'own' } }), no = (code: string, msg: string, status = 400) => say({ ok: false, code, msg }, status);
  if (path.startsWith('/broker/back/')) { const b = path.slice(13), q = Object.fromEntries([...url.searchParams].slice(0, 20)), r = await vault<{ ok: boolean; site: string }>('/back', { q: { b, q } }), at = env.SITES.split(' ').some(x => r.site === x || r.site.startsWith(x + '/')) ? r.site : ''; return backPage(r.ok, NAMES[b] ?? 'The broker', at); }
  if (req.method === 'OPTIONS') return new Response(null, { status: mine ? 204 : 403, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'authorization, content-type, x-maarg-key', 'Access-Control-Max-Age': '7200' } });
  if (!mine) return no('site', 'This website may not connect.', 403);
  if (path === '/broker/stream') {
    // the stream of the broker is joined to the screen as it is: this worker sees neither side of it, and the screen never sees the address, which has the session in it
    if (req.headers.get('Upgrade') !== 'websocket') return no('stream', 'This address is for live prices.', 426); const w = await vault<{ b: string; k: Keys; s: Session } | null>('/take', { q: { code: url.searchParams.get('c') } }); if (!w) return no('wire', 'This door is closed.', 403);
    const S = SERVERS[w.b]; let c = S.stream(w.k, w.s); if (S.found) { const r = await fetch(c.url, asked(c)), u = r.ok ? S.found(await r.json()) : null; if (!u) return shut(r.status); c = { url: u.replace(/^wss:/, 'https:'), method: 'GET', headers: {} }; }
    const up = await fetch(c.url, { headers: { ...c.headers, Upgrade: 'websocket' } }) as Response & { webSocket?: unknown }; return up.webSocket ? new Response(null, { status: 101, webSocket: up.webSocket } as ResponseInit) : shut(up.status);
  }
  if (path !== '/broker' || req.method !== 'POST') return no('path', 'MAARG live server', 404);
  const text = await req.text(); let q: Record<string, unknown>; try { q = text.length > 20_000 ? null! : JSON.parse(text) as Record<string, unknown>; } catch { q = null!; } if (!q || typeof q !== 'object') return no('words', 'MAARG does not understand this.');
  const pass = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, ''), key = req.headers.get('X-Maarg-Key') ?? '';
  if (q.op === 'enter') return say(await vault('/enter', { q: await (await env.LIVE.get(env.LIVE.idFromName('maarg'), near).fetch(new Request('https://hall/who', { method: 'POST', body: String(q.t ?? '').slice(0, 2_000) }))).json() }));
  if (q.op !== 'data') return say(await vault('/serve', { pass, key, q: { ...q, back: `${url.origin}/broker/back/${String(q.b ?? '')}` } }));
  const a = await vault<{ ok: true; k: Keys; s: Session } | { ok: false }>('/give', { pass, key, q: { b: q.b } }); if (!a.ok) return say(a); const c = SERVERS[String(q.b)].ask(a.k, a.s, String(q.w ?? ''), (q.q ?? {}) as Record<string, unknown>); if (!c || c.method !== 'GET') return no('ask', 'This cannot be asked.');
  const stop = new AbortController(), late = setTimeout(() => stop.abort(), 25_000);
  let r: Response; try { r = await fetch(c.url, { ...asked(c), signal: stop.signal }); } catch { return no('offline', 'The broker did not answer.', 504); } finally { clearTimeout(late); }      // only until it begins to answer: a list of several MB may take a phone longer
  const packed = r.headers.get('Content-Encoding'); return new Response(r.body, { status: r.status >= 300 && r.status < 400 ? 502 : r.status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8', ...(packed ? { 'Content-Encoding': packed } : {}), 'Cache-Control': 'no-store', 'X-Maarg': 'broker' } });      // packed as it came: this worker neither opens it nor packs it again. As plain text, because Cloudflare sends a "text/csv" on unpacked
}

// ---------------------------------------------------------------- the library of market data (0.59.0)
/** Bytes by name, in the object's own SQLite. */
class SqlShelves implements Shelves {
  constructor(private q: DurableState['storage']['sql']) { q.exec('CREATE TABLE IF NOT EXISTS parts (k TEXT NOT NULL, i INTEGER NOT NULL, b BLOB NOT NULL, PRIMARY KEY (k, i)) WITHOUT ROWID'); }
  get(k: string) { const l = [...this.q.exec('SELECT b FROM parts WHERE k = ? ORDER BY i', k)].map(x => new Uint8Array(x.b as ArrayBuffer)); if (!l.length) return null; const r = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of l) { r.set(x, at); at += x.length; } return r; }
  put(k: string, v: Uint8Array) { this.del(k); for (let i = 0; i * PIECE < v.length || !i; i++) this.q.exec('INSERT INTO parts (k, i, b) VALUES (?, ?, ?)', k, i, v.slice(i * PIECE, (i + 1) * PIECE).buffer); }
  del(k: string) { this.q.exec('DELETE FROM parts WHERE k = ?', k); }
  list(prefix: string) { return [...this.q.exec('SELECT k, SUM(LENGTH(b)) AS n FROM parts WHERE k >= ? AND k < ? GROUP BY k', prefix, prefix + '\uffff')].map(x => ({ k: String(x.k), b: Number(x.n) })); }
}
/** It is reached only through the worker below. */
export class Books extends DurableObject<Env> {
  private lib: Library;
  constructor(ctx: DurableState, env: Env) { super(ctx, env); this.lib = new Library({ now: () => Date.now(), hex: n => hex(crypto.getRandomValues(new Uint8Array(Math.ceil(n / 2)))).slice(0, n), sha: async t => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', E.encode(t)))), store: new SqlStore(ctx.storage.sql), shelves: new SqlShelves(ctx.storage.sql) }); }
  async fetch(req: Request): Promise<Response> {
    const L = this.lib, path = new URL(req.url).pathname, pass = (req.headers.get('Authorization') ?? '').slice(7), at = path.split('/').slice(2).map(decodeURIComponent);
    if (path === '/enter') return Response.json(await L.enter(await req.json() as { uid?: string; admin?: boolean } | null)); if (path === '/serve') return Response.json(await L.serve(pass, await req.json() as { op?: unknown }));
    if (path.startsWith('/part/')) { if (req.method === 'POST') return Response.json(await L.take(pass, at[0], at[1], at[2], new Uint8Array(await req.arrayBuffer()))); const b = await L.part(pass, at[0], at[1], at[2]); return b instanceof Uint8Array ? new Response(b as unknown as BodyInit, { headers: { 'Content-Type': BYTES } }) : Response.json(b); }
    return new Response(null, { status: 404 });
  }
}
const BYTES = 'application/octet-stream';
/** Everything below /data. */
async function data(req: Request, env: Env, url: URL, mine: boolean, cors: Record<string, string>): Promise<Response> {
  const near = (req as unknown as { cf?: { country?: string } }).cf?.country === 'IN' ? undefined : { locationHint: 'apac' }, say = (o: unknown, status = 200) => Response.json(o, { status, headers: { ...cors, 'Cache-Control': 'no-store' } }), no = (code: string, msg: string, status = 400) => say({ ok: false, code, msg }, status);
  if (req.method === 'OPTIONS') return new Response(null, { status: mine ? 204 : 403, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Max-Age': '7200' } });
  if (!mine) return no('site', 'This website may not connect.', 403); const auth = { Authorization: (req.headers.get('Authorization') ?? '').slice(0, 200) }, books = (at: string, init: RequestInit) => env.LIBRARY.get(env.LIBRARY.idFromName('maarg'), near).fetch(new Request('https://books' + at, { ...init, headers: auth }));
  const m = /^\/data\/([a-z0-9]{2,12})\/([\w-]{4,40})\/([\w-]{4,20})$/.exec(url.pathname);
  if (m && req.method === 'GET') { const r = await books(`/part/${m[1]}/${m[2]}/${m[3]}`, { method: 'GET' }); return r.headers.get('Content-Type') === BYTES ? new Response(r.body, { headers: { ...cors, 'Content-Type': BYTES, 'Cache-Control': 'private, max-age=31536000, immutable' } }) : say(await r.json()); }
  if (m && req.method === 'POST') { if (Number(req.headers.get('Content-Length') ?? 0) > PART_MAX) return no('size', 'This part is too large.', 413); const b = await req.arrayBuffer(); return b.byteLength > PART_MAX ? no('size', 'This part is too large.', 413) : say(await (await books(`/part/${m[1]}/${m[2]}/${m[3]}`, { method: 'POST', body: b })).json()); }
  if (url.pathname !== '/data' || req.method !== 'POST') return no('path', 'MAARG live server', 404);
  const text = await req.text(); let q: Record<string, unknown>; try { q = text.length > 200_000 ? null! : JSON.parse(text) as Record<string, unknown>; } catch { q = null!; } if (!q || typeof q !== 'object') return no('words', 'MAARG does not understand this.');
  if (q.op === 'enter') return say(await (await books('/enter', { method: 'POST', body: JSON.stringify(await (await env.LIVE.get(env.LIVE.idFromName('maarg'), near).fetch(new Request('https://hall/who', { method: 'POST', body: String(q.t ?? '').slice(0, 2_000) }))).json()) })).json());
  return say(await (await books('/serve', { method: 'POST', body: JSON.stringify(q) })).json());
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url), path = url.pathname, from = req.headers.get('Origin') ?? '', mine = env.SITES.split(' ').includes(from), cors = { 'Access-Control-Allow-Origin': mine ? from : env.SITES.split(' ')[0], Vary: 'Origin' };
    if (path === '/broker' || path.startsWith('/broker/')) return env.BROKER ? broker(req, env, url, mine, { ...cors, 'Access-Control-Expose-Headers': 'X-Maarg' }) : new Response('MAARG live server', { status: 404, headers: cors });
    if (path === '/data' || path.startsWith('/data/')) return env.LIBRARY ? data(req, env, url, mine, cors) : new Response('MAARG live server', { status: 404, headers: cors });
    if (path !== '/live' && path !== '/status') return new Response('MAARG live server', { headers: cors });
    // the object is made once, near whoever asks first: from India as near as possible, from anywhere else in Asia
    const near = (req as unknown as { cf?: { country?: string } }).cf?.country === 'IN' ? undefined : { locationHint: 'apac' }, hall = env.LIVE.get(env.LIVE.idFromName('maarg'), near);
    if (path === '/status') { const r = await hall.fetch(new Request(req.url)); return new Response(r.body, { headers: { ...cors, 'Content-Type': 'application/json' } }); }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('This address is for the terminal.', { status: 426, headers: cors });
    return mine ? hall.fetch(req) : new Response('This website may not connect.', { status: 403 });
  }
};
