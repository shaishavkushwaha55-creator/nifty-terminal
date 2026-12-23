// Time zones (0.39.0): offsets from the time zone database at the moment itself, also for clock changes in past and future years
import { describe, expect, it } from 'vitest';
import { clockText, dateText, offsetAt, offsetText, shownZone, showZone, utcOf, wallOf, zoneLabel, zoneText } from '../src/core/time';

const NY = 'America/New_York', IN = 'Asia/Kolkata';
describe('time zones', () => {
  it('a sentence that names a time of the market is read in the player\'s zone (0.45.0)', () => {
    const N = 'America/New_York', K = 'Asia/Kolkata'; showZone(K); expect(zoneText('Market Lab: big news, expected at 09:32. The direction is not known.', N, '2026-12-23')).toBe('Market Lab: big news, expected at 20:02. The direction is not known.'); expect(zoneText('from 09:32.', N, '2026-07-01')).toBe('from 19:02.'); expect(zoneText('It opens on 23 Dec at 09:30 (New York time).', N, '2026-12-23')).toBe('It opens on 23 Dec at 09:30 (New York time).'); expect(zoneText('Day 1 begins at 09:15.', K, '2026-12-23')).toBe('Day 1 begins at 09:15.'); expect(zoneText('filled at 09:32:15, at 24,085.97', N, '2026-12-23')).toBe('filled at 09:32:15, at 24,085.97');
    showZone(N); expect(zoneText('Day 1 begins at 09:15.', K, '2026-12-23')).toBe('Day 1 begins at 22:45.'); expect(zoneText('expected at 09:32', N, '2026-12-23')).toBe('expected at 09:32'); showZone(K);
  });
  it('New York is UTC-5 in winter and UTC-4 in summer, Kolkata always UTC+5:30', () => {
    expect(zoneLabel(NY, Date.UTC(2026, 11, 22))).toBe('(UTC-5) New York'); expect(zoneLabel(NY, Date.UTC(2026, 6, 1))).toBe('(UTC-4) New York'); for (const m of [0, 6, 11]) expect(zoneLabel(IN, Date.UTC(2026, m, 5))).toBe('(UTC+5:30) Kolkata'); expect(offsetText(0)).toBe('UTC+0');
  });
  it('9:30 in New York is 20:00 in Kolkata on Friday 6 March 2026 and 19:00 on Monday 9 March', () => {
    for (const [d, t] of [[6, '20:00'], [9, '19:00']] as [number, string][]) { const at = utcOf(NY, 2026, 3, d, 570); showZone(IN); expect([dateText(at), clockText(at)]).toEqual([`0${d} Mar`, t]); showZone(NY); expect([dateText(at), clockText(at)]).toEqual([`0${d} Mar`, '09:30']); } showZone(IN);
  });
  it('the change comes on the second Sunday of March and the first of November, in every year from 2007 to 2035', () => {
    const nth = (y: number, mo: number, n: number) => { const first = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay(); return 1 + (7 - first) % 7 + 7 * (n - 1); };
    for (let y = 2007; y <= 2035; y++) { const a = nth(y, 3, 2), b = nth(y, 11, 1); expect([offsetAt(NY, utcOf(NY, y, 3, a - 2, 570)), offsetAt(NY, utcOf(NY, y, 3, a + 1, 570)), offsetAt(NY, utcOf(NY, y, 11, b - 2, 570)), offsetAt(NY, utcOf(NY, y, 11, b + 1, 570))]).toEqual([-300, -240, -240, -300]); }
  });
  it('there and back', () => { for (const z of [NY, IN, 'Europe/London', 'Asia/Tokyo']) for (let k = 0; k < 400; k++) { const y = 2021 + k % 6, mo = 1 + k % 12, d = 1 + (k * 7) % 28, m = 540 + (k * 37) % 400, w = wallOf(z, utcOf(z, y, mo, d, m)); expect([w.y, w.mo, w.d, w.h * 60 + w.mi]).toEqual([y, mo, d, m]); } });
  it('a name that does not exist leaves Kolkata', () => { showZone('Mars/Olympus'); expect(shownZone()).toBe(IN); showZone(undefined); expect(shownZone()).toBe(IN); });
});
