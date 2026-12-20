// Runs server/Code.gs (the gatekeeper) outside Google, with small stand-ins for the Google services it uses.
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { FetchLike } from '../src/core/storage/Gateway';

export const SHEET_ID = '1Xm3kLQvrYTLe2Q2t1gkM8jOka0PpS-TAqvjOCtHD88I';

export function loadGatekeeper(startRows: string[][] = []) {
  const props = new Map<string, string>();
  const cache = new Map<string, string>();
  const grid: string[][] = startRows.map(r => [...r]);
  const clock = { t: Date.UTC(2026, 11, 20, 13, 0, 0) };
  const log: string[] = [];

  const sheet = {
    getLastRow: () => { let n = grid.length; while (n && !(grid[n - 1] || []).some(v => v !== '')) n--; return n; },
    getLastColumn: () => Math.max(0, ...grid.map(r => { let n = r.length; while (n && r[n - 1] === '') n--; return n; })),
    getRange(r: number, c: number, nr: number, nc: number) {
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (grid[r - 1 + i] || [])[c - 1 + j] ?? '')),
        setValues: (v: unknown[][]) => v.forEach((row, i) => { const g = (grid[r - 1 + i] ||= []); row.forEach((x, j) => { g[c - 1 + j] = String(x); }); }),
        setNumberFormat: (f: string) => { if (f !== '@') throw new Error('expected plain text format'); }
      };
    }
  };
  const SpreadsheetApp = { openById: (id: string) => { if (id !== SHEET_ID) throw new Error('No access to ' + id); return { getName: () => 'NIFTY_Terminal_Data', getSheets: () => [sheet] }; } };
  const toSigned = (b: number) => (b > 127 ? b - 256 : b);
  const Utilities = {
    getUuid: () => randomUUID(),
    computeDigest: (_alg: string, s: string) => Array.from(createHash('sha256').update(s, 'utf8').digest()).map(toSigned),
    base64Encode: (bytes: number[]) => Buffer.from(bytes.map(b => (b < 0 ? b + 256 : b))).toString('base64'),
    DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' }
  };
  const ContentService = {
    createTextOutput: (s: string) => ({ s, setMimeType() { return this; }, getContent() { return this.s; } }),
    MimeType: { JSON: 'JSON' }
  };
  const LockService = { getScriptLock: () => ({ waitLock() { /* one caller at a time in tests */ }, releaseLock() { /* */ } }) };
  const CacheService = { getScriptCache: () => ({ get: (k: string) => cache.get(k) ?? null, put: (k: string, v: string) => { cache.set(k, v); }, removeAll: (ks: string[]) => ks.forEach(k => cache.delete(k)) }) };
  const PropertiesService = { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => { props.set(k, v); }, deleteProperty: (k: string) => { props.delete(k); } }) };
  class FakeDate extends Date { static now() { return clock.t; } }
  const fakeConsole = { log: (s: string) => log.push(s) };

  const code = readFileSync(fileURLToPath(new URL('../server/Code.gs', import.meta.url)), 'utf8');
  const make = new Function('SpreadsheetApp', 'PropertiesService', 'CacheService', 'Utilities', 'LockService', 'ContentService', 'console', 'Date',
    code + '\nreturn { doPost: doPost, doGet: doGet, setup: setup, pieces_: pieces_ };');
  const gs = make(SpreadsheetApp, PropertiesService, CacheService, Utilities, LockService, ContentService, fakeConsole, FakeDate) as {
    doPost(e: unknown): { getContent(): string }; doGet(): { getContent(): string }; setup(): string; pieces_(j: string): string[];
  };
  const post = (o: Record<string, unknown>) => JSON.parse(gs.doPost({ postData: { contents: JSON.stringify(o) } }).getContent());
  const fetchLike: FetchLike = async (_url, init) => {
    const body = String(init.body);
    return { ok: true, status: 200, text: async () => gs.doPost({ postData: { contents: body } }).getContent() };
  };
  return { gs, post, fetchLike, props, cache, grid, clock, log };
}
