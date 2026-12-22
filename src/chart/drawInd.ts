// Draws the indicators (0.32.0): on the candles, and each oscillator in its own pane under them. The numbers come from indicators.ts.
import type { ChartFeed, FeedBar, TF } from './Chart';
import { INDS, paramsOf, pivots, styleOf, titleOf, type IndCache, type Indicator, type LineStyle, type Params } from './indicators';
import { dashFor } from './look';
import type { ChartPalette } from './themes';
import { volumeProfile } from './tools';

export interface IndEnv {
  ctx: CanvasRenderingContext2D; C: ChartPalette; feed: ChartFeed; tf: TF; B: FeedBar[]; n: number; i0: number; i1: number; bw: number;
  pw: number; ph: number; xOfI(i: number): number; yOfP(p: number): number; cache: IndCache;
  /** candles for a volume profile over this many minutes: as fine as is quick */
  coarse(minutes: number): { bars: FeedBar[]; n: number };
  memo<T>(key: string, f: () => T): T;
}
export interface LowPane { ind: Indicator; top: number; h: number; lo: number; hi: number; y(v: number): number; v(y: number): number }
type Style = Required<LineStyle>;
const f2 = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The columns of an indicator, and the row of a chart candle in them. */
function cols(E: IndEnv, ind: Indicator): { L: Float64Array[]; at(i: number): number } {
  if (!INDS[ind.kind].on1m) return { L: E.cache.get(ind, String(E.tf), E.B, E.n, E.i0), at: i => i };
  const M = E.feed.bars(1), at = (i: number) => (E.tf === 1 ? i : Math.min(M.n - 1, (E.B[i] as FeedBar & { i1?: number }).i1 ?? M.n - 1)); return { L: E.cache.get(ind, 'm', M.bars, M.n, E.i0 < E.n ? at(E.i0) : 0), at };
}
function line(E: IndEnv, f: (i: number) => number, s: Style, y: (v: number) => number = E.yOfP, daily = false) {
  if (s.off || !s.w) return; const { ctx, B } = E; ctx.save(); ctx.strokeStyle = s.c; ctx.lineWidth = s.w; ctx.lineJoin = 'round'; ctx.setLineDash(dashFor(s.l, s.w)); ctx.beginPath(); let on = false;
  for (let i = E.i0; i <= E.i1; i++) { const v = f(i); if (!Number.isFinite(v)) { on = false; continue; } if (daily && i > 0 && B[i - 1].d !== B[i].d) on = false; const x = E.xOfI(i), yy = y(v); if (on) ctx.lineTo(x, yy); else ctx.moveTo(x, yy); on = true; }
  ctx.stroke(); ctx.restore();
}
/** The area between two lines (or a line and a level). */
function between(E: IndEnv, a: (i: number) => number, b: (i: number) => number, color: string, alpha: number, y: (v: number) => number = E.yOfP) {
  const { ctx } = E; ctx.save(); ctx.fillStyle = color; ctx.globalAlpha = alpha; let from = -1;
  const flush = (to: number) => { if (from < 0 || to <= from) { from = -1; return; } ctx.beginPath(); for (let i = from; i <= to; i++) { const x = E.xOfI(i), v = y(a(i)); if (i === from) ctx.moveTo(x, v); else ctx.lineTo(x, v); } for (let i = to; i >= from; i--) ctx.lineTo(E.xOfI(i), y(b(i))); ctx.closePath(); ctx.fill(); from = -1; };
  for (let i = E.i0; i <= E.i1; i++) { if (Number.isFinite(a(i)) && Number.isFinite(b(i))) { if (from < 0) from = i; } else flush(i - 1); } flush(E.i1); ctx.restore();
}

// ---------- levels of a day ----------
/** The day, week or month before the one that day d is in, and that one itself. */
function periods(E: IndEnv, tf: 'D' | 'W' | 'M', d: number): { before: FeedBar | null; now: FeedBar | null } {
  const { bars, n } = E.memo(`per|${tf}`, () => E.feed.bars(tf)); let lo = 0, hi = n - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (bars[m].d <= d) { k = m; lo = m + 1; } else hi = m - 1; }
  return { before: k > 0 ? bars[k - 1] : null, now: k >= 0 ? bars[k] : null };
}
/** High and low of the first minutes of day d. */
function openingRange(E: IndEnv, d: number, minutes: number): { h: number; l: number } | null {
  const M = E.feed.bars(1); let lo = 0, hi = M.n; while (lo < hi) { const m = (lo + hi) >> 1; if (M.bars[m].g < d * E.feed.DAY) lo = m + 1; else hi = m; }
  let h = -Infinity, l = Infinity; for (let i = lo; i < M.n && M.bars[i].d === d && M.bars[i].m < minutes; i++) { h = Math.max(h, M.bars[i].h); l = Math.min(l, M.bars[i].l); } return h >= l ? { h, l } : null;
}
export interface Lvl { k: string; name: string; v: number }
export function levelsOfDay(E: IndEnv, ind: Indicator, p: Params, d: number): Lvl[] {
  const out: Lvl[] = [], add = (k: string, name: string, v: number | undefined) => { if (v != null && Number.isFinite(v)) out.push({ k, name, v }); };
  if (ind.kind === 'cpr') {
    const b = periods(E, p.of as 'D', d).before; if (!b) return out; const x = pivots(b), n = Number(p.rs), w = p.of === 'D' ? '' : String(p.of);
    add('p', w + 'P', x.p); add('c', w + 'TC', x.tc); add('c', w + 'BC', x.bc); for (let i = 0; i < n; i++) { add('r', `${w}R${i + 1}`, x.r[i]); add('s', `${w}S${i + 1}`, x.s[i]); } return out;
  }
  const D = periods(E, 'D', d); if (p.day) { add('day', 'PDH', D.before?.h); add('day', 'PDL', D.before?.l); } if (p.dc) add('dc', 'PDC', D.before?.c); if (p.open) add('open', 'Open', D.now?.o);
  if (p.week) { const w = periods(E, 'W', d).before; add('week', 'PWH', w?.h); add('week', 'PWL', w?.l); } if (p.month) { const m = periods(E, 'M', d).before; add('month', 'PMH', m?.h); add('month', 'PML', m?.l); }
  if (Number(p.or)) { const r = openingRange(E, d, Number(p.or)); add('or', 'ORH', r?.h); add('or', 'ORL', r?.l); }
  return out;
}
function drawLevels(E: IndEnv, ind: Indicator, p: Params) {
  const { ctx, B } = E, last = B[E.n - 1]?.d, spans: { d: number; x0: number; x1: number }[] = [];
  for (let i = E.i0; i <= E.i1; i++) { const d = B[i].d, s = spans[spans.length - 1]; if (s && s.d === d) s.x1 = E.xOfI(i) + E.bw / 2; else spans.push({ d, x0: E.xOfI(i) - E.bw / 2, x1: E.xOfI(i) + E.bw / 2 }); }
  ctx.save(); ctx.font = '600 10.5px Manrope, Inter, sans-serif'; ctx.textBaseline = 'alphabetic';
  for (const s of spans) {
    const today = s.d === last; if (!today && (!p.past || s.x1 - s.x0 < 36)) continue;                                   // days of a few pixels would only be noise
    const x0 = Math.max(0, s.x0), x1 = today ? E.pw : Math.min(E.pw, s.x1); if (x1 <= 0 || x0 >= E.pw) continue;
    const L = levelsOfDay(E, ind, p, s.d);
    if (ind.kind === 'cpr') { const c = L.filter(l => l.k === 'c'), st = styleOf(ind, 'c'); if (c.length === 2 && !st.off) { ctx.fillStyle = st.c; ctx.globalAlpha = 0.09; const a = E.yOfP(c[0].v), b = E.yOfP(c[1].v); ctx.fillRect(x0, Math.min(a, b), x1 - x0, Math.max(1, Math.abs(a - b))); ctx.globalAlpha = 1; } }
    const used: { y: number; x: number }[] = [];
    for (const l of L) {
      const st = styleOf(ind, l.k), y = E.yOfP(l.v); if (st.off || y < -20 || y > E.ph + 20) continue;
      ctx.strokeStyle = ctx.fillStyle = st.c; ctx.lineWidth = st.w; ctx.setLineDash(dashFor(st.l, st.w)); const yy = st.w % 2 === 1 ? Math.round(y) + 0.5 : y; ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x1, yy); ctx.stroke();
      if (!p.names || (!today && x1 - x0 < 110)) continue;
      const w = ctx.measureText(l.name).width; let x = x1 - 5 - w - (today ? 26 : 0); for (const u of used) if (Math.abs(u.y - y) < 12) x = Math.min(x, u.x - w - 8); if (x < x0 + 2) continue;
      used.push({ y, x }); ctx.fillText(l.name, x, y - 3);
    }
  }
  ctx.restore();
}

function drawProfile(E: IndEnv, ind: Indicator, p: Params) {
  const { ctx, B } = E; let a = E.i0, z = E.i1; while (a < z && E.xOfI(a) < 0) a++; while (z > a && E.xOfI(z) > E.pw) z--; if (z < a) return;
  const end = z + 1 < E.n ? B[z + 1].g : Infinity, S = E.coarse((Math.min(end, B[E.n - 1].g + 1) - B[a].g)), at = (g: number) => { let lo = 0, hi = S.n; while (lo < hi) { const m = (lo + hi) >> 1; if (S.bars[m].g < g) lo = m + 1; else hi = m; } return lo; };
  const i0 = at(B[a].g), i1 = Math.min(S.n, at(end)) - 1, e = S.bars[i1]; if (i1 < i0 || !e) return;
  const r = E.memo(`vp|${i0}|${i1}|${S.n}|${S.bars === B}|${p.rows}|${p.va}|${e.v}|${e.c}`, () => volumeProfile(S.bars, i0, i1, Number(p.rows), Number(p.va) / 100)); if (!r) return;
  const full = E.pw * Number(p.width) / 100, right = p.side === 'right', up = styleOf(ind, 'up'), dn = styleOf(ind, 'dn'), poc = styleOf(ind, 'poc'), val = styleOf(ind, 'val');
  ctx.save();
  for (let k = 0; k < r.up.length; k++) {
    const v = r.up[k] + r.dn[k]; if (!v) continue; const y0 = E.yOfP(r.lo + k * r.step), y1 = E.yOfP(r.lo + (k + 1) * r.step), y = Math.min(y0, y1), H = Math.abs(y0 - y1), h = Math.max(1, H - (H > 3 ? 1 : 0)), L = v / r.max * full, u = p.split ? r.up[k] / r.max * full : L;
    ctx.globalAlpha = k >= r.va0 && k <= r.va1 ? 0.42 : 0.2; if (!up.off) { ctx.fillStyle = up.c; ctx.fillRect(right ? E.pw - u : 0, y, u, h); } if (p.split && !dn.off) { ctx.fillStyle = dn.c; ctx.fillRect(right ? E.pw - L : u, y, L - u, h); }
  }
  ctx.globalAlpha = 1; const rule = (row: number, edge: number, s: Style) => { if (s.off) return; const y = Math.round(E.yOfP(r.lo + (row + edge) * r.step)) + 0.5; ctx.strokeStyle = s.c; ctx.lineWidth = s.w; ctx.setLineDash(dashFor(s.l, s.w)); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(E.pw, y); ctx.stroke(); };
  rule(r.poc, 0.5, poc); rule(r.va1, 1, val); rule(r.va0, 0, val); ctx.restore();
}

/** behind: what lies under the candles (volume profile, filled bands). */
export function drawOnPrice(E: IndEnv, list: Indicator[], behind: boolean) {
  if (E.i1 < E.i0) return;
  for (const ind of list) {
    const p = paramsOf(ind), S = (k: string) => styleOf(ind, k);
    if (ind.kind === 'vpvr') { if (behind) drawProfile(E, ind, p); continue; }
    if (ind.kind === 'levels' || ind.kind === 'cpr') { if (!behind) drawLevels(E, ind, p); continue; }
    const { L, at } = cols(E, ind), V = (c: number) => (i: number) => L[c][at(i)];
    if (ind.kind === 'bb') { if (behind) { const f = S('fill'); if (!f.off) between(E, V(1), V(2), f.c, 0.07); } else { line(E, V(0), S('mid')); line(E, V(1), S('up')); line(E, V(2), S('dn')); } }
    else if (behind) continue;
    else if (ind.kind === 'vwapb') { for (const [k, m] of [['s3', p.b3], ['s2', p.b2], ['s1', p.b1]] as [string, number][]) if (m) { line(E, i => L[0][at(i)] + m * L[1][at(i)], S(k), E.yOfP, true); line(E, i => L[0][at(i)] - m * L[1][at(i)], S(k), E.yOfP, true); } line(E, V(0), S('v'), E.yOfP, true); }
    else for (const l of INDS[ind.kind].lines) if (l.col != null) line(E, V(l.col), S(l.k));
  }
}

const levelValues = (ind: Indicator, p: Params) => (INDS[ind.kind].levels ?? []).map(k => Number(p[k]));
/** The range of a pane: its values on the screen, its level lines, and a little room. */
export function paneRange(E: IndEnv, ind: Indicator): [number, number] {
  const { L } = cols(E, ind), p = paramsOf(ind); let lo = Infinity, hi = -Infinity; const put = (v: number) => { if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } };
  for (const l of INDS[ind.kind].lines) if (l.col != null && !styleOf(ind, l.k).off) for (let i = E.i0; i <= E.i1; i++) put(L[l.col][i]); for (const v of levelValues(ind, p)) put(v); if (INDS[ind.kind].lines.some(l => l.as === 'hist') || ind.kind === 'atr') put(0);
  if (!(hi >= lo)) return INDS[ind.kind].range ?? [0, 1]; const pad = (hi - lo) * 0.08 || Math.max(0.5, Math.abs(hi) * 0.05), r = INDS[ind.kind].range; return [r ? Math.max(r[0], lo - pad) : ind.kind === 'atr' ? 0 : lo - pad, r ? Math.min(r[1], hi + pad) : hi + pad];
}
export function drawPane(E: IndEnv, P: LowPane) {
  const { ctx } = E, { ind } = P, { L } = cols(E, ind), p = paramsOf(ind), lv = levelValues(ind, p), fill = INDS[ind.kind].lines.find(l => l.k === 'fill') && styleOf(ind, 'fill');
  ctx.save(); if (lv.length) { if (fill && !fill.off) { const a = P.y(Math.max(...lv)), b = P.y(Math.min(...lv)); ctx.fillStyle = fill.c; ctx.globalAlpha = 0.08; ctx.fillRect(0, a, E.pw, b - a); ctx.globalAlpha = 1; } ctx.strokeStyle = E.C.axis; ctx.globalAlpha = 0.55; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); for (const v of lv) { const y = Math.round(P.y(v)) + 0.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(E.pw, y); ctx.stroke(); } } ctx.restore();
  if (ind.kind === 'macd') {
    const up = styleOf(ind, 'hist'), dn = styleOf(ind, 'hdn'), w = Math.max(1, Math.round(E.bw * 0.72)), H = L[2], y0 = P.y(0); ctx.save();
    if (!up.off) for (let i = E.i0; i <= E.i1; i++) { const v = H[i]; if (!Number.isFinite(v)) continue; const y = P.y(v), rising = i > 0 && Number.isFinite(H[i - 1]) ? Math.abs(v) >= Math.abs(H[i - 1]) || Math.sign(v) !== Math.sign(H[i - 1]) : true; ctx.fillStyle = v >= 0 ? up.c : dn.c; ctx.globalAlpha = rising ? 0.9 : 0.45; ctx.fillRect(Math.round(E.xOfI(i)) - Math.floor(w / 2), Math.min(y, y0), w, Math.max(1, Math.abs(y - y0))); }
    ctx.restore();
  }
  for (const l of INDS[ind.kind].lines) if (l.col != null && l.as !== 'hist') line(E, i => L[l.col!][i], styleOf(ind, l.k), P.y);
}
/** What an indicator says at candle i: for the names on the chart, the axis of its pane and the data window. */
export function valuesAt(E: IndEnv, ind: Indicator, i: number): { label: string; text: string; color: string; v: number }[] {
  if (i < 0 || i >= E.n || ind.kind === 'vpvr') return []; const p = paramsOf(ind);
  if (ind.kind === 'levels' || ind.kind === 'cpr') return levelsOfDay(E, ind, p, E.B[i].d).filter(l => !styleOf(ind, l.k).off).map(l => ({ label: l.name, text: f2(l.v), color: styleOf(ind, l.k).c, v: l.v }));
  const { L, at } = cols(E, ind), k = at(i), out: { label: string; text: string; color: string; v: number }[] = [], put = (label: string, v: number, color: string) => out.push({ label, text: Number.isFinite(v) ? f2(v) : '–', color, v });
  if (ind.kind === 'vwapb') { put('VWAP', L[0][k], styleOf(ind, 'v').c); for (const [q, m] of [['s1', p.b1], ['s2', p.b2], ['s3', p.b3]] as [string, number][]) if (m && !styleOf(ind, q).off) { put(`+${m}σ`, L[0][k] + m * L[1][k], styleOf(ind, q).c); put(`−${m}σ`, L[0][k] - m * L[1][k], styleOf(ind, q).c); } return out; }
  if (ind.kind === 'st') { const up = Number.isFinite(L[0][k]); put(up ? 'Up trend' : 'Down trend', up ? L[0][k] : L[1][k], styleOf(ind, up ? 'up' : 'dn').c); return out; }
  for (const l of INDS[ind.kind].lines) if (l.col != null && !styleOf(ind, l.k).off) put(INDS[ind.kind].lines.length === 1 ? titleOf(ind) : l.label, L[l.col][k], l.k === 'hist' && L[l.col][k] < 0 ? styleOf(ind, 'hdn').c : styleOf(ind, l.k).c);
  return out;
}
/** The value nearest to y on the candles at candle i: a double-click on an indicator's line opens its settings. */
export function lineNear(E: IndEnv, list: Indicator[], i: number, y: number, within = 6): string | null {
  let best: string | null = null, d = within; for (const ind of list) for (const v of valuesAt(E, ind, i)) { const q = Math.abs(E.yOfP(v.v) - y); if (q <= d) { d = q; best = ind.id; } } return best;
}
