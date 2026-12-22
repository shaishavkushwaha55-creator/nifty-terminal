// Bar Replay that moves like a live market (0.34.0), and one clock for every timeframe.
import { describe, it, expect } from 'vitest';
import { SimSource } from '../src/core/data/SimSource';
import { REPLAY_RATES, ReplaySource } from '../src/core/data/ReplaySource';
import { TICKS, minutePath, minuteWay } from '../src/core/sim/ticks';
import { IndCache, defaultParams, type Indicator } from '../src/chart/indicators';

interface C { g: number; d: number; m: number; o: number; h: number; l: number; c: number; v: number }
const src = new SimSource(777); src.setCapital(500_000); src.advance(20 * 375 + 20 * 90);                                   // history, one day of the bots and a half
const M = src.mk.M as C[], TFS = [1, 3, 5, 15, 60, 240, 'D', 'W', 'M'] as const, replay = () => new ReplaySource(src, 500_000);
const dice = (s: number) => () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
const at = (d: number, m: number) => M.findIndex(c => c.d === d && c.m === m);
/** One candle worked out separately: whole minutes a..b, and what is known of minute b when it is not finished. */
const sum = (a: number, b: number, last: { h: number; l: number; c: number; v: number } | null) => { const L = M.slice(a, b + 1).map((x, k, l) => (last && k === l.length - 1 ? { ...x, ...last } : x)); return { o: L[0].o, h: Math.max(...L.map(x => x.h)), l: Math.min(...L.map(x => x.l)), c: L.at(-1)!.c, v: L.reduce((n, x) => n + x.v, 0) }; };
const monday = (d: number) => { const x = src.mk.days[d], m = new Date(x); m.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return m.getTime(); }, month = (d: number) => src.mk.days[d].getFullYear() * 12 + src.mk.days[d].getMonth();
const startOf = (tf: typeof TFS[number], i: number) => { let a = i; const same = (x: C, y: C) => (tf === 'W' ? monday(x.d) === monday(y.d) : tf === 'M' ? month(x.d) === month(y.d) : x.d === y.d && (tf === 'D' || Math.floor(x.m / tf) === Math.floor(y.m / tf))); while (a > 0 && same(M[a - 1], M[i])) a--; return a; };
const ohlcv = (b: C) => ({ o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
const lastOf = (r: ReplaySource, tf: typeof TFS[number]) => { const b = r.rm.bars(tf); return b.bars[b.n - 1] as unknown as C; };

describe('the way inside a minute', () => {
  it('starts at the open, touches the high and the low, never leaves them, ends at the close; every candle has its own way, always the same', () => {
    const u = dice(1); let both = 0;
    for (let n = 0; n < 4000; n++) {
      const b = M[Math.floor(u() * M.length)], w = minuteWay(b), [, e1, e2] = minutePath(b), P = [...w.p];
      expect(P.length).toBe(TICKS); expect(P[TICKS - 1]).toBe(b.c); if (b.h > b.l) expect(P[0]).toBe(b.o);
      expect(Math.max(...P)).toBe(b.h); expect(Math.min(...P)).toBe(b.l); expect(P[w.a]).toBe(e1); expect(P[w.b]).toBe(e2); if (b.h > b.l) expect(P.indexOf(e1)).toBeLessThanOrEqual(P.indexOf(e2));       // the nearer extreme first
      expect(P.every(x => Math.abs(x * 20 - Math.round(x * 20)) < 1e-6)).toBe(true);                                             // on the 0.05 grid
      expect(w.v[TICKS - 1]).toBe(1); for (let k = 1; k < TICKS; k++) expect(w.v[k]).toBeGreaterThan(w.v[k - 1]);
      if (b.h - b.l >= 6) { let turns = 0; for (let k = 2; k < TICKS; k++) if ((P[k] - P[k - 1]) * (P[k - 1] - P[k - 2]) < 0) turns++; expect(turns).toBeGreaterThan(20); both++; }     // up and down, not a straight line
      if (n < 50) expect([...minuteWay(b).p]).toEqual(P);
    }
    expect(both).toBeGreaterThan(500);
  });
  it('a candle without movement, and one that opens and closes at its extremes', () => {
    expect(new Set(minuteWay({ g: 1, o: 100, h: 100, l: 100, c: 100 }).p)).toEqual(new Set([100]));
    const w = minuteWay({ g: 2, o: 100, h: 110, l: 100, c: 110 }); expect(w.p[0]).toBe(100); expect(w.p[TICKS - 1]).toBe(110); expect([...w.p].filter(x => x >= 110).length).toBe(1);
  });
});

describe('one clock for all timeframes', () => {
  it('the example: M15 up to 11:15, then H4 is unfinished; it goes on moving and closes at 13:15, exactly the original', () => {
    const r = replay(), d = src.mk.INTRA0 + 700, i = at(d, 119); r.tf = () => 15; r.rm.seek(i); expect(r.label()).toMatch(/· 11:15$/);
    const want = sum(at(d, 0), i, null), spot = r.tick().spot; for (const tf of TFS) expect(lastOf(r, tf).c).toBe(spot);
    expect(ohlcv(lastOf(r, 240))).toEqual(want); expect(ohlcv(lastOf(r, 'D'))).toEqual(want); expect(lastOf(r, 240).m).toBe(0);
    r.tf = () => 240; const seen = new Set<string>(); let n = 0; const first = r.rm.bars(240).n;
    while (r.rm.curIdx() < at(d, 239) || r.rm.shown() < TICKS) { r.rm.ticks(37); const b = lastOf(r, 240); seen.add(JSON.stringify(ohlcv(b))); expect(b.m).toBe(0); expect(r.rm.bars(240).n).toBe(first); if (++n > 9000) throw new Error('never ends'); if (r.rm.curIdx() === at(d, 239) && r.rm.shown() > TICKS - 37) { r.rm.ticks(TICKS - r.rm.shown()); break; } }
    expect(seen.size).toBeGreaterThan(200); expect(r.label()).toMatch(/· 13:15$/); expect(lastOf(r, 240)).toBe(src.mk.bars(240).bars.find(b => b.d === d && b.m === 0));      // the market's own candle again
    r.rm.ticks(1); expect(r.rm.bars(240).n).toBe(first + 1); expect(lastOf(r, 240).m).toBe(240); expect(lastOf(r, 240).o).toBe(M[at(d, 240)].o);
  });
  it('at any tick, every timeframe shows the same moment and nothing later; changing the timeframe moves nothing', () => {
    const r = replay(), u = dice(5);
    for (let n = 0; n < 260; n++) {
      const i = src.mk.DAY + Math.floor(u() * (M.length - src.mk.DAY - 900)); r.rm.seek(i); r.rm.ticks(1 + Math.floor(u() * 400)); const j = r.rm.curIdx(), k = r.rm.shown(), done = k === TICKS, w = minuteWay(M[j]), P = [...w.p].slice(0, k);
      const now = done ? null : { h: Math.max(...P), l: Math.min(...P), c: P[k - 1], v: Math.floor(M[j].v * w.v[k - 1]) }, label = r.label();
      for (const tf of TFS) { const b = lastOf(r, tf), a = startOf(tf, j); if (tf === 'W' || tf === 'M') { expect(b.c).toBe(now ? now.c : M[j].c); if (M[a].d > src.mk.INTRA0) expect({ h: b.h, l: b.l, v: b.v }).toEqual((({ h, l, v }) => ({ h, l, v }))(sum(a, j, now))); continue; } expect(ohlcv(b)).toEqual(sum(a, j, now)); expect(b.g).toBe(M[a].d * 375 + (tf === 'D' ? 0 : Math.floor(M[a].m / tf) * tf)); }
      expect([r.label(), r.rm.curIdx(), r.rm.shown(), r.tick().spot]).toEqual([label, j, k, now ? now.c : M[j].c]);
    }
  });
  it('every finished candle of every timeframe is the original, however it was played', () => {
    const r = replay(), u = dice(9), d = src.mk.INTRA0 + 1100; r.rm.seek(at(d, 0) - 1); while (r.rm.curIdx() < at(d + 6, 60)) r.rm.ticks(1 + Math.floor(u() ** 4 * 3000));
    for (const tf of TFS) { const a = r.rm.bars(tf), b = src.mk.bars(tf); for (let k = 0; k < a.n - 1; k++) if (JSON.stringify(ohlcv(a.bars[k] as unknown as C)) !== JSON.stringify(ohlcv(b.bars[k] as unknown as C))) throw new Error(`${tf} candle ${k} differs`); }
  });
  it('indicators and VWAP use what is shown, not the finished minute', () => {
    const r = replay(), i = at(src.mk.INTRA0 + 900, 200), ind = (kind: 'ma' | 'rsi' | 'st'): Indicator => ({ id: kind, kind, p: defaultParams(kind) }); r.rm.seek(i); const live = new IndCache();
    for (let n = 0; n < 40; n++) {
      r.rm.ticks(1 + n * 7); for (const tf of [1, 5, 240] as const) for (const x of [ind('ma'), ind('rsi'), ind('st')]) { const b = r.rm.bars(tf), B = b.bars as never[], a = live.get(x, String(tf), B, b.n, b.n - 50), c = new IndCache().get(x, String(tf), B, b.n, b.n - 50); for (let q = 0; q < a.length; q++) { const x = a[q][b.n - 1], y = c[q][b.n - 1]; expect(Number.isNaN(x)).toBe(Number.isNaN(y)); if (!Number.isNaN(y)) expect(x).toBeCloseTo(y, 6); } }
      const j = r.rm.curIdx(); let pv = 0, v = 0; for (let q = startOf('D', j); q <= j; q++) { const m = q === j ? lastOf(r, 1) : M[q]; pv += (m.h + m.l + m.c) / 3 * m.v; v += m.v; } expect(r.rm.vwapAt(j)).toBeCloseTo(pv / v, 6);
    }
  });
});

describe('orders on the way', () => {
  const inst = (r: ReplaySource) => ({ type: 'CE' as const, strike: Math.round(r.tick().spot / 50) * 50, expiry: r.expiryList()[1].d });
  it('the same fills at the same second, at any speed', () => {
    const go = (chunk: () => number) => { const r = replay(); r.rm.seek(at(src.mk.INTRA0 + 800, 20)); const s = r.tick().spot; expect(r.placeOrder({ instrument: inst(r), side: 1, lots: 2, type: 'MKT', bracket: { niftyStop: s - 18, niftyTarget: s + 25 } }).ok).toBe(true); let guard = 0; while (r.closedTrades().length === 0 && guard++ < 1e6) r.rm.ticks(chunk()); return JSON.stringify([r.closedTrades(), r.save().paper, r.save().lockG]); };
    const u = dice(3), one = go(() => 1); expect(go(() => 7)).toBe(one); expect(go(() => 5000)).toBe(one); expect(go(() => 1 + Math.floor(u() * 900))).toBe(one);
  });
  it('playing stops at the very tick where the market closes the position; a step goes on to the end of its candle', () => {
    const r = replay(); r.rm.seek(at(src.mk.INTRA0 + 800, 20)); r.tf = () => 15; const s = r.tick().spot; r.placeOrder({ instrument: inst(r), side: 1, lots: 1, type: 'MKT', bracket: { niftyStop: s - 6, niftyTarget: s + 6 } }); let out = 0; r.onExit = () => { out++; }; r.play(1); for (let n = 0; n < 20_000 && r.playing; n++) r.run(16); expect(out).toBe(1); expect(r.playing).toBe(false);
    const t = r.closedTrades()[0], level = /stop/i.test(t.exitWhy) ? s - 6 : s + 6; expect(Math.abs(r.tick().spot - level)).toBeLessThan(4); expect(t.closedAt.slice(-5)).toBe(r.tick().time); r.step(); expect((r.rm.now().m + 1) % 15).toBe(0); expect(r.rm.shown()).toBe(TICKS);
  });
  it('saved in the middle of a minute, it goes on from the same tick', () => {
    const r = replay(); r.rm.seek(at(src.mk.INTRA0 + 500, 77)); r.rm.ticks(3 * TICKS + 41); const s = JSON.parse(JSON.stringify(r.save())); expect(s.k).toBe(41); const q = replay(); q.load(s); expect(q.tick()).toEqual(r.tick()); expect(ohlcv(lastOf(q, 60))).toEqual(ohlcv(lastOf(r, 60))); expect(q.label()).toBe(r.label());
    const { k: _k, ...old } = s; void _k; q.load(old); expect(q.rm.shown()).toBe(TICKS);                                  // saved by an older version: whole minutes
  });
  it('one candle back from the middle of a candle: the end of the one before', () => {
    const r = replay(); r.tf = () => 240; r.rm.seek(at(src.mk.INTRA0 + 500, 250)); r.rm.ticks(60); r.back(); expect(r.label()).toMatch(/13:15$/); expect(r.rm.shown()).toBe(TICKS);
  });
});

describe('playing', () => {
  it('a candle forms in many pictures at every speed; every candle takes the same time, also the short last hour of a day', () => {
    for (const rate of REPLAY_RATES) for (const tf of [1, 5, 60, 240, 'D', 'W'] as const) {
      const r = replay(); r.tf = () => tf; r.rm.seek(at(src.mk.INTRA0 + 600, 239)); const per = new Map<number, Set<string>>(); let last = -1, back = 0, f = 0; const first = new Map<number, number>();
      r.onFrame(() => { const b = lastOf(r, tf); f++; if (!per.has(b.g)) { per.set(b.g, new Set()); first.set(b.g, f); } per.get(b.g)!.add(b.c + '|' + b.v); const t = r.rm.curIdx() * TICKS + r.rm.shown(); if (t <= last) back++; last = t; });
      r.play(rate); const ms = Math.min(8000, 9500 / rate); for (let t = 0; t < ms; t += 16) r.run(16); r.pause(); const whole = [...per.values()].slice(1, -1).map(s => s.size), starts = [...first.values()].slice(1), frames = 1000 / rate / 16;
      expect(back).toBe(0); if (whole.length) expect(Math.min(...whole), `${rate}/s on ${tf}: ${whole}`).toBeGreaterThanOrEqual(Math.min(5, Math.floor(Math.min(frames, 120)) - 1));
      for (let k = 1; k < starts.length; k++) expect(Math.abs(starts[k] - starts[k - 1] - (tf === 1 ? Math.min(frames, starts[k] - starts[k - 1]) : frames)), `${rate}/s on ${tf}`).toBeLessThan(2.5);
    }
  });
  it('the time is even: one candle a second is one candle a second', () => {
    const r = replay(); r.tf = () => 5; const i = at(src.mk.INTRA0 + 600, 4); r.rm.seek(i); r.play(1); for (let t = 0; t < 10_000; t += 16) r.run(16); r.pause(); expect((r.rm.curIdx() - i) / 5).toBeGreaterThan(9.7); expect((r.rm.curIdx() - i) / 5).toBeLessThan(10.3);
  });
  it('the button "next" forms its candle too; pressed twice quickly it gives two candles', () => {
    const r = replay(); r.tf = () => 15; const i = at(src.mk.INTRA0 + 600, 14); r.rm.seek(i); let f = 0; r.onFrame(() => { f++; }); r.stepSmooth(); expect(r.playing).toBe(false); for (let n = 0; n < 60 && r.rm.curIdx() < i + 15; n++) r.run(16); expect(r.rm.curIdx()).toBe(i + 15); expect(f).toBeGreaterThan(10); r.stepSmooth(); r.run(16); r.stepSmooth(); for (let n = 0; n < 60; n++) r.run(16); expect(r.rm.curIdx()).toBe(i + 45); expect(r.rm.shown()).toBe(TICKS); r.pause();
  });
  it('the clock has seconds while a minute is in progress', () => {
    const r = replay(); r.rm.seek(at(src.mk.INTRA0 + 600, 119)); expect(r.tick().clock).toBe('11:15:00'); r.rm.ticks(60); expect(r.tick().clock).toBe('11:15:30'); expect(r.label()).toMatch(/11:15:30$/); expect(r.sessionSeconds()).toBe(120 * 60 + 30); r.rm.ticks(60); expect(r.tick().clock).toBe('11:16:00');
  });
});
