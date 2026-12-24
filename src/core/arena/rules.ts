// The rules of a competition (0.30.0): roles with their capital and limits, margins, and how the market treats large orders.
// One place for every number, used by the server that runs the market and by the screens that explain it.
import type { Bot } from './engine';
import type { Desk } from './optionMarket';
import { MARKETS, USD_INR, type MarketDef, type MarketId } from '../markets';

export type Role = 'retail' | 'big' | 'hedge' | 'maker' | 'vol' | 'event' | 'lab';
/** adv: the panel of advanced orders, for everybody who has a role (0.37.0; before: 'program' and 'iceberg' for two of them). */
export type Tool = 'adv' | 'quotes' | 'vol' | 'event' | 'lab';
/** Players are ranked inside their group: a ₹5 lakh account is not compared with a ₹25 crore one. */
export type Group = 'retail' | 'inst' | 'control';
export interface RoleRule {
  name: string; capital: number; group: Group; tools: Tool[];
  /** Most futures lots held at once (net). Options: twice as many lots. null: only the capital limits it. */
  maxLots: number | null;
  /** How fast it may build a position with orders that take lots: `burst` lots at once, then `pace` more a second. An order is never refused for
   *  it, its rest only fills more slowly; getting out has no such limit (0.36.0). null: no limit. */
  burst: number | null; pace: number;
  /** Pays Zerodha's charges. The market maker's quotes pay none (like an exchange's liquidity scheme): with 0.05% STT, 12 points a
   *  round trip, nobody could quote a narrow spread. Its other orders pay like everybody's. */
  charges: boolean;
  what: string;
}
const L = 1e5, CR = 1e7;
/** The roles. Limits and capital of the large ones are 1.5 times those before 0.46.0: since the book is as deep as the real one (0.42.0), a Big Player moved NIFTY by 18
 *  points with all its lots, before by 26; with 750 lots it is 26 again (lab/roles.lab.ts). */
export const ROLES: Record<Role, RoleRule> = {
  retail: { name: 'Retail trader', capital: 5 * L, group: 'retail', tools: [], maxLots: null, burst: null, pace: 0, charges: true, what: 'Buy and sell options, or futures as far as the margin allows.' },
  big: { name: 'Big Player', capital: 15 * CR, group: 'inst', tools: ['adv'], maxLots: 750, burst: 225, pace: 8, charges: true, what: 'Builds large positions: icebergs, ladders, and orders spread over time.' },
  hedge: { name: 'Hedge Fund', capital: 37.5 * CR, group: 'inst', tools: ['adv'], maxLots: 1200, burst: 225, pace: 8, charges: true, what: 'The largest orders, of which only a part shows; long, short and hedged.' },
  maker: { name: 'Market Maker', capital: 15 * CR, group: 'inst', tools: ['adv', 'quotes'], maxLots: 450, burst: 150, pace: 6, charges: false, what: 'Quotes both sides all the time. Earns the spread and carries the risk of its inventory. Its quotes pay no charges.' },
  vol: { name: 'Volatility Manager', capital: 3 * CR, group: 'control', tools: ['adv', 'vol'], maxLots: 150, burst: 100, pace: 3, charges: true, what: 'Sets how much the background moves: calm, normal or active.' },
  event: { name: 'Event Manager', capital: 3 * CR, group: 'control', tools: ['adv', 'event'], maxLots: 150, burst: 100, pace: 3, charges: true, what: 'Decides when news and sudden moves come. The market decides their direction.' },
  lab: { name: 'Market Lab Controller', capital: 3 * CR, group: 'control', tools: ['adv', 'lab'], maxLots: 150, burst: 100, pace: 3, charges: true, what: 'Has every control of the Market Lab. Each change is announced to all players.' }
};
export const ROLE_LIST = Object.keys(ROLES) as Role[];
/** The same roles before 0.46.0. A competition that began with these limits keeps them, and the roles of another market are worked out from them. */
const BEFORE: Partial<Record<Role, [capital: number, maxLots: number, burst: number, pace: number]>> = { big: [10 * CR, 500, 150, 5], hedge: [25 * CR, 800, 150, 5], maker: [10 * CR, 300, 100, 4], vol: [2 * CR, 100, 50, 2], event: [2 * CR, 100, 50, 2], lab: [2 * CR, 100, 50, 2] };
export const ROLES_1 = Object.fromEntries(ROLE_LIST.map(r => { const b = BEFORE[r]; return [r, b ? { ...ROLES[r], capital: b[0], maxLots: b[1], burst: b[2], pace: b[3] } : ROLES[r]]; })) as Record<Role, RoleRule>;

/** What a NIFTY lot weighs in another market: so many contracts for each lot of an average day there (NAS100: 3 million against 41,700, 72). */
export const weighs = (d: MarketDef) => (d.volume ?? 41_700) / 41_700;
const two = (x: number) => { const e = 10 ** (Math.floor(Math.log10(x)) - 1); return Math.round(x / e) * e; }, STEPS = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10], nice = (x: number) => { const e = 10 ** Math.floor(Math.log10(x)), r = x / e; return STEPS.reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a)) * e; };
/** Lots of this market that weigh as much as n lots do in NIFTY, rounded to two digits: limits of roles and of their tools. */
export const scaled = (n: number, market: MarketId = 'nifty', lot = 1) => (MARKETS[market].money === '₹' ? n : two(n * weighs(MARKETS[market])) / lot);
const made = new Map<string, Record<Role, RoleRule>>();
/** The roles in the market of a competition (0.44.0). In another market than NIFTY each of them weighs what it weighs there: the same part of a day's volume at once and
 *  in all, and the capital that such a position needs at that market's margin, as well used as in NIFTY. With NIFTY's ₹10 crore a Big Player could hold 0.03% of a day's
 *  NAS100 volume and would move nothing. The Retail trader has the same ₹5 lakh everywhere. Limits are lots of `lot` contracts. */
export function rolesOf(market: MarketId = 'nifty', lot = 1, /** NIFTY: 2 since 0.46.0; undefined: a competition from before */ gen?: number): Record<Role, RoleRule> {
  const d = MARKETS[market]; if (d.money === '₹') return gen ? ROLES : ROLES_1; const key = market + '|' + lot, had = made.get(key); if (had) return had;
  const px = d.history.to * d.pointValue * USD_INR * (d.margin ?? 0.05), out = {} as Record<Role, RoleRule>;
  for (const r of ROLE_LIST) {
    const R = ROLES_1[r]; if (R.maxLots == null) { out[r] = { ...R, what: `Buy and sell from ${d.minLot} lots, as far as the margin allows.` }; continue; }
    const most = scaled(R.maxLots, market), used = R.maxLots * 65 * 24_000 * (0.1 + EXPOSURE) / R.capital; out[r] = { ...R, capital: nice(most * px / used), maxLots: most / lot, burst: scaled(R.burst!, market, lot), pace: scaled(R.pace, market, lot) };
  }
  made.set(key, out); return out;
}
export const GROUPS: Record<Group, string> = { retail: 'Retail', inst: 'Institutions', control: 'Market controls' };

/** Capital of the market's own traders, ₹. Nothing is added later: what one of them wins, somebody else has lost. */
export const BOT_CAPITAL: Record<Bot, number> = { mm: 50 * CR, hf: 50 * CR, bp: 100 * CR, hg: 75 * CR, rt: 50 * CR, nz: 50 * CR, om: 50 * CR };
/** What the groups that trade the options have for it, ₹ (0.42.0): more than their positions and margins ever needed in the longest test runs, in a market of the size of
 *  TURNOVER_1. Both grow with the size the Master gives the market. */
export const DESK_CAPITAL: Record<Desk, number> = { om: 8_000 * CR, bp: 25_000 * CR, hg: 7_000 * CR, nz: 3_000 * CR, rt: 7_000 * CR };
export const BOT_NAMES: Record<Bot, string> = { mm: 'Market makers', hf: 'Hedge fund', bp: 'Big institution', hg: 'Hedgers and investors', rt: 'Retail crowd', nz: 'Intraday traders', om: 'Option market makers' };

/** Margin for futures and sold options: after NIFTY moves 10% either way, 2% of the position's value must still be left.
 *  One futures lot at 24,000 needs 12% of its value, ₹1.87 lakh. A hedge lowers it by itself. */
export const SCAN = [-0.1, -0.066, -0.033, 0, 0.033, 0.066, 0.1], EXPOSURE = 0.02;
/** Below half of the margin the exchange closes the account's positions. */
export const CLOSE_OUT = 0.5;
/** What trades on an average day, ₹ crore: futures by their value, options by their premium (0.42.0). NIFTY's real options near the expiry: 28,959 to 67,184 on six days of
 *  December 2026, 50,320 on average (0.46.0: 45,000 instead of 33,500; options cost more than before, so about as many lots trade). The Master and the private simulator can
 *  set other numbers up to these. */
export const TURNOVER = { fut: 6_500, opt: 45_000 }, TURNOVER_1 = { fut: 6_500, opt: 33_500 }, TURNOVER_MOST = { fut: 20_000, opt: 150_000 };
export const MAX_ORDER_LOTS = 1000;
/** The same in another market, in its lots: as many contracts for each of those (NAS100: 72,000). */
export const largestOrder = (market: MarketId = 'nifty', lot = 1) => { const d = MARKETS[market]; return d.money === '₹' ? MAX_ORDER_LOTS : Math.max(1, Math.round(MAX_ORDER_LOTS * weighs(d) / lot / 1000)) * 1000; };
/** Most capital the Master can give one player, ₹: 1,000 crore, and 10,000 crore in a market where the roles are larger. */
export const mostCapital = (market: MarketId = 'nifty') => (MARKETS[market].money === '₹' ? 1e10 : 1e11);
/** A market order takes the best price on the other side and the ones behind it, this many points in all; 0.2 seconds later, when the market
 *  makers are back, it goes on. The Master may set another range for the competition. */
export const RANGE = 5;
/** The same for options, in steps of ₹0.05. */
export const OPTION_RANGE = 5;
/** Between two market days: closed for a minute with a countdown, or (timer off) the next day opens at once. */
export const BREAK_MS = 60_000;
/** Market days that a market in Forward time goes on while nobody is connected, when the Master wants that (0.48.0). Then it waits, so no absence is too long to be worked out afterwards. */
export const ALONE = 5;
/** Retail: most option lots held at once. */
export const RETAIL_OPTION_LOTS = 500;
/** Market minutes: a control role must trade at least this often, or its controls lock. */
export const TRADE_EVERY_MIN = 60;
/** Changes made by control roles are announced to everybody this many steps (2 market minutes) before they happen. */
export const NOTICE_STEPS = 40;
/** Volatility: one change in 15 market minutes. Events: 3 a day, 10 market minutes apart. */
export const VOL_EVERY_MIN = 15, EVENTS_A_DAY = 3, EVENT_GAP_MIN = 10;
export const VOL_LEVELS = { calm: 0.6, normal: 1, active: 1.6 } as const;
export type VolLevel = keyof typeof VOL_LEVELS;
export const SPEEDS = [1, 2, 5, 10] as const;
/** Most competitions at the same time (0.47.0). Each of them costs the server a turn every few seconds, and Google gives one turn at a time. */
export const MOST_CUPS = 3;
/** Nobody connected for this long: the market waits until somebody is back. */
export const IDLE_MS = 15 * 60_000;
export const EVENT_NAMES = { news: 'Minor news', bigNews: 'Big news', flash: 'Sudden move' } as const;
export type EventKind = keyof typeof EVENT_NAMES;

/** What the Master can hand to a player of a competition beside his account (0.56.0), each of them by itself: that player is an admin of it. Capital, charges, the code, the
 *  end of the competition and who is an admin stay with the Master. Everybody reads in the news what an admin does; a role stays hidden as before. */
export const CONTROLS = {
  speed: { name: 'Speed', what: 'How fast the market runs, for all players' },
  open: { name: 'Open and close the market', what: 'For all players, in the same moment' },
  role: { name: 'Own role', what: 'Any role at any time, with its usual capital; the result starts again from zero' },
  let: { name: 'Requests', what: 'Lets players in and answers requests for a role, with the usual capital' },
  remove: { name: 'Remove players', what: 'Takes a player out; an admin can only be removed by the Master' }
} as const;
export type Control = keyof typeof CONTROLS;
export const CONTROL_LIST = Object.keys(CONTROLS) as Control[];
