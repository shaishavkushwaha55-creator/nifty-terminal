// Shared by the tests of a private SIM market that is opened again (kept.test.ts, calm.test.ts): is it the same market, down to the last order in its book?
import { expect } from 'vitest';
import { SimSource } from '../src/core/data/SimSource';
import { MARKETS, NIFTY_LATE, NIFTY_MEAN, fxDefaults } from '../src/core/markets';
import { dayEnds, fits, packDay, type KeptDay, type KeptState } from '../src/core/sim/kept';
import type { WorldAction } from '../src/core/sim/lab';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** A new market; later: without the years before it, which come later (0.66.1). */
export type Make = (later?: boolean) => SimSource;
export const SMART = { smart: true, bp: 1, news: 1, events: 1, fomo: 1, mm: 1, hfAgg: 1, vol: 1, hfOn: true }, NEW = { ...SMART, fut: 6500, opt: 45_000, iv: 2 as const, spread: 1 as const }, ctl = (step: number, data: any): WorldAction => ({ step, kind: 'ctl', data }), cmd = (step: number, name: any, a = 1): WorldAction => ({ step, kind: 'cmd', name, a });
export const nifty = (seed: number, def?: any): Make => later => new SimSource(seed, () => 0, null, undefined, def ? { def } : undefined, later), nas = (seed: number): Make => later => new SimSource(seed, () => 0, null, undefined, { def: MARKETS.nas100, fx: fxDefaults(MARKETS.nas100) }, later);
/** Everything that the market is, in words: candles, books, stops, traders, bots, chance, options, charts. */
export const all = (s: SimSource) => {
  const e = s.mk.eng, { fn, stops, byId, bids, asks, candles, ...rest } = e as any; void byId;
  return { steps: s.steps, own: fn.inside.get(), rest, candles: candles.map((c: any) => ({ ...c, ht: c.ht && { ...c.ht, q: [...c.ht.q] } })), stops: stops.map(({ cb, ...x }: any) => ({ ...x, cb: typeof cb })), bids: [...bids], asks: [...asks], ids: [...e.byId.keys()], same: [...e.byId.values()].every(o => (o.s > 0 ? e.bids : e.asks).get(o.p)!.includes(o)),
    cursor: s.mk.S.cursor, tick: s.tick(), charts: ([1, 5, 60, 'D', 'W'] as const).map(t => { const b = s.mk.bars(t); return b.bars.slice(Math.max(0, b.n - 900), b.n); }), vwap: s.mk.vwapAt(s.mk.curIdx()), iv: s.mk.ivAtm(), chain: s.def.options ? [0, 1].map(k => s.getOptionChain(8, k)) : null, book: s.book20({ type: 'FUT' }), opt: s.def.options ? s.book20({ type: 'CE', strike: s.getOptionChain(0).atm, expiry: s.expiryList()[0].d }) : null,
    day: s.mk.options?.d ?? null, tv: s.turnover(), n: s.contracts(), exp: s.expiryList(), fut: s.mk.quote({ type: 'FUT' }), sigma: s.patchMarket().sigma, prev: s.mk.prevClose(), heat: s.bookNow(), ctl: s.controls(), events: s.events(200), close: s.atClose, actions: s.actions };
};
/** In words, with the names in one order: which contract was looked at first says nothing about the market. */
export const words = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
export const same = (a: SimSource, b: SimSource) => { const x = all(a), y = all(b), off = (Object.keys(x) as (keyof typeof x)[]).filter(k => words(x[k]) !== words(y[k])); for (const k of off) expect(y[k], k).toEqual(x[k]); expect(off).toEqual([]); };
/** A market from its first step on, stopping at every close: what a device would have kept there. */
export function run(make: Make, to: number, acts: WorldAction[]) {
  const s = make(), at: KeptState[] = []; let left = acts.slice();
  while (s.steps < to) { const stop = Math.min(to, s.steps + (s.mk.eng.fn.toClose!()), ...left.filter(a => a.step > s.steps).map(a => a.step)); const now = left.filter(a => a.step <= stop); left = left.filter(a => a.step > stop); s.replay(stop, now.filter(a => a.step < stop)); if (s.atClose) { const k = s.keepsake()!; expect(k).not.toBeNull(); at.push(k); } s.replay(stop, now.filter(a => a.step === stop)); }
  return { s, at };
}
/** Written to the browser's database and read again. */
export const stored = <T,>(x: T): T => structuredClone(x);
export const daysOf = (s: SimSource, n: number): KeptDay[] => { let from = 0; return dayEnds(s.mk.eng.candles, n).map(e => { const d = packDay(s.mk.eng.candles, from, e); from = e; return stored(d); }); };
export const back = (make: Make, k: KeptState, days: KeptDay[], to: number, acts: WorldAction[], mark?: () => void) => { const b = make(); expect(fits(k, to, acts)).toBe(true); b.resume(stored(k), days.slice(0, k.days), acts); b.replay(to, acts.slice(k.n), mark); return b; };
/** The kinds of private markets there are, each with what a user changes in it. */
export const KINDS: [string, Make, number, WorldAction[]][] = [
  ['NIFTY as a new one begins today', nifty(412, NIFTY_MEAN), 47_311, [ctl(600, NEW), cmd(9_000, 'newsNow'), ctl(24_000, { vol: 1.6, bp: 2 }), cmd(24_100, 'bpProgram', -1), cmd(41_007, 'hunt', -1), cmd(44_444, 'leak', 1)]],
  ['NIFTY that was given the real size, the new prices and the gap on its way, with the close of 15:30', nifty(28_275), 45_020, [ctl(600, SMART), ctl(21_222, { fut: 6500, opt: 33_500 }), ctl(26_004, { opt: 45_000, iv: 2 }), ctl(33_785, { spread: 1 })]],
  ['NIFTY until 15:45, settled at the last price', nifty(77, NIFTY_LATE), 31_900, [ctl(600, NEW), cmd(8_000, 'flash'), cmd(15_900, 'ice')]],
  ['NIFTY without the smart bots, as in the first versions', nifty(5), 38_000, [ctl(700, { fomo: 1.5, mm: 0.7 }), cmd(23_000, 'bigNews', -1)]],
  ['NAS100', nas(31), 62_000, [ctl(600, SMART), ctl(30_000, { per: 4_000_000 }), cmd(41_500, 'newsNow', -1)]],
];
