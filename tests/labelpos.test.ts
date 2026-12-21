import { describe, it, expect } from 'vitest';
import { hasTextPos, presetFrom, presetPatch, spanText, textPosOf, type Drawing } from '../src/chart/drawings';

const d = (x: Partial<Drawing>): Drawing => ({ id: 'd1', kind: 'hline', pts: [{ g: 0, p: 24000 }], style: { color: '#2962ff', width: 2, dash: false, fill: false },
  folder: null, hidden: false, locked: false, tfs: null, tf0: 5, created: '', updated: '', ...x });

describe('label position (0.24.0)', () => {
  it('missing = where labels always were', () => {
    expect((['hline', 'hray', 'trend', 'ray', 'arrow', 'vline', 'rect'] as const).map(k => textPosOf({ kind: k }))).toEqual([
      { h: 'left', v: 'top' }, { h: 'left', v: 'top' }, { h: 'center', v: 'top' }, { h: 'center', v: 'top' }, { h: 'center', v: 'top' }, { h: 'right', v: 'top' }, { h: 'left', v: 'top' }]);
    expect(textPosOf({ kind: 'hline', textH: 'right', textV: 'middle' })).toEqual({ h: 'right', v: 'middle' });
    expect((['fib', 'gann', 'text', 'range', 'long', 'short'] as const).some(hasTextPos)).toBe(false);
  });
  it('templates keep the position, only for drawings that have one', () => {
    const p = presetFrom('PDH', d({ textH: 'right', textV: 'middle' }));
    expect([p.textH, p.textV]).toEqual(['right', 'middle']);
    expect(presetPatch(p)).toMatchObject({ textH: 'right', textV: 'middle' });
    expect(presetFrom('plain', d({})).textH).toBeUndefined();
    expect('textH' in presetPatch(presetFrom('plain', d({})))).toBe(false);
    const f = presetFrom('fib', d({ kind: 'fib', pts: [{ g: 0, p: 1 }, { g: 1, p: 2 }], textH: 'right' }));
    expect(f.textH).toBeUndefined();
  });
  it('measure time in market minutes (375 a session)', () => {
    expect([0, 45, 60, 135, 374, 375, 375 + 120, 750, -90].map(m => spanText(m))).toEqual(['0m', '45m', '1h', '2h 15m', '6h 14m', '1d', '1d 2h', '2d', '1h 30m']);
  });
});
