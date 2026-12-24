// The website's way to the broker's part of the live server (0.57.0). It shows the ticket that Google signed for the owner, sends the key from his Google Drive along, and
// carries questions there and answers back. The broker's keys and sessions never come here.
import { GatewayError } from '../storage/Gateway';
import type { LiveSpot } from '../live/LiveLink';
import type { Shown } from '../../live/vault';
export type { Shown } from '../../live/vault';

/** What went wrong, in one word: 'login' (the broker wants him to log in), 'busy' (too many questions), 'offline', 'none' (no live server), 'old' (the server is from before 0.57.0), 'broker' (the broker's own words)… */
export class BrokerError extends Error { constructor(readonly code: string, message: string) { super(message); } }
interface Google { call<T>(op: string, body?: Record<string, unknown>, limit?: number): Promise<T> }
export interface Socket { binaryType: string; readyState: number; send(d: string | ArrayBufferView): void; close(): void; onopen: (() => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: ((e?: { code?: number }) => void) | null; onerror: (() => void) | null }
/** What the file of a broker gets to work with. */
export interface Pipe { /** a question for data; the broker's answer as it came */ ask(what: string, q?: Record<string, unknown>, limit?: number): Promise<{ status: number; text: string }>; /** a new line of live prices */ dial(): Promise<Socket>; now(): number }
type Http = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<{ status: number; headers: { get(n: string): string | null }; text(): Promise<string> }>;
const AWAY = 'The live server does not answer at the moment.', OLD = 'The live server has to be updated before a broker can be connected.', FIRST = 6;      // the first version of the live server that knows brokers

export class BrokerLink {
  private pass: string | null = null; private url: string | null = null; private entering: Promise<void> | null = null;
  /** The server's clock less this device's, ms: a computer whose clock is wrong still shows the exchange's time. */ skew = 0;
  /** key: from his Google Drive; it is made there when there is none. */
  constructor(private google: Google, private key: () => Promise<string>, private http: Http = (u, i) => fetch(u, i), private dial: (url: string) => Socket = u => new WebSocket(u) as unknown as Socket) {}
  private async post(body: Record<string, unknown>, limit: number, key: string) {
    const t0 = Date.now(); try { const r = await this.http(this.url + '/broker', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(this.pass ? { Authorization: 'Bearer ' + this.pass } : {}), ...(key ? { 'X-Maarg-Key': key } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(limit) }); this.took = [t0, Date.now()]; return r; }
    catch { throw new BrokerError('offline', AWAY); }
  }
  private took: [number, number] = [0, 0];
  /** An answer of the server itself, and what its clock says. */
  private async own(r: Parameters<typeof own>[0]) { const t = this.took, a = await own(r); if (typeof a.now === 'number' && t[1] - t[0] < 5_000) { const d = a.now - (t[0] + t[1]) / 2; this.skew = Math.abs(d) < 1_500 ? 0 : Math.round(d); } return a; }
  now() { return Date.now() + this.skew; }
  /** Where the broker sends him back to after a login: he types it into the broker's page once. null: the server was not asked yet. */
  back(b: string): string | null { return this.url && `${this.url}/broker/back/${b}`; }
  /** Shows the ticket and gets a pass. */
  private enter(): Promise<void> {
    return (this.entering ??= (async () => {
      let r: { live: LiveSpot | null }; try { r = await this.google.call<{ live: LiveSpot | null }>('live', {}, 20_000); } catch (e) { if ((e as GatewayError).code === 'signed_out') throw e; throw new BrokerError('offline', 'Google did not answer. Try again.'); }
      if (!r.live) throw new BrokerError('none', 'The live server is not connected to MAARG. Connect it first: Master Control, Competition, Live server.'); this.url = r.live.url.replace(/\/$/, ''); this.pass = null;
      let a: Awaited<ReturnType<BrokerLink['post']>>; try { a = await this.post({ op: 'enter', t: r.live.ticket }, 20_000, ''); } catch (e) { throw (await this.before()) ? new BrokerError('old', OLD) : e; } if (a.status === 404) throw new BrokerError('old', OLD); const x = await this.own(a); this.pass = String(x.pass);
    })().finally(() => { this.entering = null; }));
  }
  /** Nothing came back: a server from before 0.57.0 turns such a question away unread, but it tells everybody its version. */
  private async before(): Promise<boolean> { try { const r = await this.http(this.url + '/status', { method: 'GET', headers: {}, signal: AbortSignal.timeout(8_000) }), v = (JSON.parse(await r.text()) as { version?: number }).version; return typeof v === 'number' && v < FIRST; } catch { return false; } }
  /** One request about the connection itself. */
  async say<T = { brokers: Shown[] }>(op: string, body: Record<string, unknown> = {}, limit = 30_000): Promise<T> {
    for (let go = 0; ; go++) { if (!this.pass) await this.enter(); try { return await this.own(await this.post({ ...body, op }, limit, await this.key())) as T; } catch (e) { if ((e as BrokerError).code !== 'pass' || go) throw e; this.pass = null; } }
  }
  /** One question to the broker. Its answer comes back as it is; only what this server itself has to say becomes an error. */
  async data(b: string, w: string, q: Record<string, unknown> = {}, limit = 30_000): Promise<{ status: number; text: string }> {
    for (let go = 0; ; go++) {
      if (!this.pass) await this.enter(); const r = await this.post({ op: 'data', b, w, q }, limit, await this.key()); let text: string; if (r.headers.get('X-Maarg') === 'broker') { try { text = await r.text(); } catch { throw new BrokerError('offline', AWAY); } return { status: r.status, text }; }
      try { await this.own(r); throw new BrokerError('server', AWAY); } catch (e) { if ((e as BrokerError).code !== 'pass' || go) throw e; this.pass = null; }
    }
  }
  /** What the file of a broker works with. */
  pipe(b: string): Pipe {
    return { now: () => this.now(), ask: (w, q, limit) => this.data(b, w, q, limit), dial: async () => { const { code } = await this.say<{ code: string }>('wire', { b }); const s = this.dial(this.url!.replace(/^http/, 'ws') + '/broker/stream?c=' + code); s.binaryType = 'arraybuffer'; return s; } };
  }
  /** Signed out: nothing is left. */
  forget() { this.pass = null; this.url = null; }
}
/** An answer of the server itself. */
async function own(r: { status: number; text(): Promise<string> }): Promise<Record<string, unknown>> {
  let a: Record<string, unknown> | null; try { a = JSON.parse(await r.text()) as Record<string, unknown>; } catch { a = null; } if (!a) throw new BrokerError(r.status === 404 ? 'old' : 'server', r.status === 404 ? OLD : AWAY);
  if (a.ok !== true) throw new BrokerError(String(a.code ?? 'server'), String(a.msg ?? AWAY)); return a;
}

/** Questions one after the other, at most so many in a second: brokers turn away whoever asks faster. */
export class Pace {
  private at = 0; private line: Promise<unknown> = Promise.resolve();
  constructor(private gap: number, private now: () => number = () => Date.now(), private wait: (ms: number) => Promise<void> = ms => new Promise(f => setTimeout(f, ms))) {}
  turn(): Promise<void> { const t = this.line.then(async () => { const w = this.at - this.now(); if (w > 0) await this.wait(w); this.at = Math.max(this.now(), this.at) + this.gap; }); this.line = t.catch(() => undefined); return t; }
}
