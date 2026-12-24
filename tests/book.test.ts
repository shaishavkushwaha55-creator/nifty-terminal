// The Journal's rows and numbers (0.54.0): every kind of trade in one form, and everything that is shown worked out from it.
import { describe, expect, it } from 'vitest';
import { NO_FILTER, dayOf, isMarked, mergeMonth, monthPath, net, pickKey, realName, rowOfReal, rowOfSim, setupOf, sift, spanFrom, type RealTrade, type Row } from '../src/core/book';
import { byDay, byHold, byMistake, byR, byRules, bySetup, bySlot, bySession, byWeekday, columns, curve, findings, groupOf, heat, holdWords, monthOf, slotsOf, summary } from '../src/core/bookStats';
import { JOURNAL_ENTRY, type JournalEntryV1 } from '../src/core/journal';
import { DP_FEE, realCharges } from '../src/core/calc/realCharges';
import type { ClosedTrade } from '../src/core/data/SimSource';

const Z = 'Asia/Kolkata', ist = (s: string) => Date.parse(s + ':00+05:30'), note = (p: Partial<JournalEntryV1>): JournalEntryV1 => ({ ...JOURNAL_ENTRY.defaults(), tradeId: 1, ...p });
const real = (p: Partial<RealTrade> = {}): RealTrade => ({ id: 1, kind: 'option', symbol: 'NIFTY', opt: { type: 'PE', strike: 23450 }, expiry: '2026-06-09', dir: 1, qty: 130, lot: 65, entry: 180.8, exit: 229.3, at0: ist('2026-06-04T09:32'), at1: ist('2026-06-04T13:15'), cur: '₹', rate: 1, fees: 100, saved: 1, ...p });
let N = 0; const row = (v: number, at1: string, p: Partial<Row> = {}): Row => ({ key: 'k' + ++N, book: 'real', id: N, no: N, note: '', from: 'Real', kind: 'option', symbol: 'NIFTY', name: 'NIFTY 24000 CE', opt: 'CE', dte: null, dir: 1, qty: 65, lots: 1, entry: 100, exit: 100 + v / 65, pts: v / 65, under: null, cur: '₹', rate: 1, gross: v, fees: 0, at0: ist(at1) - 30 * 60_000, at1: ist(at1), timed: true, stop: null, r: null, e: undefined, why: '', ...p });

describe('one form for every kind of trade', () => {
  it('an option: result, points of NIFTY in its direction, and R by the planned NIFTY stop', () => {
    const r = rowOfReal(real({ u0: 23500, u1: 23440 }), note({ plannedSlPts: 20 }), 7)!; expect(r).toMatchObject({ name: 'NIFTY 23,450 PE', kind: 'option', opt: 'PE', lots: 2, pts: 48.5, under: 60, gross: 6305, fees: 100, r: 3, stop: 20, dte: 5, no: 7, timed: true }); expect(net(r, true)).toBe(6205); expect(net(r, false)).toBe(6305);
  });
  it('without index levels R comes from the premium stop; a planned NIFTY stop alone gives none', () => {
    expect(rowOfReal(real({ sl: 164.6333333 }), undefined, 1)!.r).toBeCloseTo(3, 2); expect(rowOfReal(real(), note({ plannedSlPts: 20 }), 1)!.r).toBeNull(); expect(rowOfReal(real(), undefined, 1)!.r).toBeNull();
  });
  it('a future, a share held for days, forex in $ and a coin', () => {
    expect(rowOfReal(real({ kind: 'future', opt: undefined, dir: -1, entry: 24000, exit: 23950, sl: 24025 }), undefined, 1)).toMatchObject({ name: 'NIFTY FUT Jun', pts: 50, gross: 6500, r: 2 });
    expect(rowOfReal(real({ kind: 'stock', symbol: 'INFY', opt: undefined, expiry: undefined, lot: undefined, qty: 10, entry: 1500, exit: 1480.5 }), undefined, 1)).toMatchObject({ name: 'INFY', lots: null, gross: -195, pts: -19.5, dte: null });
    const fx = rowOfReal(real({ kind: 'forex', symbol: 'EURUSD', opt: undefined, expiry: undefined, lot: undefined, qty: 0.1, unit: 100_000, entry: 1.08, exit: 1.085, sl: 1.075, cur: '$', rate: 90, fees: 1 }), undefined, 1)!; expect(fx).toMatchObject({ lots: 0.1, gross: 4500, fees: 90, r: 1, cur: '$' }); expect(fx.pts).toBeCloseTo(0.005, 9);
    expect(rowOfReal(real({ kind: 'crypto', symbol: 'BTCUSD', opt: undefined, qty: 0.05, entry: 100000, exit: 99000, dir: -1, cur: '$', rate: 90, fees: 0 }), undefined, 1)!.gross).toBe(4500);
  });
  it('an open trade is no row; of a part that was closed only that part counts', () => { expect(rowOfReal(real({ exit: null, at1: null }), undefined, 1)).toBeNull(); expect(rowOfReal(real({ left: 65 }), undefined, 1)).toMatchObject({ qty: 65, lots: 1, gross: 3152.5 }); });
  it('names', () => { expect(realName(real({ kind: 'future', opt: undefined, symbol: 'BANKNIFTY', expiry: '2026-12-29' }))).toBe('BANKNIFTY FUT Dec'); expect(realName(real({ opt: { type: 'CE', strike: 432.5 }, symbol: 'ITC' }))).toBe('ITC 432.5 CE'); });
  it('a trade of the simulator: as the side panel shows it, with the days to its expiry', () => {
    const t: ClosedTrade = { id: 12, name: 'NIFTY 09 Jun 23450 PE', dir: 1, qty: 130, lots: 2, entry: 100, exit: 120, pts: 20, gross: 2600, charges: 60, openedAt: '04 Jun 09:32', closedAt: '04 Jun 10:15', entryWhy: '', exitWhy: 'Target', spotIn: 23500, spotOut: 23470, inst: { type: 'PE', K: 23450, exp: 1500 }, at0: ist('2026-06-04T09:32'), at1: ist('2026-06-04T10:15') };
    expect(rowOfSim(t, { book: 'sim', key: 'a', note: 'n', from: 'NIFTY SIM', market: 'nifty', e: undefined, stop: 10, exp: { 1500: '2026-06-09' } })).toMatchObject({ kind: 'option', opt: 'PE', strike: 23450, symbol: 'NIFTY', under: 30, r: 3, dte: 5, gross: 2600, fees: 60, why: 'Target' });
    expect(rowOfSim({ ...t, name: 'NAS100', inst: { type: 'FUT' }, qty: 0.5, lots: 0.5, gross: 1800, usd: 20, rate: 90 }, { book: 'multi', key: 'b', note: 'n', from: 'Nas100 Cup', market: 'nas100', e: undefined })).toMatchObject({ kind: 'other', symbol: 'NAS100', cur: '$', rate: 90, dte: null });
    expect(rowOfSim({ ...t, at0: undefined, at1: undefined }, { book: 'sim', key: 'c', note: 'n', from: 'x', market: 'nifty', e: undefined, near: ist('2026-12-24T12:00') }).at0).toBe(ist('2026-06-04T09:32'));
  });
  it('a setup trade has a setup: CL1 to CL3 or the user\'s own', () => { expect(setupOf(note({ entryCl: 'CL2' }))).toBe('CL2 · ST + Re'); expect(setupOf(note({ entryCl: 'CL2', setup: 'Breaker' }))).toBe('Breaker'); expect(setupOf(note({}))).toBe(''); expect(setupOf(undefined)).toBe(''); });
  it('a trade counts as marked when anything was written about it', () => { expect(isMarked(undefined)).toBe(false); expect(isMarked(note({}))).toBe(false); for (const p of [{ entryCl: 'CL1' }, { rulesFollowed: false }, { notes: 'x' }, { gann: 'x' }, { psychology: ['FOMO'] }, { plannedSlPts: 5 }, { setup: 'x' }] as Partial<JournalEntryV1>[]) expect(isMarked(note(p))).toBe(true); expect([pickKey('paper', 5), pickKey('replay', 6)]).toEqual(['s5', 'r6']); });
});

describe('charges with real money (Zerodha, December 2026)', () => {
  const d = (p: object) => realCharges({ kind: 'option', symbol: 'NIFTY', dir: 1, qty: 65, entry: 100, exit: 120, cur: '₹', at0: ist('2026-12-01T10:00'), at1: ist('2026-12-01T11:00'), ...p });
  it('options as the terminal counts them', () => { const f = d({})!; expect(f.fees[0]).toBe(40); expect(f.fees[1]).toBe(Math.round(7800 * 0.0015)); expect(f.fees[2]).toBeCloseTo((6500 + 7800) * 0.0003553, 2); expect(f.fees[4]).toBeCloseTo(6500 * 0.00003, 1); expect(f.dp).toBe(0); });
  it('STT follows the day: 0.1% from October 2024, 0.15% from April 2026', () => { const at = (a: string) => d({ qty: 1000, exit: 100, at0: ist(a + 'T10:00'), at1: ist(a + 'T11:00') })!.fees[1]; expect(at('2024-09-30')).toBe(63); expect(at('2024-10-01')).toBe(100); expect(at('2026-03-31')).toBe(100); expect(at('2026-04-01')).toBe(150); });
  it('every order pays its brokerage', () => { expect(d({ orders: [2, 3] })!.fees[0]).toBe(100); });
  it('shares: sold the same day, or taken home', () => {
    const day = d({ kind: 'stock', qty: 100, entry: 1000, exit: 1010 })!; expect(day.fees[0]).toBe(40); expect(day.fees[1]).toBe(Math.round(101000 * 0.00025)); expect(day.dp).toBe(0);
    const home = d({ kind: 'stock', qty: 100, entry: 1000, exit: 1010, at1: ist('2026-12-10T11:00') })!; expect(home.fees[0]).toBe(0); expect(home.fees[1]).toBe(100 + 101); expect(home.dp).toBe(DP_FEE); expect(home.total).toBeCloseTo(home.fees.reduce((a, b) => a + b, 0) + DP_FEE, 2);
  });
  it('nothing is made up for forex, coins and CFDs', () => { for (const kind of ['forex', 'crypto', 'other']) expect(d({ kind, cur: '$' })).toBeNull(); expect(d({ exit: null, at1: null })).toBeNull(); });
});

describe('two devices', () => {
  it('a month lies under the month of the entry', () => { expect(monthPath(ist('2026-06-30T23:59'))).toBe('journal/real/2026-06'); expect(monthPath(ist('2026-07-01T00:01'))).toBe('journal/real/2026-07'); });
  it('the later change of each trade stays, and what was removed stays away', () => {
    const a = { trades: [real({ id: 1, saved: 5, exit: 200 }), real({ id: 2, saved: 5 })], gone: {} }, b = { trades: [real({ id: 1, saved: 9, exit: 300 }), real({ id: 3, saved: 7 })], gone: { 2: 8 } }, m = mergeMonth(a, b), n = mergeMonth(b, a); expect(m.trades.map(t => t.id)).toEqual([1, 3]); expect(m.trades[0].exit).toBe(300); expect(n).toEqual(m);
    expect(mergeMonth(m, { trades: [real({ id: 2, saved: 9 })], gone: {} }).trades.map(t => t.id)).toEqual([1, 2, 3]);      // written again after it was removed
  });
});

describe('numbers', () => {
  const rows = [row(1000, '2026-06-01T10:00', { r: 2 }), row(-400, '2026-06-01T11:00', { r: -1 }), row(-600, '2026-06-02T10:00', { r: -1 }), row(-100, '2026-06-03T10:00'), row(2000, '2026-06-08T14:00', { r: 3 })];
  it('the account trade by trade and how far it fell', () => { expect(curve(rows, true).map(s => [s.sum, s.dd])).toEqual([[1000, 0], [600, -400], [0, -1000], [-100, -1100], [1900, 0]]); });
  it('the summary', () => {
    const s = summary([...rows].reverse(), true, Z); expect(s).toMatchObject({ n: 5, wins: 2, losses: 3, winRate: 0.4, net: 1900, avgWin: 1500, pf: 3000 / 1100, perTrade: 380, winStreak: 1, lossStreak: 3, nowLoss: 0, streakDays: ['2026-06-01', '2026-06-03'], dd: -1100, ddDays: ['2026-06-01', '2026-06-03'], rN: 4, rSum: 3, rAvg: 0.75, days: 4, greenDays: 2, hold: 1_800_000 });
    expect(s.payoff).toBeCloseTo(1500 / (1100 / 3), 9); expect(s.bestDay).toMatchObject({ day: '2026-06-08', net: 2000 }); expect(s.worstDay).toMatchObject({ day: '2026-06-02', net: -600 }); expect(s.best!.gross).toBe(2000); expect(s.worst!.gross).toBe(-600); expect(s.range![0]).toBeGreaterThan(0.1);
    expect(summary([], true, Z)).toMatchObject({ n: 0, winRate: null, net: 0, pf: null, best: null, dd: 0 }); expect(summary([row(5, '2026-06-01T10:00')], true, Z)).toMatchObject({ pf: null, payoff: null, winRate: 1 });
  });
  it('charges move every number the same way', () => { const r = [row(100, '2026-06-01T10:00', { fees: 40 }), row(30, '2026-06-01T11:00', { fees: 40 })]; expect(summary(r, true, Z)).toMatchObject({ net: 50, wins: 1, fees: 80, gross: 130 }); expect(summary(r, false, Z)).toMatchObject({ net: 130, wins: 2 }); expect(byDay(r, true, Z)).toEqual([{ day: '2026-06-01', net: 50, n: 2, wins: 1 }]); });
  it('a day is that of the zone the user reads', () => { const r = [row(1, '2026-06-02T01:00')]; expect(byDay(r, true, Z)[0].day).toBe('2026-06-02'); expect(byDay(r, true, 'America/New_York')[0].day).toBe('2026-06-01'); });
});

describe('groups', () => {
  const rows = [row(1000, '2026-06-01T10:00', { e: note({ entryCl: 'CL2', rulesFollowed: true }), r: 2 }), row(-400, '2026-06-02T11:00', { e: note({ entryCl: 'CL1', rulesFollowed: false, category: 'Execution Error', psychology: ['FOMO', 'Chase'] }), r: -1 }), row(-300, '2026-06-03T10:00', { e: note({ setup: 'Breaker', psychology: ['FOMO'], category: 'Valid Loss' }) }), row(50, '2026-06-03T12:00')];
  it('by setup, by rules, by mistake', () => {
    expect(bySetup(rows, true).map(g => [g.label, g.n, g.net])).toEqual([['CL1 · ST', 1, -400], ['CL2 · ST + Re', 1, 1000], ['Breaker', 1, -300], ['No setup', 1, 50]]); expect(byRules(rows, true).map(g => [g.label, g.n])).toEqual([['Rules followed', 1], ['Rules broken', 1], ['Not marked', 2]]);
    expect(byMistake(rows, true).map(g => [g.label, g.n, g.lost])).toEqual([['FOMO', 2, -700], ['Execution Error', 1, -400], ['Chase', 1, -400]]);
  });
  it('by weekday and half hour for NIFTY, by two hours for a market that never sleeps', () => {
    expect(byWeekday(rows, true, Z).map(g => [g.key, g.n])).toEqual([['Mon', 1], ['Tue', 1], ['Wed', 2], ['Thu', 0], ['Fri', 0]]); const s = slotsOf(rows, Z); expect(s.names[0]).toBe('09:15'); expect(s.names).toHaveLength(13); expect(s.words[12]).toBe('15:15 to 15:30'); expect(bySlot(rows, true, s).filter(g => g.n).map(g => [g.key, g.n])).toEqual([['09:15', 2], ['10:15', 1], ['11:15', 1]]);
    const n = slotsOf([...rows, row(5, '2026-06-06T23:00')], Z); expect(n.names).toHaveLength(12); expect(n.words[11]).toBe('22:00 to 00:00'); expect(byWeekday([row(5, '2026-06-06T23:00')], true, Z).map(g => g.key)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    const h = heat(rows, true, Z, s); expect(h.map(d => d.day)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']); expect(h[1].cells[2]).toMatchObject({ n: 1, net: -400 }); expect(h.flatMap(d => d.cells).reduce((a, c) => a + c.n, 0)).toBe(4);
  });
  it('trades without a time of the day are left out of the hours', () => { const r = [...rows, row(5, '2026-06-05T00:00', { timed: false, at0: ist('2026-06-05T00:00') })]; expect(bySlot(r, true, slotsOf(r, Z)).reduce((a, g) => a + g.n, 0)).toBe(4); expect(slotsOf(r, Z).names).toHaveLength(13); expect(byHold(r, true, Z).reduce((a, g) => a + g.n, 0)).toBe(4); });
  it('by how long they were held, and by R', () => { const r = [row(1, '2026-06-01T10:00', { at0: ist('2026-06-01T09:58') }), row(1, '2026-06-02T10:00', { at0: ist('2026-06-01T15:00') }), row(1, '2026-06-01T15:00', { at0: ist('2026-06-01T10:00') })]; expect(byHold(r, true, Z).map(g => g.n)).toEqual([1, 0, 0, 0, 1, 1]); expect(byR(rows, true).filter(g => g.n).map(g => [g.key, g.n])).toEqual([['−1.5 to −0.5R', 1], ['2 to 3R', 1]]); expect(['3d 4h', '14h 12m', '2h', '8m', '40s', '–']).toEqual([holdWords((3 * 24 + 4) * 3_600_000), holdWords(852 * 60_000), holdWords(7_200_000), holdWords(480_000), holdWords(40_000), holdWords(null)]); });
  it('sessions of the world follow the clocks of London and New York, in summer and in winter', () => { const at = (utc: string) => row(1, '2026-06-01T10:00', { at0: Date.parse(utc) }); const n = (l: string[]) => bySession(l.map(at), true).map(g => g.n); expect(n(['2026-07-01T06:59:00Z', '2026-07-01T07:00:00Z', '2026-07-01T11:59:00Z', '2026-07-01T12:00:00Z', '2026-07-01T21:00:00Z'])).toEqual([2, 2, 1]); expect(n(['2026-12-01T07:59:00Z', '2026-12-01T08:00:00Z', '2026-12-01T12:59:00Z', '2026-12-01T13:00:00Z', '2026-12-01T22:00:00Z'])).toEqual([2, 2, 1]); });
  it('one group has the numbers of its trades', () => { expect(groupOf('k', 'K', rows, true)).toMatchObject({ n: 4, wins: 2, winRate: 0.5, net: 350, pf: 1.5, rN: 2, rAvg: 0.5, lost: -700 }); expect(groupOf('k', 'K', [], true)).toMatchObject({ n: 0, winRate: null, perTrade: null, pf: null }); });
});

describe('calendar and columns', () => {
  const rows = [row(100, '2026-06-01T10:00'), row(-50, '2026-06-01T11:00'), row(200, '2026-06-05T10:00'), row(-70, '2026-06-08T10:00'), row(9, '2026-07-01T10:00')];
  it('a month as weeks from Monday, each with its own numbers', () => { const m = monthOf(rows, 2026, 6, true, Z); expect(m).toHaveLength(5); expect(m[0].cells.map(c => c.d)).toEqual([1, 2, 3, 4, 5, 6, 7]); expect(m[0].cells[0]).toMatchObject({ n: 2, net: 50, wins: 1 }); expect(m[0].sum).toMatchObject({ n: 3, net: 250 }); expect(m[1].sum).toMatchObject({ n: 1, net: -70 }); expect(m[2].sum).toBeNull(); expect(m[4].cells[2]).toMatchObject({ day: '2026-07-01', inMonth: false, n: 0 }); expect(monthOf(rows, 2026, 2, true, Z)[0].cells.filter(c => c.inMonth).map(c => c.d)).toEqual([1]); });
  it('days while they fit, then weeks, then months', () => { const d = byDay(rows, true, Z); expect(columns(d, 10)).toMatchObject({ by: 'day', list: [{ label: '1 Jun', net: 50 }, { label: '5 Jun' }, { label: '8 Jun' }, { label: '1 Jul' }] }); const w = columns(d, 3); expect(w.by).toBe('week'); expect(w.list.map(c => [c.label, c.net, c.n, c.from, c.to])).toEqual([['Week of 1 Jun', 250, 3, '2026-06-01', '2026-06-05'], ['Week of 8 Jun', -70, 1, '2026-06-08', '2026-06-08'], ['Week of 29 Jun', 9, 1, '2026-07-01', '2026-07-01']]); expect(columns(d, 2)).toMatchObject({ by: 'month', list: [{ label: 'Jun 2026', net: 180, n: 4 }, { label: 'Jul 2026' }] }); });
  it('of several years every day says its year (0.59.0)', () => { const r = [row(100, '2013-09-03T10:00'), row(-50, '2014-05-16T11:00'), ...[1, 2, 3, 4].map(i => row(-10 * i, `2020-03-1${i}T10:00`))], d = byDay(r, true, Z); expect(columns(d, 10).list.map(c => c.label).slice(0, 3)).toEqual(['3 Sep 2013', '16 May 2014', '11 Mar 2020']); expect(columns(d, 5).list.map(c => c.label)).toEqual(['Week of 2 Sep 2013', 'Week of 12 May 2014', 'Week of 9 Mar 2020']); expect(findings(r, true, Z, v => String(v), 9).find(x => x.id === 'streak')?.text).toContain('from 16 May 2014 to 14 Mar 2020'); });
});

describe('what is shown', () => {
  const rows = [row(1, '2026-06-01T10:00', { e: note({ entryCl: 'CL1', reviewedAt: 'x' }) }), row(2, '2026-06-05T10:00', { opt: 'PE', symbol: 'BANKNIFTY' }), row(3, '2026-07-05T10:00', { kind: 'forex', opt: undefined, symbol: 'EURUSD', dir: -1, from: 'Bar Replay' })], ids = (f: object) => sift(rows, { ...NO_FILTER, ...f }, Z).map(x => x.gross);
  it('every filter alone and together', () => { expect(ids({})).toEqual([1, 2, 3]); expect(ids({ setup: true })).toEqual([1]); expect(ids({ from: '2026-06-05' })).toEqual([2, 3]); expect(ids({ to: '2026-06-05' })).toEqual([1, 2]); expect(ids({ kind: 'forex' })).toEqual([3]); expect(ids({ symbol: 'BANKNIFTY' })).toEqual([2]); expect(ids({ side: 'PE' })).toEqual([2]); expect(ids({ side: 'short' })).toEqual([3]); expect(ids({ name: '-' })).toEqual([2, 3]); expect(ids({ name: 'CL1 · ST' })).toEqual([1]); expect(ids({ source: 'Bar Replay' })).toEqual([3]); expect(ids({ todo: true })).toEqual([2, 3]); expect(ids({ side: 'long', from: '2026-06-02' })).toEqual([2]); });
  it('the first day of a span', () => { const now = ist('2026-06-04T12:00'); expect([spanFrom('all', now, Z), spanFrom('week', now, Z), spanFrom('month', now, Z), spanFrom('30', now, Z), spanFrom('year', now, Z)]).toEqual([null, '2026-06-01', '2026-06-01', '2026-05-06', '2026-01-01']); expect(dayOf(ist('2026-06-04T00:10'), Z)).toBe('2026-06-04'); });
});

describe('what stands out', () => {
  const money = (v: number) => (v < 0 ? '−₹' : '₹') + Math.abs(Math.round(v));
  it('says nothing about a handful of trades, and only what the trades show', () => {
    expect(findings([row(1, '2026-06-01T10:00')], true, Z, money)).toEqual([]);
    const rows = [...[500, 700, 400].map((v, i) => row(v, `2026-06-0${i + 1}T10:00`, { e: note({ entryCl: 'CL2' }) })), ...[-300, -200, -900, -100].map((v, i) => row(v, `2026-06-0${i + 1}T14:00`)), row(-250, '2026-06-05T14:00', { e: note({ rulesFollowed: false }) })], f = findings(rows, true, Z, money, 9), of = (id: string) => f.find(x => x.id === id)?.text;
    expect(of('setup')).toBe('3 setup trades made ₹1600. The other 5 lost ₹1750.'); expect(of('rules')).toBe('1 trade broke your rules. Together it lost ₹250.'); expect(of('time')).toBe('Entries from 13:15 to 13:45 lost ₹1750 in 5 trades.'); expect(findings(rows, true, Z, money).length).toBeLessThanOrEqual(5);
  });
  it('sees losses in a row beyond his limit of 3, and trades right after a loss', () => {
    const rows = Array.from({ length: 6 }, (_, i) => row(i === 5 ? 100 : -100, `2026-06-01T1${i}:00`, { at0: ist(`2026-06-01T1${i}:00`) - 50 * 60_000 })), f = findings(rows, true, Z, money, 9); expect(f.find(x => x.id === 'streak')?.text).toBe('5 losses in a row on 1 Jun. Your limit is 3.'); expect(f.find(x => x.id === 'soon')?.text).toBe('5 trades were opened within 15 minutes after a loss. 1 won; together they lost ₹300.');
  });
});
