import { describe, it, expect } from 'vitest';
import { dayState, guardMessage, limitsOf, NO_LIMITS } from '../src/core/calc/guard';

const C = (gross: number, charges: number, openedAt: string, closedAt: string) => ({ gross, charges, openedAt, closedAt });

describe('daily guardrails (0.22.0)', () => {
  const closed = [
    C(-4000, 60, '22 Dec 09:40', '22 Dec 10:05'),     // today
    C(-3000, 55, '22 Dec 10:30', '22 Dec 11:00'),     // today
    C(9000, 70, '21 Dec 14:00', '22 Dec 09:20'),      // opened yesterday, closed today: today's P&L, not today's trade
    C(-20000, 80, '19 Dec 10:00', '19 Dec 11:00')     // another day
  ];
  const open = [{ pnl: -1500, openedAt: '22 Dec 12:10' }, { pnl: 200, openedAt: '21 Dec 15:00' }];
  it('off by default: nothing is counted against you', () => {
    const s = dayState(NO_LIMITS, { day: '22 Dec', closed, open, chargesInPnl: true });
    expect(s.on).toBe(false);
    expect(guardMessage(NO_LIMITS, s)).toBeNull();
    expect(limitsOf(undefined)).toEqual(NO_LIMITS);
  });
  it('today\'s P&L: trades closed today (after charges when on) plus open P&L; trades: positions opened today', () => {
    const lim = limitsOf({ maxLoss: 10000, maxTrades: 3 });
    const s = dayState(lim, { day: '22 Dec', closed, open, chargesInPnl: true });
    expect(s.pnl).toBe(Math.round(-4000 - 60 - 3000 - 55 + 9000 - 70 - 1500 + 200));
    expect(s.trades).toBe(3);                          // two closed today + one still open, opened today
    expect([s.lossHit, s.tradesHit]).toEqual([false, true]);
    expect(guardMessage(lim, s)).toBe('Daily limit reached: you have taken 3 trades today, your daily maximum is 3.');
    expect(dayState(lim, { day: '22 Dec', closed, open, chargesInPnl: false }).pnl).toBe(Math.round(-4000 - 3000 + 9000 - 1500 + 200));
  });
  it('the loss limit counts open losses too, and names both limits when both are reached', () => {
    const lim = limitsOf({ maxLoss: 500, maxTrades: 2, rule: 'block' });
    const s = dayState(lim, { day: '22 Dec', closed: closed.slice(0, 2), open, chargesInPnl: false });
    expect(s.lossHit).toBe(true);
    expect(guardMessage(lim, s)).toBe('Daily limit reached: today\'s loss is ₹8,300, your daily maximum is ₹500; and you have taken 3 trades today, your daily maximum is 2.');
    expect(lim.rule).toBe('block');
  });
  it('bad numbers become off, never a negative limit', () => {
    expect(limitsOf({ maxLoss: -5, maxTrades: 2.7, rule: 'x' as never })).toEqual({ maxLoss: 0, maxTrades: 2, rule: 'warn' });
  });
});
