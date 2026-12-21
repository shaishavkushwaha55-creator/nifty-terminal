import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadGatekeeper } from './gasMock';
import { DAY, DAY_STEPS, SPC, barsOf, decodeSteps } from '../src/core/mp/tape';
import { TapeEngine } from '../src/core/mp/TapeEngine';

const OWNER = 'SHAI0412', OPW = 'owner-pass-123';
const ist = (key: string, hh: number, mm: number, ss = 0) => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10), hh, mm, ss) - 330 * 60_000;

function world(at = ist('2026-12-21', 23, 0)) {
  const g = loadGatekeeper();
  g.clock.t = at;
  const admin = g.post({ op: 'setup', code: g.gs.setup(), id: OWNER, password: OPW }).token as string;
  const code = g.post({ op: 'adminInviteCreate', token: admin, max: 5 }).invite.code;
  const player = g.post({ op: 'signup', invite: code, id: 'rahul', name: 'Rahul', password: 'player-pass-1' }).token as string;
  return { ...g, admin, player };
}

describe('server/Code.gs is the build of its sources', () => {
  it('the bundled market code is up to date (run npm run build:server after a change)', () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const code = readFileSync(root + 'server/Code.gs', 'utf8');
    const m = code.match(/\/\/ build ([0-9a-f]{16}) from: (.*)\n/)!;
    const h = createHash('sha256');
    for (const p of m[2].split(', ')) h.update(p + '\n' + readFileSync(root + p, 'utf8') + '\n');
    expect(h.digest('hex').slice(0, 16)).toBe(m[1]);
    expect(code.startsWith(readFileSync(root + 'server/gatekeeper.gs', 'utf8').trimEnd())).toBe(true);
  });
});

describe('Multiplayer market on the gatekeeper (0.21.0)', () => {
  it('only the organizer starts it; players see everything except the secret seed', () => {
    const w = world();
    expect(w.post({ op: 'mpInfo', token: w.player })).toMatchObject({ ok: true, mp: null });
    expect(w.post({ op: 'adminMpStart', token: w.player, start: '2026-12-22' }).code).toBe('forbidden');
    expect(w.post({ op: 'adminMpStart', token: w.admin, start: '2026-12-20', price: 24000 }).code).toBe('bad_date');   // in the past
    const r = w.post({ op: 'adminMpStart', token: w.admin, start: '2026-12-22', price: 24000, name: 'December Cup' });
    expect(r.mp).toMatchObject({ start: '2026-12-22', price0: 24000, capital: 500000, lot: 65, on: true, name: 'December Cup' });
    expect(w.post({ op: 'adminMpStart', token: w.admin, start: '2026-12-23' }).code).toBe('mp_running');
    const info = w.post({ op: 'mpInfo', token: w.player });
    expect(info.mp.id).toBe(r.mp.id);
    expect(info.clock).toMatchObject({ status: 'not_started', next: '2026-12-22' });
    expect(info.board.players).toBe(2);
    const seed = JSON.parse(w.props.get('mp')!).seed;
    for (const op of ['mpInfo', 'mpBars', 'mpTick']) expect(JSON.stringify(w.post({ op, token: w.player, k: 0, step: 0 }))).not.toContain(String(seed));
    expect(JSON.stringify(w.post({ op: 'adminMp', token: w.admin }))).not.toContain(String(seed));
    expect(w.post({ op: 'mpBars' }).code).toBe('signed_out');
  });
  it('never a step after now: before the open nothing, at 10:00:30 exactly 910 steps, then step by step', () => {
    const w = world();
    w.post({ op: 'adminMpStart', token: w.admin, start: '2026-12-22', price: 24000 });
    w.clock.t = ist('2026-12-22', 9, 14, 0);
    expect(w.post({ op: 'mpBars', token: w.player })).toMatchObject({ days: [], today: null });
    expect(w.post({ op: 'mpTick', token: w.player, k: 0, step: 0 }).steps).toBe('');
    w.clock.t = ist('2026-12-22', 10, 0, 30);
    const b = w.post({ op: 'mpBars', token: w.player });
    expect(b.clock).toMatchObject({ status: 'open', k: 0, step: 910 });
    expect(b.today.bars.length).toBe(45);
    expect(b.today.from).toBe(900);
    expect(decodeSteps(b.today.bars[44][3], b.today.steps).last.length).toBe(10);
    expect(w.post({ op: 'mpTick', token: w.player, k: 0, step: 910 }).steps).toBe('');               // nothing new yet
    expect(w.post({ op: 'mpTick', token: w.player, k: 0, step: 5000 }).steps).toBe('');              // asking ahead gives nothing
    expect(w.post({ op: 'mpTick', token: w.player, k: 1, step: 0 }).steps).toBe('');                 // nor does tomorrow
    w.clock.t += 6500;                                                                                   // 6.5 s later: 2 more steps
    const t = w.post({ op: 'mpTick', token: w.player, k: 0, step: 910 });
    expect(t.from).toBe(910);
    expect(t.steps.length).toBeGreaterThanOrEqual(8);
    const tape = JSON.parse(w.cache.get([...w.cache.keys()].find(k => k.startsWith('mpt:'))!)!);
    const all = decodeSteps(tape.open, tape.steps);
    expect(decodeSteps(all.last[909], t.steps).last).toEqual(all.last.slice(910, 912));
  });
  it('every player gets the same market, and a device following along makes the same candles as the gatekeeper', () => {
    const w = world();
    w.post({ op: 'adminMpStart', token: w.admin, start: '2026-12-22', price: 24000 });
    w.clock.t = ist('2026-12-23', 11, 30, 0);                    // day 2 (index 1), 135 minutes in
    const a = w.post({ op: 'mpBars', token: w.player }), b = w.post({ op: 'mpBars', token: w.admin });
    expect(JSON.stringify(a.days)).toBe(JSON.stringify(b.days));
    expect(a.days.length).toBe(1);
    expect(a.days[0].bars.length).toBe(DAY);
    expect(a.today).toMatchObject({ k: 1, date: '2026-12-23', prev: a.days[0].bars[DAY - 1][3], from: 135 * SPC });
    const eng = new TapeEngine(24000);
    for (const d of a.days) eng.addBars(d.k, d.bars);
    eng.addBars(1, a.today.bars);
    eng.addSteps(1, a.today.from, a.today.open, a.today.steps);
    // follow the next 3 minutes, a poll every 2.5 s
    for (let i = 0; i < 72; i++) {
      w.clock.t += 2500;
      const n = eng.next, t = w.post({ op: 'mpTick', token: w.player, k: n.day, step: n.step });
      if (t.steps) eng.addSteps(t.k, t.from, t.open, t.steps);
    }
    while (eng.waiting) eng.fn.step();
    const tape = JSON.parse(w.cache.get([...w.cache.keys()].find(k => k.endsWith(':1') && k.startsWith('mpt:'))!)!);
    const want = barsOf(tape.open, decodeSteps(tape.open, tape.steps), eng.next.step, true);
    expect(eng.candles.slice(DAY).map(c => [c.o, c.h, c.l, c.c, c.v])).toEqual(want);
    expect(eng.next).toEqual({ day: 1, step: 135 * SPC + 60 });   // 3 minutes = 60 steps
  });
  it('after the close, on a holiday and the next morning: whole days only; the next day opens from the last close', () => {
    const w = world();
    w.post({ op: 'adminMpStart', token: w.admin, start: '2026-12-22', price: 24000 });
    w.clock.t = ist('2026-12-24', 16, 0);
    expect(w.post({ op: 'mpBars', token: w.player }).days.length).toBe(3);
    w.clock.t = ist('2026-12-25', 12, 0);                       // Christmas: closed
    const h = w.post({ op: 'mpBars', token: w.player });
    expect([h.clock.status, h.days.length, h.today]).toEqual(['holiday', 3, null]);
    expect(w.post({ op: 'mpTick', token: w.player, k: 2, step: DAY_STEPS }).steps).toBe('');
    w.clock.t = ist('2026-12-28', 9, 15, 30);
    const t = w.post({ op: 'mpTick', token: w.player, k: 2, step: DAY_STEPS });
    expect([t.k, t.from, t.date]).toEqual([3, 0, '2026-12-28']);
    expect(decodeSteps(t.open, t.steps).last.length).toBe(10);
    const last = h.days[2].bars[DAY - 1][3];
    expect(JSON.parse(w.cache.get([...w.cache.keys()].find(k => k.startsWith('mpt:') && k.endsWith(':3'))!)!).prev).toBe(last);
    expect(w.sheet('_market')!.grid.filter(r => String(r[0]).startsWith('mp/')).length).toBe(4);
  });
  it('the organizer can stop it', () => {
    const w = world();
    w.post({ op: 'adminMpStart', token: w.admin, start: '2026-12-22', price: 24000 });
    expect(w.post({ op: 'adminMpStop', token: w.admin }).mp.on).toBe(false);
    w.clock.t = ist('2026-12-22', 10, 0);
    expect(w.post({ op: 'mpBars', token: w.player })).toMatchObject({ days: [], today: null });
    expect(w.post({ op: 'adminMpStart', token: w.admin, start: '2026-12-22', price: 25000 }).mp.price0).toBe(25000);   // a new one may start
  });
});
