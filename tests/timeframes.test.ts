import { describe, expect, it } from 'vitest';
import { MAX_MIN, OFFERED, USUAL, okTf, parseInterval, sortTfs, tfClass, tfMinutes, tfName, toolbarTfs, type TF } from '../src/chart/timeframes';
import { visibleOn, type Drawing } from '../src/chart/drawings';
import { SimSource } from '../src/core/data/SimSource';

describe('timeframes', () => {
  it('names and typing', () => {
    expect([1, 3, 60, 75, 120, 240, 'D'].map(t => tfName(t as TF))).toEqual(['1m', '3m', '1h', '75m', '2h', '4h', 'D']);
    expect(['3', '75', '1h', 'H', '2H', '4h', 'd', '1W', 'M', '1M'].map(parseInterval)).toEqual([3, 75, 60, 60, 120, 240, 'D', 'W', 'M', 'M']);
    expect(['0', '', '-5', '375', '7H', '2D', 'abc', '1.5', '5M'].map(parseInterval)).toEqual([null, null, null, null, null, null, null, null, null]); expect(parseInterval('6h')).toBe(360); expect(MAX_MIN).toBe(374);
    for (const t of OFFERED) expect(parseInterval(tfName(t).replace(/m$/, ''))).toBe(t);
  });
  it('the toolbar list', () => { expect(toolbarTfs(undefined)).toBe(USUAL); expect(toolbarTfs([])).toBe(USUAL); expect(toolbarTfs(['D', 3, 75, 3, 999, 'x'])).toEqual([3, 75, 'D']); expect(sortTfs(['M', 'D', 'W', 240, 1])).toEqual([1, 240, 'D', 'W', 'M']); expect(okTf(2.5)).toBe(false); expect(tfMinutes('W')).toBe(1875); });
  it('a drawing for 1m also shows on 2m and 3m, one for 1h on 75m', () => {
    expect([1, 3, 5, 14, 30, 75, 239, 300, 'W'].map(t => tfClass(t as TF))).toEqual([1, 1, 5, 5, 15, 60, 60, 240, 'W']);
    const d = { tfs: [1], hidden: false, folder: null } as unknown as Drawing; expect([1, 3, 5, 'D'].map(t => visibleOn(d, t as TF, {}))).toEqual([true, true, false, false]); expect(visibleOn({ ...d, tfs: [60] }, 75, {})).toBe(true); expect(visibleOn({ ...d, tfs: [3] }, 3, {})).toBe(true); expect(visibleOn({ ...d, tfs: null }, 7, {})).toBe(true);
  });
  it('candles of 3, 7, 75 and 125 minutes are made of the right minutes', () => {
    const s = new SimSource({ seed: 5, steps: 0 } as never), m = s.mk.bars(1), M = m.bars as { g: number; d: number; m: number; o: number; h: number; l: number; c: number; v: number }[];
    for (const n of [3, 7, 75, 125]) {
      const b = s.mk.bars(n), B = b.bars as typeof M, last = B[b.n - 2]; const part = M.slice(0, m.n).filter(x => x.d === last.d && x.m >= last.m && x.m < last.m + n);
      expect(last.m % n).toBe(0); expect([last.o, last.h, last.l, last.c, last.v]).toEqual([part[0].o, Math.max(...part.map(x => x.h)), Math.min(...part.map(x => x.l)), part[part.length - 1].c, part.reduce((a, x) => a + x.v, 0)]);
      if (375 % n === 0) expect(B.slice(0, b.n).filter(x => x.d === last.d - 1).length).toBe(375 / n);
    }
  });
});
