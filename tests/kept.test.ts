// A SIM market that goes on from what the device kept (0.66.0, sim/kept.ts): it has to be the same market as one that is worked out from its first step, down to the last order in its book.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { NIFTY_MEAN } from '../src/core/markets';
import { KEPT, dayEnds, fits, openDay, packDay, takeState, type KeptState } from '../src/core/sim/kept';
import { KINDS, NEW, back, cmd, ctl, daysOf, nas, nifty, run, same, stored } from './sameMarket';
// @ts-expect-error a build script without types
import { forServers } from '../scripts/device.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('the same market', () => {
  for (const [name, make, to, acts] of KINDS) it(name, () => {
    const { s: a, at } = run(make, to, acts); expect(at.length).toBeGreaterThan(1); const days = daysOf(a, at[at.length - 1].days), plain = make(); plain.replay(to, acts); same(plain, a);      // stopping at the closes changes nothing
    for (const k of new Set([at[0], at[at.length - 1], at[at.length >> 1]])) same(a, back(make, k, days, to, acts));
    // and it goes on the same way: through another close, in steps of other sizes, with something that the user does
    const b = back(make, at[at.length - 1], days, to, acts); for (const s of [a, b]) { s.advance(7); s.advance(4_300); s.setControls({ vol: 0.8 }); s.command('newsNow', 1); s.advance(5_200); } same(a, b);
  }, 120_000);
  it('the close itself: what the user changes there, before the next day, belongs to the next day', () => {
    const make = nifty(9, NIFTY_MEAN), C = 7_800 * 2, acts = [ctl(600, NEW), ctl(C, { vol: 1.4 }), cmd(C, 'newsNow')], { s, at } = run(make, C + 2_000, acts), k = at.find(x => x.step === C)!; expect(k.n).toBe(1); expect(fits(k, C, acts)).toBe(true); same(s, back(make, k, daysOf(s, k.days), C + 2_000, acts));
  }, 60_000);
  it('while he trades: the account changes nothing in the market, so the state of a running one is that of one worked out', () => {
    const make = nifty(412, NIFTY_MEAN), a = make(), kept: KeptState[] = []; a.setControls(NEW as any); a.onClose = () => { const k = a.keepsake(); if (k) kept.push(k); }; a.advance(900);
    const K = a.getOptionChain(0).atm, exp = a.expiryList()[1].d; for (const side of [1, -1] as const) expect(a.placeOrder({ instrument: { type: 'CE', strike: K + (side > 0 ? 0 : 200), expiry: exp }, side, lots: 2, type: 'MKT' }).ok).toBe(true); expect(a.placeOrder({ instrument: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT', bracket: { niftyStop: a.mk.spot() - 60 } }).ok).toBe(true);
    for (let n = 0; n < 60; n++) { const c = a.mk.eng.fn.toClose!(); a.advance(Math.min(c, 311)); } expect(kept.length).toBeGreaterThan(1); const b = make(), again: KeptState[] = []; b.replay(a.steps, a.actions, () => again.push(b.keepsake()!)); expect(again[0]).toEqual(kept.find(k => k.step === again[0].step));
  }, 60_000);
  it('one that is opened marks the close before the day in which it ends, and not again when it goes on from there', () => {
    const make = nifty(9, NIFTY_MEAN), acts = [ctl(600, NEW)], a = make(); let k: KeptState | null = null, n = 0; a.replay(7_800 * 3 + 50, acts, () => { n++; k = a.keepsake(); }); expect([n, k!.step, k!.days]).toEqual([1, 7_800 * 3, 3]);
    const seen: number[] = [], b = make(); b.resume(stored(k!), daysOf(a, 3), acts); b.replay(7_800 * 3 + 90, [], () => seen.push(b.steps)); expect(seen).toEqual([7_800 * 3]);
    const c = make(), at: number[] = []; c.replay(7_800 * 2, acts, () => at.push(c.steps)); expect(at).toEqual([7_800, 7_800 * 2]);      // it was closed when it was saved: that close too
    const d = make(); let none = 0; d.replay(3_000, acts, () => { none++; }); expect(none).toBe(0);      // in its first day there is nothing to keep
  }, 60_000);
});

describe('which kept market is taken', () => {
  const make = nifty(9, NIFTY_MEAN), acts = [ctl(600, NEW), cmd(9_000, 'newsNow')], { at } = run(make, 7_800 * 2 + 40, acts), k = at[1];
  it('only one of the same market, not later than what is asked for', () => {
    expect(fits(k, k.step, acts)).toBe(true); expect(fits(k, k.step - 1, acts)).toBe(false); expect(fits({ ...k, v: KEPT + 1 }, 99_999, acts)).toBe(false);
    expect(fits(k, 99_999, [ctl(600, { ...NEW, vol: 1.1 }), acts[1]])).toBe(false); expect(fits(k, 99_999, acts.slice(0, 1))).toBe(false);      // something else was changed, or less
    expect(fits(k, 99_999, [...acts, ctl(k.step, { vol: 2 })])).toBe(true); expect(fits(k, 99_999, [...acts, ctl(k.step - 1, { vol: 2 })])).toBe(false);      // changed later; or on another device at a step that is already over here
  });
  it('one that does not belong to it is refused, so that the market is worked out again', () => {
    const a = make(); a.replay(k.step, acts); const days = daysOf(a, k.days); expect(() => make().resume(k, days.slice(1), acts)).toThrow(); expect(() => make().resume(k, days.slice(0, 1), acts)).toThrow(); expect(() => nas(9)().resume(k, days, acts)).toThrow(); expect(() => make().resume({ ...k, last: k.last + 1 }, days, acts)).toThrow();
  });
  it('is only taken at a close', () => { const s = make(); expect(takeState(s.mk.eng, [])).toBeNull(); s.replay(7_799, acts.slice(0, 1)); expect(s.keepsake()).toBeNull(); s.advance(1); expect(s.keepsake()).not.toBeNull(); s.advance(1); expect(s.keepsake()).toBeNull(); });
});

describe('the candles of a day', () => {
  it('come back as they were, with their order flow, their book and their news', () => {
    const { s } = run(nifty(412, NIFTY_MEAN), 7_800 * 2 + 40, [ctl(600, NEW), ctl(9_000, { vol: 1.7 }), cmd(9_100, 'bigNews')]), c = s.mk.eng.candles.map(({ d, g, ...x }: any) => { void d; void g; return x; }); let from = 0, bytes = 0;
    for (const e of dayEnds(s.mk.eng.candles, 2)) { const p = stored(packDay(s.mk.eng.candles, from, e)); bytes += p.i.byteLength + p.book.byteLength; const o = openDay(p, s.mk.hhmm); expect(o).toEqual(c.slice(from, e)); expect(o.some(x => x.ev.length) && o.some(x => x.agg.hg)).toBe(true); from = e; }
    expect(from).toBe(780); expect(bytes / 780).toBeLessThan(600); expect(() => packDay(s.mk.eng.candles, 0, 400)).toThrow();
  });
});

describe('nothing is forgotten', () => {
  const file = (p: string) => readFileSync(new URL('../src/core/' + p, import.meta.url), 'utf8');
  /** The names that a function changes while it lives. */
  const lets = (path: string, fn: string) => { const src = ts.createSourceFile(path, file(path), ts.ScriptTarget.Latest, true), out: string[] = []; src.forEachChild(n => { if (ts.isFunctionDeclaration(n) && n.name?.text === fn) for (const x of n.body!.statements) if (ts.isVariableStatement(x) && x.declarationList.flags & ts.NodeFlags.Let) for (const d of x.declarationList.declarations) out.push(d.name.getText()); }); return out; };
  it('every number that the engine carries from step to step is kept', () => { const own = /get: \(\) => \[([^\]]+)\]/.exec(file('sim/engine.ts'))![1].split(', '), set = /set: v => \{ \[([^\]]+)\] = v; \}/.exec(file('sim/engine.ts'))![1].split(', '); expect(set).toEqual(own); expect(lets('sim/engine.ts', 'makeSim').sort()).toEqual([...own].sort()); });
  it('and every one of the market is worked out again (a new one here: does resumed() have to know it?)', () => {
    expect(lets('sim/market.ts', 'makeMarket').sort()).toEqual(['rs', 'todN', 'lp', 'vr', 'histInfo', 'nowK', 'engN', 'half', 'kept', 'knew', 'since', 'shown', 'from', 'to', 'heard', 'O', 'optFrom', 'ivNow', 'then', 'histV', 'histD', 'histK'].sort());
  });
  it('the market is still the one that was kept: when this fails, look whether a kept state still leads to the same market; if it does not, KEPT goes up. Then the new number goes in here', () => {
    const now = createHash('sha256'); for (const p of ['sim/engine.ts', 'sim/market.ts', 'sim/history.ts', 'arena/flow.ts', 'sim/kept.ts']) now.update(file(p)); expect([KEPT, now.digest('hex').slice(0, 12)]).toEqual([1, 'fbbacba03a33']);
  });
  it('a private market has none of the names by which a Bar Replay knows real prices and files (0.66.1: one of them was given to something else)', () => {
    const names = ['byTime', 'expiriesOn', 'modelMin', 'usual', 'stampAt', 'dayNo', 'past', 'firstEnd', 'standing'], line = file('sim/replay.ts').split('\n').find(l => l.includes('const R = mk as unknown as {'))!; for (const n of names) expect(line).toMatch(new RegExp(`\\b${n}\\?`)); const mk = nifty(9)().mk; expect(names.filter(n => n in mk)).toEqual([]);
  });
  it('the servers get the market without it: nothing has to be deployed there', () => {
    for (const p of ['sim/engine.ts', 'sim/market.ts']) { const t = file(p); expect(t.match(/\/\/ \[device/g)!.length).toBe(t.match(/\/\/ device\]/g)!.length); const bare = forServers(t); expect(bare.length).toBeLessThan(t.length); expect(/\[device|device\]|inside\??:|resumed|yearsOf/.test(bare)).toBe(false); }
    for (const p of ['cloud/worker.js', 'server/Code.gs']) expect(/fn\.inside|resumed\(|yearsOf/.test(readFileSync(p, 'utf8'))).toBe(false);
  });
});
