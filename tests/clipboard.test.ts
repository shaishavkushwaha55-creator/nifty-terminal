import { describe, it, expect } from 'vitest';
import { cloneDrawings, parseInterval, pasteShift } from '../src/chart/clipboard';
import type { Drawing } from '../src/chart/drawings';

const base = (x: Partial<Drawing>): Drawing => ({ id: 'd1', kind: 'trend', pts: [{ g: 1000, p: 24000 }, { g: 1030, p: 24050 }], style: { color: '#2962ff', width: 2, dash: false, fill: false },
  folder: 'f1', hidden: true, locked: true, tfs: [5, 15], tf0: 5, created: 'a', updated: 'a', ...x });

describe('copy, paste and clone drawings (0.23.0)', () => {
  it('a copy keeps the look, levels, text and timeframes, gets a new id and moves 10 candles right', () => {
    const [c] = cloneDrawings([base({ text: 'PDA', name: 'Swing', levels: [{ v: 0.5, color: '#f00', on: true }] as never })], pasteShift(5), [], '2026-12-22T00:00:00.000Z');
    expect(c.id).not.toBe('d1');
    expect(c.pts).toEqual([{ g: 1050, p: 24000 }, { g: 1080, p: 24050 }]);
    expect([c.text, c.name, c.folder, c.tfs, c.tf0, c.style.color]).toEqual(['PDA', 'Swing (copy)', 'f1', [5, 15], 5, '#2962ff']);
    expect([c.hidden, c.locked, c.created]).toEqual([false, false, '2026-12-22T00:00:00.000Z']);
    expect((c.levels as unknown as { v: number }[])[0].v).toBe(0.5);
  });
  it('a copied patch is a new planned patch with its own number, not linked to a trade', () => {
    const p = base({ id: 'p1', kind: 'long', patch: { pid: 'P3', contract: { type: 'CE', K: 24000, exp: 5, side: 'buy' }, lots: 4, inTrade: true, pos: { key: '5|24000|CE', g0: 990 }, closed: false, pending: true } });
    const out = cloneDrawings([p, { ...p, id: 'p2', patch: { ...p.patch!, pid: 'P7' } }], 0, ['P3', 'P7', 'P2']);
    expect(out.map(c => c.patch!.pid)).toEqual(['P8', 'P9']);
    expect(out[0].patch).toEqual({ pid: 'P8', contract: { type: 'CE', K: 24000, exp: 5, side: 'buy' }, lots: 4, inTrade: false });
  });
  it('typed timeframes like TradingView', () => {
    expect(['1', '5', '15', '60', '1h', '240', '4H', 'd', 'W', 'm', '7', '30', ''].map(parseInterval)).toEqual([1, 5, 15, 60, 60, 240, 240, 'D', 'W', 'M', null, null, null]);
    expect([pasteShift(1), pasteShift(240), pasteShift('D')]).toEqual([10, 2400, 3750]);
  });
});

describe('a pasted copy can be seen', () => {
  it('leaves a hidden or locked folder, and shows on the timeframe it is pasted on', () => {
    const folders = { f1: { id: 'f1', name: 'Old', hidden: true, locked: false }, f2: { id: 'f2', name: 'Zones', hidden: false, locked: false } };
    const out = cloneDrawings([base({ folder: 'f1', tfs: [5] }), base({ id: 'd2', folder: 'f2', tfs: null }), base({ id: 'd3', folder: 'gone' })], 0, [], 'x', { folders, tf: 15 });
    expect(out.map(c => c.folder)).toEqual([null, 'f2', null]);
    expect(out.map(c => c.tfs)).toEqual([[5, 15], null, [5, 15]]);
  });
});
