import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, RANGES, axisValue, heikinAshi, lookOf, makeScale, priceOfAxis } from '../src/chart/look';
import { AWAY, LineAlerts, canAlert, levelsAt } from '../src/core/lineAlerts';
import { changedSince, openWorkspace, takeWorkspace } from '../src/core/workspaces';
import { SETTINGS, type SettingsV2 } from '../src/core/storage/schemas';
import type { Drawing } from '../src/chart/drawings';
import { alertPrefsOf } from '../src/core/alerts';

const near = (a: number, b: number, e = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(e);
describe('price scales', () => {
  it('normal, log and upside down: price → height → price', () => {
    for (const mode of ['linear', 'log', 'percent', 'index'] as const) for (const inv of [false, true]) { const s = makeScale(mode, inv, 20000, 25000, 30, 630); for (const p of [20000, 21234.5, 24999]) near(s.p(s.y(p)), p, 1e-6); near(s.y(inv ? 20000 : 25000), 30); near(s.y(inv ? 25000 : 20000), 630); }
  });
  it('log: the same percent is the same height', () => { const s = makeScale('log', false, 10000, 40000, 0, 600); near(s.y(10000) - s.y(20000), s.y(20000) - s.y(40000)); });
  it('points per pixel, moving and stretching', () => { const s = makeScale('linear', false, 24000, 24600, 0, 600); near(s.ppp(24300), 1); expect(s.shift(24000, 24600, 10)).toEqual([24010, 24610]); const [a, b] = s.stretch(24000, 24600, 2); near(a, 23700); near(b, 24900); const i = makeScale('linear', true, 24000, 24600, 0, 600); expect(i.shift(24000, 24600, 10)).toEqual([23990, 24590]); });
  it('percent and index axis', () => { near(axisValue('percent', 24240, 24000), 1); near(priceOfAxis('percent', -2, 24000), 23520); near(axisValue('index', 24240, 24000), 101); near(priceOfAxis('index', 101, 24000), 24240); expect(axisValue('log', 5, 1)).toBe(5); });
  it('Heikin Ashi: any window gives the same candles', () => { const b = Array.from({ length: 300 }, (_, i) => { const o = 24000 + Math.sin(i / 7) * 80, c = 24000 + Math.sin((i + 1) / 7) * 80; return { o, c, h: Math.max(o, c) + 5, l: Math.min(o, c) - 5 }; }), all = heikinAshi(b, 0, 299), part = heikinAshi(b, 200, 299); part.forEach((x, i) => { near(x.o, all[200 + i].o, 1e-6); near(x.c, all[200 + i].c, 1e-9); }); near(all[1].o, (all[0].o + all[0].c) / 2); near(all[1].c, (b[1].o + b[1].h + b[1].l + b[1].c) / 4); for (const x of all) expect(x.h >= Math.max(x.o, x.c) && x.l <= Math.min(x.o, x.c)).toBe(true); });
  it('a look from an older version is complete', () => { expect(lookOf(undefined)).toEqual(DEFAULT_LOOK); expect(lookOf({ hiLo: true }).hiLo).toBe(true); expect(lookOf({ hiLo: true }).body).toBe(true); expect(RANGES.map(r => r.id)).toEqual(['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y', '5Y', 'All']); });
});

const line = (o: Partial<Drawing>): Drawing => ({ id: 'l', kind: 'hline', pts: [{ g: 0, p: 24000 }], alert: true, style: {}, ...o } as Drawing), bar = (g: number, l: number, h: number) => ({ g, l, h, c: (l + h) / 2 });
describe('alerts on lines', () => {
  it('levels at a minute', () => {
    expect(levelsAt(line({}), 5)).toEqual([24000]); expect(levelsAt(line({ kind: 'hray', pts: [{ g: 10, p: 1 }] }), 9)).toEqual([]); const t = { kind: 'trend' as const, pts: [{ g: 10, p: 100 }, { g: 20, p: 200 }] };
    expect(levelsAt(line(t), 15)).toEqual([150]); expect(levelsAt(line(t), 21)).toEqual([]); expect(levelsAt(line({ ...t, extendRight: true }), 25)).toEqual([250]); expect(levelsAt(line({ ...t, kind: 'ray' }), 5)).toEqual([]); expect(levelsAt(line({ ...t, kind: 'xline' }), 5)).toEqual([50]);
    expect(levelsAt(line({ kind: 'rect', pts: [{ g: 10, p: 5 }, { g: 20, p: 9 }] }), 15)).toEqual([5, 9]); expect(levelsAt(line({ kind: 'rect', pts: [{ g: 10, p: 5 }, { g: 20, p: 9 }] }), 25)).toEqual([]); expect(canAlert('fib')).toBe(false);
  });
  it('rings once when touched, again only after the price has gone away; nothing at the first look', () => {
    const e = new LineAlerts(), l = [line({})], B = [bar(1, 24010, 24020)]; expect(e.check(l, B, 1, 1, 24012)).toEqual([]);
    B.push(bar(2, 23999, 24012)); expect(e.check(l, B, 2, 2, 24001).map(x => [x.id, x.g, x.level])).toEqual([['l', 2, 24000]]); expect(e.check(l, B, 2, 2, 24000)).toEqual([]);
    B.push(bar(3, 23998, 24003)); expect(e.check(l, B, 3, 3, 24001)).toEqual([]); B.push(bar(4, 24000 + AWAY, 24030)); expect(e.check(l, B, 4, 4, 24020)).toEqual([]); B.push(bar(5, 23990, 24026)); expect(e.check(l, B, 5, 5, 23995)).toHaveLength(1);
  });
  it('a line on the price, a moved line and a silent one', () => {
    const e = new LineAlerts(), B = [bar(1, 23995, 24005)]; expect(e.check([line({})], B, 1, 1, 24000.2)).toEqual([]); B.push(bar(2, 23998, 24002)); expect(e.check([line({})], B, 2, 2, 24000)).toEqual([]);                  // it was already there
    const f = new LineAlerts(), C = [bar(1, 24010, 24020), bar(2, 24010, 24030)]; f.check([line({})], C, 1, 1, 24015); expect(f.check([line({ pts: [{ g: 0, p: 24028 }] })], C, 2, 2, 24012)).toEqual([]);                       // moved over the price's range: only noted
    const s = new LineAlerts(); s.check([line({ alert: undefined })], C, 1, 1, 24015); C.push(bar(3, 23990, 24020)); expect(s.check([line({ alert: undefined })], C, 3, 3, 23995)).toEqual([]);
  });
  it('many minutes at once (a fast market): every line that was passed, and time that goes back starts over', () => { const e = new LineAlerts(), L = [line({}), line({ id: 'k', pts: [{ g: 0, p: 23900 }] }), line({ id: 'far', pts: [{ g: 0, p: 25000 }] })], B = [bar(1, 24100, 24110)]; e.check(L, B, 1, 1, 24105); for (let g = 2; g < 40; g++) B.push(bar(g, 24100 - g * 8, 24106 - g * 8)); expect(e.check(L, B, B.length, 39, 23790).map(x => x.id).sort()).toEqual(['k', 'l']); expect(e.check(L, B, 5, 5, 24000)).toEqual([]); });
  it('a line that is passed in the very minute in which it was drawn rings too (0.64.0)', () => {
    const l = [line({ pts: [{ g: 0, p: 24021 }] })], B = [bar(1, 24000, 24030)], e = new LineAlerts(); expect(e.check(l, B, 1, 1, 24015)).toEqual([]);      // the candle was up there before: that is older than the line
    expect(e.check(l, B, 1, 1, 24019)).toEqual([]); expect(e.check(l, B, 1, 1, 24022.5).map(x => [x.id, x.g, x.level])).toEqual([['l', 1, 24021]]); expect(e.check(l, B, 1, 1, 24020)).toEqual([]);      // once
    for (const x of [AWAY, AWAY + 1]) expect(e.check(l, B, 1, 1, 24021 + x)).toEqual([]); expect(e.check(l, B, 1, 1, 24020.5)).toHaveLength(1);                                                // gone away and back
    B.push(bar(2, 24018, 24024)); expect(e.check(l, B, 2, 2, 24019)).toEqual([]);                                                                                // still at the line
    // passed between the last look of that minute and the next minute, whose candle does not touch it any more
    const f = new LineAlerts(), C = [bar(1, 24000, 24030)]; f.check(l, C, 1, 1, 24015); C.push(bar(2, 24040, 24050)); expect(f.check(l, C, 2, 2, 24045).map(x => [x.g, x.level])).toEqual([[2, 24021]]); C.push(bar(3, 24040, 24050)); expect(f.check(l, C, 3, 3, 24045)).toEqual([]);
    // dragged across the price: every new place is only noted
    const g = new LineAlerts(); g.check(l, B, 1, 1, 24015); expect(g.check([line({ pts: [{ g: 0, p: 24010 }] })], B, 1, 1, 24015)).toEqual([]);
  });
  it('older alert settings have the new kind on', () => { expect(alertPrefsOf({ on: true, kinds: { entry: false } as never }).kinds.line).toBe(true); });
});

describe('saved layouts', () => {
  const s0 = (): SettingsV2 => JSON.parse(JSON.stringify(SETTINGS.defaults()));
  it('takes the look of the page, not money, favourites or templates', () => {
    const s = s0(); s.chart.indicators = [{ id: 'a', kind: 'rsi', p: { len: 9 } }]; s.chart.tfs = [3, 75]; s.chart.favorites = ['tool:fib']; s.paper.capital = 123456; const w = takeWorkspace(s, 'A');
    expect(w.chart.tf).toBe(5); expect(w.chart.tfs).toEqual([3, 75]); expect(JSON.stringify(w)).not.toContain('123456'); expect(JSON.stringify(w)).not.toContain('tool:fib');
    const later = s0(); later.chart.tf = 60; later.chart.type = 'bar'; later.chart.favorites = ['tool:rect']; later.theme = 'paper'; later.paper.capital = 777; later.layout.dockWidth = 500; const back = openWorkspace(later, w);
    expect([back.chart.tf, back.chart.type, back.theme, back.layout.dockWidth, back.paper.capital, back.chart.favorites, back.chart.indicators?.length, back.workspace]).toEqual([5, 'candle', 'graphite', 340, 777, ['tool:rect'], 1, w.id]); expect(changedSince(back, w)).toBe(false);
  });
  it('a layout without indicators has none, and says when something changed', () => { const w = takeWorkspace(s0(), 'plain'), s = s0(); s.chart.indicators = [{ id: 'a', kind: 'atr', p: {} }]; s.chart.look = { scale: 'log' }; const b = openWorkspace(s, w); expect(b.chart.indicators).toBeUndefined(); expect(b.chart.look).toBeUndefined(); expect(changedSince(b, w)).toBe(false); expect(changedSince({ ...b, chart: { ...b.chart, tf: 15 } }, w)).toBe(true); expect(changedSince({ ...b, chart: { ...b.chart, look: undefined, indicators: undefined } }, w)).toBe(false); });
  it('the saved copy does not change with the page', () => { const s = s0(); s.chart.indicators = [{ id: 'a', kind: 'ma', p: { len: 20 } }]; const w = takeWorkspace(s, 'A'); s.chart.indicators[0].p.len = 99; expect(w.chart.indicators![0].p.len).toBe(20); const o = openWorkspace(s, w); o.chart.indicators![0].p.len = 5; expect(w.chart.indicators![0].p.len).toBe(20); });
});
