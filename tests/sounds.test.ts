// Sounds (0.38.0): what is heard of a player's own account, which sound wins, what was saved before, and that every file is there.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EVENT_SETS, SCREEN_SETS, SOUNDS, SOUND_DEFAULTS, levelOf, loudest, packsOf, soundPrefsOf } from '../src/core/sounds';
import { TradeEar, fresh, marginLow, marginOf } from '../src/app/useSounds';

/* eslint-disable @typescript-eslint/no-explicit-any */
const world = () => { const A: any = { trades: [], orders: [], lot: 65 }, adv: any[] = [], src: any = { mk: { A }, remote: { adv: { list: () => adv } } }; let now = 0; const ear = new TradeEar(), look = () => { const out: string[] = []; now += 200; ear.look(src, x => out.push(x), now); return out; }; look(); now += 3000; look(); return { A, adv, src, look, later: (ms: number) => { now += ms; } }; };
const trade = (why: string, x: object = {}) => ({ t: '22 Dec 09:20', name: 'NIFTY FUT', side: 1, qty: 65, px: 24000, why, ...x });
describe('what is heard of the own account', () => {
  it('an order that waits, its fill, a target and a stop', () => {
    const w = world(); w.A.orders.push({ id: 1, type: 'LMT', lots: 2 }); expect(w.look()).toEqual(['placed']); expect(w.look()).toEqual([]);
    w.A.orders.length = 0; w.A.trades.unshift(trade('Limit')); expect(w.look()).toEqual(['filled']); expect(w.look()).toEqual([]);
    w.A.orders.push({ id: 2, type: 'LMT', exit: true }, { id: 3, type: 'SL', exit: true }); expect(w.look()).toEqual([]);      // a target and a stop are not new orders of his
    w.A.trades.unshift(trade('Target hit', { side: -1 })); expect(w.look()).toEqual(['tp']); w.A.trades.unshift(trade('Nifty stop level hit', { side: -1, px: 23990 })); expect(w.look()).toEqual(['sl']); w.A.trades.unshift(trade('Margin call', { px: 23980 })); expect(w.look()).toEqual(['square']);
  });
  it('an order that fills part by part is heard once, at its last lot; not at all when the rest was cancelled', () => {
    const w = world(), o: any = { id: 7, type: 'MKT', hot: true, all: 200, lots: 160, done: 40 }; w.A.orders.push(o); const t: any = trade('Market', { oid: 7, qty: 40 * 65 }); w.A.trades.unshift(t); expect(w.look()).toEqual([]);
    t.qty = 120 * 65; o.done = 120; expect(w.look()).toEqual([]); t.qty = 200 * 65; w.A.orders.length = 0; expect(w.look()).toEqual(['filled']); expect(w.look()).toEqual([]);
    const o2: any = { id: 8, type: 'MKT', hot: true, all: 100, lots: 70, done: 30 }; w.A.orders.push(o2); w.A.trades.unshift(trade('Market', { oid: 8, qty: 30 * 65 })); expect(w.look()).toEqual([]); w.A.orders.length = 0; expect(w.look()).toEqual([]);
  });
  it('an iceberg or a TWAP: once when it starts, once when it is done', () => {
    const w = world(), x: any = { id: 20, k: 'twap', st: 'on', lots: 100, done: 0 }; w.adv.push(x); expect(w.look()).toEqual(['placed']); const t: any = trade('TWAP', { oid: 20 }); w.A.trades.unshift(t); expect(w.look()).toEqual([]); x.st = 'done'; x.done = 100; t.qty = 6500; expect(w.look()).toEqual(['filled']);
  });
  it('two trades that look the same are two; another account is not news', () => {
    const w = world(); w.A.trades.unshift(trade('Ticket')); expect(w.look()).toEqual(['filled']); w.A.trades.unshift(trade('Ticket')); expect(w.look()).toEqual(['filled']); w.A.trades.unshift(trade('Ticket'), trade('Ticket')); expect(w.look()).toEqual(['filled', 'filled']); expect(w.look()).toEqual([]);
    expect(fresh(['x', 'a', 'b'], ['a', 'b'], 2)).toBe(1); expect(fresh(['a', 'a', 'b'], ['a', 'b'], 2)).toBe(1); expect(fresh(['a', 'a', 'b'], ['a', 'b', 'c'], 3)).toBe(1); expect(fresh(['p', 'q'], ['a', 'b'], 2)).toBe(0); expect(fresh([], ['a'], 1)).toBe(0); expect(fresh(['a', 'b'], [], 0)).toBe(2);
  });
  it('a market maker\'s quotes are never heard, and what stands behind them is not heard again', () => {
    const w = world(); w.A.trades.unshift(trade('Manual exit')); expect(w.look()).toEqual(['filled']); for (let i = 0; i < 5; i++) { w.A.trades.unshift(trade('Quotes', { qty: 65 * i })); expect(w.look()).toEqual([]); }
  });
  it('a market that was just opened: its old trades and orders are not news; a device that follows gets new objects each time', () => {
    const w = world(), old = { trades: [trade('Limit'), trade('Target hit', { px: 24010 })], orders: [{ id: 5, type: 'LMT', lots: 1 }], lot: 65 }; w.src.mk = { A: { trades: [], orders: [], lot: 65 } }; const src2: any = { ...w.src, mk: { A: { trades: [], orders: [], lot: 65 } } }, ear = new TradeEar(), out: string[] = [];
    ear.look(src2, x => out.push(x), 0); src2.mk = { A: old }; ear.look(src2, x => out.push(x), 900); ear.look(src2, x => out.push(x), 4000); for (let i = 0; i < 4; i++) { src2.mk = { A: JSON.parse(JSON.stringify(old)) }; ear.look(src2, x => out.push(x), 5000 + i * 200); } expect(out).toEqual([]);
    src2.mk = { A: { ...old, trades: [trade('Stop-loss hit', { px: 23970 }), ...old.trades] } }; ear.look(src2, x => out.push(x), 7000); expect(out).toEqual(['sl']);
  });
});
describe('which sound, how loud', () => {
  it('the margin warning comes once, and again only after the margin was fine', () => { const b = (p: number) => ({ need: 100, equity: p }); let low = false; const seen = [120, 80, 69, 71, 66, 84, 86, 72, 60].map(p => { const was = low; low = marginLow(low, b(p)); return low && !was; }); expect(seen).toEqual([false, false, true, false, false, false, false, false, true]); expect(marginLow(true, { need: 0, equity: 5 })).toBe(false); expect(marginLow(true, null)).toBe(false); });
  it('the margin of a competition, and of a private market that has a margin account (0.44.1)', () => { const a = { need: 100, equity: 60 } as any; expect(marginOf({ bal: a } as any, null)).toBe(a); expect(marginOf({ bal: null } as any, { marginAccount: () => ({ balance: 1, equity: 1, used: 1, free: 1 }) })).toBe(null); expect(marginOf(null, { marginAccount: () => ({ balance: 5, equity: 3, used: 6, free: 0 }) })).toEqual({ need: 6, equity: 3 }); expect(marginOf(null, { marginAccount: () => null })).toBe(null); expect(marginOf(null, null)).toBe(null); });
  it('only the most important of one moment', () => { expect(loudest(['filled', 'tp', 'alert'])).toBe('tp'); expect(loudest(['tp', 'square', 'sl'])).toBe('square'); expect(loudest(['placed', 'filled'])).toBe('filled'); expect(loudest([])).toBe(null); });
  it('mute, switch and volume of each group', () => {
    const p = { ...SOUND_DEFAULTS, trade: { on: true, v: 0.5 }, alert: { on: false, v: 0.9 }, screen: { on: true, v: 0.1 } }; expect(levelOf(p, 'filled')).toBe(0.5); expect(levelOf(p, 'join')).toBe(0); expect(levelOf(p, 'click')).toBe(0.1); expect(levelOf({ ...p, mute: true }, 'filled')).toBe(0);
  });
  it('nothing saved yet: the volume of the alerts goes on; broken values take the defaults', () => {
    expect(soundPrefsOf(undefined, { volume: 0.2 })).toMatchObject({ trade: { on: true, v: 0.2 }, alert: { on: true, v: 0.2 }, screen: { v: SOUND_DEFAULTS.screen.v } }); expect(soundPrefsOf(undefined)).toEqual(SOUND_DEFAULTS);
    expect(soundPrefsOf({ set: 'nope', trade: { v: 7 }, repeat: 9, mute: 'x' })).toEqual(SOUND_DEFAULTS); const mine = { ...SOUND_DEFAULTS, mute: true, set: 'yaru', trade: { on: false, v: 0 } }; expect(soundPrefsOf(mine, { volume: 0.9 })).toEqual(mine);
  });
  it('every sound of every set is in its pack, as an MP3', () => {
    const ids = SOUNDS.map(s => s.id).sort(); for (const e of Object.values(EVENT_SETS)) for (const s of Object.values(SCREEN_SETS)) expect([...Object.keys(e), ...Object.keys(s)].sort()).toEqual(ids);
    for (const f of [...Object.values(EVENT_SETS), ...Object.values(SCREEN_SETS)].flatMap(s => Object.values(s).flat().map(x => x[0]))) { const [p, n] = f.split('/'), file = `public/s/${p}.pack`; expect(existsSync(file)).toBe(true); const b = readFileSync(file), k = b.readUInt32LE(0), at = JSON.parse(b.subarray(4, 4 + k).toString())[n]; expect(at, f).toBeTruthy(); const m = b.subarray(4 + k + at[0], 4 + k + at[0] + at[1]); expect(m.length).toBe(at[1]); expect(m.subarray(0, 3).toString() === 'ID3' || (m[0] === 0xff && (m[1] & 0xe0) === 0xe0), f).toBe(true); }
    expect(packsOf(SOUND_DEFAULTS)).toEqual(['ocean', 'snd01']);
    for (const f of readdirSync('public/s')) expect(readFileSync(`docs/s/${f}`).equals(readFileSync(`public/s/${f}`)), f).toBe(true);      // the website has the same files
  });
});
