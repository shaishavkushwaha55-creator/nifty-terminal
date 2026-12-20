import { describe, it, expect } from 'vitest';
import { makeMarket } from '../src/core/sim/market';
import { expiryOf } from '../src/core/sim/history';
import { SimSource, SIM_HISTORY } from '../src/core/data/SimSource';

const isTD = (d: Date) => d.getDay() > 0 && d.getDay() < 6;
const mk = makeMarket(20261220, SIM_HISTORY) as any;
const DAY = mk.DAY as number;
const hist = (mk.M as any[]).filter(b => b.hist);
const dayBars: { o: number; c: number; h: number; l: number }[] = [];
for (let i = 0; i < hist.length; i += DAY) dayBars.push({ o: hist[i].o, c: hist[i + DAY - 1].c, h: 0, l: 0 });

describe('5-year realistic history (R3 groundwork)', () => {
  it('has 1,310 days of 1-minute candles, starting at least 5 years before the live market', () => {
    expect(hist.length).toBe(1310 * DAY);
    const first = mk.days[hist[0].d] as Date, live = mk.days[mk.LIVE0] as Date;
    expect(live.getTime() - first.getTime()).toBeGreaterThan(5 * 365 * 86400e3);
    expect(mk.bars('D').n).toBeGreaterThan(1550);       // plus one year of daily-only bars
  });
  it('is the same for the same seed and different for another seed', () => {
    const a = makeMarket(20261220, SIM_HISTORY) as any, b = makeMarket(7, SIM_HISTORY) as any;
    expect(a.M[1000].c).toBe(mk.M[1000].c);
    expect(a.M[1000].c).not.toBe(b.M[1000].c);
  });
  it('ends exactly where the live market starts (24,000), so saved worlds resume unchanged', () => {
    expect(hist[hist.length - 1].c).toBe(24000);
    const oldMk = makeMarket(20261220) as any;         // v2 history
    oldMk.liveSteps(3000); mk.liveSteps(3000);
    expect(mk.eng.last).toBe(oldMk.eng.last);
  });
  it('daily moves look like an index: typical daily move 0.5–1.6 %', () => {
    const rets = dayBars.slice(1).map((b, i) => Math.log(b.c / dayBars[i].c));
    const sd = Math.sqrt(rets.reduce((s, r) => s + r * r, 0) / rets.length);
    expect(sd).toBeGreaterThan(0.005); expect(sd).toBeLessThan(0.016);
  });
  it('has gaps: most small, some large (> 0.5 %) on 3–25 % of days', () => {
    const big = dayBars.slice(1).filter((b, i) => Math.abs(b.o / dayBars[i].c - 1) > 0.005).length / (dayBars.length - 1);
    expect(big).toBeGreaterThan(0.03); expect(big).toBeLessThan(0.25);
  });
  it('has trends both ways: some 20-day stretches above +6 % and below −6 %', () => {
    let up = 0, dn = 0;
    for (let i = 20; i < dayBars.length; i++) { const r = dayBars[i].c / dayBars[i - 20].c - 1; if (r > 0.06) up++; if (r < -0.06) dn++; }
    expect(up).toBeGreaterThan(0); expect(dn).toBeGreaterThan(0);
  });
  it('volume is U-shaped through the day (open and close busier than midday)', () => {
    const avg = (from: number, to: number) => { let s = 0, n = 0; for (let i = 0; i < hist.length; i++) { const m = hist[i].m; if (m >= from && m < to) { s += hist[i].v; n++; } } return s / n; };
    expect(avg(0, 30)).toBeGreaterThan(1.3 * avg(150, 225));
    expect(avg(345, 375)).toBeGreaterThan(1.1 * avg(150, 225));
  });
  it('expiry days move more in the last 90 minutes than other days', () => {
    const info = mk.histInfo as { d: number; expiry: string | null }[];
    const lateMove = (exp: boolean) => { let s = 0, n = 0; info.forEach((x, k) => { if (!!x.expiry !== exp) return; for (let m = DAY - 90; m < DAY; m++) { const b = hist[k * DAY + m]; s += Math.abs(b.c - b.o); n++; } }); return s / n; };
    expect(lateMove(true)).toBeGreaterThan(1.2 * lateMove(false));
    expect(info.filter(x => x.expiry).length).toBeGreaterThan(255);   // about one per week
  });
  it('expiry rule: Thursday until 31 Aug 2025, Tuesday from 1 Sep 2025, earlier day on a holiday', () => {
    expect(expiryOf(new Date(2025, 7, 28), isTD)).toBe('monthly');        // Thu 28 Aug 2025, last Thursday expiry
    expect(expiryOf(new Date(2025, 7, 26), isTD)).toBe(null);             // Tue 26 Aug 2025: not yet
    expect(expiryOf(new Date(2025, 8, 2), isTD)).toBe('weekly');          // Tue 2 Sep 2025, first Tuesday expiry
    expect(expiryOf(new Date(2025, 8, 30), isTD)).toBe('monthly');        // last Tuesday of Sep 2025
    const hol = (d: Date) => isTD(d) && !(d.getFullYear() === 2026 && d.getMonth() === 0 && d.getDate() === 27);
    expect(expiryOf(new Date(2026, 0, 26), hol)).toBe('monthly');         // Tue 27 Jan 2026 (last Tuesday) closed → Mon 26 Jan
    expect(expiryOf(new Date(2026, 0, 27), hol)).toBe(null);
  });
  it('the terminal sim uses this history', () => {
    const s = new SimSource(3);
    expect(s.getHistory(1).length).toBeGreaterThan(1310 * DAY);
  });

  it('uses the real NSE holiday calendar (checked against NSE circulars)', () => {
    const key = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const all = new Set((mk.days as Date[]).map(key));
    for (const h of ['2022-10-24', '2023-06-29', '2024-01-22', '2024-11-20', '2025-03-14', '2026-01-15', '2026-11-24'])
      expect(all.has(h)).toBe(false);
    expect(all.has('2023-06-28')).toBe(true);                               // the original Bakri Id date became a trading day
    expect(key(mk.days[mk.LIVE0])).toBe('2026-11-30');                    // live market still starts on 30 Nov 2026
    const info = mk.histInfo as { d: number; expiry: string | null }[], exp = new Map(info.map(x => [key(mk.days[x.d]), x.expiry]));
    expect(exp.get('2023-06-28')).toBe('monthly');                         // Thu 29 Jun 2023 closed → Wed 28 Jun (real expiry)
    expect(exp.get('2026-11-23')).toBe('monthly');                         // Tue 24 Nov 2026 closed → Mon 23 Nov
  });

  it('the same seed always gives exactly the same 5-year chart (reference values, 20 Dec 2026)', () => {
    // If this test ever fails, the history model changed and saved markets would show a different past.
    // Change the model only as a new version (realistic@2) and keep this one for existing markets.
    const pick = [0, 100000, 250000, 491249].map(i => [mk.M[i].o, mk.M[i].h, mk.M[i].l, mk.M[i].c, mk.M[i].v]);
    expect(pick).toEqual([[19798, 19843, 19794, 19832, 361], [20586, 20588, 20586, 20587, 50], [21469, 21475, 21459, 21461, 73], [23996, 24000, 23992, 24000, 87]]);
    const d = mk.bars('D').bars;
    expect([d[0].o, d[0].c]).toEqual([22709, 22822]);
    expect([d[500].o, d[500].h, d[500].l, d[500].c]).toEqual([19857, 20161, 19794, 20109]);
  });
});
