// Trades on the chart (0.35.0), like TradingView's: the entry line of every open trade with its buttons, its target and stop as lines of
// their own, and futures orders that wait. This file only lays out, paints and finds; what a drag does is decided by the owner of the chart.
import type { ChartPalette } from './themes';

export interface ExitMark { level: number; /** "TP 24,160 · +60 pts · +₹3,900" */ text: string; short: string; up: boolean }
export interface TradeMark {
  /** The position's key, or "o" and the order's number. */
  key: string; kind: 'pos' | 'order';
  /** +1: gains when the chart rises. */
  dir: 1 | -1;
  /** The entry (the average), or the price an order waits at. */
  level: number; g0: number | null;
  title: string; short: string; /** live P&L in points and ₹ */ pnl: string; pnlShort: string; up: boolean | null;
  tp: ExitMark | null; sl: ExitMark | null;
  /** Its target and stop (and an order's price) can be changed here. */
  can: boolean; /** The server has not answered yet. */ busy?: boolean;
  /** An order without a target or stop of its own (0.37.0): an iceberg, or one order of a ladder (small: only its lots stand at the line until the pointer is there). */
  plain?: boolean; small?: boolean;
  /** Its patch is not on the chart: the entry line offers it (0.40.0). */
  bare?: boolean;
  /** Only to look at (a position at his broker, 0.57.0): it cannot be closed here. */
  fixed?: boolean;
  /** The market's price step. */
  step: number;
  /** What a target or stop at this level would be: its text, and why it cannot stand there (null: it can). */
  at(kind: 'tp' | 'sl', level: number): ExitMark & { bad: string | null };
}
export type TradeAct = 'tp' | 'sl' | 'price' | 'entry' | 'close' | 'tpx' | 'slx' | 'patch' | 'none';
export interface TradeHit { key: string; act: TradeAct; button: boolean }
interface Box { x0: number; y0: number; x1: number; y1: number }
interface Zone extends Box { key: string; act: TradeAct }
interface Line { y: number; x0: number; key: string; act: TradeAct }
export interface TradeLayout { zones: Zone[]; lines: Line[] }
/** Being dragged: a target, a stop, or the price of an order that waits (with Shift its target and stop go along). */
export interface TradeDrag { key: string; what: 'tp' | 'sl' | 'price'; level: number; all?: boolean }

const TP = '#089981', SL = '#f23645', LOCK = '#ffb020', FONT = '600 11px "JetBrains Mono", Consolas, monospace', BTN = '700 10.5px Manrope, Inter, sans-serif', GREY = '#7a8194';
interface G { pw: number; top: number; bot: number; ymin: number; ymax: number }

/** Paints all trades and says where their buttons and lines are. */
export function drawTrades(ctx: CanvasRenderingContext2D, marks: TradeMark[], G: G, C: ChartPalette, o: { /** room at the right edge (the ⊕ of the price axis) */ right: number; yOf: (p: number) => number; xOfG: (g: number) => number; sel: string | null; hover: TradeHit | null; drag: TradeDrag | null; touch: boolean; /** places that are taken: the switches of the patches */ taken?: Box[] }): TradeLayout {
  const zones: Zone[] = [], lines: Line[] = [], used: Box[] = [...(o.taken ?? [])], H = o.touch ? 26 : 20, tight = G.pw < 520, inView = (p: number) => p >= G.ymin && p <= G.ymax;
  /** Across the whole chart, so it can be taken anywhere; pale before the trade began. */
  const line = (y: number, x0: number, col: string, dash: number[], w: number) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash); for (const [a, b, al] of [[0, Math.min(x0, G.pw), 0.38], [Math.min(x0, G.pw), G.pw, 0.95]] as const) if (b > a) { ctx.globalAlpha = al; ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(b, y); ctx.stroke(); } ctx.setLineDash([]); ctx.globalAlpha = 1; };
  /** A row of parts at the right edge; it moves to the left when another label is already there. Where that leaves no room (a phone, a stop close to the entry) it stands in the next
   *  free row above or below, tied to its line (0.52.1): before, it lay on top of the entry's label. */
  const later: (() => void)[] = [];                                    // all lines first, then the labels on top of them
  const label = (...a: Parameters<typeof paint>) => { later.push(() => paint(...a)); };
  const paint = (y: number, col: string, parts: { t: string; c?: string; btn?: TradeAct; f?: string }[], key: string, whole: TradeAct, strong: boolean) => {
    const pad = 7, W = parts.map(p => { ctx.font = p.btn ? BTN : p.f ?? FONT; return ctx.measureText(p.t).width + (p.btn ? (p.t === '×' ? 14 : 16) : pad * 2); }), w = W.reduce((a, b) => a + b, 0), own = Math.max(G.top + 1, Math.min(G.bot - H - 1, y - H / 2));
    /** Where the label can stand in the row that begins at y0: as far to the right as there is room, else null. */
    const place = (y0: number): number | null => { let x = G.pw - w - o.right; for (;;) { const hit = used.find(b => y0 < b.y1 + 1 && y0 + H > b.y0 - 1 && x < b.x1 + 4 && x + w > b.x0 - 4); if (!hit) return x >= 2 || x === G.pw - w - o.right ? Math.max(2, x) : null; x = hit.x0 - w - 6; if (x < 2) return null; } };
    let y0 = own, x = place(own); if (x == null) for (const r of used.flatMap(b => [b.y1 + 2, b.y0 - H - 2]).filter(r => r >= G.top + 1 && r <= G.bot - H - 1).sort((a, b) => Math.abs(a - own) - Math.abs(b - own))) { x = place(r); if (x != null) { y0 = r; break; } }
    x ??= 2; if (y < y0 || y > y0 + H) { const at = x + 6.5, over = used.find(b => at > b.x0 && at < b.x1 && y >= b.y0 && y <= b.y1), from = over ? (y < y0 ? over.y1 : over.y0) : y; ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(at, from); ctx.lineTo(at, y < y0 ? y0 : y0 + H); ctx.stroke(); }
    used.push({ x0: x, y0, x1: x + w, y1: y0 + H }); ctx.fillStyle = C.bg; ctx.globalAlpha = 0.94; ctx.fillRect(x, y0, w, H); ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = strong ? 1.6 : 1; ctx.strokeRect(x + 0.5, y0 + 0.5, w - 1, H - 1); ctx.textBaseline = 'middle';
    zones.push({ x0: x, y0, x1: x + w, y1: y0 + H, key, act: whole }); let at = x;
    parts.forEach((p, i) => {
      const hot = !!p.btn && o.hover?.button && o.hover.key === key && o.hover.act === p.btn;
      if (p.btn) { const c = p.c ?? col; ctx.fillStyle = hot ? c : c + '2e'; ctx.fillRect(at + 1, y0 + 2, W[i] - 3, H - 4); ctx.font = BTN; ctx.fillStyle = hot ? '#fff' : p.t === '×' ? C.text : c; ctx.textAlign = 'center'; ctx.fillText(p.t, at + W[i] / 2 - 0.5, y0 + H / 2 + 0.5); ctx.textAlign = 'left'; zones.push({ x0: at, y0, x1: at + W[i], y1: y0 + H, key, act: p.btn }); }
      else { ctx.font = p.f ?? FONT; ctx.fillStyle = p.c ?? C.ink; ctx.fillText(p.t, at + pad, y0 + H / 2 + 0.5); }
      at += W[i];
    });
  };
  const exit = (m: TradeMark, kind: 'tp' | 'sl', x: ExitMark, drag: boolean, bad: string | null) => {
    if (!inView(x.level)) return; const y = Math.round(o.yOf(x.level)) + 0.5, x0 = m.g0 == null ? 0 : Math.max(0, o.xOfG(m.g0)), locked = kind === 'sl' && x.up && m.kind === 'pos', col = bad ? GREY : kind === 'tp' ? TP : locked ? LOCK : SL, on = drag || (o.hover?.key === m.key && o.hover.act === kind);
    line(y, x0, col, [5, 4], on ? 2 : 1.2); if (!drag) lines.push({ y, x0: 0, key: m.key, act: m.can ? kind : 'none' });
    label(y, col, bad ? [{ t: bad, c: C.text, f: '600 11px Manrope, Inter, sans-serif' }] : [{ t: tight ? x.short : x.text, c: x.up ? TP : SL }, ...(m.can && !drag ? [{ t: '×', btn: (kind + 'x') as TradeAct }] : [])], m.key, m.can ? kind : 'none', on);
  };
  const tags: number[] = [];
  ctx.save();
  // first the entry labels: they stand at the edge, targets and stops make room
  for (const m of marks) {
    const d = o.drag?.key === m.key ? o.drag : null, level = d?.what === 'price' ? d.level : m.level, seen = inView(level), y = seen ? Math.round(o.yOf(level)) + 0.5 : level > G.ymax ? G.top + H / 2 + 1 : G.bot - H / 2 - 1, x0 = m.g0 == null ? 0 : Math.max(0, o.xOfG(m.g0)), on = o.sel === m.key || (o.hover?.key === m.key && (o.hover.act === 'entry' || o.hover.act === 'price'));
    const order = m.kind === 'order', col = order ? '#2962ff' : C.you;
    if (m.small && !on && !d) {                                        // one of many: a thin line and its lots, no buttons
      if (!seen) continue; line(y, x0, col, [2, 5], 0.8); lines.push({ y, x0: 0, key: m.key, act: m.can ? 'price' : 'none' }); if (tags.some(t => Math.abs(t - y) < 11)) continue; tags.push(y);
      later.unshift(() => { ctx.font = BTN; const w = ctx.measureText(m.short).width + 8; ctx.globalAlpha = 0.9; ctx.fillStyle = C.bg; ctx.fillRect(G.pw - w - o.right, y - 6, w, 12); ctx.fillStyle = col; ctx.textBaseline = 'middle'; ctx.fillText(m.short, G.pw - w - o.right + 4, y + 0.5); ctx.globalAlpha = 1; }); continue;
    }
    if (seen) { line(y, x0, col, order ? [2, 3] : [], on ? 2 : 1); lines.push({ y, x0: 0, key: m.key, act: !m.can ? 'none' : order ? 'price' : 'entry' }); if (!order && m.g0 != null && x0 > 0 && x0 < G.pw) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x0, y, 2.5, 0, Math.PI * 2); ctx.fill(); } }
    label(y, col, [{ t: (seen ? '' : level > G.ymax ? '▲ ' : '▼ ') + (tight ? m.short : m.title) }, ...(m.pnl ? [{ t: (tight ? m.pnlShort : m.pnl) + (m.busy ? ' …' : ''), c: m.up == null ? C.text : m.up ? TP : SL }] : m.busy ? [{ t: '…' }] : []), ...(m.can && !m.plain && !m.tp ? [{ t: 'TP', btn: 'tp' as TradeAct, c: TP }] : []), ...(m.can && !m.plain && !m.sl ? [{ t: 'SL', btn: 'sl' as TradeAct, c: SL }] : []), ...(m.bare && !tight ? [{ t: 'Patch', btn: 'patch' as TradeAct, c: C.text }] : []), ...(m.fixed ? [] : [{ t: '×', btn: 'close' as TradeAct }])], m.key, !m.can ? 'none' : order ? 'price' : 'entry', on);
  }
  for (const m of marks) {
    const d = o.drag?.key === m.key ? o.drag : null, by = d?.what === 'price' && d.all ? d.level - m.level : 0;
    for (const kind of ['tp', 'sl'] as const) { if (d?.what === kind) { const x = m.at(kind, d.level); exit(m, kind, x, true, x.bad); } else if (m[kind]) exit(m, kind, by ? { ...m[kind]!, level: m[kind]!.level + by } : m[kind]!, !!by, null); }
  }
  for (const f of later) f(); ctx.restore(); return { zones, lines };
}
/** What is under the pointer: a button first, then a label, then a line. */
export function hitTrade(L: TradeLayout | null, p: { x: number; y: number }, touch: boolean): TradeHit | null {
  if (!L) return null; const t = touch ? 6 : 1; let best: Zone | null = null;
  for (const z of L.zones) if (p.x >= z.x0 - t && p.x <= z.x1 + t && p.y >= z.y0 - t && p.y <= z.y1 + t && (!best || z.x1 - z.x0 < best.x1 - best.x0)) best = z;
  if (best) { const whole = L.zones.some(z => z !== best && z.key === best!.key && z.x0 <= best!.x0 && z.x1 >= best!.x1 && z.y0 === best!.y0); return { key: best.key, act: best.act, button: whole || best.act === 'close' || best.act === 'tpx' || best.act === 'slx' || best.act === 'patch' }; }
  let line: Line | null = null, near = touch ? 12 : 4; for (const l of L.lines) { const d = Math.abs(l.y - p.y); if (p.x >= l.x0 - 3 && d <= near) { near = d; line = l; } }
  return line ? { key: line.key, act: line.act, button: false } : null;
}

/** One of the two switches on the patch of an open trade (0.40.0): TP and SL are only drawn until their switch is on; then a real order stands
 *  at that side and the tag says LIVE. It hangs at the left end of its line, outside the patch, where it covers nothing. */
export interface PatchSwitch { id: string; key: string; kind: 'tp' | 'sl'; /** the start of the patch and the height of its line */ x: number; y: number; live: boolean; /** the server has not answered yet */ busy: boolean; /** false: this server cannot change the target and stop of an open trade */ can: boolean; lock?: boolean }
export type SwitchBox = PatchSwitch & Box;
export function layoutSwitches(ctx: CanvasRenderingContext2D, list: PatchSwitch[], G: { pw: number; top: number; bot: number }, touch: boolean): SwitchBox[] {
  const H = touch ? 26 : 18, out: SwitchBox[] = []; ctx.save(); ctx.font = BTN;
  for (const s of list) {
    if (s.y < G.top - 4 || s.y > G.bot + 4 || s.x > G.pw + 60) continue; const w = switchWidth(ctx, s), x = Math.max(4, Math.min(G.pw - w - 4, s.x - w - 7)), y = Math.max(G.top + 1, Math.min(G.bot - H - 1, s.y - H / 2));
    out.push({ ...s, x0: x, y0: y, x1: x + w, y1: y + H });
  }
  // a small patch: its two switches stand one above the other instead of on each other; two patches at one place too
  out.sort((a, b) => a.y0 - b.y0); for (let i = 1; i < out.length; i++) for (let k = 0; k < i; k++) { const a = out[k], b = out[i]; if (b.x0 < a.x1 + 2 && b.x1 > a.x0 - 2 && b.y0 < a.y1 + 2 && b.y1 > a.y0 - 2) { b.y0 = a.y1 + 2; b.y1 = b.y0 + H; } }
  ctx.restore(); return out;
}
const word = (s: PatchSwitch) => s.kind.toUpperCase(), TAG = ' LIVE ', KNOB = 20;
const switchWidth = (ctx: CanvasRenderingContext2D, s: PatchSwitch) => 6 + ctx.measureText(word(s)).width + 5 + (s.live ? ctx.measureText(s.busy ? ' … ' : TAG).width + 5 : 0) + KNOB + 6;
export function drawSwitches(ctx: CanvasRenderingContext2D, list: SwitchBox[], C: ChartPalette, hover: string | null) {
  ctx.save(); ctx.font = BTN; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  for (const s of list) {
    const col = s.kind === 'tp' ? TP : s.lock ? LOCK : SL, w = s.x1 - s.x0, h = s.y1 - s.y0, my = s.y0 + h / 2, hot = hover === s.id + s.kind && s.can;
    ctx.globalAlpha = 1; ctx.fillStyle = C.bg; ctx.beginPath(); ctx.roundRect(s.x0, s.y0, w, h, 4); ctx.fill();
    ctx.globalAlpha = s.live || hot ? 1 : 0.75; ctx.strokeStyle = col; ctx.lineWidth = s.live ? 1.5 : 1; ctx.setLineDash(s.live ? [] : [3, 3]); ctx.beginPath(); ctx.roundRect(s.x0 + 0.5, s.y0 + 0.5, w - 1, h - 1, 4); ctx.stroke(); ctx.setLineDash([]);
    if (hot) { ctx.globalAlpha = 0.16; ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(s.x0, s.y0, w, h, 4); ctx.fill(); }
    let x = s.x0 + 6; ctx.globalAlpha = 1; ctx.fillStyle = s.live ? col : C.text; ctx.fillText(word(s), x, my + 0.5); x += ctx.measureText(word(s)).width + 5;
    if (s.live) { const t = s.busy ? ' … ' : TAG, tw = ctx.measureText(t).width; ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(x, my - 7, tw, 14, 3); ctx.fill(); ctx.fillStyle = s.lock ? '#10131a' : '#fff'; ctx.fillText(t, x, my + 0.5); x += tw + 5; }
    ctx.globalAlpha = s.can ? 1 : 0.4; ctx.fillStyle = s.live ? col : C.axis; ctx.beginPath(); ctx.roundRect(x, my - 5, KNOB, 10, 5); ctx.fill(); ctx.fillStyle = s.live ? '#fff' : C.bg; ctx.beginPath(); ctx.arc(s.live ? x + KNOB - 5 : x + 5, my, 3.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
export const hitSwitch = (list: SwitchBox[], p: { x: number; y: number }, touch: boolean): SwitchBox | null => { const t = touch ? 6 : 1; return list.find(s => p.x >= s.x0 - t && p.x <= s.x1 + t && p.y >= s.y0 - t && p.y <= s.y1 + t) ?? null; };
