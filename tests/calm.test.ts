// A long way of a SIM market is worked out calmly (0.66.1, core/data/workOut.ts): in a small market until the last close, then in one with all its days, and the years before it come last.
// It has to be the same market as one that is worked out in one go, and a page that is closed on the way has to go on from where it was.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SimSource } from '../src/core/data/SimSource';
import { AT_ONCE, CALM, Left, workOut, type Calm } from '../src/core/data/workOut';
import { NIFTY_MEAN } from '../src/core/markets';
import { Device, MemoryBox } from '../src/core/storage/Device';
import { KINDS, NEW, cmd, ctl, nifty, same, type Make } from './sameMarket';
import type { WorldAction } from '../src/core/sim/lab';
import { makeReplay } from '../src/core/sim/replay';

/* eslint-disable @typescript-eslint/no-explicit-any */
const DAY = 7_800, make = nifty(9, NIFTY_MEAN), ACTS: WorldAction[] = [ctl(600, NEW), cmd(9_000, 'newsNow'), ctl(DAY * 3, { vol: 1.3 }), cmd(DAY * 3, 'hunt', -1)];
const plain = (m: Make, to: number, acts: WorldAction[]) => { const s = m(); s.replay(to, acts); return s; };
/** The years before the market, minute by minute and day by day, and what is told about their days. */
const past = (s: SimSource) => { const n = s.mk.yearsOf().n; let h = 0; for (let i = 0; i < n; i++) { const b = s.mk.M[i]; for (const x of [b.g, b.d, b.m, b.o, b.h, b.l, b.c, b.v, b.hist ? 1 : 0]) h = (Math.imul(h, 31) + x) | 0; } return { n, h, info: s.mk.histInfo, days: (['D', 'W', 'M'] as const).map(t => { const b = s.mk.bars(t); return b.bars.slice(0, b.n); }), first: s.mk.date(s.mk.M[0].g, true), at: [100_000, n - 1, n, n + 40].map(i => [s.mk.idxOfG(s.mk.M[i].g), s.mk.vwapAt(i)]) }; };
const bench = () => { const seen: (number | null)[] = [], made: boolean[] = [], markets: SimSource[] = []; let rests = 0, stop = Infinity; const calm: Calm = { long: async () => { seen.push(-1); }, rest: async () => { if (++rests > stop) throw new Left('left'); }, part: x => { seen.push(x); } }; return { calm, seen, made, markets, after: (n: number) => { stop = rests + n; }, get rests() { return rests; }, of: (m: Make) => (later: boolean) => { made.push(later); const s = m(later); markets.push(s); return s; } }; };
/** Every look at the clock is so many ms after the one before: a computer that is as slow as one likes. */
const slow = (ms: number) => { let t = 0; vi.spyOn(performance, 'now').mockImplementation(() => (t += ms)); };
afterEach(() => { vi.restoreAllMocks(); });

describe('the same market as in one go', () => {
  for (const [name, m, to, acts] of KINDS) it(name, async () => {
    const a = plain(m, to, acts), { calm, made, of } = bench(), b = await workOut(of(m), to, acts, null, 'x', calm); same(a, b); expect(past(b)).toEqual(past(a)); expect(made).toEqual([true, true, false]);
    // and it goes on the same way: through another close, in steps of other sizes, with something that the user does, also with the volume of the years before
    for (const s of [a, b]) { s.advance(7); s.advance(4_300); s.setControls({ vol: 0.8, ...(s.fx ? { per: 2_000_000 } : { fut: 9_000 }) }); s.command('newsNow', 1); s.advance(s.fx ? 24_000 : 5_200); } same(a, b); expect(past(b)).toEqual(past(a));
  }, 240_000);
  it('wherever it ends: in a day, at a close, right after one, at a change; a slow computer rests more often', async () => {
    slow(60); for (const to of [DAY * 3 - 1, DAY * 3, DAY * 3 + 1, DAY * 4 + 3_000]) { const acts = ACTS.filter(a => a.step <= to), w = bench(); same(plain(make, to, acts), await workOut(w.of(make), to, acts, null, 'x', w.calm)); expect(w.rests).toBeGreaterThan(20); const p = w.seen.slice(1, -1) as number[]; expect([w.seen[0], w.seen[w.seen.length - 1]]).toEqual([-1, null]); expect(p.every((x, i) => x > 0 && x < 1 && (!i || x >= p[i - 1]))).toBe(true); }
  }, 240_000);
  it('a Bar Replay on it is the same too: in the live days and in the years before', async () => {
    const to = DAY * 4 + 3_000, a = plain(make, to, ACTS), b = await workOut(make, to, ACTS, null, 'x'); for (const back of [30, 700, 60_000, 400_000]) { const [x, y] = [a, b].map(s => { const r = makeReplay(s.mk, { capital: 500_000 }), j = s.mk.M.length - back; r.seek(j); const e = r.expiries(); return [r.spot(), r.now().d, e[0].d, r.chain(e[0].d, 3), r.ivAtm(), r.vwapAt(j), r.bars(15).bars.slice(-20)]; }); expect(y).toEqual(x); }
  }, 240_000);
  it('a short way is worked out at once, without a word', async () => {
    const a = bench(), s = await workOut(a.of(make), 12_000, ACTS.slice(0, 2), null, 'x', a.calm); same(plain(make, 12_000, ACTS.slice(0, 2)), s); expect([a.made, a.seen]).toEqual([[false], []]);
  }, 240_000);
});

describe('what the device keeps on the way', () => {
  it('the last close and all its days: the next opening goes on from there', async () => {
    const box = new MemoryBox(), d = new Device(box, 'x'), to = DAY * 4 + 3_000, a = bench(); same(plain(make, to, ACTS), await workOut(a.of(make), to, ACTS, d, 'nifty/a', a.calm));
    const got = (await d.market('nifty/a', to, ACTS))!; expect([got.k.step, got.days.length]).toEqual([DAY * 4, 4]); const b = bench(), s = await workOut(b.of(make), to + 500, ACTS, d, 'nifty/a', b.calm); same(plain(make, to + 500, ACTS), s); expect([b.made, b.seen]).toEqual([[true, false], []]);
    expect(past(s)).toEqual(past(plain(make, to + 500, ACTS)));
  }, 240_000);
  it('a page that is closed on the way: the next one goes on from the close before that, and it is the same market', async () => {
    slow(100); const box = new MemoryBox(), d = new Device(box, 'x'), to = DAY * 5 + 1_000, a = bench(); a.after(100); await expect(workOut(a.of(make), to, ACTS, d, 'nifty/a', a.calm)).rejects.toThrow('left'); expect(a.seen[a.seen.length - 1]).toBeNull();
    const got = (await d.market('nifty/a', to, ACTS))!; expect(got.k.step).toBeGreaterThanOrEqual(DAY * 2); expect(got.k.step).toBeLessThan(DAY * 4); const b = bench(), s = await workOut(b.of(make), to, ACTS, d, 'nifty/a', b.calm); expect(b.rests).toBeLessThan(140); vi.restoreAllMocks(); same(plain(make, to, ACTS), s);
    const last = (await d.market('nifty/a', to, ACTS))!; expect([last.k.step, last.days.length]).toEqual([DAY * 5, 5]); const c = plain(make, to, ACTS), r = make(); r.resume(last.k, last.days, ACTS); r.replay(to, ACTS.slice(last.k.n)); same(c, r);      // every day is there as it was, also those that were written in two visits
  }, 240_000);
  it('the user began to trade options long after that close: the small market knows no options and does not miss the candles that are gone', async () => {
    slow(100); const [, m, , acts] = KINDS[1], to = 7_500 * 7 + 900, d = new Device(new MemoryBox(), 'x'), a = bench(); a.after(70); await expect(workOut(a.of(m), to, acts, d, 'nifty/a', a.calm)).rejects.toThrow('left'); const k = (await d.market('nifty/a', to, acts))!.k; expect(k.step).toBeLessThan(acts[1].step);
    const b = bench(), s = await workOut(b.of(m), to, acts, d, 'nifty/a', b.calm); vi.restoreAllMocks(); same(plain(m, to, acts), s); expect(b.markets[0].mk.options).toBeNull(); expect(b.markets[0].mk.eng.candles.filter(x => x).length).toBeLessThan(900); expect(b.markets[1]).toBe(s); expect(s.mk.options).not.toBeNull();
  }, 240_000);
  it('a page that is closed in the last part: the same', async () => {
    slow(100); const d = new Device(new MemoryBox(), 'x'), to = DAY * 3 + 7_000, a = bench(), all = bench(); await workOut(all.of(make), to, ACTS, null, 'x', all.calm); a.after(all.rests - 6); await expect(workOut(a.of(make), to, ACTS, d, 'nifty/a', a.calm)).rejects.toThrow('left'); expect(a.made).toEqual([true, true]); vi.restoreAllMocks(); await new Promise(r => setTimeout(r, 20));
    const b = bench(); same(plain(make, to, ACTS), await workOut(b.of(make), to, ACTS, d, 'nifty/a', b.calm)); expect(b.made).toEqual([true, false]);
  }, 240_000);
  it('something else is kept under this name: it goes, and the market is worked out from its first step', async () => {
    const d = new Device(new MemoryBox(), 'x'), to = DAY * 3 + 100, other = nifty(10, NIFTY_MEAN); await workOut(l => other(l), to, ACTS, d, 'nifty/a', CALM); const was = (await d.market('nifty/a', to, ACTS))!;
    for (const far of [to, DAY * 3 + 100 + AT_ONCE + 5_000]) { const b = bench(); await d.forgetMarket('nifty/a'); await d.keepMarket('nifty/a', was.k, was.days); same(plain(make, far, ACTS), await workOut(b.of(make), far, ACTS, d, 'nifty/a', b.calm)); await new Promise(r => setTimeout(r, 10)); const now = await d.market('nifty/a', far, ACTS); if (now) { const r = make(); r.resume(now.k, now.days, ACTS); r.replay(far, ACTS.slice(now.k.n)); same(plain(make, far, ACTS), r); } }
  }, 240_000);
  it('something goes wrong in the small market: it is worked out as before', async () => {
    const to = DAY * 3 + 100, d = new Device(new MemoryBox(), 'x');
    for (const fails of [1, 2]) { const w = bench(), of = w.of(make); let n = 0; const s = await workOut(later => { const x = of(later); if (later && ++n === fails) x[fails === 1 ? 'pass' : 'addYears'] = () => { throw new TypeError('null is not an object'); }; return x; }, to, ACTS, d, 'nifty/a', w.calm); expect(w.made[w.made.length - 1]).toBe(false); expect(w.markets[w.markets.length - 1]).toBe(s); same(plain(make, to, ACTS), s); expect(past(s)).toEqual(past(plain(make, to, ACTS))); expect(w.seen[w.seen.length - 1]).toBeNull(); await new Promise(r => setTimeout(r, 10)); await d.forgetMarket('nifty/a'); }
  }, 240_000);
  it('no room on the device, or no storage at all: it is worked out without', async () => {
    slow(100); const to = DAY * 3 + 200, shelf = { market: async () => { throw new Error('no'); }, keepMarket: vi.fn(async () => { throw new Error('QuotaExceededError'); }), forgetMarket: async () => { throw new Error('no'); } }, b = bench(), s = await workOut(b.of(make), to, ACTS, shelf as any, 'x', b.calm); same(plain(make, to, ACTS), s); expect(shelf.keepMarket).toHaveBeenCalledTimes(1);
  }, 240_000);
});
