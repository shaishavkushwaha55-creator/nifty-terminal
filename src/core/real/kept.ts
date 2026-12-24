// How a drawing on real prices is kept (0.57.0). On the chart a place in time is a minute on the calendar of the market that is open, counted from its first candle. Another broker's list
// may begin a day earlier, or leave a special session out: every number after that would stand for another day. So what is saved has the exchange's own time (ms), and an option its date.
import type { Anchor, Drawing } from '../../chart/drawings';
import { dateIn } from '../broker/types';
import type { RealMarket } from './market';

export interface Kept { /** as it is saved */ out(d: Drawing): Drawing; /** as the chart has it */ in(d: Drawing): Drawing; /** a place on the chart as the exchange's time, and back (0.57.0) */ ms(g: number): number; g(ms: number): number }
interface Timed { t: number; p: number }
const MIN = 60_000;
export function keptBy(mk: Pick<RealMarket, 'utc' | 'gAt' | 'keys' | 'dayOn'>): Kept {
  const ms = (g: number) => { const f = Math.floor(g); return mk.utc(f) + Math.round((g - f) * MIN); }, at = (t: number) => { const f = Math.floor(t / MIN) * MIN; return mk.gAt(f) + (t - f) / MIN; };
  return {
    ms, g: at,
    out: d => ({ ...d, pts: d.pts.map(a => ({ t: ms(a.g), p: a.p })) as unknown as Anchor[], ...(d.patch?.contract && d.patch.contract.type !== 'FUT' ? { patch: { ...d.patch, contract: { ...d.patch.contract, exp: (mk.keys[d.patch.contract.exp] ?? '') as unknown as number } } } : {}) }),
    in: d => { const c = d.patch?.contract?.type === 'FUT' ? null : d.patch?.contract, day = c ? mk.dayOn(String(c.exp)) : null; return { ...d, pts: (d.pts as unknown as Timed[]).map(a => ({ g: at(a.t), p: a.p })), ...(d.patch && c ? { patch: { ...d.patch, contract: day == null ? null : { ...c, exp: day } } } : {}) }; }
  };
}
/** Something on real NIFTY can still ring: a line with a bell, or a patch whose time is not over. Read from what is saved, before any market is open. */
export function waits(l: Drawing[], now: number, canRing: (k: Drawing['kind']) => boolean): boolean {
  return l.some(d => !d.hidden && ((d.alert && canRing(d.kind)) || (d.patch && !d.patch.closed && d.patch.alerts !== false && Math.max(...(d.pts as unknown as Timed[]).map(a => a.t)) > now && dateIn(now) >= dateIn(Math.min(...(d.pts as unknown as Timed[]).map(a => a.t))))));
}
