// This screen's line to the live server (0.49.0): one connection that stays open. Orders go out and their answers come back at once, prices arrive as they happen.
//  - It opens when somebody looks at a competition that runs there, and closes when nobody needs it any more.
//  - The first time it shows a ticket from the gatekeeper on Google; after that a pass, so a broken connection is back in a moment.
//  - A request that was on its way when the connection broke is sent again with the same mark: the server does it once.
import { GatewayError } from '../storage/Gateway';
import type { Answer, Hello, View } from '../arena/ArenaFeed';

/** Where the live server is, whether new competitions run there, and a ticket (good for two minutes, once). */
export interface LiveSpot { url: string; on: boolean; ticket: string }
export interface Wire { readyState: number; send(t: string): void; close(): void; onopen: (() => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null }
/** The market that this screen shows. */
export interface Follower { id: string; /** what it has already */ cur: () => Record<string, unknown>; take: (view: View, hello: Hello | null | undefined) => void; /** the competition has no place there any more */ gone: () => void; /** the connection is there, or not */ line: (on: boolean) => void }
interface Ask { q: Record<string, unknown>; done: (a: Answer & Record<string, unknown>) => void; fail: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
interface Google { call<T>(op: string, body?: Record<string, unknown>, limit?: number): Promise<T> }

const TICKET_MS = 100_000, OPEN_MS = 12_000, QUIET_MS = 6_000, PING_MS = 20_000, REST_MS = 45_000, AGAIN = [150, 400, 1000, 2000, 4000, 5000];
export const AWAY = 'The live server does not answer at the moment. The market there goes on; this screen connects again by itself.';
const seen = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

export class LiveLink {
  /** Every competition there that this person can see. */
  cups: Hello[] = []; /** counts every change of a list of competitions */ stamp = 0; /** ms there and back, measured now and then */ rtt: number | null = null; version = 0; state: 'off' | 'opening' | 'on' | 'away' = 'off'; onCups: () => void = () => undefined; onState: () => void = () => undefined;
  private ws: Wire | null = null; private pass: string | null = null; private got: number; private asks = new Map<number, Ask>(); private n = 0; private follower: Follower | null = null; private now: Record<string, unknown> = {};
  private heard = 0; private spoke = 0; private used = 0; private go = 0; private opening: Promise<void> | null = null; private again: ReturnType<typeof setTimeout> | null = null; private clock: ReturnType<typeof setInterval> | null = null;
  constructor(private google: Google, public spot: LiveSpot, private dial: (url: string) => Wire = u => new WebSocket(u) as unknown as Wire) { this.got = Date.now(); }
  has(id: unknown) { return this.cups.some(h => h.id === id); }

  // ---------------------------------------------------------------- opening, closing, opening again
  /** Opens the connection, or waits for the one that is being opened. */
  open(): Promise<void> {
    if (this.state === 'on') return Promise.resolve(); if (this.opening) return this.opening; if (this.again) { clearTimeout(this.again); this.again = null; }
    this.set(this.state === 'away' ? 'away' : 'opening'); return (this.opening = this.enter().then(() => { this.go = 0; }, e => { this.lost(); throw e; }).finally(() => { this.opening = null; }));
  }
  private async ticket(): Promise<string> {
    const t = this.spot.ticket; this.spot.ticket = ''; if (t && Date.now() - this.got < TICKET_MS) return t;
    const r = await this.google.call<{ live: LiveSpot | null }>('live', {}, 20_000); if (!r.live) throw new GatewayError('no_live', 'The live server is not connected any more.'); this.spot = { ...r.live, ticket: '' }; return r.live.ticket;
  }
  private async enter(): Promise<void> {
    const first = this.pass ? { p: this.pass } : { t: await this.ticket() };
    await new Promise<void>((ok, no) => {
      const ws = this.dial(this.spot.url.replace(/^http/, 'ws') + '/live'); this.ws = ws; let inside = false, second = false; const late = setTimeout(() => out(new GatewayError('offline', AWAY)), OPEN_MS);
      const out = (e: Error) => { clearTimeout(late); if (this.ws === ws) this.ws = null; ws.onclose = ws.onmessage = ws.onerror = null; try { ws.close(); } catch { /* it never opened */ } if (inside) this.lost(); else no(e); };
      ws.onopen = () => this.put(ws, first); ws.onerror = () => out(new GatewayError('offline', AWAY)); ws.onclose = () => out(new GatewayError('offline', AWAY));
      ws.onmessage = e => {
        this.heard = Date.now(); let m: Record<string, any>; try { m = JSON.parse(String(e.data)); } catch { return; } // eslint-disable-line @typescript-eslint/no-explicit-any
        if (inside) { this.take(m); return; }
        if (m.in) { inside = true; clearTimeout(late); this.pass = m.pass; this.version = m.v; this.setCups(m.cups ?? []); this.set('on'); this.beatStart(); this.resume(); this.ping(); this.onCups(); ok(); }
        else if (m.no && !second && m.no !== 'full') { second = true; this.pass = null; this.ticket().then(t => this.put(ws, { t }), out); } else if (m.no) out(new GatewayError('no_live', m.no === 'full' ? 'The live server has no room for more screens at the moment.' : 'The live server did not let this screen in. Refresh the page.'));
      };
    });
  }
  /** After a break: the market goes on where this screen is, and what was not answered is sent again. */
  private resume() { if (this.follower) { this.now = {}; this.follow(this.follower); } for (const [i, a] of this.asks) this.put(this.ws!, { i, q: a.q }); }
  private set(s: LiveLink['state']) { if (this.state === s) return; const was = this.state; this.state = s; if ((s === 'on') !== (was === 'on')) this.follower?.line(s === 'on'); this.onState(); }
  private lost() { this.beatStop(); if (!this.follower && !this.asks.size) { this.set('off'); return; } this.set('away'); if (this.again) return; const ms = AGAIN[Math.min(this.go++, AGAIN.length - 1)]; this.again = setTimeout(() => { this.again = null; this.open().catch(() => undefined); }, ms * (0.8 + 0.4 * Math.random())); }
  /** For good: signed out, or the two were parted. */
  close() { this.follower = null; for (const a of this.asks.values()) { clearTimeout(a.timer); a.fail(new GatewayError('offline', 'Closed.')); } this.asks.clear(); if (this.again) clearTimeout(this.again); this.again = null; this.pass = null; this.hang(); this.set('off'); }
  private hang() { this.beatStop(); const ws = this.ws; this.ws = null; if (ws) { ws.onclose = ws.onmessage = ws.onerror = null; try { ws.close(); } catch { /* gone */ } } }
  private put(ws: Wire, o: unknown) { this.spoke = this.used = Date.now(); if (ws.readyState === 1) ws.send(JSON.stringify(o)); }
  private tell(o: unknown) { if (this.state === 'on' && this.ws) this.put(this.ws, o); }
  private beatStart() { this.beatStop(); this.clock = setInterval(() => this.check(), 1_000); if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.eyes); }
  private beatStop() { if (this.clock) clearInterval(this.clock); this.clock = null; if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.eyes); }
  private eyes = () => { this.tell({ vis: seen() ? 1 : 0 }); if (seen()) this.check(); };
  /** A connection can break without a word (a lift, another network): then nothing comes any more. */
  private check() {
    const t = Date.now(); if (this.state !== 'on') return; const quiet = t - this.heard; if (quiet > QUIET_MS && (this.follower ? seen() : this.spoke > this.heard)) { this.hang(); this.lost(); return; }
    if (!this.follower && !this.asks.size && t - this.used > REST_MS) { this.hang(); this.set('off'); return; } if (t - this.spoke > PING_MS && this.follower) this.ping();
  }
  private setCups(l: Hello[]) { this.cups = l; this.stamp++; }
  private ping() { const u = this.used; this.tell({ z: Date.now() }); this.used = u; }

  // ---------------------------------------------------------------- asking and following
  /** One request; rejected after `limit` ms. */
  async ask(q: Record<string, unknown>, limit = 15_000): Promise<Answer & Record<string, unknown>> {
    const i = ++this.n, slow = () => new GatewayError('slow', 'The live server did not answer.');
    return new Promise((done, fail) => {
      const a: Ask = { q, done, fail, timer: setTimeout(() => { this.asks.delete(i); fail(this.state === 'on' ? slow() : new GatewayError('offline', AWAY)); }, limit) }; this.asks.set(i, a);
      if (this.state === 'on') this.tell({ i, q }); else this.open().catch(e => { if ((e as GatewayError).code !== 'offline' && this.asks.delete(i)) { clearTimeout(a.timer); fail(e as Error); } });      // resume() sends it once the connection is there
    });
  }
  /** This screen shows that market from now on; what is new comes by itself. */
  follow(f: Follower) { this.follower = f; this.now = {}; if (this.state === 'on') this.tell({ s: { c: f.id, cur: f.cur(), vis: seen() ? 1 : 0 } }); else this.open().catch(() => undefined); }
  leave(f: Follower) { if (this.follower !== f) return; this.follower = null; this.now = {}; this.tell({ s: null }); }
  /** Another order book or option chain is on the screen. */
  look(l: { bk?: string | null; ch?: number | null }) { this.tell({ l }); }
  private take(m: Record<string, any>) { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (Date.now() - this.spoke > PING_MS) this.ping();      // here too: in a tab in the background a timer may ring only once a minute
    if (m.z !== undefined) { this.rtt = Math.max(0, Date.now() - Number(m.z)); return; }
    if (m.cups) { this.setCups(m.cups); this.onCups(); }
    if (m.i !== undefined) { const a = this.asks.get(m.i); if (a) { this.asks.delete(m.i); clearTimeout(a.timer); if (m.e) a.fail(new GatewayError(String(m.e), 'The live server had a problem: ' + (m.msg ?? m.e))); else { if (m.a.cups) this.setCups(m.a.cups); a.done(m.a); } } }
    if (m.gone) { const f = this.follower; if (f && f.id === m.gone) { this.follower = null; f.gone(); } }
    if (m.u) { Object.assign(this.now, m.u); for (const k of m.x ?? []) delete this.now[k]; const { hello, ...v } = this.now; this.follower?.take({ ...v, ...m.e, now: m.n } as unknown as View, hello as Hello | undefined); }
  }
}

/** The Master pairs the live server with his gatekeeper: Google makes a code for this address, this screen carries it there, and the live server fetches the key from Google itself. The key never comes here. */
export async function pairLive(google: Google, url: string, dial: (url: string) => Wire = u => new WebSocket(u) as unknown as Wire): Promise<void> {
  const c = await google.call<{ code: string; url: string }>('adminLive', { url }, 30_000);
  await new Promise<void>((ok, no) => {
    const bad = (t: string) => { clearTimeout(late); no(new GatewayError('no_live', t)); }, late = setTimeout(() => { bad('The live server did not answer. Is the address right, and is the server online?'); try { ws.close(); } catch { /* it never opened */ } }, 60_000), ws = dial(c.url.replace(/^http/, 'ws') + '/live'); let said = false;
    ws.onopen = () => ws.send(JSON.stringify({ pair: c.code })); ws.onerror = () => { if (!said) bad('There is no live server at this address, or it does not know this website.'); }; ws.onclose = () => { if (!said) bad('The live server hung up. Try again.'); };
    ws.onmessage = e => { said = true; const m = JSON.parse(String(e.data)) as { paired?: boolean; why?: string }; if (m.paired) { clearTimeout(late); ok(); } else bad(m.why === 'offline' ? 'The live server could not reach your gatekeeper on Google. Try again in a minute.' : 'The gatekeeper did not accept the live server. Try again.'); };
  });
}
