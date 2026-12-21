import { describe, it, expect } from 'vitest';
import { SimSource } from '../src/core/data/SimSource';
import { NIGHT_MIN } from '../src/core/sim/market';
import type { PatchContract } from '../src/core/patch';

// 0.19.1: time to expiry counts each night (and weekend) before expiry as NIGHT_MIN session minutes,
// the share of a day's movement the sim's own overnight gaps carry. Chain, patch and theta use the same clock.
const DAY = 375;

describe('night and weekend theta (0.19.1)', () => {
  const src = new SimSource(7);
  const mk = src.mk;
  const today = mk.now().d;
  const exps = mk.expiries();
  const far = exps.find(e => e.d >= today + 3)!;          // at least three nights away
  const S = mk.spot();
  const atm = Math.round(S / 50) * 50;
  const c: PatchContract = { type: 'CE', K: atm, exp: far.d, side: 'buy' };

  it('an option opens lower after a night with NIFTY unchanged: one night costs about as much as NIGHT_MIN session minutes', () => {
    const pm = src.patchMarket();
    const close = today * DAY + DAY - 1 - 1;                   // 15:28, one minute before the last minute
    const night = pm.prem(c, S, close) - pm.prem(c, S, close + 2);         // 15:28 → next day's 09:15 (1 minute + 1 night)
    const session = pm.prem(c, S, close - NIGHT_MIN - 1) - pm.prem(c, S, close);   // the same time-to-expiry, in session minutes
    expect(night).toBeGreaterThan(2);                                       // a real overnight drop, not a rounding step
    expect(Math.abs(night - session)).toBeLessThanOrEqual(0.15 + 0.05 * session);
    const minute = pm.prem(c, S, close - 30) - pm.prem(c, S, close);      // 30 session minutes
    expect(night).toBeGreaterThan(1.8 * minute);                            // a night is worth more than 30 minutes
  });

  it('the chain and the patch price the same option alike, and their theta per day agrees', () => {
    const pm = src.patchMarket();
    const idx = exps.findIndex(e => e.d === far.d);
    const ch = src.getOptionChain(3, idx);
    for (const r of ch.rows) {
      expect(r.ce.ltp).toBe(pm.prem({ type: 'CE', K: r.K, exp: far.d, side: 'buy' }, ch.spot, pm.now));
      expect(r.pe.ltp).toBe(pm.prem({ type: 'PE', K: r.K, exp: far.d, side: 'buy' }, ch.spot, pm.now));
    }
    const row = ch.rows.find(r => r.K === ch.atm)!;
    const discrete = pm.greeks({ type: 'CE', K: row.K, exp: far.d, side: 'buy' }, ch.spot, pm.now).thetaDay;   // price a day later − now
    expect(row.ce.theta).toBeLessThan(0);
    expect(Math.abs(row.ce.theta! - discrete) / Math.abs(discrete)).toBeLessThan(0.15);
  });

  it('expiry day counts no night: at 15:29 an option is worth its intrinsic value', () => {
    const pm = src.patchMarket();
    const last = far.d * DAY + DAY - 1;
    const itm: PatchContract = { type: 'CE', K: atm - 200, exp: far.d, side: 'buy' };
    expect(pm.prem(itm, S, last)).toBe(Math.round((S - (atm - 200)) * 20) / 20);
    expect(pm.prem({ ...itm, K: atm + 200 }, S, last)).toBe(0.05);
    // time left at 09:15 on the expiry day = 374 session minutes, no night; a day earlier = 375 + 374 + one night
    const r05 = (x: number) => Math.max(0.05, Math.round(x * 20) / 20);
    const bs = (mins: number) => r05(mk.bsFull(S, c.K, mins / (DAY * 252), mk.iv(c.K, S, c.exp), 'CE').p);
    const open = far.d * DAY;
    expect(pm.prem(c, S, open)).toBe(bs(374));
    expect(pm.prem(c, S, open - DAY)).toBe(bs(DAY + 374 + NIGHT_MIN));
    expect(pm.prem(c, S, open - 2 * DAY)).toBe(bs(2 * DAY + 374 + 2 * NIGHT_MIN));
  });

  it('the chain shows time left in sessions including nights', () => {
    const idx = exps.findIndex(e => e.d === far.d);
    const q = src.getOptionChain(1, idx).rows[1].ce;
    const n = mk.now();
    const expect_ = ((far.d - n.d) * DAY + (DAY - 1 - n.m) + (far.d - n.d) * NIGHT_MIN) / (DAY * 252);
    expect(q.T).toBeCloseTo(expect_, 12);
  });
});
