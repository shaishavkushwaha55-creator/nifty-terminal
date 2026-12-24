import { describe, it, expect } from 'vitest';
import { winRange } from '../src/core/journal';

// The groups by setup, rules and mistakes are tested in book.test.ts.
describe('the range of a win rate (0.25.0)', () => {
  it('95% (Wilson): 18 of 30 = 42–75%, 0 trades = none', () => {
    const r = winRange(18, 30)!;
    expect([Math.round(r[0] * 100), Math.round(r[1] * 100)]).toEqual([42, 75]);
    expect(winRange(0, 0)).toBeNull();
    const all = winRange(5, 5)!; expect(all[1]).toBe(1); expect(Math.round(all[0] * 100)).toBe(57);
  });
});
