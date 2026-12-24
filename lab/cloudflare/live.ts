// @ts-nocheck: a prototype, not part of the app and not switched on anywhere.
// The live market of a competition in Cloudflare's own runtime (a Durable Object), with the market code of the terminal as it is. See docs/CLOUDFLARE_PLAN.md.
import { DurableObject } from 'cloudflare:workers';
import { ArenaHost } from '../../src/core/arena/host';
import { ROLE_LIST, rolesOf } from '../../src/core/arena/rules';
import { arenaBefore } from '../../src/core/arena/history';
/* eslint-disable */
const NONE = { G: -1, ver: -1, fn: 0, bn: -1, cid: 0, mk: 3 };
export class Market extends DurableObject<any> {
  h: ArenaHost | null = null; seats = new Map<any, { w: any; cur: any }>(); timer: any = null; saved = 0; n = { ticks: 0, late: 0, last: 0, saves: 0, kb: 0 };
  constructor(ctx: any, env: any) {
    super(ctx, env); const q = ctx.storage.sql; q.exec('CREATE TABLE IF NOT EXISTS doc (k TEXT PRIMARY KEY, v TEXT)'); q.exec('CREATE TABLE IF NOT EXISTS log (q INTEGER PRIMARY KEY, j TEXT)');
    const row = [...q.exec('SELECT v FROM doc WHERE k = ?', 'state')][0] as any; if (!row) return;
    const s = JSON.parse(row.v); this.h = new ArenaHost(s.s); this.h.seq = s.seq; for (const e of q.exec('SELECT q, j FROM log WHERE q > ? ORDER BY q', s.seq)) { const x = JSON.parse(e.j); this.h.req(x.w, x.m, x.t); this.h.seq = e.q; }
  }
  async fetch(req: Request) {
    const u = new URL(req.url), now = Date.now();
    if (u.pathname === '/make') {
      const R = rolesOf('nifty', undefined, 2), caps = Object.fromEntries(ROLE_LIST.map(r => [r, R[r].capital])) as any, conf: any = { id: 'c1', name: 'Proto', seed: 77, hseed: 7, start: '2026-12-24', price0: 25500, lot: 65, caps, code: 'TEST-1', codeOn: true, ask: true, breakMs: 60000, days: 0, created: now, by: 'boss', gen: 2 };
      const t = Date.now(); this.h = ArenaHost.create({ conf, before: arenaBefore(7, conf.start, conf.price0, 130, conf), now }); const boss = { uid: 'boss', name: 'Boss', lid: 'B', admin: true };
      for (let k = 0; k < 30; k++) this.h.req(boss, { a: 'assign', uid: 'u' + k, name: 'P' + k, lid: 'L' + k, role: 'big' }, now); this.h.req(boss, { a: 'start' }, now); this.save(now); return Response.json({ ms: Date.now() - t });
    }
    if (u.pathname === '/stats') return Response.json({ ...this.n, seats: this.seats.size, rows: this.ctx.storage.sql.databaseSize, last: this.h?.E.d.last, seq: this.h?.seq, q: this.h?.s.accts.u0 && (this.h.s.accts.u0 as any).pos });
    const [client, server] = Object.values(new (globalThis as any).WebSocketPair()) as any[]; server.accept(); const k = u.searchParams.get('u')!; this.seats.set(server, { w: { uid: 'u' + k, name: 'P' + k, lid: 'L' + k, admin: false }, cur: NONE });
    server.addEventListener('message', (e: any) => this.msg(server, JSON.parse(e.data))); server.addEventListener('close', () => this.seats.delete(server)); this.push(now, server); this.start(); return new Response(null, { status: 101, webSocket: client } as any);
  }
  msg(ws: any, m: any) { const s = this.seats.get(ws); if (!s || !this.h) return; const now = Date.now(), r = this.h.req(s.w, m.m, now); this.ctx.storage.sql.exec('INSERT OR REPLACE INTO log VALUES (?, ?)', ++this.h.seq, JSON.stringify({ w: s.w, m: m.m, t: now })); ws.send(JSON.stringify({ id: m.id, r })); this.push(now, ws); }
  push(now: number, only?: any) { for (const [ws, s] of only ? [[only, this.seats.get(only)!] as const] : this.seats) { const v: any = this.h!.view(s.w, s.cur, now); if (!v) continue; s.cur = v.again ? NONE : { G: v.G, ver: v.acct?.ver ?? s.cur.ver, fn: v.feed?.at(-1)?.n ?? s.cur.fn, bn: v.bn ?? s.cur.bn, cid: 1, mk: 3 }; const j = JSON.stringify({ v }); this.n.kb += j.length / 1024; ws.send(j); } }
  save(now: number) { this.saved = now; this.n.saves++; this.ctx.storage.sql.exec('INSERT OR REPLACE INTO doc VALUES (?, ?)', 'state', JSON.stringify({ seq: this.h!.seq, s: this.h!.dump() })); this.ctx.storage.sql.exec('DELETE FROM log WHERE q <= ?', this.h!.seq); }
  start() { this.timer ??= setInterval(() => { if (!this.h) return; const now = Date.now(); if (this.n.last && now - this.n.last > 300) this.n.late++; this.n.last = now; this.n.ticks++; this.h.tick(now); this.push(now); if (now - this.saved > 5000) this.save(now); if (!this.seats.size) { this.save(now); clearInterval(this.timer); this.timer = null; this.n.last = 0; } }, 200); }
}
export default { fetch(req: Request, env: any) { return env.MARKET.get(env.MARKET.idFromName('one')).fetch(req); } };
