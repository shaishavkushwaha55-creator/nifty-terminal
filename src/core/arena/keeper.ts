// Keeps a competition alive on a server that forgets everything between two requests (0.30.0), like Google Apps Script:
// each request loads the market, brings it up to now, does what was asked and puts it back.
//
//  - The quick copy (cache) may vanish at any time. The safe copy (a row in the owner's spreadsheet) is written about once a
//    minute, and every request since then is in a small safe list. Both together give exactly the same market again,
//    because the market has no hidden chance: same saved state + same requests at the same times = same result.
//  - Only one request at a time may change the market (`turn`). Screens that only look are answered from the quick copy.
//  - Up to three competitions run side by side (0.47.0), each in a place of its own. A request says which one it means (`c`); one from an
//    older screen does not, and gets the one its player is in.
import { ArenaHost, type Closed, type Conf, type Cursor, type Reply, type Row, type State, type Who } from './host';
import { arenaBefore } from './history';
import { BREAK_MS, IDLE_MS, MOST_CUPS, ROLE_LIST, SPEEDS, mostCapital, rolesOf, type Role } from './rules';
import { FX_KEYS, MARKETS, dayAt, fxPrefsOf, openDayFrom, sessionAt, type MarketId } from '../markets';

export interface Disk {
  now(): number; random(): number; id(): string;
  cacheGet(k: string): string | null; cachePut(k: string, v: string): void;
  /** Several entries at once. */
  cacheAll(keys: string[]): Record<string, string | null | undefined>; cachePutAll(o: Record<string, string>): void;
  rowGet(path: string): string | null; rowPut(path: string, json: string): void;
  /** The requests to a competition since its last safe copy (small and quick to write). at: its place. */
  logGet(at: string): string | null; logPut(at: string, v: string | null): void;
  /** Runs f while nobody else may change the market; null when the turn did not come within `wait` ms. */
  turn<T>(wait: number, f: () => T): T | null;
}
/** What one screen asks: a request (m), what is new since `cur` (null: everything), past competitions. */
export interface Query { m?: Record<string, unknown> | null; cur?: Cursor | null; look?: boolean; past?: boolean; open?: string; /** the competition it is about (0.47.0) */ c?: string }
export interface PastItem { id: string; name: string; /** absent: NIFTY (before 0.44.0) */ market?: MarketId; created: number; ended: number; days: number; players: number; winners: { group: string; name: string; ret: number }[]; me: Row | null }
interface Meta { id: string; name: string; st: string; ended: number | null; t: number; step: number; players: number; ask: boolean; codeOn: boolean; speed: number; days: number; day: number; who: Record<string, string>; asks: number; market?: MarketId; gen?: 2; /** it follows the real market; until: when that opens again */ hours?: 'real'; until?: number | null; /** it will, after the market day that is running (0.48.0) */ then?: 'real'; /** never in an answer: see code() */ code: string }
interface Saved { seq: number; s: State }
/** What is known about the safe copy: of which competition, when it was begun, and the last request that is in it. */
interface Safe { id: string; t: number; q: number }
type Log = { q: number; w?: Who; m?: Record<string, unknown>; t: number; to?: number }[];

const PIECE = 60_000, SAFE_MS = 60_000, LOG_FULL = 6_000, TICK_MS = 2_400, INDEX = 'arena/index', DAY_MS = 86_400_000;
/** Where the competitions lie. The first place is the one from before 0.47.0: the competition that lies there goes on untouched. */
const PLACES = Array.from({ length: MOST_CUPS }, (_, i) => (i ? String(i + 1) : ''));
const readJson = <T,>(v: string | null): T | null => { try { return v ? JSON.parse(v) as T : null; } catch { return null; } };
const plain = (c: unknown) => String(c ?? '').trim().toUpperCase();

/** What stays after the end of a competition: its record, and a line in the list of all of them. */
function archive(d: Disk, h: ArenaHost, now: number) {
  const s = h.s, id = s.conf.id, rows = s.results ?? [], win = rows.filter(r => r.rank === 1 && r.n > 0).map(r => ({ group: r.group, name: r.name, ret: r.ret }));
  const accounts = Object.values(s.accts).map(A => ({ uid: A.uid, name: A.name, id: A.lid, role: A.role, cap: A.cap, gone: A.gone, base: A.base, real: A.real, charges: A.ch, trades: A.n, joined: A.joined, out: A.out ?? null, closed: A.closed }));
  d.rowPut(`arena/${id}/end`, JSON.stringify({ id, name: s.conf.name, ...(s.conf.market ? { market: s.conf.market, fx: s.conf.fx } : {}), ...(s.conf.gen ? { gen: s.conf.gen } : {}), hseed: s.conf.hseed, start: s.conf.start, price0: s.conf.price0, last: h.E.d.last, created: s.conf.created, ended: now, days: s.days.map(x => ({ date: x.date, open: x.open, close: x.close })), results: rows, flows: h.flows(), pot: h.pot(), accounts, feed: s.feed }));
  const list = readJson<(Omit<PastItem, 'me'> & { uids: string[] })[]>(d.rowGet(INDEX)) ?? [];
  d.rowPut(INDEX, JSON.stringify([{ id, name: s.conf.name, ...(s.conf.market ? { market: s.conf.market } : {}), created: s.conf.created, ended: now, days: Math.ceil(h.step / h.W.steps), players: rows.length, winners: win, uids: rows.map(r => r.uid) }, ...list.filter(x => x.id !== id)].slice(0, 200)));
}
/** One competition: loading, saving, one request. */
class Place {
  /** Its marks in the quick copy, and the path of its safe copy. */
  private k: string; private state: string;
  constructor(private d: Disk, readonly at: string) { this.k = 'ar' + at; this.state = 'arena/state' + (at && '/' + at); }

  // ---------------------------------------------------------------- loading and saving
  /** The quick copy lies in one of three places in turn, with a pointer to the newest: a screen that reads while another request writes
   *  still gets one whole copy. */
  private quick(): string | null {
    for (let go = 0; go < 2; go++) {
      const p = readJson<{ at: number; n: number; tag: string }>(this.d.cacheGet(this.k + ':p')); if (!p) return null;
      const keys = Array.from({ length: p.n }, (_, i) => `${this.k}:${p.at}:${i}`), got = this.d.cacheAll(keys); let out = '', ok = true;
      for (const k of keys) { const v = got[k]; if (v == null || v.slice(0, p.tag.length) !== p.tag) { ok = false; break; } out += v.slice(p.tag.length); }
      if (ok) return out;
    }
    return null;
  }
  private quickPut(v: string, now: number) {
    const old = readJson<{ at: number }>(this.d.cacheGet(this.k + ':p')), at = ((old?.at ?? -1) + 1) % 3, tag = now.toString(36) + '|', n = Math.ceil(v.length / PIECE), o: Record<string, string> = {};
    for (let i = 0; i < n; i++) o[`${this.k}:${at}:${i}`] = tag + v.slice(i * PIECE, (i + 1) * PIECE); this.d.cachePutAll(o); this.d.cachePut(this.k + ':p', JSON.stringify({ at, n, tag }));
  }
  private host(s: Saved): ArenaHost { const h = new ArenaHost(s.s); h.seq = s.seq; h.spill = (uid, old) => this.spill(s.s.conf.id, uid, old); return h; }
  /** The market as it was last left; from the safe copy and the list of requests when the quick copy is gone. */
  load(): ArenaHost | null {
    const quick = readJson<Saved>(this.quick()); if (quick) return this.host(quick);
    const safe = readJson<Saved>(this.d.rowGet(this.state)); if (!safe) return null;
    const h = this.host(safe);
    for (const e of readJson<Log>(this.d.logGet(this.at)) ?? []) if (e.q > h.seq) { if (e.to != null) h.waited(e.t, e.to); else if (e.w && e.m) h.req(e.w, e.m, e.t); h.seq = e.q; }
    return h;
  }
  private safe(): Safe { const v = readJson<Safe | number>(this.d.cacheGet(this.k + ':safe')); return typeof v === 'number' ? { id: '', t: v, q: -1 } : v ?? { id: '', t: 0, q: -1 }; }
  private safePut(id: string, t: number, q: number) { this.d.cachePut(this.k + ':safe', JSON.stringify({ id, t, q } satisfies Safe)); }
  /** The quick copy, now. The safe copy takes Google one to three seconds: when it is due (S: the last one) it comes back as a job for after the turn, so
   *  that nobody waits for it (0.47.0; before, every order that came in that moment did). Until it is written the list of requests goes back to the one
   *  before it. safe: at once and within the turn, for a beginning, an end, or a list that is full. */
  save(h: ArenaHost, now: number, safe: boolean, S?: Safe): (() => void) | null {
    const id = h.s.conf.id, q = h.seq, json = JSON.stringify({ seq: q, s: h.dump() } satisfies Saved); this.quickPut(json, now); this.meta(h, now);
    if (safe) { this.d.rowPut(this.state, json); this.d.logPut(this.at, null); this.safePut(id, now, q); return null; }
    if (!S) return null; this.safePut(id, now, S.id === id ? S.q : -1);
    return () => {
      this.d.rowPut(this.state, json); const n = this.safe(); if (n.id === id && n.q <= q) { this.safePut(id, now, q); return; }
      if (!this.d.turn(20_000, () => { const x = this.load(); if (x) this.save(x, this.d.now(), true); return true; })) this.safePut('', 0, -1);      // a newer safe copy came in between (the end, another competition), and this one may lie on top of it: once more, now or with the next request
    };
  }
  private meta(h: ArenaHost, now: number): Meta {
    const s = h.s, who: Record<string, string> = {}; for (const A of Object.values(s.accts)) who[A.uid] = A.out ? '-' + A.out : A.role; for (const a of Object.values(s.asks)) who[a.uid] = '?' + a.role;
    const m: Meta = { id: s.conf.id, name: s.conf.name, st: s.st, ended: s.endedAt, t: now, step: h.step, players: Object.values(s.accts).filter(A => !A.out).length, ask: s.conf.ask, codeOn: s.conf.codeOn, speed: s.clock.speed, days: s.conf.days, day: h.P.k + (h.step ? 1 : 0), ...(s.conf.market ? { market: s.conf.market } : {}), ...(s.conf.gen ? { gen: s.conf.gen } : {}), ...(h.real ? { hours: 'real' as const, until: s.clock.until } : s.clock.own ? { then: 'real' as const } : {}), who, asks: Object.keys(s.asks).length + Object.values(s.accts).filter(A => !A.out && A.want).length, code: s.conf.code };
    this.d.cachePut(this.k + ':meta', JSON.stringify(m)); return m;
  }
  /** What stands on its door. got: what the quick copy has there, when it was asked for already. */
  getMeta(got?: string | null): Meta | null { const c = got === undefined ? this.d.cacheGet(this.door) : got; if (c === 'none') return null; const m = readJson<Meta>(c); if (m) return m; const h = this.load(); if (h) return this.meta(h, 0); this.d.cachePut(this.door, 'none'); return null; }
  get door() { return this.k + ':meta'; }
  private spill(id: string, uid: string, old: Closed[]) {
    const path = `arena/${id}/trades/${uid}`, had = readJson<Closed[]>(this.d.rowGet(path)) ?? [], ids = new Set(had.map(c => c.id)); this.d.rowPut(path, JSON.stringify([...old.filter(c => !ids.has(c.id)), ...had]));
  }

  // ---------------------------------------------------------------- one request
  serve(w: Who, q: Query, meta: Meta, now: number): Record<string, unknown> {
    let h: ArenaHost | null = null, r: Reply | undefined; const inIt = w.admin || !!meta.who[w.uid];
    if (inIt) this.present(w, now);
    if (q.m || (inIt && q.cur !== undefined && meta.st === 'live' && now - meta.t >= TICK_MS)) {
      const got = this.d.turn(q.m ? 15_000 : 50, () => {
        const x = this.load(); if (!x) return null; const S = this.safe(), since = () => (readJson<Log>(this.d.logGet(this.at)) ?? []).filter(e => S.id !== x.s.conf.id || e.q > S.q), log: Log = q.m ? since() : []; let safe = false, full = 0;
        const idle = this.idleFrom(now), from = idle == null ? null : idle + x.alone; if (from != null && from < now && x.s.st === 'live' && !x.real) { x.waited(from, now); const l2 = q.m ? log : since(); l2.push({ q: ++x.seq, t: from, to: now }); if (!q.m) this.d.logPut(this.at, JSON.stringify(l2)); }
        let a: Reply | undefined;
        if (q.m) {
          const was = x.s.st; a = x.req(w, q.m, now); log.push({ q: ++x.seq, w, m: q.m, t: now }); const t = JSON.stringify(log);
          if (x.s.st === 'ended' && was !== 'ended') { archive(this.d, x, now); safe = true; } else if (t.length > LOG_FULL) safe = true; else { this.d.logPut(this.at, t); full = t.length / LOG_FULL; }
        } else { const was = x.s.st; x.tick(now); if (x.s.st === 'ended' && was !== 'ended') { archive(this.d, x, now); safe = true; } }
        const age = now - S.t, due = age > (q.m ? 2 : 1) * SAFE_MS || (full > 0.5 && age > SAFE_MS / 6);      // a look does it, not an order, as long as somebody looks
        return { x, a, after: this.save(x, now, safe, due ? S : undefined) };
      });
      if (got) { h = got.x; r = got.a; try { got.after?.(); } catch { /* the list still has everything; the next one comes in a minute */ } } else if (q.m) r = { ok: false, msg: 'The market is busy at the moment. Nothing was sent; try again.' };
    }
    return { ok: true, ...(r ? { r } : {}), ...this.look(w, q, now, h) };
  }
  /** What this person may see now. Somebody who only looks whether there is a competition does not load the market. */
  look(w: Who, q: Query, now: number, h: ArenaHost | null): Record<string, unknown> {
    if (q.cur === undefined) { const m = h ? this.meta(h, now) : this.getMeta(); return { hello: m ? this.hello(m, w) : null }; }
    h ??= this.load(); if (!h) return { hello: null };
    h.seen = readJson<Record<string, number>>(this.d.cacheGet(this.k + ':seen')) ?? {};
    const cur = q.cur ?? { G: -1, ver: -1, fn: 0, bn: -1, cid: 0 }, view = h.view(w, cur, now) as { acct?: { state: { closed: Closed[] } } } | null;
    if (view?.acct && !(cur.cid! > 0) && cur.ver !== -2) { const old = readJson<Closed[]>(this.d.rowGet(`arena/${h.s.conf.id}/trades/${w.uid}`)); if (old?.length) { const have = new Set(view.acct.state.closed.map(c => c.id)); view.acct.state.closed.push(...old.filter(c => !have.has(c.id))); } }
    return { hello: h.hello(w), view };
  }
  hello(m: Meta, w: Who) {
    const x = m.who[w.uid] ?? '', out = x[0] === '-' ? x.slice(1) : null, asked = x[0] === '?' ? x.slice(1) : null; if (m.st === 'ended' && !x && !w.admin) return null;
    return { id: m.id, name: m.name, st: m.st, ended: m.ended, players: m.players, ask: m.ask, codeOn: m.codeOn, speed: m.speed, days: m.days, day: m.day, market: m.market ?? 'nifty', ...(m.gen ? { gen: m.gen } : {}), ...(m.hours ? { hours: m.hours, until: m.until ?? null } : m.then ? { then: m.then } : {}), me: x && !out && !asked ? { role: x } : null, asked, out, ...(w.admin ? { asks: m.asks } : {}) };
  }
  private present(w: Who, now: number) { const s = readJson<Record<string, number>>(this.d.cacheGet(this.k + ':seen')) ?? {}; if (now - (s[w.uid] ?? 0) > 8_000) { this.before = Math.max(0, ...Object.values(s)); s[w.uid] = now; this.d.cachePut(this.k + ':seen', JSON.stringify(s)); } }
  /** When somebody was last here before this request. */
  private before = 0;
  private idleFrom(now: number) { return this.before > 0 && now - this.before > IDLE_MS ? this.before + IDLE_MS : null; }
  /** A new competition moves in. */
  begin(w: Who, conf: Conf, h: ArenaHost, now: number) { h.spill = (uid, x) => this.spill(conf.id, uid, x); this.d.logPut(this.at, null); this.d.cachePut(this.k + ':seen', JSON.stringify({ [w.uid]: now })); this.save(h, now, true); }
}

export class Keeper {
  private places: Place[];
  constructor(private d: Disk) { this.places = PLACES.map(p => new Place(d, p)); }
  /** What stands on the door of every place. */
  private doors(): (Meta | null)[] { const got = this.d.cacheAll(this.places.map(p => p.door)); return this.places.map(p => p.getMeta(got[p.door] ?? null)); }
  /** The codes that let somebody in at this moment, for the registration page. */
  codes(): string[] { return this.doors().flatMap(m => (m && m.codeOn && m.st !== 'ended' && m.code ? [m.code] : [])); }
  /** The place that a request is about: the competition it names, the one that its code opens, else the one that this person is in, or the one that runs. */
  private pick(w: Who, q: Query, M: (Meta | null)[]): number {
    if (q.c) return M.findIndex(m => m?.id === q.c); const code = q.m?.a === 'join' ? plain(q.m.code) : ''; if (code) { const i = M.findIndex(m => m && m.st !== 'ended' && m.codeOn && m.code === code); if (i >= 0) return i; }
    const near = (m: Meta | null) => { if (!m) return 9; const x = m.who[w.uid] ?? '', mine = x && x[0] !== '-' && x[0] !== '?'; return m.st === 'ended' ? (mine ? 4 : 5) : mine ? 0 : x[0] === '?' ? 1 : x ? 2 : 3; };
    let best = -1; M.forEach((m, i) => { if (m && (best < 0 || near(m) < near(M[best]))) best = i; }); return best;
  }
  /** Every competition that this person can open or join, and those that ended in the last 24 hours. */
  private list(w: Who, now: number, M: (Meta | null)[], at = -1, served?: unknown) {
    return M.flatMap((m, i) => { if (i === at && served) return [served]; const h = m && !(m.st === 'ended' && now - (m.ended ?? 0) > DAY_MS) ? this.places[i].hello(m, w) : null; return h ? [h] : []; });
  }

  // ---------------------------------------------------------------- one request
  serve(w: Who, q: Query): Record<string, unknown> {
    const now = this.d.now();
    if (q.past) return { ok: true, past: this.past(w) };
    if (q.open) return { ok: true, record: this.record(w, q.open) };
    const M = this.doors(); let i: number, made: Reply | undefined;
    if (q.m?.a === 'create') { const [r, p] = this.create(w, q.m, now, M); made = r; i = p ? this.places.indexOf(p) : this.pick(w, q, M); if (p) M[i] = p.getMeta(); } else i = this.pick(w, q, M);
    const m = M[i]; if (!m) return { ok: true, r: made ?? (q.m ? { ok: false, msg: q.c ? 'This competition is over.' : 'There is no competition now.' } : undefined), hello: null, cups: this.list(w, now, M) };
    const a = made ? { ok: true, r: made, ...this.places[i].look(w, q, now, null) } : this.places[i].serve(w, q, m, now); return { ...a, cups: this.list(w, now, M, i, (a as { hello?: unknown }).hello) };
  }

  // ---------------------------------------------------------------- a new competition
  private create(w: Who, m: Record<string, unknown>, now: number, M: (Meta | null)[]): [Reply, Place | null] {
    let at: Place | null = null; const no = (msg: string): Reply => ({ ok: false, msg }), r = ((): Reply => {
    if (!w.admin) return no('Only the Master can start a competition.');
    const name = String(m.name ?? '').replace(/[\u0000-\u001f\u007f<>"`]/g, '').trim(); if (name.length < 2 || name.length > 40) return no('Give the competition a name of 2 to 40 characters.');
    const market = (m.market == null ? 'nifty' : String(m.market)) as MarketId, def = Object.prototype.hasOwnProperty.call(MARKETS, market) ? MARKETS[market] : null; if (!def) return no('Choose a market.'); const inr = def.money === '₹', real = m.hours === 'real';
    const fx = inr ? undefined : fxPrefsOf(m.fx, def), wrong = fx && FX_KEYS.find(k => (m.fx as Record<string, unknown> | undefined)?.[k] != null && fx[k] !== Number((m.fx as Record<string, unknown>)[k])); if (wrong) return no(`${def.name}: the ${{ rate: 'exchange rate', lot: 'size of a lot', margin: 'margin', fee: 'commission', volume: 'number of contracts a day' }[wrong]} is outside its limits.`);
    const price = Math.round(Number(m.price ?? def.history.to)); if (!(price >= 1000 && price <= 200_000)) return no('Choose a start price between 1,000 and 2,00,000.');
    const speed = real ? 1 : Number(m.speed ?? 1); if (!(SPEEDS as readonly number[]).includes(speed)) return no('Choose 1x, 2x, 5x or 10x.');
    const days = Math.floor(Number(m.days ?? 0)); if (!(days >= 0 && days <= 250)) return no('0 to 250 market days.');
    const R0 = rolesOf(market, fx?.lot, 2), caps = {} as Record<Role, number>, given = (m.caps ?? {}) as Record<string, unknown>; for (const r of ROLE_LIST) { const v = given[r] == null || given[r] === '' ? R0[r].capital : Number(given[r]); if (!(v >= 10_000 && v <= mostCapital(market))) return no(`${R0[r].name}: capital between ₹10,000 and ₹${(mostCapital(market) / 1e7).toLocaleString('en-IN')} crore.`); caps[r] = Math.round(v); }
    const r = this.d.turn(20_000, (): Reply => {
      const run = M.filter(x => x && x.st !== 'ended'), since = (i: number) => M[i]?.ended ?? 0, free = this.places.map((_, i) => i).filter(i => M[i]?.st == null || M[i]!.st === 'ended').sort((a, b) => since(a) - since(b) || a - b).map(i => this.places[i]).find(p => { const h = p.load(); return !h || h.s.st === 'ended'; }); if (!free)      // an empty place, else the one whose competition ended longest ago: the results of the last one stay on everybody's screen for a day
        return no(`${run.length} competitions are running, the most at the same time: ${run.map(x => x!.name).join(', ')}. End one of them first.`);
      if (run.some(x => x!.name.toLowerCase() === name.toLowerCase())) return no(`${name} is running already. Choose another name.`);
      const LET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let code = ''; for (let i = 0; i < 6; i++) code += LET[this.d.random() % LET.length];
      const hseed = (this.d.random() % 2_000_000_000) + 1, start = real || !inr ? sessionAt(def, now).day : openDayFrom(def, dayAt(def, now));      // another market's evening may be this one's morning: the session that comes next, not one that is over
      const conf: Conf = { id: 'a' + this.d.id(), name, seed: this.d.random() || 1, hseed, start, price0: price, lot: inr ? 65 : 1, caps, code, codeOn: m.codeOn !== false, ask: m.ask !== false, breakMs: m.timer === false ? 0 : BREAK_MS, days, created: now, by: w.uid, ...(inr ? { gen: 2 as const } : { market, fx }), ...(real ? { hours: 'real' as const } : m.alone === true ? { alone: true as const } : {}) };
      const h = ArenaHost.create({ conf, before: arenaBefore(hseed, start, price, 130, conf), now }); h.s.clock.speed = speed;
      const role = m.myRole; if (role && role !== 'none') { const a = h.req(w, { a: 'assign', uid: w.uid, name: w.name, lid: w.lid, role }, now); if (!a.ok) return a; }
      const go = m.go || real ? h.req(w, { a: 'start' }, now) : null; if (go && real) h.tick(now);      // the real market does not wait: such a competition runs from the moment it is made
      free.begin(w, conf, h, now); at = free;
      return { ok: true, msg: real && go?.ok ? `${name} is ready. ${go.msg}` : m.go ? `${name} is running.` : `${name} is ready. Share the code ${code}, then press Start.` };
    });
    return r ?? no('Another request is still running. Try again in a moment.'); })(); return [r, at];
  }

  // ---------------------------------------------------------------- what stays after the end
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
