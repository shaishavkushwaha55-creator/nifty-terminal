// His trades of today at the broker, in the Journal by themselves (0.57.0). They are written in the form of Zerodha's own tradebook and read like a file of it, so they carry the
// same numbers: when he reads the real tradebook of that day later, nothing is there twice. Each day is one "file" in the Journal's list and can be removed there.
import type { RealTrade } from '../book';
import type { Fill } from '../broker/types';
import { istText, startOf } from '../broker/types';
import { inAccount } from '../portfolio';
import { compare, readFile } from '../tradebook';
import { fileOf, mergeFile, type TradeFile } from '../tradeFiles';

const HEAD = 'symbol,trade_date,exchange,trade_type,quantity,price,trade_id,order_id,order_execution_time', MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const tradebookOf = (l: Fill[]): string => [HEAD, ...l.map(f => { const t = istText(f.at); return [f.name, t.slice(0, 10), f.ex, f.side > 0 ? 'buy' : 'sell', f.qty, f.px, f.id, f.order, t.replace(' ', 'T')].join(','); })].join('\n');
export const dayName = (broker: string, day: string) => `${broker}, ${Number(day.slice(8))} ${MON[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
/** What has to be written for the trades of one day. gone: he took this trade out of the Journal, and it stays out. null: nothing new. */
export function intoJournal(l: Fill[], o: { day: string; broker: string; pf: string; now: number; have: RealTrade[]; files: TradeFile[]; gone: (id: number) => boolean }): { put: RealTrade[]; drop: number[]; file: TradeFile; add: number; change: number } | null {
  const mine = l.filter(f => istText(f.at).slice(0, 10) === o.day); if (!mine.length) return null; const id = startOf(o.day), had = o.files.find(f => f.id === id), have = o.have.filter(t => inAccount(t, had?.pf ?? o.pf));
  const r = readFile(tradebookOf(mine), { zone: 'Asia/Kolkata', usd: 1, have, now: o.now, pf: had?.pf ?? o.pf }), d = compare(r, have), add = d.add.filter(t => !o.gone(t.id)), out = new Set(d.add.filter(t => o.gone(t.id)).map(t => t.code));
  const f0 = fileOf(id, dayName(o.broker, o.day), had?.pf ?? o.pf, r), kept = out.size ? { ...f0, fills: Object.fromEntries(Object.entries(f0.fills).filter(([code]) => !out.has(code) || add.some(t => t.code === code))) } : f0, file: TradeFile = { ...(had ? mergeFile(had, kept) : kept), day: true };
  if (!add.length && !d.change.length && (had ? JSON.stringify(had.fills) === JSON.stringify(file.fills) : !Object.keys(file.fills).length)) return null; return { put: [...add, ...d.change], drop: d.drop.map(t => t.id), file, add: add.length, change: d.change.length };
}
