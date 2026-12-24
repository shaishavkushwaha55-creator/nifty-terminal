// How a drawing on real prices is kept (0.57.0). On the chart a place in time is a minute on the calendar of the market that is open, counted from its first candle. Another broker's list
// may begin a day earlier, or leave a special session out: every number after that would stand for another day. So what is saved has the exchange's own time (ms), and an option its date.
import type { Anchor, Drawing } from '../../chart/drawings';
import { dateIn } from '../broker/types';

export interface Kept { /** as it is saved */ out(d: Drawing): Drawing; /** as the chart has it */ in(d: Drawing): Drawing; /** a place on the chart as the exchange's time, and back (0.57.0) */ ms(g: number): number; g(ms: number): number; /** the practice account of a replay, in the same way (0.59.0); absent: such a replay has none */ paper?: { out(state: unknown): unknown; in(state: unknown): unknown } }
interface Timed { t: number; p: number }
/** The key of a position at his broker begins like this: a patch on it is never taken for one of the paper account (0.58.0). */
export const OWN = 'b:', isOwn = (key: string | undefined) => !!key?.startsWith(OWN);
const MIN = 60_000;
export function keptBy(mk: { utc(g: number): number; gAt(ms: number): number; /** the dates of its trading days */ keys: string[]; dayOn(iso: string): number | null }): Kept {
  const ms = (g: number) => { const f = Math.floor(g); return mk.utc(f) + Math.round((g - f) * MIN); }, at = (t: number) => { const f = Math.floor(t / MIN) * MIN; return mk.gAt(f) + (t - f) / MIN; };
  // the paper trade a patch belongs to (0.58.0): its contract has the date of its expiry, its entry and exit their times
  const day = (k: string, to: (e: string) => string | number | null) => { const a = isOwn(k) ? OWN : '', [e, K, t] = k.slice(a.length).split('|'), x = t ? to(e) : null; return x == null ? k : `${a}${x}|${K}|${t}`; }, pos = (d: Drawing, key: (e: string) => string | number | null, t: (n: number) => number): Partial<NonNullable<Drawing['patch']>> => { const p = d.patch?.pos; return p ? { pos: { ...p, key: day(p.key, key), g0: t(p.g0), ...(p.out != null ? { out: t(p.out) } : {}) } } : {}; };
  return {
    ms, g: at,
    out: d => { const c = d.patch?.contract?.type === 'FUT' ? null : d.patch?.contract; return { ...d, pts: d.pts.map(a => ({ t: ms(a.g), p: a.p })) as unknown as Anchor[], ...(d.patch ? { patch: { ...d.patch, ...(c ? { contract: { ...c, exp: (mk.keys[c.exp] ?? '') as unknown as number } } : {}), ...pos(d, e => mk.keys[Number(e)] ?? null, ms) } } : {}) }; },
    in: d => { const c = d.patch?.contract?.type === 'FUT' ? null : d.patch?.contract, e = c ? mk.dayOn(String(c.exp)) : null; return { ...d, pts: (d.pts as unknown as Timed[]).map(a => ({ g: at(a.t), p: a.p })), ...(d.patch ? { patch: { ...d.patch, ...(c ? { contract: e == null ? null : { ...c, exp: e } } : {}), ...pos(d, x => (/^\d{4}-/.test(x) ? mk.dayOn(x) : null), at) } } : {}) }; }
  };
}
/** Something on real NIFTY can still ring: a line with a bell, or a patch whose time is not over. Read from what is saved, before any market is open. */
export function waits(l: Drawing[], now: number, canRing: (k: Drawing['kind']) => boolean): boolean {
  return l.some(d => !d.hidden && ((d.alert && canRing(d.kind)) || (d.patch && !d.patch.closed && d.patch.alerts !== false && Math.max(...(d.pts as unknown as Timed[]).map(a => a.t)) > now && dateIn(now) >= dateIn(Math.min(...(d.pts as unknown as Timed[]).map(a => a.t))))));
}
