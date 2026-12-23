// Paper journal (R4): the user's review of each closed trade, and the numbers across trades.
// Terms are the user's own (PDA, CL1 = ST, CL2 = ST + Re, CL3 = ST + 2Re, HTF Friction, Gann Box...).
import { FEE_NAMES } from './calc/charges';
import type { DocDef } from './storage/docs';
import type { ClosedTrade } from './data/SimSource';

export const LOSS_CATEGORIES = ['Valid Loss', 'Execution Error', 'Context Error', 'Bias Error', 'PDA Hierarchy Error', 'Friction Error',
  'Confirmation Error', 'Risk Error', 'Rule Violation'] as const;
export const PSYCHOLOGY = ['Hesitation', 'Early entry', 'Chase', 'Skip', 'SL move', 'Revenge', 'FOMO', 'Early close', 'Interference'] as const;
export const ENTRY_CL = [['CL1', 'CL1 · ST'], ['CL2', 'CL2 · ST + Re'], ['CL3', 'CL3 · ST + 2Re']] as const;
/** The user's Trade Analysis Order (text fields, in this order). */
export const ANALYSIS_FIELDS = [
  ['bias', 'Bias'], ['objective', 'Market Objective (Origin PDA → Target PDA)'], ['htfPda', 'HTF PDA'], ['structure', 'Market Structure'],
  ['context', 'Context'], ['hierarchy', 'PDA Hierarchy'], ['friction', 'HTF Friction'], ['gann', 'Gann Box']
] as const;
export const AFTER_FIELDS = [['risk', 'Risk'], ['execution', 'Execution'], ['outcome', 'Outcome'], ['learning', 'Learning']] as const;

export interface JournalEntryV1 {
  tradeId: number;
  bias: string; objective: string; htfPda: string; structure: string; context: string; hierarchy: string; friction: string; gann: string;
  entryCl: '' | 'CL1' | 'CL2' | 'CL3';
  risk: string; execution: string; outcome: string; learning: string;
  /** Planned stop in NIFTY points (the user backtests in index points). */
  plannedSlPts: number | null;
  rulesFollowed: boolean | null;
  category: '' | (typeof LOSS_CATEGORIES)[number];
  psychology: string[];
  notes: string;
  reviewedAt: string | null;
}

export const JOURNAL_ENTRY: DocDef<JournalEntryV1> = {
  schema: 'journal-entry',
  version: 1,
  defaults: () => ({ tradeId: 0, bias: '', objective: '', htfPda: '', structure: '', context: '', hierarchy: '', friction: '', gann: '', entryCl: '',
    risk: '', execution: '', outcome: '', learning: '', plannedSlPts: null, rulesFollowed: null, category: '', psychology: [], notes: '', reviewedAt: null }),
  migrations: {}
};

/** One row per reviewed trade: journal/paper/<world>/<trade id>. A world = one seed started at one time. */
export const worldKey = (seed: number, createdAt: string) => `${seed}-${createdAt.replace(/[^0-9]/g, '').slice(0, 14)}`;
export const journalPrefix = (wk: string) => `journal/paper/${wk}/`;
export const journalPath = (wk: string, tradeId: number) => `${journalPrefix(wk)}${tradeId}`;

export const netOf = (t: ClosedTrade, withCharges: boolean) => t.gross - (withCharges && t.charges != null ? t.charges : 0);

/** +1 when the trade gains as NIFTY rises (long CE, long FUT, short PE), −1 otherwise. */
export function niftyDir(t: ClosedTrade): number {
  const type = t.inst?.type ?? (/ PE$/.test(t.name) ? 'PE' : / CE$/.test(t.name) ? 'CE' : 'FUT');
  return (type === 'PE' ? -1 : 1) * t.dir;
}
/** NIFTY points the trade's direction gained (null when the levels were not recorded). */
export function niftyPts(t: ClosedTrade): number | null {
  if (t.spotIn == null || t.spotOut == null) return null;
  return Math.round((t.spotOut - t.spotIn) * niftyDir(t) * 100) / 100 || 0;   // || 0: no −0
}
/** The NIFTY stop planned when a trade was opened, in points (0.28.0): from the patch linked to it, which keeps the entry and the
 *  stop of that moment. Trades without a planned stop, or older than 0.28.0, have none; a value typed in the review always wins. */
export function plannedStops(trades: ClosedTrade[], drawings: { patch?: { pos?: { key: string; in?: number; sl?: number; n?: number } } }[]): Record<number, number> {
  const by = new Map<string, number>(), no = new Map<string, number>(), out: Record<number, number> = {};
  for (const d of drawings) { const p = d.patch?.pos; if (p?.in != null && p.sl != null) { const v = Math.round(Math.abs(p.in - p.sl) * 100) / 100; by.set(p.key + '@' + p.in, v); if (p.n) no.set(p.key + '#' + p.n, v); } }
  if (by.size) for (const t of trades) {
    const fut = t.inst?.type === 'FUT', own = fut && t.pn ? no.get(`FUT#${t.pn}`) : undefined; if (own) { out[t.id] = own; continue; }      // futures and NAS100 (0.43.0): the patch knows the number of its trade
    if (!t.inst || fut || t.spotIn == null) continue;
    const pts = by.get(`${t.inst.exp}|${t.inst.K}|${t.inst.type}@${t.spotIn}`); if (pts) out[t.id] = pts;
  }
  return out;
}
/** The reviews with the planned stops filled in where the review has none (for the numbers; nothing is saved). */
export function withStops(entries: Record<number, JournalEntryV1 | undefined>, stops: Record<number, number>): Record<number, JournalEntryV1 | undefined> {
  const ids = Object.keys(stops).map(Number).filter(id => entries[id]?.plannedSlPts == null); if (!ids.length) return entries;
  const out = { ...entries }; for (const id of ids) out[id] = { ...(entries[id] ?? { ...JOURNAL_ENTRY.defaults(), tradeId: id }), plannedSlPts: stops[id] };
  return out;
}

/** The points that count for R: futures (and NAS100) by their own prices, options by what NIFTY did. */
export const rPts = (t: ClosedTrade): number | null => (t.inst?.type === 'FUT' ? t.pts : niftyPts(t));
export function rMultiple(t: ClosedTrade, e: JournalEntryV1 | undefined): number | null {
  const pts = rPts(t), sl = e?.plannedSlPts;
  return pts == null || !sl || sl <= 0 ? null : Math.round(pts / sl * 100) / 100 || 0;
}

/** The user's Win rule: a win made by breaking a rule does not validate the rule change. */
export function verdict(net: number, rulesFollowed: boolean | null): string {
  if (rulesFollowed === null) return '';
  if (rulesFollowed) return net > 0 ? 'Valid win' : 'Valid but unsuccessful';
  return net > 0 ? 'Profitable, but the rule change is not validated' : 'Rule violation';
}

export interface JournalStats {
  trades: number; wins: number; losses: number; winRate: number | null; net: number; avgWin: number | null; avgLoss: number | null;
  profitFactor: number | null; expectancy: number | null; maxLossStreak: number; currentLossStreak: number;
  reviewed: number; rTrades: number; totalR: number | null; avgR: number | null; charges: number;
}

/** trades: newest first (as the paper account keeps them). */
export function journalStats(trades: ClosedTrade[], entries: Record<number, JournalEntryV1 | undefined>, withCharges: boolean): JournalStats {
  const chrono = [...trades].reverse();
  let wins = 0, losses = 0, sumW = 0, sumL = 0, net = 0, streak = 0, maxStreak = 0, reviewed = 0, rN = 0, rSum = 0, charges = 0;
  for (const t of chrono) {
    const n = netOf(t, withCharges); net += n; charges += t.charges ?? 0;
    if (n > 0) { wins++; sumW += n; streak = 0; } else { losses++; sumL += n; streak++; maxStreak = Math.max(maxStreak, streak); }
    const e = entries[t.id]; if (e?.reviewedAt) reviewed++;
    const r = rMultiple(t, e); if (r != null) { rN++; rSum += r; }
  }
  const n = chrono.length;
  return {
    trades: n, wins, losses, winRate: n ? wins / n : null, net, avgWin: wins ? sumW / wins : null, avgLoss: losses ? sumL / losses : null,
    profitFactor: sumL < 0 ? sumW / -sumL : null, expectancy: n ? net / n : null, maxLossStreak: maxStreak, currentLossStreak: streak,
    reviewed, rTrades: rN, totalR: rN ? Math.round(rSum * 100) / 100 : null, avgR: rN ? Math.round(rSum / rN * 100) / 100 : null, charges
  };
}

/** 95% range of a win rate for this many trades (Wilson score interval): 18 wins in 30 trades = 42–75%. */
export function winRange(wins: number, n: number, z = 1.96): [number, number] | null {
  if (n <= 0) return null;
  const p = wins / n, z2 = z * z, den = 1 + z2 / n, c = (p + z2 / (2 * n)) / den, h = z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / den;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
/** Fewer trades than this: a row is marked "few trades" (at 30 trades a 60% win rate is still 42–75%). */
export const FEW_TRADES = 30;

/** One row of the journal's breakdown (0.25.0): the numbers of the trades in one group. */
export interface GroupRow {
  key: string; label: string; trades: number; wins: number; winRate: number | null; range: [number, number] | null;
  net: number; perTrade: number | null; profitFactor: number | null; avgR: number | null; rTrades: number;
  /** Sum of the losing trades (negative or 0). */
  lost: number;
}
type Pair = { t: ClosedTrade; e: JournalEntryV1 | undefined };
function groupRow(key: string, label: string, list: Pair[], withCharges: boolean): GroupRow {
  let wins = 0, sumW = 0, sumL = 0, rN = 0, rSum = 0;
  for (const { t, e } of list) {
    const n = netOf(t, withCharges); if (n > 0) { wins++; sumW += n; } else sumL += n;
    const r = rMultiple(t, e); if (r != null) { rN++; rSum += r; }
  }
  const n = list.length, net = sumW + sumL;
  return { key, label, trades: n, wins, winRate: n ? wins / n : null, range: winRange(wins, n), net, perTrade: n ? net / n : null,
    profitFactor: sumL < 0 ? sumW / -sumL : null, avgR: rN ? Math.round(rSum / rN * 100) / 100 : null, rTrades: rN, lost: sumL };
}
const pairs = (trades: ClosedTrade[], entries: Record<number, JournalEntryV1 | undefined>): Pair[] => trades.map(t => ({ t, e: entries[t.id] }));

/** By entry type: CL1 · ST, CL2 · ST + Re, CL3 · ST + 2Re (always shown), and Not marked (when there are such trades). */
export function bySetup(trades: ClosedTrade[], entries: Record<number, JournalEntryV1 | undefined>, withCharges: boolean): GroupRow[] {
  const all = pairs(trades, entries);
  const rows = ENTRY_CL.map(([k, l]) => groupRow(k, l, all.filter(p => p.e?.entryCl === k), withCharges));
  const none = all.filter(p => !p.e?.entryCl);
  return none.length ? [...rows, groupRow('', 'Not marked', none, withCharges)] : rows;
}
/** By "Rules followed?": Yes, No, and Not marked (when there are such trades). */
export function byRules(trades: ClosedTrade[], entries: Record<number, JournalEntryV1 | undefined>, withCharges: boolean): GroupRow[] {
  const all = pairs(trades, entries);
  const rows = [groupRow('yes', 'Rules followed', all.filter(p => p.e?.rulesFollowed === true), withCharges),
    groupRow('no', 'Rules not followed', all.filter(p => p.e?.rulesFollowed === false), withCharges)];
  const none = all.filter(p => p.e?.rulesFollowed == null);
  return none.length ? [...rows, groupRow('', 'Not marked', none, withCharges)] : rows;
}
/** Each loss category (not Valid Loss) and psychology tag that was used: its trades, the most costly first. */
export function byMistake(trades: ClosedTrade[], entries: Record<number, JournalEntryV1 | undefined>, withCharges: boolean): GroupRow[] {
  const all = pairs(trades, entries), rows: GroupRow[] = [];
  for (const c of LOSS_CATEGORIES) if (c !== 'Valid Loss') { const l = all.filter(p => p.e?.category === c); if (l.length) rows.push(groupRow('cat:' + c, c, l, withCharges)); }
  for (const g of PSYCHOLOGY) { const l = all.filter(p => p.e?.psychology?.includes(g)); if (l.length) rows.push(groupRow('psy:' + g, g, l, withCharges)); }
  return rows.sort((a, b) => a.lost - b.lost || b.trades - a.trades);
}

const csvCell = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
/** All trades with their review, oldest first, for Google Sheets or Excel. */
export function journalCsv(trades: ClosedTrade[], entries: Record<number, JournalEntryV1 | undefined>, withCharges: boolean, no: (t: ClosedTrade) => number = t => t.id, name = 'NIFTY'): string {
  const usd = trades.some(t => t.usd != null);                 // a market priced in $: its result in $ and the rate (0.43.0)
  const head = ['Trade', 'Opened (sim)', 'Closed (sim)', 'Instrument', 'Side', 'Lots', 'Qty', 'Entry', 'Exit', 'Premium pts', 'Gross Rs', 'Charges Rs',
    withCharges ? 'Net Rs (after charges)' : 'Net Rs (before charges)', `${name} in`, `${name} out`, `${name} pts`, `Planned SL (${name} pts)`, 'R',
    'Rules followed', 'Verdict', 'Loss category', 'Entry CL', 'Psychology', ...ANALYSIS_FIELDS.map(f => f[1]), ...AFTER_FIELDS.map(f => f[1]), 'Notes', 'Exit reason', ...FEE_NAMES.map(n => n + ' Rs'), ...(usd ? ['Gross $', 'Rs for one $'] : [])];
  const rows = [...trades].reverse().map(t => {
    const e = entries[t.id], n = netOf(t, withCharges);
    return [no(t), t.openedAt, t.closedAt, t.name, t.dir > 0 ? 'Long' : 'Short', t.lots, t.qty, t.entry, t.exit, t.pts, t.gross, t.charges ?? '', Math.round(n * 100) / 100,
      t.spotIn ?? '', t.spotOut ?? '', niftyPts(t) ?? '', e?.plannedSlPts ?? '', rMultiple(t, e) ?? '',
      e?.rulesFollowed == null ? '' : e.rulesFollowed ? 'Yes' : 'No', verdict(n, e?.rulesFollowed ?? null), e?.category ?? '', e?.entryCl ?? '', (e?.psychology ?? []).join('; '),
      ...ANALYSIS_FIELDS.map(f => e?.[f[0]] ?? ''), ...AFTER_FIELDS.map(f => e?.[f[0]] ?? ''), e?.notes ?? '', t.exitWhy, ...FEE_NAMES.map((_, i) => (t.fees ? Math.round(t.fees[i] * 100) / 100 : '')), ...(usd ? [t.usd ?? '', t.rate ?? ''] : [])];
  });
  return [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
