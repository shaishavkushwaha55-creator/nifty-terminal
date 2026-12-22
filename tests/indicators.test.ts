import { describe, expect, it } from 'vitest';
import type { FeedBar } from '../src/chart/Chart';
import { CATALOG, INDS, IndCache, defaultParams, newIndicator, paramsOf, pivots, readIndicators, showsOn, sourceOf, styleOf, titleOf, type IndKind, type Indicator, type Params } from '../src/chart/indicators';

let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
/** Candles of 5 minutes, 75 a day. */
function series(n: number): FeedBar[] {
  seed = 7; const out: FeedBar[] = []; let c = 24000;
  for (let i = 0; i < n; i++) { const o = c + (rnd() - 0.5) * 6, x = o + (rnd() - 0.5) * 60, h = Math.max(o, x) + rnd() * 15, l = Math.min(o, x) - rnd() * 15, d = Math.floor(i / 75), m = (i % 75) * 5; c = x; out.push({ g: d * 375 + m, d, m, o, h, l, c, v: 100 + Math.floor(rnd() * 900) } as FeedBar); }
  return out;
}
const B = series(1500), n = B.length;
const calc = (kind: IndKind, p: Params = {}, bars = B, len = bars.length) => new IndCache().get({ id: 'x', kind, p: { ...defaultParams(kind), ...p } }, '5', bars, len);
const close = (a: number, b: number, eps = 1e-6) => { if (Number.isNaN(b)) expect(a).toBeNaN(); else expect(Math.abs(a - b)).toBeLessThan(eps); };
// slow references, written another way than the real ones
const mean = (f: (i: number) => number, i: number, m: number) => { let s = 0; for (let k = i - m + 1; k <= i; k++) s += f(k); return s / m; };
const emaRef = (x: number[], m: number) => { const a = 2 / (m + 1); let e = x[0]; return x.map((v, i) => (e = i ? a * v + (1 - a) * e : v)); };
const wilderRef = (x: number[], m: number) => { const out: number[] = []; let a = NaN; x.forEach((v, i) => { if (i === m - 1) a = x.slice(0, m).reduce((p, q) => p + q, 0) / m; else if (i >= m) a = a + (v - a) / m; out.push(a); }); return out; };
const TR = B.map((b, i) => (i ? Math.max(b.h, B[i - 1].c) - Math.min(b.l, B[i - 1].c) : b.h - b.l));

describe('indicator numbers against a second way of working them out', () => {
  it('SMA, EMA, WMA, RMA, VWMA', () => {
    const c = B.map(b => b.c), S = calc('ma', { type: 'sma', len: 20 })[0], E = calc('ma', { type: 'ema', len: 20 })[0], W = calc('ma', { type: 'wma', len: 9 })[0], R = calc('ma', { type: 'rma', len: 14 })[0], V = calc('ma', { type: 'vwma', len: 20 })[0], e = emaRef(c, 20), r = wilderRef(c, 14);
    for (let i = 0; i < n; i++) {
      close(S[i], i < 19 ? NaN : mean(k => c[k], i, 20)); close(E[i], i < 19 ? NaN : e[i]); close(R[i], i < 13 ? NaN : r[i]);
      if (i >= 8) { let a = 0, w = 0; for (let k = 1; k <= 9; k++) { a += k * c[i - 9 + k]; w += k; } close(W[i], a / w); } else close(W[i], NaN);
      if (i >= 19) close(V[i], mean(k => c[k] * B[k].v, i, 20) / mean(k => B[k].v, i, 20));
    }
  });
  it('other sources', () => { const S = calc('ma', { type: 'sma', len: 3, src: 'hlc3' })[0]; close(S[10], mean(k => (B[k].h + B[k].l + B[k].c) / 3, 10, 3)); expect(sourceOf(B[4], 'ohlc4')).toBeCloseTo((B[4].o + B[4].h + B[4].l + B[4].c) / 4, 9); });
  it('Bollinger Bands: average and population deviation', () => { const [m, u, l] = calc('bb'); for (let i = 19; i < n; i += 7) { const a = mean(k => B[k].c, i, 20), sd = Math.sqrt(mean(k => (B[k].c - a) ** 2, i, 20)); close(m[i], a, 1e-5); close(u[i], a + 2 * sd, 1e-5); close(l[i], a - 2 * sd, 1e-5); } expect(m[18]).toBeNaN(); });
  it('session VWAP and its deviation start again every day', () => { const [v, sd] = calc('vwapb'); for (let i = 0; i < n; i += 11) { const s = Math.floor(i / 75) * 75; let pv = 0, q = 0; for (let k = s; k <= i; k++) { const t = (B[k].h + B[k].l + B[k].c) / 3; pv += t * B[k].v; q += B[k].v; } const w = pv / q; let x = 0; for (let k = s; k <= i; k++) x += ((B[k].h + B[k].l + B[k].c) / 3 - w) ** 2 * B[k].v; close(v[i], w, 1e-5); close(sd[i], Math.sqrt(x / q), 1e-4); } });
  it('ATR and RSI (Wilder), and the average of the RSI', () => {
    const A = calc('atr')[0], a = wilderRef(TR, 14), R = calc('rsi'), ch = B.slice(1).map((b, i) => b.c - B[i].c), u = wilderRef(ch.map(x => Math.max(0, x)), 14), d = wilderRef(ch.map(x => Math.max(0, -x)), 14), rsi = ch.map((_, i) => (i < 13 ? NaN : 100 * u[i] / (u[i] + d[i])));
    for (let i = 0; i < n; i++) { close(A[i], a[i]); close(R[0][i], i < 14 ? NaN : rsi[i - 1]); if (i >= 27) close(R[3][i], mean(k => rsi[k - 1], i, 14)); else close(R[3][i], NaN); }
  });
  it('MACD, signal and histogram', () => { const c = B.map(b => b.c), f = emaRef(c, 12), s = emaRef(c, 26), m = c.map((_, i) => f[i] - s[i]), g = emaRef(m.slice(25), 9), [M, S, H] = calc('macd'); for (let i = 0; i < n; i++) { close(M[i], i < 25 ? NaN : m[i]); close(S[i], i < 25 ? NaN : g[i - 25]); close(H[i], i < 25 ? NaN : m[i] - g[i - 25]); } });
  it('stochastic', () => { const raw = B.map((b, i) => { if (i < 13) return NaN; const w = B.slice(i - 13, i + 1), h = Math.max(...w.map(x => x.h)), l = Math.min(...w.map(x => x.l)); return 100 * (b.c - l) / (h - l); }), [K, D] = calc('stoch'), k = raw.map((_, i) => (i < 15 ? NaN : mean(j => raw[j], i, 3))); for (let i = 0; i < n; i++) { close(K[i], k[i]); close(D[i], i < 17 ? NaN : mean(j => k[j], i, 3)); } });
  it('ADX and DI', () => {
    const pm = B.map((b, i) => { if (!i) return 0; const u = b.h - B[i - 1].h, d = B[i - 1].l - b.l; return u > d && u > 0 ? u : 0; }).slice(1), mm = B.map((b, i) => { if (!i) return 0; const u = b.h - B[i - 1].h, d = B[i - 1].l - b.l; return d > u && d > 0 ? d : 0; }).slice(1);
    const t = wilderRef(TR.slice(1), 14), p = wilderRef(pm, 14).map((x, i) => 100 * x / t[i]), m = wilderRef(mm, 14).map((x, i) => 100 * x / t[i]), dx = p.map((x, i) => 100 * Math.abs(x - m[i]) / (x + m[i])).slice(13), a = wilderRef(dx, 14), [A, P, M] = calc('adx');
    for (let i = 14; i < n; i++) { close(P[i], p[i - 1]); close(M[i], m[i - 1]); close(A[i], a[i - 14]); }
  });
  it('Supertrend: one side at a time, and it changes only when a candle closes through the line', () => {
    const [u, d, , U, L, dir] = calc('st'), a = wilderRef(TR, 10); let up = false, hi = Infinity, lo = -Infinity;
    for (let i = 0; i < n; i++) {
      if (i < 9) { expect(u[i]).toBeNaN(); expect(d[i]).toBeNaN(); continue; }
      const m = (B[i].h + B[i].l) / 2, bu = m + 3 * a[i], bl = m - 3 * a[i], pc = B[i - 1].c, nh = bu < hi || pc > hi ? bu : hi, nl = bl > lo || pc < lo ? bl : lo; up = i === 9 ? false : up ? B[i].c >= nl : B[i].c > nh; hi = nh; lo = nl;
      close(U[i], hi); close(L[i], lo); expect(dir[i]).toBe(up ? 1 : -1); close(up ? u[i] : d[i], up ? lo : hi); expect(Number.isNaN(up ? d[i] : u[i])).toBe(true);
    }
    expect(new Set(dir.slice(9, n)).size).toBe(2);
  });
  it('pivots', () => { const x = pivots({ h: 24200, l: 24000, c: 24150 }); expect(x.p).toBeCloseTo(24116.667, 3); expect(x.tc).toBeCloseTo(24133.333, 3); expect(x.bc).toBe(24100); expect(x.r[0]).toBeCloseTo(24233.333, 3); expect(x.s[0]).toBeCloseTo(24033.333, 3); expect(x.r[1] - x.p).toBeCloseTo(200, 6); expect(x.r[2]).toBeCloseTo(24200 + 2 * (24116.6667 - 24000), 2); });
});

describe('kept between ticks', () => {
  const kinds = (Object.keys(INDS) as IndKind[]).filter(k => INDS[k].calc);
  it('tick by tick gives the same as all at once, and no value looks ahead', () => {
    for (const kind of kinds) for (const p of kind === 'ma' ? [{ type: 'sma' }, { type: 'ema' }, { type: 'wma' }, { type: 'rma' }, { type: 'vwma' }] as Params[] : [{}]) {
      const ind = { id: 'a', kind, p: { ...defaultParams(kind), ...p } }, cache = new IndCache(), live = B.slice(0, 400).map(b => ({ ...b }));
      for (let i = 0; i < 400; i++) {                                  // the forming candle: first half made, then whole
        const real = live[i], half = { ...real, h: Math.max(real.o, (real.h + real.o) / 2), l: Math.min(real.o, (real.l + real.o) / 2), c: (real.o + real.c) / 2, v: real.v / 2 }; const arr = live.slice(0, i + 1); arr[i] = half; cache.get(ind, '5', arr, i + 1); arr[i] = real; cache.get(ind, '5', arr, i + 1);
      }
      const L = cache.get(ind, '5', live.slice(0, 400), 400), all = new IndCache().get(ind, '5', B, n);
      for (let c = 0; c < L.length; c++) for (let i = 0; i < 400; i++) if (Number.isFinite(all[c][i])) expect(Math.abs(L[c][i] - all[c][i]), `${kind} ${titleOf(ind)} column ${c} candle ${i}`).toBeLessThan(1e-6); else expect(L[c][i]).toEqual(all[c][i]);
    }
  });
  it('closed candles are worked out once; another market, other settings or a corrected candle start over', () => {
    const cache = new IndCache(), ind = { id: 'a', kind: 'ma' as const, p: { type: 'ema', len: 20, src: 'close' } }, arr = B.slice(0, 1000); cache.get(ind, '5', arr, 1000); expect(cache.work).toBe(1000);
    cache.get(ind, '5', arr, 1000); expect(cache.work).toBe(1001); arr.push(B[1000]); cache.get(ind, '5', arr, 1001); expect(cache.work).toBe(1003);
    cache.get({ ...ind, p: { ...ind.p, len: 50 } }, '5', arr, 1001); expect(cache.work).toBe(2004);
    const other = B.slice(0, 1001).map(b => ({ ...b, c: b.c + 100 })), v = cache.get({ ...ind, p: { ...ind.p, len: 50 } }, '5', other, 1001); expect(cache.work).toBe(3005); close(v[0][900], calc('ma', { type: 'ema', len: 50 })[0][900] + 100, 1e-6);
    const fixed = other.slice(); fixed[999] = { ...fixed[999], c: fixed[999].c + 40 }; const w = cache.get({ ...ind, p: { ...ind.p, len: 50 } }, '5', fixed, 1001); expect(w[0][999]).toBeGreaterThan(calc('ma', { type: 'ema', len: 50 })[0][999] + 101);
  });
  it('a replay that goes back and forward again', () => { const cache = new IndCache(), ind = { id: 'a', kind: 'rsi' as const, p: defaultParams('rsi') }, all = calc('rsi')[0]; cache.get(ind, '5', B, n); const back = cache.get(ind, '5', B.slice(0, 700), 700); close(back[0][699], all[699]); const w = cache.work; const on = cache.get(ind, '5', B.slice(0, 720), 720); close(on[0][719], all[719]); expect(cache.work - w).toBe(21); });
  it('one screen of a long history: the same numbers without working out everything', () => {
    const big = series(60_000), N = big.length, i0 = N - 300;
    for (const kind of kinds) for (const p of kind === 'ma' ? [{ type: 'sma', len: 200 }, { type: 'ema', len: 200 }, { type: 'wma' }, { type: 'rma', len: 100 }, { type: 'vwma' }] as Params[] : [{}]) {
      const ind = { id: 'a', kind, p: { ...defaultParams(kind), ...p } }, part = new IndCache(), all = new IndCache().get(ind, '5', big, N), L = part.get(ind, '5', big, N, i0); expect(part.work).toBeLessThan(28_000);
      const last = INDS[kind].lines.filter(l => l.col != null).map(l => l.col!); for (const c of last) for (let i = i0; i < N; i++) if (Number.isFinite(all[c][i])) expect(Math.abs(L[c][i] - all[c][i]), `${kind} ${titleOf(ind)} column ${c}`).toBeLessThan(1e-5); else expect(L[c][i]).toBeNaN();
      const w = part.work; part.get(ind, '5', big, N, i0 - 10_000); expect(part.work - w).toBe(1);                           // a little back: nothing new
      const far = part.get(ind, '5', big, N, 3000); for (const c of last) for (let i = 3000; i < 3300; i++) if (Number.isFinite(all[c][i])) expect(Math.abs(far[c][i] - all[c][i])).toBeLessThan(1e-6);
    }
  });
  it('room for more candles than there were', () => { const cache = new IndCache(), ind = { id: 'a', kind: 'atr' as const, p: defaultParams('atr') }; for (let k = 100; k <= n; k += 100) cache.get(ind, '5', B, k); close(cache.get(ind, '5', B, n)[0][n - 1], calc('atr')[0][n - 1]); });
});

describe('settings of indicators', () => {
  it('a moving average takes the next common length and a free colour', () => { const a = newIndicator({ kind: 'ma', p: { type: 'ema' } }, []), b = newIndicator({ kind: 'ma', p: { type: 'ema' } }, [a]), c = newIndicator({ kind: 'ma', p: { type: 'sma' } }, [a, b]); expect([a.p.len, b.p.len, c.p.len]).toEqual([20, 50, 20]); expect(new Set([a, b, c].map(x => styleOf(x, 'ma').c)).size).toBe(3); expect(titleOf(b)).toBe('EMA 50'); });
  it('the user’s own default', () => { const x = newIndicator({ kind: 'rsi' }, [], { rsi: { p: { len: 9 }, s: { rsi: { c: '#ff0000', w: 3 } } } }); expect(x.p.len).toBe(9); expect(x.p.hi).toBe(70); expect(styleOf(x, 'rsi')).toEqual({ c: '#ff0000', w: 3, l: 'solid', off: false }); });
  it('impossible saved values become the default; unknown kinds are left out', () => { expect(paramsOf({ kind: 'ma', p: { len: -5, type: 'magic', src: 3 as unknown as string } })).toEqual({ len: 20, type: 'ema', src: 'close' }); expect(readIndicators([{ id: 'a', kind: 'rsi', p: {} }, { id: 'b', kind: 'magic', p: {} }, null, 4])).toHaveLength(1); expect(readIndicators(undefined)).toEqual([]); });
  it('timeframes', () => { const x: Indicator = { id: 'a', kind: 'levels', p: {} }; expect(showsOn(x, 5)).toBe(true); expect(showsOn(x, 'D')).toBe(false); expect(showsOn({ ...x, tfs: ['15'] }, 5)).toBe(false); expect(showsOn({ ...x, hidden: true }, 5)).toBe(false); expect(showsOn({ id: 'b', kind: 'ma', p: {} }, 'W')).toBe(true); });
  it('the catalogue offers every kind, and every line is a column or an area', () => { for (const k of Object.keys(INDS) as IndKind[]) { expect(CATALOG.some(c => c.kind === k), k).toBe(true); for (const l of INDS[k].lines) if (l.col != null) expect(l.col).toBeLessThan(INDS[k].cols); } });
});
