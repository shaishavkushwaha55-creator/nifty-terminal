import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGatekeeper } from './gasMock';
import { DAY, DAY_STEPS, SPC, barsOf, decodeSteps } from '../src/core/mp/tape';
import { TapeEngine } from '../src/core/mp/TapeEngine';

const OWNER = 'OWNER01', OPW = 'owner-pass-123';
const ist = (key: string, hh: number, mm: number, ss = 0) => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10), hh, mm, ss) - 330 * 60_000;

function world(at = ist('2026-12-21', 23, 0)) {
  const g = loadGatekeeper();
  g.clock.t = at;
  const admin = g.post({ op: 'setup', code: g.gs.setup(), id: OWNER, password: OPW }).token as string;
  const code = g.post({ op: 'adminInviteCreate', token: admin, max: 5 }).invite.code;
  const player = g.post({ op: 'signup', invite: code, id: 'RAHU0001', name: 'Rahul', password: 'player-pass-1', email: 'rahul@example.com' }).token as string;
  return { ...g, admin, player };
}

describe('server/Code.gs is the build of its sources', () => {
  it('the bundled market code is up to date (run npm run build:server after a change)', () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const code = readFileSync(root + 'server/Code.gs', 'utf8');
    // built once more: the same file (since 0.66.0 what only a device needs is left out, and the build number stays while the code does: scripts/device.mjs)
    const to = join(tmpdir(), `code-${process.pid}.gs`); execFileSync('node', ['scripts/build-server.mjs'], { cwd: root, env: { ...process.env, OUT: to } }); expect(readFileSync(to, 'utf8') === code).toBe(true); expect(code).toMatch(/\/\/ build [0-9a-f]{16} from: scripts\/build-server\.mjs, server\/gatekeeper\.gs, /);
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

describe('Multiplayer trading on the gatekeeper (0.21.1)', () => {
  const EXP = 4;                                                   // Tue 29 Dec = day 4 (22, 23, 24, 28, 29)
  const setup = () => {
    const w = world();
    w.post({ op: 'adminMpStart', token: w.admin, start: '2026-12-22', price: 24000, name: 'Cup' });
    const conf = JSON.parse(w.props.get('mp')!); conf.seed = 777; w.props.set('mp', JSON.stringify(conf)); w.cache.delete('mp:conf');   // a known market
    const code = w.post({ op: 'adminInviteCreate', token: w.admin, max: 1 }).invite.code;
    const neha = w.post({ op: 'signup', invite: code, id: 'NEHA0001', name: 'Neha', password: 'player-pass-2', email: 'neha@example.com' }).token as string;
    return { ...w, neha };
  };
  const serverMarket = async (w: ReturnType<typeof setup>) => {
    const { MpMarket } = await import('../src/core/mp/fills');
    const conf = JSON.parse(w.props.get('mp')!);
    return new MpMarket(conf.tail, conf.start, k => JSON.parse(w.cache.get(`mpt:${conf.id}:${k}`)!));
  };
  it('a market order fills at the gatekeeper\'s ask now; the market must be open', async () => {
    const w = setup();
    const o = { inst: { type: 'CE', K: 24000, exp: EXP }, side: 1, lots: 2, type: 'MKT' };
    w.clock.t = ist('2026-12-22', 9, 0);
    expect(w.post({ op: 'mpOrder', token: w.player, o }).code).toBe('mp_closed');
    w.clock.t = ist('2026-12-22', 10, 30, 0);                    // step 1,500
    const r = w.post({ op: 'mpOrder', token: w.player, o, device: 'phone-1' });
    expect(r.ok).toBe(true);
    const mk = (await serverMarket(w)).at(0, 1500), q = mk.quote({ type: 'CE', K: 24000, exp: EXP });
    const pos = r.acct.state.pos[`${EXP}|24000|CE`];
    expect(pos).toMatchObject({ q: 130, avg: q.ask });
    expect([r.acct.dev, r.acct.n, r.acct.cash0, r.acct.lot]).toEqual(['phone-1', 1, 500000, 65]);
    expect(JSON.stringify(r)).not.toContain(String(JSON.parse(w.props.get('mp')!).seed));
    const acts = w.post({ op: 'adminActivity', token: w.admin, limit: 5 }).items.map((a: { event: string }) => a.event);
    expect(acts[0]).toBe(`MULTI Buy 2 lots NIFTY 29 Dec 24000 CE at ${q.ask}`);
    // the other player has nothing of it
    w.clock.t += 3000;
    expect(w.post({ op: 'mpTick', token: w.neha, k: 0, step: 1501, ver: -1 }).acct).toBeUndefined();
    w.clock.t = ist('2026-12-25', 11, 0);                         // Christmas
    expect(w.post({ op: 'mpOrder', token: w.player, o }).code).toBe('mp_closed');
  });
  it('checks: an expiry from the list, a strike on the 50 grid, enough balance', () => {
    const w = setup();
    w.clock.t = ist('2026-12-22', 11, 0);
    const o = (x: Record<string, unknown>) => ({ inst: { type: 'CE', K: 24000, exp: EXP }, side: 1, lots: 1, type: 'MKT', ...x });
    expect(w.post({ op: 'mpOrder', token: w.player, o: o({ inst: { type: 'CE', K: 24000, exp: 3 } }) }).message).toBe('Choose an expiry from the list.');
    expect(w.post({ op: 'mpOrder', token: w.player, o: o({ inst: { type: 'CE', K: 24010, exp: EXP } }) }).message).toBe('Choose a strike from the chain.');
    expect(w.post({ op: 'mpOrder', token: w.player, o: o({ inst: { type: 'CE', K: 20000, exp: EXP }, lots: 200 }) }).message).toMatch(/^Not enough balance: this order needs about ₹/);
    expect(w.post({ op: 'mpOrder', token: w.player, o: o({ lots: 0 }) }).message).toBe('Enter 1 to 200 lots.');
    expect(w.post({ op: 'mpOrder', token: w.player, o: o({ type: 'XX' }) }).code).toBe('bad_request');
  });
  it('a NIFTY-level stop fills while its owner is away; the standings count it; exits and cancels work', async () => {
    const w = setup();
    w.clock.t = ist('2026-12-22', 10, 0, 0);
    const mk0 = (await (async () => { w.post({ op: 'mpBars', token: w.player }); return serverMarket(w); })()).at(0, 900);
    const sl = mk0.spot() - 10;
    const r = w.post({ op: 'mpOrder', token: w.player, o: { inst: { type: 'CE', K: 24000, exp: EXP }, side: 1, lots: 1, type: 'MKT', ulSL: sl, ulTP: mk0.spot() + 2000 } });
    expect(r.acct.state.orders.map((o: { type: string; lvl: number }) => [o.type, o.lvl])).toEqual([['ULX', mk0.spot() + 2000], ['ULX', sl]]);
    // the player goes away; at 15:31 the organizer looks at the standings
    const tape = JSON.parse(w.cache.get([...w.cache.keys()].find(k => k.startsWith('mpt:') && k.endsWith(':0'))!)!);
    const st = decodeSteps(tape.open, tape.steps), hit = st.lo.findIndex((lo, i) => i >= 900 && lo <= sl);
    w.clock.t = ist('2026-12-22', 15, 31, 0);
    const stand = w.post({ op: 'adminMp', token: w.admin }).standings;
    expect(stand.map((x: { name: string }) => x.name).sort()).toEqual(['Neha', 'OWNER01', 'Rahul']);
    const acct = w.post({ op: 'mpTick', token: w.player, k: 0, step: DAY_STEPS, ver: -1 }).acct;
    expect(hit).toBeGreaterThan(900);
    {
      expect(acct.state.closed[0]).toMatchObject({ exitWhy: 'Nifty stop level hit', spotOut: st.last[hit] });
      expect(acct.state.orders).toEqual([]);
      expect(w.post({ op: 'adminActivity', token: w.admin, limit: 20 }).items.some((a: { event: string; detail: string }) => a.event.startsWith('MULTI sold 1 lot') && a.detail === 'Nifty stop level hit')).toBe(true);
      const me = stand.find((x: { name: string }) => x.name === 'Rahul');
      const closed = acct.state.closed[0];
      expect(me.equity).toBeCloseTo(500000 + closed.gross - closed.charges, 1);
    }
    // next day: a limit order, cancelled; a position, exited
    w.clock.t = ist('2026-12-23', 11, 0, 0);
    const lim = w.post({ op: 'mpOrder', token: w.neha, o: { inst: { type: 'PE', K: 24000, exp: EXP }, side: 1, lots: 1, type: 'LMT', px: 0.05 } });
    expect(lim.acct.state.orders.length).toBe(1);
    expect(w.post({ op: 'mpCancel', token: w.neha, id: lim.acct.state.orders[0].id }).acct.state.orders).toEqual([]);
    const b = w.post({ op: 'mpOrder', token: w.neha, o: { inst: { type: 'PE', K: 24000, exp: EXP }, side: 1, lots: 3, type: 'MKT' } });
    w.clock.t += 60_000;
    const x = w.post({ op: 'mpExit', token: w.neha, key: `${EXP}|24000|PE` });
    expect(x.acct.state.closed[0]).toMatchObject({ exitWhy: 'Manual exit', qty: 195 });
    expect(x.acct.n).toBe(b.acct.n);
    expect(w.post({ op: 'mpExit', token: w.neha, key: `${EXP}|24000|PE` }).message).toBe('That position is already closed.');
    const board = w.post({ op: 'mpTick', token: w.neha, k: 1, step: 0, ver: -1 }).board;
    expect(board.players).toBe(3);
    expect(board.top.length).toBe(3);
    expect(board.me.rank).toBeGreaterThanOrEqual(1);
  });
});
