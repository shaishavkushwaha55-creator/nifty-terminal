// A screen that missed something of its competition (0.66.2): the end of a market day between two looks, or days in which nobody was there and that the server works out only now. Until 0.66.1 the whole
// terminal was opened again each time; now what is missing goes behind what is on the screen, and it has to be the same market as on a screen that is opened fresh. Every test runs twice: with the server
// since Darbaan 19 (0.67.0), which sends the days that are missing and says how far behind it is, and with one from before it.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadGatekeeper } from './gasMock';
import { ArenaFeed } from '../src/core/arena/ArenaFeed';
import { TapeEngine } from '../src/core/mp/TapeEngine';
import { encodeSteps } from '../src/core/mp/tape';
import { GatewayError, type Gateway } from '../src/core/storage/Gateway';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => { (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
const LOOK = { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 5 };
async function world(make: Record<string, unknown> = {}, old = false) {
  const g = loadGatekeeper(), admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string, looks: { G: number; again: boolean; days: boolean; n: number; at: number; due?: number }[] = [], S = { down: 0, turn: (r: any) => r }; g.post({ op: 'adminReg', token: admin, open: true });
  const gate = (token: string) => ({ call: async (op: string, body: any = {}) => { if (S.down > 0) { S.down--; throw new GatewayError('offline', 'No connection.'); } if (old && body.cur) { body = { ...body, cur: { ...body.cur } }; delete body.cur.join; } const r = S.turn(g.post({ op, token, ...body })); if (old && r.view) { r.view.can = 16; delete r.view.due; } if (!r.ok) throw new GatewayError(r.code, r.code); if (op === 'ar' && body.cur) looks.push({ G: body.cur.G, again: !!r.view?.again, days: !!r.view?.days, n: r.view?.days?.length ?? 0, at: r.view?.G, due: r.view?.due }); return r; }, cups: [] }) as unknown as Gateway;
  const reg = (id: string, name: string) => g.post({ op: 'signup', id, name, password: 'player-pass-1', email: id.toLowerCase() + '@example.com', label: 'x' }).token as string, ar = (token: string, m?: any, cur?: any) => g.post({ op: 'ar', token, ...(m ? { m } : {}), ...(cur !== undefined ? { cur } : {}) });
  const made = ar(admin, { a: 'create', name: 'Cup', speed: 10, go: true, myRole: 'none', ask: false, ...make }); expect(made.r).toMatchObject({ ok: true }); const code = ar(admin, null, LOOK).view.master.code, a = reg('RAHU1234', 'Rahul'), b = reg('NEHA5678', 'Neha'); ar(a, { a: 'join', code }); ar(b, { a: 'join', code });
  const uid = (t: string) => g.post({ op: 'whoami', token: t }).uid as string, open = async (t: string) => { const f = (await ArenaFeed.open(gate(t), 'dev' + t.slice(0, 3), uid(t)))!; f.onRebuild = vi.fn(); return f; };
  return { g, S, looks, admin, a, b, ar, open };
}
/** Everything that a screen shows of the market: every candle, the longer ones, the lines, the option prices, the account. */
const seen = (f: ArenaFeed) => {
  const mk = f.src.mk, live = mk.M.filter((x: any) => x.g >= mk.LIVE0 * mk.DAY), i = mk.M.length - 1, bare = (l: any[]) => l.map(x => [x.g, x.o, x.h, x.l, x.c, x.v]);
  return { steps: f.src.steps, n: mk.M.length, one: live.map((x: any) => [x.t, x.g, x.d, x.m, x.o, x.h, x.l, x.c, x.v, x.time]), bars: ([3, 5, 15, 60, 'D', 'W', 'M'] as const).map(t => { const b = mk.bars(t); return bare(b.bars.slice(0, b.n).slice(-700)); }), vwap: [0, 1, 40, 200, 500].map(k => (i - k > 0 ? mk.vwapAt(i - k) : null)), prev: mk.prevClose(), spot: f.src.tick().spot, exp: f.src.expiryList(), chain: f.src.getOptionChain(5),
    money: f.src.getBalance(), pos: f.src.positionsDetailed().map(p => [p.key, p.qty, p.avg]), closed: f.src.closedTrades(), day: f.dayNow };
};
const count = (l: { days: boolean }[]) => l.filter(x => x.days).length, whole = (l: { G: number; days: boolean }[]) => l.filter(x => x.days && x.G === -1).length, look = async (w: Awaited<ReturnType<typeof world>>, f: ArenaFeed, ms = 2500) => { w.g.clock.t += ms; await f.poll(); while ((f as any).eng.waiting && !f.catching) (f as any).playAll(); };

for (const old of [false, true]) describe(old ? 'a server from before Darbaan 19' : 'the server since Darbaan 19', () => {
describe('the end of a market day between two looks', () => {
  for (const [name, make] of [['NIFTY without a break', { timer: false }], ['NIFTY with a minute between two days', {}], ['NAS100', { market: 'nas100', timer: false }]] as [string, Record<string, unknown>][]) it(name + ': the next day goes behind the last one, and the terminal is not opened again', async () => {
    const w = await world(make, old), f = await w.open(w.a), D = f.src.mk.DAY * 20; for (let i = 0; i < 4; i++) await look(w, f); expect((await f.send({ a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: f.W.inr ? 1 : 0.2 * f.W.parts, type: 'MKT' } })).ok).toBe(true); expect((f as any).cur.G).toBeGreaterThan(-1); const words = new Set<string>(); let days = 0, was = 0;
    for (let i = 0; i < 3000 && f.src.steps < D * 2 + 900; i++) { await look(w, f, i % 7 === 3 ? 11_000 : 2500); words.add(f.label().text.replace(/ · .*/, '')); if (f.catching) { expect(f.open).toBe(false); expect(f.closedText).toBe('Bringing this market up to now… Orders are possible in a moment.'); } const k = Math.floor(f.src.steps / D); if (k !== was) { was = k; days++; } }
    expect(days).toBe(2); expect(f.onRebuild).not.toHaveBeenCalled(); expect(f.behind).toBe(false); expect(words.has('LIVE')).toBe(true); expect(words.has('CATCHING UP')).toBe(false); if (make.timer === false) { if (old) expect(words.has('UPDATING…')).toBe(true); expect(count(w.looks)).toBeLessThanOrEqual(1 + 2 + 1); }      // one picture for every day that ended
    if (!old) { expect(whole(w.looks)).toBe(1); expect(w.looks.some(x => x.again)).toBe(false); expect(w.looks.slice(1).every(x => x.n <= 1 && x.due === 0)).toBe(true); }      // and only the first one is the whole market
    const fresh = await w.open(w.a); expect(seen(f)).toEqual(seen(fresh)); for (let i = 0; i < 5; i++) { await look(w, f); } (f as any).playAll(); const next = await w.open(w.a); expect(seen(f)).toEqual(seen(next));
  }, 120_000);
  it('the order flow of the new day is there too, and the candle that was in progress at the end of the day is whole', async () => {
    const w = await world({ timer: false }, old), f = await w.open(w.a); const D = f.src.mk.DAY * 20; while (f.src.steps < D - 10) await look(w, f, Math.min(2500, (D - 5 - f.src.steps) * 300)); expect(f.src.steps % 20).not.toBe(0); const i = f.src.mk.M.length - 1, at = f.src.mk.M[i], part = at.v; await look(w, f, 40_000); if (old) { expect(f.catching).toBe(true); expect(f.src.mk.M[i]).toBe(at); await look(w, f, 300); } expect(f.catching).toBe(false);
    expect(f.src.mk.M[i]).toBe(at); expect(at.v).toBeGreaterThanOrEqual(part); expect(at.m).toBe(f.src.mk.DAY - 1); const fresh = await w.open(w.a); await look(w, fresh, 0); expect([at.o, at.h, at.l, at.c, at.v]).toEqual((x => [x.o, x.h, x.l, x.c, x.v])(fresh.src.mk.M[i])); const flow = (x: ArenaFeed) => x.src.mk.M.slice(i + 1).map((c: any) => [c.g, c.fp ? Object.keys(c.fp).length : 0, c.buyV, c.sellV, !!c.ht]); expect(flow(f)).toEqual(flow(fresh)); expect(flow(f).some(x => (x[1] as number) > 3)).toBe(true);
  }, 60_000);
});

describe('the server is days behind and catches up while somebody looks', () => {
  /** The time counts, and nobody works it out: somebody is there, but another request has the turn each time. Until Darbaan 19 it was enough that somebody had the terminal open in another market: that is how the
   *  two competitions of 31 December came to be 100 days behind. */
  const away = (w: Awaited<ReturnType<typeof world>>, hours: number) => { for (let i = 0; i < hours * 6; i++) { w.g.clock.t += 600_000; w.g.lock.held = true; w.ar(w.a, null, LOOK); w.g.lock.held = false; } };
  if (old) it('the screen keeps what it shows, says at which day the server is, and takes everything once when it is there', async () => {
    const w = await world({ timer: false, alone: true }, old), f = await w.open(w.a); for (let i = 0; i < 20; i++) await look(w, f); const before = f.src.steps, n0 = f.src.mk.M.length; away(w, 12); w.looks.length = 0; const texts: string[] = []; let k = 0;
    for (; k < 60; k++) { await look(w, f, 5000); if (!f.behind && !f.catching) break; texts.push(f.label().text); expect(f.open).toBe(false); expect(f.src.steps).toBe(before); expect(f.src.mk.M.length).toBe(n0); if (f.behind) expect(f.closedText).toMatch(/^Nobody was here for a while, .* it is at day \d+ now\./); }
    const days = texts.filter(t => /^CATCHING UP · day \d+$/.test(t)).map(t => Number(/\d+$/.exec(t)![0])); expect(days.length).toBeGreaterThanOrEqual(6); expect(days.every((d, i) => !i || d > days[i - 1])).toBe(true); expect(texts[texts.length - 1]).toBe('UPDATING…');
    expect(count(w.looks)).toBe(1); expect(w.looks.filter(x => x.again)).toHaveLength(1); expect(f.onRebuild).not.toHaveBeenCalled(); expect(f.src.steps).toBeGreaterThan(before + 140_000); expect(f.label().text).toBe('LIVE'); expect(seen(f)).toEqual(seen(await w.open(w.a)));
  }, 240_000);
  else it('every look brings the days that it worked out, and the sign counts down: the chart goes on meanwhile', async () => {
    const w = await world({ timer: false, alone: true }), f = await w.open(w.a); for (let i = 0; i < 20; i++) await look(w, f); const before = f.src.steps; away(w, 20); w.looks.length = 0; const left: number[] = []; let at = before, k = 0;
    for (; k < 60; k++) { await look(w, f, 5000); if (!f.behind) break; expect(f.catching).toBe(true); expect(f.open).toBe(false); expect(f.src.steps).toBe(f.view.G); expect(f.src.steps).toBeGreaterThan(at); at = f.src.steps; const n = /^CATCHING UP · (?:(\d+) days to go|nearly there)$/.exec(f.label().text)!; left.push(Number(n[1] ?? 1)); expect(f.closedText).toBe(`Nobody was here for a while, and this market goes on without anybody. The server is working out what happened since then: it is at day ${f.dayNow} now, ${n[0].slice(14)}. Then orders are possible.`); }
    expect(left.length).toBeGreaterThanOrEqual(10); expect(left[0]).toBeGreaterThan(27); expect(left[0]).toBeLessThan(32); expect(left.every((d, i) => !i || d < left[i - 1])).toBe(true); expect(w.looks.some(x => x.again)).toBe(false); expect(whole(w.looks)).toBe(0); expect(Math.max(...w.looks.map(x => x.n))).toBeLessThanOrEqual(3);
    expect(f.onRebuild).not.toHaveBeenCalled(); expect(f.src.steps).toBeGreaterThan(before + 230_000); expect(f.label().text).toBe('LIVE'); expect(f.open).toBe(true); expect(seen(f)).toEqual(seen(await w.open(w.a)));
  }, 240_000);
  it('a screen that is opened in the middle of it: the same; looks that cannot move the market do not end it', async () => {
    const w = await world({ timer: false, alone: true }, old); away(w, 8); const f = await w.open(w.a); expect(f.behind).toBe(!old); if (!old) { expect(f.label().text).toMatch(/^CATCHING UP · \d+ days to go$/); expect(f.open).toBe(false); } await look(w, f, 5000); expect(f.behind).toBe(true); const at = f.view.G;
    for (let i = 0; i < 3; i++) { w.g.lock.held = true; await look(w, f, 4000); w.g.lock.held = false; expect(f.status).toBe('on'); expect(f.behind).toBe(true); expect(f.view.G).toBe(at); }      // somebody else's request has the turn each time
    for (let k = 0; k < 40 && (f.behind || f.catching); k++) await look(w, f, 5000); expect(f.behind || f.catching).toBe(false); expect(f.onRebuild).not.toHaveBeenCalled(); expect(seen(f)).toEqual(seen(await w.open(w.a)));
  }, 240_000);
  it('it ends while the server catches up: the results come, once', async () => {
    const w = await world({ timer: false, alone: true, days: 7 }, old), f = await w.open(w.a); f.onEnd = vi.fn(); for (let i = 0; i < 4; i++) await look(w, f); away(w, 9); for (let k = 0; k < 40 && f.view.st !== 'ended'; k++) await look(w, f, 5000); expect(f.view.st).toBe('ended'); expect(f.onEnd).toHaveBeenCalledTimes(1); expect(f.label().text).toBe('COMPETITION OVER'); expect(f.behind || f.catching).toBe(false); expect(f.dayNow).toBe(8); await look(w, f); expect(f.onEnd).toHaveBeenCalledTimes(1);
  }, 240_000);
  it('the Master closes the market meanwhile: it says so', async () => {
    const w = await world({ timer: false, alone: true }, old), f = await w.open(w.a); away(w, 8); await look(w, f, 5000); expect(f.behind).toBe(true); for (let k = 0; k < 40 && f.behind; k++) await look(w, f, 5000); w.ar(w.admin, { a: 'pause' }); for (let k = 0; k < 5 && f.catching; k++) await look(w, f); await look(w, f); expect(f.label().text).toBe('CLOSED by the Master'); expect(f.onRebuild).not.toHaveBeenCalled();
  }, 240_000);
});

if (!old) describe('who counts as somebody who is there', () => {
  const day = 39 * 60_000, where = (w: Awaited<ReturnType<typeof world>>) => { w.g.clock.t += 6_000; const v = w.ar(w.a, null, LOOK).view; return v.G + v.due; };      // a day of 390 minutes at 10x
  it('whoever only asks which competitions there are is somewhere else: the market waits after a quarter of an hour, or after five days when it goes on alone', async () => {
    for (const alone of [false, true]) { const w = await world({ timer: false, alone }), g0 = where(w); for (let i = 0; i < 100; i++) { w.g.clock.t += 5 * 60_000; w.ar(w.a); w.ar(w.b); } const far = where(w) - g0, most = (15 * 60_000 + (alone ? 5 * day : 0)) * 10 / 3000; expect(far).toBeGreaterThan(most - 60); expect(far).toBeLessThanOrEqual(most + 25); }
  });
  it('the list comes first after a night, then the look: the night still does not count', async () => {
    const w = await world({ timer: false }), g0 = where(w); w.g.clock.t += 9 * 3_600_000; w.ar(w.a); w.g.clock.t += 3_000; expect(where(w) - g0).toBeLessThanOrEqual(15 * 60 * 10 / 3 + 25);
  });
  it('an order counts, and a look that only keeps the market ready does not: it gives the whole picture as it is, and nothing moves', async () => {
    const w = await world({ timer: false, alone: true }), g0 = where(w), peek = () => w.ar(w.b, null, { G: -1, ver: -1, fn: 0, bn: -1, cid: 0, mk: 5, peek: 1 }).view; w.g.clock.t += 6 * 3_600_000; const v = peek(); expect(v.mp).toBeTruthy(); expect(v.today.k).toBe(0); expect([v.G, v.due]).toEqual([g0, 0]); for (let i = 0; i < 30; i++) { w.g.clock.t += 60_000; expect(peek().G).toBe(g0); }
    expect(where(w) - g0).toBeLessThanOrEqual((15 * 60_000 + 5 * day) * 10 / 3000 + 25); const x = await world({ timer: false }), a = where(x); for (let i = 0; i < 6; i++) { x.g.clock.t += 10 * 60_000; x.ar(x.a, { a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' } }); } expect(where(x) - a).toBeGreaterThan(60 * 60 * 10 / 3 - 60);
  });
  it('a screen from before that cannot put days in their place hears that it has to load everything', async () => {
    const w = await world({ timer: false }), cur = { G: 100, ver: -1, fn: 0, bn: -1, cid: 0, mk: 5 }; for (let i = 0; i < 4; i++) { w.g.clock.t += 14 * 60_000; w.ar(w.a, null, LOOK); } const o = w.ar(w.a, null, cur).view, n = w.ar(w.a, null, { ...cur, join: 1 }).view; expect(o.again).toBe(true); expect(o.days).toBeUndefined(); expect(n.again).toBeUndefined(); expect(n.days.map((d: any) => d.k)).toEqual([0]); expect(n.today.k).toBe(1); expect(n.mp).toBeUndefined();
  });
});

describe('the server stands behind this screen', () => {
  it('for a moment, after it lost its quick copy: the screen waits; for good: it is loaded again', async () => {
    const w = await world({ timer: false }, old), f = await w.open(w.a); for (let i = 0; i < 10; i++) await look(w, f); const n = f.src.steps, back = (r: any) => { if (r.view && r.view.G > 40) { r.view = { ...r.view, G: 40, again: true }; delete r.view.steps; } return r; };
    w.S.turn = back; for (let i = 0; i < 5; i++) { await look(w, f); expect(f.src.steps).toBe(n); expect(f.label().text).toBe('LIVE'); } w.S.turn = r => r; await look(w, f); expect(f.src.steps).toBeGreaterThan(n); expect(f.onRebuild).not.toHaveBeenCalled(); w.S.turn = back; for (let i = 0; i < 9; i++) await look(w, f); expect(f.onRebuild).toHaveBeenCalledTimes(1);
  }, 60_000);
  it(old ? 'no connection just when the whole picture is wanted: it comes with the next answer' : 'no connection just when a day ends: the next answer has it all', async () => {
    const w = await world({ timer: false }, old), f = await w.open(w.a); while (f.src.steps < f.src.mk.DAY * 20 - 100) await look(w, f, 11_000); if (old) { await look(w, f, 60_000); expect(f.catching).toBe(true); } else w.g.clock.t += 60_000; w.S.down = 2; await look(w, f); expect(f.label().text).toBe('RECONNECTING…'); await look(w, f); await look(w, f); expect(f.label().text).toBe('LIVE'); expect(f.onRebuild).not.toHaveBeenCalled(); expect(seen(f)).toEqual(seen(await w.open(w.a)));
  }, 60_000);
});
});

describe('the tape goes back to the beginning of its minute', () => {
  const steps = (o: number, l: number[]) => encodeSteps(o, { last: l, hi: l.map((x, i) => Math.max(x, i ? l[i - 1] : o) + 1), lo: l.map((x, i) => Math.min(x, i ? l[i - 1] : o) - 1), v: l.map(() => 5) });
  it('in a minute, right after one, with steps that were not played yet, and with the price of a step that is not over', () => {
    const e = new TapeEngine(100); e.addBars(0, [[100, 103, 99, 102, 50], [102, 105, 101, 104, 60]]); expect(e.rewind()).toEqual({ day: 0, minutes: 2, at: 2 }); expect(e.candles).toHaveLength(2); expect([e.step, e.last]).toEqual([40, 104]);
    e.addSteps(0, 40, 0, steps(104, [105, 106, 107])); while (e.waiting > 1) e.fn.step(); const c = e.cur!; expect(e.candles).toHaveLength(3); expect(e.rewind()).toEqual({ day: 0, minutes: 2, at: 2 }); expect(e.cur).toBe(c); expect([c.o, c.h, c.l, c.c, c.v, e.step, e.waiting, e.last]).toEqual([104, 104, 104, 104, 0, 40, 0, 104]);
    e.addBars(0, [[104, 110, 103, 109, 100]]); expect(e.candles).toHaveLength(3); expect(e.cur).toBe(c); expect([c.o, c.h, c.l, c.c, c.v, e.step]).toEqual([104, 110, 103, 109, 100, 60]); e.setPart([111, 112, 108, 3]); expect(e.candles).toHaveLength(4); expect(e.rewind()).toEqual({ day: 0, minutes: 3, at: 3 }); expect(e.candles).toHaveLength(4);
    e.addSteps(0, 60, 0, steps(109, [112, 113])); while (e.waiting) e.fn.step(); expect(e.candles).toHaveLength(4); expect([e.cur!.o, e.cur!.h, e.cur!.l, e.cur!.c, e.cur!.v, e.step]).toEqual([109, 114, 108, 113, 10, 62]);
  });
  it('before anything was played, and in the first minute of a day: the close of the day before stays', () => {
    const e = new TapeEngine(100); expect(e.rewind()).toEqual({ day: 0, minutes: 0, at: 0 }); expect(e.last).toBe(100); e.addSteps(0, 0, 101, steps(101, [102])); e.fn.step(); expect(e.rewind()).toEqual({ day: 0, minutes: 0, at: 0 }); e.addBars(0, Array.from({ length: 375 }, () => [101, 104, 100, 103, 7])); expect([e.candles.length, e.prevClose, e.candles[0].o]).toEqual([375, 100, 101]);
    e.addSteps(1, 0, 120, steps(120, [121, 122])); e.fn.step(); expect([e.prevClose, e.last]).toEqual([103, 121]); expect(e.rewind()).toEqual({ day: 1, minutes: 0, at: 375 }); expect(e.last).toBe(103); e.addBars(1, [[120, 125, 119, 124, 9]]); expect([e.prevClose, e.last, e.candles.length, e.cur!.day, e.cur!.o]).toEqual([103, 124, 376, 1, 120]);
  });
});
