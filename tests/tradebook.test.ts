// Reading trades from files (0.54.0): Zerodha's tradebook, lists with one trade a line, MetaTrader; and the fills of an account as trades.
import { describe, expect, it } from 'vitest';
import { compare, hash53, ordersOf, orderOf, readFile, readMoment, readNumber, readTable, roundTrips, whatIs } from '../src/core/tradebook';
import type { Fill, RealTrade } from '../src/core/book';
import { closedQty, isOpen, realGross } from '../src/core/book';

const O = { zone: 'Asia/Kolkata', usd: 90, have: [] as RealTrade[], now: 1 }, ist = (s: string) => Date.parse(s + '+05:30');
/** The header that Zerodha Console writes since 2023. */
const HEAD = 'symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time,expiry_date';
const line = (sym: string, day: string, side: string, q: number, px: number, id: string, order: string, time: string, exp = '') => `${sym},,${day},NSE,FO,,${side},false,${q.toFixed(6)},${px.toFixed(6)},${id},${order},${day}T${time},${exp}`;

describe('tables, numbers and dates as people write them', () => {
  it('reads commas, quotes, semicolons and tabs', () => {
    expect(readTable('\uFEFFa,b\r\n"x, y","say ""hi"""\n\n1,2')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['1', '2']]);
    expect(readTable('a;b\n1,5;2')).toEqual([['a', 'b'], ['1,5', '2']]); expect(readTable('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('reads numbers with lakhs, signs, brackets and a decimal comma', () => {
    expect(['1,25,000.50', '₹1,200', '(450.00)', '−12.5', '-$1,234.50', '1,0850', '12,5', '1,250', '', 'n/a'].map(readNumber)).toEqual([125000.5, 1200, -450, -12.5, -1234.5, 1.085, 12.5, 1250, NaN, NaN]);
  });
  it('reads dates in every usual form, in the zone of the file', () => {
    const at = (s: string, o?: 'dm' | 'md') => readMoment(s, 'Asia/Kolkata', o)?.at;
    expect(at('2026-06-04T13:15:07')).toBe(ist('2026-06-04T13:15:07')); expect(at('2026-06-04 13:15:00')).toBe(ist('2026-06-04T13:15:00')); expect(at('04-06-2026 13:15')).toBe(ist('2026-06-04T13:15:00')); expect(at('06/04/2026 01:15 PM', 'md')).toBe(ist('2026-06-04T13:15:00'));
    expect(at('2026.06.04 13:15')).toBe(ist('2026-06-04T13:15:00')); expect(at('4 Jun 2026, 13:15')).toBe(ist('2026-06-04T13:15:00')); expect(at('Jun 4, 2026 1:15 pm')).toBe(ist('2026-06-04T13:15:00')); expect(at('2026-06-04T07:45:00Z')).toBe(ist('2026-06-04T13:15:00')); expect(at('2026-06-04T13:15:00+0530')).toBe(ist('2026-06-04T13:15:00'));
    expect(readMoment('2026-06-04', 'Asia/Kolkata')).toEqual({ at: ist('2026-06-04T00:00:00'), time: false }); expect(readMoment('31-02-2026', 'Asia/Kolkata')).toBeNull(); expect(readMoment('soon', 'Asia/Kolkata')).toBeNull();
    expect(orderOf(['04/06/2026', '25/06/2026'])).toBe('dm'); expect(orderOf(['04/06/2026', '06/25/2026'])).toBe('md'); expect(orderOf(['04/06/2026'])).toBe('dm');
  });
});

describe('names of what was traded', () => {
  it('reads weekly and monthly options, futures, shares', () => {
    expect(whatIs('NIFTY2660423450PE')).toEqual({ kind: 'option', symbol: 'NIFTY', cur: '₹', opt: { type: 'PE', strike: 23450 }, expiry: '2026-06-04' });
    expect(whatIs('BANKNIFTY26O0652000CE')).toMatchObject({ symbol: 'BANKNIFTY', opt: { type: 'CE', strike: 52000 }, expiry: '2026-10-06' });
    expect(whatIs('NIFTY26JUN23450PE')).toEqual({ kind: 'option', symbol: 'NIFTY', cur: '₹', opt: { type: 'PE', strike: 23450 } }); expect(whatIs('ITC26JUN432.5CE').opt).toEqual({ type: 'CE', strike: 432.5 });
    expect(whatIs('NIFTYNXT5026JUN70000CE')).toMatchObject({ symbol: 'NIFTYNXT50', opt: { strike: 70000 } }); expect(whatIs('M&M26JUN3000PE').symbol).toBe('M&M'); expect(whatIs('BAJAJ-AUTO26JUNFUT')).toEqual({ kind: 'future', symbol: 'BAJAJ-AUTO', cur: '₹' });
    expect(whatIs('NIFTY 23450 PE')).toMatchObject({ kind: 'option', symbol: 'NIFTY', opt: { type: 'PE', strike: 23450 } }); expect(whatIs('NIFTY24100PE')).toMatchObject({ kind: 'option', symbol: 'NIFTY', opt: { type: 'PE', strike: 24100 } }); expect(whatIs('RELIANCE')).toEqual({ kind: 'stock', symbol: 'RELIANCE', cur: '₹' });
  });
  it('reads forex, metals, coins, indices, commodities and US shares', () => {
    expect(whatIs('EURUSD.m')).toMatchObject({ kind: 'forex', symbol: 'EURUSD', unit: 100_000, cur: '$' }); expect(whatIs('OANDA:GBP_USD')).toMatchObject({ kind: 'forex' }); expect(whatIs('EUR/JPY')).toMatchObject({ kind: 'forex', cur: '¥' }); expect(whatIs('XAUUSD')).toMatchObject({ kind: 'commodity', unit: 100, cur: '$' });
    expect(whatIs('BTCUSDT')).toMatchObject({ kind: 'crypto', cur: '$' }); expect(whatIs('NAS100')).toMatchObject({ kind: 'other', symbol: 'NAS100', cur: '$' }); expect(whatIs('US30.cash')).toMatchObject({ kind: 'other', symbol: 'US30' }); expect(whatIs('CRUDEOIL26JULFUT')).toMatchObject({ kind: 'commodity', symbol: 'CRUDEOIL', unit: 100, cur: '₹' });
    expect(whatIs('NASDAQ:AAPL')).toEqual({ kind: 'stock', symbol: 'AAPL', cur: '$' }); expect(whatIs('AAPL260619C00150000')).toMatchObject({ kind: 'option', symbol: 'AAPL', opt: { type: 'CE', strike: 150 }, expiry: '2026-06-19', unit: 100, cur: '$' });
  });
});

describe('fills become trades, from flat to flat', () => {
  const f = (id: string, side: 1 | -1, q: number, p: number, at: number, o = id): Fill => [id, side, q, p, at, o];
  it('several entries and exits are one trade with average prices', () => {
    const [t, ...more] = roundTrips([f('a', 1, 65, 100, 1), f('b', 1, 65, 110, 2), f('c', -1, 65, 120, 3), f('d', -1, 65, 130, 4)]);
    expect(more).toEqual([]); expect(t).toMatchObject({ dir: 1, qty: 130, left: 0, entry: 105, exit: 125, at0: 1, at1: 4 });
  });
  it('a sale that turns the position around ends one trade and begins the next', () => {
    const l = roundTrips([f('a', 1, 65, 100, 1), f('b', -1, 130, 90, 2), f('c', 1, 65, 80, 3)]); expect(l.map(t => [t.dir, t.qty, t.entry, t.exit])).toEqual([[1, 65, 100, 90], [-1, 65, 90, 80]]);
  });
  it('a part that is still open stays with its trade and only what was closed counts', () => {
    const [t] = roundTrips([f('a', 1, 100, 10, 1), f('b', -1, 40, 15, 2)]); expect(t).toMatchObject({ qty: 100, left: 60, exit: 15, at1: 2 }); expect(realGross(t)).toBe(200); expect(isOpen(t)).toBe(true); expect(closedQty(t)).toBe(40);
    expect(roundTrips([f('a', 1, 100, 10, 1)])[0]).toMatchObject({ left: 100, exit: null, at1: null });
  });
  it('orders are counted once however many fills they took', () => { expect(ordersOf({ dir: 1, fills: [f('a', 1, 1, 1, 1, 'x'), f('b', 1, 1, 1, 1, 'x'), f('c', -1, 1, 1, 2, 'y'), f('d', -1, 1, 1, 2, 'z')] })).toEqual([1, 2]); });
});

describe('the tradebook of Zerodha Console', () => {
  const S = 'NIFTY2660423450PE', A = [HEAD, line(S, '2026-06-04', 'buy', 130, 180.8, '101', 'o1', '09:32:15', '2026-06-04'), line(S, '2026-06-04', 'buy', 65, 180.8, '102', 'o1', '09:32:15', '2026-06-04'), line(S, '2026-06-04', 'sell', 195, 229.3, '188', 'o2', '13:15:00', '2026-06-04')].join('\n');
  it('gives one trade with its times, prices, lots and charges', () => {
    const r = readFile(A, O); expect(r).toMatchObject({ form: 'fills', problems: [], lines: 3 }); expect(r.trades).toHaveLength(1); const [t] = r.trades;
    expect(t).toMatchObject({ kind: 'option', symbol: 'NIFTY', opt: { type: 'PE', strike: 23450 }, expiry: '2026-06-04', dir: 1, qty: 195, lot: 65, entry: 180.8, exit: 229.3, at0: ist('2026-06-04T09:32:15'), at1: ist('2026-06-04T13:15:00'), cur: '₹', rate: 1, code: S }); expect(realGross(t)).toBeCloseTo(9457.5, 6);
    // by hand: 2 orders ₹40 · STT 0.15% of 44713.5 = 67 · exchange 0.03553% of 79969.5 = 28.41 · SEBI 0.08 · stamp 0.003% of 35256 = 1.06 · GST 18% of 68.49 = 12.33
    expect(t.fees).toBeCloseTo(40 + 67 + 28.41 + 0.08 + 1.06 + 12.33, 1); expect(Number.isSafeInteger(t.id)).toBe(true);
  });
  it('the same file twice adds nothing', () => { const have = readFile(A, O).trades, again = readFile(A, { ...O, have, now: 2 }); expect(again.trades[0]).toBe(have[0]); expect(compare(again, have)).toEqual({ add: [], change: [], same: 1, drop: [] }); });
  it('a position that is closed in the next file goes on, and keeps what was written about it', () => {
    const one = [HEAD, line('NIFTY26JUN24000CE', '2026-06-10', 'buy', 130, 200, '7', 'p', '10:00:00', '2026-06-30')].join('\n'), two = [HEAD, line('NIFTY26JUN24000CE', '2026-06-11', 'sell', 130, 260, '3', 'q', '11:00:00', '2026-06-30')].join('\n');
    const a = readFile(one, O).trades; expect(a).toHaveLength(1); expect(a[0]).toMatchObject({ exit: null, qty: 130 }); a[0].sl = 170; a[0].u0 = 23950;
    const b = readFile(two, { ...O, have: a, now: 5 }), d = compare(b, a); expect(d.add).toEqual([]); expect(d.change).toHaveLength(1); expect(d.change[0]).toMatchObject({ id: a[0].id, entry: 200, exit: 260, sl: 170, u0: 23950, saved: 5 });
  });
  it('files in the wrong order come to the same trades', () => {
    const buy = [HEAD, line('INFY', '2026-05-04', 'buy', 100, 1500, '1', 'a', '10:00:00')].join('\n'), sell = [HEAD, line('INFY', '2026-06-04', 'sell', 100, 1600, '2', 'b', '10:00:00')].join('\n');
    const first = readFile(sell, O).trades; expect(first[0].dir).toBe(-1); const r = readFile(buy, { ...O, have: first, now: 3 }), d = compare(r, first); expect(r.trades).toHaveLength(1); expect(r.trades[0]).toMatchObject({ kind: 'stock', dir: 1, entry: 1500, exit: 1600 }); expect(d.add).toHaveLength(1); expect(d.drop.map(t => t.id)).toEqual([first[0].id]);
    expect(r.trades[0].id).toBe(readFile(buy + '\n' + sell.split('\n')[1], O).trades[0].id);
  });
  it('the numbers of fills begin anew every day: the same number on another day is another fill', () => { const r = readFile([HEAD, line('INFY', '2026-05-04', 'buy', 10, 1500, '9', 'a', '10:00:00'), line('INFY', '2026-05-05', 'sell', 10, 1510, '9', 'b', '10:00:00')].join('\n'), O); expect(r.trades).toHaveLength(1); expect(r.trades[0].exit).toBe(1510); });
  it('reads the older header with tradingsymbol', () => {
    const r = readFile('trade_date,tradingsymbol,exchange,segment,trade_type,quantity,price,order_id,trade_id,order_execution_time\n2023-06-26,NIFTY23JUN18700CE,NFO,NFO-OPT,buy,50,60,o1,1,2023-06-26 09:32:15\n2023-06-27,NIFTY23JUN18700CE,NFO,NFO-OPT,sell,50,80,o2,1,2023-06-27 10:00:00', O); expect(r.trades[0]).toMatchObject({ symbol: 'NIFTY', qty: 50, entry: 60, exit: 80 }); expect(r.trades[0].lot).toBeUndefined();
    expect(r.trades[0].fees).toBeCloseTo(40 + Math.round(4000 * 0.000625) + 7000 * 0.0003553 + 0.007 + 0.09 + (40 + 7000 * 0.0003553 + 0.007) * 0.18, 1);      // STT of June 2023
  });
  it('says which lines it could not read', () => { const r = readFile([HEAD, line('INFY', '2026-05-04', 'buy', 10, 1500, '9', 'a', '10:00:00'), 'INFY,,2026-05-04,NSE,EQ,,gift,false,10,1500,10,b,2026-05-04T11:00:00,', 'INFY,,soon,NSE,EQ,,sell,false,10,1500,11,b,soon,'].join('\n'), O); expect(r.problems).toEqual([{ line: 3, why: 'neither buy nor sell' }, { line: 4, why: 'the date could not be read' }]); });
});

describe('lists with one trade in each line', () => {
  it('reads the columns of another journal by their names', () => {
    const r = readFile('Symbol,Portfolio Name,Side,Session,Start Date,End Date,Quantity,PNL,R Multiple,Average Entry,Average Exit,Total Fees,Strategy,Notes\nNIFTY 23450 PE,Default Portfolio,Long,London,2026-06-04 09:32:00,2026-06-04 13:15:00,195,"9,285.01",-,180.8,229.3,172.49,ST + Re,Good entry', O);
    expect(r).toMatchObject({ form: 'trades', problems: [] }); expect(r.trades[0]).toMatchObject({ kind: 'option', symbol: 'NIFTY', dir: 1, qty: 195, entry: 180.8, exit: 229.3, fees: 172.49, own: true }); expect(r.trades[0].unit).toBeUndefined(); expect(r.notes[r.trades[0].id]).toEqual({ setup: 'ST + Re', notes: 'Good entry' });
  });
  it('reads a MetaTrader report: forex by the lot, the result in $ also for a pair in yen', () => {
    const T = 'Ticket,Open Time,Type,Size,Item,Price,S / L,T / P,Close Time,Price,Commission,Taxes,Swap,Profit\n1,2026.06.04 10:00:00,buy,0.10,eurusd,1.08000,1.07500,1.09000,2026.06.04 15:00:00,1.08500,-0.70,0.00,-0.30,50.00\n2,2026.06.05 10:00:00,sell,1.00,usdjpy,156.500,0,0,2026.06.05 12:00:00,156.000,0,0,0,320.51\n3,2026.06.05 10:00:00,balance,,,,,,,,,,,1000', r = readFile(T, O);
    expect(r.trades).toHaveLength(2); const [a, b] = r.trades; expect(a).toMatchObject({ kind: 'forex', symbol: 'EURUSD', dir: 1, qty: 0.1, unit: 100_000, sl: 1.075, tp: 1.09, cur: '$', rate: 90, fees: 1 }); expect(realGross(a)).toBeCloseTo(50, 6); expect(b).toMatchObject({ symbol: 'USDJPY', dir: -1, cur: '$' }); expect(realGross(b)).toBeCloseTo(320.51, 2); expect(b.sl).toBeUndefined();
  });
  it('reads the same list twice without doubling, and equal lines stay two trades', () => { const T = 'symbol,side,qty,entry price,exit price,entry time,exit time\nINFY,long,10,1500,1510,2026-06-04 10:00,2026-06-04 11:00\nINFY,long,10,1500,1510,2026-06-04 10:00,2026-06-04 11:00', have = readFile(T, O).trades; expect(have).toHaveLength(2); expect(compare(readFile(T, { ...O, have }), have)).toMatchObject({ add: [], change: [], same: 2 }); });
  it('lots of NIFTY become units; days without a time are marked', () => { const [t] = readFile('instrument,side,lots,entry,exit,date\nNIFTY 24000 CE,buy,2,100,120,04/06/2026', O).trades; expect(t).toMatchObject({ qty: 130, lot: 65, dayOnly: true }); });
  it('says when it understands nothing', () => { expect(readFile('a,b,c\n1,2,3', O)).toMatchObject({ form: 'none', trades: [], head: ['a', 'b', 'c'] }); expect(readFile('', O).form).toBe('none'); });
});

it('numbers of trades: 53 bits, the same everywhere, and no two alike in 200,000', () => { expect(hash53('NIFTY2660423450PE|20260604-101')).toBe(hash53('NIFTY2660423450PE|20260604-101')); const s = new Set<number>(); for (let i = 0; i < 200_000; i++) { const h = hash53('t' + i); s.add(h); if (!Number.isSafeInteger(h) || h <= 0) throw new Error('not a safe number'); } expect(s.size).toBe(200_000); });

describe('lots in a list of whole trades', () => {
  const read = (rows: string, head = 'Symbol,Side,Quantity,Entry Price,Exit Price,Entry Date,Exit Date') => readFile(`${head}\n${rows}\n`, { zone: 'Asia/Kolkata', usd: 90, have: [], now: 1 });
  it('units of an index option since 2026 are shown as lots; an odd number stays units', () => {
    const a = read('NIFTY 23450 PE,Long,130,120.5,150.25,2026-07-02,2026-07-02'); expect([a.trades[0].qty, a.trades[0].lot]).toEqual([130, 65]);
    const b = read('NIFTY 23450 PE,Long,75,120.5,150.25,2025-07-03,2025-07-03'); expect([b.trades[0].qty, b.trades[0].lot]).toEqual([75, undefined]);
    expect(read('NIFTY 23450 PE,Long,100,120.5,150.25,2026-07-02,2026-07-02').trades[0].lot).toBeUndefined();
  });
  it('lots of 2026 are multiplied; older lots need the result of the file to say their size', () => {
    const head = 'Symbol,Side,Lots,Entry Price,Exit Price,Entry Date,Exit Date,P&L';
    expect(read('NIFTY 23450 PE,Long,2,100,110,2026-07-02,2026-07-02,1300', head).trades[0]).toMatchObject({ qty: 130, lot: 65 });
    expect(read('NIFTY 23450 PE,Long,2,100,110,2025-07-03,2025-07-03,1460', head).trades[0]).toMatchObject({ qty: 150, lot: 75 });      // net of ₹40: still 75, not 65
    const no = read('NIFTY 23450 PE,Long,2,100,110,2025-07-03,2025-07-03,', head); expect(no.trades).toHaveLength(0); expect(no.problems[0].why).toMatch(/before 2026/);
  });
});
