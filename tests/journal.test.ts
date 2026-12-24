import { describe, it, expect } from 'vitest';
import type { ClosedTrade } from '../src/core/data/SimSource';
import { SimSource } from '../src/core/data/SimSource';
import { JOURNAL_ENTRY, journalPrefix, niftyPts, rMultiple, verdict, worldKey, type JournalEntryV1 } from '../src/core/journal';
import { rowOfSim, rowsCsv } from '../src/core/book';
import { summary } from '../src/core/bookStats';
import { MemoryStore } from '../src/core/storage/Store';
import { SyncStore } from '../src/core/storage/SyncStore';
import { loadDoc, saveDoc } from '../src/core/storage/docs';

let nextId = 1;
function trade(p: Partial<ClosedTrade>): ClosedTrade {
  return { id: nextId++, name: 'NIFTY 01 Dec 24100 CE', inst: { type: 'CE', K: 24100, exp: 1 }, dir: 1, qty: 65, lots: 1, entry: 100, exit: 110, pts: 10, gross: 650,
    charges: 50, openedAt: '30 Nov 09:30', closedAt: '30 Nov 10:00', entryWhy: 'Ticket', exitWhy: 'Manual exit', spotIn: 24000, spotOut: 24040, ...p };
}
const entry = (p: Partial<JournalEntryV1>): JournalEntryV1 => ({ ...JOURNAL_ENTRY.defaults(), ...p }), journalPath = (wk: string, id: number) => journalPrefix(wk) + id;
const Z = 'Asia/Kolkata', at = Date.UTC(2026, 10, 30, 4), rowsOf = (ts: ClosedTrade[], es: Record<number, JournalEntryV1> = {}) => ts.map(t => rowOfSim({ ...t, at0: at + t.id * 60_000, at1: at + t.id * 60_000 + 30_000 }, { book: 'sim', key: 's' + t.id, note: '', from: 'NIFTY SIM', market: 'nifty', e: es[t.id] }));

describe('journal numbers', () => {
  it('win rate, net, averages, profit factor and charges', () => {
    const ts = rowsOf([trade({ gross: 1000, charges: 60 }), trade({ gross: 650, charges: 50 }), trade({ gross: -300, charges: 40 })]), s = summary(ts, true, Z);
    expect([s.n, s.wins, s.losses]).toEqual([3, 2, 1]); expect(s.winRate).toBeCloseTo(2 / 3, 10); expect(s.net).toBe(-340 + 600 + 940); expect(s.avgWin).toBe(770); expect(s.avgLoss).toBe(-340);
    expect(s.pf).toBeCloseTo(1540 / 340, 10); expect(s.fees).toBe(150); expect(summary(ts, false, Z).net).toBe(1350);
  });
  it('losing streaks are counted in time order (the user allows at most 3)', () => {
    const s = summary(rowsOf([650, -100, -100, -100, -100, 200, -50].map(g => trade({ gross: g, charges: 0 }))).reverse(), true, Z); expect([s.lossStreak, s.nowLoss]).toEqual([4, 1]);
  });
  it('a trade that only covers its charges counts as a loss after charges', () => { const s = summary(rowsOf([trade({ gross: 30, charges: 45 })]), true, Z); expect([s.wins, s.losses]).toEqual([0, 1]); });
  it('NIFTY points follow the trade direction, and R = NIFTY points ÷ planned SL', () => {
    expect(niftyPts(trade({ spotIn: 24000, spotOut: 24040 }))).toBe(40);                               // long CE, NIFTY up
    expect(niftyPts(trade({ name: 'NIFTY 01 Dec 24000 PE', inst: { type: 'PE' }, spotIn: 24000, spotOut: 24040 }))).toBe(-40);   // long PE
    expect(niftyPts(trade({ name: 'NIFTY 01 Dec 24000 PE', inst: { type: 'PE' }, dir: -1, spotIn: 24000, spotOut: 24040 }))).toBe(40); // short PE
    expect(niftyPts(trade({ spotIn: null, spotOut: null }))).toBeNull();
    const t = trade({ spotIn: 24000, spotOut: 24040 });
    expect(rMultiple(t, entry({ plannedSlPts: 20 }))).toBe(2);
    expect(rMultiple(t, entry({ plannedSlPts: null }))).toBeNull();
    const s = summary(rowsOf([t, trade({ spotIn: 24000, spotOut: 23990 })], { [t.id]: entry({ plannedSlPts: 20 }) }), true, Z);
    expect([s.rN, s.rSum, s.rAvg]).toEqual([1, 2, 2]);
  });
  it("the user's Win rule labels each trade", () => {
    expect(verdict(500, true)).toBe('Valid win');
    expect(verdict(-500, true)).toBe('Valid but unsuccessful');
    expect(verdict(500, false)).toBe('Profitable, but the rule change is not validated');
    expect(verdict(-500, false)).toBe('Rule violation');
    expect(verdict(500, null)).toBe('');
  });
  it('CSV: one row per trade, oldest first, commas and quotes kept safe', () => {
    const a = trade({ gross: 650, fees: [40, 12, 5.75, 0.02, 0.24, 8.24] as ClosedTrade['fees'] }), b = trade({ gross: -200 }), read = (l: string) => { const out: string[] = []; for (const m of l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)) out.push(m[1].startsWith('"') ? m[1].slice(1, -1).replace(/""/g, '"') : m[1]); return out; };
    const csv = rowsCsv(rowsOf([b, a], { [a.id]: entry({ rulesFollowed: true, notes: 'Waited for "ST + Re", then entered', psychology: ['Hesitation', 'Early entry'], plannedSlPts: 20 }) }), true, Z), lines = csv.trim().split('\r\n'), head = read(lines[0].replace('\uFEFF', '')), row = read(lines[1]), of = (n: string) => row[head.indexOf(n)];
    expect(lines).toHaveLength(3); expect(head).toContain('Net Rs (after charges)'); expect(lines[1]).toContain('"Waited for ""ST + Re"", then entered"');
    expect([of('Name'), of('Index at entry'), of('Index at exit'), of('Index points'), of('R'), of('Rules followed'), of('Verdict'), of('Psychology'), of('Notes')]).toEqual([a.name, '24000', '24040', '40', '2', 'Yes', 'Valid win', 'Hesitation; Early entry', 'Waited for "ST + Re", then entered']);
    expect([of('Brokerage Rs'), of('STT Rs'), of('GST Rs')]).toEqual(['40', '12', '8.24']);       // each part of the charges, as before
    expect(head).not.toContain('Money'); expect(rowsCsv(rowsOf([b]), false, Z)).toContain('Net Rs (before charges)');
  });
  it('CSV: words that begin like a formula stay words', () => { const a = trade({}); expect(rowsCsv(rowsOf([a], { [a.id]: entry({ notes: '=HYPERLINK("x")' }) }), true, Z)).toContain(`"'=HYPERLINK(""x"")"`); });
});

describe('journal storage', () => {
  it('each world has its own reviews; one row per trade', () => {
    const wk = worldKey(20261220, '2026-12-20T11:14:37.152Z');
    expect(wk).toBe('20261220-20261220111437');
    expect(journalPath(wk, 7)).toBe('journal/paper/20261220-20261220111437/7');
    expect(journalPath(wk, 7).startsWith(journalPrefix(wk))).toBe(true);
  });
  it('reviews written on two devices for different trades both survive', async () => {
    const drive = new MemoryStore();
    const remote = Object.assign(drive, { load: async () => undefined });
    const pc = new SyncStore(new MemoryStore(), remote), phone = new SyncStore(new MemoryStore(), remote);
    const wk = 'w1';
    await saveDoc(pc, JOURNAL_ENTRY, journalPath(wk, 1), entry({ tradeId: 1, learning: 'PC note' }));
    await saveDoc(phone, JOURNAL_ENTRY, journalPath(wk, 2), entry({ tradeId: 2, learning: 'Phone note' }));
    await pc.flush(); await phone.flush();
    const laptop = new SyncStore(new MemoryStore(), remote);
    const paths = await laptop.list(journalPrefix(wk));
    expect(paths).toEqual([journalPath(wk, 1), journalPath(wk, 2)]);
    expect((await loadDoc(laptop, JOURNAL_ENTRY, paths[0])).data.learning).toBe('PC note');
    expect((await loadDoc(laptop, JOURNAL_ENTRY, paths[1])).data.learning).toBe('Phone note');
  });
});

describe('paper account → journal', () => {
  it('closed trades carry the NIFTY level at entry and exit', () => {
    const s = new SimSource(20261220, () => 0);
    s.advance(60);
    const inst = { type: 'CE' as const, strike: s.getOptionChain(0).atm, expiry: s.expiryList()[0].d };
    const spotIn = s.tick().spot;
    s.placeOrder({ instrument: inst, side: 1, lots: 1, type: 'MKT' });
    s.advance(120);
    const spotOut = s.tick().spot;
    s.exitPosition(s.positionsDetailed()[0].key);
    const [c] = s.closedTrades();
    expect(c.spotIn).toBe(spotIn);
    expect(c.spotOut).toBe(spotOut);
    expect(niftyPts(c)).toBeCloseTo(spotOut - spotIn, 2);
  });
});

describe('number display', () => {
  it('signs: no "+-0.00"', async () => {
    const { sgn } = await import('../src/app/format');
    expect(sgn(-0.001)).toBe('0.00');
    expect(sgn(-0)).toBe('0.00');
    expect(sgn(2.5)).toBe('+2.50');
    expect(sgn(-1234.5)).toBe('−1,234.50');
    expect(niftyPts(trade({ spotIn: 24109, spotOut: 24109.001 }))).toBe(0);
    expect(Object.is(niftyPts(trade({ name: 'NIFTY 01 Dec 24000 PE', inst: { type: 'PE' }, spotIn: 24109, spotOut: 24109 })), -0)).toBe(false);
  });
});
