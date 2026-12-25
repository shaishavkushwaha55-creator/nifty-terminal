// The hub (0.59.0): what is there on this device and on the server, opening a set, the months around a place, a replay through many months, sharing.
import { describe, expect, it, vi } from 'vitest';
import type { PastHub, Room } from '../src/core/past/PastHub';
import type { Report } from '../src/core/past/load';
import { isoOf, noOf, quarterOf } from '../src/core/past/plan';
import type { PastReplay } from '../src/core/past/source';
import { madeCols } from './pastData';
import { quiet, rig } from './pastRig';

const Q = 24_000, ROOM: Room = { most: 5 * Q, back: 2.5 * Q, leap: 6 * Q }, FILE = madeCols('nifty', '2023-01-02', '2025-03-31');
const report = (cols = FILE, more: Partial<Report> = {}): Report => ({ market: 'nifty', cols, step: 1, from: noOf('2023-01-02'), to: noOf('2025-03-31'), bad: 0, volume: false, rounded: false, ...more });
/** The quarters whose minutes are here. */
const here = (h: PastHub) => { const mk = h.src!.pm, l = [...new Set(mk.M.map(b => quarterOf(mk.dayNo(b.d))))]; return l; };
const at = (h: PastHub, day: string, time = '10:15') => h.src!.pm.minuteFrom(day, time), dayOf = (h: PastHub, g: number) => isoOf(h.src!.pm.dayNo(Math.floor(g / h.src!.pm.DAY)));
/** Nothing has come for a while. */
const calm = (h: PastHub) => { let n = -1, t = 0; return quiet(() => { const m = h.src?.pm.M.length ?? 0; if (m !== n || h.phase === 'load') { n = m; t = Date.now(); } return Date.now() - t > 60; }); }, wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function boss(share = true) { const r = rig(), m = r.person('admin', true, undefined, { room: ROOM }); await m.hub.look(); await m.hub.add(report(), { share, send: true, by: 'Master', now: r.S.t }); return { r, m }; }

describe('what is there', () => {
  it('the Master sends his file; everybody who signs in finds it, and reads it a second time from his own device', async () => {
    const { r, m } = await boss(), h = m.hub; expect([h.phase, h.server, h.master, h.entries.length, h.entries[0].at, h.entries[0].set.shared, h.entries[0].set.parts.length]).toEqual(['idle', 'on', true, 1, 'server', true, 9]); expect(await m.device.own()).toEqual([]);
    const p = r.person('p1', false, undefined, { room: ROOM }); await p.hub.look(); expect(p.hub.master).toBe(false); expect(p.hub.entries.map(e => [e.at, e.set.by])).toEqual([['server', 'Master']]); await p.hub.open('nifty'); await calm(p.hub); expect(p.hub.phase).toBe('on'); expect(here(p.hub)).toEqual(['2024Q3', '2024Q4', '2025Q1']); expect(p.hub.src!.chartFeed().bars('D').n).toBe(h.entries[0].set.z ? p.hub.src!.pm.days0 : 0);
    // without a line everything he has looked at is still there
    r.S.up = false; const again = r.person('p1', false, p.box, { room: ROOM }); await again.hub.look(); expect([again.hub.server, again.hub.entries.length]).toEqual(['away', 1]); await again.hub.open('nifty'); await calm(again.hub); expect(here(again.hub)).toEqual(['2024Q3', '2024Q4', '2025Q1']); await again.hub.open('nifty', Date.parse('2023-02-01T06:00:00Z')); expect(again.hub.phase).toBe('stop');
  });
  it('a player’s own file stays on his device, and he can send nothing', async () => {
    const { r } = await boss(), p = r.person('p1', false, undefined, { room: ROOM }); await p.hub.look(); const own = madeCols('nifty', '2024-05-02', '2024-06-28', { seed: 5 }); await p.hub.add(report(own), { share: true, send: true, now: r.S.t }); expect(p.hub.entries.map(e => [e.at, e.set.n])).toEqual([['server', FILE.n], ['device', own.n]]);
    await p.hub.open('nifty'); expect(p.hub.now!.entry.at).toBe('device'); expect(isoOf(p.hub.src!.pm.dayNo(0))).toBe('2024-05-02'); await p.hub.open('nifty', null, 'server'); expect(p.hub.now!.entry.at).toBe('server'); await p.hub.send('nifty', true).catch(e => expect(e.code).toBe('master')); await expect(p.hub.share('nifty', false)).rejects.toMatchObject({ code: 'master' });
    const other = r.person('p2'); await other.hub.look(); expect(other.hub.entries).toHaveLength(1); await p.hub.drop(p.hub.entries.find(e => e.at === 'device')!); expect(p.hub.entries.map(e => e.at)).toEqual(['server']); expect((await p.box.keys('at/')).every(k => k.includes(p.hub.entries[0].set.rev))).toBe(true);
  });
  it('an older server, or none: the file is kept here, and sent later', async () => {
    const r = rig(); r.S.version = 7; const m = r.person('admin', true, undefined, { room: ROOM }); await m.hub.look(); expect(m.hub.server).toBe('old'); await m.hub.add(report(madeCols('nifty', '2024-05-02', '2024-06-28')), { share: true, send: true }); expect(m.hub.entries.map(e => e.at)).toEqual(['device']); await m.hub.open('nifty'); expect(m.hub.phase).toBe('on');
    r.S.version = 8; await m.hub.look(); expect([m.hub.server, m.hub.master]).toEqual(['on', true]); await m.hub.send('nifty', false); expect(m.hub.entries.map(e => [e.at, !!e.set.shared])).toEqual([['server', false]]); const p = r.person('p1'); await p.hub.look(); expect(p.hub.entries).toEqual([]); await m.hub.share('nifty', true); await p.hub.look(); expect(p.hub.entries).toHaveLength(1);
    await m.hub.drop(m.hub.entries[0]); expect(m.hub.entries).toEqual([]); expect(r.shelves.size).toBe(0);
  });
  it('NIFTY’s last thirty days are not shared', async () => {
    const r = rig(), m = r.person('admin', true, undefined, { room: ROOM }), x = madeCols('nifty', '2026-10-01', '2026-12-22'); await m.hub.look(); const said = await m.hub.add(report(x, { to: noOf('2026-12-22') }), { share: true, send: true, now: r.S.t }); expect(said).toContain('30 days'); expect(isoOf(m.hub.entries[0].set.z)).toBe('2026-11-25');
    await m.hub.add(report(x, { to: noOf('2026-12-22') }), { share: false, send: true, now: r.S.t }); expect(isoOf(m.hub.entries[0].set.z)).toBe('2026-12-22'); vi.useFakeTimers({ now: r.S.t, toFake: ['Date'] }); await expect(m.hub.share('nifty', true)).rejects.toMatchObject({ code: 'lag' }); vi.useRealTimers();
  });
  it('a sent file that breaks off is finished by sending it again', async () => {
    const r = rig(), m = r.person('admin', true, undefined, { room: ROOM }); await m.hub.look(); const take = r.lib.take.bind(r.lib); let n = 0; r.lib.take = async (...a) => (++n === 4 ? { ok: false, code: 'part', msg: 'broken' } : take(...a)); await expect(m.hub.add(report(), { share: true, send: true, now: r.S.t })).rejects.toMatchObject({ code: 'part' }); expect([m.hub.job, m.hub.entries.length]).toEqual([null, 0]); r.lib.take = take; await m.hub.add(report(), { share: true, send: true, now: r.S.t }); expect(m.hub.entries).toHaveLength(1);
  });
});

describe('the months around a place', () => {
  it('come when somebody goes there, scrolls back, or goes on', async () => {
    const { m } = await boss(), h = m.hub; await h.open('nifty', Date.parse('2024-02-14T06:00:00Z')); await calm(h); expect(here(h)).toEqual(['2023Q4', '2024Q1', '2024Q2']); h.edge('old'); await calm(h); expect(here(h)).toEqual(['2023Q3', '2023Q4', '2024Q1', '2024Q2']); h.edge('old'); await calm(h); h.edge('old'); await calm(h); expect(here(h)).toEqual(['2023Q1', '2023Q2', '2023Q3', '2023Q4', '2024Q1']);      // no more than there is room for: the other end leaves
    h.edge('new'); await calm(h); expect(here(h)).toEqual(['2023Q2', '2023Q3', '2023Q4', '2024Q1', '2024Q2']); expect(await h.aim(at(h, '2025-03-04'))).toBe('ok'); await calm(h); expect(here(h)).toEqual(['2024Q3', '2024Q4', '2025Q1']); expect(h.more()).toBe(false); h.edge('new'); await calm(h); expect(here(h)).toHaveLength(3); expect(h.src!.pm.M.every((b, i, l) => !i || b.g > l[i - 1].g)).toBe(true);
  });
  it('never with a hole between them, also when he changes his mind on the way', async () => {
    const { r, m } = await boss(), p = r.person('p1', false, undefined, { room: ROOM }), h = p.hub; void m; await h.look(); await h.open('nifty'); r.S.slow = 15; const a = h.aim(at(h, '2023-02-01')), b = h.aim(at(h, '2024-08-01')); h.edge('old'); expect(await a).toBe('no'); expect(await b).toBe('ok'); await wait(120); await calm(h); const l = here(h), all = h.entries[0].set.parts.map(x => x.k); expect(l).toContain('2024Q3'); expect(all.join()).toContain(l.join());
  });
  it('a set that was changed on the server: he is told, and opens it again', async () => {
    const { r, m } = await boss(), p = r.person('p1', false, undefined, { room: ROOM }); await p.hub.look(); await p.hub.open('nifty', Date.parse('2024-02-14T06:00:00Z')); await calm(p.hub); await m.hub.drop(m.hub.entries[0]); r.S.t += 1000; await m.hub.add(report(madeCols('nifty', '2023-01-02', '2025-03-31', { seed: 8 })), { share: true, send: true, now: r.S.t }); await p.hub.aim(at(p.hub, '2025-03-03')); await quiet(() => p.hub.stale); expect(p.hub.text).toContain('Open it again'); await p.hub.open('nifty'); expect([p.hub.phase, p.hub.stale]).toEqual(['on', false]);
  });
});

describe('a replay through the months', () => {
  const open = async (iso: string, o: { slow?: number } = {}) => { const { r, m } = await boss(), h = m.hub, p = r.person('p1', false, undefined, { room: ROOM }); void h; await p.hub.look(); await p.hub.open('nifty', Date.parse(iso)); await calm(p.hub); if (o.slow) r.S.slow = o.slow; const R = p.hub.replayOf(p.hub.src!, 5e5) as PastReplay; p.hub.where = () => R.rm.S.cursor; R.seek(p.hub.src!.pm.idxOfG(p.hub.src!.pm.gAt(Date.parse(iso)) - 1)); return { r, h: p.hub, R }; };
  it('goes on over the end of what is here, day after day, and the old months leave behind it', async () => {
    const { h, R } = await open('2024-02-14T06:00:00Z'); R.tf = () => 'D'; const days: string[] = []; for (let i = 0; i < 270 && !R.atEnd; i++) { R.step('candle'); await quiet(() => !R.waiting); days.push(dayOf(h, R.rm.S.cursor)); if (i % 20 === 0) await wait(3); } expect(new Set(days).size).toBe(days.length); const D = h.src!.pm, all = Array.from({ length: days.length }, (_, i) => isoOf(D.dayNo(D.dayOn(days[0])! + i))); expect(days).toEqual(all); expect(here(h).length).toBeLessThanOrEqual(6); expect(here(h)[0]).not.toBe('2023Q4');
    expect(R.rm.bars('D').n).toBe(D.dayOn(days[days.length - 1])! + 1); expect(R.rm.bars('D').bars[R.rm.bars('D').n - 1].c).toBe(R.rm.spot());
  }, 30_000);
  it('waits for months that are slow to come, and then goes on by itself', async () => {
    const { h, R } = await open('2024-06-27T09:50:00Z', { slow: 40 }); const end = h.src!.pm.M[h.src!.pm.M.length - 1]; expect(quarterOf(h.src!.pm.dayNo(end.d))).toBe('2024Q3'); R.goForward(h.src!.pm.idxOfG(end.g)); expect([R.atLast, R.atEnd]).toEqual([true, false]); R.play(5); expect([R.playing, R.waiting]).toEqual([true, true]); R.pause(); expect(R.playing).toBe(false); await quiet(() => !R.waiting); expect(R.playing).toBe(false); expect(R.rm.S.cursor).toBe(end.g);      // paused while it waited: it stays paused
    R.step('minute'); expect(dayOf(h, R.rm.S.cursor)).toBe('2024-10-01'); R.pause();
  });
  it('an open trade goes along, and stays right when the months change', async () => {
    const { h, R } = await open('2024-03-26T05:00:00Z'), K = Math.round(R.rm.spot() / 50) * 50, e = R.expiryList().find(x => x.monthly && h.src!.pm.keys[x.d] >= '2024-04-20')!; expect(R.placeOrder({ instrument: { type: 'PE', strike: K, expiry: e.d }, side: 1, lots: 1, type: 'MKT' }).ok).toBe(true); const lock = R.rm.lockedAt()!, avg = R.positionsDetailed()[0].avg;
    // the first months leave; the last trade lies in one that is gone now, and the replay still never goes back before it
    expect(await h.aim(at(h, '2024-04-24'), R.rm.S.cursor)).toBe('ok'); R.goForward(h.src!.pm.idxOfG(at(h, '2024-04-24') - 1)); expect(R.positionsDetailed()[0].avg).toBe(avg); R.goForward(h.src!.pm.idxOfG(at(h, '2024-04-26') - 1)); expect(R.positionsDetailed()).toHaveLength(0); const t = R.closedTrades()[0]; const l = h.src!.pm.M.filter(b => b.d === e.d && b.m >= 345).map(b => b.c), A = Math.round(l.reduce((a, b) => a + b, 0) / 30 * 20) / 20; expect(l).toHaveLength(30); expect([t.exitWhy, t.closedAt.slice(0, 10)]).toEqual([`Expiry settlement (average ${A.toLocaleString('en-IN', { minimumFractionDigits: 2 })})`, "25 Apr '24"]); expect(t.exit).toBeCloseTo(Math.max(0, K - A), 2); expect(R.rm.lockedAt()).toBeGreaterThan(lock);
    const was = R.rm.lockedAt()!; await h.aim(at(h, '2023-02-01')); await calm(h); expect(here(h)).toEqual(['2023Q1', '2023Q2']); expect(R.rm.S.cursor).toBeLessThan(was); expect(R.rm.lockedAt()).toBe(was); expect(R.save().lockG).toBe(was);
  });
  it('a leap over years with an open trade is too much', async () => { const { h, R } = await open('2023-02-14T06:00:00Z'); R.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' }); expect(await h.aim(at(h, '2025-02-04'), R.rm.S.cursor)).toBe('far'); expect(dayOf(h, R.rm.S.cursor)).toBe('2023-02-14'); });
});
