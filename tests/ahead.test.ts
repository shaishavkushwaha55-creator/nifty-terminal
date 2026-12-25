// The time axis goes on after the last candle (0.64.0): where the next candles will stand, in every kind of market.
import { describe, expect, it } from 'vitest';
import { nextCandle } from '../src/chart/ahead';
import type { TF } from '../src/chart/timeframes';
import { MARKETS, NIFTY_MEAN } from '../src/core/markets';
import { SimSource } from '../src/core/data/SimSource';
import { makePast } from '../src/core/past/market';
import { unpacked } from '../src/core/past/pack';
import { PLANS } from '../src/core/past/plan';
import { dayPart, makeSet } from '../src/core/past/sets';
import { madeCols } from './pastData';

/* eslint-disable @typescript-eslint/no-explicit-any */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** The next n candles after a place, as "date clock". */
const after = (mk: any, p: { d: number; m: number }, tf: TF, n: number) => { const out: string[] = []; let x = p; for (let i = 0; i < n; i++) { const y = nextCandle(mk, x, tf, mk.lenOf)!; expect(y).not.toBeNull(); expect(y.g).toBe(y.d * mk.DAY + y.m); out.push(`${iso(mk.days[y.d])} ${mk.clock(y.g)}`); x = y; } return out; };
const day = (mk: any, i: string) => (mk.days as Date[]).findIndex(d => iso(d) === i);

describe('the candles that are still to come', () => {
  const sim = new SimSource(3, () => 0, null, undefined, { def: NIFTY_MEAN }).mk as any, old = new SimSource(3, () => 0).mk as any;
  it('NIFTY: to the end of the day, then the next morning; later options until 15:45 in a new market', () => {
    const d = day(sim, '2026-12-08'); expect(after(sim, { d, m: 370 }, 15, 4)).toEqual(['2026-12-08 15:30', '2026-12-09 09:15', '2026-12-09 09:30', '2026-12-09 09:45']); const e = old.LIVE0 as number, was = iso(old.days[e]); expect(after(old, { d: e, m: 360 }, 15, 1)).toEqual([`${iso(old.days[e + 1])} 09:15`]); expect(was < iso(old.days[e + 1])).toBe(true);
    expect(after(sim, { d, m: 300 }, 60, 2)).toEqual(['2026-12-08 15:15', '2026-12-09 09:15']); expect(after(sim, { d, m: 389 }, 1, 1)).toEqual(['2026-12-09 09:15']);
  });
  it('weekends and holidays are left out: Republic Day 2027 is no trading day', () => {
    const f = day(sim, '2027-01-22'); expect(f).toBeGreaterThan(0); expect(after(sim, { d: f, m: 375 }, 15, 1)).toEqual(['2027-01-25 09:15']); expect(after(sim, { d: f, m: 0 }, 'D', 3).map(x => x.slice(0, 10))).toEqual(['2027-01-25', '2027-01-27', '2027-01-28']);
  });
  it('weeks and months begin with their first trading day', () => {
    const d = day(sim, '2026-12-08'); expect(after(sim, { d, m: 0 }, 'W', 3).map(x => x.slice(0, 10))).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']); const m = after(sim, { d, m: 0 }, 'M', 3).map(x => x.slice(0, 10)); expect(m).toEqual(['2027-01', '2027-02', '2027-03'].map(k => (sim.days as Date[]).map(iso).find(x => x.startsWith(k))));
  });
  it('NAS100: a day that ends early has fewer of them', () => {
    const nas = new SimSource(3, () => 0, null, undefined, { def: MARKETS.nas100 }).mk as any; for (let d = nas.LIVE0 as number; d < nas.LIVE0 + 60; d++) { nas.utc(d * nas.DAY); if (nas.lenOf(d) !== 210) continue; const l = after(nas, { d, m: 195 }, 15, 1)[0]; expect(l.slice(0, 10)).toBe(iso(nas.days[d + 1])); return; } expect.unreachable('no short day in sixty');
  });
  it('the market of a file: after its last candle the days that follow, with today’s hours', async () => {
    const x = madeCols('nifty', '2026-06-01', '2026-07-02'), m = await makeSet('nifty', x, { now: 1, rev: 't', step: 1 }), part = (k: string) => unpacked(m.parts.get(k)!), mk = makePast({ plan: PLANS.nifty, days: await part(dayPart('nifty')), per: m.set.per, odd: m.set.odd }); mk.put(await Promise.all(m.set.parts.map(p => part(p.k)))); const z = mk.bars(15).bars.at(-1)!;
    expect(`${mk.keys[z.d]} ${mk.clock(z.g)}`).toBe('2026-07-02 15:15'); expect(after(mk, z, 15, 3)).toEqual(['2026-07-03 09:15', '2026-07-03 09:30', '2026-07-03 09:45']); expect(after(mk, z, 'D', 2).map(t => t.slice(0, 10))).toEqual(['2026-07-03', '2026-07-06']); let p = { d: z.d, m: z.m }; for (let i = 0; i < 3000; i++) p = nextCandle(mk, p, 'D', mk.lenOf)!; expect(p.d).toBe(z.d + 3000);      // the calendar grows as far as it is asked for
  });
});
