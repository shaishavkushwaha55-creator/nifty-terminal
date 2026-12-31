// A competition on a server that forgets everything between two requests (0.30.0): Google's cache may vanish at any time, requests may come
// twice. The market, every account and every answer must be the same as on a server that never forgets.
import { describe, expect, it } from 'vitest';
import { Keeper, type Disk } from '../src/core/arena/keeper';
import { ArenaHost, type Who } from '../src/core/arena/host';

/* eslint-disable @typescript-eslint/no-explicit-any */
function server(seed = 99) {
  let r = seed, idn = 0; const log = new Map<string, string>(); const rnd = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; };
  const cache = new Map<string, string>(), rows = new Map<string, string>(), S = { t: Date.UTC(2026, 11, 22, 15), free: true, writes: 0, /** somebody has the turn */ held: false, /** what others do while a row is on its way to the sheet, outside a turn */ during: null as ((path: string) => void) | null, long: 0 };
  const disk: Disk = {
    now: () => S.t, random: () => Math.floor(rnd() * 4294967296), id: () => 'id' + (1000 + idn++), cacheGet: k => cache.get(k) ?? null,
    cachePut: (k, v) => { if (Buffer.byteLength(v) > 100_000) throw new Error('cache value too large ' + k); cache.set(k, v); }, cacheAll: ks => Object.fromEntries(ks.map(k => [k, cache.get(k)])), cachePutAll: o => { for (const k in o) disk.cachePut(k, o[k]); },
    rowGet: p => rows.get(p) ?? null, rowPut: (p, j) => { S.writes++; if (S.held) { if (/^arena\/state/.test(p)) S.long++; } else S.during?.(p); rows.set(p, j); }, logGet: at => log.get(at) ?? null, logPut: (at, v) => { if (v && v.length > 9000) throw new Error('log too long ' + v.length); if (v == null) log.delete(at); else log.set(at, v); }, turn: (_w, f) => { if (!S.free || S.held) return null; S.held = true; try { return f(); } finally { S.held = false; } }
  };
  return { S, cache, rows, rnd, getLog: (at = '') => log.get(at) ?? null, disk, ask: (w: Who, q: any): any => new Keeper(disk).serve(w, q) };
}
const boss: Who = { uid: 'admin', name: 'Boss', lid: 'SHAI0412', admin: true }, U: Who[] = ['a', 'b', 'c'].map((x, i) => ({ uid: 'p' + x, name: 'Player ' + x, lid: 'ABCD000' + i, admin: false })), stranger: Who = { uid: 'pz', name: 'Stranger', lid: 'ZZZZ0000', admin: false };

/** A screen that has nothing yet. */
const ALL = { G: -1, ver: -1, fn: 0, bn: -1, cid: 0, mk: 5 };
describe('a competition on a forgetful server', () => {
  it('who may do what before and after it is created; the secret seed never leaves the server', () => {
    const s = server(); expect(s.ask(stranger, {})).toEqual({ ok: true, r: undefined, hello: null, cups: [] }); expect(s.ask(U[0], { m: { a: 'join' } }).r).toEqual({ ok: false, msg: 'There is no competition now.' }); expect(s.ask(U[0], { m: { a: 'create', name: 'Mine' } }).r.ok).toBe(false);
    for (const bad of [{ name: 'x' }, { name: 'Cup', price: 5 }, { name: 'Cup', speed: 3 }, { name: 'Cup', days: 999 }, { name: 'Cup', caps: { retail: 5 } }]) expect(s.ask(boss, { m: { a: 'create', ...bad } }).r.ok).toBe(false);
    const c = s.ask(boss, { m: { a: 'create', name: 'December Cup', price: 24100, speed: 5, days: 2, myRole: 'lab', go: true, caps: { retail: 1e6 } } }); expect(c.r).toEqual({ ok: true, msg: 'December Cup is running.' }); expect(c.hello).toMatchObject({ name: 'December Cup', st: 'live', players: 1, speed: 5, days: 2, me: { role: 'lab' } });
    expect(s.ask(boss, { m: { a: 'create', name: 'December cup' } }).r.msg).toMatch(/is running already/);
    const saved = JSON.parse(s.rows.get('arena/state')!).s.conf; expect(s.ask(stranger, {}).hello).toMatchObject({ name: 'December Cup', me: null }); expect(s.ask(stranger, { cur: ALL }).view).toBeNull();
    const j = s.ask(U[0], { m: { a: 'join', code: saved.code.toLowerCase() } }); expect(j.r.ok).toBe(true); expect(j.r.msg).toContain('₹10,00,000'); expect(s.ask(U[1], { m: { a: 'join', role: 'hedge' } }).hello).toMatchObject({ me: null, asked: 'hedge' }); expect(s.ask(boss, {}).hello.asks).toBe(1);
    s.S.t += 60_000; const all = JSON.stringify([s.ask(U[0], { cur: ALL }), s.ask(boss, { cur: ALL }), s.ask(stranger, { cur: ALL }), s.ask(boss, { past: true })]); expect(all).not.toContain(String(saved.seed)); expect(all).toContain(String(saved.hseed)); expect(JSON.stringify(s.ask(U[0], { cur: ALL }))).not.toContain(saved.code);      // the code is the Master's to give
  });

  it('forgetting at random moments and requests that come twice: the same market and the same accounts as a server that never forgets', () => {
    const s = server(7); s.ask(boss, { m: { a: 'create', name: 'December Cup', price: 24100, speed: 5, days: 1, go: true } }); const code = JSON.parse(s.rows.get('arena/state')!).s.conf.code;
    s.ask(U[0], { m: { a: 'join', code } }); s.ask(U[1], { m: { a: 'join', role: 'hedge' } }); s.ask(U[2], { m: { a: 'join', role: 'maker' } }); s.ask(boss, { m: { a: 'approve', uid: 'pb', role: 'hedge' } }); s.ask(boss, { m: { a: 'approve', uid: 'pc', role: 'maker', cap: 5e7 } });
    const st = JSON.parse(s.rows.get('arena/state')!), twin = new ArenaHost(st.s); for (const e of JSON.parse(s.getLog() ?? '[]')) if (e.q > st.seq) twin.req(e.w, e.m, e.t);
    const cur: any = {}; let n = 0, lost = 0, twice = 0, ended = false, between = 0; s.S.long = 0;
    const both = (w: Who, m: any) => { m.rid = 'r' + n++; const a = s.ask(w, { m, cur: cur[w.uid] ?? ALL }), b = twin.req(w, m, s.S.t); expect(a.r).toEqual(b); if (s.rnd() < 0.25) { twice++; expect(s.ask(w, { m }).r).toEqual(a.r); twin.req(w, m, s.S.t); } };
    both(U[2], { a: 'tool', t: 'quotes', gap: 3, size: 10, levels: 2, max: 100 });
    const others = (p: string) => { if (p !== 'arena/state' || ended) return; s.S.during = null; s.S.t += 900; both(U[between++ % 2], { a: 'order', o: { inst: { type: 'FUT' }, side: between % 3 ? 1 : -1, lots: 2, type: 'MKT' } }); if (between % 5 === 0) s.cache.clear(); s.S.during = others; }; s.S.during = others;      // the safe copy takes Google a second or more: somebody trades in that moment (0.47.0)
    for (let i = 0; i < 9000 && !ended; i++) {
      s.S.t += 700; const w = [boss, ...U][i % 4], a = s.ask(w, { cur: cur[w.uid] ?? ALL }); if (a.view) { const c = cur[w.uid]; cur[w.uid] = a.view.again ? undefined : { G: a.view.G, ver: a.view.acct?.ver ?? c?.ver ?? -1, fn: a.view.feed?.at(-1)?.n ?? c?.fn ?? 0, bn: a.view.bn ?? c?.bn ?? -1, cid: 1, mk: 5 }; ended = a.view.st === 'ended'; }
      if (s.rnd() < 0.04 && !ended) { const S = twin.E.d.last, p = U[i % 3], x = s.rnd(); if (x < 0.6) both(p, { a: 'order', o: { inst: s.rnd() < 0.5 ? { type: 'FUT' } : { type: s.rnd() < 0.5 ? 'CE' : 'PE', K: Math.round(S / 50) * 50, exp: twin.P.expiries()[0].d }, side: s.rnd() < 0.6 ? 1 : -1, lots: 1 + Math.floor(s.rnd() * 12), type: 'MKT' } }); else both(p, x < 0.8 ? { a: 'exitAll' } : { a: 'adv', k: s.rnd() < 0.5 ? 'twap' : 'vwap', side: s.rnd() < 0.5 ? 1 : -1, lots: 40, mins: 12 }); }
      if (s.rnd() < 0.01) { s.cache.clear(); lost++; } if (s.rnd() < 0.002) { both(boss, { a: 'pause' }); s.S.t += 5000; both(boss, { a: 'resume' }); }
    }
    expect(ended).toBe(true); expect(lost).toBeGreaterThan(20); expect(twice).toBeGreaterThan(10); expect(between).toBeGreaterThan(20); expect(s.S.long).toBeLessThan(between / 4); twin.tick(s.S.t); const h = JSON.parse(s.rows.get('arena/state')!).s, t = twin.dump() as any;
    for (const d of [h, t]) for (const A of Object.values(d.accts) as any[]) A.closed = A.closed.slice(0, 30); for (const k of Object.keys(t)) expect(JSON.stringify(h[k]), k).toBe(JSON.stringify(t[k])); expect(twin.leak()).toBeCloseTo(0, 4);
    // what stays: the ranking for everybody who played, own trades for a player, everybody's for the Master
    const past = s.ask(U[0], { past: true }).past; expect(past).toHaveLength(1); expect(past[0]).toMatchObject({ name: 'December Cup', mine: true, players: 3 }); expect(s.ask(stranger, { past: true }).past).toEqual([]); const rec = s.ask(U[0], { open: past[0].id }).record; expect(rec.accounts.map((a: any) => a.uid)).toEqual(['pa']); expect(rec.results).toHaveLength(3); expect(s.ask(boss, { open: past[0].id }).record.accounts).toHaveLength(3); expect(s.ask(stranger, { open: past[0].id }).record).toBeNull();
    expect(s.ask(boss, { m: { a: 'create', name: 'Second Cup' } }).r.ok).toBe(true);
  }, 60_000);

  it('the end, or another competition in its place, while the safe copy is on its way: the newer one counts; a copy that fails comes again', () => {
    const s = server(8), start = (name: string) => s.ask(boss, { m: { a: 'create', name, go: true, myRole: 'retail' } }).hello.id as string, state = () => JSON.parse(s.rows.get('arena/state')!).s, a = start('One'); start('Two'); start('Three');
    const late = (c: string, f: () => void) => { s.S.t += 61_000; let did = false; s.S.during = p => { if (p !== 'arena/state' || did) return; did = true; s.S.during = null; s.S.t += 1500; f(); }; const r = s.ask(boss, { c, cur: ALL }); expect(did).toBe(true); expect(r.view.name).toBeTruthy(); s.cache.clear(); };
    late(a, () => expect(s.ask(boss, { c: a, m: { a: 'end' } }).r.ok).toBe(true)); expect([state().conf.name, state().st]).toEqual(['One', 'ended']); expect(s.ask(boss, {}).cups.map((h: any) => [h.name, h.st])).toEqual([['One', 'ended'], ['Two', 'live'], ['Three', 'live']]);
    const d = start('Four'); let e = ''; late(d, () => { s.ask(boss, { c: d, m: { a: 'end' } }); e = start('Five'); }); expect([state().conf.name, state().st]).toEqual(['Five', 'live']); expect(s.ask(boss, {}).cups.map((h: any) => h.name)).toEqual(['Five', 'Two', 'Three']);
    // Google refuses the write: the player's own request is done all the same, and the next look writes it
    s.S.t += 30_000; const buy = { a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' } }; expect(s.ask(boss, { c: e, m: buy }).r.ok).toBe(true); s.S.t += 61_000; s.S.during = () => { throw new Error('Service Spreadsheets timed out'); }; expect(s.ask(boss, { c: e, cur: ALL })).toMatchObject({ ok: true, view: { name: 'Five' } }); const was = s.rows.get('arena/state'); s.S.during = null;
    s.cache.clear(); expect(s.ask(boss, { c: e, cur: ALL }).view.acct.state.pos.FUT.q).toBe(65); s.S.t += 61_000; s.ask(boss, { c: e, cur: ALL }); expect(s.rows.get('arena/state')).not.toBe(was); expect(s.ask(boss, { c: e, m: buy }).r.ok).toBe(true); expect(JSON.parse(s.getLog()!)).toHaveLength(1);      // what the safe copy has is no longer in the list
  });

  it('nobody connected for 15 minutes: the market waits, and says so', () => {
    const s = server(3); s.ask(boss, { m: { a: 'create', name: 'Night Cup', go: true, myRole: 'retail' } }); s.S.t += 30_000; const g = s.ask(boss, { cur: ALL }).view.G; s.S.t += 5 * 3_600_000; const v = s.ask(boss, { cur: ALL }).view; expect(v.G - g).toBeLessThanOrEqual(15 * 20 + 2); expect(v.G).toBeGreaterThan(g); expect(v.feed.at(-1).text).toMatch(/^The market waited 5 hours: nobody was connected\.$/); s.S.t += 6000; expect(s.ask(boss, { cur: ALL }).view.G - v.G).toBeLessThanOrEqual(3);
  });

  it('while another request holds the market: screens still get the last picture, an order is not lost silently', () => {
    const s = server(4); s.ask(boss, { m: { a: 'create', name: 'Busy Cup', go: true, myRole: 'retail' } }); s.S.t += 9000; s.ask(boss, { cur: ALL }); s.S.t += 9000; s.S.free = false; expect(s.ask(boss, { cur: ALL }).view.G).toBeGreaterThan(0); const o = s.ask(boss, { m: { a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' } }, cur: ALL }); expect(o.r).toEqual({ ok: false, msg: 'The market is busy at the moment. Nothing was sent; try again.' });
  });
});

describe('several competitions at the same time (0.47.0)', () => {
  const make = (s: ReturnType<typeof server>, name: string, more = {}, w = boss) => s.ask(w, { m: { a: 'create', name, go: true, myRole: 'retail', ...more } }), fut = (lots = 1, side = 1) => ({ a: 'order', o: { inst: { type: 'FUT' }, side, lots, type: 'MKT' } });
  const two = () => { const s = server(21), a = make(s, 'December Cup').hello.id as string, b = make(s, 'Nasdaq Cup', { market: 'nas100' }).hello.id as string, code = (c: string) => s.ask(boss, { c, cur: ALL }).view.master.code as string; return { s, a, b, code }; };
  it('NIFTY and NAS100 side by side: each has its own market, accounts, code and news', () => {
    const { s, a, b, code } = two(); expect(a).not.toBe(b); expect(code(a)).not.toBe(code(b)); expect(new Set(new Keeper(s.disk).codes())).toEqual(new Set([code(a), code(b)]));
    expect(s.ask(U[0], { m: { a: 'join', code: code(b) } }).hello).toMatchObject({ id: b, name: 'Nasdaq Cup', market: 'nas100', me: { role: 'retail' } });      // a code opens its own competition
    expect(s.ask(U[0], { c: a, m: { a: 'join', code: code(a).toLowerCase() } }).hello).toMatchObject({ id: a, me: { role: 'retail' } }); s.S.t += 6000;
    const o = s.ask(U[0], { c: a, m: fut(), cur: ALL }); expect(o.r.ok, o.r.msg).toBe(true); expect(Object.keys(o.view.acct.state.pos)).toEqual(['FUT']); const v = s.ask(U[0], { c: b, cur: ALL }).view; expect(v.acct.state.pos).toEqual({}); expect(v.mp).toMatchObject({ id: b, market: 'nas100' }); expect(JSON.stringify(v.feed)).not.toContain('December'); expect(o.view.mp.market).toBeUndefined();
    expect(s.ask(U[0], { c: b, m: fut(0.5) }).r.ok).toBe(true); s.S.t += 3000; expect(s.ask(U[0], { c: a, cur: ALL }).view.acct.state.pos.FUT.q).toBe(65);
  });
  it('everybody gets the list of all of them with every answer, and no secret with it', () => {
    const { s, a, b, code } = two(); s.ask(U[0], { m: { a: 'join', code: code(a) } }); s.ask(U[1], { c: b, m: { a: 'join', role: 'hedge' } }); const l = s.ask(U[0], {}).cups; expect(l.map((h: any) => [h.id, h.me?.role ?? null, h.market])).toEqual([[a, 'retail', 'nifty'], [b, null, 'nas100']]);
    expect(s.ask(U[1], { c: a, cur: null }).cups.map((h: any) => [h.id, h.asked])).toEqual([[a, null], [b, 'hedge']]); expect(s.ask(boss, {}).cups.map((h: any) => h.asks)).toEqual([0, 1]); const all = JSON.stringify([s.ask(stranger, {}), s.ask(U[0], { c: a, cur: ALL }), s.ask(U[1], { c: b, cur: ALL })]);
    for (const p of ['arena/state', 'arena/state/2']) { const c = JSON.parse(s.rows.get(p)!).s.conf; expect(all).not.toContain(String(c.seed)); expect(all).not.toContain(c.code); }
  });
  it('a request without a name (an older page) is about the competition its player is in, one that names a finished one says so', () => {
    const { s, a, b, code } = two(); s.ask(U[1], { m: { a: 'join', code: code(b) } }); expect(s.ask(U[1], {}).hello.id).toBe(b); expect(s.ask(U[1], { cur: ALL }).view.id).toBe(b); expect(s.ask(stranger, {}).hello.id).toBe(a); expect(s.ask(U[1], { m: { a: 'leave' } }).r.ok).toBe(true); s.ask(U[2], { m: { a: 'join', code: code(a) } }); s.ask(U[2], { m: { a: 'join', code: code(b) } }); expect(s.ask(U[2], {}).hello.id).toBe(a);
    expect(s.ask(U[0], { c: 'anothing', m: fut() })).toMatchObject({ r: { ok: false, msg: 'This competition is over.' }, hello: null });
  });
  it('three at most; each name once; a finished one makes room and keeps its record', () => {
    const { s, a } = two(); expect(make(s, 'december cup').r).toEqual({ ok: false, msg: 'december cup is running already. Choose another name.' }); const c = make(s, 'New Year Cup'); expect(c.r.ok).toBe(true); expect(c.hello.gen).toBe(6); expect(make(s, 'One more').r).toEqual({ ok: false, msg: '3 competitions are running, the most at the same time: December Cup, Nasdaq Cup, New Year Cup. End one of them first.' }); expect(s.ask(boss, {}).cups).toHaveLength(3);
    expect(s.ask(U[0], { m: { a: 'create', name: 'Mine' } }).r.ok).toBe(false); s.S.t += 60_000; expect(s.ask(boss, { c: a, m: { a: 'end' } }).r.ok).toBe(true); expect(s.ask(boss, {}).cups.map((h: any) => [h.name, h.st])).toEqual([['December Cup', 'ended'], ['Nasdaq Cup', 'live'], ['New Year Cup', 'live']]);
    const d = make(s, 'January Cup'); expect(d.r.ok).toBe(true); expect(s.ask(boss, {}).cups.map((h: any) => h.name)).toEqual(['January Cup', 'Nasdaq Cup', 'New Year Cup']); expect(s.ask(boss, { past: true }).past.map((x: any) => x.name)).toEqual(['December Cup']); expect(s.ask(boss, { open: a }).record.name).toBe('December Cup'); expect(s.ask(boss, { c: a, cur: ALL })).toMatchObject({ hello: null });
    s.S.t += 86_400_000 * 2; s.ask(boss, { c: d.hello.id, m: { a: 'end' } }); s.S.t += 86_400_001; expect(s.ask(boss, {}).cups.map((h: any) => h.name)).toEqual(['Nasdaq Cup', 'New Year Cup']);      // its results stay in the list for a day
  });
  it('a new one takes an empty place first, then the one that ended longest ago: the last results stay on the screens for a day', () => {
    const s = server(5), names = () => s.ask(boss, {}).cups.map((h: any) => [h.name, h.st]), end = (n: string) => { s.S.t += 60_000; s.ask(boss, { c: s.ask(boss, {}).cups.find((h: any) => h.name === n && h.st !== 'ended').id, m: { a: 'end' } }); };
    make(s, 'One'); end('One'); make(s, 'Two'); expect(names()).toEqual([['One', 'ended'], ['Two', 'live']]); make(s, 'Three', { market: 'nas100' }); expect(names()).toEqual([['One', 'ended'], ['Two', 'live'], ['Three', 'live']]);
    end('Three'); end('Two'); expect(names().map((x: any) => x[1])).toEqual(['ended', 'ended', 'ended']); make(s, 'Four'); expect(names()).toEqual([['Four', 'live'], ['Two', 'ended'], ['Three', 'ended']]); make(s, 'Five'); expect(names()).toEqual([['Four', 'live'], ['Two', 'ended'], ['Five', 'live']]);
    expect(s.ask(boss, { past: true }).past.map((x: any) => x.name)).toEqual(['Two', 'Three', 'One']);
  });
  it('the quick copies vanish at any time and requests to both come in turn: both markets are what a server without memory loss has', () => {
    const { s, a, b, code } = two(), twin: Record<string, ArenaHost> = {}, L = { [a]: 'arena/state', [b]: 'arena/state/2' }; for (const u of U) for (const c of [a, b]) s.ask(u, { m: { a: 'join', code: code(c) } });
    s.cache.clear(); for (const c of [a, b]) { s.ask(boss, { c, m: { a: 'conf', ask: true } }); const x = s.rows.get(L[c])!; void x; twin[c] = new ArenaHost(new Keeper(s.disk)['places'][c === a ? 0 : 1].load()!.dump()); }
    for (let i = 0; i < 160; i++) { s.S.t += 1500 + Math.floor(s.rnd() * 3000); if (s.rnd() < 0.1) s.cache.clear(); const c = i % 3 ? a : b, u = U[i % 3 === 2 ? 0 : i % 2], m = s.rnd() < 0.3 ? { a: 'exitAll' } : fut(1, s.rnd() < 0.5 ? 1 : -1), r = s.ask(u, { c, m: { ...m, rid: 'q' + i }, ...(i % 4 ? {} : { cur: ALL }) }), t = twin[c].req(u, { ...m, rid: 'q' + i }, s.S.t); expect(r.r).toEqual(t); }
    for (const c of [a, b]) { const h = new Keeper(s.disk)['places'][c === a ? 0 : 1].load()!; h.tick(s.S.t); twin[c].tick(s.S.t); expect(h.E.d.last).toBe(twin[c].E.d.last); expect(h.dump().accts).toEqual(twin[c].dump().accts); expect(Math.abs(h.leak())).toBeLessThan(0.01); }
  });
  it('the quick copy is gone right after a market has caught up with many days: what was filled stays filled, and what was refused meanwhile stays refused (0.67.0)', () => {
    const evening = (seed: number, lose: boolean, /** somebody asks for things while the market catches up */ asks: boolean) => {
      const s = server(seed), c = s.ask(boss, { m: { a: 'create', name: 'New Year Cup', speed: 10, days: 0, go: true, myRole: 'retail', timer: false, alone: true } }).hello.id as string, code = JSON.parse(s.rows.get('arena/state')!).s.conf.code, look = () => s.ask(boss, { c, cur: { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 5 } }).view, order = (w: Who, side = 1) => s.ask(w, { c, m: fut(1, side) }).r.msg as string, said: string[] = [], safe = () => JSON.parse(s.rows.get('arena/state')!).s.E.step as number;
      for (const u of U.slice(0, 2)) s.ask(u, { m: { a: 'join', code } }); s.S.t += 9_000; said.push(order(boss)); for (let i = 0; i < 6 * 6; i++) { s.S.t += 600_000; s.S.free = false; look(); s.S.free = true; }      // somebody is there, but another request has the turn each time: the market falls nine days behind
      let v = look(), k = 0; for (; v.due > 0; k++) { s.S.t += 3_000; if (k === 0 && asks) said.push(order(U[0]), s.ask(U[2], { m: { a: 'join', code } }).r.msg); v = look(); }
      s.S.t += 3_000; said.push(order(U[0]), order(U[1], -1)); const far = v.G - safe(); if (lose) s.cache.clear(); for (let i = 0; i < 30; i++) { s.S.t += 3_000; look(); } said.push(order(U[1])); const h = new Keeper(s.disk)['places'][0].load()!; return { said, far, k, state: h.dump() as any, leak: h.leak() };
    };
    for (const asks of [true, false]) {
      const a = evening(11, false, asks), b = evening(11, true, asks); expect(a.far).toBeGreaterThan(40_000); if (asks) { expect(a.said[1]).toMatch(/^The market is catching up/); expect(a.said[2]).toMatch(/New Year Cup|joined|Retail/); } expect(a.said.filter(x => /^Filled at/.test(x))).toHaveLength(4); expect(b.said).toEqual(a.said); expect(b.state).toEqual(a.state); expect(Object.values(b.state.accts).map((A: any) => A.pos.FUT?.q ?? 0)).toEqual(asks ? [65, 65, 0, 0] : [65, 65, 0]); expect(Math.abs(b.leak)).toBeLessThan(0.01);
    }
  }, 120_000);
  it('a competition that was running before the update goes on where it lies', () => {
    const s = server(33), h = make(s, 'December Cup'); s.S.t += 90_000; s.ask(boss, { m: fut(2) }); s.S.t += 70_000; s.ask(boss, { cur: ALL }); expect([...s.rows.keys()].filter(k => k.startsWith('arena/state'))).toEqual(['arena/state']); const old = JSON.parse(s.rows.get('arena/state')!); s.cache.clear(); const b = make(s, 'Second'); expect(b.r.ok).toBe(true); expect(JSON.parse(s.rows.get('arena/state/2')!).s.conf.name).toBe('Second'); const v = s.ask(boss, { c: h.hello.id, cur: ALL }).view; expect(v.name).toBe('December Cup'); expect(v.G).toBeGreaterThanOrEqual(old.s.E.step); expect(v.acct.state.pos.FUT.q).toBe(130);
  });
});
