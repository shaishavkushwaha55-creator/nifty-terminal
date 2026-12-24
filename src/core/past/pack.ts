// Candles from files, packed small (0.59.0): one-minute candles as columns of whole numbers, each written as the way from the one before. A quarter of a year of NIFTY takes about 100 KB,
// one of NAS100 around the clock about half a MB. The same bytes lie on a device and on the live server.
//
//  - Times are minutes since 1970 (UTC), prices are whole steps of `unit` (0.05 for NIFTY, 0.01 for others). Nothing is rounded away: what does not fit a step is refused.
//  - A missing minute stays missing.

export interface Cols { n: number; /** minutes since 1970, UTC */ t: Int32Array; /** in steps */ o: Int32Array; h: Int32Array; l: Int32Array; c: Int32Array; /** traded, when the file has it */ v: Float64Array | null }
export const emptyCols = (): Cols => ({ n: 0, t: new Int32Array(0), o: new Int32Array(0), h: new Int32Array(0), l: new Int32Array(0), c: new Int32Array(0), v: null });

const MAGIC = 0x3150474d;      // "MGP1"
/** Whole numbers of any sign, small ones in few bytes. */
class Out {
  private b = new Uint8Array(1 << 14); n = 0;
  private room(k: number) { if (this.n + k > this.b.length) { const x = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); x.set(this.b.subarray(0, this.n)); this.b = x; } }
  u(x: number) { this.room(8); while (x > 127) { this.b[this.n++] = (x % 128) | 128; x = Math.floor(x / 128); } this.b[this.n++] = x; }
  s(x: number) { this.u(x < 0 ? -2 * x - 1 : 2 * x); }
  raw(x: Uint8Array) { this.room(x.length); this.b.set(x, this.n); this.n += x.length; }
  get bytes() { return this.b.subarray(0, this.n); }
}
class In {
  at = 0; constructor(private b: Uint8Array) {}
  u() { let x = 0, k = 1; for (;;) { const y = this.b[this.at++]; if (y === undefined) throw new Error('The data ends too early.'); x += (y & 127) * k; if (y < 128) return x; k *= 128; } }
  s() { const x = this.u(); return x % 2 ? -(x + 1) / 2 : x / 2; }
  part(n: number) { const x = this.b.subarray(this.at, this.at + n); if (x.length !== n) throw new Error('The data ends too early.'); this.at += n; return x; }
}

/** The columns as bytes, before they are squeezed. */
export function packCols(x: Cols): Uint8Array {
  const T = new Out(), O = new Out(), C = new Out(), H = new Out(), L = new Out(), V = new Out(); let run = 0, was = 0;
  for (let i = 0; i < x.n; i++) {
    const up = Math.max(x.o[i], x.c[i]), dn = Math.min(x.o[i], x.c[i]); if (x.h[i] < up || x.l[i] > dn) throw new Error('A candle’s highest or lowest price is wrong.');
    if (i) { const gap = x.t[i] - x.t[i - 1]; if (gap < 1) throw new Error('Minutes out of order.'); if (gap === 1) run++; else { T.u(run); T.u(gap); run = 0; } }
    O.s(x.o[i] - was); C.s(x.c[i] - x.o[i]); H.u(x.h[i] - up); L.u(dn - x.l[i]); if (x.v) V.u(Math.max(0, Math.round(x.v[i]))); was = x.c[i];
  }
  T.u(run); const A = new Out(), all = [T, O, C, H, L, ...(x.v ? [V] : [])]; A.u(MAGIC); A.u(x.n); A.s(x.n ? x.t[0] : 0); A.u(x.v ? 1 : 0); for (const s of all) A.u(s.n); for (const s of all) A.raw(s.bytes); return A.bytes.slice();
}
export function unpackCols(b: Uint8Array): Cols {
  const A = new In(b); if (A.u() !== MAGIC) throw new Error('This is not a part of a data set.'); const n = A.u(), t0 = A.s(), hasV = A.u() === 1; if (n > 5_000_000) throw new Error('This part is too large.');
  const lens = Array.from({ length: hasV ? 6 : 5 }, () => A.u()), [T, O, C, H, L, V] = lens.map(k => new In(A.part(k))), t = new Int32Array(n), o = new Int32Array(n), h = new Int32Array(n), l = new Int32Array(n), c = new Int32Array(n), v = hasV ? new Float64Array(n) : null;
  let run = n ? T.u() : 0, was = 0; for (let i = 0; i < n; i++) {
    if (!i) t[0] = t0; else if (run > 0) { t[i] = t[i - 1] + 1; run--; } else { t[i] = t[i - 1] + T.u(); run = T.u(); }
    o[i] = was + O.s(); c[i] = o[i] + C.s(); h[i] = Math.max(o[i], c[i]) + H.u(); l[i] = Math.min(o[i], c[i]) - L.u(); if (v) v[i] = V.u(); was = c[i];
  }
  return { n, t, o, h, l, c, v };
}
const through = async (b: Uint8Array, s: GenericTransformStream): Promise<Uint8Array> => new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(s as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer());
/** … squeezed for the way and for the shelf, and back. */
export const squeeze = (b: Uint8Array) => through(b, new CompressionStream('deflate-raw')), unsqueeze = (b: Uint8Array) => through(b, new DecompressionStream('deflate-raw'));
export const packed = async (x: Cols) => squeeze(packCols(x)), unpacked = async (b: Uint8Array) => unpackCols(await unsqueeze(b));

/** The rows a (included) to b (not included). */
export const sliceCols = (x: Cols, a: number, b: number): Cols => ({ n: b - a, t: x.t.slice(a, b), o: x.o.slice(a, b), h: x.h.slice(a, b), l: x.l.slice(a, b), c: x.c.slice(a, b), v: x.v ? x.v.slice(a, b) : null });
/** Two lists of the same market as one. Where both have a minute, the new one counts. */
export function mergeCols(old: Cols, add: Cols): Cols {
  if (!old.n) return add; if (!add.n) return old; const n = old.n + add.n, r: Cols = { n: 0, t: new Int32Array(n), o: new Int32Array(n), h: new Int32Array(n), l: new Int32Array(n), c: new Int32Array(n), v: old.v || add.v ? new Float64Array(n) : null }; let i = 0, j = 0, k = 0;
  const put = (x: Cols, q: number) => { r.t[k] = x.t[q]; r.o[k] = x.o[q]; r.h[k] = x.h[q]; r.l[k] = x.l[q]; r.c[k] = x.c[q]; if (r.v) r.v[k] = x.v ? x.v[q] : 0; k++; };
  while (i < old.n || j < add.n) { if (j >= add.n || (i < old.n && old.t[i] < add.t[j])) put(old, i++); else { if (i < old.n && old.t[i] === add.t[j]) i++; put(add, j++); } } return sliceCols({ ...r, n: k }, 0, k);
}
