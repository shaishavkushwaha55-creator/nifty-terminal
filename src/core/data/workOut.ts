// A private SIM market as it was saved (its seed, its number of steps, what the user changed) becomes a running one again: from the last close that this device kept, else from its first step.
//
// Worked out in one go, with everything that belongs to a market on the screen, 50 market days took 1.2 GB of memory: the browser of a phone gives a page no more than that, closes it, opens it
// again, and the market began from its first step once more, for ever (0.66.1). Every step leaves 32 KB behind that nobody needs any more, and a browser lets that grow to two or three times of
// what is in use before it cleans. So as little as possible is in use while steps are worked out:
//   1. until the last close: a small market without the years before it and with the candles of its last two days alone; a day that is over is only numbers by then
//   2. the day in which it ends: a market with all its days and its options, but still without the years before it
//   3. the years before it come last
// It goes a piece at a time, with a rest between two pieces, and every second the last close is written down: a page that is closed all the same goes on from there. The result is the same
// market, down to the last order in its book (tests/calm.test.ts), with a third of the memory.
import { packDay, type KeptDay, type KeptState } from '../sim/kept';
import type { WorldAction } from '../sim/lab';
import { Keeper } from './Keeper';
import { WORK, type SimSource } from './SimSource';
import type { Device } from '../storage/Device';

/** So many steps are worked out without a word: about two days, a quarter of a second to half a second. */
export const AT_ONCE = 16_000;
/** Until here a market that is there already just goes on when another device brought it further; beyond that it is opened anew, which takes less memory and says how far it is. */
export const FAR = 60_000;
/** Nobody needs the market any more: another one was chosen meanwhile, or he signed out. */
export class Left extends Error {}
/** How a long way is worked out. long: the screen says so first. rest: a moment for the browser; it throws Left when nobody needs the market any more. part: how far it is, 0 to 1 of the whole way, so a page that was closed is seen to go on; null: done. */
export interface Calm { long: () => Promise<void>; rest: () => Promise<void>; part: (share: number | null) => void }
export const CALM: Calm = { long: async () => undefined, rest: () => new Promise(r => setTimeout(r, 0)), part: () => undefined };
interface Kept { k: KeptState; days: KeptDay[] }
type Shelf = Pick<Device, 'market' | 'keepMarket' | 'forgetMarket'>;
/** ms between two closes that are written down on the way. */
const WRITE = 1_000;

/** A new market that goes on from what is kept; null: the two do not belong together. */
const goOn = (make: () => SimSource, kept: Kept, acts: WorldAction[]): SimSource | null => { const s = make(); try { s.resume(kept.k, kept.days, acts); return s; } catch { return null; } };

/** The last close before `steps`. This has a function of its own: when it is done nothing holds on to the small market any more, and its memory is free. */
async function lastClose(make: () => SimSource, kept: Kept | null, steps: number, acts: WorldAction[], device: Shelf | null, name: string, calm: Calm): Promise<Kept | null> {
  // no options: they would need the candles that go here, and every day has its own
  let s = kept && goOn(make, kept, acts); if (!s) { if (kept) await device?.forgetMarket(name).catch(() => undefined); s = make(); kept = null; } const mk = s.mk; mk.optionsFrom(Infinity); const c = mk.eng.candles, off = mk.M.length - c.length, days = kept ? kept.days.slice() : [];
  let k = kept?.k ?? null, left = acts.slice(k?.n ?? 0).sort((a, b) => a.step - b.step), gone = 0, written = days.length, wrote = performance.now(), t = wrote;
  const write = async () => { if (!device || !k) return; const from = Math.max(0, written - 1); written = days.length; await device.keepMarket(name, k, days.slice(from)).catch(() => { device = null; }); wrote = performance.now(); };      // no room there: it is worked out without
  for (;;) {
    const close = s.steps + mk.eng.fn.toClose!(); if (close >= steps) break;
    while (s.steps < close) {
      const to = Math.min(close, s.steps + 250); s.pass(to, left.filter(a => a.step < to)); left = left.filter(a => a.step >= to);      // what he changed at the close itself belongs to the day after it
      if (performance.now() - t < WORK) continue; calm.part(s.steps / steps); await calm.rest(); if (days.length > written && performance.now() - wrote >= WRITE) await write(); t = performance.now();
    }
    // the day is over. The one before it once more: the opening of this one wrote its news into its last minute
    const last = days.pop(), from = last ? last.from + last.n : 0; if (last) days.push(packDay(c, last.from, from)); days.push(packDay(c, from, c.length)); k = s.keepsake()!; for (const n = last?.from ?? 0; gone < n; gone++) c[gone] = mk.M[off + gone] = null as never;
  }
  if (days.length > written) await write(); return k && { k, days };
}

/** The day in which it ends, and the device keeps every close from here on. at: the close from which it goes on. */
async function lastDay(src: SimSource, at: KeptState | null, steps: number, acts: WorldAction[], device: Shelf | null, name: string, calm: Calm): Promise<SimSource> {
  const keep = device ? new Keeper(device, name, src, at) : null, mark = keep ? () => keep.mark() : undefined, rest = acts.slice(at?.n ?? 0);
  try { if (steps - src.steps > 4_000) await src.replayCalmly(steps, rest, mark, calm.rest); else src.replay(steps, rest, mark); return src; } catch (e) { keep?.stop(); throw e; }
}

/** make: a new market with this seed, before its first saved step; later: without the years before it. name: under which this device keeps it. */
export async function workOut(make: (later: boolean) => SimSource, steps: number, acts: WorldAction[], device: Shelf | null, name: string, calm: Calm = CALM): Promise<SimSource> {
  let kept: Kept | null = (await device?.market(name, steps, acts).catch(() => null)) ?? null; const had = !!kept, far = steps - (kept?.k.step ?? 0) > AT_ONCE;
  try {
    if (far) await calm.long();
    try {
      if (far) kept = await lastClose(() => make(true), kept, steps, acts, device, name, calm);
      const small = kept && goOn(() => make(true), kept, acts), at = kept?.k ?? null; kept = null;
      if (small) { const src = await lastDay(small, at, steps, acts, device, name, calm); if (far) await calm.rest(); src.addYears(make(false)); return src; }
    } catch (e) { if (e instanceof Left) throw e; }      // something that nobody has thought of: then in one market from its first step, as before. That takes more memory, but it leads there
    if (had || far) await device?.forgetMarket(name).catch(() => undefined); return await lastDay(make(false), null, steps, acts, device, name, calm);
  } finally { if (far) calm.part(null); }
}
