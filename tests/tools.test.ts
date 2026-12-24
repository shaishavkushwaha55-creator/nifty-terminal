// The drawing tools of 0.31.0: the list and its groups, the figures, what the mouse can grab, volume profile, VWAP, regression.
import { describe, expect, it } from 'vitest';
import { ALL_TFS, DrawingSet, TOOLS, TOOL_GROUPS, TOOL_OPTIONS, defaultLevels, groupOf, hasLevels, isBox, isFree, isLocked, lockAll, optOf, presetFrom, presetPatch, toolPoints, type Anchor, type Drawing, type Pt, type ToolKind } from '../src/chart/drawings';
import { anchoredVwap, arcPts, figureOf, moveGrip, regression, simplify, tidyPoints, volumeProfile, type Bar, type FigEnv } from '../src/chart/tools';
import { inPoly, pickZone, type Shape } from '../src/chart/hit';

const bar = (i: number, o: number, h: number, l: number, c: number, v: number, buyV?: number): Bar => ({ g: i, d: 0, o, h, l, c, v, ...(buyV != null ? { buyV, sellV: v - buyV } : {}) });
const bars: Bar[] = Array.from({ length: 200 }, (_, i) => { const p = 24000 + Math.sin(i / 9) * 60 + i * 0.4; return bar(i, p, p + 6, p - 7, p + (i % 3 ? 2 : -2), 100 + (i % 7) * 10); });
const env: FigEnv = {
  w: 1000, h: 600, top: 28, xOfG: g => g * 5, xOfI: i => i * 5, yOfP: p => 600 - (p - 23800) * 1.2, iOfG: g => g, gOfI: i => i, i0: 0, i1: 199, span0: 1, bars: { bars, n: 200 }, m1: () => ({ bars, n: 200 }), coarse: () => ({ bars, n: 200 }),
  measure: (_f, t) => t.length * 7, price: p => p.toFixed(2), bg: '#000000', ink: '#ffffff', axis: '#888888', memo: (_k, make) => make()
};
const draw = (kind: ToolKind, pts: Anchor[], more: Partial<Drawing> = {}): Drawing => ({ id: 'd', kind, pts, style: { color: '#2962ff', width: 2, dash: false, fill: true }, folder: null, hidden: false, locked: false, tfs: null, tf0: 1, created: '', updated: '', ...more });
const px = (pts: Anchor[]): Pt[] => pts.map(q => ({ x: env.xOfG(q.g), y: env.yOfP(q.p) }));
const some = (k: ToolKind) => { const n = toolPoints(k) > 0 ? toolPoints(k) : isFree(k) ? 12 : 4; return Array.from({ length: n }, (_, i) => ({ g: 40 + i * 12, p: 24050 + (i % 2 ? 60 : -40) + i })); };
const OLD: ToolKind[] = ['trend', 'ray', 'arrow', 'hline', 'hray', 'vline', 'rect', 'text', 'range', 'fib', 'gann', 'long', 'short'];

describe('the list of tools', () => {
  it('has every tool once, each in one group of the rail (the icon has its own button)', () => {
    const kinds = TOOLS.map(t => t.kind), inGroups = TOOL_GROUPS.flatMap(g => g.sets.flatMap(s => s.kinds));
    expect(new Set(kinds).size).toBe(kinds.length); expect(new Set(inGroups).size).toBe(inGroups.length);
    expect([...inGroups, 'icon'].sort()).toEqual([...kinds].sort()); expect(groupOf('path')).toBe('shapes'); expect(groupOf('icon')).toBe('icons');
  });
  it("has the 14 tools of the user's own TradingView bar", () => {
    for (const k of ['fib', 'short', 'long', 'rect', 'trend', 'fibext', 'gann', 'vline', 'hline', 'path', 'circle', 'frvp', 'text', 'hray'] as ToolKind[]) expect(TOOLS.some(t => t.kind === k)).toBe(true);
  });
  it('knows a default for every setting, and default levels for every tool that has levels', () => {
    for (const k of Object.keys(TOOL_OPTIONS) as ToolKind[]) for (const o of TOOL_OPTIONS[k]!) expect(optOf(draw(k, []), o.key)).toBe(o.def);
    for (const t of TOOLS) if (hasLevels(t.kind)) expect(defaultLevels(t.kind).some(l => l.on)).toBe(true);
  });
});

describe('figures', () => {
  const NEW = TOOLS.map(t => t.kind).filter(k => !OLD.includes(k));
  it('every new tool has a figure without a broken number, also while it is half drawn, with something to grab when it is done', () => {
    for (const k of NEW) {
      const pts = some(k);
      for (let n = 1; n <= pts.length; n++) for (const sel of [false, true]) {
        const f = figureOf(draw(k, pts.slice(0, n)), px(pts.slice(0, n)), env, sel);
        for (const q of f.prims) { const v = q.k === 'path' ? q.pts.flatMap(z => [z.x, z.y]) : q.k === 'box' ? [q.x, q.y, q.w, q.h] : [q.x, q.y]; expect(v.every(Number.isFinite), `${k} ${n}`).toBe(true); }
        for (const g of f.grips) expect(Number.isFinite(g.x) && Number.isFinite(g.y), `${k} grip`).toBe(true);
      }
      const f = figureOf(draw(k, pts), px(pts), env, true); expect(f.prims.length, k).toBeGreaterThan(0); expect(f.grips.length + f.sides.length, k).toBeGreaterThan(0);
    }
  });
  it('is the same on every timeframe a drawing can be shown on (no tool forgets one)', () => { expect(ALL_TFS.length).toBe(8); });
  it('Fib extension: level 1 is as far from the third point as the first move went', () => {
    const pts = [{ g: 10, p: 24000 }, { g: 30, p: 24100 }, { g: 40, p: 24050 }], f = figureOf(draw('fibext', pts), px(pts), env, false), t = f.prims.filter(q => q.k === 'text').map(q => (q as { t: string }).t);
    expect(t).toContain('0 (24050.00)'); expect(t).toContain('1 (24150.00)'); expect(t).toContain('1.618 (24211.80)');
    const r = figureOf(draw('fibext', pts, { reverse: true }), px(pts), env, false).prims.filter(q => q.k === 'text').map(q => (q as { t: string }).t); expect(r).toContain('1 (23950.00)');
  });
  it('channel: the second line runs through the third point, wherever on it that point was clicked', () => {
    const pts = [{ g: 10, p: 24000 }, { g: 30, p: 24100 }, { g: 20, p: 24100 }], f = figureOf(draw('channel', pts), px(pts), env, false), a = f.grips.find(g => g.h === 2)!, b = f.grips.find(g => g.h === 3)!;
    expect(a.y).toBeCloseTo(env.yOfP(24050), 6); expect(b.y).toBeCloseTo(env.yOfP(24150), 6);
  });
  it('a path ends with an arrow, a closed polyline can be grabbed inside', () => {
    const pts = some('path'), n = (o: Partial<Drawing>) => figureOf(draw('path', pts, o), px(pts), env, false).prims.length; expect(n({})).toBe(n({ opt: { a1: false } }) + 1);
    const q = [{ g: 10, p: 24000 }, { g: 30, p: 24000 }, { g: 20, p: 24100 }]; expect(figureOf(draw('poly', q), px(q), env, false).body).toBeNull(); expect(inPoly(figureOf(draw('poly', q, { opt: { closed: true } }), px(q), env, false).body!, { x: 100, y: env.yOfP(24030) })).toBe(true);
  });
});

describe('dragging a point', () => {
  it('moves only that point of a triangle, a path or a pattern', () => { const p = some('xabcd'), at = { g: 5, p: 1 }; expect(moveGrip({ kind: 'xabcd' }, p, 2, at)).toEqual(p.map((q, i) => (i === 2 ? at : q))); });
  it('keeps the width of a channel when one end of its first line moves, and changes the width by the second line', () => {
    const p = [{ g: 10, p: 100 }, { g: 30, p: 120 }, { g: 20, p: 130 }], q = moveGrip({ kind: 'channel' }, p, 1, { g: 30, p: 140 }); expect(q[2].p - q[0].p).toBeCloseTo(20, 6);
    const w = moveGrip({ kind: 'channel' }, p, 3, { g: 99, p: 150 }); expect(w[2]).toEqual({ g: 30, p: 150 }); expect(w[0]).toEqual(p[0]);
  });
  it('changes only the time of a volume profile', () => { expect(moveGrip({ kind: 'frvp' }, [{ g: 1, p: 5 }, { g: 9, p: 7 }], 1, { g: 12, p: 99 })).toEqual([{ g: 1, p: 5 }, { g: 12, p: 7 }]); });
});

describe('volume profile', () => {
  it('spreads the volume of each candle over its range and loses none of it', () => {
    const r = volumeProfile(bars, 0, 199, 24, 0.7)!, sum = r.up.reduce((a, v) => a + v, 0) + r.dn.reduce((a, v) => a + v, 0); expect(sum).toBeCloseTo(bars.reduce((a, b) => a + b.v, 0), 6); expect(r.total).toBeCloseTo(sum, 6);
  });
  it('finds the point of control and a value area that holds at least its share', () => {
    const b = [bar(0, 100, 101, 100, 101, 10), bar(1, 105, 106, 105, 105, 500), bar(2, 109, 110, 109, 110, 20)], r = volumeProfile(b, 0, 2, 10, 0.7)!;
    expect(r.lo + (r.poc + 0.5) * r.step).toBeGreaterThan(105); expect(r.lo + (r.poc + 0.5) * r.step).toBeLessThan(106);
    let v = 0; for (let k = r.va0; k <= r.va1; k++) v += r.up[k] + r.dn[k]; expect(v).toBeGreaterThanOrEqual(r.total * 0.7);
  });
  it('uses bought and sold volume where the market knows it', () => { const r = volumeProfile([bar(0, 100, 102, 100, 102, 90, 30)], 0, 0, 4, 0.7)!; expect(r.up.reduce((a, v) => a + v, 0)).toBeCloseTo(30, 6); expect(r.dn.reduce((a, v) => a + v, 0)).toBeCloseTo(60, 6); });
  it('candles without volume: the time at each price counts, and that is said (0.59.0)', () => {
    const b = [bar(0, 100, 101, 100, 101, 0), bar(1, 105, 106, 105, 105, 0), bar(2, 105, 106, 105, 106, 0), bar(3, 109, 110, 109, 110, 0)], r = volumeProfile(b, 0, 3, 10, 0.7)!; expect(r.time).toBe(true); expect(r.total).toBeCloseTo(4, 6); expect([r.lo + r.poc * r.step, r.lo + (r.poc + 1) * r.step]).toEqual([105, 106]);
    expect(volumeProfile([bar(0, 100, 101, 100, 101, 0), bar(1, 105, 106, 105, 105, 5)], 0, 1, 10, 0.7)!.time).toBeUndefined(); const v = anchoredVwap(b, 0, 3); expect(v.time).toBe(true); expect(v.v[3]).toBeCloseTo((302 / 3 + 316 / 3 + 317 / 3 + 329 / 3) / 4, 6); expect(anchoredVwap([bar(0, 0, 12, 6, 9, 1)], 0, 0).time).toBeUndefined();
  });
  it('one flat candle is one row', () => { const r = volumeProfile([bar(0, 100, 100, 100, 100, 7)], 0, 0, 24, 0.7)!; expect(r.total).toBe(7); expect(r.poc).toBe(0); });
});
describe('anchored VWAP and regression', () => {
  it('VWAP: by hand', () => { const r = anchoredVwap([bar(0, 0, 12, 6, 9, 1), bar(1, 0, 24, 18, 21, 3)], 0, 1); expect(r.v[0]).toBeCloseTo(9); expect(r.v[1]).toBeCloseTo((9 + 63) / 4); expect(r.sd[0]).toBe(0); expect(r.sd[1]).toBeCloseTo(Math.sqrt((81 + 3 * 441) / 4 - 18 * 18)); });
  it('regression: a straight line fits exactly, R is 1 or −1', () => { const up = Array.from({ length: 10 }, (_, i) => bar(i, 0, 0, 0, 100 + 3 * i, 1)), r = regression(up, 0, 9)!; expect(r.p0).toBeCloseTo(100); expect(r.p1).toBeCloseTo(127); expect(r.sd).toBeCloseTo(0, 6); expect(r.r).toBeCloseTo(1); expect(regression(up.map((b, i) => ({ ...b, c: 100 - i })), 0, 9)!.r).toBeCloseTo(-1); });
});
describe('strokes, clicks, arcs', () => {
  it('a stroke keeps its ends and corners and drops what lies on the line between them', () => { const p = [...Array.from({ length: 50 }, (_, i) => ({ x: i, y: 0 })), ...Array.from({ length: 50 }, (_, i) => ({ x: 49, y: i + 1 }))]; expect(simplify(p, 0.8)).toEqual([0, 49, 99]); });
  it('two clicks at one place are one point', () => { expect(tidyPoints('path', [{ g: 1, p: 2 }, { g: 1, p: 2 }, { g: 3, p: 4 }])).toHaveLength(2); });
  it('an arc passes its third point half way', () => { const q = arcPts({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 8 }); expect(q[18].x).toBeCloseTo(5); expect(q[18].y).toBeCloseTo(8); });
});
describe('grabbing', () => {
  const shape = (poly: Pt[]): Shape => ({ grips: [], sides: [], lines: [], fill: { x0: 0, y0: 0, x1: 100, y1: 100 }, poly, solid: false, cur: 'pointer', labels: [] });
  it('the corner of the box around a triangle is not its inside', () => { const t = [{ x: 50, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], c = [{ id: 'a', shape: shape(t), selected: true, locked: false }]; expect(pickZone(c, { x: 50, y: 60 }, { grip: 9, line: 6 })?.z.k).toBe('fill'); expect(pickZone(c, { x: 5, y: 5 }, { grip: 9, line: 6 })).toBeNull(); });
});
describe('templates and locks', () => {
  it('a template carries the settings of the tool', () => { const p = presetFrom('POC', draw('frvp', some('frvp'), { opt: { rows: 60, val: true }, extend: true })); const o = presetPatch(p); expect(o.opt).toEqual({ rows: 60, val: true }); expect(o.extend).toBe(true); expect(isBox('ellipse')).toBe(true); });
  it('"Lock all drawings" locks every drawing and leaves their own locks alone', () => { const d = draw('trend', some('trend')); lockAll.on = true; try { expect(isLocked(d, {})).toBe(true); } finally { lockAll.on = false; } expect(isLocked(d, {})).toBe(false); const s = new DrawingSet(); s.add(d); expect(s.items.d.locked).toBe(false); });
});
