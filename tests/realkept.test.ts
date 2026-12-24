// Real prices (0.57.0): the same contract under the names of two brokers, drawings that keep their place in time on any calendar, and the trades of today in the Journal.
import { describe, expect, it } from 'vitest';
import { contractName, findContract } from '../src/core/broker/names';
import { istTime, type Candle, type Contract, type Fill } from '../src/core/broker/types';
import { isOwn, keptBy, waits } from '../src/core/real/kept';
import { makeReal } from '../src/core/real/market';
import { dayName, intoJournal, tradebookOf } from '../src/core/real/today';
import type { Drawing } from '../src/chart/drawings';
import type { RealTrade } from '../src/core/book';
import type { TradeFile } from '../src/core/tradeFiles';
import { compare, readFile } from '../src/core/tradebook';

/* eslint-disable @typescript-eslint/no-explicit-any */
const T = (s: string) => istTime(s.length === 10 ? s + ' 00:00:00' : s + ':00'), C = (exp: string, K: number, kind: Contract['kind'], name = `${exp}${K}${kind}`): Contract => ({ id: name, name, kind, exp, K, lot: 65 });
describe('names of contracts', () => {
  it('a week, a month and a future, as Zerodha and Upstox write them', () => {
    expect(contractName('NIFTY26D2924150CE')).toEqual({ root: 'NIFTY', kind: 'CE', K: 24_150, exp: '2026-12-29' }); expect(contractName('NIFTY2710524150PE')).toEqual({ root: 'NIFTY', kind: 'PE', K: 24_150, exp: '2027-01-05' }); expect(contractName('NIFTY26DEC24150CE')).toEqual({ root: 'NIFTY', kind: 'CE', K: 24_150, exp: '2026-12' }); expect(contractName('NIFTY26DECFUT')).toEqual({ root: 'NIFTY', kind: 'FUT', K: 0, exp: '2026-12' });
    expect(contractName('NIFTY 24150 CE 29 DEC 26')).toEqual({ root: 'NIFTY', kind: 'CE', K: 24_150, exp: '2026-12-29' }); expect(contractName('NIFTY FUT 29 DEC 26')).toEqual({ root: 'NIFTY', kind: 'FUT', K: 0, exp: '2026-12-29' }); expect(contractName('BANKNIFTY26DEC52000PE')!.root).toBe('BANKNIFTY'); expect(contractName('INFY')).toBeNull(); expect(contractName('NIFTY26XYZ24150CE')).toBeNull();
  });
  it('finds what a name means in the other broker’s list; a month is its last expiry', () => {
    const l = [C('2026-12-22', 24_150, 'CE'), C('2026-12-29', 24_150, 'CE', 'NIFTY 24150 CE 29 DEC 26'), C('2026-12-29', 24_200, 'CE'), C('2027-01-05', 24_150, 'CE'), C('2026-12-29', 0, 'FUT', 'NIFTY FUT 29 DEC 26'), C('2026-12-22', 25_000, 'PE')];
    expect(findContract('NIFTY26DEC24150CE', l, 'NIFTY')).toBe(l[1]); expect(findContract('NIFTY26D2224150CE', l, 'NIFTY')).toBe(l[0]); expect(findContract('NIFTY2710524150CE', l, 'NIFTY')).toBe(l[3]); expect(findContract('NIFTY26DECFUT', l, 'NIFTY')).toBe(l[4]); expect(findContract('NIFTY 24150 CE 29 DEC 26', l, 'NIFTY')).toBe(l[1]);
    expect(findContract('NIFTY26DEC25000PE', l, 'NIFTY')).toBeNull();      // only its week has this strike: it is not taken for the month
    expect(findContract('BANKNIFTY26DEC24150CE', l, 'NIFTY')).toBeNull(); expect(findContract('INFY', l, 'NIFTY')).toBeNull();
  });
});

describe('drawings on real prices', () => {
  const day = (d: string): Candle => ({ t: T(d), o: 1, h: 2, l: 0.5, c: 1, v: 0 }), opts = (e: string[]) => e.flatMap(x => [C(x, 24_100, 'CE'), C(x, 24_100, 'PE')]), mk = (days: string[], now = '2026-12-24 10:00') => makeReal({ name: 'NIFTY 50', daily: days.map(day), contracts: opts(['2026-12-29', '2027-01-05']), now: () => T(now) });
  const one = mk(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']), two = mk(['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']), d = (o: Partial<Drawing>): Drawing => ({ id: 'a', kind: 'trend', pts: [{ g: one.gAt(T('2026-12-22 11:00')), p: 100 }, { g: one.gAt(T('2026-12-31 14:30')), p: 120 }], style: {}, folder: null, hidden: false, locked: false, tfs: null, tf0: 5, created: '', updated: '', ...o } as Drawing);
  it('keep their time when another calendar counts more days', () => {
    const a = d({}), out = keptBy(one).out(a), text = JSON.parse(JSON.stringify(out)); expect(text.pts).toEqual([{ t: T('2026-12-22 11:00'), p: 100 }, { t: T('2026-12-31 14:30'), p: 120 }]); expect(keptBy(one).in(text).pts).toEqual(a.pts); const b = keptBy(two).in(text); expect(b.pts[0].g).toBe(a.pts[0].g + 3 * one.DAY); expect(two.utc(b.pts[1].g)).toBe(T('2026-12-31 14:30')); expect(b).toMatchObject({ id: 'a', kind: 'trend', tf0: 5 });
  });
  it('a place between two minutes, and one far ahead', () => { const g = one.gAt(T('2026-12-22 11:00')) + 0.25, a = d({ pts: [{ g, p: 1 }, { g: 300 * one.DAY + 7, p: 2 }] }), t = JSON.parse(JSON.stringify(keptBy(one).out(a))); expect(keptBy(one).in(t).pts.map(x => x.g)).toEqual([g, 300 * one.DAY + 7]); const three = mk(['2026-12-23', '2026-12-24']), x = keptBy(three).in(t); expect(three.utc(x.pts[1].g)).toBe(t.pts[1].t); });
  it('the option of a patch keeps its date, a future needs none', () => {
    const p = { pid: 'x', contract: { type: 'CE', K: 24_100, exp: one.dayIndex('2027-01-05')!, side: 'buy' }, lots: null, inTrade: false } as any, t = JSON.parse(JSON.stringify(keptBy(one).out(d({ kind: 'long', patch: p })))); expect(t.patch.contract.exp).toBe('2027-01-05'); expect(keptBy(one).in(t).patch).toEqual(p); expect(two.keys[keptBy(two).in(t).patch!.contract!.exp]).toBe('2027-01-05');
    const q = { ...p, inTrade: true, closed: true, pos: { key: `${p.contract.exp}|24100|CE`, g0: one.gAt(T('2026-12-22 11:00')), in: 24_090, n: 3, out: one.gAt(T('2026-12-24 10:15')), res: [650, 60] } }, u = JSON.parse(JSON.stringify(keptBy(one).out(d({ kind: 'long', patch: q })))); expect(u.patch.pos).toMatchObject({ key: '2027-01-05|24100|CE', g0: T('2026-12-22 11:00'), out: T('2026-12-24 10:15'), in: 24_090, n: 3 }); expect(keptBy(one).in(u).patch).toEqual(q); const w = keptBy(two).in(u).patch!; expect(w.pos!.key).toBe(`${two.dayIndex('2027-01-05')}|24100|CE`); expect(two.utc(w.pos!.g0)).toBe(T('2026-12-22 11:00'));      // the paper trade it belongs to
    const b = { ...q, pos: { ...q.pos, key: 'b:' + q.pos.key } }, v = JSON.parse(JSON.stringify(keptBy(one).out(d({ kind: 'long', patch: b })))); expect(v.patch.pos.key).toBe('b:2027-01-05|24100|CE'); expect(keptBy(one).in(v).patch).toEqual(b); expect(isOwn(keptBy(two).in(v).patch!.pos!.key)).toBe(true); expect(keptBy(two).in(v).patch!.pos!.key.slice(2)).toBe(keptBy(two).in(u).patch!.pos!.key);      // one on a position at his broker (0.58.0)
    const f = { ...p, contract: { type: 'FUT', K: 0, exp: 0, side: 'buy' } }; expect(keptBy(two).in(JSON.parse(JSON.stringify(keptBy(one).out(d({ kind: 'long', patch: f }))))).patch).toEqual(f); expect(keptBy(one).in({ ...t, patch: { ...t.patch, contract: { ...t.patch.contract, exp: '2026-12-25' } } }).patch!.contract).toBeNull();      // Christmas: nothing trades, so nothing expires
  });
  it('what can still ring', () => {
    const now = T('2026-12-24 11:00'), pts = (a: string, b: string) => [{ t: T(a), p: 1 }, { t: T(b), p: 2 }, { t: T(b), p: 0 }] as any, patch = { pid: 'x', contract: null, lots: null, inTrade: false }, all = () => true; expect(waits([], now, all)).toBe(false); expect(waits([d({ pts: pts('2026-12-24 10:00', '2026-12-24 12:00') })], now, all)).toBe(false); expect(waits([d({ alert: true })], now, all)).toBe(true); expect(waits([d({ alert: true })], now, () => false)).toBe(false);
    const P = (a: string, b: string, o = {}, q = {}) => waits([d({ kind: 'long', pts: pts(a, b), patch: { ...patch, ...o }, ...q })], now, all); expect(P('2026-12-24 10:00', '2026-12-24 12:00')).toBe(true); expect(P('2026-12-23 10:00', '2026-12-23 12:00')).toBe(false); expect(P('2026-12-28 10:00', '2026-12-28 12:00')).toBe(false); expect(P('2026-12-24 10:00', '2026-12-24 12:00', { alerts: false })).toBe(false); expect(P('2026-12-24 10:00', '2026-12-24 12:00', { closed: true })).toBe(false); expect(P('2026-12-24 10:00', '2026-12-24 12:00', {}, { hidden: true })).toBe(false);
  });
});

describe('today’s trades in the Journal', () => {
  const F = (id: string, name: string, side: 1 | -1, qty: number, px: number, at: string): Fill => ({ id, order: 'o' + id, name, ex: 'NFO', side, qty, px, at: T(at), product: 'NRML' }), DAY = '2026-12-24', now = T('2026-12-24 15:00');
  /** Writes what is new, as the screen does. */
  const book = () => { const S = { trades: [] as RealTrade[], files: [] as TradeFile[], out: new Set<number>() }; return { S, take: (l: Fill[], o: { day?: string; pf?: string } = {}) => { const r = intoJournal(l, { day: o.day ?? DAY, broker: 'Zerodha', pf: o.pf ?? 'main', now, have: S.trades, files: S.files, gone: id => S.out.has(id) }); if (r) { const ids = new Set([...r.put.map(t => t.id), ...r.drop]); S.trades = [...S.trades.filter(t => !ids.has(t.id)), ...r.put]; S.files = [...S.files.filter(f => f.id !== r.file.id), r.file]; } return r; } }; };
  it('a trade grows with its fills, and nothing is written twice', () => {
    const b = book(), a = F('1', 'NIFTY26DEC24150CE', 1, 65, 100, '2026-12-24 10:00'), a2 = F('2', 'NIFTY26DEC24150CE', 1, 65, 110, '2026-12-24 10:05'), z = F('3', 'NIFTY26DEC24150CE', -1, 130, 150, '2026-12-24 11:00'); expect(b.take([])).toBeNull(); expect(b.take([a])).toMatchObject({ add: 1, change: 0, file: { name: 'Zerodha, 24 Dec 2026', day: true, pf: 'main' } }); expect(b.S.trades).toHaveLength(1); expect(b.S.trades[0].at1 ?? null).toBeNull(); expect(b.take([a])).toBeNull();
    expect(b.take([a, a2])).not.toBeNull(); expect(b.take([a, a2, z])).not.toBeNull(); expect(b.S.trades).toHaveLength(1); expect(b.S.trades[0]).toMatchObject({ qty: 130, entry: 105 }); expect(b.S.trades[0].at1).toBe(T('2026-12-24 11:00')); expect(b.S.files).toHaveLength(1); expect(b.take([z, a, a2])).toBeNull(); expect(dayName('Zerodha', '2027-01-05')).toBe('Zerodha, 5 Jan 2027');
  });
  it('the tradebook of that day, read later, adds nothing', () => {
    const b = book(), l = [F('1', 'NIFTY26DEC24150CE', 1, 65, 100, '2026-12-24 10:00'), F('2', 'NIFTY26DEC24150CE', -1, 65, 120, '2026-12-24 10:30'), F('3', 'INFY', 1, 10, 1_500, '2026-12-24 12:00')]; b.take(l); expect(b.S.trades).toHaveLength(2); const r = readFile(tradebookOf(l), { zone: 'Asia/Kolkata', usd: 1, have: b.S.trades, now, pf: 'main' }), d = compare(r, b.S.trades); expect([d.add.length, d.change.length, d.drop.length]).toEqual([0, 0, 0]);
  });
  it('a position from yesterday is closed by today’s fill', () => { const b = book(), a = F('1', 'NIFTY26DEC24150CE', 1, 65, 100, '2026-12-23 14:00'), z = F('2', 'NIFTY26DEC24150CE', -1, 65, 90, '2026-12-24 09:20'); b.take([a], { day: '2026-12-23' }); b.take([z]); expect(b.S.trades).toHaveLength(1); expect(b.S.trades[0]).toMatchObject({ qty: 65, entry: 100, exit: 90 }); expect(b.S.files.map(f => f.name)).toEqual(['Zerodha, 23 Dec 2026', 'Zerodha, 24 Dec 2026']); });
  it('what he took out stays out, and the day stays in the portfolio it began in', () => {
    const b = book(), l = [F('1', 'NIFTY26DEC24150CE', 1, 65, 100, '2026-12-24 10:00'), F('2', 'NIFTY26DEC24150CE', -1, 65, 120, '2026-12-24 10:30')]; b.take(l); b.S.out.add(b.S.trades[0].id); b.S.trades = []; expect(b.take(l)?.add ?? 0).toBe(0); expect(b.S.trades).toHaveLength(0); const m = F('3', 'NIFTY26DEC24200PE', 1, 65, 80, '2026-12-24 11:00'); expect(b.take([...l, m], { pf: 'other' })).toMatchObject({ add: 1, file: { pf: 'main' } }); expect(b.S.trades).toHaveLength(1);
  });
});
