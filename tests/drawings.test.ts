import { describe, it, expect } from 'vitest';
import { DrawingSet, distToSegment, drawingTitle, extendRay, gOfIndex, indexOfG, isLocked, visibleOn, drawingPath, drawingsPrefix, foldersPath, type Drawing } from '../src/chart/drawings';
import { SimSource } from '../src/core/data/SimSource';
import { MemoryStore } from '../src/core/storage/Store';
import { SyncStore } from '../src/core/storage/SyncStore';
import { loadDoc, saveDoc } from '../src/core/storage/docs';
import { DRAWING, DRAWING_FOLDERS } from '../src/core/storage/schemas';

const mk = (p: Partial<Drawing> = {}): Drawing => ({ id: 'd' + Math.random().toString(36).slice(2), kind: 'trend', pts: [{ g: 0, p: 100 }, { g: 10, p: 110 }],
  style: { color: '#2962ff', width: 2, dash: false, fill: true }, folder: null, hidden: false, locked: false, tfs: null, tf0: 5, created: '2026-12-20T00:00:00Z', updated: '', ...p });

describe('time anchors', () => {
  const src = new SimSource(20261220, () => 0);
  src.advance(400);
  const feed = src.chartFeed();
  it('a point drawn on 1m sits at the same time on 5m, 15m and 1h', () => {
    const b1 = feed.bars(1), n1 = b1.n, bars1 = b1.bars;
    const i = n1 - 37, g = bars1[i].g;                                     // a 1-minute bar
    expect(indexOfG(bars1, n1, g, 1)).toBe(i);
    expect(gOfIndex(bars1, n1, i, 1)).toBe(g);
    for (const tf of [5, 15, 60] as const) {
      const b = feed.bars(tf), idx = indexOfG(b.bars, b.n, g, tf), k = Math.floor(idx);
      expect(b.bars[k].g).toBeLessThanOrEqual(g);                          // inside the bar that contains that minute
      expect(k === b.n - 1 || b.bars[k + 1].g > g).toBe(true);
      expect(gOfIndex(b.bars, b.n, idx, tf)).toBeCloseTo(g, 9);            // and back to the same minute
    }
  });
  it('daily bars: a point keeps its day', () => {
    const d = feed.bars('D'), g = d.bars[d.n - 20].g + 100;
    const idx = indexOfG(d.bars, d.n, g, 375);
    expect(Math.floor(idx)).toBe(d.n - 20);
    expect(gOfIndex(d.bars, d.n, idx, 375)).toBeCloseTo(g, 9);
  });
  it('past the last bar (empty space on the right) the time keeps going at the bar spacing', () => {
    const b = feed.bars(5), last = b.bars[b.n - 1].g;
    expect(indexOfG(b.bars, b.n, last + 25, 5)).toBeCloseTo(b.n - 1 + 5, 9);
    expect(gOfIndex(b.bars, b.n, b.n - 1 + 3, 5)).toBeCloseTo(last + 15, 9);
  });
});

describe('geometry', () => {
  it('distance to a segment, and a ray continued to the chart edge', () => {
    expect(distToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distToSegment({ x: 15, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
    expect(extendRay({ x: 0, y: 50 }, { x: 10, y: 50 }, 200, 100)).toEqual({ x: 200, y: 50 });
    const e = extendRay({ x: 0, y: 100 }, { x: 10, y: 90 }, 200, 100);
    expect(e.y).toBeCloseTo(0, 9); expect(e.x).toBeCloseTo(100, 9);
  });
});

describe('drawing set', () => {
  it('add, change and remove report what to save; undo and redo bring it back', () => {
    const ds = new DrawingSet(), log: [string[], string[], boolean][] = [];
    ds.onChange = (c, r, f) => log.push([c, r, f]);
    const a = mk();
    ds.add(a); ds.update(a.id, { pts: [{ g: 1, p: 1 }, { g: 2, p: 2 }] }); ds.remove([a.id]);
    expect(log).toEqual([[[a.id], [], false], [[a.id], [], false], [[], [a.id], false]]);
    ds.undo(); expect(ds.items[a.id].pts[0]).toEqual({ g: 1, p: 1 });
    ds.undo(); expect(ds.items[a.id].pts[0]).toEqual({ g: 0, p: 100 });
    ds.undo(); expect(ds.items[a.id]).toBeUndefined();
    expect(ds.canUndo).toBe(false);
    ds.redo(); ds.redo(); ds.redo(); expect(ds.items[a.id]).toBeUndefined();
    expect(log.at(-1)).toEqual([[], [a.id], false]);
  });
  it('a drag is one undo step', () => {
    const ds = new DrawingSet(), a = mk(); ds.add(a);
    ds.checkpoint();                                               // drag starts
    for (let i = 1; i <= 20; i++) ds.update(a.id, { pts: [{ g: i, p: i }, { g: i + 1, p: i }] }, false);
    ds.undo();
    expect(ds.items[a.id].pts[0]).toEqual({ g: 0, p: 100 });
  });
  it('folders: hide or lock everything inside; deleting a folder keeps its drawings', () => {
    const ds = new DrawingSet(); const f = ds.addFolder('Weekly PDA');
    const a = mk({ folder: f.id }); ds.add(a);
    expect(visibleOn(ds.items[a.id], 5, ds.folders)).toBe(true);
    ds.updateFolder(f.id, { hidden: true }); expect(visibleOn(ds.items[a.id], 5, ds.folders)).toBe(false);
    ds.updateFolder(f.id, { hidden: false, locked: true }); expect(isLocked(ds.items[a.id], ds.folders)).toBe(true);
    ds.removeFolder(f.id);
    expect(ds.items[a.id].folder).toBeNull();
    expect(isLocked(ds.items[a.id], ds.folders)).toBe(false);
  });
  it('timeframe visibility', () => {
    const d = mk({ tfs: [240, 'D', 'W'] });
    expect(visibleOn(d, 'D', {})).toBe(true);
    expect(visibleOn(d, 5, {})).toBe(false);
    expect(visibleOn(mk({ tfs: null }), 1, {})).toBe(true);
    expect(visibleOn(mk({ hidden: true }), 5, {})).toBe(false);
  });
  it('names in the Object tree', () => {
    expect(drawingTitle(mk({ kind: 'hline', pts: [{ g: 0, p: 24150.5 }] }))).toBe('Horizontal line 24,150.5');
    expect(drawingTitle(mk({ kind: 'rect', pts: [{ g: 0, p: 24200 }, { g: 5, p: 24150 }] }))).toBe('Zone 24,150–24,200');
    expect(drawingTitle(mk({ kind: 'text', text: 'Weekly FVG' }))).toBe('Text “Weekly FVG”');
    expect(drawingTitle(mk({ name: 'H4 OB' }))).toBe('H4 OB');
  });
});

describe('saving drawings', () => {
  it('one row per drawing; drawings made on two devices both survive', async () => {
    const drive = Object.assign(new MemoryStore(), { load: async () => undefined });
    const pc = new SyncStore(new MemoryStore(), drive), phone = new SyncStore(new MemoryStore(), drive), wk = 'w1';
    const a = mk({ id: 'da' }), b = mk({ id: 'db', kind: 'rect' });
    await saveDoc(pc, DRAWING, drawingPath(wk, a.id), a);
    await saveDoc(phone, DRAWING, drawingPath(wk, b.id), b);
    await saveDoc(pc, DRAWING_FOLDERS, foldersPath(wk), { folders: [{ id: 'f1', name: 'H4 Context', hidden: false, locked: false }] });
    await pc.flush(); await phone.flush();
    const laptop = new SyncStore(new MemoryStore(), drive);
    const paths = (await laptop.list(drawingsPrefix(wk))).filter(p => p !== foldersPath(wk));
    expect(paths.sort()).toEqual([drawingPath(wk, 'da'), drawingPath(wk, 'db')]);
    expect((await loadDoc(laptop, DRAWING, drawingPath(wk, 'db'))).data.kind).toBe('rect');
    expect((await loadDoc(laptop, DRAWING_FOLDERS, foldersPath(wk))).data.folders[0].name).toBe('H4 Context');
  });
  it('drawings are not under sim/, so a phone may save them while the PC runs the market', () => {
    expect(drawingPath('w', 'd1').startsWith('sim/')).toBe(false);
  });
});

import { boxesOverlap, constrain45, magnetPrice, moveRectCorner, STARTER_PRESETS, favPreset, favTool } from '../src/chart/drawings';

describe('0.10.0: magnet, Shift, rectangle corners, groups, templates', () => {
  const bar = { o: 100, h: 110, l: 95, c: 105 };
  it('strong magnet always snaps; weak only near a price; off never', () => {
    expect(magnetPrice(bar, 108.7, 'strong', 2)).toBe(110);
    expect(magnetPrice(bar, 97, 'strong', 2)).toBe(95);
    expect(magnetPrice(bar, 108.7, 'weak', 2)).toBe(110);            // 1.3 pts × 2 px = 2.6 px away: snaps
    expect(magnetPrice(bar, 102.4, 'weak', 2)).toBe(100);            // 2.4 pts × 2 px = 4.8 px from 100: within 12 px, snaps
    expect(magnetPrice(bar, 102.4, 'weak', 10)).toBeNull();          // zoomed in: 24 px away, no snap
    expect(magnetPrice(bar, 102.5, 'weak', 1, 2)).toBeNull();        // 2.5 px away with a 2 px reach
    expect(magnetPrice(bar, 108.7, 'off', 2)).toBeNull();
  });
  it('Shift keeps a line level, upright or at 45°', () => {
    expect(constrain45({ x: 0, y: 0 }, { x: 100, y: 8 })).toEqual({ x: 100, y: 0 });
    expect(constrain45({ x: 0, y: 0 }, { x: 6, y: -90 })).toEqual({ x: 0, y: -90 });
    const d = constrain45({ x: 0, y: 0 }, { x: 100, y: -90 });
    expect(d.x).toBeCloseTo(95, 6); expect(d.y).toBeCloseTo(-95, 6);
  });
  it('a rectangle resizes from any of its four corners', () => {
    const r = [{ g: 0, p: 100 }, { g: 10, p: 120 }];
    expect(moveRectCorner(r, 0, { g: 2, p: 90 })).toEqual([{ g: 2, p: 90 }, { g: 10, p: 120 }]);
    expect(moveRectCorner(r, 1, { g: 12, p: 125 })).toEqual([{ g: 0, p: 100 }, { g: 12, p: 125 }]);
    expect(moveRectCorner(r, 2, { g: 3, p: 130 })).toEqual([{ g: 3, p: 100 }, { g: 10, p: 130 }]);    // corner (time of 0, price of 1)
    expect(moveRectCorner(r, 3, { g: 15, p: 95 })).toEqual([{ g: 0, p: 95 }, { g: 15, p: 120 }]);     // corner (time of 1, price of 0)
  });
  it('several drawings change, move or group in one undo step', () => {
    const ds = new DrawingSet(), a = mk({ id: 'a' }), b = mk({ id: 'b' }), c = mk({ id: 'c' });
    ds.add(a); ds.add(b); ds.add(c);
    let saved: string[] = []; ds.onChange = ch => { saved = ch; };
    ds.updateMany(['a', 'b'], d => ({ style: { ...d.style, color: '#f23645' } }));
    expect(saved).toEqual(['a', 'b']);
    expect([ds.items.a.style.color, ds.items.b.style.color, ds.items.c.style.color]).toEqual(['#f23645', '#f23645', '#2962ff']);
    const f = ds.groupInto('Weekly PDA', ['a', 'c']);
    expect([ds.items.a.folder, ds.items.b.folder, ds.items.c.folder]).toEqual([f.id, null, f.id]);
    ds.undo(); expect(ds.items.a.folder).toBeNull(); expect(ds.folders[f.id]).toBeUndefined();
    ds.undo(); expect(ds.items.a.style.color).toBe('#2962ff');
  });
  it('selection by area: boxes overlap', () => {
    expect(boxesOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 5, y0: 5, x1: 20, y1: 20 })).toBe(true);
    expect(boxesOverlap({ x0: 10, y0: 10, x1: 0, y1: 0 }, { x0: 11, y0: 0, x1: 20, y1: 5 })).toBe(false);
  });
  it('a label shows in the Object tree name', () => {
    expect(drawingTitle(mk({ kind: 'rect', pts: [{ g: 0, p: 24200 }, { g: 5, p: 24150 }], text: 'H4 OB' }))).toBe('Zone 24,150–24,200 “H4 OB”');
  });
  it('starter templates in the user’s terms, and favourite ids', () => {
    expect(STARTER_PRESETS.map(p => p.name)).toEqual(['FVG', 'OB', 'Liquidity', 'Swing High', 'Swing Low']);
    expect(STARTER_PRESETS.find(p => p.name === 'FVG')).toMatchObject({ kind: 'rect', extend: true, style: { fill: true } });
    expect([favTool('rect'), favPreset('p-fvg')]).toEqual(['tool:rect', 'preset:p-fvg']);
  });
});

import { FIB_LEVELS, GANN_LEVELS, fibPrice, gannPrice, gannTime, levelsOf, presetFrom, presetPatch, tlevelsOf } from '../src/chart/drawings';

describe('0.11.0: Fib retracement and Gann Box', () => {
  const up = [{ g: 100, p: 24000 }, { g: 160, p: 24300 }];          // drawn from a swing low to a swing high
  it('Fib: 1 at the first point, 0 at the second, like TradingView; Reverse swaps', () => {
    expect([fibPrice(up, 0), fibPrice(up, 1), fibPrice(up, 0.5), fibPrice(up, 0.618)]).toEqual([24300, 24000, 24150, 24114.6]);
    expect(fibPrice(up, 1.618)).toBe(23814.6);                                   // extension beyond the first point
    expect([fibPrice(up, 0, true), fibPrice(up, 0.618, true)]).toEqual([24000, 24185.4]);
  });
  it('Gann Box: price and time levels from the first point to the second', () => {
    expect([gannPrice(up, 0), gannPrice(up, 0.25), gannPrice(up, 1)]).toEqual([24000, 24075, 24300]);
    expect(gannPrice(up, 0.25, true)).toBe(24225);
    expect([gannTime(up, 0), gannTime(up, 0.5), gannTime(up, 1)]).toEqual([100, 130, 160]);
  });
  it('default levels like TradingView, own levels kept', () => {
    expect(FIB_LEVELS.filter(l => l.on).map(l => l.v)).toEqual([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618]);
    expect(GANN_LEVELS.map(l => l.v)).toEqual([0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]);
    const fib = mk({ kind: 'fib', pts: up });
    expect(levelsOf(fib)).toBe(FIB_LEVELS); expect(levelsOf(mk({ kind: 'gann', pts: up }))).toBe(GANN_LEVELS); expect(tlevelsOf(fib)).toBe(GANN_LEVELS);
    const own = [{ v: 0.705, on: true, color: '#ff9800' }];
    expect(levelsOf({ ...fib, levels: own })).toBe(own);
  });
  it('names in the Object tree', () => {
    expect(drawingTitle(mk({ kind: 'fib', pts: up }))).toBe('Fib 24,000 → 24,300');
    expect(drawingTitle(mk({ kind: 'gann', pts: up }))).toBe('Gann Box 24,000–24,300');
  });
  it('a template keeps levels and reverse, as copies', () => {
    const d = mk({ kind: 'fib', pts: up, reverse: true, extend: true, levels: [{ v: 0.62, on: true, color: '#089981' }, { v: 0.79, on: false, color: '#f23645' }] });
    const p = presetFrom('My Fib', d);
    expect(p).toMatchObject({ name: 'My Fib', kind: 'fib', reverse: true, extend: true, levels: d.levels });
    const patch = presetPatch(p);
    patch.levels![0].v = 0.5;
    expect(p.levels![0].v).toBe(0.62);                                          // the template is not changed by the drawing
    const g = presetFrom('Box', mk({ kind: 'gann', pts: up }));
    expect(g.tlevels!.length).toBe(7); expect(g.extend).toBeUndefined();
    expect(presetPatch(presetFrom('Zone', mk({ kind: 'rect', pts: up, extend: true })))).toEqual({ style: expect.any(Object), extend: true });
  });
});

describe('drawing styles (0.18.0)', () => {
  it('older drawings keep their look: dash on = dashed, off = solid; the new line style wins when set', async () => {
    const { lineOf, dashOf } = await import('../src/chart/drawings');
    expect(lineOf({ color: '#fff', width: 1, dash: true, fill: false })).toBe('dashed');
    expect(lineOf({ color: '#fff', width: 1, dash: false, fill: false })).toBe('solid');
    expect(lineOf({ color: '#fff', width: 2, dash: true, fill: false, line: 'dotted' })).toBe('dotted');
    expect(dashOf({ color: '#fff', width: 1, dash: false, fill: false })).toEqual([]);
    expect(dashOf({ color: '#fff', width: 2, dash: true, fill: false })).toEqual([8, 6]);              // dashes grow with the width
    expect(dashOf({ color: '#fff', width: 4, dash: true, fill: false, line: 'dotted' })).toEqual([4, 7]);
  });
});
