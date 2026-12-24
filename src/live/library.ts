// The library of the live server (0.59.0): market data that the Master loaded from his files, for everybody who signs in. src/live/worker.ts puts this into a Durable Object of its own; the
// tests run it as it is.
//
//  - Only the Master puts something here, shares it or takes it away. Players get what he shares, part by part, while they look at it. There is no list and no file for anybody else.
//  - A set counts only when every part that its page names has arrived whole. Until then the one before it stays.
import { PART, REV, allParts, readSet, type PastSet } from '../core/past/sets';
import type { Store } from './hall';

export interface Shelves { get(k: string): Uint8Array | null; put(k: string, v: Uint8Array): void; del(k: string): void; /** names and sizes */ list(prefix: string): { k: string; b: number }[] }
export interface Ground { now(): number; /** so many random hex digits */ hex(n: number): string; /** SHA-256 in hex */ sha(text: string): Promise<string>; store: Store; shelves: Shelves }
type Answer = { ok: true; [k: string]: unknown } | { ok: false; code: string; msg: string };
const PASS_MS = 12 * 3600_000, /** bytes of everything */ ALL_MAX = 400_000_000;
/** … and of one part. */
export const PART_MAX = 2_000_000;
const no = (code: string, msg: string): { ok: false; code: string; msg: string } => ({ ok: false, code, msg }), read = <T>(v: string | null): T | null => { try { return v ? JSON.parse(v) as T : null; } catch { return null; } };

export class Library {
  constructor(private g: Ground) {}
  /** The hall has read the ticket. */
  async enter(who: { uid?: string; admin?: boolean } | null): Promise<Answer> {
    if (!who?.uid) return no('ticket', 'The ticket is not valid any more. Try again.'); const now = this.g.now(), S = this.g.store; for (const k of S.keys('pass/')) if (!((read<{ x: number }>(S.get(k))?.x ?? 0) > now)) S.del(k);
    const pass = this.g.hex(48); S.put('pass/' + await this.g.sha(pass), JSON.stringify({ x: now + PASS_MS, m: who.admin === true })); return { ok: true, pass, master: who.admin === true };
  }
  private async known(pass: string): Promise<{ m: boolean } | null> { if (!/^[0-9a-f]{48}$/.test(pass)) return null; const w = read<{ x: number; m: boolean }>(this.g.store.get('pass/' + await this.g.sha(pass))); return w && w.x > this.g.now() ? w : null; }
  private set(id: string): PastSet | null { return readSet(read(this.g.store.get('set/' + id))); }
  private sets(master: boolean): Answer { return { ok: true, sets: this.g.store.keys('set/').map(k => this.set(k.slice(4))).filter(s => s && (master || s.shared)) }; }
  /** Parts that no page names any more, and those of a set that never became whole. */
  private sweep() { const need = new Set([...this.g.store.keys('set/').map(k => this.set(k.slice(4))), ...this.g.store.keys('new/').map(k => readSet(read(this.g.store.get(k))))].flatMap(s => (s ? allParts(s).map(p => `${s.id}/${p.r}/${p.k}`) : []))); for (const { k } of this.g.shelves.list('')) if (!need.has(k)) this.g.shelves.del(k); }
  private missing(s: PastSet) { const have = new Map(this.g.shelves.list(s.id + '/').map(x => [x.k, x.b])); return allParts(s).filter(p => have.get(`${s.id}/${p.r}/${p.k}`) !== p.b).map(p => ({ k: p.k, r: p.r })); }

  async serve(pass: string, q: { op?: unknown; [k: string]: unknown }): Promise<Answer> {
    const w = await this.known(pass); if (!w) return no('pass', 'This screen has to show its ticket again.'); const op = String(q.op ?? ''), S = this.g.store; if (op === 'list') return this.sets(w.m); if (!w.m) return no('master', 'Only the Master can change the market data that everybody uses.');
    const id = String(q.id ?? '');
    switch (op) {
      case 'begin': {
        const s = readSet(q.set); if (!s) return no('set', 'This is not a set of market data.'); const all = allParts(s); if (all.some(p => p.b > PART_MAX) || new Set(all.map(p => p.k)).size !== all.length) return no('size', 'A part of this data is too large.');
        const others = this.g.shelves.list('').filter(x => !x.k.startsWith(s.id + '/')).reduce((n, x) => n + x.b, 0); if (others + all.reduce((n, p) => n + p.b, 0) > ALL_MAX) return no('full', 'There is no room for so much data on the live server.');
        S.put('new/' + s.id, JSON.stringify(s)); this.sweep(); return { ok: true, need: this.missing(s) };
      }
      case 'done': { const s = readSet(read(S.get('new/' + id))); if (!s || s.rev !== q.rev) return no('set', 'This upload was replaced by another one. Start again.'); if (this.missing(s).length) return no('part', 'Not every part has arrived. Try again.'); S.put('set/' + id, JSON.stringify(s)); S.del('new/' + id); this.sweep(); return this.sets(true); }
      case 'share': { const s = this.set(id); if (!s) return no('set', 'This data is not on the live server.'); const { shared: _, ...rest } = s; void _; S.put('set/' + id, JSON.stringify(q.on ? { ...rest, shared: true } : rest)); return this.sets(true); }
      case 'drop': { S.del('set/' + id); S.del('new/' + id); this.sweep(); return this.sets(true); }
    }
    return no('op', 'MAARG does not know this request.');
  }
  /** One part, for whoever may see its set. */
  async part(pass: string, id: string, r: string, k: string): Promise<Uint8Array | { ok: false; code: string; msg: string }> {
    const w = await this.known(pass); if (!w) return no('pass', 'This screen has to show its ticket again.'); const s = this.set(id); if (!s || (!w.m && !s.shared) || !allParts(s).some(p => p.k === k && p.r === r)) return no('part', 'This data is not here any more. Open it again.');
    return this.g.shelves.get(`${id}/${r}/${k}`) ?? no('part', 'This data is not here any more. Open it again.');
  }
  /** … and one that arrives. Only what the announced page names is taken, in exactly its size. */
  async take(pass: string, id: string, r: string, k: string, b: Uint8Array): Promise<Answer> {
    const w = await this.known(pass); if (!w) return no('pass', 'This screen has to show its ticket again.'); if (!w.m) return no('master', 'Only the Master can change the market data that everybody uses.'); if (!PART.test(k) || !REV.test(r)) return no('part', 'This part is not part of the data.');
    const s = readSet(read(this.g.store.get('new/' + id))), p = s && allParts(s).find(x => x.k === k && x.r === r); if (!p || p.b !== b.length) return no('part', 'This part does not belong to the data that was announced.'); this.g.shelves.put(`${id}/${r}/${k}`, b); return { ok: true };
  }
}
