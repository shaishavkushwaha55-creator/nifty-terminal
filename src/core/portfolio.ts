// Portfolios of Real Trades (0.55.0): one for each account or way of trading, with its own name and its own capital. Every trade stands in one of them; those that name none
// (all trades before 0.55.0) stand in the first one, Main.
import type { BookSetup, RealTrade } from './book';

export interface Portfolio { id: string; name: string; /** at the start, in its own money */ capital: number | null; /** the money of its capital: ₹ unless it says so */ cur?: string }
export const MAIN = 'main', MOST_PORTFOLIOS = 20;
export const pfOf = (t: Pick<RealTrade, 'pf'>) => t.pf ?? MAIN;
/** Whether a file that is read into this portfolio finds the trade: it stands there, or it came from there and was moved since. So two accounts that hold the same contract never
 *  mix, and a position that was moved still gets its exit from the next file. */
export const inAccount = (t: Pick<RealTrade, 'pf' | 'into'>, pf: string) => pfOf(t) === pf || t.into === pf;
export function movedTo(t: RealTrade, to: string): RealTrade {
  const from = t.into ?? pfOf(t), out = { ...t }; delete out.pf; delete out.into; if (to !== MAIN) out.pf = to; if (from !== to) out.into = from; return out;
}
/** All portfolios, the first one always there. Its capital stays where 0.54.0 had it. */
export function portfoliosOf(s: BookSetup): Portfolio[] {
  const list = s.portfolios ?? [], main = list.find(p => p.id === MAIN); return [{ id: MAIN, name: main?.name || 'Main', capital: s.capital, ...(main?.cur ? { cur: main.cur } : {}) }, ...list.filter(p => p.id !== MAIN)];
}
/** What the setup of the Journal has to say so that these are its portfolios. */
export const setupWith = (list: Portfolio[]): Pick<BookSetup, 'capital' | 'portfolios'> => ({ capital: list.find(p => p.id === MAIN)?.capital ?? null, portfolios: list });
/** A name for a new one that no other has: "Swing", "Swing 2". */
export function freeName(name: string, list: Portfolio[], not?: string): string { const n = name.trim().slice(0, 30) || 'Portfolio', has = (x: string) => list.some(p => p.id !== not && p.name.toLowerCase() === x.toLowerCase()); if (!has(n)) return n; for (let i = 2; ; i++) if (!has(`${n} ${i}`)) return `${n} ${i}`; }
/** A portfolio is given up: its trades and its files go to another one. The very same trade when it has nothing to do with it. */
export function withoutPortfolio(t: RealTrade, id: string, to: string): RealTrade {
  if (pfOf(t) !== id && t.into !== id) return t; const at = pfOf(t) === id ? to : pfOf(t), into = t.into === id ? to : t.into, out = { ...t }; delete out.pf; delete out.into; if (at !== MAIN) out.pf = at; if (into && into !== at) out.into = into; return out;
}
