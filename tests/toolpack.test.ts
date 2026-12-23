// Templates with words, tools and templates as a file or a link, and what a chart with another background shows (0.48.1).
import { describe, expect, it } from 'vitest';
import { DEFAULT_STYLE, STARTER_PRESETS, alphaOf, defaultFrom, defaultPatch, presetFrom, presetPatch, presetsFor, putPreset, toolWord, type Drawing, type DrawStyle, type Preset, type ToolKind } from '../src/chart/drawings';
import { DEFAULT_LOOK, lookOf, readOn, seenOn } from '../src/chart/look';
import { palette } from '../src/chart/themes';
import { mergePack, packCode, packFrom, packIn, packOf, readPack, sameNames } from '../src/chart/toolpack';
import { SETTINGS } from '../src/core/storage/schemas';

const style = (o: Partial<DrawStyle> = {}): DrawStyle => ({ color: '#f23645', width: 1, dash: false, fill: false, ...o });
const draw = (kind: ToolKind, o: Partial<Drawing> = {}): Drawing => ({ id: 'd1', kind, pts: [{ g: 10, p: 100 }, { g: 20, p: 110 }], style: style(), folder: null, hidden: false, locked: false, tfs: null, tf0: 5, created: '', updated: '', ...o });
const all = { tools: true, templates: true, looks: true };

describe('templates', () => {
  it('keep the words when asked, and put them on another drawing', () => {
    const d = draw('trend', { text: 'DOL', textH: 'right', textV: 'top', style: style({ textOpacity: 0.5 }) }), p = presetFrom('DOL', d, true);
    expect(p.text).toBe('DOL'); expect(presetPatch(p)).toMatchObject({ text: 'DOL', textH: 'right', textV: 'top', style: { textOpacity: 0.5 } }); expect(presetFrom('DOL', d).text).toBeUndefined();
    expect('text' in presetPatch(presetFrom('Plain', draw('trend')))).toBe(false);      // a template without words leaves the label of a drawing alone
  });
  it('are found by tool and name; the same name replaces the old one and keeps its star', () => {
    const l = [presetFrom('OB', draw('trend')), presetFrom('0.5', draw('trend')), presetFrom('FLOD', draw('trend')), presetFrom('OB', draw('rect'))], n = putPreset(l, presetFrom(' ob ', draw('trend', { style: style({ color: '#000000' }) })));
    expect(presetsFor(l, 'trend').map(p => p.name)).toEqual(['0.5', 'FLOD', 'OB']); expect(n).toHaveLength(4); expect(n[0].id).toBe(l[0].id); expect(n[0].style.color).toBe('#000000'); expect(n[3]).toBe(l[3]);
  });
  it('of a patch serve both directions and carry its two colours', () => {
    const p = presetFrom('Blue Patch', draw('long', { opt: { tp: '#2d8eff', sl: '#4a4a4a' } })); expect(presetsFor([p], 'short')).toEqual([p]); expect(presetPatch(p).opt).toEqual({ tp: '#2d8eff', sl: '#4a4a4a' }); expect('text' in presetPatch(p)).toBe(false);
  });
  it('drawings from before look as before', () => {
    for (const k of ['trend', 'rect', 'fib', 'gann', 'text', 'long'] as const) { const d = draw(k); expect(alphaOf(d)).toBe(1); expect(alphaOf({ ...d, style: style({ opacity: 0.01 }) })).toBe(0.05); }
    expect(alphaOf(draw('rect', { style: style({ opacity: 0, fill: true }) }))).toBe(0); expect(alphaOf(draw('trend', { style: style({ opacity: 0, fill: true }) }))).toBe(0.05);      // only a filled shape can be without lines
    for (const p of STARTER_PRESETS) expect(presetPatch(p)).not.toHaveProperty('text');
  });
  it('save as default and use default give the same look back', () => {
    const d = draw('gann', { reverse: true, levels: [{ v: 0.5, on: true, color: '#00bcd4' }], tlevels: [{ v: 0, on: false, color: '#787b86' }], opt: { frame: false } }), t = defaultFrom(d), back = defaultPatch('gann', t);
    expect(back).toMatchObject({ style: d.style, reverse: true, levels: d.levels, tlevels: d.tlevels, opt: { frame: false } }); expect(defaultPatch('trend', undefined)).toEqual({ style: DEFAULT_STYLE, extendLeft: false, extendRight: false, textH: undefined, textV: undefined });
  });
  it('has words for a sentence', () => { expect([toolWord('rect', 2), toolWord('trend'), toolWord('brush', 2), toolWord('fib', 2), toolWord('text', 2)]).toEqual(['rectangles', 'trend line', 'brushes', 'Fib retracements', 'texts']); });
});

describe('the chart', () => {
  it('shows no letters under the candles until the user wants them', () => { expect(DEFAULT_LOOK.marks).toBe(false); expect(lookOf({}).marks).toBe(false); expect(lookOf({ marks: true }).marks).toBe(true); });
  it('paints black on dark and white on light in its ink, and nothing else', () => {
    expect(seenOn('#000000', '#0e1116', '#e7eaf0')).toBe('#e7eaf0'); expect(seenOn('#ffffff', '#ffffff', '#111318')).toBe('#111318'); expect(seenOn('#ffffff', '#e7e7e7', '#111318')).toBe('#111318');
    for (const [c, bg] of [['#000000', '#ffffff'], ['#ffffff', '#0e1116'], ['#2a2e39', '#131722'], ['#ffeb3b', '#ffffff'], ['#f23645', '#ffffff'], ['#000000', '#808080'], ['rgba(0,0,0,1)', '#000000']]) expect(seenOn(c, bg, '#123456')).toBe(c);
  });
  it('shows a colour that can not be read on a panel in the panel\'s text colour', () => {
    for (const [c, want] of [['#000000', '#e7eaf0'], ['#4a4a4a', '#e7eaf0'], ['#f23645', '#f23645'], ['#2962ff', '#2962ff'], ['#ff9800', '#ff9800']]) expect(readOn(c, '#171b22', '#e7eaf0')).toBe(want); expect(readOn('#ffeb3b', '#f6f7fa', '#14171f')).toBe('#14171f'); expect(readOn('#000000', '#f6f7fa', '#14171f')).toBe('#000000');
  });
  it('has readable words when the background is not the one of its theme', () => {
    const dark = palette('contrast', null), light = palette('contrast', { bg: '#ffffff', up: '#7c6cff', down: '#7d8089' }); expect(dark.ink).toBe('#ffffff'); expect(light.ink).toBe('#111318'); expect(light.text).toBe('#2a2f3a'); expect([light.bg, light.up, light.dn]).toEqual(['#ffffff', '#7c6cff', '#7d8089']);
    expect(palette('paper', { bg: '#131722' }).ink).toBe('#e7eaf0'); expect(palette('contrast', { bg: '#101010' })).toEqual({ ...dark, bg: '#101010' }); expect(palette('contrast', { bg: '#ffffff', text: '#ff0000' }).text).toBe('#ff0000');
  });
});

describe('a file or a link with tools and templates', () => {
  const s0 = SETTINGS.defaults(), mine: Preset[] = [presetFrom('DOL', draw('trend', { style: style({ color: '#00bcd4' }) })), presetFrom('Own', draw('rect'))];
  const raw = { maarg: 'tools', v: 1, from: 'TradingView', tools: { trend: { style: style(), textH: 'right', textV: 'top' }, long: { style: style(), opt: { tp: '#2D8EFF', sl: '#4a4a4a' } } }, templates: [{ name: 'DOL', kind: 'trend', text: 'DOL', style: style() }, { name: 'BPR', kind: 'rect', text: 'BPR', style: style({ fill: true, opacity: 0, fillColor: '#673ab7', fillOpacity: 0.3 }), textH: 'right', textV: 'middle' }], looks: [{ name: 'SHAISHAV', theme: 'paper', colors: { bg: '#ffffff', up: '#b39ddb', down: '#b2b5be' }, look: { upBorder: '#000000', vGrid: false } }] };
  it('goes round as a link without loss', async () => {
    const code = await packCode(raw), url = 'https://x.github.io/nifty-terminal/#tools=' + code; expect(packIn(new URL(url).hash)).toBe(code); expect(packIn('#invite=ABC')).toBeNull(); const p = (await packFrom(code))!;
    expect(p.from).toBe('TradingView'); expect(p.templates.map(t => [t.name, t.kind, t.text])).toEqual([['DOL', 'trend', 'DOL'], ['BPR', 'rect', 'BPR']]); expect(p.templates[1]).toMatchObject({ textH: 'right', textV: 'middle', style: { opacity: 0, fillColor: '#673ab7', fillOpacity: 0.3 } }); expect(p.tools.long).toEqual({ style: { ...style(), line: 'solid' }, opt: { tp: '#2d8eff', sl: '#4a4a4a' } }); expect(p.looks[0]).toMatchObject({ name: 'SHAISHAV', theme: 'paper', look: { upBorder: '#000000', vGrid: false } });
  });
  it('takes what is ticked, replaces the same names, and leaves the rest alone', () => {
    const p = readPack(raw)!, r = mergePack(p, all, mine, s0); expect(sameNames(p, mine).map(t => t.name)).toEqual(['DOL']); expect(r.presets.map(x => x.name)).toEqual(['DOL', 'Own', 'BPR']); expect(r.presets[0].id).toBe(mine[0].id); expect(r.presets[0].text).toBe('DOL'); expect(r.presets[1]).toBe(mine[1]);
    expect(Object.keys(r.settings.chart.toolDefaults!)).toEqual(['trend', 'long']); expect(r.settings.chartTemplates).toHaveLength(1); expect({ ...r.settings, chart: { ...r.settings.chart, toolDefaults: undefined }, chartTemplates: undefined }).toEqual({ ...s0, chart: { ...s0.chart, toolDefaults: undefined }, chartTemplates: undefined });      // nothing else changed: not the theme, not the chart
    const none = mergePack(p, { tools: false, templates: false, looks: false }, mine, s0); expect(none.presets).toBe(mine); expect(none.settings).toEqual(s0); expect(mergePack(p, all, r.presets, r.settings).presets).toHaveLength(3);      // a second time adds nothing
  });
  it('gives out the same pack it can read, without ids and without anything of the account', () => {
    const r = mergePack(readPack(raw)!, all, mine, s0), out = packOf('Shaishav', r.presets, r.settings), back = readPack(JSON.parse(JSON.stringify(out)))!; expect(Object.keys(out).sort()).toEqual(['from', 'looks', 'maarg', 'templates', 'tools', 'v']); expect(JSON.stringify(out)).not.toContain('"id"'); expect(back.templates.map(({ id, ...t }) => { void id; return t; })).toEqual(r.presets.map(({ id, ...t }) => { void id; return { ...t, style: { ...t.style, line: t.style.line ?? 'solid' } }; }));
  });
  it('drops whatever is not right', async () => {
    for (const x of [null, 5, 'x', [], {}, { maarg: 'tools' }, { maarg: 'other', templates: raw.templates }, { maarg: 'tools', templates: [{ name: 'A', kind: 'trend' }, { name: '', kind: 'trend', style: style() }, { name: 'A', kind: 'rocket', style: style() }, { name: 'A', kind: 'trend', style: style({ color: 'red' }) }] }]) expect(readPack(x)).toBeNull();
    const p = readPack({ maarg: 'tools', from: 7, templates: [{ name: '  Long\u0000 name '.repeat(9), kind: 'trend', text: 'x'.repeat(500), extendRight: 'yes', textH: 'nowhere', opt: { evil: 1 }, style: { color: '#ABCDEF', width: 99, fillOpacity: 9, textSize: 1e9, bold: 'no', line: 'zigzag', textColor: 'url(x)' } }], tools: { __proto__: { style: style() }, fib: { style: style(), levels: [{ v: 0.5, on: true, color: '#4caf50' }, { v: NaN, on: true, color: '#4caf50' }, { v: 1, color: 'blue' }] } }, looks: [{ name: 'L', theme: 'paper', look: { top: 1e9, cross: 'wavy', bg2: 'x', vGrid: 'no' } }, { name: 'M', theme: 'neon' }] })!, t = p.templates[0];
    expect(p.from).toBe('a file'); expect(t.name.length).toBeLessThanOrEqual(40); expect(t.text).toHaveLength(120); expect(t.style).toEqual({ color: '#abcdef', width: 4, dash: false, fill: false, line: 'solid', fillOpacity: 1, textSize: 120 }); expect(t).not.toHaveProperty('opt'); expect(t).not.toHaveProperty('textH'); expect(t).not.toHaveProperty('extendRight'); expect(Object.keys(p.tools)).toEqual(['fib']); expect(p.tools.fib!.levels).toEqual([{ v: 0.5, on: true, color: '#4caf50' }]); expect(p.looks).toHaveLength(1); expect(p.looks[0].look).toEqual({ top: 40 });
    for (const c of ['', 'abcdefgh', 'AAAA-____']) expect(await packFrom(c)).toBeNull(); expect(await packFrom(await packCode({ maarg: 'tools', x: 'a'.repeat(3_000_000) }))).toBeNull();      // a small link that would unpack into something huge
  });
});
