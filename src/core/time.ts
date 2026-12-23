// Times and time zones (0.39.0; the owner's document of 22 Dec 2026, 16:01, section 5). Every moment is a UTC time; a zone only decides how it is written.
// The offsets come from the time zone database of the browser (Intl), for the moment itself: a July morning in New York is UTC-4 also when it is looked at
// in December. Nothing here has a clock-change date in it.

export interface ZoneDef { id: string; city: string }
/** What the selector offers. More can be added here: any name of the time zone database. */
export const ZONES: ZoneDef[] = [{ id: 'America/New_York', city: 'New York' }, { id: 'Europe/London', city: 'London' }, { id: 'Asia/Dubai', city: 'Dubai' }, { id: 'Asia/Kolkata', city: 'Kolkata' }, { id: 'Asia/Singapore', city: 'Singapore' }, { id: 'Asia/Tokyo', city: 'Tokyo' }];
export const HOME_ZONE = 'Asia/Kolkata';

const makers = new Map<string, Intl.DateTimeFormat>(), known = new Map<string, number>();
/** Minutes east of UTC in this zone at this moment. */
export function offsetAt(zone: string, ms: number): number {
  const key = zone + '|' + Math.floor(ms / 900_000), have = known.get(key); if (have !== undefined) return have;      // clocks change on a quarter of an hour at the earliest
  let f = makers.get(zone); if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); makers.set(zone, f); }
  const p: Record<string, number> = {}; for (const x of f.formatToParts(ms)) if (x.type !== 'literal') p[x.type] = Number(x.value);
  const v = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000) / 60_000); if (known.size > 50_000) known.clear(); known.set(key, v); return v;
}
/** The moment when the clocks of a zone show this date and minute of the day. */
export function utcOf(zone: string, y: number, mo: number, d: number, minute: number): number {
  const wall = Date.UTC(y, mo - 1, d, 0, minute), first = wall - offsetAt(zone, wall) * 60_000; return wall - offsetAt(zone, first) * 60_000;
}
export interface Wall { y: number; mo: number; d: number; wd: number; h: number; mi: number; s: number }
/** What the clocks of a zone show at this moment. mo: 1 to 12, wd: 0 = Sunday. */
export function wallOf(zone: string, ms: number): Wall { const x = new Date(ms + offsetAt(zone, ms) * 60_000); return { y: x.getUTCFullYear(), mo: x.getUTCMonth() + 1, d: x.getUTCDate(), wd: x.getUTCDay(), h: x.getUTCHours(), mi: x.getUTCMinutes(), s: x.getUTCSeconds() }; }
/** "UTC-5", "UTC+5:30" */
export function offsetText(min: number): string { const a = Math.abs(min), m = a % 60; return `UTC${min < 0 ? '-' : '+'}${Math.floor(a / 60)}${m ? ':' + String(m).padStart(2, '0') : ''}`; }
export const cityOf = (zone: string) => ZONES.find(z => z.id === zone)?.city ?? zone.split('/').pop()!.replace(/_/g, ' ');
/** "(UTC-5) New York": the offset is that of this moment. */
export const zoneLabel = (zone: string, ms: number) => `(${offsetText(offsetAt(zone, ms))}) ${cityOf(zone)}`;

/** The zone this player reads times in: only labels, on his own screen. */
let shown = HOME_ZONE;
export const shownZone = () => shown;
export function showZone(zone: string | undefined) { shown = HOME_ZONE; if (zone) try { offsetAt(zone, 0); shown = zone; } catch { /* a name this browser does not know */ } }

export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const two = (n: number) => String(n).padStart(2, '0');
/** "09:15" and "09 Mar" of a moment as this player reads it. */
export const clockText = (ms: number, seconds = false) => { const w = wallOf(shown, ms); return `${two(w.h)}:${two(w.mi)}${seconds ? ':' + two(w.s) : ''}`; };
export const dateText = (ms: number, year = false) => { const w = wallOf(shown, ms); return `${two(w.d)} ${MON[w.mo - 1]}${year ? ` '${two(w.y % 100)}` : ''}`; };

/** What an account wrote ("22 Dec 10:35", in a replay "22 Dec '26 10:35"), in its market's own time, as a moment. Without a year it is the last such day
 *  before `near`. null: it cannot be read. */
export function momentOf(stamp: string, zone: string, near: number): number | null {
  const x = /^(\d\d) (\w{3})(?: '(\d\d))? (\d\d):(\d\d)$/.exec(stamp), mo = x ? MON.indexOf(x[2]) + 1 : 0; if (!x || !mo) return null; const y0 = wallOf(zone, near).y, at = (y: number) => utcOf(zone, y, mo, Number(x[1]), Number(x[4]) * 60 + Number(x[5]));
  if (x[3]) return at(2000 + Number(x[3])); const u = at(y0); return u > near + 86_400_000 ? at(y0 - 1) : u;
}
/** The same in the zone the player reads. In the market's own zone it is left as it was written. */
/** A sentence that names a time of the day in a market's own zone ("news is expected at 09:32"), as this player reads it (0.45.0). day: the date there, yyyy-mm-dd.
 *  A time that says its zone itself ("at 09:30 (New York time)") stays. */
export function zoneText(text: string, zone: string, day: string): string {
  if (shown === zone) return text; const [y, mo, d] = day.split('-').map(Number);
  return text.replace(/\b(at|from) ([01]\d|2[0-3]):([0-5]\d)(?![\d:]| \()/g, (_, w: string, h: string, mi: string) => `${w} ${clockText(utcOf(zone, y, mo, d, Number(h) * 60 + Number(mi)))}`);
}
export function shownStamp(stamp: string, zone: string, near?: number | null, at?: number | null): string {
  if (shown === zone) return stamp; near ??= Date.now() + 365 * 86_400_000; const u = at ?? momentOf(stamp, zone, near); return u == null ? stamp : `${dateText(u, / '\d\d /.test(stamp))} ${clockText(u)}`;
}
