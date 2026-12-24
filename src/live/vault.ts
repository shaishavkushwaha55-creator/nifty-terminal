// The broker's keys (0.57.0): the only place where they lie. src/live/worker.ts puts this into a Durable Object of its own, away from the competitions; the tests run it as it is.
//
//  - Only the owner of MAARG gets in. His screen shows the ticket that Google signed for him (src/live/hall.ts checks it) and gets a pass for twelve hours.
//  - Keys and sessions are locked with AES-256. The key to that lock is not kept here: it lies in his own Google Drive, his screens send it along, and it is forgotten after
//    every answer. So what lies on Cloudflare cannot be read without his Drive, and what lies in his Drive opens nothing without this server.
//  - A login at the broker happens on the broker's own page. What comes back from there is exchanged for a session only when his own screen asks for it.
//  - Nothing here can place, change or cancel an order: src/live/brokers.ts has only questions.
import { SERVERS, type Call, type Keys, type Session } from './brokers';
import type { Store } from './hall';

export interface Ground {
  now(): number; /** so many random hex digits */ hex(n: number): string; store: Store; /** SHA-256 in hex */ sha(text: string): Promise<string>;
  /** Locks a text with a key; the name is locked in with it, so that one box cannot be put in the place of another. */ seal(key: string, name: string, text: string): Promise<string>;
  /** null: another key, or a box that was changed. */ unseal(key: string, name: string, box: string): Promise<string | null>;
  /** One question to a broker. */ call(c: Call): Promise<{ status: number; text: string }>;
}
/** What his screens may know about a broker. */
export interface Shown {
  id: string; /** his keys are here since then */ at?: number; /** how the public one of them begins */ hint?: string; /** they cannot be opened with the key of this screen: they have to be typed in again */ locked?: true;
  /** he is logged in until then, and as whom */ until?: number; user?: string; name?: string; /** a login came back from the broker and waits to be finished */ back?: true;
}
type Answer = { ok: true; [k: string]: unknown } | { ok: false; code: string; msg: string };
/* eslint-disable @typescript-eslint/no-explicit-any */
const PASS_MS = 12 * 3600_000, STATE_MS = 15 * 60_000, WAIT_MS = 5 * 60_000, WIRE_MS = 30_000;
const no = (code: string, msg: string): Answer => ({ ok: false, code, msg }), read = <T>(v: string | null): T | null => { try { return v ? JSON.parse(v) as T : null; } catch { return null; } };
export const LOCK = /^[A-Za-z0-9_-]{43}$/;
/** The broker's own words for what went wrong, short enough for a screen. */
export function wordsOf(text: string): string { const a = read<any>(text), m = a?.message ?? a?.errors?.[0]?.message; return typeof m === 'string' ? m.replace(/\s+/g, ' ').slice(0, 200) : ''; }

export class Vault {
  /** One-time doors to a stream: they live in memory only, for half a minute. */
  private wires = new Map<string, { b: string; k: Keys; s: Session; x: number }>();
  constructor(private g: Ground) {}

  // ---------------------------------------------------------------- who may ask
  /** The hall has read the ticket: only the owner gets a pass. */
  async enter(who: { uid?: string; admin?: boolean } | null): Promise<Answer> {
    if (!who?.uid) return no('ticket', 'The ticket is not valid any more. Try again.'); if (who.admin !== true) return no('owner', 'Only the owner of MAARG can connect a broker.');
    this.sweep(); const pass = this.g.hex(48), x = this.g.now() + PASS_MS; this.g.store.put('pass/' + await this.g.sha(pass), String(x)); return { ok: true, pass, until: x };
  }
  private async known(pass: string): Promise<boolean> { if (!/^[0-9a-f]{48}$/.test(pass)) return false; const at = 'pass/' + await this.g.sha(pass), x = Number(this.g.store.get(at)); if (x > this.g.now()) return true; if (x) this.g.store.del(at); return false; }
  private sweep() { const now = this.g.now(), S = this.g.store; for (const k of S.keys('pass/')) if (!(Number(S.get(k)) > now)) S.del(k); for (const k of [...S.keys('state/'), ...S.keys('wait/')]) if (!((read<{ x: number }>(S.get(k))?.x ?? 0) > now)) S.del(k); for (const [k, w] of this.wires) if (w.x < now) this.wires.delete(k); }

  // ---------------------------------------------------------------- what lies here
  private async open<T>(key: string, name: string): Promise<T | null> { const v = read<{ c: string }>(this.g.store.get(name)); if (!v || !LOCK.test(key)) return null; return read<T>(await this.g.unseal(key, name, v.c)); }
  private async keep(key: string, name: string, what: unknown, plain: Record<string, unknown>) { this.g.store.put(name, JSON.stringify({ ...plain, c: await this.g.seal(key, name, JSON.stringify(what)) })); }
  private async shown(b: string, key: string): Promise<Shown> {
    const now = this.g.now(), k = read<{ at: number; hint?: string }>(this.g.store.get('keys/' + b)); if (!k) return { id: b }; const own = await this.open<Keys>(key, 'keys/' + b), out: Shown = { id: b, at: k.at, ...(k.hint ? { hint: k.hint } : {}), ...(own ? {} : { locked: true as const }) };
    const s = read<{ x: number; u: string; n: string }>(this.g.store.get('sess/' + b)); if (own && s && s.x > now) { out.until = s.x; if (s.u) out.user = s.u; if (s.n) out.name = s.n; }
    if (own && (read<{ x: number }>(this.g.store.get('wait/' + b))?.x ?? 0) > now) out.back = true; return out;
  }
  private async all(key: string): Promise<Answer> { return { ok: true, brokers: await Promise.all(Object.keys(SERVERS).map(b => this.shown(b, key))) }; }
  /** Keys and session of a broker, for one question. */
  private async session(b: string, key: string): Promise<{ k: Keys; s: Session } | null> { const s = await this.open<Session>(key, 'sess/' + b), k = s && s.x > this.g.now() ? await this.open<Keys>(key, 'keys/' + b) : null; return s && k ? { k, s } : null; }

  // ---------------------------------------------------------------- his screens
  async serve(pass: string, key: string, q: any): Promise<Answer> {
    if (!(await this.known(pass))) return no('pass', 'This screen has to show its ticket again.'); const op = String(q?.op ?? ''); if (!LOCK.test(key)) return no('key', 'The key from Google Drive is missing.'); if (op === 'look') return this.all(key);
    const b = String(q?.b ?? ''), S = SERVERS[b]; if (!S || !Object.hasOwn(SERVERS, b)) return no('broker', 'MAARG does not know this broker.'); const now = this.g.now(), store = this.g.store;
    if (op === 'knock') { try { const a = await this.g.call(S.knock), w = read<{ status?: unknown }>(a.text); return { ok: true, here: w?.status === 'error' || w?.status === 'success', status: a.status }; } catch { return { ok: true, here: false, status: 0 }; } }      // both brokers answer in words, also when they say no; a wall in front of them does not
    if (op === 'keys') {
      const f: Keys = {}; for (const [n, r] of Object.entries(S.fields)) { const v = String(q.f?.[n] ?? '').trim(); if (!r.test(v)) return no('field', n); f[n] = v; }
      const once = S.lasting ? S.lasting(f, now) : null; if (S.lasting && !once) return no('ended', 'This token has expired, or it is not a token of this broker.');
      await this.end(b, key); await this.keep(key, 'keys/' + b, f, { at: now, ...(S.shown ? { hint: f[S.shown].slice(0, 4) } : {}) }); if (once) await this.keep(key, 'sess/' + b, once, { x: once.x, u: once.u, n: once.n }); return this.all(key);
    }
    if (op === 'forget') { await this.end(b, key); store.del('keys/' + b); return this.all(key); }
    if (op === 'logout') { await this.end(b, key); return this.all(key); }
    const own = await this.open<Keys>(key, 'keys/' + b); if (!own) return store.get('keys/' + b) ? no('locked', 'The keys here cannot be opened any more. Type them in again.') : no('none', 'There are no keys of this broker yet.');
    if (op === 'login') {
      if (!S.login) return no('login', 'This broker needs no login here.'); this.sweep(); const state = this.g.hex(32);
      store.put('state/' + await this.g.sha(state), JSON.stringify({ b, x: now + STATE_MS, site: String(q.site ?? '').slice(0, 200) })); return { ok: true, url: S.login.page(own, state, String(q.back ?? '')) };
    }
    if (op === 'finish') {
      const w = read<{ code: string; x: number }>(store.get('wait/' + b)); if (!S.login || !w || w.x < now) return { ok: true, waiting: true }; store.del('wait/' + b);      // a code is good for one try
      let a: { status: number; text: string }; try { a = await this.g.call(await S.login.trade(own, w.code, String(q.back ?? ''), t => this.g.sha(t))); } catch { return no('offline', 'The broker did not answer. Log in once more.'); }
      const s = a.status === 200 ? S.login.opened(read(a.text), now) : null; if (!s) { const w = wordsOf(a.text); return no('refused', S.login.plain?.(w) ?? (w || `The broker refused the login (${a.status}).`)); }
      await this.keep(key, 'sess/' + b, s, { x: s.x, u: s.u, n: s.n }); return this.all(key);
    }
    if (op === 'over') { store.del('sess/' + b); return this.all(key); }      // the broker said so: somebody logged in with the same keys elsewhere, or it ended early
    const ses = await this.session(b, key); if (!ses) return no('login', 'Log in to your broker first.');
    if (op === 'wire') { for (const [k, x] of this.wires) if (x.x < now) this.wires.delete(k); const code = this.g.hex(48); this.wires.set(code, { b, ...ses, x: now + WIRE_MS }); return { ok: true, code }; }
    return no('op', 'MAARG does not know this request.');
  }
  /** For the worker around it, which carries his questions to the broker: keys and session. This never goes to a screen. */
  async give(pass: string, key: string, b: string): Promise<{ ok: true; k: Keys; s: Session } | Extract<Answer, { ok: false }>> {
    const bad = (code: string, msg: string) => ({ ok: false as const, code, msg }); if (!(await this.known(pass))) return bad('pass', 'This screen has to show its ticket again.'); if (!Object.hasOwn(SERVERS, b)) return bad('broker', 'MAARG does not know this broker.');
    const x = await this.session(b, key); return x ? { ok: true, ...x } : bad('login', 'Log in to your broker first.');
  }
  /** Ends a session, there and here. */
  private async end(b: string, key: string) {
    const x = await this.session(b, key), leave = SERVERS[b].login?.leave; if (x && leave) await this.g.call(leave(x.k, x.s)).catch(() => undefined); this.g.store.del('sess/' + b); this.g.store.del('wait/' + b); for (const [k, w] of this.wires) if (w.b === b) this.wires.delete(k);
  }
  /** The door to a stream opens once. */
  take(code: string): { b: string; k: Keys; s: Session } | null { const w = this.wires.get(code); this.wires.delete(code); return w && w.x > this.g.now() ? { b: w.b, k: w.k, s: w.s } : null; }

  // ---------------------------------------------------------------- back from the broker's login page
  /** Whoever comes back must bring the word that a screen of the owner took along. What he brings from the broker waits here until that screen asks. */
  async back(b: string, q: Record<string, string>): Promise<{ ok: boolean; site: string }> {
    const S = Object.hasOwn(SERVERS, b) ? SERVERS[b] : null, at = 'state/' + await this.g.sha(String(q.state ?? '')), st = read<{ b: string; x: number; site: string }>(this.g.store.get(at)); this.g.store.del(at); if (!S?.login || !st || st.b !== b || st.x < this.g.now()) return { ok: false, site: '' };
    const code = String(q[S.login.code] ?? ''); if (!/^[\w.-]{6,400}$/.test(code)) return { ok: false, site: st.site }; this.g.store.put('wait/' + b, JSON.stringify({ code, x: this.g.now() + WAIT_MS })); return { ok: true, site: st.site };
  }
}
