// The gap between an option's bid and ask like the real one (0.52.0): a few paise at the money, more deep in the money, for later expiries, in the first minutes of a day and while NIFTY
// runs. In competitions that begin now, in the private market from the step on at which it is set, and in Bar Replay. Before: 0.4% of the premium.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArenaHost } from '../src/core/arena/host';
import { worldOf } from '../src/core/arena/world';
import { ReplaySource } from '../src/core/data/ReplaySource';
import { SimSource } from '../src/core/data/SimSource';
import { REAL_PRICES, REAL_SIZE, REAL_SPREAD, SMART_DEFAULTS } from '../src/core/sim/lab';
import { CUP_VOL, EVEN, SIM_VOL, gapOf, lately, modelOf, optionQuote, r05, stirOf } from '../src/core/sim/pricing';
import { at, buy, ce, cup, key, sell, who } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
afterEach(() => { vi.useRealTimers(); });
const S = 24000, YEAR = 252, J = JSON.stringify, near = (T: number) => T * 3 / YEAR, usual = (B = CUP_VOL) => B.k * Math.sqrt(B.one * 375 * 252);
const whole = (x: number) => Math.abs(x * 20 - Math.round(x * 20)) < 1e-6;

describe('how wide the gap is', () => {
  const calm = stirOf(CUP_VOL, usual(), 120, 0), gap = (K: number, delta: number, days = 1, type: 'CE' | 'PE' = 'CE', stir = calm) => gapOf(type, K, S, delta, near(days), stir);
  it('at the money of the nearest expiry it is what others have measured: 5 to 28 paise', () => {
    expect(calm).toBeCloseTo(1, 1); for (const days of [0.4, 1, 1.6]) for (const type of ['CE', 'PE'] as const) { const g = gap(S, 0.5, days, type); expect(g).toBeGreaterThanOrEqual(0.05); expect(g).toBeLessThanOrEqual(0.28); } expect(gap(S, 0.5)).toBe(0.15);
  });
  it('it grows with every step into the money and with every later expiry, and shrinks to the smallest one far outside', () => {
    let was = 0; for (const inside of [0, 150, 300, 450]) { const g = gap(S - inside, 0.9); expect(g).toBeGreaterThan(was); was = g; } expect(was).toBeLessThan(3); was = 0; for (const days of [1, 6, 15, 40]) { const g = gap(S, 0.5, days); expect(g).toBeGreaterThan(was); was = g; } expect(was).toBeLessThan(2);
    expect(gap(S + 300, 0.12)).toBeLessThan(gap(S, 0.5)); expect(gap(S + 1500, 0.001)).toBe(0.05); expect(gap(S - 3000, 1)).toBe(gap(S - 2000, 1));      // it does not grow without end
  });
  it('a put is the mirror of a call; every gap is a multiple of ₹0.05, and an option that has expired has the smallest one', () => {
    for (const d of [-900, -350, -50, 0, 50, 350, 900]) { expect(gapOf('PE', S * S / (S + d), S, -0.4, near(1), 1.3)).toBeCloseTo(gapOf('CE', S * (2 - S / (S + d)), S, 0.4, near(1), 1.3), 6); expect(whole(gap(S + d, 0.4, 3, 'PE', 1.7))).toBe(true); } expect(gapOf('CE', S - 500, S, 1, 0, 3)).toBe(0.05);
  });
  it('those who quote are more careful in the first minutes, in a wild market, and while NIFTY runs', () => {
    const m = (x: number) => stirOf(CUP_VOL, usual(), x, 0); expect(m(0) / m(120)).toBeCloseTo(3, 1); expect(m(15) / m(120)).toBeLessThan(1.2); expect(m(374)).toBeCloseTo(m(120), 2); const v = (x: number) => stirOf(CUP_VOL, usual() * x, 120, 0); expect(v(2)).toBeGreaterThan(1.5); expect(v(0.6)).toBeLessThan(0.75); expect(v(500)).toBe(v(5)); expect(v(0)).toBe(v(0.5));
    const run = (points: number) => stirOf(CUP_VOL, usual(), 120, points / S) / calm; expect(run(4)).toBe(1); expect(run(-60)).toBe(run(60)); expect(run(25)).toBeGreaterThan(1.3); expect(run(60)).toBeGreaterThan(2); expect(run(2000)).toBeCloseTo(2.8, 5);
  });
  it('a run of the minute before is forgotten while the next one goes by', () => { expect(lately(0, -30, 0)).toBe(30); expect(lately(0, -30, 0.5)).toBe(15); expect(lately(0, 30, 1)).toBe(0); expect(lately(-20, 30, 0.5)).toBe(20); });
});

describe('a quote with it', () => {
  it('has the model price between bid and ask, both multiples of ₹0.05, never below ₹0.05; without it all is as before', () => {
    for (const B of [CUP_VOL, SIM_VOL]) for (const days of [1, 2, 7, 30]) for (const m of [0, 7, 200, 374]) for (let K = S - 1500; K <= S + 1500; K += 50) for (const type of ['CE', 'PE'] as const) for (const move of [0, 0.002]) {
      const M = modelOf(B), iv = usual(B), q = optionQuote(type, K, 10 + days, S + 13, 10, m, iv, M, stirOf(B, iv, m, move)), old = optionQuote(type, K, 10 + days, S + 13, 10, m, iv, M); if (q.expired) continue;
      expect(whole(q.bid) && whole(q.ask)).toBe(true); expect(q.bid).toBeGreaterThanOrEqual(0.05); expect(q.ask - q.bid).toBeGreaterThan(0.049); expect(q.mid).toBe(old.mid); expect(q.delta).toBe(old.delta); if (q.mid > 0.1) { expect(q.mid).toBeGreaterThanOrEqual(q.bid - 1e-9); expect(q.mid).toBeLessThanOrEqual(q.ask + 1e-9); }
      const w = Math.max(0.05, r05(old.mid * 0.004)); expect([old.bid, old.ask]).toEqual([Math.max(0.05, r05(old.mid - w / 2)), r05(old.mid + w / 2)]);
    }
  });
  it('an option that has expired is worth its intrinsic value, with the smallest gap', () => { const q = optionQuote('CE', S - 100, 10, S, 10, 374, 0.12, EVEN, 3); expect(q.expired).toBe(true); expect(q.mid).toBe(100); });
});

describe('a competition', () => {
  const strikes = (c: ReturnType<typeof cup>) => { const A = Math.round(c.h.E.d.last / 50) * 50; return [-500, -150, 0, 150, 500].flatMap(d => (['CE', 'PE'] as const).map(t => ce(c, A + d, t))); };
  it('that begins now has it, those from before do not; NAS100 has no options', () => {
    expect(worldOf({ start: '2026-12-22', lot: 65, gen: 4 }).spread).toBe(true); for (const gen of [2, 3, undefined] as const) expect(worldOf({ start: '2026-12-22', lot: 65, gen }).spread).toBe(false); expect(worldOf({ start: '2026-12-23', lot: 1, market: 'nas100' }).spread).toBe(false);
    for (const gen of [3, 2] as const) { const c = cup(3, { gen }); for (const i of strikes(c)) { const q = c.h.P.option(i); expect(q.ask - q.bid).toBeCloseTo(Math.max(0.05, r05(q.mid * 0.004)), 1); } } const n = cup(3, { gen: 4 }); n.go(500); const q = n.h.P.option(ce(n)); expect(q.mid).toBeGreaterThan(60); expect(q.ask - q.bid).toBeLessThan(0.31);
  });
  it('NIFTY, volatility and the price of every option are the same as without it; only the two sides stand nearer or farther', () => {
    const a = cup(5, { gen: 4 }), b = cup(5, { gen: 3 }); let differ = 0; for (let i = 0; i < 60; i++) { a.beat(50); b.beat(50); expect(J(a.h.E.dump())).toBe(J(b.h.E.dump())); expect(a.h.P.atm()).toBe(b.h.P.atm()); for (const x of strikes(a)) { const p = a.h.P.option(x), q = b.h.P.option(x); expect([p.mid, p.delta, p.theta]).toEqual([q.mid, q.delta, q.theta]); if (p.bid !== q.bid || p.ask !== q.ask) differ++; } } expect(differ).toBeGreaterThan(300);
  });
  it('a server that starts again in any beat quotes the same', () => {
    const c = cup(4, { gen: 4 }); for (let i = 0; i < 150; i++) { c.beat(7); const B = new ArenaHost(c.h.dump()); for (const x of strikes(c)) expect(B.P.traded(x)).toEqual(c.h.P.traded(x)); }
  });
  it('is wider at the open and while NIFTY runs, and what is bought and sold at once costs the gap and nothing else', () => {
    const wide = (c: ReturnType<typeof cup>) => { const q = c.h.P.option(ce(c)); return q.ask - q.bid; }; let open = 0, later = 0; for (let seed = 1; seed <= 12; seed++) { const c = cup(seed, { gen: 4, breakMs: 0 }); c.go(200); for (let i = 0; i < 40; i++) { c.go(30); later += wide(c) / 40; } c.go(7500 - c.h.step + 10); expect(c.h.P.m).toBe(0); open += wide(c); }
    expect(open).toBeGreaterThan(1.7 * later); const c = cup(6, { gen: 4 }); c.join(1); const x = ce(c), k = key(x), q = c.h.P.option(x), px = at(c.ask(who(1), buy(x, 1))), out = at(c.ask(who(1), sell(x, 1))); expect(px).toBe(q.ask); expect(out).toBe(q.bid); expect(c.A(1).pos[k]).toBeUndefined(); expect(c.A(1).real).toBeCloseTo((q.bid - q.ask) * 65, 6);
  });
  it('its books begin at the bid and the ask that are shown, one price every ₹0.05', () => {
    const c = cup(8, { gen: 4 }); for (let i = 0; i < 40; i++) { c.go(9); c.h.O.full(); for (const x of strikes(c)) { const q = c.h.P.option(x), d = c.h.O.depth(x as any, 5); if (q.bid > 0.05) expect(d.b[0][0]).toBeCloseTo(q.bid, 9); expect(d.a[0][0]).toBeCloseTo(q.ask, 9); expect(d.a[1][0] - d.a[0][0]).toBeCloseTo(0.05, 9); } }
  });
});

describe('the private market', () => {
  const NEW = { ...SMART_DEFAULTS, ...REAL_SIZE, ...REAL_PRICES, ...REAL_SPREAD } as any, OLD = { ...SMART_DEFAULTS, ...REAL_SIZE, ...REAL_PRICES } as any, atm = (s: SimSource) => ({ type: 'CE' as const, strike: Math.round(s.mk.spot() / 50) * 50, expiry: s.expiryList()[0].d });
  it('has it from the step on at which it is set; candles, volume and prices stay the same', () => {
    const a = new SimSource(77), b = new SimSource(77); a.setControls(OLD); b.setControls(OLD); a.advance(900); b.advance(900); expect(a.controls().spread).toBeUndefined(); expect(J(b.quote(atm(b)))).toBe(J(a.quote(atm(a)))); const was = b.quote(atm(b)); b.setControls({ ...REAL_SPREAD } as any); expect(b.controls()).toEqual({ ...a.controls(), spread: 1 }); const q = b.quote(atm(b)); expect(q.mid).toBe(was.mid); expect(q.ask - q.bid).toBeLessThan(was.ask - was.bid);
    a.advance(2000); b.advance(2000); expect(J(b.getHistory(1).slice(-160))).toBe(J(a.getHistory(1).slice(-160))); for (const e of a.expiryList().slice(0, 3)) for (const d of [-300, 0, 300]) { const o = { type: 'PE' as const, strike: Math.round(a.mk.spot() / 50) * 50 + d, expiry: e.d }; expect(b.quote(o).mid).toBe(a.quote(o).mid); }
  });
  it('what was set is written down: the same market opened again quotes the same, step by step or in one go', () => {
    const acts: any[] = [], a = new SimSource(41); a.onAction = x => { acts.push({ step: a.steps, x }); }; a.setControls(OLD); a.advance(700); a.setControls({ ...REAL_SPREAD } as any); const seen: string[] = []; for (let i = 0; i < 90; i++) { a.advance(7); if (i % 10 === 9) seen.push(J([a.quote(atm(a)), a.getOptionChain()])); }
    expect(acts.map(x => x.step - acts[0].step)).toEqual([0, 700]); const b = new SimSource(41); b.setControls(OLD); b.advance(700); b.setControls({ ...REAL_SPREAD } as any); for (let i = 0; i < 9; i++) { b.advance(70); expect(J([b.quote(atm(b)), b.getOptionChain()])).toBe(seen[i]); }
  });
  it('between two steps bid and ask stand still, and the book begins at them', () => {
    vi.useFakeTimers(); const c = { now: 0 }, s = new SimSource(9, () => c.now); s.setControls(NEW); s.advance(400); s.play(1); let n = 0, was = s.quote(atm(s)), step = s.steps; for (let i = 0; i < 400; i++) { vi.advanceTimersByTime(200); c.now += 200; s.pump(); const o = atm(s), q = s.quote(o); if (s.steps === step) { n++; expect([q.bid, q.ask]).toEqual([was.bid, was.ask]); } const k = s.book20(o)!; expect(k.b[0][0]).toBeCloseTo(q.bid, 9); expect(k.a[0][0]).toBeCloseTo(q.ask, 9); was = q; step = s.steps; } s.pause(); expect(n).toBeGreaterThan(300);
  });
  it('a round trip at the market costs the gap: an eighth of what it was at the money on average, or less', () => {
    const cost = (x: any) => { let sum = 0, n = 0; for (let seed = 1; seed <= 4; seed++) { const s = new SimSource(seed); s.setControls(x); s.advance(1200); for (let i = 0; i < 12; i++) { s.advance(97); const o = atm(s); if (!s.placeOrder({ instrument: o, side: 1, type: 'MKT', lots: 1 } as any).ok) continue; const p = s.positionsDetailed()[0]; expect(s.placeOrder({ instrument: o, side: -1, type: 'MKT', lots: 1 } as any).ok).toBe(true); const t = s.closedTrades()[0]; sum += (p.avg - t.exit) * 65; n++; } } expect(n).toBeGreaterThan(40); return sum / n; }, now = cost(NEW), was = cost(OLD); expect(now).toBeGreaterThan(6); expect(now).toBeLessThan(20); expect(was).toBeGreaterThan(1.8 * now);
  });
  it('NAS100 and a market without it know nothing of it', () => { const s = new SimSource(6); s.advance(60); expect(s.mk.spread()).toBe(false); const q = s.quote(atm(s)); expect(q.ask - q.bid).toBeCloseTo(Math.max(0.05, r05(q.mid * 0.004)), 1); });
});

describe('Bar Replay', () => {
  const past = (more: object) => { const s = new SimSource(21); s.setControls({ ...SMART_DEFAULTS, ...REAL_SIZE, ...REAL_PRICES, ...more } as any); s.advance(20 * 500); return s; };
  it('quotes with it when the market it stands on does, the same for the same moment; wider at the open of a day', () => {
    for (const on of [true, false]) { const s = past(on ? REAL_SPREAD : {}), r = new ReplaySource(s, 500_000), j = s.mk.idxOfG(s.mk.S.cursor) - 300, atm = () => ({ type: 'CE' as const, strike: Math.round(r.mk.spot() / 50) * 50, expiry: r.expiryList()[0].d }); r.seek(j); const seen: string[] = []; let sum = 0; for (let i = 0; i < 300; i++) { r.rm.ticks(7); const q = r.quote(atm()); expect(q.ask).toBeGreaterThan(q.bid); sum += (q.ask - q.bid) / q.mid; seen.push(J(q)); } r.seek(j); for (let i = 0; i < 300; i++) { r.rm.ticks(7); expect(J(r.quote(atm()))).toBe(seen[i]); } if (on) expect(sum / 300).toBeLessThan(0.0035); else expect(sum / 300).toBeCloseTo(0.004, 3);
      if (!on) continue; const M = s.mk.M; let n = 0, open = 0, later = 0; for (let i = M.length - 1; i > M.length - 3000 && n < 5; i--) if (M[i].m === 0) { r.seek(i); r.rm.ticks(20); const a = r.quote(atm()); open += a.ask - a.bid; r.seek(i + 90); r.rm.ticks(20); const b = r.quote(atm()); later += b.ask - b.bid; n++; } expect(n).toBeGreaterThan(0); expect(open).toBeGreaterThan(1.5 * later); }
  });
});
