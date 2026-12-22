// The liquidity heatmap (0.36.0): how many lots stood in the order book at each price, minute by minute. The brighter a place, the more lots
// waited there; bright lines that stay at one price are levels where many orders wait. At the right edge the book of this moment.
// The picture is made once, one point for each minute and price, and stretched over the bars: it costs a chart almost nothing.
import type { Heat } from '../core/arena/flow';

interface Bar { d: number; m: number; i0?: number; i1?: number }
interface Minute { d: number; m: number; ht?: Heat | null }
export interface HeatView {
  bars: Bar[]; minutes: Minute[]; i0: number; i1: number; /** minutes in a bar */ per: number; /** pixels of a bar */ bw: number;
  lo: number; hi: number; /** the plot: width and height */ w: number; h: number;
  x(i: number): number; y(p: number): number; /** the price at a height */ p(y: number): number; dark: boolean; /** where a price's row lies: around the price (0), or from it upwards like a footprint's cell (0.5) */ shift: number;
  /** changes with every new price: the last minute is drawn again */ tick: number;
}
/** What is under the crosshair, and the loudest number of lots on screen. */
export interface HeatShown { max: number; dark: boolean; at(x: number, y: number): { price: number; to: number; lots: number } | null }

const STEPS = [20, 30, 40, 50, 60, 75, 100, 125, 150, 200, 300, 400, 600, 800, 1200];
type Stop = [number, number, number, number, number];
// From "nothing" to "a wall": on dark paper into the light, on light paper into the dark. What nearly every price holds (up to a third of the
// scale) stays a quiet blue; only what is unusual turns warm.
const DARK: Stop[] = [[0, 24, 44, 92, 0], [0.1, 26, 52, 110, 60], [0.33, 24, 92, 150, 105], [0.5, 28, 160, 160, 150], [0.7, 246, 168, 44, 205], [1, 255, 244, 205, 245]];
const LIGHT: Stop[] = [[0, 214, 228, 248, 0], [0.1, 200, 218, 245, 80], [0.33, 150, 188, 235, 115], [0.5, 80, 170, 180, 150], [0.7, 240, 140, 30, 200], [1, 150, 36, 20, 235]];
const table = (stops: Stop[]) => { const t = new Uint8ClampedArray(256 * 4); for (let i = 0; i < 256; i++) { const v = i / 255; let k = 0; while (k < stops.length - 2 && v > stops[k + 1][0]) k++; const a = stops[k], b = stops[k + 1], f = Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0]))); for (let c = 0; c < 4; c++) t[i * 4 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * f; } return t; };
const TABLE = { dark: table(DARK), light: table(LIGHT) };
const shade = (q: number, max: number) => Math.round(Math.min(1, q / max) * 255);

export class HeatMap {
  private pic: { key: string; cv: HTMLCanvasElement; val: Float32Array; cols: number; rows: number; g: number; pLo: number; each: number; max: number } | null = null;

  /** The minutes behind the candles. null: there is nothing to show here (no data, or days instead of minutes in a bar). */
  draw(ctx: CanvasRenderingContext2D, v: HeatView): HeatShown | null {
    if (!v.per || v.i1 < v.i0) return null;
    const each = Math.max(1, Math.min(v.per, Math.floor(v.bw))), n = v.i1 - v.i0 + 1, cols = n * each, pLo = Math.floor(v.lo) - 1, pHi = Math.ceil(v.hi) + 1, g = Math.max(1, Math.ceil((pHi - pLo + 1) / Math.max(60, v.h))), rows = Math.ceil((pHi - pLo + 1) / g);
    const key = [v.i0, v.i1, v.per, each, pLo, g, rows, v.tick, v.dark, v.bars[v.i1]?.i1].join();
    if (this.pic?.key !== key) {
      const val = new Float32Array(cols * rows), cnt = new Uint16Array(cols); let any = false;
      // several prices in one row (zoomed out): the row shows its largest level, so a wall stays visible; several minutes in one column: their average
      for (let i = v.i0; i <= v.i1; i++) {
        const b = v.bars[i], a = b.i0 ?? i, z = b.i1 ?? i;
        for (let m = a; m <= z; m++) {
          const M = v.minutes[m], h = M?.ht; if (!h) continue; any = true;
          const c = (i - v.i0) * each + Math.min(each - 1, Math.floor((M.m - b.m) / v.per * each)), k = h.n || 1; cnt[c]++; let row = -1, most = 0;
          for (let j = 0; j < h.q.length; j++) { const r = Math.floor((h.lo + j - pLo) / g); if (r !== row) { if (most && row >= 0 && row < rows) val[row * cols + c] += most / k; row = r; most = 0; } if (h.q[j] > most) most = h.q[j]; }
          if (most && row >= 0 && row < rows) val[row * cols + c] += most / k;
        }
      }
      if (!any) { this.pic = null; return null; }
      for (let c = 0; c < cols; c++) if (cnt[c] > 1) for (let r = 0; r < rows; r++) val[r * cols + c] /= cnt[c];
      // The scale: two and a half times what nine of ten prices hold (measured: the market makers' quotes are up to about 30 lots, a wall is 50 and more),
      // in steps, so the colours do not change with every order.
      const some: number[] = []; for (let i = 0; i < val.length; i += Math.max(1, Math.floor(val.length / 6000))) if (val[i] > 0) some.push(val[i]); some.sort((a, b) => a - b); const top = some.length ? 2.5 * some[Math.floor((some.length - 1) * 0.9)] : 20, max = STEPS.find(s => s >= top) ?? STEPS[STEPS.length - 1];
      const cv = this.pic?.cv ?? document.createElement('canvas'); cv.width = cols; cv.height = rows; const c2 = cv.getContext('2d')!, im = c2.createImageData(cols, rows), T = v.dark ? TABLE.dark : TABLE.light, up = v.y(pHi) < v.y(pLo);
      for (let r = 0; r < rows; r++) { const yy = up ? rows - 1 - r : r; for (let c = 0; c < cols; c++) { const q = val[r * cols + c]; if (!q) continue; const s = shade(q, max) * 4, o = (yy * cols + c) * 4; im.data[o] = T[s]; im.data[o + 1] = T[s + 1]; im.data[o + 2] = T[s + 2]; im.data[o + 3] = T[s + 3]; } }
      c2.putImageData(im, 0, 0); this.pic = { key, cv, val, cols, rows, g, pLo, each, max };
    }
    const P = this.pic!, x0 = v.x(v.i0) - v.bw / 2, x1 = v.x(v.i1) + v.bw / 2, edge = (r: number) => v.y(P.pLo + r * P.g - 0.5 + v.shift), up = edge(P.rows) < edge(0);
    // on a logarithmic scale prices are not evenly spaced: the picture is laid down in slices
    const slices = Math.abs(edge(P.rows / 2) - (edge(0) + edge(P.rows)) / 2) > 0.5 ? Math.min(P.rows, 24) : 1; ctx.save(); ctx.imageSmoothingEnabled = Math.abs(edge(P.rows) - edge(0)) / P.rows < 1.5;
    for (let k = 0; k < slices; k++) { const a = Math.round(P.rows * k / slices), b = Math.round(P.rows * (k + 1) / slices), ya = edge(a), yb = edge(b); if (b > a) ctx.drawImage(P.cv, 0, up ? P.rows - b : a, P.cols, b - a, x0, Math.min(ya, yb), x1 - x0, Math.abs(yb - ya)); } ctx.restore();
    return { max: P.max, dark: v.dark, at: (x, y) => {
      const c = Math.floor((x - x0) / (x1 - x0) * P.cols), r = Math.floor((v.p(y) + 0.5 - v.shift - P.pLo) / P.g); if (c < 0 || c >= P.cols || r < 0 || r >= P.rows) return null; const lots = P.val[r * P.cols + c]; return lots > 0 ? { price: P.pLo + r * P.g, to: P.pLo + (r + 1) * P.g - 1, lots: Math.round(lots) } : null;
    } };
  }
  /** The colours and what they mean, in a small strip: "0 … 100 lots". */
  static strip(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, dark: boolean) { const g = ctx.createLinearGradient(x, 0, x + w, 0); for (const [at, r, G, b, a] of dark ? DARK : LIGHT) g.addColorStop(at, `rgba(${r},${G},${b},${a / 255})`); ctx.fillStyle = g; ctx.fillRect(x, y, w, h); }
  /** The book of this moment as bars at the right edge: bids below the price, asks above it. */
  book(ctx: CanvasRenderingContext2D, v: Pick<HeatView, 'w' | 'y' | 'shift'>, b: Heat, price: number, max: number, col: { up: string; dn: string }) {
    const wide = Math.min(90, v.w * 0.12), px = Math.abs(v.y(price) - v.y(price + 1)), h = Math.max(1, px - (px > 4 ? 1 : 0)); ctx.save();
    for (let j = 0; j < b.q.length; j++) { const q = b.q[j]; if (!q) continue; const p = b.lo + j, y = v.y(p + v.shift), w = Math.min(1, q / max) * wide; ctx.globalAlpha = 0.42; ctx.fillStyle = p <= price ? col.up : col.dn; ctx.fillRect(v.w - w, y - h / 2, w, h); }
    ctx.restore();
  }
}
