// BACKTEST (0.59.0): from a file to a data set. What programs and websites write, zones, bytes, quarters, and one file added to another.
import { deflateRawSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { dropped } from '../src/core/past/drop';
import { marketOf, niftyOpen, readText, shapeOf, stepOf, textsOf, toUtc, zoneOf } from '../src/core/past/files';
import { aimed, filled, readFiles, reportOf } from '../src/core/past/load';
import { emptyCols, mergeCols, packCols, packed, sliceCols, unpackCols, unpacked } from '../src/core/past/pack';
import { PLANS, expiriesFrom, isoOf, noOf, quarterOf, wdOf } from '../src/core/past/plan';
import { allParts, dayPart, makeSet, readSet, setBytes, shortDays } from '../src/core/past/sets';
import { offsetAt } from '../src/core/time';
import { chosen, csvOf, dice, madeCols, sameCols } from './pastData';

/* eslint-disable @typescript-eslint/no-explicit-any */
const NY = (t: number) => offsetAt('America/New_York', t * 60_000), EET = (t: number) => NY(t) + 420, read = (name: string, text: string) => readText(name, (async function* () { const b = new TextEncoder().encode(text); for (let i = 0; i < b.length; i += 70_001) yield b.slice(i, i + 70_001); })());
/** A ZIP as every program packs it. */
function zip(files: [string, string][]): Uint8Array {
  const out: Buffer[] = [], dir: Buffer[] = []; let at = 0;
  for (const [name, text] of files) { const n = Buffer.from(name), raw = Buffer.from(text), z = deflateRawSync(raw), h = Buffer.alloc(30), d = Buffer.alloc(46); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26); d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(8, 10); d.writeUInt32LE(z.length, 20); d.writeUInt32LE(raw.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(at, 42); out.push(h, n, z); dir.push(d, n); at += 30 + n.length + z.length; }
  const D = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(D.length, 12); e.writeUInt32LE(at, 16); return new Uint8Array(Buffer.concat([...out, D, e]));
}

describe('what stands in a file', () => {
  const x = madeCols('nifty', '2024-03-04', '2024-03-15', { vol: true });
  it('is found in the usual forms', async () => {
    for (const form of ['iso', 'mt5', 'hist', 'tv'] as const) { const f = (await read('NIFTY.csv', csvOf(x, 330, form)))!; expect([form, f.bad, f.cols.n]).toEqual([form, 0, x.n]); const y = f.exact ? f.cols : toUtc(f.cols, zoneOf('nifty', f.cols.t)!.zone); expect(sameCols(form === 'hist' ? { ...x, v: null } : x, y)).toBe(true); }
    expect((await read('tv.csv', csvOf(x, 330, 'tv')))!.exact).toBe(true);      // it wrote its zone beside every time
  });
  it('also from Excel, with other dates, and with seconds since 1970', async () => {
    const line = (d: string) => `${d},100.5,101,100,100.25,10`, body = (f: (i: number) => string) => 'Date,Open,High,Low,Close,Volume\n' + Array.from({ length: 20 }, (_, i) => line(f(i))).join('\r\n');
    const t = (f: any) => new Date(f.cols.t[0] * 60_000).toISOString().slice(0, 16);
    expect(t(await read('a', body(i => `15-03-2024 09:${15 + i}`)))).toBe('2024-03-15T09:15'); expect(t(await read('a', body(i => `03/15/2024 9:${15 + i} AM`)))).toBe('2024-03-15T09:15'); expect(t(await read('a', body(i => `15 Mar 2024 02:${15 + i} PM`)))).toBe('2024-03-15T14:15');
    expect(t(await read('a', body(i => String(1_710_474_300 + i * 60))))).toBe('2024-03-15T03:45'); expect(t(await read('a', body(i => String((1_710_474_300 + i * 60) * 1000))))).toBe('2024-03-15T03:45'); expect(t(await read('a', body(i => `"2024-03-15T09:${15 + i}:00.000Z"`)))).toBe('2024-03-15T09:15');
  });
  it('what no candle can be is left out and counted; the order is made right; a minute that comes twice counts once', async () => {
    const f = (await read('x', 'date,open,high,low,close\n2024-03-15 09:17,3,4,2,3\n2024-03-15 09:15,10,11,9,10.5\n2024-03-15 09:16,10,9,9,10\n2024-03-15 09:15,20,21,19,20\nnonsense,1,1,1,1\n2024-03-15 09:18,0,0,0,0\n2024-03-15 09:19,5,6,4,5\n'))!;
    expect(f.bad).toBe(3); expect([...f.cols.o]).toEqual([2000, 300, 500]); expect(f.cols.t[1] - f.cols.t[0]).toBe(2);
  });
  it('finds out later which number is the month', async () => {
    const x = madeCols('nifty', '2024-02-01', '2024-02-29'), p = (n: number) => String(n).padStart(2, '0'), text = 'Date,Open,High,Low,Close\n' + Array.from({ length: x.n }, (_, i) => { const d = new Date((x.t[i] + 330) * 60_000); return `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())},${x.o[i] / 100},${x.h[i] / 100},${x.l[i] / 100},${x.c[i] / 100}`; }).join('\n');
    const r = await readFiles([chosen('NIFTY.csv', text) as never]); expect([r.pieces[0].found.order, r.pieces[0].found.bad]).toEqual(['mdy', 0]); expect(sameCols(x, (reportOf('nifty', r.pieces) as any).cols)).toBe(true);
  });
  it('a text without candles is none', async () => { expect(await read('x', 'hello\nworld\nthis is\na letter\n')).toBeNull(); expect(await read('x', '')).toBeNull(); expect(shapeOf(['a,b,c', '1,2,3', '4,5,6'])).toBeNull(); });
  it('ZIP and GZ are opened', async () => {
    const a = csvOf(sliceCols(x, 0, 375), 330), b = csvOf(sliceCols(x, 375, x.n), 330), z = chosen('NIFTY50_1min.zip', zip([['NIFTY50/one.csv', a], ['NIFTY50/two.csv', b], ['NIFTY50/readme.pdf', 'no'], ['__MACOSX/x.csv', 'no']]));
    const l = await textsOf([z as never]); expect(l.map(e => e.name)).toEqual(['one.csv', 'two.csv']); const r = await readFiles([z as never]); expect(r.pieces.map(p => [p.market, p.zone, p.step])).toEqual([['nifty', 'ist', 1], ['nifty', 'ist', 1]]);
    const rep = reportOf('nifty', r.pieces) as any; expect(sameCols(x, rep.cols)).toBe(true); const g = await readFiles([chosen('nifty.csv.gz', new Uint8Array(gzipSync(a))) as never]); expect(g.pieces[0].found.cols.n).toBe(375); await expect(textsOf([chosen('a.xlsx', zip([['x', 'y']])) as never])).rejects.toThrow('Excel');
  });
  it('a folder that is dropped is opened, with the folders in it; what cannot be read is said in plain words', async () => {
    const F = (name: string, body = 'x') => ({ isFile: true, isDirectory: false, name, file: (ok: (f: unknown) => void) => ok(chosen(name, body)) }), D = (name: string, l: unknown[]) => ({ isFile: false, isDirectory: true, name, createReader: () => { const heaps = [l.slice(0, 2), l.slice(2), []]; return { readEntries: (ok: (l: unknown[]) => void) => ok(heaps.shift() ?? []) }; } }), item = (n: any, gone = false) => ({ kind: 'file', getAsFile: () => (gone ? null : n.isDirectory ? chosen(n.name, '') : chosen(n.name, 'x')), webkitGetAsEntry: () => n });
    const names = async (l: any[], files: any[] = []) => (await dropped(l as never, files as never)).map(f => f.name), box = D('NAS100', [F('b.zip'), F('notes.docx'), F('.hidden.csv'), D('raw', [F('old.csv'), D('deeper', [F('z.txt')])]), F('a.csv'), D('__MACOSX', [F('no.csv')])]);
    expect(await names([item(box)])).toEqual(['z.txt', 'old.csv', 'a.csv', 'b.zip']); expect(await names([item(F('one.csv')), item(box)])).toEqual(['one.csv', 'z.txt', 'old.csv', 'a.csv', 'b.zip']); expect(await names([item(D('empty', []))])).toEqual([]); expect(await names([item(F('one.csv'))], [chosen('one.csv', 'x')])).toEqual(['one.csv']); expect(await names([{ kind: 'string' }], [])).toEqual([]); expect(await dropped(null, null)).toEqual([]);
    const gone = { name: 'NIFTY50', size: 0, slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException('A requested file or directory could not be found', 'NotFoundError')) }) }; await expect(readFiles([gone as never])).rejects.toThrow(/^NIFTY50 cannot be read\. Is it a folder/);
  });
  it('the market is told by the name', () => { expect(['NIFTY 50 - Minute data.csv', 'NSEI.csv', 'NSXUSD_2024.csv', 'USTEC_M1.csv', 'NAS100.zip', 'BANKNIFTY.csv', 'india_vix.csv', 'gold.csv'].map(marketOf)).toEqual(['nifty', 'nifty', 'nas100', 'nas100', 'nas100', null, 'vix', null]); });
});

describe('the time zone', () => {
  it('of NIFTY is found by its opening', async () => {
    const x = madeCols('nifty', '2023-05-02', '2023-06-15'); for (const [m, id] of [[330, 'ist'], [0, 'utc']] as const) { const f = (await read('n', csvOf(x, m)))!, z = zoneOf('nifty', f.cols.t)!; expect([z.zone.id, z.late]).toEqual([id, false]); }
    const late = (await read('n', csvOf({ ...x, t: x.t.map(t => t + 1) }, 330)))!, z = zoneOf('nifty', late.cols.t)!; expect([z.zone.id, z.late]).toEqual(['ist', true]); expect(sameCols(x, toUtc(late.cols, z.zone, true))).toBe(true);      // each candle carries the minute at which it ended
    expect(zoneOf('nifty', (await read('n', csvOf(x, 500)))!.cols.t)).toBeNull();
  });
  it('of NAS100 by its break, in summer and winter', async () => {
    const x = madeCols('nas100', '2023-01-02', '2023-12-20', { start: 12_000, skip: (_d, m) => m % 7 > 0 && m > 60 && m < 1300 }); for (const [f, id] of [[NY, 'ny'], [EET, 'eet'], [() => -300, 'est'], [() => 330, 'ist'], [() => 0, 'utc']] as const) { const r = (await read('NAS100', csvOf(x, 0, 'hist', f)))!, z = zoneOf('nas100', r.cols.t); expect([id, z?.zone.id]).toEqual([id, id]); expect(sameCols(x, toUtc(r.cols, z!.zone))).toBe(true); }
    const us = madeCols('nas100us', '2023-01-02', '2023-12-20', { start: 12_000 }), r = (await read('NAS100', csvOf(us, 0, 'iso', NY)))!; expect(zoneOf('nas100', r.cols.t)?.zone.id).toBe('ny');
  });
});

describe('days of a market', () => {
  it('NIFTY opened at other hours in other years', () => { const at = (s: string) => niftyOpen(noOf(s)); expect(['2009-12-31', '2010-01-04', '2010-10-15', '2010-10-18', '2024-01-01'].map(at)).toEqual([595, 540, 540, 555, 555]); expect(PLANS.nifty.lenOf(noOf('2008-06-02'))).toBe(335); expect(PLANS.nifty.lenOf(noOf('2010-06-02'))).toBe(390); expect(PLANS.nifty.lenOf(noOf('2020-06-02'))).toBe(375); });
  it('a session of NAS100 begins on the evening before, also when the clocks change', () => {
    const P = PLANS.nas100; for (const d of ['2024-03-08', '2024-03-11', '2024-07-03', '2024-11-01', '2024-11-04', '2025-01-06']) { const n = noOf(d), a = P.openOf(n), w = new Date((a + NY(a)) * 60_000).toISOString(); expect(w.slice(11, 16)).toBe('18:00'); expect([P.dayOf(a), P.dayOf(a + 1379), P.dayOf(a - 61), P.dayOf(a + 1440)]).toEqual([n, n, n - 1, n + 1]); }
    const U = PLANS.nas100us, n = noOf('2024-07-03'); expect(U.lenOf(n)).toBe(210); expect(U.trades(noOf('2024-07-04'))).toBe(false); expect(new Date(U.openOf(n) * 60_000).toISOString().slice(11, 16)).toBe('13:30');
  });
  it('a quarter and a weekday', () => { expect(['2024-01-01', '2024-03-31', '2024-04-01', '2024-12-31'].map(d => quarterOf(noOf(d)))).toEqual(['2024Q1', '2024Q1', '2024Q2', '2024Q4']); expect(wdOf(noOf('2026-12-25'))).toBe(5); });
  it('expiries: Thursdays until August 2025, Tuesdays after that; no weekly ones before February 2019; a holiday moves one forward', () => {
    const off = new Set(['2024-08-15', '2023-03-30']), before = (x: number) => { while (wdOf(x) % 6 === 0 || off.has(isoOf(x))) x--; return x; }, of = (d: string) => expiriesFrom(noOf(d), before).map(e => isoOf(e.day) + (e.monthly ? 'M' : ''));
    expect(of('2015-05-04')).toEqual(['2015-05-28M', '2015-06-25M', '2015-07-30M']); expect(of('2024-08-12')).toEqual(['2024-08-14', '2024-08-22', '2024-08-29M', '2024-09-05', '2024-09-26M']); expect(of('2025-08-27')).toEqual(['2025-08-28M', '2025-09-02', '2025-09-09', '2025-09-16', '2025-09-30M']); expect(of('2026-03-10').slice(0, 2)).toEqual(['2026-03-10', '2026-03-17']);
  });
});

describe('bytes', () => {
  it('nothing is lost, and nonsense is refused', async () => {
    const u = dice(3); for (const x of [madeCols('nifty', '2024-01-01', '2024-02-10', { vol: true, skip: () => u() < 0.02 }), madeCols('nas100', '2024-01-01', '2024-01-10', { start: 17_000, skip: () => u() < 0.3 }), emptyCols()]) { expect(sameCols(x, unpackCols(packCols(x)))).toBe(true); expect(sameCols(x, await unpacked(await packed(x)))).toBe(true); }
    const x = madeCols('nifty', '2024-01-01', '2024-01-05'), b = packCols(x); expect(() => unpackCols(b.slice(0, 500))).toThrow('too early'); expect(() => unpackCols(new Uint8Array([1, 2, 3, 4, 5, 6]))).toThrow(); await expect(unpacked(new Uint8Array(50))).rejects.toThrow();
    expect(() => packCols({ ...x, h: x.h.map((v, i) => (i === 5 ? 1 : v)) })).toThrow('highest'); expect(() => packCols({ ...x, t: x.t.map((v, i) => (i === 5 ? v - 1 : v)) })).toThrow('order');
  });
  it('one list goes into another: where both have a minute, the new one counts', () => {
    const a = madeCols('nifty', '2024-01-01', '2024-01-12'), b = madeCols('nifty', '2024-01-10', '2024-01-20', { seed: 9 }), m = mergeCols(a, b); expect(m.n).toBe(a.n + b.n - 3 * 375); const i = m.t.indexOf(b.t[0]); expect(m.o[i]).toBe(b.o[0]); expect(m.t.every((t, k) => !k || t > m.t[k - 1])).toBe(true);
  });
});

describe('a set', () => {
  const at = (l: Map<string, Uint8Array>) => async (k: string) => unpacked(l.get(k)!);
  it('has its quarters, its day candles and the unusual sessions', async () => {
    const muhurat = noOf('2024-11-01'), long = noOf('2024-11-13'), x = madeCols('nifty', '2024-08-01', '2025-01-20', { extra: { [muhurat]: [muhurat * 1440 + 1080 - 330, 60], [long]: [long * 1440 + 555 - 330, 465] }, skip: (d, m) => d === noOf('2024-09-10') && m > 100 && m < 160 }), { set, parts } = await makeSet('nifty', x, { now: 5, rev: 'r001', step: 1, by: 'Me' });
    expect(set.parts.map(p => p.k)).toEqual(['2024Q3', '2024Q4', '2025Q1']); expect([set.per, set.n, isoOf(set.a), isoOf(set.z), set.short, set.by]).toEqual([20, x.n, '2024-08-01', '2025-01-20', 1, 'Me']); expect(set.odd).toEqual({ [muhurat]: [muhurat * 1440 + 750, 60], [long]: [long * 1440 + 225, 465] });
    expect(readSet(JSON.parse(JSON.stringify(set)))).toEqual(set); expect(setBytes(set)).toBe([...parts.values()].reduce((n, b) => n + b.length, 0)); expect(allParts(set).map(p => p.k)).toEqual([...set.parts.map(p => p.k), 'days-nifty']);
    const D = await at(parts)(dayPart('nifty')), i = [...D.t].indexOf(noOf('2024-09-10')); expect(D.v![i]).toBe(375 - 59); expect(shortDays(D, PLANS.nifty, set.odd, 1)).toBe(1); const q = await at(parts)('2024Q4'); expect(q.o[0] * 5).toBe(x.o[[...x.t].indexOf(q.t[0])]);
  });
  it('a price that is no step of 0.05 is kept in steps of 0.01', async () => { const x = madeCols('nifty', '2024-08-01', '2024-08-05'); x.h[3] += 1; const { set, parts } = await makeSet('nifty', x, { now: 5, rev: 'r001', step: 1 }); expect(set.per).toBe(100); expect((await at(parts)('2024Q3')).h[3]).toBe(x.h[3]); });
  it('grows by another file; what did not change stays as it was', async () => {
    const one = madeCols('nifty', '2024-02-01', '2024-08-20'), a = await makeSet('nifty', one, { now: 1, rev: 'r001', step: 1, note: 'from K' }), all = new Map(a.parts), two = madeCols('nifty', '2024-08-15', '2024-11-05', { seed: 4 }), b = await makeSet('nifty', two, { now: 2, rev: 'r002', step: 1, old: { set: a.set, part: at(all) } });
    expect(b.set.parts.map(p => [p.k, p.r])).toEqual([['2024Q1', 'r001'], ['2024Q2', 'r001'], ['2024Q3', 'r002'], ['2024Q4', 'r002']]); expect([...b.parts.keys()].sort()).toEqual(['2024Q3', '2024Q4', 'days-nifty']); expect(b.set.note).toBe('from K'); expect(b.set.n).toBe(mergeCols(one, two).n); for (const [k, v] of b.parts) all.set(k, v);
    const whole = await makeSet('nifty', mergeCols(one, two), { now: 3, rev: 'r003', step: 1 }); expect(sameCols(await at(all)('days-nifty'), await at(whole.parts)('days-nifty'))).toBe(true); expect(sameCols(await at(all)('2024Q3'), await at(whole.parts)('2024Q3'))).toBe(true);
    const older = await makeSet('nifty', madeCols('nifty', '2023-11-01', '2023-12-29'), { now: 4, rev: 'r004', step: 1, old: { set: b.set, part: at(all) } }); expect(older.set.parts.map(p => p.k)).toEqual(['2023Q4', '2024Q1', '2024Q2', '2024Q3', '2024Q4']); expect(isoOf(older.set.a)).toBe('2023-11-01');
  });
  it('a finer file added to one of whole steps lifts the old prices', async () => { const a = await makeSet('nifty', madeCols('nifty', '2024-01-01', '2024-02-10'), { now: 1, rev: 'r001', step: 1 }), x = madeCols('nifty', '2024-04-01', '2024-04-05'); x.h[0] += 2; const b = await makeSet('nifty', x, { now: 2, rev: 'r002', step: 1, old: { set: a.set, part: at(a.parts) } }); expect(b.set.per).toBe(100); expect([...b.parts.keys()]).toEqual(['2024Q1', '2024Q2', 'days-nifty']); expect((await at(b.parts)('2024Q1')).o[0]).toBe((await at(a.parts)('2024Q1')).o[0] * 5); });
  it('leaves out what is younger than a day that is asked for', async () => { const x = madeCols('nifty', '2024-08-01', '2024-12-20'), { set } = await makeSet('nifty', x, { now: 5, rev: 'r001', step: 1, until: noOf('2024-11-21'), shared: true }); expect([isoOf(set.z), set.shared]).toEqual(['2024-11-21', true]); await expect(makeSet('nifty', x, { now: 5, rev: 'r001', step: 1, until: noOf('2024-01-01') })).rejects.toThrow('no candle'); });
  it('NAS100 has the days of its whole session and those of the exchange', async () => {
    const x = madeCols('nas100', '2024-06-24', '2024-07-10', { start: 19_000 }), { set, parts } = await makeSet('nas100', x, { now: 5, rev: 'r001', step: 1 }), D = await at(parts)('days-nas100'), U = await at(parts)('days-nas100us'); expect(Object.keys(set.days)).toEqual(['nas100', 'nas100us']); expect(set.per).toBe(100);
    expect(D.v![0]).toBe(1380); const u4 = [...U.t].indexOf(noOf('2024-07-04')), u3 = [...U.t].indexOf(noOf('2024-07-03')); expect(U.v![u3]).toBe(210); expect([u4, [...D.t].includes(noOf('2024-07-04'))]).toEqual([-1, true]);      // brokers trade the index on the holiday of the exchange too
  });
  it('something else is no set', () => { for (const x of [null, {}, { v: 1 }, { v: 1, id: 'gold', rev: 'abcd', parts: [{ k: '2024Q1', r: 'abcd', n: 1, b: 1, a: 1, z: 1 }], days: {}, per: 1, a: 1, z: 2 }]) expect(readSet(x)).toBeNull(); });
});

describe('candles of more than a minute', () => {
  it('become minutes that make exactly the same candles', async () => {
    const x = madeCols('nifty', '2024-03-04', '2024-03-08', { vol: true }), P = PLANS.nifty, five = (n: number) => { const T: number[] = [], o: number[] = [], h: number[] = [], l: number[] = [], c: number[] = [], v: number[] = []; for (let i = 0; i < x.n; i++) { const d = P.dayOf(x.t[i]), a = P.openOf(d), m = x.t[i] - a, k = T.length - 1, t = a + Math.floor(m / n) * n; if (T[k] !== t) { T.push(t); o.push(x.o[i]); h.push(x.h[i]); l.push(x.l[i]); c.push(x.c[i]); v.push(x.v![i]); } else { h[k] = Math.max(h[k], x.h[i]); l[k] = Math.min(l[k], x.l[i]); c[k] = x.c[i]; v[k] += x.v![i]; } } const I = (a: number[]) => Int32Array.from(a); return { n: T.length, t: I(T), o: I(o), h: I(h), l: I(l), c: I(c), v: Float64Array.from(v) }; };
    for (const n of [5, 15, 60]) {
      const y = five(n), f = filled(y, n, 'nifty'); expect(f.n).toBe(x.n); packCols(f); let k = 0; for (let i = 0; i < y.n; i++) { let h = -1, l = 1e12; const o = f.o[k]; let c = 0; const end = i + 1 < y.n ? y.t[i + 1] : Infinity, day = P.dayOf(y.t[i]); while (k < f.n && f.t[k] < end && P.dayOf(f.t[k]) === day) { h = Math.max(h, f.h[k]); l = Math.min(l, f.l[k]); c = f.c[k]; k++; } expect([o, h, l, c]).toEqual([y.o[i], y.h[i], y.l[i], y.c[i]]); }
      const p = aimed({ found: { name: 'n', rows: y.n, bad: 0, cols: { ...y, t: y.t.map(t => t + 330) }, exact: false, rounded: false, order: 'ymd' }, market: 'nifty', zone: null, late: false, told: false, step: stepOf(y.t) }); expect([p.zone, p.step]).toEqual(['ist', n]); expect((reportOf('nifty', [p]) as any).cols.n).toBe(x.n);
    }
  });
  it('days are refused in plain words, and so is the wrong market or zone', () => {
    const x = madeCols('nifty', '2024-03-04', '2024-03-20'), piece = (cols: typeof x, more = {}) => ({ found: { name: 'n', rows: cols.n, bad: 0, cols, exact: false, rounded: false, order: 'ymd' as const }, market: 'nifty' as const, zone: 'utc', late: false, told: true, step: 1, ...more });
    expect((reportOf('nifty', [piece(x, { step: 1440 })]) as any).why).toContain('daily candles'); expect((reportOf('nifty', [piece(x, { zone: null })]) as any).why).toContain('time zone'); expect((reportOf('nifty', [piece(x, { zone: 'tyo' })]) as any).why).toContain('do not fit');
    expect((reportOf('nifty', [piece({ ...x, o: x.o.map(v => v / 100 | 0), h: x.h.map(v => v / 100 | 0), l: x.l.map(v => v / 100 | 0), c: x.c.map(v => v / 100 | 0) })]) as any).why).toContain('do not look like NIFTY'); expect((reportOf('nifty', [piece(sliceCols(x, 0, 50))]) as any).why).toContain('Too few');
  });
});
