// Which file brought which trades (0.55.0), so that a file can be taken out of the Journal again as if it had never been read. One document for each file (journal/real-files/<id>):
// its name and the numbers of its fills, not the file itself. A fill that stands in two files stays until both are gone; a position whose exit came with the file is open again.
import type { DocDef } from './storage/docs';
import type { RealTrade } from './book';
import { inAccount, pfOf } from './portfolio';
import { buildTrades, fillsOf, wholeFills, type FileTrades } from './tradebook';

export interface TradeFile {
  /** the moment it was read (ms) */ id: number; /** '': read before 0.55.0, which did not keep the name */ name: string; /** the portfolio it was read into */ pf: string;
  /** its fills: contract → day (yyyymmdd) → their numbers, joined by | */ fills: Record<string, Record<string, string>>;
  /** its trades, when each of its lines was a whole trade */ ids: number[];
  /** 0.57.0: no file, but the trades of one day that came from his broker by themselves (core/real/today.ts) */ day?: true;
}
export const TRADE_FILE: DocDef<TradeFile> = { schema: 'trade-file', version: 1, defaults: () => ({ id: 0, name: '', pf: 'main', fills: {}, ids: [] }), migrations: {} };
export const filesPrefix = 'journal/real-files/';

const pack = (refs: Iterable<string>) => { const out: Record<string, string> = {}; for (const r of refs) { const d = r.slice(0, 8), n = r.slice(9); out[d] = d in out ? out[d] + '|' + n : n; } return out; };
const cache = new WeakMap<TradeFile, Map<string, Set<string>>>();
/** The numbers of its fills in one contract, as the trades name them. */
export function refsIn(f: TradeFile, code: string): Set<string> {
  let m = cache.get(f); if (!m) cache.set(f, (m = new Map())); let s = m.get(code); if (!s) { s = new Set(); for (const [d, l] of Object.entries(f.fills[code] ?? {})) for (const n of l.split('|')) s.add(d + '-' + n); m.set(code, s); } return s;
}
/** What is kept of a file that was read. */
export function fileOf(id: number, name: string, pf: string, r: Pick<FileTrades, 'form' | 'refs' | 'trades'>): TradeFile {
  return { id, name: name.slice(0, 120), pf, fills: Object.fromEntries(Object.entries(r.refs).map(([code, l]) => [code, pack(l)])), ids: r.form === 'trades' ? r.trades.map(t => t.id) : [] };
}
/** Two devices kept the same file: together they know its name and everything in it. */
export function mergeFile(a: TradeFile, b: TradeFile): TradeFile {
  const fills: TradeFile['fills'] = {}; for (const code of new Set([...Object.keys(a.fills), ...Object.keys(b.fills)])) fills[code] = pack(new Set([...refsIn(a, code), ...refsIn(b, code)]));
  return { ...a, name: a.name || b.name, fills, ids: [...new Set([...a.ids, ...b.ids])] };
}
/** The trades that hold something of this file. */
export function tradesOf(f: TradeFile, trades: RealTrade[]): RealTrade[] {
  const ids = new Set(f.ids); return trades.filter(t => ids.has(t.id) || (t.code && f.fills[t.code] && fillsOf(t).some(x => refsIn(f, t.code!).has(x[0]))));
}
/** Takes a file out: the trades that are changed by it, and those that go. others: the files that stay. */
export function withoutFile(f: TradeFile, others: TradeFile[], trades: RealTrade[], now: number): { put: RealTrade[]; drop: number[] } {
  const put: RealTrade[] = [], drop = new Set<number>(), kept = new Set(others.flatMap(o => o.ids)), mine = new Set(f.ids.filter(id => !kept.has(id))); for (const t of trades) if (mine.has(t.id) && !fillsOf(t).length) drop.add(t.id);
  for (const code of Object.keys(f.fills)) {
    const gone = new Set([...refsIn(f, code)].filter(r => !others.some(o => o.fills[code] && refsIn(o, code).has(r)))), holds = (t: RealTrade) => fillsOf(t).some(x => gone.has(x[0])), all = trades.filter(t => t.code === code); if (!gone.size || !all.some(holds)) continue;
    // the whole account in this contract is put together anew from what is left, so it is what the other files alone would have made
    const old = all.filter(t => fillsOf(t).length && (holds(t) || inAccount(t, f.pf))), left = wholeFills(old); for (const r of gone) left.delete(r);
    const next = left.size ? buildTrades(code, left, old, { usd: old[0].rate, now, pf: pfOf(old[0]) }) : [], ids = new Set(next.map(t => t.id)); for (const t of next) if (!old.includes(t)) put.push(t); for (const t of old) if (!ids.has(t.id)) drop.add(t.id);
  }
  return { put, drop: [...drop] };
}

/** Numbers that the form gives (0.54.0 on): the moment × 1000 and a little chance. Trades from files have numbers made of their contents, spread over all of 53 bits. */
const byHand = (id: number, now: number) => id >= 1_798_000_000_000_000 && id <= now * 1000 + 1000;
/** Files that were read before the Journal kept a list of them: 0.54.0 gave everything that came at once the same moment (saved), so each moment is one reading. A trade that he
 *  changed after that belongs to the only reading before it; when there were several, it stands alone. */
export function unlisted(trades: RealTrade[], files: TradeFile[], now: number): TradeFile[] {
  const ids = new Set(files.flatMap(f => f.ids)), by = new Map<number, RealTrade[]>();
  for (const t of trades) { if (!t.code && byHand(t.id, now)) continue; if (ids.has(t.id) || (t.code && files.some(f => f.fills[t.code!] && fillsOf(t).some(x => refsIn(f, t.code!).has(x[0]))))) continue; by.set(t.saved, [...(by.get(t.saved) ?? []), t]); }
  for (const [at, l] of [...by].sort((a, b) => a[0] - b[0])) { const before = [...by.keys()].filter(x => x < at); if (l.length === 1 && before.length === 1) { by.get(before[0])!.push(l[0]); by.delete(at); } }
  return [...by].filter(([at]) => at > 0).map(([at, l]) => {
    const refs: Record<string, string[]> = {}; for (const t of l) if (t.code) for (const x of fillsOf(t)) (refs[t.code] ??= []).push(x[0]);
    return { id: at, name: '', pf: 'main', fills: Object.fromEntries(Object.entries(refs).map(([code, r]) => [code, pack(new Set(r))])), ids: l.filter(t => !fillsOf(t).length).map(t => t.id) };
  }).sort((a, b) => a.id - b.id);
}
