import { describe, it, expect } from 'vitest';
import type { ClosedTrade } from '../src/core/data/SimSource';
import { JOURNAL_ENTRY, plannedStops, type JournalEntryV1 } from '../src/core/journal';
import { rowOfSim, rowsCsv } from '../src/core/book';
import { bySetup, summary } from '../src/core/bookStats';
import { replayBook, replayTradeId } from '../src/core/replayJournal';

/* eslint-disable @typescript-eslint/no-explicit-any */
const rowsOf = (b: ReturnType<typeof replayBook>, e: Record<number, JournalEntryV1> = {}) => b.trades.map(t => rowOfSim({ ...t, at0: b.no[t.id] * 60_000, at1: b.no[t.id] * 60_000 + 30_000 }, { book: 'sim', key: 'r' + t.id, note: '', from: 'Bar Replay', market: 'nifty', e: e[t.id], stop: b.stops[t.id], no: b.no[t.id] }));
const trade = (id: number, p: Partial<ClosedTrade> = {}): ClosedTrade => ({ id, name: 'NIFTY 01 Dec 24000 CE', inst: { type: 'CE', K: 24000, exp: 7 }, dir: 1, qty: 65, lots: 1, entry: 100, exit: 120, pts: 20,
  gross: 1300, charges: 50, openedAt: "14 Mar '24 10:35", closedAt: "14 Mar '24 11:20", entryWhy: 'Ticket', exitWhy: 'Nifty target level hit', spotIn: 24010, spotOut: 24050, ...p });
const patch = (key: string, inn: number, sl?: number) => ({ patch: { pos: { key, g0: 1, in: inn, ...(sl != null ? { sl } : {}) } } }) as any;
const A = { id: 'ra', created: '2026-12-22T01:00:00.000Z', paper: { closed: [trade(2, { gross: -650, spotIn: 24100, spotOut: 24060 }), trade(1)] }, drawings: [patch('7|24000|CE', 24010, 23990), patch('7|24000|CE', 24100)] };
const B = { id: 'rb', created: '2026-12-22T02:00:00.000Z', paper: { closed: [trade(1, { spotIn: 24200, spotOut: 24230 })] }, drawings: [patch('7|24000|CE', 24200, 24185)] };

describe('replay trades in the journal (0.28.0)', () => {
  it('one list over all replays, newest first, each trade with a number of its own that never changes', () => {
    const b = replayBook([A, B] as any);
    expect(b.trades.map(t => [t.replay, t.n])).toEqual([['rb', 1], ['ra', 2], ['ra', 1]]);
    expect(new Set(b.trades.map(t => t.id)).size).toBe(3);
    expect(b.trades.map(t => t.id)).toEqual([replayTradeId(B.created, 1), replayTradeId(A.created, 2), replayTradeId(A.created, 1)]);
    expect(b.trades.every(t => Number.isSafeInteger(t.id) && t.id > 0)).toBe(true);
    expect(replayBook([B, A] as any)).toEqual(b);                                        // the order they are loaded in does not matter
    expect(b.trades.map(t => b.no[t.id])).toEqual([3, 2, 1]);                              // shown as 1, 2, 3 in the order practised
    expect(replayBook([{ ...A, paper: null }, { ...B, paper: { closed: [] } }, { ...A, created: '' }] as any).trades).toEqual([]);
  });
  it('the stop planned at the fill gives the R by itself; a typed one wins; no plan, no R', () => {
    const b = replayBook([A, B] as any), [t3, t2, t1] = b.trades;
    expect([b.stops[t1.id], b.stops[t2.id], b.stops[t3.id]]).toEqual([20, undefined, 15]);
    const r = rowsOf(b, { [t3.id]: { ...JOURNAL_ENTRY.defaults(), tradeId: t3.id, entryCl: 'CL2', plannedSlPts: 30 } }), of = (id: number) => r.find(x => x.id === id)!.r;
    expect([of(t1.id), of(t2.id), of(t3.id)]).toEqual([2, null, 1]);
    // two trades in one contract are told apart by NIFTY at the fill
    expect(plannedStops([trade(1), trade(2, { spotIn: 24100 })], [patch('7|24000|CE', 24010, 23990), patch('7|24000|CE', 24100, 24070)])).toEqual({ 1: 20, 2: 30 });
    expect(plannedStops([trade(1, { inst: { type: 'FUT' } }), trade(2, { spotIn: null })], [patch('7|24000|CE', 24010, 23990)])).toEqual({});
  });
  it('the journal\'s numbers, breakdown and CSV work on them', () => {
    const b = replayBook([A, B] as any), [t3, t2, t1] = b.trades, mark = (id: number, cl: 'CL1' | 'CL2') => ({ ...JOURNAL_ENTRY.defaults(), tradeId: id, entryCl: cl });
    const r = rowsOf(b, { [t1.id]: mark(t1.id, 'CL1'), [t2.id]: mark(t2.id, 'CL2'), [t3.id]: mark(t3.id, 'CL1') }), s = summary(r, true, 'Asia/Kolkata');
    expect([s.n, s.wins, s.rN, s.rSum]).toEqual([3, 2, 2, 4]);
    expect(bySetup(r, true).slice(0, 2).map(g => [g.key, g.n, g.wins, g.rAvg])).toEqual([['CL1 · ST', 2, 2, 2], ['CL2 · ST + Re', 1, 0, null]]);
    expect(rowsCsv(r, true, 'Asia/Kolkata').trim().split('\r\n').slice(1).map(l => l.split(',')[0])).toEqual(['1', '2', '3']);
  });
});
