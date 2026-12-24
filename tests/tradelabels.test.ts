// The labels of a trade on the chart never lie on each other (0.52.1): on a phone a stop close to the entry had no room to the left and covered the entry's label.
import { describe, expect, it } from 'vitest';
import { drawTrades, hitTrade, type TradeMark } from '../src/chart/tradeLines';

/* eslint-disable @typescript-eslint/no-explicit-any */
type B = { x: number; y: number; w: number; h: number; t: string };
/** A canvas that only remembers: every label is one strokeRect, with its words. */
function pen() { const boxes: B[] = [], ctx: any = new Proxy({ font: '', measureText: (t: string) => ({ width: t.length * 6.6 }), strokeRect: (x: number, y: number, w: number, h: number) => { boxes.push({ x, y, w, h, t: '' }); }, fillText: (t: string) => { const b = boxes[boxes.length - 1]; if (b) b.t += t + ' '; } }, { get: (o: any, k) => (k in o ? o[k] : () => undefined), set: (o: any, k, v) => { o[k] = v; return true; } }); return { ctx, boxes }; }
const mark = (key: string, level: number, tp: number | null, sl: number | null): TradeMark => ({ key, kind: 'pos', dir: 1, level, g0: 0, title: 'BUY 24,100 CE ×1 @123.15', short: '24,100 CE ×1', pnl: 'NIFTY +0 · -₹76', pnlShort: '-₹76', up: false, tp: tp == null ? null : { level: tp, text: `TP ${tp} · +40 pts · +₹1,300`, short: 'TP +₹1,300', up: true }, sl: sl == null ? null : { level: sl, text: `SL ${sl} · -6 pts · -₹277`, short: 'SL -₹277', up: false }, can: true, step: 1, at: () => ({ level: 0, text: '', short: '', up: true, bad: null }) });
const paint = (marks: TradeMark[], pw: number, touch: boolean, taken: any[] = [], h = 400) => { const p = pen(), top = 20, L = drawTrades(p.ctx, marks, { pw, top, bot: top + h, ymin: 24000, ymax: 24200 }, { bg: '#fff', ink: '#000', text: '#555', you: '#7c6cff' } as any, { right: 26, yOf: v => top + (24200 - v) / 200 * h, xOfG: () => 40, sel: null, hover: null, drag: null, touch, taken }); return { ...p, L, top, h }; };
const cross = (a: B, b: B) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

describe('labels of a trade', () => {
  it('do not cover each other on a phone, however close the stop and the target are', () => {
    for (const pw of [240, 270, 300, 360, 519]) for (const gap of [0, 1, 3, 6, 9, 14, 25]) for (const level of [24003, 24100, 24197]) for (const touch of [true, false]) {
      const taken = [{ x0: pw - 84, x1: pw - 2, y0: 20 + (24200 - level) * 2 + gap * 2 - 11, y1: 20 + (24200 - level) * 2 + gap * 2 + 11 }], { boxes, top, h } = paint([mark('a', level, level + gap, level - gap)], pw, touch, taken), seen = 1 + (level + gap <= 24200 ? 1 : 0) + (level - gap >= 24000 ? 1 : 0);
      expect(boxes.length).toBe(seen); for (let i = 0; i < boxes.length; i++) { const b = boxes[i]; expect(b.x).toBeGreaterThanOrEqual(2); expect(b.y).toBeGreaterThanOrEqual(top); expect(b.y + b.h).toBeLessThanOrEqual(top + h); for (let j = 0; j < i; j++) expect(cross(b, boxes[j]), `${pw}px, ${gap} points at ${level}: “${b.t}” on “${boxes[j].t}”`).toBe(false); for (const t of taken) expect(cross(b, { x: t.x0, y: t.y0, w: t.x1 - t.x0, h: t.y1 - t.y0, t: '' })).toBe(false); }
    }
  });
  it('a stop below the entry goes below it, a target above it above, and both stay near their line', () => {
    const { boxes } = paint([mark('a', 24100, 24106, 24094)], 270, true), [e, tp, sl] = ['CE', 'TP', 'SL'].map(w => boxes.find(b => b.t.includes(w))!); expect(tp.y + tp.h).toBeLessThanOrEqual(e.y); expect(sl.y).toBeGreaterThanOrEqual(e.y + e.h); for (const [b, y] of [[tp, 208], [sl, 232]] as const) expect(Math.abs(b.y + b.h / 2 - y)).toBeLessThan(26);
  });
  it('where there is room all stand at their own line, as before', () => {
    const { boxes } = paint([mark('a', 24100, 24106, 24094)], 1000, false); expect(boxes.map(b => b.y + b.h / 2 + 0.5).map(Math.round)).toEqual([221, 209, 233]); expect(new Set(boxes.map(b => b.x)).size).toBe(3);
  });
  it('a label in another row is still the handle of its line: its × removes the stop, the label drags it', () => {
    const { L, boxes } = paint([mark('a', 24100, null, 24097)], 270, true), sl = boxes.find(b => b.t.startsWith('SL'))!; expect(hitTrade(L, { x: sl.x + sl.w - 6, y: sl.y + sl.h / 2 }, true)).toMatchObject({ key: 'a', act: 'slx' }); expect(hitTrade(L, { x: sl.x + 12, y: sl.y + sl.h / 2 }, true)).toMatchObject({ key: 'a', act: 'sl' }); const e = boxes.find(b => b.t.includes('CE'))!; expect(hitTrade(L, { x: e.x + 12, y: e.y + 4 }, true)).toMatchObject({ key: 'a', act: 'entry' });
  });
  it('several trades close to each other keep their labels apart too', () => {
    const { boxes } = paint([mark('a', 24100, 24110, 24092), mark('b', 24103, 24120, 24090), mark('c', 24099, null, 24095)], 300, true, [], 640); expect(boxes.length).toBe(8); for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) expect(cross(boxes[i], boxes[j]), `“${boxes[i].t}” on “${boxes[j].t}”`).toBe(false);
  });
});
