// Keeps a competition alive on a server that forgets everything between two requests (0.30.0), like Google Apps Script:
// each request loads the market, brings it up to now, does what was asked and puts it back.
//
//  - The quick copy (cache) may vanish at any time. The safe copy (a row in the owner's spreadsheet) is written about once a
//    minute, and every request since then is in a small safe list. Both together give exactly the same market again,
//    because the market has no hidden chance: same saved state + same requests at the same times = same result.
//  - Only one request at a time may change the market (`turn`). Screens that only look are answered from the quick copy.
import { ArenaHost, type Closed, type Conf, type Cursor, type Reply, type Row, type State, type Who } from './host';
import { arenaBefore } from './history';
import { BREAK_MS, IDLE_MS, ROLE_LIST, SPEEDS, mostCapital, rolesOf, type Role } from './rules';
import { FX_KEYS, MARKETS, dayAt, fxPrefsOf, openDayFrom, sessionAt, type MarketId } from '../markets';

export interface Disk {
  now(): number; random(): number; id(): string;
  cacheGet(k: string): string | null; cachePut(k: string, v: string): void;
  /** Several entries at once. */
  cacheAll(keys: string[]): Record<string, string | null | undefined>; cachePutAll(o: Record<string, string>): void;
  rowGet(path: string): string | null; rowPut(path: string, json: string): void;
  /** The requests since the last safe copy (small and quick to write). */
  logGet(): string | null; logPut(v: string | null): void;
  /** Runs f while nobody else may change the market; null when the turn did not come within `wait` ms. */
  turn<T>(wait: number, f: () => T): T | null;
}
/** What one screen asks: a request (m), what is new since `cur` (null: everything), past competitions. */
export interface Query { m?: Record<string, unknown> | null; cur?: Cursor | null; look?: boolean; past?: boolean; open?: string }
export interface PastItem { id: string; name: string; /** absent: NIFTY (before 0.44.0) */ market?: MarketId; created: number; ended: number; days: number; players: number; winners: { group: string; name: string; ret: number }[]; me: Row | null }
interface Meta { id: string; name: string; st: string; ended: number | null; t: number; step: number; players: number; ask: boolean; codeOn: boolean; speed: number; days: number; day: number; who: Record<string, string>; asks: number; market?: MarketId; gen?: 2; /** it follows the real market; until: when that opens again */ hours?: 'real'; until?: number | null; /** never in an answer: see code() */ code: string }
interface Saved { seq: number; s: State }
type Log = { q: number; w?: Who; m?: Record<string, unknown>; t: number; to?: number }[];

const PIECE = 60_000, SAFE_MS = 60_000, LOG_FULL = 6_000, TICK_MS = 2_400, STATE = 'arena/state', INDEX = 'arena/index';
const readJson = <T,>(v: string | null): T | null => { try { return v ? JSON.parse(v) as T : null; } catch { return null; } };

export class Keeper {
  constructor(private d: Disk) {}

  // ---------------------------------------------------------------- loading and saving
  /** The quick copy lies in one of three places in turn, with a pointer to the newest: a screen that reads while another request writes
   *  still gets one whole copy. */
  private quick(): string | null {
    for (let go = 0; go < 2; go++) {
      const p = readJson<{ at: number; n: number; tag: string }>(this.d.cacheGet('ar:p')); if (!p) return null;
      const keys = Array.from({ length: p.n }, (_, i) => `ar:${p.at}:${i}`), got = this.d.cacheAll(keys); let out = '', ok = true;
      for (const k of keys) { const v = got[k]; if (v == null || v.slice(0, p.tag.length) !== p.tag) { ok = false; break; } out += v.slice(p.tag.length); }
      if (ok) return out;
    }
    return null;
  }
  private quickPut(v: string, now: number) {
    const old = readJson<{ at: number }>(this.d.cacheGet('ar:p')), at = ((old?.at ?? -1) + 1) % 3, tag = now.toString(36) + '|', n = Math.ceil(v.length / PIECE), o: Record<string, string> = {};
    for (let i = 0; i < n; i++) o[`ar:${at}:${i}`] = tag + v.slice(i * PIECE, (i + 1) * PIECE); this.d.cachePutAll(o); this.d.cachePut('ar:p', JSON.stringify({ at, n, tag }));
  }
  private host(s: Saved): ArenaHost { const h = new ArenaHost(s.s); h.seq = s.seq; h.spill = (uid, old) => this.spill(s.s.conf.id, uid, old); return h; }
  /** The market as it was last left; from the safe copy and the list of requests when the quick copy is gone. */
  private load(): ArenaHost | null {
    const quick = readJson<Saved>(this.quick()); if (quick) return this.host(quick);
    const safe = readJson<Saved>(this.d.rowGet(STATE)); if (!safe) return null;
    const h = this.host(safe);
    for (const e of readJson<Log>(this.d.logGet()) ?? []) if (e.q > h.seq) { if (e.to != null) h.waited(e.t, e.to); else if (e.w && e.m) h.req(e.w, e.m, e.t); h.seq = e.q; }
    return h;
  }
  private save(h: ArenaHost, now: number, safe: boolean) {
    const json = JSON.stringify({ seq: h.seq, s: h.dump() } satisfies Saved); this.quickPut(json, now);
    const at = Number(this.d.cacheGet('ar:safe')) || 0; if (safe || now - at > SAFE_MS) { this.d.rowPut(STATE, json); this.d.logPut(null); this.d.cachePut('ar:safe', String(now)); }
    this.meta(h, now);
  }
  private meta(h: ArenaHost, now: number): Meta {
    const s = h.s, who: Record<string, string> = {}; for (const A of Object.values(s.accts)) who[A.uid] = A.out ? '-' + A.out : A.role; for (const a of Object.values(s.asks)) who[a.uid] = '?' + a.role;
    const m: Meta = { id: s.conf.id, name: s.conf.name, st: s.st, ended: s.endedAt, t: now, step: h.step, players: Object.values(s.accts).filter(A => !A.out).length, ask: s.conf.ask, codeOn: s.conf.codeOn, speed: s.clock.speed, days: s.conf.days, day: h.P.k + (h.step ? 1 : 0), ...(s.conf.market ? { market: s.conf.market } : {}), ...(s.conf.gen ? { gen: s.conf.gen } : {}), ...(h.real ? { hours: 'real' as const, until: s.clock.until } : {}), who, asks: Object.keys(s.asks).length + Object.values(s.accts).filter(A => !A.out && A.want).length, code: s.conf.code };
    this.d.cachePut('ar:meta', JSON.stringify(m)); return m;
  }
  private getMeta(): Meta | null { const c = this.d.cacheGet('ar:meta'); if (c === 'none') return null; const m = readJson<Meta>(c); if (m) return m; const h = this.load(); if (h) return this.meta(h, 0); this.d.cachePut('ar:meta', 'none'); return null; }
  /** The code that lets somebody in at this moment, for the registration page. */
  code(): string | null { const m = this.getMeta(); return m && m.codeOn && m.st !== 'ended' ? m.code || null : null; }
  private spill(id: string, uid: string, old: Closed[]) {
    const path = `arena/${id}/trades/${uid}`, had = readJson<Closed[]>(this.d.rowGet(path)) ?? [], ids = new Set(had.map(c => c.id)); this.d.rowPut(path, JSON.stringify([...old.filter(c => !ids.has(c.id)), ...had]));
  }

  // ---------------------------------------------------------------- one request
  serve(w: Who, q: Query): Record<string, unknown> {
    const now = this.d.now();
    if (q.past) return { ok: true, past: this.past(w) };
    if (q.open) return { ok: true, record: this.record(w, q.open) };
    if (q.m?.a === 'create') { const r = this.create(w, q.m, now); return { ok: true, r, ...this.look(w, q, now, null) }; }
    const meta = this.getMeta(); if (!meta) return { ok: true, r: q.m ? { ok: false, msg: 'There is no competition now.' } : undefined, hello: null };
    let h: ArenaHost | null = null, r: Reply | undefined; const inIt = w.admin || !!meta.who[w.uid];
    if (inIt) this.present(w, now);
    if (q.m || (inIt && q.cur !== undefined && meta.st === 'live' && now - meta.t >= TICK_MS)) {
      const got = this.d.turn(q.m ? 15_000 : 50, () => {
        const x = this.load(); if (!x) return null; const log: Log = q.m ? readJson<Log>(this.d.logGet()) ?? [] : []; let safe = false;
        const from = this.idleFrom(now); if (from != null && x.s.st === 'live' && !x.real) { x.waited(from, now); const l2 = q.m ? log : readJson<Log>(this.d.logGet()) ?? []; l2.push({ q: ++x.seq, t: from, to: now }); if (!q.m) this.d.logPut(JSON.stringify(l2)); }
        let a: Reply | undefined;
        if (q.m) {
          const was = x.s.st; a = x.req(w, q.m, now); log.push({ q: ++x.seq, w, m: q.m, t: now }); const t = JSON.stringify(log);
          if (x.s.st === 'ended' && was !== 'ended') { this.archive(x, now); safe = true; } else if (t.length > LOG_FULL) safe = true; else this.d.logPut(t);
        } else { const was = x.s.st; x.tick(now); if (x.s.st === 'ended' && was !== 'ended') { this.archive(x, now); safe = true; } }
        this.save(x, now, safe); return { x, a };
      });
      if (got) { h = got.x; r = got.a; } else if (q.m) r = { ok: false, msg: 'The market is busy at the moment. Nothing was sent; try again.' };
    }
    return { ok: true, ...(r ? { r } : {}), ...this.look(w, q, now, h) };
  }
  /** What this person may see now. Somebody who only looks whether there is a competition does not load the market. */
  private look(w: Who, q: Query, now: number, h: ArenaHost | null): Record<string, unknown> {
    if (q.cur === undefined) { const m = h ? this.meta(h, now) : this.getMeta(); return { hello: m ? this.hello(m, w) : null }; }
    h ??= this.load(); if (!h) return { hello: null };
    h.seen = readJson<Record<string, number>>(this.d.cacheGet('ar:seen')) ?? {};
    const cur = q.cur ?? { G: -1, ver: -1, fn: 0, bn: -1, cid: 0 }, view = h.view(w, cur, now) as { acct?: { state: { closed: Closed[] } } } | null;
    if (view?.acct && !(cur.cid! > 0) && cur.ver !== -2) { const old = readJson<Closed[]>(this.d.rowGet(`arena/${h.s.conf.id}/trades/${w.uid}`)); if (old?.length) { const have = new Set(view.acct.state.closed.map(c => c.id)); view.acct.state.closed.push(...old.filter(c => !have.has(c.id))); } }
    return { hello: h.hello(w), view };
  }
  private hello(m: Meta, w: Who) {
    const x = m.who[w.uid] ?? '', out = x[0] === '-' ? x.slice(1) : null, asked = x[0] === '?' ? x.slice(1) : null; if (m.st === 'ended' && !x && !w.admin) return null;
    return { id: m.id, name: m.name, st: m.st, ended: m.ended, players: m.players, ask: m.ask, codeOn: m.codeOn, speed: m.speed, days: m.days, day: m.day, market: m.market ?? 'nifty', ...(m.gen ? { gen: m.gen } : {}), ...(m.hours ? { hours: m.hours, until: m.until ?? null } : {}), me: x && !out && !asked ? { role: x } : null, asked, out, ...(w.admin ? { asks: m.asks } : {}) };
  }
  private present(w: Who, now: number) { const s = readJson<Record<string, number>>(this.d.cacheGet('ar:seen')) ?? {}; if (now - (s[w.uid] ?? 0) > 8_000) { this.before = Math.max(0, ...Object.values(s)); s[w.uid] = now; this.d.cachePut('ar:seen', JSON.stringify(s)); } }
  /** When somebody was last here before this request. */
  private before = 0;
  private idleFrom(now: number) { return this.before > 0 && now - this.before > IDLE_MS ? this.before + IDLE_MS : null; }

  // ---------------------------------------------------------------- a new competition
  private create(w: Who, m: Record<string, unknown>, now: number): Reply {
    const no = (msg: string): Reply => ({ ok: false, msg }); if (!w.admin) return no('Only the Master can start a competition.');
    const name = String(m.name ?? '').replace(/[\u0000-\u001f\u007f<>"`]/g, '').trim(); if (name.length < 2 || name.length > 40) return no('Give the competition a name of 2 to 40 characters.');
    const market = (m.market == null ? 'nifty' : String(m.market)) as MarketId, def = Object.prototype.hasOwnProperty.call(MARKETS, market) ? MARKETS[market] : null; if (!def) return no('Choose a market.'); const inr = def.money === '₹', real = m.hours === 'real';
    const fx = inr ? undefined : fxPrefsOf(m.fx, def), wrong = fx && FX_KEYS.find(k => (m.fx as Record<string, unknown> | undefined)?.[k] != null && fx[k] !== Number((m.fx as Record<string, unknown>)[k])); if (wrong) return no(`${def.name}: the ${{ rate: 'exchange rate', lot: 'size of a lot', margin: 'margin', fee: 'commission', volume: 'number of contracts a day' }[wrong]} is outside its limits.`);
    const price = Math.round(Number(m.price ?? def.history.to)); if (!(price >= 1000 && price <= 200_000)) return no('Choose a start price between 1,000 and 2,00,000.');
    const speed = real ? 1 : Number(m.speed ?? 1); if (!(SPEEDS as readonly number[]).includes(speed)) return no('Choose 1x, 2x, 5x or 10x.');
    const days = Math.floor(Number(m.days ?? 0)); if (!(days >= 0 && days <= 250)) return no('0 to 250 market days.');
    const R0 = rolesOf(market, fx?.lot, 2), caps = {} as Record<Role, number>, given = (m.caps ?? {}) as Record<string, unknown>; for (const r of ROLE_LIST) { const v = given[r] == null || given[r] === '' ? R0[r].capital : Number(given[r]); if (!(v >= 10_000 && v <= mostCapital(market))) return no(`${R0[r].name}: capital between ₹10,000 and ₹${(mostCapital(market) / 1e7).toLocaleString('en-IN')} crore.`); caps[r] = Math.round(v); }
    const r = this.d.turn(20_000, (): Reply => {
      const old = this.load(); if (old && old.s.st !== 'ended') return no(`${old.s.conf.name} is still ${old.s.st === 'lobby' ? 'waiting to start' : old.s.st}. End it first.`);
      const LET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let code = ''; for (let i = 0; i < 6; i++) code += LET[this.d.random() % LET.length];
      const hseed = (this.d.random() % 2_000_000_000) + 1, start = real || !inr ? sessionAt(def, now).day : openDayFrom(def, dayAt(def, now));      // another market's evening may be this one's morning: the session that comes next, not one that is over
      const conf: Conf = { id: 'a' + this.d.id(), name, seed: this.d.random() || 1, hseed, start, price0: price, lot: inr ? 65 : 1, caps, code, codeOn: m.codeOn !== false, ask: m.ask !== false, breakMs: m.timer === false ? 0 : BREAK_MS, days, created: now, by: w.uid, ...(inr ? { gen: 2 as const } : { market, fx }), ...(real ? { hours: 'real' as const } : {}) };
      const h = ArenaHost.create({ conf, before: arenaBefore(hseed, start, price, 130, conf), now }); h.s.clock.speed = speed; h.spill = (uid, x) => this.spill(conf.id, uid, x);
      const role = m.myRole; if (role && role !== 'none') { const a = h.req(w, { a: 'assign', uid: w.uid, name: w.name, lid: w.lid, role }, now); if (!a.ok) return a; }
      const go = m.go || real ? h.req(w, { a: 'start' }, now) : null; if (go && real) h.tick(now);      // the real market does not wait: such a competition runs from the moment it is made
      this.d.logPut(null); this.d.cachePut('ar:seen', JSON.stringify({ [w.uid]: now })); this.save(h, now, true);
      return { ok: true, msg: real && go?.ok ? `${name} is ready. ${go.msg}` : m.go ? `${name} is running.` : `${name} is ready. Share the code ${code}, then press Start.` };
    });
    return r ?? no('Another request is still running. Try again in a moment.');
  }

  // ---------------------------------------------------------------- what stays after the end
  private archive(h: ArenaHost, now: number) {
    const s = h.s, id = s.conf.id, rows = s.results ?? [], win = rows.filter(r => r.rank === 1 && r.n > 0).map(r => ({ group: r.group, name: r.name, ret: r.ret }));
    const accounts = Object.values(s.accts).map(A => ({ uid: A.uid, name: A.name, id: A.lid, role: A.role, cap: A.cap, gone: A.gone, base: A.base, real: A.real, charges: A.ch, trades: A.n, joined: A.joined, out: A.out ?? null, closed: A.closed }));
    this.d.rowPut(`arena/${id}/end`, JSON.stringify({ id, name: s.conf.name, ...(s.conf.market ? { market: s.conf.market, fx: s.conf.fx } : {}), ...(s.conf.gen ? { gen: s.conf.gen } : {}), hseed: s.conf.hseed, start: s.conf.start, price0: s.conf.price0, last: h.E.d.last, created: s.conf.created, ended: now, days: s.days.map(d => ({ date: d.date, open: d.open, close: d.close })), results: rows, flows: h.flows(), pot: h.pot(), accounts, feed: s.feed }));
    const list = readJson<(Omit<PastItem, 'me'> & { uids: string[] })[]>(this.d.rowGet(INDEX)) ?? [];
    this.d.rowPut(INDEX, JSON.stringify([{ id, name: s.conf.name, ...(s.conf.market ? { market: s.conf.market } : {}), created: s.conf.created, ended: now, days: Math.ceil(h.step / h.W.steps), players: rows.length, winners: win, uids: rows.map(r => r.uid) }, ...list.filter(x => x.id !== id)].slice(0, 200)));
  }
  private past(w: Who): PastItem[] {
    const list = readJson<(Omit<PastItem, 'me'> & { uids: string[] })[]>(this.d.rowGet(INDEX)) ?? [];
    return list.filter(x => w.admin || x.uids.includes(w.uid)).slice(0, 50).map(({ uids, ...x }) => ({ ...x, me: null, mine: uids.includes(w.uid) }));
  }
  /** The record of a finished competition: the ranking, and this person's own trades (the Master sees everybody's). */
  private record(w: Who, id: string) {
    if (!/^a[a-z0-9]{4,16}$/i.test(id)) return null; const e = readJson<{ results: Row[]; accounts: { uid: string; closed: Closed[] }[] } & Record<string, unknown>>(this.d.rowGet(`arena/${id}/end`)); if (!e) return null;
    if (!w.admin && !e.results.some(r => r.uid === w.uid)) return null;
    const accounts = e.accounts.filter(a => w.admin || a.uid === w.uid).map(a => { const old = readJson<Closed[]>(this.d.rowGet(`arena/${id}/trades/${a.uid}`)) ?? [], have = new Set(a.closed.map(c => c.id)); return { ...a, closed: [...a.closed, ...old.filter(c => !have.has(c.id))] }; });
    return { ...e, accounts };
  }
}
