// The drawing tools of 0.31.0: what each one looks like, and what the mouse can grab on it. A drawing becomes a "figure": a list of
// strokes, areas and words in screen pixels. The chart paints the figure and tests the pointer against the same figure, so what is
// seen and what can be grabbed are always the same thing. The older tools (trend line, zone, Fib, Gann Box, patch…) are in Chart.ts.
import { alphaOf, dashOf, extendRay, isFree, levelText, levelsOf, optOf, spanText, type Anchor, type Drawing, type Pt } from './drawings';
import { cornerCursor, type Box, type Grip, type Side } from './hit';

export interface Bar { g: number; d: number; o: number; h: number; l: number; c: number; v: number; buyV?: number; sellV?: number }
export interface BarSet { bars: Bar[]; n: number }
export type Prim =
  | { k: 'path'; pts: Pt[]; close?: boolean; smooth?: boolean; color?: string; width?: number; dash?: number[]; alpha?: number; fill?: string; fillAlpha?: number; /** false: painted, but the mouse does not feel it */ hit?: boolean }
  | { k: 'box'; x: number; y: number; w: number; h: number; color: string; alpha: number }
  | { k: 'text'; x: number; y: number; t: string; color: string; font: string; align?: 'left' | 'center' | 'right'; bg?: string; bgAlpha?: number; border?: string; pad?: number; hit?: boolean };
export interface Fig { prims: Prim[]; grips: Grip[]; sides: Side[]; /** outline of the inside */ body: Pt[] | null; cur: string; /** places to pick it up by, besides its lines */ areas?: Box[] }

/** What a figure needs to know about the chart. */
export interface FigEnv {
  w: number; h: number; top: number;
  xOfG(g: number): number; xOfI(i: number): number; yOfP(p: number): number; iOfG(g: number): number;
  bars: BarSet; m1(): BarSet; coarse(minutes: number): BarSet;
  measure(font: string, t: string): number;
  price(p: number): string;
  gOfI(i: number): number;
  /** first and last candle on screen; minutes in a candle of the timeframe a drawing was made on */
  i0: number; i1: number; span0: number;
  bg: string; ink: string; axis: string;
  memo<T>(key: string, make: () => T): T;
}

const F = (px: number, w: number | string = 600, italic = false) => `${italic ? 'italic ' : ''}${w} ${px}px Manrope, Inter, sans-serif`;
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
/** A circle or ellipse as a polygon. */
export function ellipsePts(c: Pt, rx: number, ry: number, n = 72): Pt[] { return Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2; return { x: c.x + Math.cos(a) * rx, y: c.y + Math.sin(a) * ry }; }); }
/** A curve from a to b that passes c half way. */
export function arcPts(a: Pt, b: Pt, c: Pt, n = 36): Pt[] {
  const k = { x: 2 * c.x - (a.x + b.x) / 2, y: 2 * c.y - (a.y + b.y) / 2 };
  return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return { x: u * u * a.x + 2 * u * t * k.x + t * t * b.x, y: u * u * a.y + 2 * u * t * k.y + t * t * b.y }; });
}
/** Fewer points for a stroke drawn by hand: those that matter less than `tol` pixels are left out (Ramer–Douglas–Peucker). */
export function simplify(p: Pt[], tol: number): number[] {
  if (p.length < 3) return p.map((_, i) => i);
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1; const st: [number, number][] = [[0, p.length - 1]];
  while (st.length) {
    const [i, j] = st.pop()!; let far = 0, at = -1; const dx = p[j].x - p[i].x, dy = p[j].y - p[i].y, L = Math.hypot(dx, dy);
    for (let k = i + 1; k < j; k++) { const d = L ? Math.abs((p[k].x - p[i].x) * dy - (p[k].y - p[i].y) * dx) / L : Math.hypot(p[k].x - p[i].x, p[k].y - p[i].y); if (d > far) { far = d; at = k; } }
    if (far > tol) { keep[at] = 1; st.push([i, at], [at, j]); }
  }
  return [...keep].flatMap((v, i) => (v ? [i] : []));
}

// ---------- volume profile, anchored VWAP, regression ----------
/** Said on the chart where a tool that weighs with volume finds none. */
export const BY_TIME = 'By time: these candles have no volume';
export interface Profile { lo: number; step: number; up: Float64Array; dn: Float64Array; max: number; total: number; poc: number; va0: number; va1: number; /** these candles have no volume (a file of an index, 0.59.0): each of them counts the same, so this is time at each price */ time?: true }
/** Volume at price: each candle's volume is spread evenly over its range. up/dn: bought and sold volume where the market knows it, else
 *  by the candle's direction. The value area grows from the row with the most volume to the richer neighbour until it holds `share`. */
export function volumeProfile(b: Bar[], i0: number, i1: number, rows: number, share: number): Profile | null {
  let lo = Infinity, hi = -Infinity, dry = true; for (let i = i0; i <= i1; i++) { if (b[i].l < lo) lo = b[i].l; if (b[i].h > hi) hi = b[i].h; if (b[i].v > 0) dry = false; }
  if (!(hi >= lo)) return null;
  const n = Math.max(1, Math.round(rows)), step = Math.max(0.05, (hi - lo) / n), up = new Float64Array(n), dn = new Float64Array(n), at = (p: number) => Math.max(0, Math.min(n - 1, Math.floor((p - lo) / step)));
  for (let i = i0; i <= i1; i++) {
    const x = b[i], v = dry ? 1 : x.v, buy = x.buyV != null && x.sellV != null && x.buyV + x.sellV > 0 ? v * x.buyV / (x.buyV + x.sellV) : x.c >= x.o ? v : 0, sell = v - buy, r0 = at(x.l), r1 = at(x.h), range = x.h - x.l;
    if (r0 === r1 || !(range > 0)) { up[r0] += buy; dn[r0] += sell; continue; }
    for (let r = r0; r <= r1; r++) { const part = (Math.min(x.h, lo + (r + 1) * step) - Math.max(x.l, lo + r * step)) / range; if (part > 0) { up[r] += buy * part; dn[r] += sell * part; } }
  }
  let total = 0, max = 0, poc = 0; for (let r = 0; r < n; r++) { const v = up[r] + dn[r]; total += v; if (v > max) { max = v; poc = r; } }
  let a = poc, z = poc, sum = max; const v = (r: number) => (r < 0 || r >= n ? -1 : up[r] + dn[r]);
  while (sum < total * share && (a > 0 || z < n - 1)) { if (v(z + 1) >= v(a - 1)) { z++; sum += v(z); } else { a--; sum += v(a); } }
  return { lo, step, up, dn, max, total, poc, va0: a, va1: z, ...(dry ? { time: true as const } : {}) };
}
/** VWAP from candle i0 on (typical price × volume), and its standard deviation. time: the candles have no volume, each of them counts the same. */
export function anchoredVwap(b: Bar[], i0: number, i1: number): { v: Float64Array; sd: Float64Array; time?: true } {
  const n = Math.max(0, i1 - i0 + 1), v = new Float64Array(n), sd = new Float64Array(n); let pv = 0, vv = 0, p2 = 0;
  for (let k = 0; k < n; k++) { const x = b[i0 + k], t = (x.h + x.l + x.c) / 3, q = Math.max(1e-9, x.v); pv += t * q; vv += q; p2 += t * t * q; v[k] = pv / vv; sd[k] = Math.sqrt(Math.max(0, p2 / vv - v[k] * v[k])); }
  return { v, sd, ...(n > 0 && vv < n * 1e-6 ? { time: true as const } : {}) };
}
/** The straight line that fits the closes best, the spread around it, and Pearson's R. */
export function regression(b: Bar[], i0: number, i1: number): { p0: number; p1: number; sd: number; r: number } | null {
  const n = i1 - i0 + 1; if (n < 2) return null; let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  for (let k = 0; k < n; k++) { const y = b[i0 + k].c - b[i0].c; sx += k; sy += y; sxx += k * k; sxy += k * y; syy += y * y; }
  const m = (n * sxy - sx * sy) / (n * sxx - sx * sx), c = (sy - m * sx) / n; let e = 0; for (let k = 0; k < n; k++) e += (b[i0 + k].c - b[i0].c - c - m * k) ** 2;
  const den = Math.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy));
  return { p0: b[i0].c + c, p1: b[i0].c + c + m * (n - 1), sd: Math.sqrt(e / n), r: den ? (n * sxy - sx * sy) / den : 0 };
}
/** First candle at or after a time. */
const lowerG = (b: Bar[], n: number, g: number) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (b[m].g < g) lo = m + 1; else hi = m; } return lo; };

// ---------- the figures ----------
const PATTERN_NAMES: Partial<Record<string, string[]>> = { xabcd: ['X', 'A', 'B', 'C', 'D'], abcd: ['A', 'B', 'C', 'D'], hs: ['', 'Left shoulder', '', 'Head', '', 'Right shoulder', ''], ell5: ['0', '1', '2', '3', '4', '5'], ell3: ['0', 'A', 'B', 'C'] };
const FANS: [number, number, string][] = [[1, 8, '#787b86'], [1, 4, '#ff9800'], [1, 3, '#00bcd4'], [1, 2, '#4caf50'], [1, 1, '#2962ff'], [2, 1, '#089981'], [3, 1, '#9c27b0'], [4, 1, '#e91e63'], [8, 1, '#f23645']];
const two = (v: number) => Math.abs(v).toFixed(2), sign = (v: number) => (v >= 0 ? '+' : '−');

/** The figure of a drawing. P: its points in pixels (fewer than the tool needs while it is still being drawn). */
export function figureOf(d: Drawing, P: Pt[], env: FigEnv, sel: boolean): Fig {
  const s = d.style, f: Fig = { prims: [], grips: [], sides: [], body: null, cur: 'pointer' }, [a, b, c] = P, n = P.length, col = s.color, dash = dashOf(s), W = env.w, H = env.h;
  const alpha = alphaOf(d), zone = s.fillColor ?? col, zoneA = Math.max(0, Math.min(1, s.fillOpacity ?? 0.16));
  const line = (p: Pt, q: Pt, o: Partial<Extract<Prim, { k: 'path' }>> = {}) => f.prims.push({ k: 'path', pts: [p, q], color: col, width: s.width, dash, alpha, ...o });
  const shape = (pts: Pt[], o: Partial<Extract<Prim, { k: 'path' }>> = {}) => { f.prims.push({ k: 'path', pts, close: true, color: col, width: s.width, dash, alpha, ...(s.fill ? { fill: zone, fillAlpha: zoneA } : {}), ...o }); if (s.fill || sel) f.body = pts; };
  const area = (pts: Pt[], color = zone, strength = zoneA) => f.prims.push({ k: 'path', pts, close: true, fill: color, fillAlpha: strength, hit: false });
  const say = (x: number, y: number, t: string, o: Partial<Extract<Prim, { k: 'text' }>> = {}) => f.prims.push({ k: 'text', x, y, t, color: col, font: F(11), align: 'left', hit: false, ...o });
  const grip = (h: number, q: Pt, cur = 'pointer', all = false) => f.grips.push({ h, x: q.x, y: q.y, cur, ...(all ? { all } : {}) });
  const head = (from: Pt, to: Pt) => { const g = Math.atan2(to.y - from.y, to.x - from.x), L = 8 + s.width * 2; f.prims.push({ k: 'path', pts: [to, { x: to.x - L * Math.cos(g - 0.45), y: to.y - L * Math.sin(g - 0.45) }, { x: to.x - L * Math.cos(g + 0.45), y: to.y - L * Math.sin(g + 0.45) }], close: true, fill: col, fillAlpha: alpha, hit: false }); };
  const each = () => P.forEach((q, i) => grip(i, q));
  const upright = (x: number, o = {}) => line({ x, y: 0 }, { x, y: H }, o);
  const pts = d.pts, dp = n > 1 ? pts[1].p - pts[0].p : 0;
  const barsText = () => { const i0 = Math.round(env.iOfG(pts[0].g)), i1 = Math.round(env.iOfG(pts[1].g)), k = Math.abs(i1 - i0); return `${k} bar${k === 1 ? '' : 's'} · ${spanText(env.gOfI(i1) - env.gOfI(i0))}`; };
  const angle = () => { const v = Math.atan2(a.y - b.y, b.x - a.x) * 180 / Math.PI; return `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}°`; };
  if (!a) return f;

  switch (d.kind) {
    // ----- lines -----
    case 'xline': if (b) line(extendRay(b, a, W, H), extendRay(a, b, W, H)); each(); break;
    case 'info': {
      if (b) {
        line(a, b); const rows = [`${sign(dp)}${two(dp)} (${sign(dp)}${two(dp / pts[0].p * 100)}%)`, barsText(), `Angle ${angle()}`], font = F(11), w = Math.max(...rows.map(t => env.measure(font, t))) + 14, m = mid(a, b);
        const x = Math.max(4, Math.min(W - w - 4, m.x + 12)), y = Math.max(4, Math.min(H - 54, b.y < a.y === b.x > a.x ? m.y + 10 : m.y - 60));
        f.prims.push({ k: 'path', pts: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + 50 }, { x, y: y + 50 }], close: true, color: col, width: 1, fill: env.bg, fillAlpha: 0.92, alpha: 0.9 });
        rows.forEach((t, i) => say(x + 7, y + 11 + i * 14.5, t, { color: env.ink }));
      }
      each(); break;
    }
    case 'angle': {
      if (b) {
        line(a, b); const L = Math.max(30, Math.min(60, Math.abs(b.x - a.x))); line(a, { x: a.x + L, y: a.y }, { dash: [3, 3], width: 1, hit: false });
        const g = Math.atan2(b.y - a.y, b.x - a.x), r = L * 0.55; f.prims.push({ k: 'path', pts: Array.from({ length: 17 }, (_, i) => ({ x: a.x + Math.cos(g * i / 16) * r, y: a.y + Math.sin(g * i / 16) * r })), color: col, width: 1, alpha, hit: false });
        say(a.x + L + 5, a.y, angle(), { font: F(12, 700) });
      }
      each(); break;
    }
    case 'cross': line({ x: a.x, y: 0 }, { x: a.x, y: H }); line({ x: 0, y: a.y }, { x: W, y: a.y }); grip(0, a, 'move'); f.cur = 'move'; break;
    case 'channel': case 'fibchan': {
      if (!b) { each(); break; }
      if (!c) { line(a, b); each(); break; }
      // the third point may be anywhere on the second line: what counts is how far, in price, it is from the first one
      const t = b.x === a.x ? 0 : (c.x - a.x) / (b.x - a.x), off = pts[2].p - (pts[0].p + (pts[1].p - pts[0].p) * t), at = (v: number): [Pt, Pt] => [{ x: a.x, y: env.yOfP(pts[0].p + off * v) }, { x: b.x, y: env.yOfP(pts[1].p + off * v) }];
      const long = ([p, q]: [Pt, Pt]): [Pt, Pt] => [d.extendLeft ? extendRay(q, p, W, H) : p, d.extendRight ? extendRay(p, q, W, H) : q];
      if (d.kind === 'channel') {
        const l0 = long(at(0)), l1 = long(at(1)); if (s.fill) area([l0[0], l0[1], l1[1], l1[0]]);
        line(...l0); line(...l1); if (optOf(d, 'mid')) line(...long(at(0.5)), { dash: [6, 5], width: 1 });
        if (s.fill || sel) f.body = [l0[0], l0[1], l1[1], l1[0]];
      } else {
        const L = levelsOf(d).filter(l => l.on).sort((x, y) => x.v - y.v), ends = L.map(l => long(at(l.v)));
        if (s.fill) for (let i = 0; i + 1 < L.length; i++) area([ends[i][0], ends[i][1], ends[i + 1][1], ends[i + 1][0]], L[i + 1].color, 0.09);
        L.forEach((l, i) => { line(...ends[i], { color: l.color }); say(ends[i][0].x - 6, ends[i][0].y, levelText(l.v), { color: l.color, align: 'right' }); });
        if ((s.fill || sel) && L.length > 1) f.body = [ends[0][0], ends[0][1], ends[L.length - 1][1], ends[L.length - 1][0]];
      }
      const [a1, b1] = at(1); grip(0, a); grip(1, b); grip(2, a1, 'ns-resize'); grip(3, b1, 'ns-resize'); grip(4, mid(a1, b1), 'ns-resize'); break;
    }
    case 'regress': {
      if (!b) { upright(a.x, { dash: [4, 4], width: 1 }); break; }
      const B = env.bars, i0 = Math.max(0, Math.min(B.n - 1, Math.round(Math.min(env.iOfG(pts[0].g), env.iOfG(pts[1].g))))), i1 = Math.max(0, Math.min(B.n - 1, Math.round(Math.max(env.iOfG(pts[0].g), env.iOfG(pts[1].g))))), r = regression(B.bars, i0, i1);
      if (!r) { line(a, b, { dash: [4, 4], width: 1 }); each(); break; }
      const x0 = env.xOfI(i0), x1 = env.xOfI(i1), k = Number(optOf(d, 'dev')) * r.sd, at = (o: number): [Pt, Pt] => { const p = { x: x0, y: env.yOfP(r.p0 + o) }, q = { x: x1, y: env.yOfP(r.p1 + o) }; return [p, d.extend ? extendRay(p, q, W, H) : q]; };
      const m = at(0), u = at(k), l = at(-k);
      if (s.fill && k) { area([m[0], m[1], u[1], u[0]], s.fillColor ?? '#2962ff', zoneA); area([m[0], m[1], l[1], l[0]], s.fillColor ?? '#f23645', zoneA); }
      line(...m, { dash: [6, 5] }); if (k) { line(...u); line(...l); }
      if (s.fill || sel) f.body = [u[0], u[1], l[1], l[0]];
      if (optOf(d, 'r')) say(x0, l[0].y + 12, 'R ' + (r.r < 0 ? '−' : '') + Math.abs(r.r).toFixed(3));
      const first = pts[0].g <= pts[1].g ? 0 : 1; grip(first, m[0], 'ew-resize'); grip(1 - first, { x: x1, y: env.yOfP(r.p1) }, 'ew-resize'); break;
    }
    case 'fork': {
      if (!b) { each(); break; }
      if (!c) { line(a, b); each(); break; }
      const type = optOf(d, 'type'), o = type === 'schiff' ? { x: a.x, y: (a.y + b.y) / 2 } : type === 'mod' ? mid(a, b) : a, m = mid(b, c), dx = m.x - o.x, dy = m.y - o.y, L = Math.hypot(dx, dy) || 1, k = 6000 / L, far = (p: Pt): Pt => ({ x: p.x + dx * k, y: p.y + dy * k });
      if (s.fill) { area([b, far(b), far(c), c]); if (optOf(d, 'half')) area([mid(b, m), far(mid(b, m)), far(mid(c, m)), mid(c, m)]); }
      line(o, far(m)); line(b, far(b)); line(c, far(c)); line(b, c); if (o !== a) line(a, b, { dash: [3, 3], width: 1 });
      if (optOf(d, 'half')) { line(mid(b, m), far(mid(b, m)), { dash: [6, 5], width: 1 }); line(mid(c, m), far(mid(c, m)), { dash: [6, 5], width: 1 }); }
      each(); break;
    }
    // ----- Fibonacci, Gann -----
    case 'fibext': {
      if (b) line(a, b, { dash: [4, 4], width: 1, alpha: 0.75 }); if (b && c) line(b, c, { dash: [4, 4], width: 1, alpha: 0.75 });
      if (c) {
        const from = pts[2].p, move = (pts[1].p - pts[0].p) * (d.reverse ? -1 : 1), x0 = Math.min(b.x, c.x), x1 = d.extend ? W : Math.max(b.x, c.x, x0 + 90);
        const L = levelsOf(d).filter(l => l.on).sort((x, y) => x.v - y.v).map(l => { const p = Math.round((from + move * l.v) * 100) / 100; return { l, p, y: env.yOfP(p) }; });
        if (s.fill) for (let i = 0; i + 1 < L.length; i++) area([{ x: x0, y: L[i].y }, { x: x1, y: L[i].y }, { x: x1, y: L[i + 1].y }, { x: x0, y: L[i + 1].y }], L[i + 1].l.color, 0.09);
        let last = -1e9; for (const q of [...L].sort((p, r) => p.y - r.y)) {
          line({ x: x0, y: q.y }, { x: x1, y: q.y }, { color: q.l.color }); if (q.y - last < 12) continue; last = q.y;
          const t = `${levelText(q.l.v)} (${env.price(q.p)})`, font = F(11), left = x0 - env.measure(font, t) - 6 >= 2; say(left ? x0 - 6 : x0 + 4, left ? q.y : q.y - 8, t, { color: q.l.color, align: left ? 'right' : 'left' });
        }
        if ((s.fill || sel) && L.length > 1) { const ys = L.map(q => q.y); f.body = [{ x: x0, y: Math.min(...ys) }, { x: x1, y: Math.min(...ys) }, { x: x1, y: Math.max(...ys) }, { x: x0, y: Math.max(...ys) }]; }
      }
      each(); break;
    }
    case 'fibtime': case 'cycle': {
      const unit = b ? b.x - a.x : 0;
      if (!b) { upright(a.x); grip(0, a); break; }
      if (d.kind === 'cycle') { if (Math.abs(unit) < 4) { upright(a.x); upright(b.x); } else for (let x = a.x, k = 0; x >= -1 && x <= W + 1 && k < 400 || k === 0; x += unit, k++) upright(x); }
      else for (const l of levelsOf(d)) { if (!l.on) continue; const x = a.x + unit * l.v; if (x < -2 || x > W + 2) continue; upright(x, { color: l.color }); say(x + 4, H - 10, levelText(l.v), { color: l.color }); }
      line(a, b, { dash: [4, 4], width: 1, alpha: 0.75 }); each(); break;
    }
    case 'fibfan': {
      if (b) {
        const L = levelsOf(d).filter(l => l.on).sort((x, y) => x.v - y.v);
        for (const l of L) {
          const p = { x: b.x, y: a.y + (b.y - a.y) * l.v }, t = { x: a.x + (b.x - a.x) * l.v, y: b.y };
          line({ x: a.x, y: p.y }, p, { color: l.color, width: 1, alpha: 0.28, hit: false }); line({ x: t.x, y: a.y }, t, { color: l.color, width: 1, alpha: 0.28, hit: false });
          line(a, extendRay(a, p, W, H), { color: l.color }); if (l.v !== 1) line(a, extendRay(a, t, W, H), { color: l.color });
          say(b.x + (b.x >= a.x ? 5 : -5), p.y, levelText(l.v), { color: l.color, align: b.x >= a.x ? 'left' : 'right', font: F(10) }); if (l.v !== 1) say(t.x, b.y + (b.y >= a.y ? 9 : -8), levelText(l.v), { color: l.color, align: 'center', font: F(10) });
        }
      }
      each(); break;
    }
    case 'fibcircle': {
      if (b) {
        const R = Math.hypot(b.x - a.x, b.y - a.y), L = levelsOf(d).filter(l => l.on && l.v > 0).sort((x, y) => y.v - x.v);
        for (const l of L) { const q = ellipsePts(a, R * l.v, R * l.v, 96); if (s.fill) area(q, l.color, 0.05); f.prims.push({ k: 'path', pts: q, close: true, color: l.color, width: s.width, dash, alpha }); say(a.x, a.y - R * l.v - 7, levelText(l.v), { color: l.color, align: 'center', font: F(10) }); }
        line(a, b, { dash: [4, 4], width: 1, alpha: 0.75 });
      }
      grip(0, a, 'move', !!b); if (b) grip(1, b); break;
    }
    case 'gannfan': {
      if (b) for (const [q, r, color] of FANS) { const k = q / r, t = k <= 1 ? { x: b.x, y: a.y + (b.y - a.y) * k } : { x: a.x + (b.x - a.x) / k, y: b.y }; line(a, extendRay(a, t, W, H), { color: k === 1 ? col : color }); say(t.x + 4, t.y - 7, `${q}/${r}`, { color: k === 1 ? col : color, font: F(10) }); }
      each(); break;
    }
    // ----- patterns -----
    case 'xabcd': case 'abcd': case 'hs': case 'ell5': case 'ell3': {
      const names = PATTERN_NAMES[d.kind]!;
      if (s.fill && d.kind === 'xabcd') { if (n > 2) area([P[0], P[1], P[2]]); if (n > 4) area([P[2], P[3], P[4]]); }
      if (d.kind === 'hs' && n > 4) {
        const l = P[2], r = P[4]; line(extendRay(r, l, W, H), extendRay(l, r, W, H), { dash: [5, 5], width: 1 });
        if (s.fill) { area([P[2], P[3], P[4]]); const on = (q: Pt, z: Pt): Pt => { const t = r.x === l.x ? 0 : (q.x - l.x) / (r.x - l.x), y0 = l.y + (r.y - l.y) * t; const den = (z.y - q.y) - (r.y - l.y) / ((r.x - l.x) || 1) * (z.x - q.x), k = den ? (y0 - q.y) / den : 0; return lerp(q, z, Math.max(0, Math.min(1, k))); }; area([on(P[1], P[0]), P[1], P[2]]); if (n > 6) area([P[4], P[5], on(P[5], P[6])]); }
      }
      for (let i = 0; i + 1 < n; i++) line(P[i], P[i + 1]);
      if (optOf(d, 'ratio')) {
        const p = pts.map(q => q.p), R = (x: number, y: number) => (y ? Math.abs(x / y).toFixed(3) : '–'), tie = (i: number, j: number, t: string) => { line(P[i], P[j], { dash: [4, 4], width: 1, hit: false }); const m = mid(P[i], P[j]); say(m.x, m.y, t, { align: 'center', bg: col, color: '#fff', pad: 4 }); };
        if (d.kind === 'xabcd') { if (n > 2) tie(0, 2, R(p[1] - p[2], p[1] - p[0])); if (n > 3) tie(1, 3, R(p[3] - p[2], p[1] - p[2])); if (n > 4) { tie(2, 4, R(p[3] - p[4], p[3] - p[2])); tie(0, 4, R(p[1] - p[4], p[1] - p[0])); } }
        if (d.kind === 'abcd') { if (n > 2) tie(0, 2, R(p[1] - p[2], p[1] - p[0])); if (n > 3) tie(1, 3, R(p[3] - p[2], p[1] - p[2])); }
      }
      P.forEach((q, i) => { const t = names[i]; if (!t) return; const nb = i ? P[i - 1] : P[i + 1], high = !nb || q.y <= nb.y; say(q.x, q.y + (high ? -14 : 14), d.kind === 'ell5' ? `(${t})` : t, { align: 'center', font: F(12, 700) }); });
      if ((s.fill || sel) && n > 2) f.body = [...P]; each(); break;
    }
    // ----- volume -----
    case 'avwap': {
      const B = env.bars, i0 = Math.max(0, Math.floor(env.iOfG(pts[0].g) + 1e-6)), i1 = B.n - 1; if (i0 > i1) { grip(0, a); break; }
      const r = env.memo(`${i0}|${i1}|${B.bars[i1].v}|${B.bars[i1].c}|${B.bars[i1].h}|${B.bars[i1].l}`, () => anchoredVwap(B.bars, i0, i1)), bands = Number(optOf(d, 'bands'));
      const from = Math.max(i0, env.i0 - 1), to = Math.min(i1, env.i1 + 1), track = (o: number): Pt[] => { const q: Pt[] = []; for (let i = from; i <= to; i++) { q.push({ x: env.xOfI(i), y: env.yOfP(r.v[i - i0] + o * r.sd[i - i0]) }); } return q; };
      for (let k = 1; k <= bands; k++) { const u = track(k), l = track(-k); if (u.length > 1) { if (s.fill) area([...u, ...l.reverse()], zone, 0.05); f.prims.push({ k: 'path', pts: u, color: col, width: 1, dash, alpha: alpha * 0.7 }, { k: 'path', pts: track(-k), color: col, width: 1, dash, alpha: alpha * 0.7 }); } }
      const m = track(0); if (m.length > 1) f.prims.push({ k: 'path', pts: m, color: col, width: s.width, dash, alpha });
      if (r.time) say(env.xOfI(i0) + 8, env.yOfP(r.v[0]) - 12, BY_TIME, { font: F(10.5), color: env.axis, bg: env.bg, bgAlpha: 0.75, pad: 2 });
      grip(0, { x: env.xOfI(i0), y: env.yOfP(r.v[0]) }, 'ew-resize'); break;
    }
    case 'frvp': case 'avp': {
      if (d.kind === 'frvp' && !b) { upright(a.x, { dash: [4, 4], width: 1 }); break; }
      const last = env.bars.bars[env.bars.n - 1]; if (!last) break;
      let g0 = pts[0].g, g1 = d.kind === 'avp' ? Infinity : pts[1].g; if (g1 < g0) [g0, g1] = [g1, g0]; g1 += env.span0;      // up to the end of the last candle it was drawn on
      const S = env.coarse(Math.min(g1, last.g + 7875) - g0), i0 = lowerG(S.bars, S.n, g0), i1 = Math.min(S.n - 1, lowerG(S.bars, S.n, g1) - 1), rows = Number(optOf(d, 'rows')), end = S.bars[Math.max(0, i1)];
      const x0 = env.xOfI(Math.floor(env.iOfG(g0) + 1e-6)), x1 = d.kind === 'avp' ? env.xOfI(env.bars.n - 1) : env.xOfI(Math.floor(env.iOfG(Math.max(pts[0].g, pts[1].g)) + 1e-6)), wide = Math.max(24, x1 - x0);
      const r = i1 < i0 || !end ? null : env.memo(`${i0}|${i1}|${S.n}|${rows}|${optOf(d, 'va')}|${end.v}|${end.c}`, () => volumeProfile(S.bars, i0, i1, rows, Number(optOf(d, 'va')) / 100));
      if (r) {
        const yT = env.yOfP(r.lo + r.step * r.up.length), yB = env.yOfP(r.lo), full = wide * Number(optOf(d, 'width')) / 100, right = optOf(d, 'side') === 'right', split = !!optOf(d, 'split'), up = String(optOf(d, 'up')), dn = String(optOf(d, 'dn'));
        area([{ x: x0, y: yT }, { x: x0 + wide, y: yT }, { x: x0 + wide, y: yB }, { x: x0, y: yB }], zone, 0.05); if (r.time) say(x0 + 2, yT - 9, BY_TIME, { font: F(10.5), color: env.axis, bg: env.bg, bgAlpha: 0.75, pad: 2 });
        for (let k = 0; k < r.up.length; k++) {
          const v = r.up[k] + r.dn[k]; if (!v) continue; const y1 = env.yOfP(r.lo + (k + 1) * r.step), y0 = env.yOfP(r.lo + k * r.step), y = Math.min(y0, y1), h = Math.max(1, Math.abs(y0 - y1) - (Math.abs(y0 - y1) > 3 ? 1 : 0)), L = v / r.max * full, A = k >= r.va0 && k <= r.va1 ? 0.72 : 0.32;
          if (split) { const u = r.up[k] / r.max * full; f.prims.push({ k: 'box', x: right ? x0 + wide - u : x0, y, w: u, h, color: up, alpha: A }, { k: 'box', x: right ? x0 + wide - L : x0 + u, y, w: L - u, h, color: dn, alpha: A }); }
          else f.prims.push({ k: 'box', x: right ? x0 + wide - L : x0, y, w: L, h, color: up, alpha: A });
        }
        const at = (row: number, edge = 0.5) => env.yOfP(r.lo + (row + edge) * r.step), xe = d.extend ? W : x0 + wide, yp = at(r.poc);
        if (optOf(d, 'poc')) { line({ x: x0, y: yp }, { x: xe, y: yp }); if (sel) say(x0 + wide - 6, yp - 9, `POC ${env.price(r.lo + (r.poc + 0.5) * r.step)}`, { bg: env.bg, bgAlpha: 0.75, pad: 2, align: 'right' }); }
        if (optOf(d, 'val')) for (const [row, edge, t] of [[r.va1, 1, 'VAH'], [r.va0, 0, 'VAL']] as [number, number, string][]) { line({ x: x0, y: at(row, edge) }, { x: xe, y: at(row, edge) }, { dash: [5, 4], width: 1 }); if (sel) say(x0 + 4, at(row, edge) + (edge ? -9 : 9), `${t} ${env.price(r.lo + (row + edge) * r.step)}`, { bg: env.bg, bgAlpha: 0.75, pad: 2 }); }
        if (sel) f.body = [{ x: x0, y: yT }, { x: x0 + wide, y: yT }, { x: x0 + wide, y: yB }, { x: x0, y: yB }];
        f.areas = [{ x0: right ? x0 + wide - full : x0, y0: Math.min(yT, yB), x1: right ? x0 + wide : x0 + full, y1: Math.max(yT, yB) }];      // its bars; the candles beside them stay free for the chart
        const yg = Math.max(12, Math.min(H - 12, (yT + yB) / 2)), A: Pt = { x: x0, y: yT }, Z: Pt = { x: x0, y: yB };
        f.sides.push({ e: d.kind === 'avp' || pts[0].g <= pts[1].g ? 'x0' : 'x1', a: A, b: Z, cur: 'ew-resize' }); if (d.kind === 'frvp') f.sides.push({ e: pts[0].g <= pts[1].g ? 'x1' : 'x0', a: { x: x0 + wide, y: yT }, b: { x: x0 + wide, y: yB }, cur: 'ew-resize' });
        if (sel) f.prims.push({ k: 'path', pts: [A, Z], color: col, width: 1, dash: [3, 3], alpha: 0.7, hit: false }, { k: 'path', pts: [{ x: x0 + wide, y: yT }, { x: x0 + wide, y: yB }], color: col, width: 1, dash: [3, 3], alpha: 0.7, hit: false });
        const first = d.kind === 'avp' || pts[0].g <= pts[1].g ? 0 : 1; grip(first, { x: x0, y: yg }, 'ew-resize'); if (d.kind === 'frvp') grip(1 - first, { x: x0 + wide, y: yg }, 'ew-resize');
      } else { upright(a.x, { dash: [4, 4], width: 1 }); if (b) upright(b.x, { dash: [4, 4], width: 1 }); each(); }
      break;
    }
    // ----- measure -----
    case 'prange': case 'drange': {
      if (!b) break; const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y), price = d.kind === 'prange';
      const Y0 = price ? y0 : 0, Y1 = price ? y1 : H, tip = (q: Pt, ux: number, uy: number) => { line({ x: q.x - ux * 6 - uy * 4, y: q.y - uy * 6 - ux * 4 }, q, { dash: [], hit: false }); line({ x: q.x - ux * 6 + uy * 4, y: q.y - uy * 6 + ux * 4 }, q, { dash: [], hit: false }); };
      area([{ x: x0, y: Y0 }, { x: x1, y: Y0 }, { x: x1, y: Y1 }, { x: x0, y: Y1 }], col, 0.12); f.body = [{ x: x0, y: Y0 }, { x: x1, y: Y0 }, { x: x1, y: Y1 }, { x: x0, y: Y1 }];
      if (price) { const xm = (x0 + x1) / 2; line({ x: x0, y: a.y }, { x: x1, y: a.y }); line({ x: x0, y: b.y }, { x: x1, y: b.y }); line({ x: xm, y: a.y }, { x: xm, y: b.y }); if (y1 - y0 > 12) tip({ x: xm, y: b.y }, 0, Math.sign(b.y - a.y)); say(xm, dp >= 0 ? y0 - 13 : y1 + 13, `${sign(dp)}${two(dp)} (${sign(dp)}${two(dp / pts[0].p * 100)}%)`, { align: 'center', bg: col, color: '#fff', pad: 5 }); }
      else { const ym = Math.max(30, Math.min(H - 30, b.y)); upright(a.x); upright(b.x); line({ x: a.x, y: ym }, { x: b.x, y: ym }); if (x1 - x0 > 12) tip({ x: b.x, y: ym }, Math.sign(b.x - a.x), 0); say((x0 + x1) / 2, ym + 15, barsText(), { align: 'center', bg: col, color: '#fff', pad: 5 }); }
      const side = (e: 'x0' | 'x1' | 'y0' | 'y1', p: Pt, q: Pt) => f.sides.push({ e, a: p, b: q, cur: p.y === q.y ? 'ns-resize' : 'ew-resize' });
      if (price) { side('y0', { x: x0, y: a.y }, { x: x1, y: a.y }); side('y1', { x: x0, y: b.y }, { x: x1, y: b.y }); } side('x0', { x: a.x, y: Y0 }, { x: a.x, y: Y1 }); side('x1', { x: b.x, y: Y0 }, { x: b.x, y: Y1 });
      if (price) { const m = mid(a, b); [a, b, { x: a.x, y: b.y }, { x: b.x, y: a.y }].forEach((q, h) => grip(h, q, cornerCursor(q, m))); } else { const ym = Math.max(30, Math.min(H - 30, b.y)); grip(0, { x: a.x, y: ym }, 'ew-resize'); grip(1, { x: b.x, y: ym }, 'ew-resize'); }
      break;
    }
    // ----- shapes -----
    case 'brush': f.prims.push({ k: 'path', pts: P, smooth: true, color: col, width: s.width, dash, alpha }); grip(0, P[0], 'move', true); grip(1, P[n - 1], 'move', true); f.cur = 'move'; break;
    case 'marker': f.prims.push({ k: 'path', pts: P, smooth: true, color: col, width: 6 + s.width * 4, dash: [], alpha: s.opacity ?? 0.38 }); grip(0, P[0], 'move', true); grip(1, P[n - 1], 'move', true); f.cur = 'move'; break;
    case 'path': case 'poly': {
      const closed = d.kind === 'poly' && !!optOf(d, 'closed') && n > 2;
      if (closed) shape(P); else for (let i = 0; i + 1 < n; i++) line(P[i], P[i + 1]);
      if (d.kind === 'path' && n > 1) { const near = (i: number, step: number) => { let j = i + step; while (P[j] && Math.hypot(P[j].x - P[i].x, P[j].y - P[i].y) < 2) j += step; return P[j] ?? P[i + step]; }; if (optOf(d, 'a1')) head(near(n - 1, -1), P[n - 1]); if (optOf(d, 'a0')) head(near(0, 1), P[0]); }
      each(); break;
    }
    case 'circle': { if (b) { const R = Math.hypot(b.x - a.x, b.y - a.y); shape(ellipsePts(a, R, R, 96)); } grip(0, a, 'move', !!b); if (b) grip(1, b); break; }
    case 'ellipse': {
      if (!b) { each(); break; } const m = mid(a, b), x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y); shape(ellipsePts(m, (x1 - x0) / 2, (y1 - y0) / 2, 96));
      if (sel) f.prims.push({ k: 'path', pts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], close: true, color: col, width: 1, dash: [3, 4], alpha: 0.45, hit: false });
      if (sel) { f.sides.push({ e: 'y0', a: { x: x0, y: a.y }, b: { x: x1, y: a.y }, cur: 'ns-resize' }, { e: 'y1', a: { x: x0, y: b.y }, b: { x: x1, y: b.y }, cur: 'ns-resize' }, { e: 'x0', a: { x: a.x, y: y0 }, b: { x: a.x, y: y1 }, cur: 'ew-resize' }, { e: 'x1', a: { x: b.x, y: y0 }, b: { x: b.x, y: y1 }, cur: 'ew-resize' }); [a, b, { x: a.x, y: b.y }, { x: b.x, y: a.y }].forEach((q, h) => grip(h, q, cornerCursor(q, m))); }
      break;
    }
    case 'tri': if (c) shape([a, b, c]); else if (b) line(a, b); each(); break;
    case 'rrect': {
      if (!b) { each(); break; } if (!c) { line(a, b); each(); break; }
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L, k = (c.x - a.x) * nx + (c.y - a.y) * ny, a1 = { x: a.x + nx * k, y: a.y + ny * k }, b1 = { x: b.x + nx * k, y: b.y + ny * k };
      shape([a, b, b1, a1]); grip(0, a); grip(1, b); grip(2, mid(a1, b1)); break;
    }
    case 'arc': case 'curve': {
      if (b && !c) line(a, b); else if (c) { const q = arcPts(a, b, c); if (d.kind === 'arc' && (s.fill || sel)) { if (s.fill) area(q); f.body = q; } f.prims.push({ k: 'path', pts: q, color: col, width: s.width, dash, alpha }); }
      each(); break;
    }
    // ----- marks and words -----
    case 'upm': case 'dnm': {
      const u = d.kind === 'upm' ? 1 : -1, k = 1 + (s.width - 2) * 0.18, y = a.y + 3 * u, q = [[0, 0], [8, 9], [3.4, 9], [3.4, 20], [-3.4, 20], [-3.4, 9], [-8, 9]].map(([x, z]) => ({ x: a.x + x * k, y: y + z * k * u }));
      f.prims.push({ k: 'path', pts: q, close: true, fill: col, fillAlpha: alpha, color: col, width: 1, alpha }); f.body = box(a.x - 9 * k, Math.min(y, y + 21 * k * u), 18 * k, 21 * k); f.cur = 'move'; grip(0, a, 'move', true);
      if (d.text) say(a.x, y + (20 * k + 9) * u, d.text, { align: 'center', font: font(d, 12), color: s.textColor ?? col }); break;
    }
    case 'flag': {
      f.prims.push({ k: 'path', pts: [a, { x: a.x, y: a.y - 26 }], color: col, width: 2, alpha }, { k: 'path', pts: [{ x: a.x, y: a.y - 26 }, { x: a.x + 16, y: a.y - 26 }, { x: a.x + 12, y: a.y - 20 }, { x: a.x + 16, y: a.y - 14 }, { x: a.x, y: a.y - 14 }], close: true, fill: col, fillAlpha: alpha, color: col, width: 1, alpha });
      f.body = box(a.x - 4, a.y - 27, 22, 28); f.cur = 'move'; grip(0, a, 'move', true); if (d.text) say(a.x + 20, a.y - 20, d.text, { font: font(d, 12), color: s.textColor ?? col }); break;
    }
    case 'icon': { const px = s.textSize ?? 26, t = d.text || '⭐'; f.prims.push({ k: 'text', x: a.x, y: a.y, t, color: env.ink, font: `${px}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`, align: 'center' }); f.body = box(a.x - px * 0.62, a.y - px * 0.62, px * 1.24, px * 1.24); f.cur = 'move'; if (sel) grip(0, { x: a.x, y: a.y + px * 0.62 }, 'move', true); break; }
    case 'plabel': {
      const t = env.price(pts[0].p), ft = font(d, 12), w = env.measure(ft, t) + 16, h = (s.textSize ?? 12) + 12, x = Math.min(W - w - 2, a.x + 10), y = a.y - h - 12; bubble(x, y, w, h, a); f.prims.push({ k: 'text', x: x + w / 2, y: y + h / 2, t, color: s.textColor ?? '#fff', font: ft, align: 'center', hit: false }); grip(0, a, 'move', true); break;
    }
    case 'note': {
      const ft = font(d, 12), rows = (d.text || 'Note').split('\n'), lh = (s.textSize ?? 12) + 5, w = Math.max(...rows.map(t => env.measure(ft, t))) + 16, h = rows.length * lh + 9, x = Math.max(2, Math.min(W - w - 2, a.x - w / 2)), y = a.y + 13;
      f.prims.push({ k: 'path', pts: ellipsePts(a, 7, 7, 28), close: true, fill: col, fillAlpha: alpha, color: env.bg, width: 1.5 }); say(a.x, a.y + 0.5, 'i', { align: 'center', color: '#fff', font: F(10, 800) });
      f.prims.push({ k: 'path', pts: box(x, y, w, h), close: true, color: col, width: 1, alpha: 0.9, fill: env.bg, fillAlpha: 0.92 }); rows.forEach((t, i) => say(x + 8, y + 5 + lh * (i + 0.5), t, { font: ft, color: s.textColor ?? env.ink })); f.body = [...box(x, a.y - 8, w, h + 21)]; f.cur = 'move'; grip(0, a, 'move', true); break;
    }
    case 'callout': {
      if (!b) { grip(0, a); break; } const ft = font(d, 12), rows = (d.text || 'Text').split('\n'), lh = (s.textSize ?? 12) + 5, w = Math.max(...rows.map(t => env.measure(ft, t))) + 18, h = rows.length * lh + 10, x = b.x - w / 2, y = b.y - h / 2;
      bubble(x, y, w, h, a); rows.forEach((t, i) => say(b.x, y + 5 + lh * (i + 0.5), t, { font: ft, color: s.textColor ?? '#fff', align: 'center' })); grip(0, a); f.grips.push({ h: 1, x: b.x, y: y + h, cur: 'move', dy: -h / 2 }); break;
    }
  }
  return f;

  function box(x: number, y: number, w: number, h: number): Pt[] { return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]; }
  /** A filled speech bubble with its tail at the point. */
  function bubble(x: number, y: number, w: number, h: number, to: Pt) {
    const m = { x: x + w / 2, y: y + h / 2 }, dx = to.x - m.x, dy = to.y - m.y, side = Math.abs(dx) / w > Math.abs(dy) / h, k = Math.min(8, side ? h / 3 : w / 3), base: [Pt, Pt] = side ? [{ x: m.x, y: m.y - k }, { x: m.x, y: m.y + k }] : [{ x: Math.max(x + k, Math.min(x + w - k, to.x)) - k, y: m.y }, { x: Math.max(x + k, Math.min(x + w - k, to.x)) + k, y: m.y }];
    f.prims.push({ k: 'path', pts: [base[0], to, base[1]], close: true, fill: col, fillAlpha: alpha, hit: false }, { k: 'path', pts: box(x, y, w, h), close: true, fill: col, fillAlpha: alpha, color: col, width: 1, alpha }); f.body = box(x, y, w, h); f.cur = 'move';
  }
}
const font = (d: Drawing, px: number) => { const s = d.style; return F(s.textSize ?? px, s.bold === false ? 400 : s.bold ? 800 : 600, !!s.italic); };

/** A point of a drawing was dragged to `at` (time and price). What the other points do depends on the tool. */
export function moveGrip(d: Pick<Drawing, 'kind'>, from: Anchor[], h: number, at: Anchor): Anchor[] {
  const out = from.map(q => ({ ...q }));
  if (d.kind === 'channel' || d.kind === 'fibchan') {
    if (h < 2) { const t = from[1].g === from[0].g ? 0 : (from[2].g - from[0].g) / (from[1].g - from[0].g), off = from[2].p - (from[0].p + (from[1].p - from[0].p) * t); out[h] = at; out[2] = { g: out[0].g, p: Math.round((out[0].p + off) * 100) / 100 }; }      // the distance between the two lines stays
    else if (h === 2) out[2] = { g: from[0].g, p: at.p }; else if (h === 3) out[2] = { g: from[1].g, p: at.p };
    else { const g = (from[0].g + from[1].g) / 2; out[2] = { g, p: at.p }; }
    return out;
  }
  if (d.kind === 'regress' || d.kind === 'frvp' || d.kind === 'avp' || d.kind === 'avwap') { out[h].g = at.g; return out; }
  out[h] = at; return out;
}
/** What a finished creation keeps: no two clicks at one place in a row, whole numbers for a stroke. */
export function tidyPoints(kind: Drawing['kind'], pts: Anchor[]): Anchor[] {
  if (isFree(kind)) return pts.map(q => ({ g: Math.round(q.g * 100) / 100, p: Math.round(q.p * 100) / 100 }));
  return pts.filter((q, i) => !i || q.g !== pts[i - 1].g || q.p !== pts[i - 1].p);
}
