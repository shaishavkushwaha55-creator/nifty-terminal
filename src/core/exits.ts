// The target and the stop of a trade (0.35.0): one of each, for the whole position, whoever runs the market: this device, a replay or the
// server of a competition. The patch, the lines on the chart and the Positions card all read them from here, so they always show the same.

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Where a target or stop stands: a level of the chart (NIFTY; for futures their own price), or the option's premium. */
export interface ExitAt { v: number; prem?: boolean }
/** undefined: leave it as it is; null: take it away. */
export interface ExitChange { tp?: ExitAt | null; sl?: ExitAt | null }
export type ExitKind = 'tp' | 'sl';
interface Ord { exit?: boolean; type: string; why?: string; lvl?: number; px?: number; trig?: number; inst: { type: string } }

export const isTarget = (o: { type: string; why?: string }) => o.type === 'LMT' || (o.type === 'ULX' && /target/i.test(o.why ?? ''));
/** The trade gains when the chart goes up: long CE, long futures, short PE. */
export const gainsUp = (type: string, q: number) => (type === 'PE') === (q < 0);
const at = (o: Ord | undefined): ExitAt | null => (!o ? null : o.type === 'ULX' ? { v: o.lvl! } : { v: (o.type === 'LMT' ? o.px : o.trig)!, ...(o.inst.type === 'FUT' ? {} : { prem: true }) });
/** The target and the stop among an account's exit orders of one position (an account from before 0.35.0 can have several: the newest).
 *  An exit that is being filled at market now is neither. */
export function exitsOf(exits: Ord[]): { tp: ExitAt | null; sl: ExitAt | null } { let tp: Ord | undefined, sl: Ord | undefined; for (const o of exits) if (o.type === 'MKT') continue; else if (isTarget(o)) tp = o; else sl = o; return { tp: at(tp), sl: at(sl) }; }

const word = (k: ExitKind) => (k === 'tp' ? 'target' : 'stop');
/** Why a target or stop cannot stand at this chart level now, or null. Only levels the price has already crossed are refused: a stop may
 *  stand beyond the entry (it locks in profit), a target before it. */
export function crossed(kind: ExitKind, level: number, now: number, up: boolean, f: (x: number) => string): string | null {
  if (!(level > 0)) return `Enter a price for the ${word(kind)}.`; const above = (kind === 'tp') === up;
  return (above ? level > now : level < now) ? null : `Price has already crossed ${f(level)}. The ${word(kind)} must be ${above ? 'above' : 'below'} ${f(now)} now.`;
}
/** The same on the option's premium: a bought option gains when it rises, a sold one when it falls. */
export function crossedPrem(kind: ExitKind, prem: number, ltp: number, bought: boolean): string | null {
  if (!(prem > 0)) return `Enter a premium for the ${word(kind)}.`; const above = (kind === 'tp') === bought;
  return (above ? prem > ltp : prem < ltp) ? null : `The premium has already crossed ₹${prem.toFixed(2)}. The ${word(kind)} must be ${above ? 'above' : 'below'} ₹${ltp.toFixed(2)} now.`;
}
/** Target and stop of an order that waits: on the right sides of its own price. */
export function wrongSide(kind: ExitKind, level: number, price: number, up: boolean, f: (x: number) => string): string | null {
  const above = (kind === 'tp') === up; return (above ? level > price : level < price) ? null : `The ${word(kind)} must be ${above ? 'above' : 'below'} the order's price (${f(price)}).`;
}
export const levelText = (x: number) => x.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
