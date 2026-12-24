// Reads trades from a file (0.54.0): the tradebook of Zerodha Console (every fill of every order), or a list with one trade in each line from another journal, broker or MetaTrader.
// Fills become round trips: from flat to flat is one trade, however many orders it took. The same file read twice adds nothing, and a new file goes on where the last one ended,
// in whatever order the files come. What cannot be understood is said line by line; nothing is guessed in silence.
import { type Fill, type Kind, type RealTrade } from './book';
import { realCharges } from './calc/realCharges';
import { MAIN } from './portfolio';
import { MON, utcOf } from './time';

// ---------------------------------------------------------------- a table out of text
/** Rows of cells. The separator (comma, semicolon or tab) is the one that the first lines use. */
export function readTable(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), head = t.split('\n').slice(0, 5).join('\n'), n = (c: string) => head.split(c).length, sep = [',', ';', '\t'].reduce((a, c) => (n(c) > n(a) ? c : a), ',');
  const out: string[][] = []; let row: string[] = [], cell = '', inQ = false;
  for (let i = 0; i <= t.length; i++) {
    const c = t[i]; if (inQ) { if (c === undefined) inQ = false; else if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else inQ = false; continue; } else { cell += c; continue; } }
    if (c === '"' && !cell.trim()) { cell = ''; inQ = true; } else if (c === sep) { row.push(cell.trim()); cell = ''; } else if (c === '\n' || c === undefined) { row.push(cell.trim()); cell = ''; if (row.some(x => x)) out.push(row); row = []; } else cell += c;
  }
  return out;
}
/** A number as people write it: 1,25,000.50 · ₹1,200 · (450.00) · −12.5 · 1,0850 (a decimal comma). NaN when it is none. */
export function readNumber(s: string | undefined): number {
  if (s == null) return NaN; const minus = /^\(.*\)$/.test(s.trim()) || /^[^\d]*[-−–]/.test(s), t = !s.includes('.') && /\d,(\d{1,2}|\d{4,})\s*$/.test(s) ? s.replace(',', '.') : s, x = t.replace(/[^\d.eE]/g, '').replace(/[eE]+$/, ''); if (!/\d/.test(x)) return NaN; const v = Number(x); return minus ? -v : v;
}

// ---------------------------------------------------------------- dates
/** How the day and the month stand in 04/06/2026: decided once for the whole file. */
export type Order = 'dm' | 'md';
export function orderOf(all: string[]): Order { let md = false; for (const s of all) { const x = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/.exec(s); if (!x) continue; if (Number(x[1]) > 12) return 'dm'; if (Number(x[2]) > 12) md = true; } return md ? 'md' : 'dm'; }
/** A moment. zone: whose clocks the file was written by; time false: it names only a day. */
export function readMoment(s: string | undefined, zone: string, order: Order = 'dm'): { at: number; time: boolean } | null {
  const t = (s ?? '').trim(); if (!t) return null; if (/^\d{13}$/.test(t)) return { at: Number(t), time: true }; if (/^\d{10}$/.test(t)) return { at: Number(t) * 1000, time: true };
  let y = 0, mo = 0, d = 0, rest = '', x = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(.*)$/.exec(t); if (x) { y = +x[1]; mo = +x[2]; d = +x[3]; rest = x[4]; }
  else if ((x = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(.*)$/.exec(t))) { const a = +x[1], b = +x[2]; [d, mo] = order === 'dm' ? [a, b] : [b, a]; y = +x[3]; rest = x[4]; }
  else if ((x = /^(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*[\s,-]+(\d{2,4})(.*)$/.exec(t))) { d = +x[1]; mo = monthNo(x[2]); y = +x[3]; rest = x[4]; }
  else if ((x = /^(?:[A-Za-z]{3,9},?\s+)?([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})(.*)$/.exec(t))) { mo = monthNo(x[1]); d = +x[2]; y = +x[3]; rest = x[4]; } else return null;
  if (y < 100) y += 2000; if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  const c = /(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([AaPp][Mm])?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?/.exec(rest); if (!c) return { at: utcOf(zone, y, mo, d, 0), time: false };
  let h = +c[1]; const mi = +c[2], sec = +(c[3] ?? 0); if (c[4]) h = h % 12 + (/p/i.test(c[4]) ? 12 : 0); if (h > 23 || mi > 59 || sec > 59) return null;
  if (c[5]) { const o = /([+-])(\d{2}):?(\d{2})/.exec(c[5]), off = o ? (o[1] === '-' ? -1 : 1) * (+o[2] * 60 + +o[3]) : 0; return { at: Date.UTC(y, mo - 1, d, h, mi, sec) - off * 60_000, time: true }; }
  return { at: utcOf(zone, y, mo, d, h * 60 + mi) + sec * 1000, time: true };
}
const monthNo = (s: string) => MON.findIndex(m => m.toLowerCase() === s.slice(0, 3).toLowerCase()) + 1;

// ---------------------------------------------------------------- what was traded
/** What one lot is worth per point, for commodities on the MCX whose price is for a smaller unit than the lot. */
const MCX: Record<string, number> = { CRUDEOIL: 100, CRUDEOILM: 10, GOLD: 100, GOLDM: 10, GOLDPETAL: 1, GOLDGUINEA: 1, SILVER: 30, SILVERM: 5, SILVERMIC: 1, NATURALGAS: 1250, NATGASMINI: 250, COPPER: 2500, ZINC: 5000, ZINCMINI: 1000, LEAD: 5000, LEADMINI: 1000, ALUMINIUM: 5000, ALUMINI: 1000 };
/** Units in one lot since 1 January 2026 (December 2026: Fact, exchange and broker lists). Older trades, and shares, are shown in units. */
export const INDEX_LOTS: Record<string, number> = { NIFTY: 65, BANKNIFTY: 30, FINNIFTY: 60, MIDCPNIFTY: 120, NIFTYNXT50: 25, SENSEX: 20 };
const SINCE = Date.UTC(2026, 0, 1);
/** Sizes that a lot had before. They are never assumed: a file that counts in lots has to show by its own result which one it was. */
const PAST_LOTS: Record<string, number[]> = { NIFTY: [75, 25, 50], BANKNIFTY: [35, 30, 15, 25, 20, 40], FINNIFTY: [65, 25, 40], MIDCPNIFTY: [140, 120, 50, 75], NIFTYNXT50: [25, 10], SENSEX: [20, 10] };
const MONEY3 = 'USD|EUR|GBP|JPY|CHF|AUD|NZD|CAD|INR|SGD|HKD|CNH|ZAR|MXN|SEK|NOK|TRY|PLN', COINS = /^(BTC|XBT|ETH|SOL|XRP|BNB|DOGE|ADA|AVAX|LINK|LTC|DOT|MATIC|TON|SHIB)/, INDICES = /^(NAS100|US100|USTEC|NQ100|US30|DJ30|US500|SPX500|SP500|GER40|GER30|DE40|DAX40|UK100|JP225|JPN225|FRA40|EU50|AUS200|HK50|US2000)/;
export interface What { kind: Kind; symbol: string; opt?: RealTrade['opt']; expiry?: string; unit?: number; cur: string }
/** Reads the names that brokers give: NIFTY2660423450PE (a week), NIFTY26JUN23450PE (a month), RELIANCE26JUNFUT, EURUSD, XAUUSD, BTCUSDT, NAS100, CRUDEOIL26JULFUT, INFY. */
export function whatIs(code: string): What {
  const s = code.trim().toUpperCase().replace(/^(NSE|BSE|NFO|BFO|MCX|CDS|OANDA|FX|FOREXCOM|BINANCE|BYBIT|CAPITALCOM|TVC)[:_]/, ''); let x: RegExpExecArray | null;
  if ((x = /^(.+?)(\d{2})([A-Z]{3})(\d+(?:\.\d+)?)(CE|PE)$/.exec(s)) && monthNo(x[3])) return derived(x[1], { opt: { type: x[5] as 'CE' | 'PE', strike: Number(x[4]) } });
  if ((x = /^(.+?)(\d{2})([1-9OND])(\d{2})(\d+(?:\.\d+)?)(CE|PE)$/.exec(s))) { const mo = 'OND'.includes(x[3]) ? 10 + 'OND'.indexOf(x[3]) : +x[3], d = +x[4]; if (d >= 1 && d <= 31 && +x[5] > 0) return derived(x[1], { opt: { type: x[6] as 'CE' | 'PE', strike: Number(x[5]) }, expiry: `20${x[2]}-${String(mo).padStart(2, '0')}-${x[4]}` }); }
  if ((x = /^(.+?)(\d{2})([A-Z]{3})FUT$/.exec(s)) && monthNo(x[3])) return derived(x[1], {});
  if ((x = /^([A-Z][A-Z&-]*)(\d{3,6}(?:\.\d+)?)(CE|PE)$/.exec(s))) return derived(x[1], { opt: { type: x[3] as 'CE' | 'PE', strike: Number(x[2]) } });      // typed by hand: NIFTY24100PE
  if ((x = /^([A-Z]{1,6})\s*(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(s))) return { kind: 'option', symbol: x[1], opt: { type: x[5] === 'C' ? 'CE' : 'PE', strike: Number(x[6]) / 1000 }, expiry: `20${x[2]}-${x[3]}-${x[4]}`, unit: 100, cur: '$' };      // the US exchanges' way
  // "NIFTY 23450 PE", "NIFTY 04 JUN 23450 CE"
  if ((x = /^([A-Z&-]+)\s+(?:.*\s)?(\d+(?:\.\d+)?)\s*(CE|PE|CALL|PUT)$/.exec(s))) return derived(x[1], { opt: { type: x[3][0] === 'C' ? 'CE' : 'PE', strike: Number(x[2]) } });
  if ((x = /^([A-Z&-]+)\s+(?:.*\s)?FUT(URES?)?$/.exec(s))) return derived(x[1], {});
  const bare = s.replace(/[\s/_-]/g, '').replace(/[.#].*$/, ''); if (INDICES.test(bare)) return { kind: 'other', symbol: INDICES.exec(bare)![0], cur: '$' }; if (COINS.test(bare) && /(USD[TC]?|INR)$/.test(bare)) return { kind: 'crypto', symbol: bare, cur: /INR$/.test(bare) ? '₹' : '$' };
  if (/^XAU/.test(bare)) return { kind: 'commodity', symbol: 'XAUUSD', unit: 100, cur: '$' }; if (/^XAG/.test(bare)) return { kind: 'commodity', symbol: 'XAGUSD', unit: 5000, cur: '$' };
  if ((x = new RegExp(`^(${MONEY3})(${MONEY3})`).exec(bare)) && x[1] !== x[2]) return { kind: 'forex', symbol: x[1] + x[2], unit: 100_000, cur: x[2] === 'INR' ? '₹' : x[2] === 'EUR' ? '€' : x[2] === 'GBP' ? '£' : x[2] === 'JPY' ? '¥' : '$' };
  const us = /^(NASDAQ|NYSE|AMEX|ARCA|BATS)[:_](.+)$/.exec(s); return us ? { kind: 'stock', symbol: us[2], cur: '$' } : { kind: 'stock', symbol: s, cur: '₹' };
}
const derived = (u: string, more: Pick<What, 'opt' | 'expiry'>): What => { const symbol = u.trim(), unit = MCX[symbol]; return unit ? { kind: 'commodity', symbol, unit, cur: '₹', ...more } : { kind: more.opt ? 'option' : 'future', symbol, cur: '₹', ...more }; };

// ---------------------------------------------------------------- numbers of trades
/** A number for a text, the same on every device: 53 bits, so it fits where the Journal keeps the number of a trade (cyrb53). */
export function hash53(s: string): number {
  let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return 4294967296 * (2097151 & b) + (a >>> 0) || 1;
}

// ---------------------------------------------------------------- fills into trades
export interface Trip { dir: 1 | -1; qty: number; left: number; entry: number; exit: number | null; at0: number; at1: number | null; fills: Fill[] }
const EPS = 1e-9, avg = (l: [number, number][]) => { const q = l.reduce((a, x) => a + x[0], 0); return Math.round(l.reduce((a, x) => a + x[0] * x[1], 0) / q * 1e6) / 1e6; };
/** The fills of one instrument, from flat to flat. A fill that turns a position around ends one trade and begins the next. */
export function roundTrips(fills: Fill[]): Trip[] {
  const out: Trip[] = []; let pos = 0, IN: [number, number][] = [], OUT: [number, number][] = [], mine: Fill[] = [], last = 0;
  const end = () => { if (!mine.length) return; const qty = IN.reduce((a, x) => a + x[0], 0), gone = OUT.reduce((a, x) => a + x[0], 0); out.push({ dir: mine[0][1], qty: tidy(qty), left: tidy(Math.max(0, qty - gone)), entry: avg(IN), exit: OUT.length ? avg(OUT) : null, at0: mine[0][4], at1: OUT.length ? last : null, fills: mine }); IN = []; OUT = []; mine = []; pos = 0; };
  for (const f of [...fills].sort((a, b) => a[4] - b[4])) {
    let [, side, q] = f; const price = f[3]; if (pos && Math.sign(pos) !== side) { const take = Math.min(q, Math.abs(pos)); OUT.push([take, price]); mine.push(take < q ? [f[0], side, take, price, f[4], f[5]] : f); last = f[4]; pos += side * take; q = tidy(q - take); if (Math.abs(pos) < EPS) end(); if (q < EPS) continue; mine.push([f[0], side, q, price, f[4], f[5]]); IN.push([q, price]); pos = side * q; continue; }
    IN.push([q, price]); mine.push(f); pos += side * q;
  }
  end(); return out;
}
const tidy = (v: number) => Math.round(v * 1e8) / 1e8;
/** How many orders brought it in and out: each pays its brokerage once. */
export const ordersOf = (t: { dir: 1 | -1; fills?: Fill[] }): [number, number] => { const n = (s: number) => new Set((t.fills ?? []).filter(f => f[1] === s).map(f => f[5] || f[0])).size || 1; return [n(t.dir), n(-t.dir)]; };

// ---------------------------------------------------------------- a file
export interface Problem { line: number; why: string }
export interface FileTrades {
  /** fills: a tradebook. trades: one trade in each line. none: neither. */ form: 'fills' | 'trades' | 'none';
  trades: RealTrade[]; /** what the file's own notes column says about a trade, by its number */ notes: Record<number, { setup?: string; notes?: string }>; problems: Problem[]; lines: number; /** the names of its columns, when it was not understood */ head: string[];
  /** The fills that stand in this file, by contract: only its own, not those that were here before (0.55.0). */ refs: Record<string, string[]>;
}
/** o.zone: whose clocks the file was written by. o.usd: ₹ for one $. o.have: the trades of that account that are in the Journal already. o.pf: the portfolio that new trades go into. */
interface Reading { zone: string; usd: number; have: RealTrade[]; now: number; pf?: string }
const key = (s: string) => s.toLowerCase().replace(/&/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const FILL_COLS: Record<string, string[]> = { symbol: ['symbol', 'tradingsymbol', 'trading symbol', 'instrument', 'scrip', 'contract'], date: ['trade date', 'date'], time: ['order execution time', 'execution time', 'trade time', 'fill time', 'time', 'fill timestamp', 'exchange timestamp'], side: ['trade type', 'transaction type', 'type', 'side', 'buy sell'], qty: ['quantity', 'qty', 'filled quantity', 'traded quantity'], price: ['price', 'average price', 'trade price', 'avg price', 'avg'], id: ['trade id', 'trade no', 'trade number', 'fill id', 'execution id'], order: ['order id', 'order no', 'order number'], expiry: ['expiry date', 'expiry'] };
const TRADE_COLS: Record<string, string[]> = {
  symbol: ['symbol', 'instrument', 'ticker', 'scrip', 'stock', 'contract', 'pair', 'market', 'item', 'asset', 'name'], side: ['side', 'direction', 'type', 'position', 'long short', 'buy sell', 'action', 'trade type'], qty: ['quantity', 'qty', 'size', 'volume', 'lots', 'lot', 'units', 'shares', 'contracts', 'amount', 'position size'],
  entry: ['entry price', 'average entry', 'avg entry', 'avg entry price', 'average entry price', 'entry', 'open price', 'opening price', 'buy price', 'avg buy price', 'price'], exit: ['exit price', 'average exit', 'avg exit', 'avg exit price', 'average exit price', 'exit', 'close price', 'closing price', 'sell price', 'avg sell price', 'price 2'],
  at0: ['entry time', 'entry date', 'open time', 'open date', 'opening time', 'opened at', 'opened', 'opened on', 'start date', 'start time', 'date opened', 'entry datetime', 'open datetime', 'date', 'trade date'], at1: ['exit time', 'exit date', 'close time', 'close date', 'closing time', 'closed at', 'closed', 'closed on', 'end date', 'end time', 'date closed', 'exit datetime', 'close datetime'],
  pnl: ['pnl', 'pl', 'p l', 'profit', 'profit loss', 'gross pnl', 'gross pl', 'realized pnl', 'realised pnl', 'realized pl', 'realised pl', 'net pnl', 'net pl', 'net profit', 'profit usd', 'result', 'gross profit'], fees: ['fees', 'fee', 'charges', 'commission', 'commissions', 'brokerage', 'total fees', 'total charges'], swap: ['swap', 'swaps'],
  sl: ['stop loss', 'sl', 's l', 'stop', 'stoploss', 'initial stop'], tp: ['take profit', 'tp', 't p', 'target', 'takeprofit'], setup: ['setup', 'strategy', 'playbook', 'tag', 'tags', 'setups'], notes: ['notes', 'note', 'comment', 'comments', 'remarks'], expiry: ['expiry date', 'expiry', 'expiration']
};
type Cols = Record<string, number>;
const columns = (head: string[], want: Record<string, string[]>): Cols => { const H: string[] = []; for (const h of head.map(key)) { let n = 2, k = h; while (H.includes(k)) k = `${h} ${n++}`; H.push(k); } const out: Cols = {}, used = new Set<number>(); for (const [k, names] of Object.entries(want)) for (const w of names) { const i = H.indexOf(w); if (i >= 0 && !used.has(i)) { out[k] = i; used.add(i); break; } } return out; };
const sideOf = (s: string): 1 | -1 | 0 => (/^\s*(b|buy|bought|long|l)\b/i.test(s) ? 1 : /^\s*(s|sell|sold|short)\b/i.test(s) ? -1 : 0);

export function readFile(text: string, o: Reading): FileTrades {
  const T = readTable(text), none = (head: string[] = []): FileTrades => ({ form: 'none', trades: [], notes: {}, problems: [], lines: 0, head, refs: {} }); if (T.length < 2) return none(T[0]);
  // the names of the columns stand in the first line, or (MetaTrader, reports) a little further down
  for (let i = 0; i < Math.min(15, T.length - 1); i++) {
    const F = columns(T[i], FILL_COLS); if (F.symbol != null && F.side != null && F.qty != null && F.price != null && (F.id != null || F.order != null) && (F.time != null || F.date != null)) return fills(T, i, F, o);
    const C = columns(T[i], TRADE_COLS); if (C.at1 == null && C.at0 != null) C.at1 = C.at0; if (C.symbol != null && C.entry != null && C.exit != null && C.at1 != null && (C.qty != null || C.pnl != null)) return lines(T, i, C, o);
  }
  return none(T.slice(0, 15).reduce((a, r) => (r.length > a.length ? r : a), []));
}
const rateOf = (cur: string, usd: number) => (cur === '₹' ? 1 : usd);

function fills(T: string[][], h: number, C: Cols, o: Reading): FileTrades {
  const problems: Problem[] = [], rows = T.slice(h + 1), order = orderOf(rows.map(r => r[C.time ?? C.date] ?? '')), by = new Map<string, { fills: Fill[]; expiry?: string; dayOnly?: boolean }>();
  rows.forEach((r, i) => {
    const line = h + i + 2, code = (r[C.symbol] ?? '').trim().toUpperCase(), side = sideOf(r[C.side] ?? ''), qty = Math.abs(readNumber(r[C.qty])), price = readNumber(r[C.price]), when = C.time != null ? readMoment(r[C.time], o.zone, order) : null, day = C.date != null ? readMoment(r[C.date], o.zone, order) : null; if (!code && !(qty > 0)) return;
    // only the time of the day stands in the time column: it belongs to the date column
    const clock = !when && day && C.time != null ? readMoment(`${new Date(day.at + 43_200_000).toISOString().slice(0, 10)} ${r[C.time]}`, o.zone) : null, at = clock?.time ? clock : when ?? day; if (!code || !side || !(qty > 0) || !(price >= 0) || !at) { problems.push({ line, why: !code ? 'no symbol' : !side ? 'neither buy nor sell' : !(qty > 0) ? 'no quantity' : !(price >= 0) ? 'no price' : 'the date could not be read' }); return; }
    const m = by.get(code) ?? { fills: [] }, d8 = new Date(at.at + 330 * 60_000).toISOString().slice(0, 10).replace(/-/g, ''), id = (C.id != null && r[C.id]) || `${r[C.order]}/${qty}/${price}`, exp = C.expiry != null ? readMoment(r[C.expiry], o.zone, order) : null;
    m.fills.push([`${d8}-${id}`, side, qty, price, at.at, (C.order != null && r[C.order]) || '']); if (exp) m.expiry = new Date(exp.at + 43_200_000).toISOString().slice(0, 10); if (!at.time) m.dayOnly = true; by.set(code, m);
  });
  const trades: RealTrade[] = []; for (const [code, m] of by) trades.push(...tradesOf(code, m.fills, o, m)); return { form: 'fills', trades: trades.sort((a, b) => a.at0 - b.at0 || a.id - b.id), notes: {}, problems, lines: rows.length, head: T[h], refs: Object.fromEntries([...by].map(([code, m]) => [code, [...new Set(m.fills.map(f => f[0]))]])) };
}
/** The fills behind a trade, also when its numbers were typed over since. */
export const fillsOf = (t: Pick<RealTrade, 'fills' | 'read'>): Fill[] => t.fills ?? t.read ?? [];
/** Every fill that these trades hold, by its number; whole again where one lies in two of them, because it closed one position and opened the next. */
export function wholeFills(trades: RealTrade[]): Map<string, Fill> {
  const out = new Map<string, Fill>(); for (const t of trades) for (const f of fillsOf(t)) { const had = out.get(f[0]); out.set(f[0], had ? [f[0], f[1], tidy(had[2] + f[2]), f[3], f[4], f[5]] : f); } return out;
}
/** Everything that is known about one instrument, old fills and new ones, as trades. */
function tradesOf(code: string, more: Fill[], o: Reading, x: { expiry?: string; dayOnly?: boolean }): RealTrade[] {
  const old = o.have.filter(t => t.code === code), all = wholeFills(old); for (const f of more) if (!all.has(f[0])) all.set(f[0], f); return buildTrades(code, all, old, o, x);
}
const alike = (a: Fill[], b: Fill[]) => a.length === b.length && a.every((f, i) => f[0] === b[i][0] && f[2] === b[i][2]);
/** The trades that these fills make. old: what the Journal has of the instrument; a trade that is made of the same fills stays the very same, and what he wrote about one that changed stays with it. */
export function buildTrades(code: string, all: Map<string, Fill>, old: RealTrade[], o: { usd: number; now: number; pf?: string }, x: { expiry?: string; dayOnly?: boolean } = {}): RealTrade[] {
  const w = whatIs(code), expiry = x.expiry ?? w.expiry ?? old.find(t => t.expiry)?.expiry, lot = INDEX_LOTS[w.symbol];
  return roundTrips([...all.values()]).map(p => {
    const first = p.fills[0], id = hash53(code + '|' + first[0] + (first[2] < all.get(first[0])![2] ? '|turn' : '')), was = old.find(t => t.id === id), new26 = p.at0 >= SINCE;
    if (was && (!fillsOf(was).length || alike(fillsOf(was), p.fills))) return was;      // typed over by hand (0.54.0 kept no fills then), or nothing new
    const mine = new Set(p.fills.map(f => f[0])), from = was ?? old.find(t => fillsOf(t).length && mine.has(fillsOf(t)[0][0])), pf = from ? from.pf : o.pf === MAIN ? undefined : o.pf, t: RealTrade = { id, kind: w.kind, symbol: w.symbol, ...(w.opt ? { opt: w.opt } : {}), ...(expiry && w.kind !== 'stock' ? { expiry } : {}), dir: p.dir, qty: p.qty, ...(p.left > EPS && p.exit != null ? { left: p.left } : {}),
      ...((w.kind === 'option' || w.kind === 'future') && lot && new26 && Number.isInteger(tidy(p.qty / lot)) ? { lot } : {}), ...(w.unit ? { unit: w.unit } : {}), entry: p.entry, exit: p.exit, at0: p.at0, at1: p.at1, ...(x.dayOnly || from?.dayOnly ? { dayOnly: true as const } : {}), cur: w.cur, rate: from?.rate ?? rateOf(w.cur, o.usd), fees: 0, code, fills: p.fills, ...(pf ? { pf } : {}), ...(from?.into ? { into: from.into } : {}), saved: o.now };
    t.fees = realCharges({ ...t, qty: t.qty - (t.left ?? 0), orders: ordersOf(t) })?.total ?? 0; if (from) for (const k of ['sl', 'tp', 'u0', 'u1'] as const) if (from[k] != null) t[k] = from[k];
    if (was?.own) { t.own = true; t.fees = was.fees; } return t;
  });
}

function lines(T: string[][], h: number, C: Cols, o: Reading): FileTrades {
  const problems: Problem[] = [], notes: FileTrades['notes'] = {}, rows = T.slice(h + 1), order = orderOf(rows.flatMap(r => [r[C.at0] ?? '', r[C.at1] ?? ''])), trades: RealTrade[] = [], seen = new Map<string, number>(), lotsCol = C.qty != null && /^lots?$/.test(key(T[h][C.qty]));
  rows.forEach((r, i) => {
    const line = h + i + 2, code = (r[C.symbol] ?? '').trim(), entry = readNumber(r[C.entry]), exit = readNumber(r[C.exit]), pnl = C.pnl != null ? readNumber(r[C.pnl]) : NaN, a0 = C.at0 != null ? readMoment(r[C.at0], o.zone, order) : null, a1 = readMoment(r[C.at1], o.zone, order); if (!code || /^(total|balance|deposit|withdrawal|credit)/i.test(code)) return;
    let side = C.side != null ? sideOf(r[C.side] ?? '') : 0; if (C.side != null && /balance|credit|deposit/i.test(r[C.side] ?? '')) return; if (!side && Number.isFinite(pnl) && pnl && exit !== entry) side = Math.sign(pnl) === Math.sign(exit - entry) ? 1 : -1;
    let qty = C.qty != null ? Math.abs(readNumber(r[C.qty])) : NaN; const w = whatIs(code), move = (exit - entry) * side; if (!(qty > 0) && Number.isFinite(pnl) && move) qty = tidy(pnl / move);
    if (!(entry >= 0) || !(exit >= 0) || !a1 || !side || !(qty > 0)) { problems.push({ line, why: !(entry >= 0) ? 'no entry price' : !(exit >= 0) ? 'no exit price' : !a1 ? 'the date could not be read' : !side ? 'neither long nor short' : 'no quantity' }); return; }
    const size = w.kind === 'option' || w.kind === 'future' ? INDEX_LOTS[w.symbol] : undefined, new26 = a1.at >= SINCE; let lot: number | undefined;
    if (size && lotsCol) { const says = Number.isFinite(pnl) && move ? pnl / (move * qty) : 0; lot = new26 ? size : PAST_LOTS[w.symbol].map(l => ({ l, off: Math.abs(says / l - 1) })).sort((a, b) => a.off - b.off).find(x => x.off < 0.12)?.l; if (!lot) { problems.push({ line, why: 'before 2026 a lot had another size: write this trade by hand' }); return; } qty = tidy(qty * lot); } else if (size && new26 && Number.isInteger(tidy(qty / size))) lot = size;
    // what the file says it made tells what a point is worth (forex and CFDs are counted in lots)
    let unit = w.unit, cur = w.cur; const cross = w.kind === 'forex' && w.cur !== '$' && w.cur !== '₹'; if (Number.isFinite(pnl) && Math.abs(move * qty) > 0) { const u = pnl / (move * qty), known = unit ?? 1; if (cross) { cur = '$'; unit = tidy(Math.abs(u)); } else if (u / known > 1.5 || (u > 0 && u / known < 0.67)) { const round = Number(u.toPrecision(2)); unit = Math.abs(u / round - 1) < 0.02 ? round : tidy(u); } }
    else if (cross) { problems.push({ line, why: `the result of ${w.symbol} in $ does not stand in the file` }); return; }
    const fees = Math.abs((C.fees != null && readNumber(r[C.fees])) || 0) + (C.swap != null ? -(readNumber(r[C.swap]) || 0) : 0), at0 = a0?.at ?? a1.at, base = `${code}|${at0}|${a1.at}|${side}|${qty}|${entry}|${exit}`, n = (seen.get(base) ?? 0) + 1; seen.set(base, n); const exp = C.expiry != null ? readMoment(r[C.expiry], o.zone, order) : null;
    const id = hash53('line|' + base + (n > 1 ? '|' + n : '')), sl = C.sl != null ? readNumber(r[C.sl]) : NaN, tp = C.tp != null ? readNumber(r[C.tp]) : NaN, t: RealTrade = { id, kind: w.kind, symbol: w.symbol, ...(w.opt ? { opt: w.opt } : {}), ...(exp ? { expiry: new Date(exp.at + 43_200_000).toISOString().slice(0, 10) } : w.expiry ? { expiry: w.expiry } : {}), dir: side as 1 | -1, qty, ...(lot ? { lot } : {}), ...(unit && unit !== 1 ? { unit } : {}), entry, exit, at0: Math.min(at0, a1.at), at1: Math.max(at0, a1.at), ...(!a1.time || (a0 && !a0.time) ? { dayOnly: true as const } : {}), cur, rate: rateOf(cur, o.usd), fees: 0, ...(sl > 0 ? { sl } : {}), ...(tp > 0 ? { tp } : {}), ...(o.pf && o.pf !== MAIN ? { pf: o.pf } : {}), saved: o.now };
    if (C.fees != null && fees) { t.fees = tidy(fees); t.own = true; } else t.fees = realCharges(t)?.total ?? 0; trades.push(o.have.find(x => x.id === id) ?? t); const setup = C.setup != null ? (r[C.setup] ?? '').trim() : '', note = C.notes != null ? (r[C.notes] ?? '').trim() : ''; if (setup || note) notes[id] = { ...(setup ? { setup } : {}), ...(note ? { notes: note } : {}) };
  });
  return { form: 'trades', trades: trades.sort((a, b) => a.at0 - b.at0 || a.id - b.id), notes, problems, lines: rows.length, head: T[h], refs: {} };
}
/** What reading a file would change: new trades, trades that go on (closed now, or closed further), trades that are there already, and trades that fall away because the file completes them. */
export function compare(f: FileTrades, have: RealTrade[]): { add: RealTrade[]; change: RealTrade[]; same: number; drop: RealTrade[] } {
  const by = new Map(have.map(t => [t.id, t])), ids = new Set(f.trades.map(t => t.id)), codes = new Set(f.form === 'fills' ? f.trades.map(t => t.code) : []);
  return { add: f.trades.filter(t => !by.has(t.id)), change: f.trades.filter(t => by.has(t.id) && by.get(t.id) !== t), same: f.trades.filter(t => by.get(t.id) === t).length, drop: have.filter(t => t.code && fillsOf(t).length > 0 && codes.has(t.code) && !ids.has(t.id)) };
}
