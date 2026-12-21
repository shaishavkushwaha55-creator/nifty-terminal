import { describe, it, expect } from 'vitest';
import type { ClosedTrade } from '../src/core/data/SimSource';
import { JOURNAL_ENTRY, byMistake, byRules, bySetup, winRange, type JournalEntryV1 } from '../src/core/journal';

let id = 1;
const trade = (gross: number, charges = 50, p: Partial<ClosedTrade> = {}): ClosedTrade => ({ id: id++, name: 'NIFTY 01 Dec 24100 CE', inst: { type: 'CE', K: 24100, exp: 1 }, dir: 1, qty: 65, lots: 1,
  entry: 100, exit: 110, pts: 10, gross, charges, openedAt: '30 Nov 09:30', closedAt: '30 Nov 10:00', entryWhy: 'Ticket', exitWhy: 'Manual exit', spotIn: 24000, spotOut: 24040, ...p });
const entry = (p: Partial<JournalEntryV1>): JournalEntryV1 => ({ ...JOURNAL_ENTRY.defaults(), ...p });

describe('journal breakdown (0.25.0)', () => {
  it('95% win-rate range (Wilson): 18 of 30 = 42–75%, 0 trades = none', () => {
    const r = winRange(18, 30)!;
    expect([Math.round(r[0] * 100), Math.round(r[1] * 100)]).toEqual([42, 75]);
    expect(winRange(0, 0)).toBeNull();
    const all = winRange(5, 5)!; expect(all[1]).toBe(1); expect(Math.round(all[0] * 100)).toBe(57);
  });
  it('by entry type: CL rows always, Not marked only when used; net after charges; R from the planned SL', () => {
    const a = trade(1000), b = trade(-500), c = trade(2000), d = trade(300);
    const e = { [a.id]: entry({ entryCl: 'CL1', plannedSlPts: 20 }), [b.id]: entry({ entryCl: 'CL1', plannedSlPts: 20 }), [c.id]: entry({ entryCl: 'CL2' }) };
    const rows = bySetup([a, b, c, d], e, true);
    expect(rows.map(r => [r.key, r.trades, r.wins, r.net])).toEqual([['CL1', 2, 1, 950 - 550], ['CL2', 1, 1, 1950], ['CL3', 0, 0, 0], ['', 1, 1, 250]]);
    expect(rows[0].profitFactor).toBeCloseTo(950 / 550, 6);
    expect(rows[0].avgR).toBe(2);                      // both +40 NIFTY points on a 20-point SL
    expect([rows[0].perTrade, rows[0].lost]).toEqual([200, -550]);
    expect(bySetup([a], { [a.id]: entry({ entryCl: 'CL3' }) }, false).map(r => r.key)).toEqual(['CL1', 'CL2', 'CL3']);
    expect(bySetup([a], {}, false)[3].net).toBe(1000);   // before charges
  });
  it('by rules followed', () => {
    const a = trade(1000), b = trade(-800), c = trade(-200);
    const rows = byRules([a, b, c], { [a.id]: entry({ rulesFollowed: true }), [b.id]: entry({ rulesFollowed: false }) }, false);
    expect(rows.map(r => [r.key, r.trades, r.net])).toEqual([['yes', 1, 1000], ['no', 1, -800], ['', 1, -200]]);
  });
  it('mistakes: Valid Loss left out, psychology counted per tag, the most costly first', () => {
    const a = trade(-3000), b = trade(-1000), c = trade(500), d = trade(-700);
    const e = { [a.id]: entry({ category: 'Rule Violation', psychology: ['Revenge', 'SL move'] }), [b.id]: entry({ category: 'Execution Error', psychology: ['Revenge'] }),
      [c.id]: entry({ psychology: ['Early close'] }), [d.id]: entry({ category: 'Valid Loss' }) };
    const rows = byMistake([a, b, c, d], e, false);
    expect(rows.map(r => [r.label, r.trades, r.lost])).toEqual([['Revenge', 2, -4000], ['Rule Violation', 1, -3000], ['SL move', 1, -3000], ['Execution Error', 1, -1000], ['Early close', 1, 0]]);
    expect(rows.find(r => r.label === 'Early close')!.net).toBe(500);
    expect(byMistake([a], {}, false)).toEqual([]);
  });
});
