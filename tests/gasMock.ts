// Runs server/Code.gs (the gatekeeper) outside Google, with small stand-ins for the Google services it uses.
import { readFileSync } from 'node:fs';
import { createHash, randomUUID, createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { FetchLike } from '../src/core/storage/Gateway';
import { offsetAt } from '../src/core/time';

export const SHEET_ID = '1Xm3kLQvrYTLe2Q2t1gkM8jOka0PpS-TAqvjOCtHD88I';

type Cell = string | number;
/** A spreadsheet tab. Like Google Sheets: a range outside the tab's size is an error; appendRow keeps a leading ' as
 *  "this is text" (and drops it); a string starting with = that is not marked as text becomes a formula (flagged here). */
export function makeSheet(name: string, grid: Cell[][], rows = 1000, cols = 26, onWrite?: (name: string) => void) {
  const dims = { rows: Math.max(rows, grid.length), cols };
  const cell = (v: unknown, textFormat: boolean): Cell => {
    if (typeof v === 'number') return textFormat ? String(v) : v;
    const s = String(v);
    if (s.startsWith("'")) return s.slice(1);
    if (s.startsWith('=') && !textFormat) return '#FORMULA ' + s;
    return s;
  };
  const sheet = {
    grid,
    getName: () => name,
    getLastRow: () => { let n = grid.length; while (n && !(grid[n - 1] || []).some(v => v !== '' && v != null)) n--; return n; },
    getLastColumn: () => Math.max(0, ...grid.map(r => { let n = (r || []).length; while (n && (r[n - 1] === '' || r[n - 1] == null)) n--; return n; })),
    getMaxRows: () => dims.rows,
    getMaxColumns: () => dims.cols,
    insertRowsAfter: (_after: number, n: number) => { dims.rows += n; },
    insertColumnsAfter: (_after: number, n: number) => { dims.cols += n; },
    deleteRows: (start: number, n: number) => { grid.splice(start - 1, n); dims.rows -= n; },
    appendRow: (vals: unknown[]) => {
      const r = sheet.getLastRow();
      if (r + 1 > dims.rows) dims.rows = r + 1;
      grid[r] = vals.map(v => cell(v, false));
    },
    getRange(r: number, c: number, nr: number, nc: number) {
      if (r < 1 || c < 1 || r + nr - 1 > dims.rows || c + nc - 1 > dims.cols) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
      let text = false;
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (grid[r - 1 + i] || [])[c - 1 + j] ?? '')),
        setValues: (v: unknown[][]) => (onWrite?.(name), v).forEach((row, i) => { const g = (grid[r - 1 + i] ||= []); row.forEach((x, j) => { g[c - 1 + j] = cell(x, text); }); }),
        setNumberFormat: (f: string) => { if (f !== '@') throw new Error('expected plain text format'); text = true; }
      };
    }
  };
  return sheet;
}
export type FakeSheet = ReturnType<typeof makeSheet>;

export function loadGatekeeper(startRows: string[][] = [], /** another version of the file, e.g. the one that is live now */ file = fileURLToPath(new URL('../server/Code.gs', import.meta.url)), /** the same chance in every run: a competition made with it has the same market each time */ seed?: number) {
  let r = seed ?? 0; const next = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r.toString(16).padStart(8, '0'); };
  const props = new Map<string, string>();
  const cache = new Map<string, string>();
  const grid: Cell[][] = startRows.map(r => [...r]);
  const sheets: FakeSheet[] = [];
  const clock = { t: Date.UTC(2026, 11, 20, 13, 0, 0) };
  const log: string[] = [];
  const stats = { propReads: 0, propWrites: 0, /** questions to the time zone database */ zones: 0, /** requests that opened the spreadsheet */ opens: 0 };
  /** What other requests do while a row is on its way to the sheet (once). */
  const hooks = { write: null as ((tab: string) => void) | null }, onWrite = (tab: string) => { const f = hooks.write; hooks.write = null; f?.(tab); };

  const ss = {
    getName: () => 'NIFTY_Terminal_Data',
    getSheets: () => [...sheets],
    getNumSheets: () => sheets.length,
    getSheetByName: (n: string) => sheets.find(s => s.getName() === n) ?? null,
    insertSheet: (n: string, i?: number) => {
      if (sheets.some(s => s.getName() === n)) throw new Error(`A sheet with the name "${n}" already exists.`);
      const sh = makeSheet(n, [], 1000, 26, onWrite);
      sheets.splice(i ?? sheets.length, 0, sh);
      return sh;
    },
    deleteSheet: (sh: FakeSheet) => { const i = sheets.indexOf(sh); if (i < 0) throw new Error('no such sheet'); if (sheets.length === 1) throw new Error("You can't remove all the sheets in a document."); sheets.splice(i, 1); }
  };
  const SpreadsheetApp = { openById: (id: string) => { if (id !== SHEET_ID) throw new Error('No access to ' + id); stats.opens++; return ss; } };
  sheets.push(makeSheet('Sheet1', grid, 1000, 26, onWrite));
  const toSigned = (b: number) => (b > 127 ? b - 256 : b);
  /** Who has the script's lock now: a second taker in the same moment is an error in the code (one request runs at a time here). */
  const lock = { held: false, /** what another request does while this one waits */ meanwhile: null as (() => void) | null };
  const Utilities = {
    sleep: (ms: number) => { clock.t += ms; const f = lock.meanwhile; lock.meanwhile = null; f?.(); },
    getUuid: () => { if (seed == null) return randomUUID(); const h = next() + next() + next() + next(); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`; },
    computeDigest: (_alg: string, s: string) => Array.from(createHash('sha256').update(s, 'utf8').digest()).map(toSigned),
    /** as Java's SimpleDateFormat writes it; the server only asks for "Z": "-0500" */
    formatDate: (d: Date, zone: string, f: string) => { if (f !== 'Z') throw new Error('this mock knows only Z'); stats.zones++; const m = offsetAt(zone, d.getTime()), a = Math.abs(m); return (m < 0 ? '-' : '+') + String(Math.floor(a / 60)).padStart(2, '0') + String(a % 60).padStart(2, '0'); },
    base64EncodeWebSafe: (s: string) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    computeHmacSha256Signature: (s: string, key: string) => Array.from(createHmac('sha256', key).update(s).digest()).map(toSigned),
    base64Encode: (bytes: number[]) => Buffer.from(bytes.map(b => (b < 0 ? b + 256 : b))).toString('base64'),
    DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' }
  };
  const ContentService = {
    createTextOutput: (s: string) => ({ s, setMimeType() { return this; }, getContent() { return this.s; } }),
    MimeType: { JSON: 'JSON' }
  };
  const LockService = { getScriptLock: () => { let mine = false; const take = () => { if (lock.held) return false; lock.held = mine = true; return true; }; return { waitLock() { if (!take()) throw new Error('Lock timeout: another process was holding the lock for too long.'); }, tryLock: take, releaseLock() { if (mine) lock.held = mine = false; } }; } };
  const CacheService = { getScriptCache: () => ({
    get: (k: string) => cache.get(k) ?? null,
    put: (k: string, v: string, ttl?: number) => { if (ttl != null && ttl > 21600) throw new Error('cache time too long'); if (Buffer.byteLength(v) > 100_000) throw new Error('cache value too large'); cache.set(k, v); },
    getAll: (ks: string[]) => { const o: Record<string, string> = {}; for (const k of ks) { const v = cache.get(k); if (v != null) o[k] = v; } return o; },
    putAll: (o: Record<string, string>, ttl?: number) => { if (ttl != null && ttl > 21600) throw new Error('cache time too long'); for (const k in o) { if (Buffer.byteLength(o[k]) > 100_000) throw new Error('cache value too large'); cache.set(k, o[k]); } },
    remove: (k: string) => { cache.delete(k); },
    removeAll: (ks: string[]) => ks.forEach(k => cache.delete(k))
  }) };
  const PropertiesService = { getScriptProperties: () => ({
    getProperty: (k: string) => { stats.propReads++; return props.get(k) ?? null; },
    getProperties: () => { stats.propReads++; return Object.fromEntries(props); },
    setProperty: (k: string, v: string) => { stats.propWrites++; if (v.length > 9 * 1024) throw new Error('property too large'); props.set(k, v); },
    setProperties: (o: Record<string, string>) => { stats.propWrites++; for (const k in o) props.set(k, o[k]); },
    deleteProperty: (k: string) => { stats.propWrites++; props.delete(k); }
  }) };
  class FakeDate extends Date { static now() { return clock.t; } }
  const fakeConsole = { log: (s: string) => log.push(s) };

  type Gs = { doPost(e: unknown): { getContent(): string }; doGet(): { getContent(): string }; setup(): string; pieces_(j: string): string[] };
  // Intl: nothing on the server may need a time zone database, Google does not promise one there (0.44.0)
  const load = (path: string): Gs => new Function('SpreadsheetApp', 'PropertiesService', 'CacheService', 'Utilities', 'LockService', 'ContentService', 'console', 'Date', 'Intl',
    readFileSync(path, 'utf8') + '\nreturn { doPost: doPost, doGet: doGet, setup: setup, pieces_: pieces_ };')(SpreadsheetApp, PropertiesService, CacheService, Utilities, LockService, ContentService, fakeConsole, FakeDate, undefined) as Gs;
  let gs = load(file);
  /** Another version of the code on the same data: what "New version" does in Google's editor. */
  const update = (path: string) => { gs = load(path); };
  const post = (o: Record<string, unknown>) => JSON.parse(gs.doPost({ postData: { contents: JSON.stringify(o) } }).getContent());
  const fetchLike: FetchLike = async (_url, init) => {
    const body = String(init.body);
    return { ok: true, status: 200, text: async () => gs.doPost({ postData: { contents: body } }).getContent() };
  };
  const sheet = (n: string) => ss.getSheetByName(n);
  return { gs, post, fetchLike, update, props, cache, grid, sheets, sheet, clock, log, stats, lock, hooks };
}
