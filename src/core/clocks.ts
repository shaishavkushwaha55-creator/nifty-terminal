// Clocks of other places (0.55.0): what time it is there, and when their stock exchange is open. Hours are those of the regular session (December 2026), in the time of the
// exchange itself; the browser's time zone database turns them into any other time, summer time included. Holidays are known for NSE and New York only.
import { NSE_HOLIDAYS } from './sim/nseHolidays';
import { usEarly, usHoliday } from './markets';
import { utcOf, wallOf, two } from './time';

export interface Exchange {
  name: string; /** minutes of a local day: Monday to Friday, with the midday break where there is one */ hours: [number, number][]; /** other hours by weekday (0 Sunday), for a market that runs through the night */ week?: Record<number, [number, number][]>;
  /** what goes on a little longer than the shares */ late?: { name: string; to: number }; /** closed all day (yyyy-mm-dd) */ off?: (day: string) => boolean; /** closes at this minute on that day */ early?: (day: string) => number | null; /** its holidays are known here */ sure?: true;
}
export interface City { zone: string; city: string; ex?: Exchange }
const h = (a: number, b: number, c = 0, d = 0): [number, number] => [a * 60 + b, c * 60 + d], NY: Exchange = { name: 'New York (NYSE, Nasdaq)', hours: [h(9, 30, 16)], off: usHoliday, early: d => (usEarly(d) ? 780 : null), sure: true };
export const CITIES: City[] = [
  { zone: 'Asia/Kolkata', city: 'Kolkata', ex: { name: 'NSE', hours: [h(9, 15, 15, 30)], late: { name: 'futures and options', to: 945 }, off: d => NSE_HOLIDAYS.has(d), sure: true } },
  { zone: 'America/New_York', city: 'New York', ex: NY }, { zone: 'Europe/London', city: 'London', ex: { name: 'London (LSE)', hours: [h(8, 0, 16, 30)] } }, { zone: 'Europe/Berlin', city: 'Frankfurt', ex: { name: 'Frankfurt (Xetra)', hours: [h(9, 0, 17, 30)] } },
  { zone: 'Asia/Dubai', city: 'Dubai', ex: { name: 'Dubai (DFM)', hours: [h(10, 0, 14, 45)] } }, { zone: 'Asia/Singapore', city: 'Singapore', ex: { name: 'Singapore (SGX)', hours: [h(9, 0, 12), h(13, 0, 17)] } }, { zone: 'Asia/Hong_Kong', city: 'Hong Kong', ex: { name: 'Hong Kong (HKEX)', hours: [h(9, 30, 12), h(13, 0, 16)] } }, { zone: 'Asia/Shanghai', city: 'Shanghai', ex: { name: 'Shanghai (SSE)', hours: [h(9, 30, 11, 30), h(13, 0, 15)] } },
  { zone: 'Asia/Tokyo', city: 'Tokyo', ex: { name: 'Tokyo (TSE)', hours: [h(9, 0, 11, 30), h(12, 30, 15, 30)] } }, { zone: 'Asia/Seoul', city: 'Seoul', ex: { name: 'Seoul (KRX)', hours: [h(9, 0, 15, 30)] } }, { zone: 'Australia/Sydney', city: 'Sydney', ex: { name: 'Sydney (ASX)', hours: [h(10, 0, 16)] } }, { zone: 'Europe/Paris', city: 'Paris', ex: { name: 'Paris (Euronext)', hours: [h(9, 0, 17, 30)] } }, { zone: 'Europe/Zurich', city: 'Zurich', ex: { name: 'Zurich (SIX)', hours: [h(9, 0, 17, 30)] } },
  { zone: 'America/Chicago', city: 'Chicago', ex: { name: 'Chicago (CME index futures)', hours: [], week: { 0: [h(17, 0, 24)], 1: [h(0, 0, 16), h(17, 0, 24)], 2: [h(0, 0, 16), h(17, 0, 24)], 3: [h(0, 0, 16), h(17, 0, 24)], 4: [h(0, 0, 16), h(17, 0, 24)], 5: [h(0, 0, 16)] } } }, { zone: 'America/Toronto', city: 'Toronto', ex: { name: 'Toronto (TSX)', hours: [h(9, 30, 16)] } },
  ...([['America/Los_Angeles', 'Los Angeles'], ['America/Denver', 'Denver'], ['America/Mexico_City', 'Mexico City'], ['America/Sao_Paulo', 'São Paulo'], ['Atlantic/Reykjavik', 'Reykjavík'], ['Africa/Lagos', 'Lagos'], ['Africa/Johannesburg', 'Johannesburg'], ['Africa/Cairo', 'Cairo'], ['Africa/Nairobi', 'Nairobi'], ['Europe/Istanbul', 'Istanbul'], ['Europe/Moscow', 'Moscow'], ['Asia/Riyadh', 'Riyadh'], ['Asia/Karachi', 'Karachi'], ['Asia/Kathmandu', 'Kathmandu'], ['Asia/Dhaka', 'Dhaka'], ['Asia/Colombo', 'Colombo'], ['Asia/Bangkok', 'Bangkok'], ['Asia/Jakarta', 'Jakarta'], ['Asia/Manila', 'Manila'], ['Pacific/Auckland', 'Auckland'], ['Pacific/Honolulu', 'Honolulu'], ['UTC', 'UTC']] as [string, string][]).map(([zone, city]) => ({ zone, city }))
];
export const cityAt = (zone: string): City => CITIES.find(c => c.zone === zone) ?? { zone, city: zone.split('/').pop()!.replace(/_/g, ' ') };
/** What the player keeps: the cities in their order, and which of them stand in the bar at the bottom. His own place comes first by itself. */
export interface ClockPrefs { list: { zone: string; pin?: boolean }[] }
export const CLOCKS: ClockPrefs = { list: [{ zone: 'America/New_York', pin: true }, { zone: 'Europe/London', pin: true }] };

const DAY = 86_400_000, isoOf = (y: number, m: number, d: number) => `${y}-${two(m)}-${two(d)}`;
export interface Span { a: number; b: number; /** after the shares have closed */ late?: true }
/** When the exchange of a city is open between two moments, in order. */
export function spans(c: City, from: number, to: number): Span[] {
  const ex = c.ex, out: Span[] = []; if (!ex) return out;
  for (let t = from - DAY; t <= to + DAY; t += DAY) {
    const w = wallOf(c.zone, t), day = isoOf(w.y, w.mo, w.d); if (ex.off?.(day)) continue; const list = ex.week ? ex.week[w.wd] ?? [] : w.wd > 0 && w.wd < 6 ? ex.hours : [], cut = ex.early?.(day) ?? null, at = (m: number) => utcOf(c.zone, w.y, w.mo, w.d, m);
    for (const [a, b] of list) { const e = cut != null ? Math.min(b, cut) : b; if (e > a) out.push({ a: at(a), b: at(e) }); }
    if (ex.late && list.length && cut == null) out.push({ a: at(list[list.length - 1][1]), b: at(ex.late.to), late: true });
  }
  out.sort((x, y) => x.a - y.a); const one: Span[] = []; for (const s of out) { const p = one[one.length - 1]; if (p && !p.late && !s.late && s.a <= p.b) p.b = Math.max(p.b, s.b); else one.push(s); } return one.filter(s => s.b > from && s.a < to);
}
/** Open now, or only what goes on longer, and the moment when that changes. null: no exchange here, or none of its days within a week. */
export function stateAt(c: City, ms: number): { open: boolean; late: boolean; at: number } | null {
  if (!c.ex) return null; const l = spans(c, ms, ms + 9 * DAY), now = l.find(s => s.a <= ms && ms < s.b); if (now) return { open: true, late: !!now.late, at: now.b }; const next = l.find(s => s.a > ms && !s.late); return next ? { open: false, late: false, at: next.a } : null;
}
/** "2h 10m", "35 min", "2 days" */
export function wait(ms: number): string { const m = Math.max(1, Math.ceil(ms / 60_000)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${Math.round(m / 1440)} day${Math.round(m / 1440) === 1 ? '' : 's'}`; }
/** A time as people type it: "19:30", "1930", "7 pm", "7.30pm". In minutes of the day; null when it is none. */
export function readTime(s: string): number | null { const m = /^\s*(\d{1,2})(?:\s*[:.]?\s*(\d{2}))?\s*(?:([ap])\.?\s*m?\.?)?\s*$/i.exec(s); if (!m) return null; let hour = Number(m[1]); const min = Number(m[2] ?? 0); if (m[3]) { if (hour < 1 || hour > 12) return null; hour = (hour % 12) + (/p/i.test(m[3]) ? 12 : 0); } return hour < 24 && min < 60 ? hour * 60 + min : null; }
/** The same, short: "+3:30", "\u221210:30", "same". */
export function gapShort(min: number): string { const a = Math.abs(min); return a ? `${min < 0 ? '\u2212' : '+'}${Math.floor(a / 60)}:${two(a % 60)}` : 'same'; }
/** How far its clocks are from mine: "10h 30m behind", "same time". */
export function gapText(min: number): string { const a = Math.abs(min); return !a ? 'same time' : `${Math.floor(a / 60) ? Math.floor(a / 60) + 'h' : ''}${a % 60 ? `${a >= 60 ? ' ' : ''}${a % 60}m` : ''} ${min < 0 ? 'behind' : 'ahead'}`; }
