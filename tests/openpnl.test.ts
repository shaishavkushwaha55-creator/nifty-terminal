import { describe, it, expect } from 'vitest';
import { futuresCharges, roundTripCharges } from '../src/core/calc/charges';
import { openPnl } from '../src/core/calc/pnl';
import { dayState } from '../src/core/calc/guard';

describe('one P&L rule for open positions (0.26.0)', () => {
  it('after charges: long pays buy at avg and sell at ltp; short the other way round; futures with their own rates; off: unchanged', () => {
    const long = { qty: 65, avg: 103.7, ltp: 105, pnl: (105 - 103.7) * 65, type: 'CE' };
    expect(openPnl(long, true)).toBeCloseTo(long.pnl - roundTripCharges(103.7, 105, 65).total, 9);
    expect(openPnl(long, false)).toBe(long.pnl);
    const short = { qty: -130, avg: 80, ltp: 70, pnl: (70 - 80) * -130, type: 'PE' };
    expect(openPnl(short, true)).toBeCloseTo(short.pnl - roundTripCharges(70, 80, 130).total, 9);
    const fut = { qty: 65, avg: 24000, ltp: 24010, pnl: 650, type: 'FUT' };
    expect(openPnl(fut, true)).toBeCloseTo(650 - futuresCharges(24000, 24010, 65).total, 9);
    expect(openPnl(fut, false)).toBe(650);
  });
  it('the daily "Today" figure counts open positions the same way', () => {
    const lim = { maxLoss: 1000, maxTrades: 0, rule: 'warn' as const };
    const open = [{ pnl: 84.5, openedAt: '30 Nov 09:44', qty: 65, avg: 103.7, ltp: 105, type: 'CE' }];
    const after = dayState(lim, { day: '30 Nov', closed: [], open, chargesInPnl: true });
    const before = dayState(lim, { day: '30 Nov', closed: [], open, chargesInPnl: false });
    expect(before.pnl).toBe(85);
    expect(after.pnl).toBe(Math.round(84.5 - roundTripCharges(103.7, 105, 65).total));
    expect(after.pnl).toBeLessThan(before.pnl);
    expect(dayState(lim, { day: '30 Nov', closed: [], open: [{ pnl: -200, openedAt: '30 Nov 09:44' }], chargesInPnl: true }).pnl).toBe(-200);   // without prices: as given
  });
});
