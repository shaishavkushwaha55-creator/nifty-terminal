// The user's review of a closed trade (R4), the same for real trades, SIM, replays and competitions. The numbers across trades are in core/bookStats.ts (0.54.0).
// Terms are the user's own (PDA, CL1 = ST, CL2 = ST + Re, CL3 = ST + 2Re, HTF Friction, Gann Box...).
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
  /** The name of the user's own setup, when it is none of CL1 to CL3 (0.54.0). A trade with a setup is a setup trade. */
  setup?: string;
  /** A picture of the chart, for example a TradingView snapshot (0.54.0). */
  link?: string;
}

export const JOURNAL_ENTRY: DocDef<JournalEntryV1> = {
  schema: 'journal-entry',
  version: 1,
  defaults: () => ({ tradeId: 0, bias: '', objective: '', htfPda: '', structure: '', context: '', hierarchy: '', friction: '', gann: '', entryCl: '',
    risk: '', execution: '', outcome: '', learning: '', plannedSlPts: null, rulesFollowed: null, category: '', psychology: [], notes: '', reviewedAt: null }),
  migrations: {}
};

/** One document per reviewed trade: journal/paper/<world>/<trade id>. A world = one seed started at one time. */
export const worldKey = (seed: number, createdAt: string) => `${seed}-${createdAt.replace(/[^0-9]/g, '').slice(0, 14)}`;
export const journalPrefix = (wk: string) => `journal/paper/${wk}/`;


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

/** 95% range of a win rate for this many trades (Wilson score interval): 18 wins in 30 trades = 42–75%. */
export function winRange(wins: number, n: number, z = 1.96): [number, number] | null {
  if (n <= 0) return null;
  const p = wins / n, z2 = z * z, den = 1 + z2 / n, c = (p + z2 / (2 * n)) / den, h = z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / den;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
/** Fewer trades than this say little: at 30 trades a 60% win rate is still 42–75%. */
export const FEW_TRADES = 30;
