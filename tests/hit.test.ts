import { describe, expect, it } from 'vitest';
import { boxOf, emptyShape, MOUSE, moveEdge, nudgeStep, pickZone, smallestFill, squareFrom, TOUCH, zoneAt, type Candidate, type Shape } from '../src/chart/hit';
import { candlesAfter, DrawingSet, gAfter, gOfIndex, indexOfG, tickP, type Drawing } from '../src/chart/drawings';
import { movePatchSide } from '../src/core/patch';

/** A box shape like a zone: four corners, four sides, an inside. */
const box = (x0: number, y0: number, x1: number, y1: number, o: Partial<Shape> = {}): Shape => ({
  ...emptyShape(), grips: [{ h: 0, x: x0, y: y0, cur: 'nwse-resize' }, { h: 1, x: x1, y: y1, cur: 'nwse-resize' }, { h: 2, x: x0, y: y1, cur: 'nesw-resize' }, { h: 3, x: x1, y: y0, cur: 'nesw-resize' }],
  sides: [{ e: 'y0', a: { x: x0, y: y0 }, b: { x: x1, y: y0 }, cur: 'ns-resize' }, { e: 'y1', a: { x: x0, y: y1 }, b: { x: x1, y: y1 }, cur: 'ns-resize' },
    { e: 'x0', a: { x: x0, y: y0 }, b: { x: x0, y: y1 }, cur: 'ew-resize' }, { e: 'x1', a: { x: x1, y: y0 }, b: { x: x1, y: y1 }, cur: 'ew-resize' }],
  fill: boxOf({ x: x0, y: y0 }, { x: x1, y: y1 }), ...o });
const c = (id: string, shape: Shape, selected = false, locked = false): Candidate => ({ id, shape, selected, locked });

describe('what the mouse grabs (0.29.0)', () => {
  const s = box(100, 100, 300, 200);
  it('a whole side resizes, not only its corners', () => {
    for (let x = 115; x <= 285; x += 5) expect(zoneAt(s, { x, y: 103 }, MOUSE)).toMatchObject({ k: 'edge', e: 'y0', cur: 'ns-resize' });
    for (let y = 115; y <= 185; y += 5) expect(zoneAt(s, { x: 297, y }, MOUSE)).toMatchObject({ k: 'edge', e: 'x1', cur: 'ew-resize' });
    expect(zoneAt(s, { x: 200, y: 95 }, MOUSE)).toMatchObject({ k: 'edge', e: 'y0' });        // a little outside counts too
    expect(zoneAt(s, { x: 200, y: 93 }, MOUSE)).toBeNull();
  });
  it('corners win over sides, the inside is the rest', () => {
    expect(zoneAt(s, { x: 104, y: 104 }, MOUSE)).toMatchObject({ k: 'grip', h: 0, cur: 'nwse-resize' });
    expect(zoneAt(s, { x: 200, y: 150 }, MOUSE)).toMatchObject({ k: 'fill' });
    expect(zoneAt(s, { x: 120, y: 120 }, TOUCH)).toMatchObject({ k: 'fill' });               // 28 px from the corner
    expect(zoneAt(s, { x: 113, y: 113 }, TOUCH)).toMatchObject({ k: 'grip', h: 0 });          // a finger reaches further
  });
  it('a small box still has a middle to move it by', () => {
    const t = box(100, 100, 124, 116);
    expect(zoneAt(t, { x: 112, y: 108 }, MOUSE)).toMatchObject({ k: 'fill' });
    expect(zoneAt(t, { x: 112, y: 108 }, TOUCH)).toMatchObject({ k: 'fill' });
    expect(zoneAt(t, { x: 112, y: 99 }, MOUSE)).toMatchObject({ k: 'edge', e: 'y0' });
  });
  it('a small zone inside a big one is reachable; a selected drawing keeps its inside', () => {
    const big = c('big', box(0, 0, 600, 400)), small = c('small', box(200, 150, 260, 190));
    expect(pickZone([big, small], { x: 230, y: 170 }, MOUSE)!.id).toBe('small');
    expect(smallestFill([big, small], { x: 230, y: 170 })).toBe('small');
    expect(pickZone([c('big', big.shape, true), small], { x: 230, y: 170 }, MOUSE)!.id).toBe('big');       // it is being moved: it does not slip
    expect(pickZone([c('big', big.shape, true), small], { x: 230, y: 151 }, MOUSE)).toMatchObject({ id: 'small', z: { k: 'edge' } });
    expect(smallestFill([c('big', big.shape, true), small], { x: 230, y: 170 })).toBe('small');              // but a click goes to the small one
  });
  it('the nearest of two lines, a selected one on a near tie, corners of the selected one first', () => {
    const L = (y: number): Shape => ({ ...emptyShape(), lines: [[{ x: 0, y }, { x: 500, y }]] });
    expect(pickZone([c('a', L(100)), c('b', L(108))], { x: 50, y: 105 }, MOUSE)!.id).toBe('b');
    expect(pickZone([c('a', L(100), true), c('b', L(108))], { x: 50, y: 105 }, MOUSE)!.id).toBe('a');
    expect(pickZone([c('a', box(100, 100, 300, 200)), c('b', box(102, 102, 260, 180), true)], { x: 100, y: 100 }, MOUSE)).toMatchObject({ id: 'b', z: { k: 'grip', h: 0 } });
    expect(pickZone([], { x: 1, y: 1 }, MOUSE)).toBeNull();
  });
  it('a side changes one thing only', () => {
    const p = [{ g: 10, p: 100 }, { g: 50, p: 140 }], to = { g: 33, p: 111 };
    expect(moveEdge(p, 'y1', to)).toEqual([{ g: 10, p: 100 }, { g: 50, p: 111 }]);
    expect(moveEdge(p, 'x0', to)).toEqual([{ g: 33, p: 100 }, { g: 50, p: 140 }]);
    expect(p).toEqual([{ g: 10, p: 100 }, { g: 50, p: 140 }]);
    const long = [{ g: 0, p: 100 }, { g: 60, p: 120 }, { g: 60, p: 90 }];
    expect(movePatchSide('long', long, 'tp', { g: 7, p: 130 })).toEqual([{ g: 0, p: 100 }, { g: 60, p: 130 }, { g: 60, p: 90 }]);
    expect(movePatchSide('long', long, 'sl', { g: 7, p: 95 })).toEqual([{ g: 0, p: 100 }, { g: 60, p: 120 }, { g: 60, p: 95 }]);
    expect(movePatchSide('long', long, 'en', { g: 7, p: 105 })).toEqual([{ g: 0, p: 105 }, { g: 60, p: 120 }, { g: 60, p: 90 }]);
    expect(movePatchSide('long', long, 'l', { g: 20, p: 777 })).toEqual([{ g: 20, p: 100 }, { g: 60, p: 120 }, { g: 60, p: 90 }]);
    expect(movePatchSide('long', long, 'r', { g: 90, p: 777 })).toEqual([{ g: 0, p: 100 }, { g: 90, p: 120 }, { g: 90, p: 90 }]);   // the entry price stays (before 0.29.0 it moved too)
    expect(movePatchSide('short', [{ g: 0, p: 100 }, { g: 60, p: 80 }, { g: 60, p: 110 }], 'sl', { g: 0, p: 95 })[2].p).toBe(100.05);
  });
  it('Shift makes a square; the arrow-key step is about a pixel, in round points', () => {
    expect(squareFrom({ x: 100, y: 100 }, { x: 160, y: 70 })).toEqual({ x: 160, y: 40 });
    expect(squareFrom({ x: 100, y: 100 }, { x: 90, y: 170 })).toEqual({ x: 30, y: 170 });
    expect([0.03, 0.3, 0.9, 1.3, 60].map(nudgeStep)).toEqual([0.05, 0.5, 1, 2, 100]);
  });
});

describe('points sit on candles and on 0.05 prices (0.29.0)', () => {
  it('prices are 0.05 steps without rounding dust', () => {
    expect(tickP(24093.8213)).toBe(24093.8); expect(tickP(24093.83)).toBe(24093.85); expect(tickP(0.07)).toBe(0.05);
    for (let p = 23990; p < 24010; p += 0.0137) { const t = tickP(p); expect(Math.abs(t - p)).toBeLessThanOrEqual(0.0251); expect(String(t).replace(/^\d+\.?/, '').length).toBeLessThanOrEqual(2); }
  });
  it('coming candles: 7 a day on 1h, 2 on 4h, and back again', () => {
    const last = 5 * 375 + 300;                                                      // the 14:15 candle of day 5 on 1h
    expect([1, 2, 3, 8].map(k => gAfter(last, k, 60))).toEqual([5 * 375 + 360, 6 * 375, 6 * 375 + 60, 6 * 375 + 360]);
    expect([1, 2, 3].map(k => gAfter(5 * 375, k, 240))).toEqual([5 * 375 + 240, 6 * 375, 6 * 375 + 240]);
    for (const span of [1, 5, 15, 60, 240]) for (let k = 0; k < 40; k += 0.25) expect(candlesAfter(last - (last % span ? 60 : 0), gAfter(last - (last % span ? 60 : 0), k, span), span)).toBeCloseTo(k, 9);
  });
  it('the empty space on the right of a 1h chart lines up with the candles that come later', () => {
    const all: { g: number }[] = []; for (let d = 0; d < 4; d++) for (let s = 0; s < 7; s++) all.push({ g: d * 375 + s * 60 });
    for (let n = 3; n < 15; n++) for (let i = n; i < all.length; i++) { expect(gOfIndex(all, n, i, 60)).toBe(all[i].g); expect(indexOfG(all, n, all[i].g, 60)).toBeCloseTo(i, 9); }
  });
});

describe('order and undo of drawings (0.29.0)', () => {
  const d = (id: string, created: string): Drawing => ({ id, kind: 'rect', pts: [{ g: 0, p: 1 }, { g: 5, p: 2 }], style: { color: '#fff', width: 1, dash: false, fill: true }, folder: null, hidden: false, locked: false, tfs: null, tf0: 5, created, updated: created });
  it('front and back, one undo step each', () => {
    const s = new DrawingSet(); s.add(d('a', '1')); s.add(d('b', '2')); s.add(d('c', '3'));
    expect(s.order().map(x => x.id)).toEqual(['a', 'b', 'c']);
    s.stack(['a'], 'front'); expect(s.order().map(x => x.id)).toEqual(['b', 'c', 'a']);
    s.stack(['c'], 'back'); expect(s.order().map(x => x.id)).toEqual(['c', 'b', 'a']);
    expect(s.list().map(x => x.id)).toEqual(['a', 'b', 'c']);                        // the object tree keeps the order they were made in
    s.undo(); s.undo(); expect(s.order().map(x => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('a cancelled drag leaves no undo and no redo step', () => {
    const s = new DrawingSet(); s.add(d('a', '1')); const saved: string[] = []; s.onChange = ids => saved.push(...ids);
    s.checkpoint(); s.update('a', { pts: [{ g: 9, p: 9 }, { g: 10, p: 10 }] }, false); s.cancelStep();
    expect(s.items.a.pts[0]).toEqual({ g: 0, p: 1 }); expect(s.canRedo).toBe(false); expect(saved).toEqual(['a', 'a']);   // and the old place is saved again
    s.undo(); expect(s.items.a).toBeUndefined();
  });
});
