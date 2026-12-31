// The live server (0.49.0): competitions whose market runs all the time while somebody is connected, so an order is filled at once and prices come five times a second.
// Here is everything that is not Cloudflare's own: who is connected, what every screen has already, saving, and what Google has to know. src/live/worker.ts puts it
// into a Durable Object; the tests run it as it is. The market, the accounts and the rules are the same code as on Google (src/core/arena).
//
//  - Nobody types a password here. A signed-in screen gets a ticket from the gatekeeper on Google: name, ID and role, signed, good for one entry within two
//    minutes. The key for it is known to Google and to this server only; it comes here once, when the Master pairs the two.
//  - Every request is written down before it is answered. After a restart the last safe copy and these requests give exactly the same market again.
//  - What stays (results, trades, a safe copy every hour) also goes to the owner's spreadsheet, in the same rows as before.
import { Keeper, type Disk, type Meta } from '../core/arena/keeper';
import type { ArenaHost, Cursor, Reply, Who } from '../core/arena/host';
import { SCREEN } from '../core/arena/world';

export const LIVE_VERSION = 11;
export interface Store { get(k: string): string | null; put(k: string, v: string): void; del(k: string): void; keys(prefix: string): string[] }
export interface Sock { send(text: string): void; close(code?: number, reason?: string): void }
/** What the hall needs from the place it stands on. */
export interface Ground {
  now(): number; /** 32 random bits */ random(): number; /** so many random hex digits */ hex(n: number): string; /** HMAC-SHA-256 in hex */ sign(key: string, text: string): Promise<string>;
  /** what is still there after a restart */ store: Store; /** one question to the gatekeeper on Google */ google(body: Record<string, unknown>): Promise<Record<string, any>>; /** call wake() in so many ms, also when nobody is connected */ alarm(ms: number): void;
}
interface Seat { sock: Sock; w: Who | null; since: number; heard: number; /** the competition its screen shows, and what of it the screen has */ c: string | null; cur: Cursor; sent: Map<string, string>; at: number; slow: number; vis: boolean; cups: string; /** requests it may still send now (10 a second, 20 at once) */ may: number; mayAt: number }
/* eslint-disable @typescript-eslint/no-explicit-any */

const PLACES = ['', '2', '3'], TICKET_MS = 120_000, PASS_MS = 12 * 3600_000, HELLO_MS = 10_000, SILENT_MS = 70_000, SLOW_MS = 1_000, HIDDEN_MS = 4_000, STILL_MS = 2_000, BACKUP_MS = 3600_000, MOST_SEATS = 200;
/** These parts of a view happen once; all others are how things stand now, and are only sent when they changed. */
const EVENTS = new Set(['mp', 'days', 'today', 'k', 'from', 'open', 'steps', 'again', 'feed', 'flow', 'acct', 'board', 'flows']);
/** What the activity log of the gatekeeper calls the requests (the same words as in server/gatekeeper.gs). */
const LOG: Record<string, string> = { create: 'created', start: 'started', pause: 'paused', resume: 'resumed', end: 'ended', speed: 'speed changed', join: 'joined or asked to join', leave: 'left', approve: 'request approved', reject: 'request turned down', assign: 'role given', remove: 'player removed', askRole: 'asked for a role', admin: 'admin controls' };
const plain = (c: unknown) => String(c ?? '').trim().toUpperCase(), num = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) ? v : or);
const same = (a: string, b: string) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0); return d === 0; };
const unpack = (s: string) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))) as Record<string, unknown>;

/** The keeper's places here: quick copies in memory, everything else in the store. What Google must have too is marked (`out/…`). */
class LiveDisk implements Disk {
  readonly kept = new Map<string, ArenaHost>(); private quick = new Map<string, string>();
  constructor(private g: Ground) { for (const at of PLACES) { const v = g.store.get('seen' + at); if (v) this.quick.set(`ar${at}:seen`, v); } }
  /** Who was here when: after a restart it is still known since when nobody is here. */
  remember() { for (const at of PLACES) { const v = this.quick.get(`ar${at}:seen`); if (v && v !== this.g.store.get('seen' + at)) this.g.store.put('seen' + at, v); } }
  now() { return this.g.now(); } random() { return this.g.random(); } id() { return this.g.hex(7); }
  cacheGet(k: string) { return this.quick.get(k) ?? null; } cachePut(k: string, v: string) { this.quick.set(k, v); }
  cacheAll(keys: string[]) { return Object.fromEntries(keys.map(k => [k, this.quick.get(k) ?? null])); } cachePutAll(o: Record<string, string>) { for (const k in o) this.quick.set(k, o[k]); }
  rowGet(path: string) { return this.g.store.get('row/' + path); }
  rowPut(path: string, json: string) { this.g.store.put('row/' + path, json); if (!path.startsWith('arena/state')) this.g.store.put('out/' + path, this.g.hex(8)); }
  logGet(at: string) { return this.g.store.get('log' + at); } logPut(at: string, v: string | null) { if (v == null) this.g.store.del('log' + at); else this.g.store.put('log' + at, v); }
  turn<T>(_wait: number, f: () => T): T { return f(); }
}

export class Hall {
  private seats = new Map<Sock, Seat>(); private disk: LiveDisk; private keeper: Keeper; private used = new Map<string, number>();
  private listAt = 0; private minute = 0; private lines: unknown[][] = []; private pairAt = 0; private flushing = false; private flushAt = 0; private tries = 0;
  constructor(private g: Ground) { this.disk = new LiveDisk(g); this.keeper = new Keeper(this.disk); }
  /** So many screens are connected. */
  get size() { return this.seats.size; }
  /** For everybody who asks: numbers only. */
  status() { const P = this.keeper.plates(); return { ok: true, app: 'maarg-live', version: LIVE_VERSION, paired: !!this.g.store.get('key'), markets: P.filter(m => m.st !== 'ended').length, seats: this.size }; }

  // ---------------------------------------------------------------- coming and going
  open(sock: Sock): void { const now = this.g.now(); if (this.seats.size >= MOST_SEATS) { this.say(sock, { no: 'full' }); sock.close(4003, 'full'); return; } this.seats.set(sock, { sock, w: null, since: now, heard: now, c: null, cur: { G: -1, ver: -1, fn: 0, bn: -1 }, sent: new Map(), at: 0, slow: 0, vis: true, cups: '', may: 20, mayAt: now }); }
  close(sock: Sock): void { this.seats.delete(sock); }
  private say(sock: Sock, o: unknown) { try { sock.send(typeof o === 'string' ? o : JSON.stringify(o)); } catch { this.close(sock); } }
  private drop(sock: Sock, why: string) { this.close(sock); try { sock.close(4000, why); } catch { /* it is gone already */ } }
  /** Nobody is connected any more: everything is saved, and the server may sleep. */
  rest(): void { const now = this.g.now(); this.keeper.keep(now); this.disk.remember(); if (this.waiting()) this.g.alarm(1_000); }

  async message(sock: Sock, text: string): Promise<void> {
    const s = this.seats.get(sock); if (!s) return; s.heard = this.g.now(); let m: any; if (text.length > 20_000) return this.drop(sock, 'too large'); try { m = JSON.parse(text); } catch { return this.drop(sock, 'not understood'); } if (!m || typeof m !== 'object') return this.drop(sock, 'not understood');
    if (!s.w) return this.enter(s, m);
    if (m.z !== undefined) return this.say(sock, { z: m.z });
    if (m.vis !== undefined) { s.vis = !!m.vis; if (s.vis) this.push(s, this.g.now(), true); }
    if (m.l) { this.shows(s.cur, m.l); if (s.c) this.push(s, this.g.now(), true); }
    if (m.s !== undefined) this.follow(s, m.s);
    if (m.i !== undefined) try { this.answer(s, m.i, m.q ?? {}); } catch (e) { this.say(sock, { i: m.i, e: 'server_error', msg: String((e as Error)?.message ?? e).slice(0, 200) }); }
  }
  /** The first words: a pass from before, a ticket from Google, or the Master's code that pairs this server with his gatekeeper. */
  private async enter(s: Seat, m: any): Promise<void> {
    if (typeof m.pair === 'string') {
      if (this.g.now() < this.pairAt) { this.say(s.sock, { no: 'pair', why: 'wait' }); return; } this.pairAt = this.g.now() + 2_000;      // each try asks Google: nobody can make it ask without end
      let r: Record<string, any>; try { r = await this.g.google({ op: 'liveKey', code: m.pair.slice(0, 80) }); } catch { r = { ok: false, code: 'offline' }; }
      const ok = r.ok === true && typeof r.key === 'string' && r.key.length >= 32; if (ok) { this.g.store.put('key', r.key); this.g.store.del('told'); for (const k of this.g.store.keys('pass/')) this.g.store.del(k); } this.say(s.sock, ok ? { paired: true, v: LIVE_VERSION } : { no: 'pair', why: String(r.code ?? 'refused') }); return this.drop(s.sock, 'done');
    }
    const w = typeof m.p === 'string' ? this.known(m.p) : typeof m.t === 'string' ? await this.ticket(m.t) : null; if (this.seats.get(s.sock) !== s || s.w) return;
    if (!w) return this.say(s.sock, { no: typeof m.p === 'string' ? 'pass' : 'ticket' });      // the screen may try again with a new ticket
    s.w = w; let pass = m.p as string; if (typeof m.p !== 'string') { pass = this.g.hex(32); this.g.store.put('pass/' + pass, JSON.stringify({ w, x: this.g.now() + PASS_MS })); }
    const cups = this.keeper.cups(w, this.g.now()); s.cups = JSON.stringify(cups); this.say(s.sock, { in: { uid: w.uid, name: w.name, admin: w.admin }, pass, v: LIVE_VERSION, cups });
  }
  /** Whose ticket this is, for the broker's part of this server (0.57.0). It is used up by the question. */
  async who(t: string): Promise<Who | null> { return this.ticket(t); }
  private known(p: string): Who | null { const v = /^[0-9a-f]{32}$/.test(p) ? this.g.store.get('pass/' + p) : null, x = v ? JSON.parse(v) as { w: Who; x: number } : null; if (x && x.x < this.g.now()) { this.g.store.del('pass/' + p); return null; } return x?.w ?? null; }
  /** <what it says>.<signature>: only the gatekeeper can write one, and it opens the door once. */
  private async ticket(t: string): Promise<Who | null> {
    const key = this.g.store.get('key'), [text, sig] = t.split('.'); if (!key || !text || !sig || t.length > 2_000 || !same(await this.g.sign(key, text), sig)) return null; let x: Record<string, unknown>; try { x = unpack(text); } catch { return null; }
    const now = this.g.now(), end = Number(x.x), r = String(x.r); if (!(end > now && end <= now + TICKET_MS + 60_000) || this.used.has(r) || !x.u) return null; for (const [k, e] of this.used) if (e < now) this.used.delete(k); this.used.set(r, end);
    return { uid: String(x.u), name: String(x.n), lid: String(x.i), admin: x.a === 1 };
  }

  // ---------------------------------------------------------------- one request, one answer
  private answer(s: Seat, i: unknown, q: any): void {
    const w = s.w!, now = this.g.now(), reply = (a: unknown) => this.say(s.sock, { i, a }), no = (msg: string) => reply({ ok: true, r: { ok: false, msg } satisfies Reply, hello: null, cups: this.keeper.cups(w, now) });
    s.may = Math.min(20, s.may + (now - s.mayAt) / 100); s.mayAt = now; if (s.may < 1) return no('Too many requests at once. Try again in a second.'); s.may--;
    if (q.off !== undefined) { if (w.admin) this.off(String(q.off)); return reply({ ok: w.admin }); }
    const m = q.m && typeof q.m === 'object' ? q.m as Record<string, unknown> : null, c = q.c ? String(q.c) : undefined; if (m && JSON.stringify(m).length > 3000) return no('This request is too long.');
    if (m?.a === 'join' && m.code && !c && !this.keeper.codes().some(x => plain(x) === plain(m.code))) return reply({ ok: true, none: true });      // not a code of a competition here: Google may know it
    const a = this.keeper.serve(w, { m, cur: q.cur === undefined ? undefined : q.cur, c }) as { r?: Reply; hello?: { name: string } | null };
    if (m && a.r?.ok && LOG[String(m.a)]) this.lines.push([w.uid, w.lid, w.name, 'Competition: ' + LOG[String(m.a)], String(m.a === 'create' ? m.name : (a.hello ? a.hello.name + ': ' : '') + (a.r.msg ?? '')).slice(0, 120)]);
    if (m && s.c) this.push(s, now, true); reply(a);      // his account first, then the answer: the screen shows the position when it says "Bought"
  }
  /** An account that was switched off, deleted or signed out by the Master: its passes end, and its screens leave. */
  private off(uid: string) { for (const k of this.g.store.keys('pass/')) { const v = this.g.store.get(k); if (v && (JSON.parse(v) as { w: Who }).w.uid === uid) this.g.store.del(k); } for (const s of [...this.seats.values()]) if (s.w?.uid === uid) this.drop(s.sock, 'signed out'); }

  // ---------------------------------------------------------------- what a screen shows, as it happens
  private shows(cur: Cursor, l: any) { if ('bk' in l) { if (l.bk) cur.bk = String(l.bk).slice(0, 40); else delete cur.bk; } if ('ch' in l) { if (l.ch != null) cur.ch = num(l.ch, 0); else delete cur.ch; } }
  private follow(s: Seat, x: any) {
    s.sent.clear(); if (!x || typeof x.c !== 'string') { s.c = null; return; } const c = x.cur ?? {}; s.c = x.c; s.vis = x.vis !== 0 && x.vis !== false;
    s.cur = { G: num(c.G, -1), ver: num(c.ver, -1), fn: num(c.fn, 0), bn: num(c.bn, -1), cid: num(c.cid, 0), mk: Math.max(2, Math.min(SCREEN, num(c.mk, 2))) as Cursor['mk'], ...(c.F == null ? {} : { F: num(c.F, -1) }), ...(c.join ? { join: 1 as const } : {}) }; this.shows(s.cur, c); this.push(s, this.g.now(), true);
  }
  /** Sends one screen what is new for it. all: now, and everything; otherwise what moves with every beat, and once a second the rest. */
  private push(s: Seat, now: number, all = false): void {
    if (!s.c || !s.w || (!all && !s.vis && now - s.at < HIDDEN_MS)) return; const full = all || now - s.slow >= SLOW_MS, a = this.keeper.see(s.w, s.c, full ? s.cur : { ...s.cur, quick: true }, now);
    if (!a || !a.view) { this.say(s.sock, { gone: s.c }); s.c = null; return; } const v = a.view as any, c = s.cur, u: string[] = [], e: string[] = [], x: string[] = [];
    for (const k in v) { if (v[k] === undefined || k === 'now' || (k === 'feed' && !v.feed.length)) continue; const j = JSON.stringify(v[k]); if (EVENTS.has(k)) e.push(`"${k}":${j}`); else if (s.sent.get(k) !== j) { s.sent.set(k, j); u.push(`"${k}":${j}`); } }
    for (const k of full ? ['part', 'book', 'chain'] : ['part', 'book']) if (v[k] === undefined && s.sent.delete(k)) x.push(k);
    if (full) s.slow = now; if (!u.length && !e.length && !x.length && now - s.at < STILL_MS) return; s.at = now;
    this.say(s.sock, `{"n":${now},"u":{${u.join(',')}}${e.length ? `,"e":{${e.join(',')}}` : ''}${x.length ? `,"x":${JSON.stringify(x)}` : ''}}`);
    if (v.again) { s.c = null; return; }      // the screen was away too long: it loads the market again and then follows it anew
    c.G = v.G; if (v.feed?.length) c.fn = v.feed[v.feed.length - 1].n; if (v.bn !== undefined) c.bn = v.bn; if (v.acct) { c.ver = v.acct.ver; c.cid = Math.max(0, v.acct.state.cid - 1); } if (v.flow) c.F = v.flow.k * a.day + v.flow.from + v.flow.f.length;
  }
  /** Five times a second while somebody is connected. */
  beat(): void {
    const now = this.g.now(); for (const s of [...this.seats.values()]) if ((!s.w && now - s.since > HELLO_MS) || now - s.heard > SILENT_MS) this.drop(s.sock, s.w ? 'silent' : 'no ticket');
    const S = [...this.seats.values()].filter(s => s.w); this.keeper.beat(now, (m: Meta) => S.filter(s => s.c === m.id || (m.who[s.w!.uid] && m.who[s.w!.uid][0] !== '?')).map(s => s.w!));
    for (const s of S) this.push(s, now);
    if (now - this.listAt >= 1_000) { this.listAt = now; for (const s of S) { const cups = this.keeper.cups(s.w!, now), j = JSON.stringify(cups); if (j !== s.cups) { s.cups = j; this.say(s.sock, `{"cups":${j}}`); } } if (now >= this.flushAt) void this.flush(); }
    if (now - this.minute >= 60_000) { this.minute = now; this.disk.remember(); for (const k of this.g.store.keys('pass/')) this.known(k.slice(5)); }
  }

  // ---------------------------------------------------------------- what Google has to know
  /** Name, state, players and code of every competition: Google shows them in its list, and lets a friend register with the code. */
  private plates() { return this.keeper.plates().map(({ t: _t, step: _s, ...m }) => m); }
  private waiting() { return !!this.g.store.get('key') && (this.lines.length > 0 || this.g.store.keys('out/').length > 0 || JSON.stringify(this.plates()) !== (this.g.store.get('told') ?? '[]')); }
  /** Results, trades and the door plates go to Google; what does not arrive is sent again later. */
  async flush(): Promise<void> {
    const key = this.g.store.get('key'), now = this.g.now(); if (!key || this.flushing) return; const back = Number(this.g.store.get('backup') ?? 0), P = this.keeper.plates(), due = now - back > BACKUP_MS && P.some(m => m.st === 'live'); if (!due && !this.waiting()) { this.flushAt = now + 3_000; return; }
    this.flushing = true; const paths = this.g.store.keys('out/'), marks = paths.map(p => this.g.store.get(p)), lines = this.lines.splice(0, 100), told = JSON.stringify(this.plates()), rows = paths.map(p => ({ p: p.slice(4), j: this.g.store.get('row/' + p.slice(4)) })).filter(x => x.j != null);
    if (due) { this.keeper.keep(now); for (const at of PLACES) { const j = this.g.store.get('row/arena/state' + (at && '/' + at)); if (j) rows.push({ p: 'arena/live' + (at && '/' + at), j }); } }
    let r: Record<string, any>; try { r = await this.g.google({ op: 'livePut', key, rows, plates: JSON.parse(told), log: lines }); } catch { r = { ok: false }; } this.flushing = false;
    if (r.ok === true) { this.tries = 0; paths.forEach((p, i) => { if (this.g.store.get(p) === marks[i]) this.g.store.del(p); }); if (told !== this.g.store.get('told')) this.g.store.put('told', told); if (due) this.g.store.put('backup', String(now)); this.flushAt = this.g.now() + 10_000; }
    else { this.tries++; this.lines.unshift(...lines); if (this.lines.length > 500) this.lines.length = 500; this.flushAt = this.g.now() + Math.min(600_000, 10_000 * 2 ** Math.min(6, this.tries)); }
  }
  /** The alarm rang: nobody may be connected, but something still has to reach Google. */
  async wake(): Promise<void> { this.flushAt = 0; await this.flush(); if (!this.size && this.waiting()) this.g.alarm(Math.min(3600_000, 60_000 * 2 ** Math.min(6, this.tries))); }
}
