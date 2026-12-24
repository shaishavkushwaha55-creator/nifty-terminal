// Taking a file out of the Journal again (0.55.0), and portfolios: what a file brought, what another file still holds, and what was moved or typed over since.
import { describe, expect, it } from 'vitest';
import { compare, fillsOf, readFile } from '../src/core/tradebook';
import { fileOf, mergeFile, refsIn, tradesOf, unlisted, withoutFile, type TradeFile } from '../src/core/tradeFiles';
import { MAIN, freeName, inAccount, movedTo, pfOf, portfoliosOf, setupWith } from '../src/core/portfolio';
import { BOOK_SETUP, type RealTrade } from '../src/core/book';

const HEAD = 'symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time,expiry_date';
interface F { sym: string; day: string; time: string; side: 'buy' | 'sell'; q: number; px: number; id: number }
const csv = (l: F[]) => [HEAD, ...l.map(f => `${f.sym},,${f.day},NSE,FO,,${f.side},false,${f.q},${f.px},${f.id},o${f.id},${f.day}T${f.time},`)].join('\n');
/** The Journal as a list of trades with its files: what the window does. */
class Book {
  trades: RealTrade[] = []; files: TradeFile[] = []; n = 1000;
  read(text: string, name = 'f' + this.n, pf = MAIN) {
    const have = this.trades.filter(t => inAccount(t, pf)), r = readFile(text, { zone: 'Asia/Kolkata', usd: 90, have, now: ++this.n, pf }), d = compare(r, have); this.put([...d.add, ...d.change], d.drop.map(t => t.id)); const f = fileOf(this.n, name, pf, r); this.files.push(f); return { r, d, f };
  }
  put(list: RealTrade[], gone: number[] = []) { const out = new Set([...gone, ...list.map(t => t.id)]); this.trades = [...this.trades.filter(t => !out.has(t.id)), ...list].sort((a, b) => a.at0 - b.at0 || a.id - b.id); }
  remove(f: TradeFile) { this.files = this.files.filter(x => x !== f); const x = withoutFile(f, this.files, this.trades, ++this.n); this.put(x.put, x.drop); return x; }
  /** what matters of its trades, whenever they were saved */ get said() { return this.trades.map(({ saved: _, ...t }) => ({ ...t, fees: Math.round(t.fees * 100) / 100 })); }
}
const S = 'NIFTY2660423450PE', one: F[] = [{ sym: S, day: '2026-06-04', time: '09:32:15', side: 'buy', q: 130, px: 180.8, id: 101 }, { sym: S, day: '2026-06-04', time: '13:15:00', side: 'sell', q: 130, px: 229.3, id: 188 }];

describe('a file is taken out again', () => {
  it('its trades go; the others stay the very same', () => {
    const b = new Book(); b.read(csv(one), 'june.csv'); const mine: RealTrade = { ...b.trades[0], id: 1_798_100_000_000_123, code: undefined, fills: undefined, saved: 5 }; b.put([mine]); const { f } = b.read(csv([{ ...one[0], sym: 'INFY', id: 1 }, { ...one[1], sym: 'INFY', id: 2 }]), 'infy.csv');
    expect(b.trades).toHaveLength(3); expect(tradesOf(f, b.trades).map(t => t.symbol)).toEqual(['INFY']); const nifty = b.trades.find(t => t.code === S); expect(b.remove(f).drop).toHaveLength(1); expect(b.trades.map(t => t.symbol)).toEqual(['NIFTY', 'NIFTY']); expect(b.trades).toContain(nifty); expect(b.trades).toContain(mine);
    b.remove(b.files[0]); expect(b.trades).toEqual([mine]);
  });
  it('a trade that stands in two files stays until both are gone', () => {
    const b = new Book(), a = b.read(csv(one)).f, c = b.read(csv(one)).f; expect(b.trades).toHaveLength(1); expect(b.remove(a)).toEqual({ put: [], drop: [] }); expect(b.trades).toHaveLength(1); b.remove(c); expect(b.trades).toEqual([]);
  });
  it('a position whose exit came with the file is open again, and keeps what was written about it', () => {
    const b = new Book(); b.read(csv([one[0]])); expect(b.trades[0].exit).toBeNull(); const c = b.read(csv([one[1]])).f; expect(b.trades).toHaveLength(1); expect(b.trades[0].exit).toBe(229.3); b.put([{ ...b.trades[0], sl: 160, u0: 23500 }]);
    b.remove(c); expect(b.trades).toHaveLength(1); expect(b.trades[0]).toMatchObject({ exit: null, qty: 130, sl: 160, u0: 23500 });
  });
  it('whole trades from another journal, also when their numbers were changed by hand', () => {
    const T = 'symbol,side,qty,entry price,exit price,entry time,exit time\nINFY,long,10,1500,1510,2026-06-04 10:00,2026-06-04 11:00\nTCS,long,5,3500,3450,2026-06-04 10:00,2026-06-04 11:00', b = new Book(), a = b.read(T).f; b.put([{ ...b.trades[0], exit: 1520 }]); expect(tradesOf(a, b.trades)).toHaveLength(2); b.remove(a); expect(b.trades).toEqual([]);
  });
  it('whatever files are read in whatever order: without one of them everything is as the others alone make it', () => {
    let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648), syms = ['NIFTY2660423450PE', 'NIFTY26JUN24000CE', 'INFY'];
    for (let round = 0; round < 60; round++) {
      const all: F[] = Array.from({ length: 24 }, (_, i) => ({ sym: syms[Math.floor(rnd() * 3)], day: `2026-06-${String(1 + Math.floor(i / 4)).padStart(2, '0')}`, time: `1${i % 4}:0${Math.floor(rnd() * 10)}:00`, side: rnd() < 0.5 ? 'buy' : 'sell', q: 65 * (1 + Math.floor(rnd() * 3)), px: Math.round(rnd() * 20000) / 100, id: 100 + i }));
      const files = Array.from({ length: 4 }, () => all.filter(() => rnd() < 0.5)).filter(l => l.length), b = new Book(), recs = files.map(l => b.read(csv(l)).f), k = Math.floor(rnd() * files.length), c = new Book();
      b.remove(recs[k]); files.forEach((l, i) => { if (i !== k) c.read(csv(l)); }); expect(b.said).toEqual(c.said);
      while (b.files.length) b.remove(b.files[Math.floor(rnd() * b.files.length)]); expect(b.trades).toEqual([]);
    }
  });
});

describe('numbers that were typed over', () => {
  it('the next file with the same trade leaves them alone; a file that closes the position has the last word', () => {
    const b = new Book(); b.read(csv(one)); const t = b.trades[0], typed: RealTrade = { ...t, entry: 181, fills: undefined, read: t.fills }; b.put([typed]); const { d } = b.read(csv(one)); expect(d).toMatchObject({ add: [], change: [], same: 1, drop: [] }); expect(b.trades).toEqual([typed]);
    const o = new Book(); o.read(csv([one[0]])); const open = o.trades[0]; o.put([{ ...open, exit: 230, at1: open.at0 + 1, fills: undefined, read: open.fills, tp: 240 }]);      // he wrote the exit himself in the evening
    o.read(csv([one[1]])); expect(o.trades).toHaveLength(1); expect(o.trades[0]).toMatchObject({ entry: 180.8, exit: 229.3, tp: 240 }); expect(o.trades[0].read).toBeUndefined();
  });
  it('0.54.0 kept no fills of such a trade: it is known by its number', () => { const b = new Book(); b.read(csv(one)); const typed: RealTrade = { ...b.trades[0], entry: 181, fills: undefined }; b.put([typed]); b.read(csv(one)); expect(b.trades).toEqual([typed]); });
});

describe('files that were read before the list of files was kept', () => {
  const now = 1_798_200_000_000, at = (l: RealTrade[], saved: number) => l.map(t => ({ ...t, saved }));
  it('everything that came at one moment is one reading; what was written by hand is none', () => {
    const b = new Book(); b.read(csv(one)); const a = at(b.trades, 50), c = new Book(); c.read(csv([{ ...one[0], sym: 'INFY', id: 1 }, { ...one[1], sym: 'INFY', id: 2 }, { ...one[0], sym: 'TCS', id: 3 }])); const d = at(c.trades, 90), hand: RealTrade = { ...a[0], id: 1_798_100_000_000_005, code: undefined, fills: undefined, saved: 70 };
    const l = unlisted([...a, hand, ...d], [], now); expect(l.map(f => [f.id, f.name, tradesOf(f, [...a, hand, ...d]).length])).toEqual([[50, '', 1], [90, '', 2]]); expect(unlisted([...a, hand, ...d], l, now)).toEqual([]);
    expect(withoutFile(l[1], [l[0]], [...a, hand, ...d], 1).drop.sort()).toEqual(d.map(t => t.id).sort());
  });
  it('a trade that was changed after the only reading belongs to it, with or without its fills', () => {
    const b = new Book(); b.read(csv([...one, { ...one[0], sym: 'INFY', id: 1 }, { ...one[1], sym: 'INFY', id: 2 }, { ...one[0], sym: 'TCS', id: 3 }, { ...one[1], sym: 'TCS', id: 4 }])); const [x, y, z] = b.trades, l = [{ ...x, saved: 50 }, { ...y, saved: 60 }, { ...z, saved: 70, fills: undefined, entry: 5 }], f = unlisted(l, [], now); expect(f).toHaveLength(1); expect(withoutFile(f[0], [], l, 1)).toEqual({ put: [], drop: expect.arrayContaining(l.map(t => t.id)) });
  });
  it('two devices that keep the same file agree on its name and hold all of it', () => { const b = new Book(), { f } = b.read(csv(one), 'june.csv'), g = { ...f, name: '', fills: { INFY: { 20260604: '9' } } }, m = mergeFile(g, f); expect(m.name).toBe('june.csv'); expect([...refsIn(m, S)]).toEqual(['20260604-101', '20260604-188']); expect([...refsIn(m, 'INFY')]).toEqual(['20260604-9']); });
});

describe('portfolios', () => {
  it('two accounts with the same contract never mix', () => {
    const b = new Book(); b.read(csv([one[0]]), 'a', 'zerodha'); b.read(csv([{ ...one[1], id: 900 }]), 'b', 'upstox'); expect(b.trades.map(t => [t.pf, t.dir, t.exit])).toEqual([['zerodha', 1, null], ['upstox', -1, null]]); b.read(csv([one[1]]), 'c', 'zerodha'); expect(b.trades.map(t => [t.pf, t.exit])).toEqual([['zerodha', 229.3], ['upstox', null]]);
  });
  it('a position that was moved still gets its exit from the next file of its account, and stays where it was moved to', () => {
    const b = new Book(); b.read(csv([one[0]])); b.put([movedTo(b.trades[0], 'swing')]); expect(b.trades[0]).toMatchObject({ pf: 'swing', into: MAIN }); b.read(csv([one[1]])); expect(b.trades).toHaveLength(1); expect(b.trades[0]).toMatchObject({ pf: 'swing', into: MAIN, exit: 229.3 });
    const back = movedTo(b.trades[0], MAIN); expect('pf' in back || 'into' in back).toBe(false); expect(movedTo(movedTo(b.trades[0], 'x'), 'swing')).toEqual(b.trades[0]);
  });
  it('all trades were moved to a portfolio of their own: the next file is read into that one', () => { const b = new Book(); b.read(csv([one[0]])); b.put(b.trades.map(t => movedTo(t, 'zerodha'))); b.read(csv(one), 'x', 'zerodha'); expect(b.trades).toHaveLength(1); expect(b.trades[0]).toMatchObject({ pf: 'zerodha', exit: 229.3 }); });
  it('the first one is always there and has the capital that 0.54.0 knew', () => {
    const s = { ...BOOK_SETUP.defaults(), capital: 300000 }; expect(portfoliosOf(s)).toEqual([{ id: MAIN, name: 'Main', capital: 300000 }]); const l = [{ id: MAIN, name: 'Zerodha', capital: 250000 }, { id: 'p2', name: 'Forex', capital: 5000, cur: '$' }], t = { ...s, ...setupWith(l) }; expect(t.capital).toBe(250000); expect(portfoliosOf(t)).toEqual(l);
    expect(freeName('zerodha', l)).toBe('zerodha 2'); expect(freeName('Zerodha', l, MAIN)).toBe('Zerodha'); expect(freeName('  ', l)).toBe('Portfolio');
  });
  it('a trade names its portfolio only when it is not the first', () => { const b = new Book(); b.read(csv(one), 'a', MAIN); expect('pf' in b.trades[0]).toBe(false); expect(pfOf(b.trades[0])).toBe(MAIN); expect(fillsOf(b.trades[0])).toHaveLength(2); });
});
