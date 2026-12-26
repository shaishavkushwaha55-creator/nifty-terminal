// Margin of futures and sold options in SIM, Bar Replay and BACKTEST (0.65.0): src/core/margin.ts. The numbers are worked out here a second time: by the competition's server, and by hand.
import { describe, expect, it } from 'vitest';
import { LAST_DAY, keepOld, mostLots, needsMargin, purse, spared, type MarginMarket } from '../src/core/margin';
import { SimSource } from '../src/core/data/SimSource';
import { ReplaySource } from '../src/core/data/ReplaySource';
import { freeCash, newAccount } from '../src/core/sim/paper';
import { MARKETS, NIFTY_MEAN, fxDefaults } from '../src/core/markets';
import { planPatch } from '../src/core/patch';
import { marginOf as shownMargin } from '../src/app/useSounds';
import { makePast } from '../src/core/past/market';
import { unpacked } from '../src/core/past/pack';
import { PLANS } from '../src/core/past/plan';
import { PastReplay, PastSource } from '../src/core/past/source';
import { dayPart, makeSet } from '../src/core/past/sets';
import { madeCols } from './pastData';
import { cup } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const LOT = 65, FUT = { type: 'FUT' as const }, inr = (x: number) => `₹${Math.round(x).toLocaleString('en-IN')}`;
const dice = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;
/** A SIM market as a new one begins today. */
const sim = (seed = 412, steps = 600) => { const s = new SimSource(seed, () => 0, null, undefined, { def: NIFTY_MEAN }); s.setControls({ smart: true, fut: 6500, opt: 45_000, iv: 1, spread: 1 } as any); s.advance(steps); return s; };
const opt = (s: SimSource, type: 'CE' | 'PE', off = 0, e = 0) => ({ type, strike: s.getOptionChain(0).atm + off, expiry: s.expiryList()[e].d }), one = (i: any) => ({ type: i.type, K: i.strike, exp: i.expiry });
const go = (s: SimSource, instrument: any, side: 1 | -1, lots = 1, more: any = {}) => s.placeOrder({ instrument, side, lots, type: 'MKT', ...more });
const did = (s: SimSource, instrument: any, side: 1 | -1, lots = 1, more: any = {}) => { const r = go(s, instrument, side, lots, more); expect(r.ok, r.message ?? '').toBe(true); };
/** By hand: what a sold option loses when NIFTY goes 10% against it, from its premium on, and 2% of the value. */
const byHand = (s: SimSource, i: any, got: number, last = false) => { const S = s.mk.spot(); return (Math.max(...[0.9, 0.934, 0.967, 1, 1.033, 1.066, 1.1].map(k => s.mk.quote(one(i) as any, S * k).mid)) - got) * LOT + S * LOT * (last ? 0.04 : 0.02); };

describe('the rule', () => {
  it('is that of the competitions: 300 accounts, each with the same money there and here, also with one more trade', () => {
    const c = cup(5); c.join(1); c.go(700); const h = c.h as any, A = c.A(1) as any, r = dice(77), S0 = h.E.d.last, ex = h.P.expiries().slice(0, 3).map((e: any) => e.d); let risky = 0;
    const m: MarginMarket = { spot: () => h.E.d.last, quote: (i: any, at?: number | null) => (at == null ? h.quoteOf(i) : { ltp: 0, mid: h.P.value(i, at) }), now: () => ({ d: -9 }) };      // no last day: the competitions do not have that part
    const any = () => { const t = r(); if (t < 0.3) return { inst: { type: 'FUT' }, px: S0 + Math.round((r() - 0.5) * 300) }; const i = { type: r() < 0.5 ? 'CE' : 'PE', K: Math.round(S0 / 50) * 50 + Math.round((r() - 0.5) * 24) * 50, exp: ex[Math.floor(r() * ex.length)] }; return { inst: i, px: Math.max(0.05, Math.round(h.quoteOf(i).mid * (0.6 + r() * 0.9) * 20) / 20) }; }, q = () => (Math.floor(r() * 9) - 4 || 1) * LOT, keyOf = (i: any) => (i.type === 'FUT' ? 'FUT' : `${i.exp}|${i.K}|${i.type}`);
    for (let n = 0; n < 300; n++) {
      const pos: any = {}; for (let k = Math.floor(r() * 5); k >= 0; k--) { const x = any(); pos[keyOf(x.inst)] = { inst: x.inst, q: q(), avg: x.px, real: 0 }; } const real = Math.round((r() - 0.5) * 2e5), ch = Math.round(r() * 5_000);
      Object.assign(A, { pos, real, ch, orders: [] }); const B = { ...newAccount(LOT, A.cap - A.base), pos, real, ch }, x = any(), more = { inst: x.inst, side: r() < 0.5 ? 1 : -1, qty: LOT * (1 + Math.floor(r() * 5)), px: x.px };
      for (const [a, b] of [[h.money(A), purse(B, m)], [h.money(A, { inst: more.inst, q: more.side * more.qty, px: more.px }), purse(B, m, more)]]) { expect(b.cash).toBeCloseTo(a.cash, 4); expect(b.equity).toBeCloseTo(a.equity, 4); expect(b.need).toBeCloseTo(a.need, 4); expect(b.free).toBeCloseTo(a.free, 4); expect(b.wait).toBe(0); } if (needsMargin(B)) risky++;
    }
    expect(risky).toBeGreaterThan(200);
  });
  it('futures: 12% of the value; ₹5 lakh are enough for two lots, long or short', () => {
    for (const side of [1, -1] as const) {
      const s = sim(), S = s.mk.spot(), one = S * LOT * 0.12; expect(s.asks({ instrument: FUT, side, lots: 1, type: 'MKT' })).toMatchObject({ most: 2, ok: true }); expect(s.asks({ instrument: FUT, side, lots: 1, type: 'MKT' })!.need).toBeGreaterThan(one - 1); expect(s.asks({ instrument: FUT, side, lots: 1, type: 'MKT' })!.need).toBeLessThan(one + 3 * LOT);
      const no = go(s, FUT, side, 3); expect(no.ok).toBe(false); expect(no.message).toMatch(/^Not enough margin: this order needs about ₹5,[\d,]+, free ₹5,00,000\. At most 2 lots fit\.$/); expect(s.mk.A.orders).toHaveLength(0); expect(s.getPositions()).toHaveLength(0);
      did(s, FUT, side, 2); const m = s.marginUse()!; expect(m.need).toBeCloseTo(2 * s.mk.spot() * LOT * 0.12, 0); expect(m.free).toBeCloseTo(m.equity - m.need, 6); expect(s.getBalance().available).toBe(Math.round(m.free)); expect(go(s, FUT, side, 1).message).toMatch(/Not even one lot fits\.$/);
    }
  });
  it('a sold option: what 10% against it would cost, and 2% of the value; 4% on its last day', () => {
    const s = sim(); for (const type of ['CE', 'PE'] as const) for (const [off, e] of [[0, 0], [300, 0], [-300, 1], [0, 2]]) {
      const i = opt(s, type, off, e), q = s.quote(i), a = s.asks({ instrument: i, side: -1, lots: 1, type: 'MKT' })!; expect(Math.abs(a.need - byHand(s, i, q.bid)), `${type} ${off} ${e}`).toBeLessThan(2); }
    const days = s.expiryList()[0].d - s.mk.now().d, i = opt(s, 'CE', 100); s.advance(days * 390 * 20); expect(s.mk.now().d).toBe(i.expiry); const q = s.quote(i), a = s.asks({ instrument: i, side: -1, lots: 1, type: 'MKT' })!; expect(Math.abs(a.need - byHand(s, i, q.bid, true))).toBeLessThan(2); expect(LAST_DAY).toBe(0.02);
    expect(s.patchMarket().optMargin!({ ...one(i), side: 'sell' } as any)).toBeCloseTo(byHand(s, i, q.mid, true), 0);
  });
  it('what was received for a sold option is not free money, and its profit is', () => {
    const s = sim(), i = opt(s, 'CE'); did(s, i, -1); const p = s.mk.A.pos[s.mk.ikey(one(i))], m = s.marginUse()!; expect(purse(s.mk.A, s.mk as any).cash).toBeCloseTo(5e5 - s.mk.A.ch + p.avg * LOT, 4); expect(m.free).toBeLessThan(5e5 - byHand(s, i, p.avg) + 1); const was = m.free; p.avg += 40; expect(s.marginUse()!.free - was).toBeCloseTo(40 * LOT, 4);
  });
  it('a bought option beside it lowers the margin, and may be bought when hardly anything is free', () => {
    const s = sim(), far = opt(s, 'CE', 200), near = opt(s, 'CE'); did(s, near, -1, 2); const naked = s.marginUse()!; expect(naked.free).toBeLessThan(naked.need / 2); s.setCapital(5e5 - naked.free + 4_000); expect(Math.round(s.getBalance().available)).toBeLessThan(4_100);
    const ask = s.quote(far).ask; expect(ask * 2 * LOT).toBeGreaterThan(5_000); const a = s.asks({ instrument: far, side: 1, lots: 2, type: 'MKT' })!; expect(a).toMatchObject({ ok: true, need: 0 }); did(s, far, 1, 2); expect(a.frees).toBeCloseTo(s.marginUse()!.free - naked.free - (s.mk.A.cash0 - 5e5), -2); const m = s.marginUse()!; expect(m.need).toBeLessThan(naked.need * 0.4); expect(m.free).toBeGreaterThan(naked.need * 0.5);
    // the most that a spread of 200 points can lose, and 2% of the sold lots
    const A = s.mk.A, c = A.pos[s.mk.ikey(one(near))].avg - A.pos[s.mk.ikey(one(far))].avg; expect(A.cash0 - A.ch - m.free).toBeCloseTo((200 - c) * 2 * LOT + 0.02 * s.mk.spot() * 2 * LOT, -2);
    did(s, far, -1, 2); expect(s.marginUse()!.need).toBeGreaterThan(naked.need * 0.95); expect(s.marginUse()!.free).toBeLessThan(5_000);      // the way out is open, also when the margin grows with it
  });
});

describe('a protecting option', () => {
  const spread = () => { const s = sim(), far = opt(s, 'CE', 200), near = opt(s, 'CE'); did(s, near, -1, 2); did(s, far, 1, 2); const k = (i: any) => s.mk.ikey(one(i)); return { s, far: k(far), near: k(near) }; };
  it('is asked about before it goes, when everything else would then be closed', () => {
    const { s, far, near } = spread(), m = s.marginUse()!; expect(s.exitHurts(far)).toBeNull(); s.setCapital(5e5 - m.equity + 120_000); const t = s.exitHurts(far)!; expect(t).toMatch(/^This position protects what you sold\. Without it the margin is ₹3,[\d,]+ and your equity ₹1,[\d,]+: everything would be closed at once\. Close the sold ones first\.$/); expect(s.exitHurts(near)).toBeNull(); expect(s.exitHurts(near, 1)).toBeNull(); expect(s.exitHurts('nothing')).toBeNull();
    expect(s.exitPosition(far)).toBeNull(); expect(s.getPositions()).toHaveLength(1); s.advance(5); expect(s.getPositions()).toHaveLength(0); expect(s.closedTrades()[0].exitWhy).toBe('Margin call');      // he may do it all the same, and this is what comes of it
  });
  it('the sold one first: nothing happens', () => { const { s, far, near } = spread(), m = s.marginUse()!; s.setCapital(5e5 - m.equity + 120_000); s.exitPosition(near); s.advance(2_000); expect(s.getPositions().map(p => p.key)).toEqual([far]); });
  it('one lot of two', () => { const { s, far } = spread(), m = s.marginUse()!; s.setCapital(5e5 - m.equity + 85_000); expect(s.exitHurts(far, 1)).toMatch(/^This position protects/); s.setCapital(5e5 - m.equity + 300_000); expect(s.exitHurts(far, 1)).toBeNull(); });
});

describe('buying options', () => {
  it('needs the premium and nothing else, exactly as before; the message is the same', () => {
    const s = sim(); for (const [off, side, lots, more] of [[0, 1, 2, {}], [100, 1, 1, {}], [50, 1, 3, { type: 'LMT', price: 40 }], [150, 1, 1, { type: 'SL', trigger: 400 }]] as [number, 1, number, any][]) { did(s, opt(s, 'CE', off), side, lots, more); expect(purse(s.mk.A, s.mk as any).free).toBeCloseTo(freeCash(s.mk.A), 6); expect(s.marginUse()).toMatchObject({ need: 0 }); }
    s.advance(300); expect(s.getBalance().available).toBe(Math.round(freeCash(s.mk.A))); const i = opt(s, 'PE'), have = s.getBalance().available, r = go(s, i, 1, 150); expect(r.message).toBe(`Not enough paper balance: this order needs about ${inr(s.dealPrice(i, 1, 150) * 150 * LOT)}, available ${inr(have)}.`);
    expect(go(s, i, 1, 201).message).toBe('Enter 1 to 200 lots.'); expect(go(s, i, 1, 1, { type: 'LMT' }).message).toBe('Enter a limit price.'); expect(go(s, FUT, 1, 1, { type: 'SL' }).message).toBe('Enter a trigger price.');
  });
  it('selling what is held needs none, however little is free', () => { const s = sim(), i = opt(s, 'CE'); did(s, i, 1, 3); s.setCapital(1_000); expect(s.asks({ instrument: i, side: -1, lots: 3, type: 'MKT' })).toMatchObject({ ok: true, need: 0 }); did(s, i, -1, 1); const free = s.marginUse()!.free; did(s, i, -1, 2, { type: 'LMT', price: 900 }); expect(s.marginUse()!.free).toBe(free); expect(go(s, i, -1, 1, { type: 'LMT', price: 950 }).message).toMatch(/^Not enough margin/); expect(go(s, i, -1, 4).ok).toBe(false); });
});

describe('orders that wait', () => {
  it('tie up their margin and give it back; on both sides of the price only the larger side counts', () => {
    const s = sim(), S = Math.round(s.mk.spot()), lot = S * LOT * 0.12; did(s, FUT, 1, 1, { type: 'LMT', price: S - 60 }); let m = s.marginUse()!; expect(m.need).toBe(0); expect(m.wait).toBeCloseTo(lot, -2); expect(m.free).toBeCloseTo(5e5 - lot, -2);
    did(s, FUT, -1, 1, { type: 'LMT', price: S + 60 }); m = s.marginUse()!; expect(m.wait).toBeCloseTo(lot, -2); did(s, FUT, -1, 1, { type: 'SL', trigger: S - 90 }); m = s.marginUse()!; expect(m.wait).toBeCloseTo(2 * lot, -2); expect(go(s, FUT, -1, 1, { type: 'LMT', price: S + 80 }).message).toMatch(/^Not enough margin/); expect(go(s, opt(s, 'CE'), -1, 1).message).toMatch(/^Not enough margin/); expect(go(s, FUT, 1, 1, { type: 'LMT', price: S - 80 }).ok).toBe(true);
    for (const o of s.openOrders()) s.cancelOrder(o.id); expect(s.getBalance().available).toBe(5e5); expect(s.marginUse()).toMatchObject({ need: 0, wait: 0 });
  });
  it('a sold option that waits, and a waiting sale of what is held', () => {
    const s = sim(), i = opt(s, 'CE'); did(s, i, -1, 1, { type: 'LMT', price: Math.round(s.quote(i).ask * 1.5) }); const w = s.marginUse()!; expect(Math.abs(w.wait - byHand(s, i, s.quote(i).ltp))).toBeLessThan(2); const j = opt(s, 'PE'); did(s, j, 1, 1); const free = s.marginUse()!.free; did(s, j, -1, 1, { type: 'LMT', price: 900 }); expect(s.marginUse()!.free).toBeCloseTo(free, 6);
  });
  it('when their price comes they are filled with the margin they had tied up', () => { const s = sim(9), S = s.mk.spot(); did(s, FUT, 1, 2, { type: 'LMT', price: Math.round(S - 5) }); for (let k = 0; k < 400 && !s.mk.A.pos.FUT; k++) s.advance(20); expect(s.mk.A.pos.FUT.q).toBe(130); expect(s.marginUse()!.wait).toBe(0); expect(s.marginUse()!.need).toBeGreaterThan(3e5); });
});

describe('turning round', () => {
  it('counts what is left after the way out', () => { const s = sim(); did(s, FUT, 1, 2); const S = s.mk.spot(); expect(s.asks({ instrument: FUT, side: -1, lots: 2, type: 'MKT' })!.need).toBe(0); const a = s.asks({ instrument: FUT, side: -1, lots: 3, type: 'MKT' })!; expect(a.ok).toBe(true); expect(a.most).toBe(4); did(s, FUT, -1, 4); expect(s.mk.A.pos.FUT.q).toBe(-130); expect(s.marginUse()!.need).toBeCloseTo(2 * S * LOT * 0.12, -2); });
  it('the largest number of lots is found by trying: with a position beside it too', () => { const s = sim(); s.setCapital(4e6); did(s, FUT, -1, 5); const i = opt(s, 'PE'), x = (n: number) => ({ inst: one(i), side: -1, qty: n * LOT, px: s.quote(i).bid }); const most = mostLots(s.mk.A, s.mk as any, x(1), LOT, 200), ok = (n: number) => purse(s.mk.A, s.mk as any, x(n)).free >= -0.5; expect(most).toBeGreaterThan(5); expect(most).toBeLessThan(60); expect([ok(most), ok(most + 1)]).toEqual([true, false]); });
});

describe('a margin call', () => {
  /** The first market in which a short future of one lot runs into it soon: capital a little above half of the margin. */
  const caught = (step: (s: SimSource, n: number) => void) => { const s = sim(31); did(s, FUT, -1, 1); did(s, opt(s, 'CE', 400), 1, 1); did(s, FUT, 1, 1, { type: 'LMT', price: Math.round(s.mk.spot()) - 900 }); const m = s.marginUse()!; s.setCapital(5e5 - (m.equity - m.need / 2) + 1_500); const said: string[] = []; s.onNote = t => said.push(t); for (let k = 0; k < 60_000 && s.getPositions().length; k += 1000) step(s, 1000); return { s, said }; };
  it('closes everything when equity falls below half of the margin, at the same moment at every speed', () => {
    const a = caught((s, n) => { for (let i = 0; i < n; i++) s.advance(1); }), b = caught((s, n) => s.advance(n)), c = caught((s, n) => { for (let i = 0; i < n; i += 40) s.advance(40); }), end = (x: { s: SimSource }) => x.s.closedTrades().map(t => [t.name, t.closedAt, t.exit, t.exitWhy, t.gross]);
    expect(a.s.closedTrades()).toHaveLength(2); expect(end(a).every(t => t[3] === 'Margin call')).toBe(true); expect(end(b)).toEqual(end(a)); expect(end(c)).toEqual(end(a)); expect(a.s.openOrders()).toHaveLength(0); expect(a.s.marginUse()).toMatchObject({ need: 0, wait: 0 }); expect(a.said.join()).toMatch(/^Margin call: your equity \(₹[\d,]+\) fell below half of the margin in use \(₹[\d,]+\)\. Every position was closed\.$/); expect(a.s.steps).toBeGreaterThan(600);
  });
  it('is warned of before, as in a competition; a bought option alone has none', () => { const s = sim(); did(s, opt(s, 'CE'), 1); expect(shownMargin(null, s)).toBeNull(); did(s, FUT, 1, 2); const m = shownMargin(null, s)!; expect(m.equity / m.need).toBeGreaterThan(1.2); });
  it('is not made at the end of a market that is opened again: it stands where it was', () => { const a = sim(5); did(a, FUT, -1, 1); did(a, opt(a, 'PE'), -1, 1, { type: 'LMT', price: 900 }); const snap = JSON.parse(JSON.stringify(a.paperSnapshot())), b = sim(5, 0); expect(snap.state.mg).toBe(1); b.replay(a.steps, []); b.restorePaper(snap); expect(b.marginUse()!.need).toBeCloseTo(a.marginUse()!.need, 4); a.advance(5_000); b.catchUp(a.steps); expect(b.paperSnapshot()).toEqual(a.paperSnapshot()); });
});

describe('what was open before 0.65.0', () => {
  it('stays, and is never closed for its margin; a new order needs it; the next trade is like every other', () => {
    const a = sim(8); a.setCapital(1e8); did(a, FUT, -1, 12); did(a, opt(a, 'CE'), -1, 20); const old = JSON.parse(JSON.stringify(a.paperSnapshot())); delete old.state.mg; const s = sim(8); s.restorePaper(old); const m = s.marginUse()!; expect(m.spared).toBe(true); expect(m.equity).toBeLessThan(m.need / 5); expect(shownMargin(null, s)).toBeNull(); s.advance(4_000); expect(s.getPositions()).toHaveLength(2);
    expect(go(s, FUT, -1, 1).message).toMatch(/free ₹0\. Not even one lot fits\.$/); expect(go(s, opt(s, 'PE'), 1, 1).message).toMatch(/^Not enough paper balance/); did(s, FUT, 1, 5);      // a part of it can go
    const again = JSON.parse(JSON.stringify(s.paperSnapshot())), t = sim(8, 4_600); expect(again.state.mg).toBe(1); t.restorePaper(again); expect(t.marginUse()!.spared).toBe(true); t.advance(2_000); expect(t.getPositions()).toHaveLength(2);      // saved by this version and opened again: still spared
    for (const p of t.positionsDetailed()) t.exitPosition(p.key); expect(t.marginUse()).toMatchObject({ need: 0, spared: false }); t.setCapital(5e5 - t.mk.A.real + t.mk.A.ch); did(t, FUT, -1, 1); expect(t.marginUse()!.spared).toBe(false); expect(spared(t.mk.A)).toBe(false);
  });
  it('an order that waits stays when there is margin for it, and goes when there is not', () => {
    const old = (lots: number) => { const a = sim(8); a.setCapital(1e8); const S = Math.round(a.mk.spot()); did(a, opt(a, 'CE'), 1, 1); did(a, FUT, -1, lots, { type: 'LMT', price: S + 150 }); did(a, opt(a, 'CE'), -1, 1, { type: 'LMT', price: 900 }); did(a, opt(a, 'PE'), 1, 1, { type: 'LMT', price: 1 }); const x = JSON.parse(JSON.stringify(a.paperSnapshot())); delete x.state.mg; const s = sim(8), said: string[] = []; s.onNote = t => said.push(t); s.restorePaper(x); s.advance(1); return { s, said, left: s.openOrders().map(o => [o.inst, o.side]) }; };
    const few = old(2), many = old(20); expect(few.left).toHaveLength(3); expect(few.said).toEqual([]); expect(many.left).toEqual([['CE', -1], ['PE', 1]]); expect(many.said).toEqual(['A waiting order was cancelled: futures and sold options need margin since version 0.65.0, and there is not enough for it.']);
  });
  it('a bought option from before is nothing special', () => { const a = sim(8); did(a, opt(a, 'CE'), 1, 2); const A = a.mk.A; keepOld(A, a.mk as any); expect(spared(A)).toBe(false); expect(Object.values(A.pos).every((p: any) => p.pre === undefined)).toBe(true); });
});

describe('Bar Replay', () => {
  const src = sim(77, 40), M = src.mk.M as any[]; /** a minute after which NIFTY falls far enough within some days */ const fall = (() => { for (let i = 375 * 500; i < M.length - 6_000; i += 97) { const lo = Math.min(...M.slice(i, i + 5_000).map(b => b.l)); if (lo < M[i].c * 0.945) return i; } throw new Error('no fall'); })();
  const open = (cap: number) => { const r = new ReplaySource(src, cap); r.seek(fall); return r; };
  it('an option that is bought is counted with its price of that moment, not with the one of the live market (until 0.64.0 a replay of last week let 200 lots through)', () => { const r = new ReplaySource(src, 5e5); r.seek(r.rm.curIdx() - 40); for (const back of [40, 3_000]) { r.seek(src.mk.curIdx() - back); const i = { type: 'CE' as const, strike: Math.round(r.rm.spot() / 50) * 50, expiry: r.expiryList()[1].d }, most = Math.floor(5e5 / (r.quote(i).ask * LOT)); const no = /^Not enough paper balance: this order needs about ₹([\d,]+), available ₹5,00,000\.$/.exec(go(r, i, 1, most + 1).message!)!; expect(Math.abs(Number(no[1].replace(/,/g, '')) - r.quote(i).ask * (most + 1) * LOT)).toBeLessThan(1); const t = new ReplaySource(src, 5e5); t.seek(r.rm.curIdx()); did(t, i, 1, most); } });
  it('blocks the same, says so in the same words, and does not touch the live account', () => { const r = open(5e5), S = r.rm.spot(); expect(r.asks({ instrument: FUT, side: 1, lots: 1, type: 'MKT' })!.need).toBeCloseTo(S * LOT * 0.12, -3); const most = Math.floor(5e5 / (S * LOT * 0.12)); expect(go(r, FUT, 1, most + 1).message).toMatch(new RegExp(`At most ${most} lots? fit\\.$`)); did(r, FUT, 1, most); expect(r.marginUse()!.need).toBeGreaterThan(1e5); expect(src.getBalance().available).toBe(5e5); });
  it('a margin call comes at the same tick, whether it is jumped over, played or stepped; playing stops there', () => {
    const S = M[fall].c, cap = S * LOT * 0.06 + 22_000, run = (f: (r: ReplaySource) => void) => { const r = open(5e5); did(r, FUT, 1, 1); r.setCapital(cap); const seen: string[] = []; r.onExit = t => seen.push(t[0].exitWhy); f(r); const t = r.closedTrades()[0]; return { r, seen, t: [t?.closedAt, t?.exit, t?.exitWhy] }; };
    const jump = run(r => r.goForward(fall + 5_000)), play = run(r => { (r as any).timer = 1; r.setSpeed(10); r.unit = 'minute'; for (let k = 0; k < 40_000 && r.getPositions().length; k++) { (r as any).timer ??= 1; r.run(133); } }), step = run(r => { while (r.getPositions().length) r.step('minute'); });
    expect(jump.t[2]).toBe('Margin call'); expect(play.t).toEqual(jump.t); expect(step.t).toEqual(jump.t); expect(play.seen).toEqual(['Margin call']); const at = play.r.rm.spot(), loss = (S - (jump.t[1] as number)) * LOT; expect(cap - loss).toBeLessThan(at * LOT * 0.06 + 200); expect(cap - loss).toBeGreaterThan(at * LOT * 0.06 * 0.6); expect(play.r.playing).toBe(false);
  });
  it('is saved with it: a log from before 0.65.0 keeps its position without a margin call', () => {
    const r = open(1e7); did(r, FUT, 1, 5); const s = JSON.parse(JSON.stringify(r.save())); expect(s.paper.mg).toBe(1); delete s.paper.mg; const old = new ReplaySource(src, 3e5); old.load(s); expect(old.marginUse()!.spared).toBe(true); old.goForward(fall + 3_000); expect(old.getPositions()).toHaveLength(1); const t = JSON.parse(JSON.stringify(old.save())), z = new ReplaySource(src, 3e5); z.load(t); expect(z.marginUse()!.spared).toBe(true); expect(go(z, FUT, 1, 1).ok).toBe(false);
  });
  it('a waiting order beside it changes nothing: it is looked at in the same moments', () => { const S = M[fall].c, run = (wait: boolean) => { const r = open(5e5); did(r, FUT, 1, 1); if (wait) did(r, FUT, -1, 1, { type: 'LMT', price: Math.round(S * 1.09) }); r.setCapital(S * LOT * 0.06 + 22_000); r.goForward(fall + 5_000); const t = r.closedTrades()[0]; return [t.closedAt, t.exit, t.exitWhy]; }; expect(run(true)).toEqual(run(false)); });
});

describe('BACKTEST', () => {
  const market = async () => { const x = madeCols('nifty', '2024-07-01', '2024-09-20'), m = await makeSet('nifty', x, { now: 1, rev: 'test', step: 1 }), part = async (k: string) => unpacked(m.parts.get(k)!), mk = makePast({ plan: PLANS.nifty, days: await part(dayPart('nifty')), per: m.set.per, odd: m.set.odd }); mk.put(await Promise.all(m.set.parts.map(p => p.k).map(part))); return mk; };
  it('the practice account blocks margin; without a replay there is no account', async () => {
    const mk = await market(), src = new PastSource(mk), R = new PastReplay(src, 5e5); expect(src.getBalance().available).toBe(0); R.seek(mk.idxOfG(mk.minuteFrom('2024-08-13', '10:15') - 1)); const S = R.rm.spot(), i = { type: 'PE' as const, strike: Math.round(S / 50) * 50, expiry: R.expiryList()[0].d }; expect(go(R, FUT, -1, 9).message).toMatch(/^Not enough margin/); const a = R.asks({ instrument: i, side: -1, lots: 1, type: 'MKT' })!; expect(Math.abs(a.need - byHand(R, i, R.quote(i).bid, i.expiry === R.rm.now().d))).toBeLessThan(2);
    did(R, i, -1, 1); expect(R.getBalance().available).toBe(Math.round(R.marginUse()!.free)); expect(R.marginUse()!.need).toBeGreaterThan(S * LOT * 0.1); const s = mk.kept.paper!.in(mk.kept.paper!.out(R.save().paper)); expect((s as any).mg).toBe(1);
  });
});

describe('a patch of a sold option', () => {
  const RISK = { minLoss: 5_000, maxLoss: 1e6, rr: 2, charges: true };
  it('counts lots with its margin, as a patch of futures does', () => {
    const s = sim(), m = s.patchMarket(), S = s.mk.spot(), g = s.mk.S.cursor, K = Math.round(S / 50) * 50, exp = s.expiryList()[0].d, geo = { side: 'short' as const, g0: g, g1: g + 60, en: S, tp: S - 60, sl: S + 30 }, data = { pid: 'P1', contract: { type: 'CE' as const, K, exp, side: 'sell' as const }, lots: null, inTrade: false };
    const p = planPatch(geo, data, m, RISK), lot = m.optMargin!(data.contract); expect(p.margin).toBe(true); expect(p.lot.nFund).toBe(Math.floor(5e5 / lot)); expect(p.lots).toBe(p.lot.nFund); expect(p.need).toBe(Math.round(lot * p.lots)); expect(p.afford).toBe(true); expect(planPatch(geo, { ...data, lots: 9 }, m, RISK).afford).toBe(false);
    const buy = planPatch({ ...geo, side: 'long', tp: S + 60, sl: S - 30 }, { ...data, contract: { ...data.contract, side: 'buy' } }, m, RISK); expect(buy.margin).toBe(false); expect(buy.need).toBe(Math.round(buy.pe * buy.q)); const free = planPatch(geo, data, { ...m, optMargin: undefined }, RISK); expect([free.margin, free.lot.nFund, free.afford]).toEqual([false, null, true]);      // a market that does not know the margin: as before
  });
});

describe('what counts for itself', () => {
  it('NAS100 keeps its margin account', () => { const s = new SimSource(3, () => 0, null, undefined, { def: MARKETS.nas100, fx: fxDefaults(MARKETS.nas100) }); s.advance(60); expect(s.blocks).toBe(false); expect(s.marginUse()).toBeNull(); expect(s.asks({ instrument: FUT, side: 1, lots: 1, type: 'MKT' })).toBeNull(); did(s, FUT, 1, 1); expect(s.marginAccount()!.used).toBeGreaterThan(0); expect(s.paperSnapshot().state).not.toHaveProperty('mg'); });
});
