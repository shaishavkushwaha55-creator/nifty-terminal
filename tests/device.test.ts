// What a device keeps of the private SIM market (0.66.0): Device.ts and Keeper.ts.
import { describe, expect, it, vi } from 'vitest';
import { Keeper } from '../src/core/data/Keeper';
import { SimSource } from '../src/core/data/SimSource';
import { NIFTY_MEAN } from '../src/core/markets';
import type { WorldAction } from '../src/core/sim/lab';
import type { KeptDay, KeptState } from '../src/core/sim/kept';
import { Device, MemoryBox } from '../src/core/storage/Device';

/* eslint-disable @typescript-eslint/no-explicit-any */
const DAY = 7_800, NEW = { smart: true, bp: 1, news: 1, events: 1, fomo: 1, mm: 1, hfAgg: 1, vol: 1, hfOn: true, fut: 6500, opt: 45_000, iv: 2 as const, spread: 1 as const }, ACTS: WorldAction[] = [{ step: 600, kind: 'ctl', data: NEW }];
const make = (seed = 9) => new SimSource(seed, () => 0, null, undefined, { def: NIFTY_MEAN }), tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
const state = (step: number, more: Partial<KeptState> = {}): KeptState => ({ v: 1, step, n: 1, acts: JSON.stringify(ACTS), days: step / DAY, candles: step / 20, last: 1, ev: [], own: [], s: {}, bids: [], asks: [], stops: [], crowd: [], ...more }), day = (n: number): KeptDay => ({ day: n, from: n * 390, n: 390, i: new Int32Array(2), book: new Uint16Array(1), ev: [], lv: [] });
const until = async (f: () => boolean) => { for (let i = 0; i < 400 && !f(); i++) await tick(5); expect(f()).toBe(true); };

describe('the store', () => {
  it('gives the latest close that is not after the market and has the same changes, with all its days', async () => {
    const d = new Device(new MemoryBox(), 'shai0412'); expect(await d.market('nifty/a', 99_999, ACTS)).toBeNull();
    await d.keepMarket('nifty/a', state(DAY), [day(0)]); await d.keepMarket('nifty/a', state(2 * DAY), [day(0), day(1)]); await d.keepMarket('nifty/a', state(3 * DAY), [day(1), day(2)]);
    const got = await d.market('nifty/a', 3 * DAY + 5, ACTS); expect([got!.k.step, got!.days.map(x => x.day)]).toEqual([3 * DAY, [0, 1, 2]]); expect(got!.days[0].i).toBeInstanceOf(Int32Array);
    const before = await d.market('nifty/a', 3 * DAY - 1, ACTS); expect([before!.k.step, before!.days.length]).toEqual([2 * DAY, 2]);      // Google Drive knows less of it than this device, after a power cut
    expect(await d.market('nifty/a', 99_999, [{ step: 600, kind: 'ctl', data: { ...NEW, vol: 2 } }])).toBeNull(); expect(await d.market('nifty/b', 99_999, ACTS)).toBeNull();
  });
  it('keeps the last four closes; a close before others takes the place of those after it', async () => {
    const b = new MemoryBox(), d = new Device(b, 'shai0412'), steps = () => [...b.items.keys()].filter(k => k.includes('/s/')).map(k => Number(k.slice(-10)) / DAY);
    for (let n = 1; n <= 7; n++) await d.keepMarket('nifty/a', state(n * DAY), [day(n - 1)]); expect(steps()).toEqual([4, 5, 6, 7]); expect([...b.items.keys()].filter(k => k.includes('/d/')).length).toBe(7);
    await d.keepMarket('nifty/a', state(5 * DAY), [day(4)]); expect(steps()).toEqual([4, 5]);      // the market was put back to an older copy
  });
  it('a day that is missing: nothing is given', async () => { const b = new MemoryBox(), d = new Device(b, 'x'); await d.keepMarket('a', state(2 * DAY), [day(0), day(1)]); b.items.delete('x\nmarket/a/d/000000'); expect(await d.market('a', 99_999, ACTS)).toBeNull(); });
  it('only the markets that are still opened stay; another person finds nothing; after signing out nothing is there or comes', async () => {
    const b = new MemoryBox(), d = new Device(b, 'shai0412'); await d.others(); await d.keepMarket('nifty/a', state(DAY), [day(0)]); await d.keepMarket('nas100/b', state(DAY), [day(0)]); await d.onlyMarkets(['nas100/b']); expect(await d.market('nifty/a', 99_999, ACTS)).toBeNull(); expect(await d.market('nas100/b', 99_999, ACTS)).not.toBeNull();
    const e = new Device(b, 'rohi1234'); await e.others(); expect([...b.items.keys()]).toEqual(['who']); expect(b.items.get('who')).toBe('rohi1234'); await e.keepMarket('nifty/c', state(DAY), [day(0)]); await e.clear(); expect(b.items.size).toBe(0); await e.keepMarket('nifty/c', state(DAY), [day(0)]); expect(b.items.size).toBe(0);
  });
});

describe('the keeper', () => {
  it('follows a running market: what is kept leads to the same market, with the news of every opening', async () => {
    const b = new MemoryBox(), d = new Device(b, 'x'), a = make(); a.setControls(NEW as any); const k = new Keeper(d, 'nifty/a', a, null, 0, 0); let n = 0;
    for (let i = 0; i < 4; i++) { a.advance(a.mk.eng.fn.toClose!()); await until(() => b.writes > n); await tick(30); n = b.writes; a.advance(1); await tick(5); } a.advance(1_234); k.stop(); expect(n).toBe(4);
    const got = (await d.market('nifty/a', a.steps, a.actions))!; expect([got.k.step, got.days.length]).toEqual([4 * DAY, 4]); const c = make(); c.resume(got.k, got.days, a.actions); c.replay(a.steps, a.actions.slice(got.k.n)); expect(c.mk.eng.candles).toEqual(a.mk.eng.candles); expect(c.mk.eng.candles.filter(x => x.ev.includes('open')).length).toBe(4); expect(c.mk.spot()).toBe(a.mk.spot());
    // the next visit goes on from there, and writes only what is new
    const put: KeptDay[][] = [], seen = { keepMarket: async (key: string, s: KeptState, days: KeptDay[]) => { put.push(days); await d.keepMarket(key, s, days); } }, again = new Keeper(seen, 'nifty/a', c, got.k, 0, 0); c.advance(c.mk.eng.fn.toClose!()); await until(() => put.length === 1); await tick(20); expect(put[0].map(x => x.day)).toEqual([3, 4]); again.stop(); expect((await d.market('nifty/a', c.steps, c.actions))!.k.step).toBe(5 * DAY);
  }, 60_000);
  it('at the highest speed: one write in ten seconds, with the latest close', async () => {
    vi.useFakeTimers(); try {
      const b = new MemoryBox(), d = new Device(b, 'x'), a = make(); a.setControls(NEW as any); const k = new Keeper(d, 'a', a, null); for (let i = 0; i < 3; i++) { a.advance(a.mk.eng.fn.toClose!()); await vi.advanceTimersByTimeAsync(400); } expect(b.writes).toBe(0); await vi.advanceTimersByTimeAsync(400); expect(b.writes).toBe(1); expect((await d.market('a', a.steps, a.actions))!.k.step).toBe(3 * DAY);
      for (let i = 0; i < 2; i++) { a.advance(a.mk.eng.fn.toClose!()); await vi.advanceTimersByTimeAsync(2_000); } expect(b.writes).toBe(1); await vi.advanceTimersByTimeAsync(6_500); expect(b.writes).toBe(2); expect((await d.market('a', a.steps, a.actions))!.k.step).toBe(5 * DAY); k.stop();
    } finally { vi.useRealTimers(); }
  }, 60_000);
  it('no room on this device: the market goes on, and nothing more is tried', async () => {
    const b = new MemoryBox(), a = make(); b.full = true; a.setControls(NEW as any); new Keeper(new Device(b, 'x'), 'a', a, null, 0, 0); a.advance(a.mk.eng.fn.toClose!()); await tick(30); b.full = false; a.advance(DAY); await tick(30); expect([b.writes, b.items.size]).toEqual([0, 0]); expect(a.steps).toBe(2 * DAY);
  }, 60_000);
});
