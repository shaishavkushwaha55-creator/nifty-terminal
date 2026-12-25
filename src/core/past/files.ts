// Reads candles from files that somebody downloaded elsewhere (0.59.0): CSV or text, also inside a ZIP, as TradingView, HistData, MetaTrader, Kaggle and others write them. The file is read
// piece by piece, so one of several hundred MB never lies in the memory as a whole; nothing of it leaves this device here.
//
//  - Which column is which comes from its header, or from its first lines. Prices are checked: a candle whose highest price is below its open is left out and counted.
//  - The time zone is found by itself: NIFTY opens at 09:15 in India, NAS100 at 18:00 or 09:30 in New York, so the hour at which a day begins in the file gives it away.
import { offsetAt } from '../time';
import type { Cols } from './pack';
import { mergeCols, sliceCols } from './pack';

export type FileMarket = 'nifty' | 'nas100' | 'vix';
/** The zones that a file may be written in. off: minutes east of UTC on a date (its number of days since 1970). */
export interface FileZone { id: string; name: string; off(day: number): number }
const fixed = (id: string, name: string, m: number): FileZone => ({ id, name, off: () => m }), named = (id: string, name: string, zone: string, more = 0): FileZone => { const have = new Map<number, number>(); return { id, name, off: d => { let v = have.get(d); if (v === undefined) have.set(d, v = offsetAt(zone, d * 86_400_000 + 43_200_000) + more); return v; } }; };
export const FILE_ZONES: FileZone[] = [fixed('ist', 'India (IST)', 330), fixed('utc', 'UTC / GMT', 0), named('ny', 'New York', 'America/New_York'), fixed('est', 'New York without summer time (HistData)', -300), named('eet', 'MetaTrader server (New York + 7 hours)', 'America/New_York', 420), named('chi', 'Chicago', 'America/Chicago'), named('lon', 'London', 'Europe/London'), named('cet', 'Paris, Berlin', 'Europe/Berlin'), fixed('dxb', 'Dubai', 240), fixed('sgp', 'Singapore', 480), fixed('tyo', 'Tokyo', 540)];
export const zoneById = (id: string) => FILE_ZONES.find(z => z.id === id) ?? null;

/** What was found in a file. Times are still those of the file, as minutes since 1970, unless it wrote its zone beside them (`exact`). */
export interface Found {
  name: string; rows: number; /** left out: no candle can look like that */ bad: number; /** in steps of 0.01 */ cols: Cols; exact: boolean;
  /** a price had more than two decimals */ rounded: boolean; /** the order in which its dates were read */ order: Shape['order'];
}
export class FileError extends Error {}

// ---------------------------------------------------------------- the lines of a file
/** Calls `line` for each line of the bytes that come: the buffer, where it begins and where it ends. */
async function lines(src: AsyncIterable<Uint8Array>, line: (b: Uint8Array, s: number, e: number) => boolean | void, told?: (bytes: number) => void): Promise<void> {
  let rest = new Uint8Array(0), all = 0, stop = false;
  for await (const c of src) {
    let b = c; if (rest.length) { b = new Uint8Array(rest.length + c.length); b.set(rest); b.set(c, rest.length); } all += c.length; let s = 0;
    for (;;) { const e = b.indexOf(10, s); if (e < 0) break; if (line(b, s, e > s && b[e - 1] === 13 ? e - 1 : e) === false) { stop = true; break; } s = e + 1; } if (stop) return; rest = b.slice(s); told?.(all); if (rest.length > 1_000_000) throw new FileError('This is not a file with candles: its lines never end.');
  }
  if (rest.length && !stop) line(rest, 0, rest.length);
}
const text = (b: Uint8Array, s: number, e: number) => new TextDecoder().decode(b.subarray(s, e));

// ---------------------------------------------------------------- how its lines are written
export interface Shape { /** the sign between the columns */ sep: number; /** columns: date (with or without the time), time of the day (−1: in the date), open, high, low, close, volume (−1: none) */ d: number; t: number; o: number; h: number; l: number; c: number; v: number; /** order of a date: year first, day first, month first; unix: seconds or milliseconds since 1970 */ order: 'ymd' | 'dmy' | 'mdy' | 'unix'; head: boolean }
const clean = (x: string) => x.trim().replace(/^["'<]+|["'>]+$/g, '').trim().toLowerCase(), MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const isNum = (x: string) => /^[-+]?[\d,]*\.?\d+(e[-+]?\d+)?$/i.test(x), isDate = (x: string) => /^\d{4}[-./]?\d\d[-./]?\d\d(\D|$)/.test(x) || /^\d{1,2}[-./ ](\d{1,2}|[a-z]{3})[-./ ]\d{2,4}(\D|$)/i.test(x) || /^\d{10}(\d{3})?$/.test(x) || /^\d{8} \d{4,6}$/.test(x), isTime = (x: string) => /^\d{1,2}:\d\d(:\d\d)?/.test(x);
/** From the first lines of a file; null: no candles are in it. */
export function shapeOf(first: string[]): Shape | null {
  const L = first.filter(x => x.trim()); if (L.length < 3) return null;
  for (const sep of [',', ';', '\t', '|', ' ']) {
    const cut = (x: string) => x.split(sep).map(clean), h0 = L.findIndex((x, i) => i < 12 && cut(x).filter(y => /^(open|high|low|close|o|h|l|c)$/.test(y)).length >= 3 || i < 12 && /open/i.test(x) && /high/i.test(x) && /low/i.test(x) && cut(x).length >= 4), body = L.slice(h0 < 0 ? 0 : h0 + 1).map(cut).filter(x => x.length >= 5 || x.length >= 4 && h0 >= 0); if (body.length < 2) continue;
    const at = (f: (x: string) => boolean) => cut(L[h0]).findIndex(f); let s: Shape | null = null;
    if (h0 >= 0) {
      const has = (...n: string[]) => { for (const x of n) { const i = at(y => y === x); if (i >= 0) return i; } for (const x of n) { const i = at(y => y.startsWith(x + ' ') || y.startsWith(x + '_') || y.endsWith(' ' + x)); if (i >= 0) return i; } return -1; };
      let d = has('datetime', 'date time', 'date_time', 'timestamp', 'date', 'gmt time', 'local time', 'time', 'unix'), t = -1; if (d >= 0 && at(y => y === 'time') >= 0 && at(y => y === 'time') !== d) t = at(y => y === 'time'); if (d < 0) d = body[0].findIndex(isDate);
      s = { sep: sep.charCodeAt(0), d, t, o: has('open', 'o'), h: has('high', 'h'), l: has('low', 'l'), c: has('close', 'c', 'price', 'last', 'ltp', 'adj close'), v: has('volume', 'tickvol', 'vol', 'vol.', 'v'), order: 'ymd', head: true };
    } else {
      const r = body[0], d = r.findIndex(isDate); if (d < 0) continue; const t = isTime(r[d + 1] ?? '') || (/^\d{8}$/.test(r[d]) && /^\d{4}(\d\d)?$/.test(r[d + 1] ?? '')) ? d + 1 : -1, n = Math.max(d, t) + 1; if (![0, 1, 2, 3].every(k => isNum(r[n + k] ?? ''))) continue;
      s = { sep: sep.charCodeAt(0), d, t, o: n, h: n + 1, l: n + 2, c: n + 3, v: isNum(r[n + 4] ?? '') ? n + 4 : -1, order: 'ymd', head: false };
    }
    if (Math.min(s.d, s.o, s.h, s.l, s.c) < 0) continue; const D = body.map(x => x[s!.d] ?? '').filter(Boolean); const good = D.slice(0, 12).filter(isDate); if (good.length < 2 || good.length < Math.min(12, D.length) * 0.6) continue; D.splice(0, D.length, ...D.filter(isDate));
    if (/^\d{10}(\d{3})?$/.test(D[0])) s.order = 'unix'; else if (!/^\d{4}/.test(D[0])) { const p = D.map(x => x.split(/\D+/).map(Number)); s.order = p.some(x => x[0] > 12) || MONTHS.some(m => D[0].includes(m)) ? 'dmy' : p.some(x => x[1] > 12) ? 'mdy' : 'dmy'; }
    return s;
  }
  return null;
}
/** Days since 1970 of a date. */
export const dayNo = (y: number, m: number, d: number) => { y -= m <= 2 ? 1 : 0; const era = Math.floor(y / 400), yoe = y - era * 400, doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1; return era * 146_097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719_468; };

// ---------------------------------------------------------------- the candles
class Rows {
  n = 0; private cap = 1 << 16; t = new Int32Array(this.cap); o = new Int32Array(this.cap); h = new Int32Array(this.cap); l = new Int32Array(this.cap); c = new Int32Array(this.cap); v = new Float64Array(this.cap); any = false;
  add(t: number, o: number, h: number, l: number, c: number, v: number) {
    if (this.n === this.cap) { this.cap *= 2; const g = <A extends Int32Array | Float64Array>(a: A): A => { const x = new (a.constructor as new (n: number) => A)(this.cap); x.set(a as never); return x; }; this.t = g(this.t); this.o = g(this.o); this.h = g(this.h); this.l = g(this.l); this.c = g(this.c); this.v = g(this.v); }
    const i = this.n++; this.t[i] = t; this.o[i] = o; this.h[i] = h; this.l[i] = l; this.c[i] = c; this.v[i] = v; if (v > 0) this.any = true;
  }
  /** In the order of time, each minute once (the last one that was written counts). */
  cols(): Cols {
    const n = this.n; let sorted = true, same = false; for (let i = 1; i < n; i++) { if (this.t[i] < this.t[i - 1]) { sorted = false; break; } if (this.t[i] === this.t[i - 1]) same = true; }
    const all: Cols = { n, t: this.t, o: this.o, h: this.h, l: this.l, c: this.c, v: this.any ? this.v : null }; if (sorted && !same) return sliceCols(all, 0, n);
    const at = Uint32Array.from({ length: n }, (_, i) => i); if (!sorted) at.sort((a, b) => this.t[a] - this.t[b] || a - b); const keep: number[] = []; for (let i = 0; i < n; i++) if (i + 1 >= n || this.t[at[i + 1]] !== this.t[at[i]]) keep.push(at[i]);
    const pick = (a: Int32Array) => Int32Array.from(keep, i => a[i]); return { n: keep.length, t: pick(this.t), o: pick(this.o), h: pick(this.h), l: pick(this.l), c: pick(this.c), v: this.any ? Float64Array.from(keep, i => this.v[i]) : null };
  }
}
/** Reads one text file. told: how many bytes of it have been read. order: its dates are written like this, whatever the first lines seem to say. */
export async function readText(name: string, src: AsyncIterable<Uint8Array>, told?: (bytes: number) => void, order?: Shape['order']): Promise<Found | null> {
  const seen = (l: string[]) => { const s = shapeOf(l); if (s && order) s.order = order; return s; };
  const first: string[] = [], held: [Uint8Array, number, number][] = [], R = new Rows(); let S: Shape | null = null, bad = 0, rows = 0, exact = false, rounded = false, day0 = -1, dayAt = 0, none = false;
  // the fields of a line, as places in the buffer
  const F = new Int32Array(80); let nF = 0; const cut = (b: Uint8Array, s: number, e: number, sep: number) => { nF = 0; let a = s; for (let i = s; i <= e && nF < 40; i++) if (i === e || b[i] === sep) { let x = a, z = i; while (x < z && (b[x] === 32 || b[x] === 34)) x++; while (z > x && (b[z - 1] === 32 || b[z - 1] === 34)) z--; F[nF * 2] = x; F[nF * 2 + 1] = z; nF++; a = i + 1; } };
  /** A price in steps of 0.01; −1: none stands there. */
  const price = (b: Uint8Array, k: number): number => {
    if (k >= nF) return -1; let x = 0, dot = -1, any = false; for (let i = F[k * 2], e = F[k * 2 + 1]; i < e; i++) { const c = b[i]; if (c >= 48 && c <= 57) { any = true; if (dot < 0) x = x * 10 + c - 48; else { if (dot < 6) x = x * 10 + c - 48; dot++; } } else if (c === 46 && dot < 0) dot = 0; else if (c === 44) continue; else if ((c === 101 || c === 69) && any) { const v = Number(text(b, F[k * 2], e)); return Number.isFinite(v) ? Math.round(v * 100) : -1; } else return -1; }
    if (!any) return -1; const d = Math.min(6, Math.max(0, dot)); if (d === 2) return x; if (d < 2) return x * (d ? 10 : 100); const p = 10 ** (d - 2), r = Math.round(x / p); if (r * p !== x) rounded = true; return r;
  };
  const N: number[] = [0, 0, 0, 0, 0, 0, 0, 0];
  /** The minute that is written in this line, or NaN. */
  const time = (b: Uint8Array): number => {
    const s = S!; if (s.d >= nF) return NaN; let i = F[s.d * 2]; const e = F[s.d * 2 + 1];
    if (s.order === 'unix') { let x = 0; for (; i < e; i++) { const c = b[i]; if (c < 48 || c > 57) return NaN; x = x * 10 + c - 48; } exact = true; return Math.floor((e - F[s.d * 2] >= 13 ? x / 1000 : x) / 60); }
    let k = 0, x = 0, len = 0, mon = 0, off = NaN, pm = 0; const end = () => { if (len) { if (len >= 8 && k === 0) { N[0] = Math.floor(x / 10_000); N[1] = Math.floor(x / 100) % 100; N[2] = x % 100; k = 3; } else if (k === 3 && len >= 4) { const w = len > 4 ? Math.floor(x / 100) : x; N[3] = Math.floor(w / 100); N[4] = w % 100; k = 5; } else if (k < 8) N[k++] = x; } x = 0; len = 0; };
    const read = (from: number, to: number) => {
      for (let j = from; j < to; j++) {
        const c = b[j]; if (c >= 48 && c <= 57) { x = x * 10 + c - 48; len++; continue; } end(); if (k >= 5 && (c === 43 || c === 45)) { const z = text(b, j, to).match(/^([+-])(\d\d):?(\d\d)?/); if (z) { off = (z[1] === '-' ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3] ?? 0)); return; } }
        if (c >= 65) { const w = text(b, j, Math.min(to, j + 3)).toLowerCase(), q = MONTHS.indexOf(w); if (q >= 0) { mon = q + 1; j += 2; while (j + 1 < to && b[j + 1] >= 65) j++; } else if (w === 'z' || (k >= 5 && w[0] === 'z')) off = 0; else if (w[0] === 'p' && w[1] === 'm') pm = 12; else if (w[0] === 'a' && w[1] === 'm') pm = -12; else if (w.startsWith('gmt') || w.startsWith('utc')) { j += 2; if (off !== off) off = 0; } }
      } end();
    };
    read(i, e); if (mon) { if (s.order === 'ymd') { for (let q = Math.min(6, k); q > 1; q--) N[q] = N[q - 1]; N[1] = mon; k++; } else { for (let q = Math.min(6, k); q > 1; q--) N[q] = N[q - 1]; N[1] = mon; k++; } } if (k < 3) return NaN;
    if (s.t >= 0) { if (s.t >= nF) return NaN; k = 3; read(F[s.t * 2], F[s.t * 2 + 1]); if (k < 5) { if (k === 4) { N[4] = N[3] % 100; N[3] = Math.floor(N[3] / 100); } else return NaN; } } else if (k < 5) { N[3] = 0; N[4] = 0; }
    let y = N[0], m = N[1], d = N[2]; if (s.order !== 'ymd') { y = N[2]; if (s.order === 'dmy') { d = N[0]; m = N[1]; } else { m = N[0]; d = N[1]; } } if (y < 100) y += 2000; if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 1900 && y < 2200 && N[3] < 25 && N[4] < 60)) return NaN;
    let hr = N[3]; if (pm === 12 && hr < 12) hr += 12; else if (pm === -12 && hr === 12) hr = 0; const key = y * 10_000 + m * 100 + d; if (key !== day0) { day0 = key; dayAt = dayNo(y, m, d) * 1440; } const w = dayAt + hr * 60 + N[4]; if (off === off) { exact = true; return w - off; } return w;
  };
  const row = (b: Uint8Array, s: number, e: number) => {
    if (e - s < 9) return; cut(b, s, e, S!.sep); const t = time(b); if (t !== t) { if (rows || !S!.head) bad++; return; } const o = price(b, S!.o), h = price(b, S!.h), l = price(b, S!.l), c = price(b, S!.c); rows++; if (!(o > 0 && h > 0 && l > 0 && c > 0) || h < o || h < c || l > o || l > c) { bad++; return; }
    let v = 0; if (S!.v >= 0) { const x = price(b, S!.v); v = x > 0 ? x / 100 : 0; } R.add(t, o, h, l, c, v);
  };
  await lines(src, (b, s, e) => {
    if (S) { row(b, s, e); return; } if (none) return false; first.push(text(b, s, e)); held.push([b, s, e]);
    if (first.length >= 60) { S = seen(first); if (!S) { none = true; return false; } for (const [x, p, q] of held.splice(0)) row(x, p, q); } return;
  }, told);
  if (!S && !none) { S = seen(first); if (S) for (const [x, p, q] of held) row(x, p, q); } if (!S || !R.n) return null; return { name, rows, bad, cols: R.cols(), exact, rounded, order: (S as Shape).order };
}

// ---------------------------------------------------------------- files and what is packed in them
interface Blobby { size: number; slice(a?: number, b?: number): Blobby; arrayBuffer(): Promise<ArrayBuffer>; stream(): ReadableStream<Uint8Array> }
async function* pieces(s: ReadableStream<Uint8Array>): AsyncIterable<Uint8Array> { const r = s.getReader(); try { for (;;) { const x = await r.read(); if (x.done) return; yield x.value; } } finally { void r.cancel().catch(() => undefined); } }
export interface Entry { name: string; size: number; open(): AsyncIterable<Uint8Array> }
/** The files in a ZIP. */
export async function entries(z: Blobby): Promise<Entry[]> {
  const tail = new DataView(await z.slice(Math.max(0, z.size - 66_000)).arrayBuffer()); let e = tail.byteLength - 22; while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new FileError('This ZIP file cannot be read. Unpack it and choose the file inside.');
  const n = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true); if (at === 0xffffffff) throw new FileError('This ZIP file is too large to be read here. Unpack it and choose the file inside.'); const D = new DataView(await z.slice(at, at + size).arrayBuffer()), out: Entry[] = []; let p = 0;
  for (let i = 0; i < n && p + 46 <= D.byteLength && D.getUint32(p, true) === 0x02014b50; i++) {
    const how = D.getUint16(p + 10, true), packed = D.getUint32(p + 20, true), full = D.getUint32(p + 24, true), a = D.getUint16(p + 28, true), b = D.getUint16(p + 30, true), c = D.getUint16(p + 32, true), lo = D.getUint32(p + 42, true), name = new TextDecoder().decode(new Uint8Array(D.buffer, D.byteOffset + p + 46, a)); p += 46 + a + b + c; if (name.endsWith('/') || (how !== 0 && how !== 8) || /(^|\/)(\.|__MACOSX)/.test(name)) continue;
    out.push({ name: name.split('/').pop()!, size: full, open: () => (async function* () { const h = new DataView(await z.slice(lo, lo + 30).arrayBuffer()), s = lo + 30 + h.getUint16(26, true) + h.getUint16(28, true), body = z.slice(s, s + packed).stream(); yield* pieces(how ? body.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>) : body); })() });
  } return out;
}
/** Every text in the files that were chosen. */
export async function textsOf(files: (Blobby & { name: string })[]): Promise<Entry[]> {
  const out: Entry[] = []; for (const f of files) { let m: Uint8Array; try { m = new Uint8Array(await f.slice(0, 4).arrayBuffer()); } catch { throw new FileError(`${f.name} cannot be read. Is it a folder, or a file in a ZIP that is still packed? Then choose the ZIP itself, or unpack it and choose the file.`); } if (m[0] === 80 && m[1] === 75 && m[2] === 3) { if (/\.xls[xm]$/i.test(f.name)) throw new FileError(`${f.name} is an Excel file. Save it there as CSV and choose that.`); out.push(...(await entries(f)).filter(e => /\.(csv|txt|tsv|dat|prn)$/i.test(e.name) || !/\.\w{2,4}$/.test(e.name))); } else if (m[0] === 0x1f && m[1] === 0x8b) out.push({ name: f.name.replace(/\.gz$/i, ''), size: f.size * 4, open: () => pieces(f.stream().pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)) }); else out.push({ name: f.name, size: f.size, open: () => pieces(f.stream()) }); }
  return out;
}

// ---------------------------------------------------------------- what the candles are of
export const marketOf = (name: string): FileMarket | null => (/vix/i.test(name) ? 'vix' : /bank|fin.?nifty|midcp|next|sensex|it\b/i.test(name) ? null : /nifty|nsei|cnx/i.test(name) ? 'nifty' : /nas.?(daq)?.?100|nsx|ndx|us.?100|ustec|nasdaq|\bnq\b/i.test(name) ? 'nas100' : null);
/** Where NIFTY's day began on a date (days since 1970): 9:55 until 2009, 9:00 for some months of 2010, then 9:15. */
export const niftyOpen = (day: number) => (day < 14_613 ? 595 : day < 14_900 ? 540 : 555);      // 4 January 2010, 18 October 2010
const most = <K,>(m: Map<K, number>): [K, number, number] | null => { let best: [K, number] | null = null, sum = 0; for (const [k, n] of m) { sum += n; if (!best || n > best[1]) best = [k, n]; } return best ? [best[0], best[1], sum] : null; };
/** Minutes from one candle to the next: the usual step of the file. */
export function stepOf(t: Int32Array): number { const m = new Map<number, number>(); for (let i = 1, k = Math.max(1, Math.floor(t.length / 200_000)); i < t.length; i += k) { const g = t[i] - t[i - 1]; if (g > 0) m.set(g, (m.get(g) ?? 0) + 1); } return most(m)?.[0] ?? 0; }
/** The zone of the times in a file; null: it cannot be told. late: each candle carries the minute at which it ended. */
export function zoneOf(mk: FileMarket, t: Int32Array): { zone: FileZone; late: boolean } | null {
  if (mk !== 'nas100') {
    const m = new Map<number, number>(); for (let i = 0, d0 = -1; i < t.length; i++) { const d = Math.floor(t[i] / 1440); if (d === d0) continue; d0 = d; const x = t[i] - d * 1440 - niftyOpen(d); m.set(x, (m.get(x) ?? 0) + 1); }
    const b = most(m); if (!b || b[1] < b[2] * 0.6) return null; const late = b[0] === 1 || b[0] === -329, x = late ? b[0] - 1 : b[0], z = FILE_ZONES.find(z => z.off(18_000) === 330 + x && z.off(18_200) === 330 + x); return z ? { zone: z, late } : null;
  }
  // a day of NAS100 begins after a break: at 18:00 in New York, or at 9:30 when the file has only the hours of the exchange
  const W = new Map<number, number>(), S = new Map<number, number>(); for (let i = 1; i < t.length; i++) { if (t[i] - t[i - 1] < 30) continue; const mo = new Date(t[i] * 60_000).getUTCMonth(), k = ((t[i] % 1440) + 1440) % 1440, m = mo === 11 || mo < 2 ? W : mo > 4 && mo < 8 ? S : null; m?.set(k, (m.get(k) ?? 0) + 1); }
  const w = most(W), s = most(S); if (!w && !s) return null; const near = (a: number, b: number) => { const x = Math.abs(a - b) % 1440; return Math.min(x, 1440 - x) <= 5; };
  for (const [win, sum] of [[1380, 1320], [870, 810]]) for (const z of FILE_ZONES) if ((!w || near(w[0], win + z.off(18_275))) && (!s || near(s[0], sum + z.off(18_090)))) return { zone: z, late: false }; return null;      // 14 January 2020 and 13 July 2019: winter and summer
}
/** The candles in UTC. */
export function toUtc(x: Cols, z: FileZone, late = false): Cols { const t = new Int32Array(x.n); let d0 = NaN, off = 0; for (let i = 0; i < x.n; i++) { const d = Math.floor(x.t[i] / 1440); if (d !== d0) { d0 = d; off = z.off(d); } t[i] = x.t[i] - off - (late ? 1 : 0); } const r = { ...x, t }; for (let i = 1; i < x.n; i++) if (t[i] <= t[i - 1]) { const R = new Rows(); for (let k = 0; k < x.n; k++) R.add(t[k], x.o[k], x.h[k], x.l[k], x.c[k], x.v?.[k] ?? 0); return R.cols(); } return r; }
export const joined = (l: Cols[]): Cols => { const q = [...l].sort((a, b) => (a.n ? a.t[0] : 0) - (b.n ? b.t[0] : 0)); while (q.length > 1) q.push(mergeCols(q.shift()!, q.shift()!)); return q[0]; };
