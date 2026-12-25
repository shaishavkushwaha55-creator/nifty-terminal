// The market of a competition (0.44.0): everything the engine, the clock, the accounts and the rules have to know of it, worked out from its settings in
// core/markets.ts. NIFTY gives exactly the numbers that stood in those files before, so its competitions go on trade for trade; another market of that file can
// be played without a change here or in the engine.
//
// Sizes are whole numbers everywhere on the server: orders, the book and positions count the smallest size that can be traded, a "unit". In NIFTY it is one lot,
// in NAS100 a tenth of one. The screens turn units into lots and contracts (ArenaFeed.ts), messages say them in words.
import { addDay, defOfCup, fxPrefsOf, isOpenDay, sessionOf, type FxPrefs, type MarketDef, type MarketId } from '../markets';
import { CUP_VOL, TAIL, type VolBase } from '../sim/pricing';
import { BASE_LOTS, NIFTY_WORLD, SPC, TOD_AVG, type EngineWorld } from './engine';

/** What the screens of this version can show (`mk` of their questions). 2: another market than NIFTY, and its option prices since 0.46.0; 3: a gap between bid and ask like the real one (0.52.0); 4: futures and
 *  options until 15:45 (0.60.0); 5: expiries that are settled at the average of the last half hour (0.62.0). Every screen says the same, or the server gives it no picture of a competition that is newer than it. */
export const SCREEN = 5 as const;
/** What a NIFTY competition began with. 2: the market since 0.46.0; 3: and an option's last price is its last trade, at the bid or at the ask (0.51.0); 4: and the gap between an option's bid and ask is like the real one (0.52.0);
 *  5: and futures and options trade after 15:30 as in the real market since August 2026 (0.60.0); 6: and what expires is settled at the average of NIFTY from 15:00 to 15:30 (0.62.0). Absent: the one before 0.46.0. */
export type Gen = 2 | 3 | 4 | 5 | 6;

export interface WorldConf { gen?: Gen; start: string; lot: number; /** absent: NIFTY */ market?: MarketId; /** rate, lot, margin, commission and contracts a day of a market in another currency, as they were when the competition was made */ fx?: FxPrefs }
export interface World extends EngineWorld {
  def: MarketDef; /** The minute at which the index closes and the options of the day end; as many as the day has, when nothing trades on after it (0.60.0). */ index: number; /** NIFTY: prices in ₹, options, margin and charges of the Indian exchange */ inr: boolean;
  /** Units of one lot; what an account counts for one unit (NIFTY: 65 of the index), and the ₹ that a point of one of those is worth. */
  parts: number; lot: number; pv: number;
  /** What the volume counts for one unit: NIFTY a lot, NAS100 0.1 contract. */
  size: number;
  /** Where the option prices come from (0.46.0); null: the model before, or a market without options. */
  prices: VolBase | null;
  /** An option's last price is where it traded last, at the bid or at the ask (0.51.0); before, the middle of the two. */
  prints: boolean;
  /** The gap between an option's bid and ask is like the real one (0.52.0); before, 0.4% of the premium. */
  spread: boolean;
  /** Margin as a part of the value and ₹ of commission for one unit and one side; null: as in India (rules.ts, calc/charges.ts). */
  margin: number | null; fee: number | null;
  /** The date of day k of the competition. */
  date(k: number): string;
  /** Units in words: "3 lots", "0.5 lots". n: the same without the word. */
  lots(q: number): string; n(q: number): string;
}

/** The usual size of the futures market here, against the normal one (engine.ts: z), when so many contracts trade on an average day. */
export const sizeOf = (contracts: number, W: Pick<World, 'size'>) => Math.round(contracts / W.size / BASE_LOTS * 1000) / 1000;

/** NIFTY since 0.46.0, held against its 240 days of 2026: from open to close it moved 0.72% (root mean square; here 0.80% before, 0.72% now), because fewer days trend
 *  from morning to evening; and a usual night moves the price by what the option prices count for it. A competition that began before keeps its market. */
const NIFTY_REAL = { gap: 0.0029, trends: 0.2, prices: CUP_VOL };
export function worldOf(c: WorldConf): World {
  const def = defOfCup(c), index = def.index ?? def.minutes, inr = def.money === '₹', dates: string[] = [], lens: number[] = [];
  const date = (k: number): string => { while (dates.length <= k) { let d = dates.length ? addDay(dates[dates.length - 1], 1) : c.start; while (dates.length && !isOpenDay(def, d)) d = addDay(d, 1); dates.push(d); } return dates[Math.max(0, k)]; };
  const len = (k: number) => lens[k] ?? (lens[k] = sessionOf(def, date(k))), word = (n: number, t: string) => `${t} lot${n === 1 ? '' : 's'}`;
  if (inr) return { ...NIFTY_WORLD, prices: null, prints: (c.gen ?? 0) >= 3, spread: (c.gen ?? 0) >= 4, ...(c.gen ? NIFTY_REAL : {}), name: def.name, DAY: def.minutes, steps: def.minutes * SPC, ...(index < def.minutes ? { tod: (m: number) => (m >= index ? TAIL : NIFTY_WORLD.tod(m, index)) } : {}), len, def, index, inr, parts: 1, lot: c.lot, pv: 1, size: 1, margin: null, fee: null, date, n: q => q.toLocaleString('en-IN'), lots: q => word(q, q.toLocaleString('en-IN')) };
  const fx = fxPrefsOf(c.fx, def), parts = Math.round(1 / def.lotStep), size = fx.lot / parts, L = def.live ?? { cup: { move: 1, legs: 1, walk: 1 }, news: 1, night: 0.0024 }, say = (q: number) => (Math.round(q / parts * 1e4) / 1e4).toLocaleString('en-IN');
  const busy = (m: number, n: number) => def.busy?.(m, n) ?? 1;
  return {
    def, index, inr, prices: null, prints: false, spread: false, name: def.name, DAY: def.minutes, steps: def.minutes * SPC, len, tod: (m, n) => busy(m, n) * TOD_AVG, rush: busy, vol: L.cup.move, legs: L.cup.legs, walk: L.cup.walk, news: L.news, gap: L.night, trends: NIFTY_WORLD.trends, steady: def.volume != null ? 0.86 : 0, words: q => `${Math.round(q * size).toLocaleString('en-IN')} ${def.unit}`,
    parts, lot: 1, pv: fx.rate * def.pointValue * size, size, margin: fx.margin / 100, fee: fx.fee * fx.rate / parts, date, n: say, lots: q => word(q / parts, say(q))
  };
}
