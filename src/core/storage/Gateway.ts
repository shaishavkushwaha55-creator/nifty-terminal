// The terminal website talks to the user's gatekeeper (Google Apps Script, server/Code.gs).
// The gatekeeper runs inside the user's own Google account, checks the user ID and password,
// and reads or writes the spreadsheet NIFTY_Terminal_Data in Google Drive.
// This device keeps its sign-in (a random device pass), for a moment what has not reached Drive yet (Outbox.ts), and since 0.66.0 what the first screen needs (Device.ts).
import type { Envelope } from './Store';
import type { RemoteStore } from './SyncStore';
import { GATEWAY_URL } from './gatewayConfig';
import type { LiveLink } from '../live/LiveLink';
import type { Hello } from '../arena/ArenaFeed';

export class GatewayError extends Error {
  constructor(readonly code: string, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}

export type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/** Goes on when the page is closed. Browsers allow this up to 64 KB, counted in bytes: a ₹ or a Hindi letter is three (0.33.0; before, a long text with many of them was never sent). */
const small = (payload: string) => payload.length < 60_000 && new TextEncoder().encode(payload).length < 60_000;
const time = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export function gateMessage(j: Record<string, unknown>): string {
  switch (j.code) {
    case 'wrong': return `Wrong user ID, password or code. ${j.left} ${j.left === 1 ? 'try' : 'tries'} left before sign-in is locked for 15 minutes.`;
    case 'locked': return `Too many wrong tries. Try again after ${time(Number(j.until))}.`;
    case 'bad_invite': return `That code is not valid, has expired or is used up. ${j.left} ${j.left === 1 ? 'try' : 'tries'} left before sign-up is locked for 15 minutes.`;
    case 'id_taken': return 'That user ID is taken. Choose another one.';
    case 'bad_name': return 'Display name: 2 to 24 characters, not starting with = + - @ or an apostrophe.';
    case 'name_taken': return 'Someone already uses that display name. Choose another one.';
    case 'disabled': return 'This account is disabled. Ask the organizer.';
    case 'full': return 'This terminal has no room for more players. Ask the organizer.';
    case 'forbidden': return 'Only the organizer can do that.';
    case 'bad_url': return 'Enter the whole address of the live server, for example https://maarg-live.name.workers.dev';
    case 'not_owner_target': return "The organizer's own account cannot be changed from here.";
    case 'not_found': return 'That user or code no longer exists.';
    case 'too_many_invites': return 'There are 50 invite codes already. Remove some first.';
    case 'order': return String(j.message || 'The order was not placed.');
    case 'mp_closed': return 'The Multiplayer market is closed. Orders can be placed from 09:15 (IST, Monday to Friday).';
    case 'mp_off': return 'No Multiplayer market is running.';
    case 'mp_running': return 'A Multiplayer market is already running. Stop it first, or replace it.';
    case 'bad_date': return 'Choose a first day that is today (before 15:30) or later.';
    case 'bad_price': return 'Choose a start price between 1,000 and 2,00,000.';
    case 'too_many_docs': return 'You have 3,000 saved items (each drawing counts one). Delete some drawings first.';
    case 'no_setup_code': return 'There is no valid setup code. In your Apps Script editor run "setup" again and use the new code within 30 minutes.';
    case 'bad_id': return 'User ID must be 3 to 32 characters: letters, numbers, dot, dash or underscore.';
    case 'bad_new_id': return 'User ID: exactly 4 letters and then 4 numbers, for example ABCD1234.';
    case 'bad_email': return 'Enter a complete email address, for example name@example.com.';
    case 'email_taken': return 'Another account already uses this email address.';
    case 'invite_needed': return 'New accounts need a code: an invite code, or the code of the competition. Ask the organizer for one.';
    case 'too_many_today': return 'Too many new accounts today. Try again tomorrow, or ask the organizer for an invite code.';
    case 'bad_password': return 'Password must be at least 8 characters.';
    case 'not_ready': return 'This gatekeeper has no sign-in yet. Use first-time setup.';
    case 'signed_out': return 'This device was signed out. Please sign in again.';
    case 'not_holder': return 'Another device is running the market.';
    case 'too_large': return `${j.path} is too large to save.`;
    case 'server_error': return 'The gatekeeper had a problem: ' + (j.message || 'unknown error');
    default: return 'The gatekeeper refused the request (' + (j.code || 'error') + ').';
  }
}

/** One gatekeeper link (+ this device's pass once signed in). */
export class Gateway {
  constructor(readonly url: string, public token: string | null = null,
              private fetchFn: FetchLike = (u, i) => fetch(u, i)) {}
  /** The line to the live server, when the gatekeeper knows one, and the competitions as Google told them last (0.49.0, ArenaFeed.ts: askArena). */
  live: LiveLink | null = null; cups: Hello[] = []; onLive: ((l: LiveLink) => void) | null = null;

  /** limit: give up after so many ms (0.47.1). Now and then Google keeps a request for five or six minutes; whoever asked waited just as long, with a screen that stood still. */
  async call<T = Record<string, unknown>>(op: string, body: Record<string, unknown> = {}, limit = 60_000): Promise<T> {
    const payload = JSON.stringify({ op, ...(this.token ? { token: this.token } : {}), ...body }), off = new AbortController();
    let res: Awaited<ReturnType<FetchLike>>, text: string, timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, no) => { timer = setTimeout(() => { no(new GatewayError('slow', `Google did not answer within ${Math.round(limit / 1000)} seconds.`)); off.abort(); }, limit); }), orLate = <X,>(p: Promise<X>) => Promise.race([p, late]);
    try {
      // A plain-text POST is a "simple" request, so browsers do not need a pre-check the gatekeeper cannot answer.
      try { res = await orLate(this.fetchFn(this.url, { method: 'POST', body: payload, redirect: 'follow', keepalive: small(payload), signal: off.signal })); }
      catch (e) { throw e instanceof GatewayError ? e : new GatewayError('offline', 'Cannot reach your gatekeeper. Check the internet connection.'); }
      if (!res.ok) throw new GatewayError('http', `The gatekeeper answered with error ${res.status}.`);
      try { text = await orLate(res.text()); } catch (e) { throw e instanceof GatewayError ? e : new GatewayError('offline', 'The connection broke while your gatekeeper answered.'); }
    } finally { clearTimeout(timer); }
    let j: Record<string, unknown>;
    try { j = JSON.parse(text); }
    catch { throw new GatewayError('bad_answer', 'This link did not answer like the terminal gatekeeper. Check that it is the Web app link (ending in /exec) and that "Who has access" is set to Anyone.'); }
    if (!j || j.ok !== true) throw new GatewayError(String(j && j.code || 'error'), gateMessage(j || {}), j || {});
    return j as T;
  }
}

/** Google Drive through the gatekeeper. Same rows the terminal always used, so no data has to move. */
export class GatewayStore implements RemoteStore {
  readonly kind = 'drive' as const;
  private docs = new Map<string, Envelope>();
  private queue: Promise<unknown> = Promise.resolve();
  constructor(readonly gate: Gateway, readonly device: string) {}

  /** Every document that Google has now, without putting it in place (0.66.0). limit: ms. */
  async fetchAll(limit?: number): Promise<Map<string, Envelope>> {
    const r = await this.gate.call<{ docs: { path: string; json: string }[] }>('load', {}, limit), out = new Map<string, Envelope>();
    for (const d of r.docs || []) { try { out.set(d.path, JSON.parse(d.json) as Envelope); } catch { /* a damaged row is skipped */ } } return out;
  }
  async load() { this.take(await this.fetchAll()); }
  /** This is what Google has. */
  take(docs: Map<string, Envelope>) { this.docs = docs; this.early = null; this.onAll?.(docs); }

  // ----- the first screen comes from this device (0.66.0) -----
  /** Until Google has answered, what this device kept answers: only for what is in there; whoever asks for anything else waits. */
  private early: { held: (path: string) => boolean; full: Promise<void> } | null = null;
  begin(kept: Map<string, Envelope>, held: (path: string) => boolean, full: Promise<void>) { this.docs = kept; this.early = { held, full }; }
  /** What Google has, as far as this device knows: told whenever something is new there. onAll: all of it. */
  onHas: ((list: { path: string; env: Envelope | null }[]) => Promise<void> | void) | null = null; onAll: ((docs: Map<string, Envelope>) => void) | null = null;
  names() { return [...this.docs.keys()]; }
  peek(path: string) { return this.docs.get(path) ?? null; }

  async get<T>(path: string) { if (this.early && !this.early.held(path)) await this.early.full; return (this.docs.get(path) as Envelope<T> | undefined) ?? null; }
  async list(prefix: string) { if (this.early && !this.early.held(prefix)) await this.early.full; return [...this.docs.keys()].filter(k => k.startsWith(prefix)).sort(); }
  async put<T>(path: string, env: Envelope<T>) {
    this.docs.set(path, env as Envelope);
    const doc = { path, savedAt: env.savedAt, json: JSON.stringify(env) };
    await this.serial(() => this.gate.call('put', { docs: [doc], device: this.device })); await this.onHas?.([{ path, env: env as Envelope }]);
  }
  async remove(path: string) {
    this.docs.delete(path);
    await this.serial(() => this.gate.call('remove', { path })); await this.onHas?.([{ path, env: null }]);
  }
  /** Many documents in one request (0.33.0). */
  async putMany(list: { path: string; env: Envelope }[]) {
    for (const x of list) this.docs.set(x.path, x.env);
    const docs = list.map(x => ({ path: x.path, savedAt: x.env.savedAt, json: JSON.stringify(x.env) }));
    await this.serial(() => this.gate.call('put', { docs, device: this.device })); await this.onHas?.(list);      // before the outbox forgets it: one of the two always has the newest (0.66.0)
  }
  /** The gatekeeper removes many in one request since version 4; before, each one is a request. */
  many = false;
  async removeMany(paths: string[]) {
    for (const p of paths) this.docs.delete(p);
    if (this.many) await this.serial(() => this.gate.call('remove', { path: paths[0], paths }));
    else for (const path of paths) await this.serial(() => this.gate.call('remove', { path }));
    await this.onHas?.(paths.map(path => ({ path, env: null })));
  }
  forget(path: string) { this.docs.delete(path); }
  /** Live sync: the copy this device knows (as the gatekeeper stores it), and taking a newer one. */
  jsonOf(path: string): string | null { const e = this.docs.get(path); return e ? JSON.stringify(e) : null; }
  setRemote(path: string, env: Envelope | null) { if (env) this.docs.set(path, env); else this.docs.delete(path); void this.onHas?.([{ path, env }]); }
  /** Writes go one at a time, in order. */
  private serial<R>(run: () => Promise<R>): Promise<R> {
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }
}

// ----- what this device remembers: the gatekeeper link and its sign-in. Nothing else. -----
export interface SavedLogin { url: string; token: string; id: string; session: string }
/** Who is signed in (gatekeeper v3, app 0.20.0). An older gatekeeper has one user, the owner. */
export interface Profile { id: string; uid: string; name: string; role: 'admin' | 'player'; version: number; mustChange: boolean; /** gatekeeper 4 */ email?: string }
export async function whoAmI(gate: Gateway, fallbackId: string): Promise<Profile> {
  const r = await gate.call<{ id?: string; uid?: string; name?: string; role?: string; version?: number; mustChange?: boolean; email?: string }>('whoami');
  const id = r.id || fallbackId;
  return { id, uid: r.uid || 'admin', name: r.name || id, role: r.role === 'player' ? 'player' : 'admin', version: Number(r.version) || 2, mustChange: !!r.mustChange, email: r.email || '' };
}
const LOGIN_KEY = 'nifty-login', LINK_KEY = 'nifty-gateway-link';

export function readLogin(): SavedLogin | null {
  try { const v = localStorage.getItem(LOGIN_KEY); const l = v ? JSON.parse(v) as SavedLogin : null; return l && l.token && l.url ? l : null; }
  catch { return null; }
}
export function saveLogin(l: SavedLogin) {
  try { localStorage.setItem(LOGIN_KEY, JSON.stringify(l)); localStorage.setItem(LINK_KEY, l.url); } catch { /* private mode: signed in for this visit only */ }
}
export function clearLogin() { try { localStorage.removeItem(LOGIN_KEY); } catch { /* ignore */ } }
/** The gatekeeper link built into the site, or the one typed on this device. */
export function gatewayLink(): string {
  if (GATEWAY_URL) return GATEWAY_URL;
  try { return localStorage.getItem(LINK_KEY) || ''; } catch { return ''; }
}
export const validLink = (u: string) => /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/.test(u.trim());
