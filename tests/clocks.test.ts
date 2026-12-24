// Clocks of other places (0.55.0): when exchanges open and close in any other time, with summer time, midday breaks, weekends and the holidays that are known.
import { describe, expect, it } from 'vitest';
import { CITIES, CLOCKS, cityAt, gapShort, gapText, readTime, spans, stateAt, wait } from '../src/core/clocks';
import { offsetAt, wallOf, two } from '../src/core/time';

const at = (s: string) => Date.parse(s + '+05:30'), ist = (ms: number) => { const w = wallOf('Asia/Kolkata', ms); return `${w.d} ${two(w.h)}:${two(w.mi)}`; }, C = (z: string) => cityAt(z);
describe('exchanges in Indian time', () => {
  it('New York: 20:00 to 02:30 in winter, 19:00 to 01:30 in summer; 24 December ends early', () => {
    expect(spans(C('America/New_York'), at('2026-12-22T12:00'), at('2026-12-23T12:00')).map(s => [ist(s.a), ist(s.b)])).toEqual([['22 20:00', '23 02:30']]); expect(spans(C('America/New_York'), at('2026-07-07T12:00'), at('2026-07-08T12:00')).map(s => [ist(s.a), ist(s.b)])).toEqual([['7 19:00', '8 01:30']]);
    expect(spans(C('America/New_York'), at('2026-12-24T12:00'), at('2026-12-28T12:00')).map(s => [ist(s.a), ist(s.b)])).toEqual([['24 20:00', '24 23:30']]);
  });
  it('India: shares to 15:30, futures and options to 15:45; closed at Christmas and at the weekend', () => {
    expect(spans(C('Asia/Kolkata'), at('2026-12-24T00:00'), at('2026-12-29T00:00')).map(s => [ist(s.a), ist(s.b), !!s.late])).toEqual([['24 09:15', '24 15:30', false], ['24 15:30', '24 15:45', true], ['28 09:15', '28 15:30', false], ['28 15:30', '28 15:45', true]]);
    expect(stateAt(C('Asia/Kolkata'), at('2026-12-24T15:35'))).toEqual({ open: true, late: true, at: at('2026-12-24T15:45') }); expect(stateAt(C('Asia/Kolkata'), at('2026-12-24T19:00'))).toEqual({ open: false, late: false, at: at('2026-12-28T09:15') }); expect(stateAt(C('Asia/Kolkata'), at('2026-12-24T10:00'))!.at).toBe(at('2026-12-24T15:30'));
  });
  it('Tokyo and Hong Kong rest at midday; index futures in Chicago run through the night with an hour of rest', () => {
    expect(spans(C('Asia/Tokyo'), at('2026-12-22T00:00'), at('2026-12-23T00:00')).map(s => [ist(s.a), ist(s.b)])).toEqual([['22 05:30', '22 08:00'], ['22 09:00', '22 12:00']]); expect(spans(C('America/Chicago'), at('2026-12-22T00:00'), at('2026-12-24T00:00')).map(s => [ist(s.a), ist(s.b)])).toEqual([['21 04:30', '22 03:30'], ['22 04:30', '23 03:30'], ['23 04:30', '24 03:30']]);
    expect(stateAt(C('Asia/Hong_Kong'), at('2026-12-22T10:00'))).toEqual({ open: false, late: false, at: at('2026-12-22T10:30') });
  });
  it('every city is a zone this browser knows, and none stands there twice', () => { for (const c of CITIES) expect(Number.isFinite(offsetAt(c.zone, 0))).toBe(true); expect(new Set(CITIES.map(c => c.zone)).size).toBe(CITIES.length); for (const x of CLOCKS.list) expect(CITIES.some(c => c.zone === x.zone)).toBe(true); expect(stateAt(C('Asia/Kathmandu'), 0)).toBeNull(); });
  it('a time as people type it', () => { expect(['19:30', '1930', '930', '7 pm', '7.30pm', '12 am', '12:15 p.m.', ' 9 ', '24:00', '19:61', '13 pm', 'soon', ''].map(readTime)).toEqual([1170, 1170, 570, 1140, 1170, 0, 735, 540, null, null, null, null, null]); expect([gapShort(-630), gapShort(210), gapShort(0)]).toEqual(['\u221210:30', '+3:30', 'same']); });
  it('words', () => { expect([wait(35 * 60_000), wait(130 * 60_000), wait(120 * 60_000), wait(50 * 3_600_000)]).toEqual(['35 min', '2h 10m', '2h', '2 days']); expect([gapText(-630), gapText(-330), gapText(150), gapText(0), gapText(-15)]).toEqual(['10h 30m behind', '5h 30m behind', '2h 30m ahead', 'same time', '15m behind']); });
});
