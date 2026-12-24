// The journals (0.54.0): one form for every trade, whatever was traded and wherever it was made. Real Trades (written by hand, or read from a broker's file), Sim Trades (only
// the ones the user picks) and Multiplayer (his trades in competitions) all become rows of the same kind, and every number and graph of the Journal is worked out from rows.
import type { DocDef } from './storage/docs';
import { FEE_NAMES } from './calc/charges';
import type { ClosedTrade } from './data/SimSource';
import { AFTER_FIELDS, ANALYSIS_FIELDS, ENTRY_CL, niftyDir, niftyPts, rPts, verdict, type JournalEntryV1 } from './journal';
import { MARKETS, USD_INR, type MarketId } from './markets';
import { pfOf, type Portfolio } from './portfolio';
import { MON, momentOf, utcOf, wallOf, two } from './time';

/** test: the backtests on market data from files (0.59.0) */
export type BookId = 'real' | 'sim' | 'multi' | 'test';
export type Kind = 'option' | 'future' | 'stock' | 'forex' | 'crypto' | 'commodity' | 'other';
/** What can be traded, and how it is usually counted. unit: what one point is worth for a quantity of 1, in the trade's own money. */
export const KINDS: { id: Kind; name: string; many: string; symbol: string; money: string; qty: string; unit: number; hint: string }[] = [
  { id: 'option', name: 'Option', many: 'Options', symbol: 'NIFTY', money: '₹', qty: 'Lots', unit: 1, hint: 'NIFTY, BANKNIFTY, SENSEX, a stock' },
  { id: 'future', name: 'Future', many: 'Futures', symbol: 'NIFTY', money: '₹', qty: 'Lots', unit: 1, hint: 'NIFTY, BANKNIFTY, a stock' },
  { id: 'stock', name: 'Stock', many: 'Stocks', symbol: '', money: '₹', qty: 'Shares', unit: 1, hint: 'RELIANCE, TCS, HDFCBANK' },
  { id: 'forex', name: 'Forex', many: 'Forex', symbol: 'EURUSD', money: '$', qty: 'Lots', unit: 100_000, hint: 'EURUSD, GBPUSD, XAUUSD' },
  { id: 'crypto', name: 'Crypto', many: 'Crypto', symbol: 'BTCUSD', money: '$', qty: 'Coins', unit: 1, hint: 'BTCUSD, ETHUSD' },
  { id: 'commodity', name: 'Commodity', many: 'Commodities', symbol: 'CRUDEOIL', money: '₹', qty: 'Lots', unit: 1, hint: 'CRUDEOIL, GOLDM, NATURALGAS' },
  { id: 'other', name: 'Index or CFD', many: 'Index and CFD', symbol: 'NAS100', money: '$', qty: 'Lots', unit: 1, hint: 'NAS100, US30, GER40' }
];
export const kindOf = (id: Kind) => KINDS.find(k => k.id === id) ?? KINDS[KINDS.length - 1];
export const MONEY = ['₹', '$', '€', '£', '¥'] as const;

/** One fill as the broker wrote it: its number (with its day), +1 bought or −1 sold, units, price, the moment, and the order it belongs to. */
export type Fill = [ref: string, side: 1 | -1, qty: number, price: number, at: number, order: string];
/** A trade that was made with real money. Prices and charges are in the trade's own money (cur); rate is the ₹ for one of it. */
export interface RealTrade {
  id: number; kind: Kind; symbol: string;
  opt?: { type: 'CE' | 'PE'; strike: number }; /** yyyy-mm-dd */ expiry?: string;
  dir: 1 | -1;
  /** Units (2 lots of NIFTY = 130), shares, coins; forex, CFD and commodities: lots. */
  qty: number; /** units that are still open, when only a part was closed */ left?: number; /** units in one lot, when it is counted in lots */ lot?: number; /** what one point of a quantity of 1 is worth (forex: 100,000) */ unit?: number;
  entry: number; /** null: still open */ exit: number | null; /** moments (UTC, ms) */ at0: number; at1: number | null; /** only the days are known, not the times */ dayOnly?: true;
  cur: string; rate: number; fees: number; /** the charges were typed, not worked out */ own?: true;
  /** The plan: prices of what was traded. */
  sl?: number | null; tp?: number | null;
  /** The index or share behind an option, at entry and at exit. */
  u0?: number | null; u1?: number | null;
  /** From a broker's file: the broker's own name of it ("NIFTY2660423450PE") and every fill, so that the next file goes on where this one ended. */
  code?: string; fills?: Fill[];
  /** Its numbers were typed over since: the fills as the file had them, so that the next file still finds its place (0.55.0). */ read?: Fill[];
  /** The portfolio it stands in; missing: the first one (0.55.0, core/portfolio.ts). */ pf?: string;
  /** The portfolio its file was read into, when it was moved out of that one since: the next file of that account still finds it. */ into?: string;
  /** When it was last changed: between two devices the later one stays. */
  saved: number;
}
/** How much of it was closed. */
export const closedQty = (t: Pick<RealTrade, 'qty' | 'left' | 'exit'>) => (t.exit == null ? 0 : t.qty - (t.left ?? 0));
export const isOpen = (t: Pick<RealTrade, 'exit' | 'left'>) => t.exit == null || !!t.left;
/** The real trades that were opened in one month (journal/real/2026-06). gone: trades that were removed, so that another device does not bring them back. */
export interface RealMonth { trades: RealTrade[]; gone: Record<string, number> }
export const REAL_MONTH: DocDef<RealMonth> = { schema: 'real-trades', version: 1, defaults: () => ({ trades: [], gone: {} }), migrations: {} };
export const realPrefix = 'journal/real/', realNotes = 'journal/real-notes/';
/** A row belongs to the month of its entry, in the owner's zone. */
export const monthPath = (at0: number, zone = 'Asia/Kolkata') => { const w = wallOf(zone, at0); return `${realPrefix}${w.y}-${two(w.mo)}`; };
/** Two copies of a month become one: each trade as it was changed last, and nothing that was removed after that. */
export function mergeMonth(a: RealMonth, b: RealMonth): RealMonth {
  const gone: Record<string, number> = { ...a.gone }; for (const [k, v] of Object.entries(b.gone ?? {})) gone[k] = Math.max(gone[k] ?? 0, v);
  const by = new Map<number, RealTrade>(); for (const t of [...a.trades, ...b.trades]) { const had = by.get(t.id); if (!had || t.saved > had.saved) by.set(t.id, t); }
  return { trades: [...by.values()].filter(t => !(gone[t.id] >= t.saved)).sort((x, y) => x.at0 - y.at0 || x.id - y.id), gone };
}

/** What the Journal remembers for the real account: the capital it started with, the ₹ for one $ (€, £, ¥) as it was typed last, and the names of the user's own setups. */
export interface BookSetup { capital: number | null; rates: Record<string, number>; setups: string[]; /** units in one lot, by symbol, as they were typed last */ lots: Record<string, number>; /** 0.55.0: the capital above is that of the first one */ portfolios?: Portfolio[] }
export const BOOK_SETUP: DocDef<BookSetup> = { schema: 'journal-setup', version: 1, defaults: () => ({ capital: null, rates: { $: USD_INR }, setups: [], lots: {} }), migrations: {} };
export const setupPath = 'journal/setup';

/** A contract of the simulator names its expiry by the number of a market day: the date (yyyy-mm-dd) of each. */
export type Expiries = Record<number, string>;
/** SIM and Bar Replay trades that were picked for the journal, of one market (journal/sim/<seed>-<start>): the trade itself is kept, so it stays when a new market is started. */
export interface SimPicks { name: string; market: MarketId; picks: Record<string, { t: ClosedTrade; stop?: number }>; /** taken out by hand, although something is written about them */ off: string[]; /** the dates of the expiries that its contracts name by number */ exp?: Expiries }
export const SIM_PICKS: DocDef<SimPicks> = { schema: 'sim-picks', version: 1, defaults: () => ({ name: '', market: 'nifty', picks: {}, off: [] }), migrations: {} };
export const picksPrefix = 'journal/sim/';
/** "s12": trade 12 of the SIM account; "r345": trade 345 of the replays. */
export const pickKey = (src: 'paper' | 'replay', id: number) => (src === 'paper' ? 's' : 'r') + id;
/** Something was written or marked about it. */
export const isMarked = (e: JournalEntryV1 | undefined) => !!e && (!!e.entryCl || !!e.setup || e.rulesFollowed != null || !!e.reviewedAt || !!e.category || !!e.psychology?.length || e.plannedSlPts != null
  || ['bias', 'objective', 'htfPda', 'structure', 'context', 'hierarchy', 'friction', 'gann', 'risk', 'execution', 'outcome', 'learning', 'notes'].some(k => !!(e as unknown as Record<string, unknown>)[k]));

/** This player's trades of one competition (journal/cups/<id>). */
export interface CupTrades { id: string; name: string; market: MarketId; /** seed and start: where his reviews lie */ wk: string; created: number; ended: number | null; trades: ClosedTrade[]; stops: Record<number, number>; exp?: Expiries; /** when it was read last (ms) */ at?: number }
export const CUP_TRADES: DocDef<CupTrades> = { schema: 'cup-trades', version: 1, defaults: () => ({ id: '', name: '', market: 'nifty', wk: '', created: 0, ended: null, trades: [], stops: {} }), migrations: {} };
export const cupsPrefix = 'journal/cups/';

// ---------------------------------------------------------------- one row
export interface Row {
  key: string; book: BookId; /** its number in its own book */ id: number; /** the number that is shown */ no: number;
  /** Where its review is saved. */ note: string; /** "Real", "NIFTY SIM", "Bar Replay", or the competition */ from: string; /** real trades: their portfolio */ pf?: string;
  kind: Kind; symbol: string; name: string; opt?: 'CE' | 'PE'; strike?: number; /** days from entry to expiry */ dte: number | null;
  dir: 1 | -1; qty: number; lots: number | null; entry: number; exit: number;
  /** Points in the trade's direction: of what was traded, and of the index behind an option. */ pts: number; under: number | null;
  cur: string; rate: number; /** ₹ */ gross: number; fees: number;
  at0: number; at1: number; /** its times of day are known */ timed: boolean;
  /** The planned stop in points: of the index for an option with index levels, else of what was traded. */ stop: number | null; r: number | null;
  e: JournalEntryV1 | undefined; t?: ClosedTrade; real?: RealTrade; why: string;
}
export const net = (x: Row, charges: boolean) => x.gross - (charges ? x.fees : 0);
/** The name of the setup, or '' when the trade was not one: CL1, CL2, CL3 or the user's own. */
export const setupOf = (e: JournalEntryV1 | undefined): string => e?.setup || (e?.entryCl ? ENTRY_CL.find(x => x[0] === e.entryCl)?.[1] ?? e.entryCl : '');
export const isSetup = (x: Row) => !!setupOf(x.e);

const r2 = (v: number) => Math.round(v * 100) / 100 || 0, r6 = (v: number) => Math.round(v * 1e6) / 1e6 || 0, DAY = 86_400_000;
const nice = (v: number) => (Number.isInteger(v) ? v.toLocaleString('en-IN') : String(r2(v)));
/** "4 Jun" of a yyyy-mm-dd; with the year when it is asked for. */
export const dayWords = (iso: string, year = false) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MON[m - 1]}${year ? ' ' + y : ''}`; };
export const realName = (t: Pick<RealTrade, 'kind' | 'symbol' | 'opt' | 'expiry'>) => t.kind === 'option' && t.opt ? `${t.symbol} ${nice(t.opt.strike)} ${t.opt.type}` : t.kind === 'future' ? `${t.symbol} FUT${t.expiry ? ' ' + MON[Number(t.expiry.slice(5, 7)) - 1] : ''}` : t.symbol;
/** What a real trade made, in its own money, before charges. */
export const realGross = (t: Pick<RealTrade, 'entry' | 'exit' | 'dir' | 'qty' | 'left' | 'unit'>) => (t.exit == null ? 0 : (t.exit - t.entry) * t.dir * closedQty(t) * (t.unit ?? 1));

/** R of a trade: what it gained for every rupee, or point, that was planned as its loss. */
const rOf = (gain: number | null, stop: number | null | undefined) => (gain == null || !stop || !(stop > 0) ? null : r2(gain / stop));

export function rowOfReal(t: RealTrade, e: JournalEntryV1 | undefined, no: number): Row | null {
  if (t.exit == null || t.at1 == null) return null; const qty = closedQty(t), pts = r6((t.exit - t.entry) * t.dir);
  const way = t.dir * (t.opt?.type === 'PE' ? -1 : 1), under = t.kind === 'option' && t.u0 != null && t.u1 != null ? r2((t.u1 - t.u0) * way) : null, planned = e?.plannedSlPts && e.plannedSlPts > 0 ? e.plannedSlPts : null;
  // his own way of counting comes first: index points gained ÷ index points planned; without index levels, the prices of what was traded
  const own = t.sl != null && t.sl > 0 ? Math.abs(t.entry - t.sl) : null, stop = planned ?? own, r = planned != null ? rOf(under ?? (t.kind === 'option' ? null : pts), planned) : rOf(pts, own), exp = t.expiry ? Date.parse(t.expiry) : null;
  return { key: 'real:' + t.id, book: 'real', id: t.id, no, note: realNotes + t.id, from: 'Real', pf: pfOf(t), kind: t.kind, symbol: t.symbol, name: realName(t), opt: t.kind === 'option' ? t.opt?.type : undefined, strike: t.opt?.strike, dte: exp == null ? null : Math.max(0, Math.round((exp - Date.parse(dayOf(t.at0, 'Asia/Kolkata'))) / DAY)),
    dir: t.dir, qty, lots: t.lot ? r6(qty / t.lot) : t.kind === 'forex' || t.kind === 'other' || t.kind === 'commodity' ? qty : null, entry: t.entry, exit: t.exit, pts, under, cur: t.cur, rate: t.rate, gross: r2(realGross(t) * t.rate), fees: r2(t.fees * t.rate), at0: t.at0, at1: t.at1, timed: !t.dayOnly, stop, r, e, real: t, why: '' };
}

/** A closed trade of the simulator (SIM, Bar Replay or a competition). near: a moment close to its own, for the years its stamps leave out. */
export function rowOfSim(t: ClosedTrade, o: { book: 'sim' | 'multi' | 'test'; key: string; note: string; from: string; market: MarketId; e: JournalEntryV1 | undefined; stop?: number; no?: number; near?: number; exp?: Expiries }): Row {
  const def = MARKETS[o.market] ?? MARKETS.nifty, fut = t.inst?.type === 'FUT' || !t.inst && !/ [CP]E$/.test(t.name), type = t.inst?.type === 'CE' || t.inst?.type === 'PE' ? t.inst.type : / PE$/.test(t.name) ? 'PE' : / CE$/.test(t.name) ? 'CE' : undefined, near = o.near ?? Date.now() + 366 * DAY;
  const at0 = t.at0 ?? momentOf(t.openedAt, def.zone, near) ?? 0, at1 = t.at1 ?? momentOf(t.closedAt, def.zone, near) ?? at0, stop = o.e?.plannedSlPts ?? o.stop ?? null, gain = rPts(t), exp = !fut && t.inst?.exp != null ? o.exp?.[t.inst.exp] : undefined;
  return { key: o.key, book: o.book, id: t.id, no: o.no ?? t.id, note: o.note, from: o.from, kind: def.money === '$' ? 'other' : fut ? 'future' : 'option', symbol: def.name, name: t.name, opt: fut ? undefined : type, strike: t.inst?.K, dte: exp ? Math.max(0, Math.round((Date.parse(exp) - Date.parse(dayOf(at0, def.zone))) / DAY)) : null,
    dir: t.dir > 0 ? 1 : -1, qty: t.qty, lots: t.lots, entry: t.entry, exit: t.exit, pts: t.pts, under: fut ? null : niftyPts(t), cur: def.money === '$' ? '$' : '₹', rate: t.rate ?? 1, gross: t.gross, fees: t.charges ?? 0, at0, at1, timed: true, stop, r: rOf(gain, stop), e: o.e, t, why: t.exitWhy };
}
/** Whether a trade gains when its index rises: for "with the market" and "against it". */
export const wayOf = (x: Row) => (x.t ? niftyDir(x.t) : x.dir * (x.opt === 'PE' ? -1 : 1));

// ---------------------------------------------------------------- what is shown
export interface Filter {
  /** Real Trades: only setup trades. */ setup: boolean;
  /** yyyy-mm-dd, both included, in the zone the user reads; null: no limit. */ from: string | null; to: string | null;
  kind: Kind | ''; symbol: string; side: '' | 'long' | 'short' | 'CE' | 'PE'; /** one setup by name; '-': trades without one */ name: string; /** one competition, SIM or Bar Replay */ source: string; todo: boolean;
}
export const NO_FILTER: Filter = { setup: false, from: null, to: null, kind: '', symbol: '', side: '', name: '', source: '', todo: false };
/** The day (yyyy-mm-dd) of a moment, as the clocks of a zone show it. */
export const dayOf = (ms: number, zone: string) => { const w = wallOf(zone, ms); return `${w.y}-${two(w.mo)}-${two(w.d)}`; };
/** The trades that a filter lets through. A trade belongs to the day it was closed: that is when its money was made or lost. */
export function sift(rows: Row[], f: Filter, zone: string): Row[] {
  return rows.filter(x => (!f.setup || isSetup(x)) && (!f.kind || x.kind === f.kind) && (!f.symbol || x.symbol === f.symbol) && (!f.source || x.from === f.source) && (!f.name || (f.name === '-' ? !isSetup(x) : setupOf(x.e) === f.name)) && (!f.todo || !x.e?.reviewedAt)
    && (!f.side || (f.side === 'long' ? x.dir > 0 : f.side === 'short' ? x.dir < 0 : x.opt === f.side)) && (!(f.from || f.to) || (d => (!f.from || d >= f.from) && (!f.to || d <= f.to))(dayOf(x.at1, zone))));
}
export type Span = 'all' | 'week' | 'month' | '30' | '90' | 'year';
export const SPANS: [Span, string][] = [['all', 'All time'], ['week', 'This week'], ['month', 'This month'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['year', 'This year']];
/** The first day of a span that ends now (for simulated markets: at their latest trade). */
export function spanFrom(span: Span, now: number, zone: string): string | null {
  const w = wallOf(zone, now), at = (y: number, mo: number, d: number) => dayOf(utcOf(zone, y, mo, d, 720), zone);
  return span === 'all' ? null : span === 'week' ? dayOf(now - ((w.wd + 6) % 7) * DAY, zone) : span === 'month' ? at(w.y, w.mo, 1) : span === 'year' ? at(w.y, 1, 1) : dayOf(now - (Number(span) - 1) * DAY, zone);
}

// ---------------------------------------------------------------- for Google Sheets and Excel
const cell = (v: unknown) => { const s = v == null ? '' : String(v), safe = typeof v === 'string' && /^[=+@\t]|^-(?![\d.])/.test(s) ? "'" + s : s; return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe; };      // words that begin like a formula stay words
/** The trades that are shown, with their reviews, the oldest first. zone: whose clocks the times are written by. */
export function rowsCsv(rows: Row[], charges: boolean, zone: string): string {
  const at = (ms: number, timed: boolean) => { const w = wallOf(zone, ms); return `${w.y}-${two(w.mo)}-${two(w.d)}${timed ? ` ${two(w.h)}:${two(w.mi)}` : ''}`; };
  const parts = rows.some(x => x.t?.fees), own = rows.some(x => x.cur !== '₹');
  const head = ['Trade', 'From', 'Kind', 'Symbol', 'Name', 'Side', 'Lots', 'Quantity', 'Opened', 'Closed', 'Entry', 'Exit', 'Points', ...(own ? ['Money', 'Rs for one', 'Gross in that money'] : []), 'Gross Rs', 'Charges Rs', charges ? 'Net Rs (after charges)' : 'Net Rs (before charges)', 'Index at entry', 'Index at exit', 'Index points', 'Planned stop (points)', 'R', 'Setup', 'Rules followed', 'Verdict', 'Loss category', 'Psychology', ...ANALYSIS_FIELDS.map(f => f[1]), ...AFTER_FIELDS.map(f => f[1]), 'Notes', 'Picture', 'Exit reason', ...(parts ? FEE_NAMES.map(n => n + ' Rs') : [])];
  const body = [...rows].sort((a, b) => a.at1 - b.at1 || a.no - b.no).map(x => { const e = x.e, n = net(x, charges); return [x.no, x.from, kindOf(x.kind).name, x.symbol, x.name, x.dir > 0 ? 'Long' : 'Short', x.lots ?? '', x.qty, at(x.at0, x.timed), at(x.at1, x.timed), x.entry, x.exit, x.pts, ...(own ? [x.cur, x.cur === '₹' ? '' : x.rate, r2(x.gross / (x.rate || 1))] : []), x.gross, x.fees, r2(n), x.t?.spotIn ?? x.real?.u0 ?? '', x.t?.spotOut ?? x.real?.u1 ?? '', x.under ?? '', x.stop ?? '', x.r ?? '', setupOf(e), e?.rulesFollowed == null ? '' : e.rulesFollowed ? 'Yes' : 'No', verdict(n, e?.rulesFollowed ?? null), e?.category ?? '', (e?.psychology ?? []).join('; '), ...ANALYSIS_FIELDS.map(f => e?.[f[0]] ?? ''), ...AFTER_FIELDS.map(f => e?.[f[0]] ?? ''), e?.notes ?? '', e?.link ?? '', x.why, ...(parts ? FEE_NAMES.map((_, i) => (x.t?.fees ? r2(x.t.fees[i]) : '')) : [])]; });
  return '\uFEFF' + [head, ...body].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
