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
