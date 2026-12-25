// The three logs of Bar Replay and which replay stands open (0.64.0): core/replayLogs.ts.
import { describe, expect, it } from 'vitest';
import { LOGS, freeLog, hasNothing, holds, keepOpen, logName, logsOf, numbered, olderOf, openReplay, type Box } from '../src/core/replayLogs';
import { REPLAY, type ReplayDoc } from '../src/core/storage/schemas';

const doc = (id: string, updated: string, more: Partial<ReplayDoc> = {}): ReplayDoc => ({ ...REPLAY.defaults(), id, created: updated, updated: `2026-12-${updated}T10:00:00.000Z`, ...more });
const ids = (l: (ReplayDoc | null)[]) => l.map(d => d?.id ?? null);

describe('the three logs of a market', () => {
  it('nothing is saved: three empty logs, the first one is free', () => {
    expect(logsOf([])).toEqual([null, null, null]); expect(freeLog([])).toBe(1); expect(olderOf([])).toEqual([]); expect(numbered([])).toEqual([]); expect(LOGS).toBe(3);
  });
  it('replays from before 0.64: the three used last are the logs, the others are older ones', () => {
    const l = [doc('a', '01'), doc('b', '05'), doc('c', '03'), doc('d', '04'), doc('e', '02')];
    expect(ids(logsOf(l))).toEqual(['b', 'd', 'c']); expect(ids(olderOf(l))).toEqual(['e', 'a']); expect(freeLog(l)).toBeNull();
    expect(numbered(l).map(d => [d.id, d.slot]).sort()).toEqual([['a', 0], ['b', 1], ['c', 3], ['d', 2], ['e', 0]]);
  });
  it('once the numbers are written down, a log keeps its number, whatever is used next', () => {
    let l = [doc('a', '01'), doc('b', '05'), doc('c', '03')]; const n = numbered(l); l = l.map(d => n.find(x => x.id === d.id) ?? d);
    expect(ids(logsOf(l))).toEqual(['b', 'c', 'a']); l = l.map(d => (d.id === 'a' ? { ...d, updated: '2026-12-09T10:00:00.000Z' } : d)); expect(ids(logsOf(l))).toEqual(['b', 'c', 'a']); expect(numbered(l)).toEqual([]);
  });
  it('an empty log is filled first, in its place; a deleted one leaves its place empty', () => {
    const l = [doc('a', '01', { slot: 1 }), doc('c', '02', { slot: 3 })]; expect(ids(logsOf(l))).toEqual(['a', null, 'c']); expect(freeLog(l)).toBe(2);
    expect(freeLog([...l, doc('b', '03', { slot: 2 })])).toBeNull();
  });
  it('a replay whose log was given to a newer one stays among the older ones, and never comes back by itself', () => {
    const l = [doc('old', '09', { slot: 0 }), doc('a', '01', { slot: 1 })]; expect(ids(logsOf(l))).toEqual(['a', null, null]); expect(ids(olderOf(l))).toEqual(['old']); expect(freeLog(l)).toBe(2);
  });
  it('a page that is still the old version saves without a number: the replay takes the empty place again', () => {
    const l = [doc('a', '01', { slot: 1 }), doc('b', '05'), doc('c', '02', { slot: 3 })]; expect(ids(logsOf(l))).toEqual(['a', 'b', 'c']); expect(numbered(l).map(d => [d.id, d.slot])).toEqual([['b', 2]]);
  });
  it('two devices gave the same number: whoever was used last has it, the other one is an older replay', () => {
    const l = [doc('a', '01', { slot: 2 }), doc('b', '05', { slot: 2 })]; expect(ids(logsOf(l))).toEqual([null, 'b', null]); expect(ids(olderOf(l))).toEqual(['a']); expect(numbered(l).map(d => [d.id, d.slot])).toEqual([['a', 0]]);
  });
  it('names', () => {
    expect(logName(2)).toBe('Log 2'); expect(logName(2, { name: 'Opening range' })).toBe('Opening range'); expect(logName(2, { name: '  ' })).toBe('Log 2'); expect(logName(0)).toBe('Older replay'); expect(logName(0, { name: 'Gap days' })).toBe('Gap days');
  });
  it('what is in it', () => {
    const d = doc('a', '01'); expect(hasNothing(d)).toBe(true); expect(hasNothing({ ...d, trades: 1 })).toBe(false); expect(hasNothing({ ...d, drawings: [{} as never] })).toBe(false); expect(hasNothing({ ...d, paper: { orders: [{}], trades: [] } })).toBe(false); expect(hasNothing({ ...d, paper: { orders: [], trades: [{}] } })).toBe(false); expect(hasNothing({ ...d, paper: { orders: [], trades: [], pos: {} } })).toBe(true);
    expect(holds(d)).toBe(false); expect(holds({ paper: { pos: { a: { q: 0 }, b: { q: -75 } } } })).toBe(true); expect(holds({ paper: { pos: { a: { q: 0 } } } })).toBe(false);
  });
});

describe('which replay stands open here', () => {
  const box = (): Box & { m: Record<string, string> } => { const m: Record<string, string> = {}; return { m, getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; }, id = (wk: string, b: Box[]) => openReplay(wk, b)?.id ?? null;
  it('each market has its own, and leaving one ends it alone', () => {
    const tab = box(), device = box(), b = [tab, device]; expect(openReplay('sim', b)).toBeNull(); keepOpen('sim', 'r1', b); keepOpen('past-nifty', 'r2', b);
    expect(id('sim', b)).toBe('r1'); expect(id('past-nifty', b)).toBe('r2'); keepOpen('sim', null, b); expect(id('sim', b)).toBeNull(); expect(id('past-nifty', b)).toBe('r2');
  });
  it('a new tab begins with what was open last on this device, and knows that it was not its own; a tab that left its replay stays without one', () => {
    const one = box(), two = box(), device = box(); keepOpen('sim', 'r1', [one, device]); expect(openReplay('sim', [one, device])).toEqual({ id: 'r1', own: true }); expect(openReplay('sim', [two, device])).toEqual({ id: 'r1', own: false });
    keepOpen('sim', null, [one, device]); keepOpen('sim', 'r7', [two, device]); expect(id('sim', [one, device])).toBeNull(); expect(openReplay('sim', [two, device])).toEqual({ id: 'r7', own: true }); expect(openReplay('sim', [box(), device])).toEqual({ id: 'r7', own: false });
  });
  it('a browser that keeps nothing for a tab: what the device has counts, as in a new tab', () => { const device = box(); keepOpen('sim', 'r1', [device]); expect(openReplay('sim', [device])).toEqual({ id: 'r1', own: false }); });
  it('it does not grow without end, and what cannot be read counts as nothing', () => {
    const t = box(); for (let i = 0; i < 100; i++) keepOpen('m' + i, 'r' + i, [t]); expect(Object.keys(JSON.parse(Object.values(t.m)[0])).length).toBe(40); expect(id('m99', [t])).toBe('r99'); expect(id('m3', [t])).toBeNull();
    const bad: Box = { getItem: () => '{oops', setItem: () => { throw new Error('full'); } }; expect(id('sim', [bad])).toBeNull(); expect(() => keepOpen('sim', 'x', [bad])).not.toThrow(); expect(id('sim', [{ getItem: () => '[1]', setItem: () => undefined }])).toBeNull();
  });
});
