// Daily guardrails (0.22.0): a maximum loss and a maximum number of trades per trading day, your own numbers.
// Off until set. Checked before every new order (never before an exit), in the Sim market and in Multiplayer.
import { openPnl } from './pnl';

export interface DayLimits {
  /** ₹ loss for the day at which to stop (0 = off). */
  maxLoss: number;
  /** Trades (positions opened) per day (0 = off). */
  maxTrades: number;
  /** 'warn': ask before the order; 'block': no new orders for the rest of the day. */
  rule: 'warn' | 'block';
}
export const NO_LIMITS: DayLimits = { maxLoss: 0, maxTrades: 0, rule: 'warn' };
export const limitsOf = (x: Partial<DayLimits> | undefined): DayLimits => ({
  maxLoss: Math.max(0, Math.round(Number(x?.maxLoss) || 0)), maxTrades: Math.max(0, Math.floor(Number(x?.maxTrades) || 0)), rule: x?.rule === 'block' ? 'block' : 'warn'
});

/** What the day looks like. `day`: the trading day's label ('dd Mon'), as in the account's time stamps ('dd Mon HH:MM'). */
export interface DayInput {
  day: string;
  closed: { gross: number; charges: number | null; openedAt: string; closedAt: string }[];
  /** Open positions; with qty, avg, ltp and type their P&L is after charges when that setting is on (0.26.0), like everywhere else. */
  open: { pnl: number; openedAt: string; qty?: number; avg?: number; ltp?: number; type?: string; paid?: number; toClose?: number }[];
  chargesInPnl: boolean;
}
export interface DayState { pnl: number; trades: number; lossHit: boolean; tradesHit: boolean; on: boolean }

const onDay = (stamp: string, day: string) => typeof stamp === 'string' && stamp.startsWith(day + ' ');

/** Today's P&L (trades closed today, after charges when that setting is on, plus every open position's P&L now) and
 *  today's trades (positions opened today: closed since, or still open). */
export function dayState(lim: DayLimits, x: DayInput): DayState {
  let pnl = 0, trades = 0;
  for (const c of x.closed) {
    if (onDay(c.closedAt, x.day)) pnl += c.gross - (x.chargesInPnl && c.charges != null ? c.charges : 0);
    if (onDay(c.openedAt, x.day) && onDay(c.closedAt, x.day)) trades++;
  }
  for (const p of x.open) {
    pnl += p.qty != null && p.avg != null && p.ltp != null ? openPnl({ qty: p.qty, avg: p.avg, ltp: p.ltp, pnl: p.pnl, type: p.type, paid: p.paid, toClose: p.toClose }, x.chargesInPnl) : p.pnl;
    if (onDay(p.openedAt, x.day)) trades++;
  }
  pnl = Math.round(pnl);
  const lossHit = lim.maxLoss > 0 && pnl <= -lim.maxLoss, tradesHit = lim.maxTrades > 0 && trades >= lim.maxTrades;
  return { pnl, trades, lossHit, tradesHit, on: lim.maxLoss > 0 || lim.maxTrades > 0 };
}

/** Why a new order should wait (null: go ahead). */
export function guardMessage(lim: DayLimits, s: DayState): string | null {
  const why: string[] = [];
  if (s.lossHit) why.push(`today's loss is ₹${Math.abs(s.pnl).toLocaleString('en-IN')}, your daily maximum is ₹${lim.maxLoss.toLocaleString('en-IN')}`);
  if (s.tradesHit) why.push(`you have taken ${s.trades} ${s.trades === 1 ? 'trade' : 'trades'} today, your daily maximum is ${lim.maxTrades}`);
  return why.length ? 'Daily limit reached: ' + why.join('; and ') + '.' : null;
}
