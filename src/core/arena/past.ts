// A finished competition in the journal (0.45.0). Its trades come from the record that the server keeps. What this player wrote about them, and the patches he had
// on the chart (they know the planned stop), lie in his own rows, under the key that the competition had on his screens while it ran.
import { SIM_HISTORY, type ClosedTrade } from '../data/SimSource';
import { worldKey } from '../journal';
import { MARKETS, addDay, openDayFrom, type MarketId } from '../markets';
import type { Closed } from './host';

export interface PastRecord { id: string; name: string; /** absent: NIFTY */ market?: MarketId; fx?: { rate: number }; /** from server version 9 on */ hseed?: number; /** its first market day */ start?: string; created: number; ended: number; accounts: { uid: string; closed: Closed[] }[] }

/** When a competition's market was "made", as its screens say it: only the digits go into the key. */
export const cupStamp = (id: string) => 'ar-' + id;

/** The first day of the competition as its screens number the days (after the simulated years): an option's expiry is counted from there. */
const FIRST = SIM_HISTORY.histDays + SIM_HISTORY.intraDays;
/** This player's closed trades, the newest first, in lots and (a market in another money) with the result in $, as the terminal shows them while it runs. */
export function pastTrades(rec: PastRecord, uid: string): ClosedTrade[] {
  const def = MARKETS[rec.market ?? 'nifty'], parts = def.money === '₹' ? 1 : Math.round(1 / def.lotStep), rate = rec.fx?.rate ?? 1, part = (n: number) => Math.round(n / parts * 1e4) / 1e4;
  const own = rec.accounts.find(a => a.uid === uid)?.closed ?? [], one = (c: Closed): ClosedTrade => (parts === 1 ? { ...c, inst: c.inst.type === 'FUT' ? c.inst : { ...c.inst, exp: c.inst.exp + FIRST } } : { ...c, qty: part(c.qty), lots: part(c.lots), usd: Math.round(c.gross / rate * 100) / 100, rate });
  return own.map(one).sort((a, b) => b.id - a.id);
}

/** The dates of the expiries that these trades name by the number of a market day (0.54.0): counted from the first day of the competition. */
export function pastDays(rec: Pick<PastRecord, 'market' | 'start'>, trades: ClosedTrade[]): Record<number, string> {
  const def = MARKETS[rec.market ?? 'nifty'], want = [...new Set(trades.flatMap(t => (t.inst && t.inst.type !== 'FUT' && t.inst.exp != null ? [t.inst.exp] : [])))].sort((a, b) => a - b), out: Record<number, string> = {}; if (!rec.start || !def.options) return out;
  let k = 0, day = openDayFrom(def, rec.start); for (const e of want) { if (e < FIRST || e - FIRST > 400) continue; while (k < e - FIRST) { day = openDayFrom(def, addDay(day, 1)); k++; } out[e] = day; } return out;
}

/** The key of the notes and drawings of a finished competition. The record of an older server does not name the number of its market: then the rows themselves tell it.
 *  paths: all rows of this player's journal and drawings. */
export function pastKey(rec: PastRecord, paths: string[]): string {
  if (rec.hseed) return worldKey(rec.hseed, cupStamp(rec.id));
  const end = worldKey(0, cupStamp(rec.id)).slice(1), found = new Set<string>(); for (const p of paths) { const k = p.split('/')[2]; if (k && k.endsWith(end) && /^[1-9]\d*$/.test(k.slice(0, -end.length))) found.add(k); }
  return found.size === 1 ? [...found][0] : '0' + end;
}
