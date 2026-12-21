import { describe, it, expect } from 'vitest';
import type { ClosedTrade } from '../src/core/data/SimSource';
import { JOURNAL_ENTRY, bySetup, journalCsv, journalStats, plannedStops, rMultiple, withStops } from '../src/core/journal';
import { replayBook, replayTradeId } from '../src/core/replayJournal';

/* eslint-disable @typescript-eslint/no-explicit-any */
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
    const e = withStops({ [t3.id]: { ...JOURNAL_ENTRY.defaults(), tradeId: t3.id, entryCl: 'CL2', plannedSlPts: 30 } }, b.stops);
    expect([rMultiple(t1, e[t1.id]), rMultiple(t2, e[t2.id]), rMultiple(t3, e[t3.id])]).toEqual([2, null, 1]);
    expect(withStops({}, {})).toEqual({});
    // two trades in one contract are told apart by NIFTY at the fill
    expect(plannedStops([trade(1), trade(2, { spotIn: 24100 })], [patch('7|24000|CE', 24010, 23990), patch('7|24000|CE', 24100, 24070)])).toEqual({ 1: 20, 2: 30 });
    expect(plannedStops([trade(1, { inst: { type: 'FUT' } }), trade(2, { spotIn: null })], [patch('7|24000|CE', 24010, 23990)])).toEqual({});
  });
  it('the journal\'s numbers, breakdown and CSV work on them', () => {
    const b = replayBook([A, B] as any), [t3, t2, t1] = b.trades, mark = (id: number, cl: 'CL1' | 'CL2') => ({ ...JOURNAL_ENTRY.defaults(), tradeId: id, entryCl: cl });
    const e = withStops({ [t1.id]: mark(t1.id, 'CL1'), [t2.id]: mark(t2.id, 'CL2'), [t3.id]: mark(t3.id, 'CL1') }, b.stops), s = journalStats(b.trades, e, true);
    expect([s.trades, s.wins, s.rTrades, s.totalR]).toEqual([3, 2, 2, 4]);
    expect(bySetup(b.trades, e, true).slice(0, 2).map(r => [r.key, r.trades, r.wins, r.avgR])).toEqual([['CL1', 2, 2, 2], ['CL2', 1, 0, null]]);
    const rows = journalCsv(b.trades, e, true, t => b.no[t.id]).trim().split('\r\n').slice(1).map(r => r.split(',')[0]); expect(rows).toEqual(['1', '2', '3']);
  });
});
