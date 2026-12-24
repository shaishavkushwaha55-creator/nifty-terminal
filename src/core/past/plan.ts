// The days of a market in the past (0.59.0): which trading day a minute belongs to, when that day opened and how long it was, by the rules of its own time. And which options NIFTY had
// on a day. Times here are minutes since 1970 in UTC, days are days since 1970 by the calendar of the exchange.
import { MARKETS, usEarly, usHoliday, type MarketId } from '../markets';
import { NSE_HOLIDAYS } from '../sim/nseHolidays';
import { offsetAt } from '../time';
import { dayNo, niftyOpen } from './files';

export type PlanId = 'nifty' | 'nas100' | 'nas100us';
export interface Plan {
  id: PlanId; market: MarketId; /** places for minutes in a day of the chart */ DAY: number; /** its zone, and the first minute there (minutes after midnight; below 0: the evening before) */ zone: string; open: number;
  dayOf(t: number): number; openOf(day: number): number; /** minutes of the session */ lenOf(day: number): number; /** something trades on it, by the rule (for days after the data) */ trades(day: number): boolean;
  /** hours, for the player */ hours: string;
}
export const isoOf = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10), noOf = (iso: string) => Math.round(Date.parse(iso + 'T00:00:00Z') / 86_400_000), wdOf = (day: number) => ((day + 4) % 7 + 7) % 7;      // 1 January 1970 was a Thursday
export const quarterOf = (day: number) => { const s = isoOf(day); return `${s.slice(0, 4)}Q${Math.floor((Number(s.slice(5, 7)) - 1) / 3) + 1}`; };
const ny = (() => { const have = new Map<number, number>(); return (day: number) => { let v = have.get(day); if (v === undefined) have.set(day, v = offsetAt('America/New_York', day * 86_400_000 + 61_200_000)); return v; }; })();      // at midday there: the clocks change on a Sunday night, when nothing trades
/** The clocks there change at 7:00 UTC (in autumn at 6:00) on a Sunday. */
const nyDay = (t: number, more: number) => { const u = Math.floor(t / 1440); return Math.floor((t + ny(t - u * 1440 >= 420 ? u : u - 1) + more) / 1440); };

export const PLANS: Record<PlanId, Plan> = {
  // 480 places: on 24 February 2021 the exchange stood still for hours and traded until 17:00
  nifty: { id: 'nifty', market: 'nifty', DAY: 480, zone: 'Asia/Kolkata', open: 555, hours: '09:15 to 15:30 in India', dayOf: t => Math.floor((t + 330) / 1440), openOf: d => d * 1440 + niftyOpen(d) - 330, lenOf: d => 930 - niftyOpen(d), trades: d => { const w = wdOf(d); return w > 0 && w < 6 && !NSE_HOLIDAYS.has(isoOf(d)); } },
  // a day of the index as brokers trade it: from 18:00 in New York on the evening before until 17:00
  nas100: { id: 'nas100', market: 'nas100', DAY: 1440, zone: 'America/New_York', open: -360, hours: '18:00 to 17:00 in New York', dayOf: t => nyDay(t, 360), openOf: d => (d - 1) * 1440 + 1080 - ny(d - 1), lenOf: () => 1380, trades: d => { const w = wdOf(d); return w > 0 && w < 6 && !/-(12-25|01-01)$/.test(isoOf(d)); } },
  nas100us: { id: 'nas100us', market: 'nas100', DAY: 390, zone: 'America/New_York', open: 570, hours: '09:30 to 16:00 in New York', dayOf: t => nyDay(t, 0), openOf: d => d * 1440 + 570 - ny(d), lenOf: d => (usEarly(isoOf(d)) ? 210 : 390), trades: d => { const w = wdOf(d); return w > 0 && w < 6 && !usHoliday(isoOf(d)); } }
};
export const plansOf = (m: MarketId): Plan[] => Object.values(PLANS).filter(p => p.market === m);
export const defOf = (p: Plan) => ({ ...MARKETS[p.market], minutes: p.DAY, open: p.open });

// ---------------------------------------------------------------- the options that NIFTY had
/** Weekly options began on 11 February 2019. Options expired on Thursdays, those that ended on or after 1 September 2025 on Tuesdays; on a holiday the trading day before. Earlier than 2019
 *  there were only those that end with a month. */
const WEEKLY = dayNo(2019, 2, 11), TUESDAY = dayNo(2025, 9, 1);
/** The expiries that could be traded on a day: the next four and the next two of a month; before there were weekly ones, the next three months. before(x): the last trading day on or before a date. */
export function expiriesFrom(day: number, before: (x: number) => number): { day: number; monthly: boolean }[] {
  const out: { day: number; monthly: boolean }[] = [], weekly = day >= WEEKLY; let weeks = 0, months = 0;
  for (let x = day; x < day + 130 && (weekly ? weeks < 4 || months < 2 : months < 3); x++) {
    if (wdOf(x) !== (x >= TUESDAY ? 2 : 4)) continue; const monthly = isoOf(x + 7).slice(0, 7) !== isoOf(x).slice(0, 7), e = before(x); if (e < day || (!monthly && !weekly)) continue;
    weeks++; if (monthly) months++; if (!weekly || weeks <= 4 || (monthly && months <= 2)) out.push({ day: e, monthly });
  }
  return out;
}
