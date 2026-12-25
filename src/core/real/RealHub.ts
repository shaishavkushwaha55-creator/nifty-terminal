// The owner's broker and the real market that comes from it (0.57.0). One hub for the whole visit: it asks the server which brokers are connected, brings candles, option list and
// live prices into a RealSource, keeps them right, and says in plain words what is missing. It goes on while he looks at SIM or a competition, so an alert on real NIFTY rings there too.
import type { Store } from '../storage/Store';
import { loadDoc, saveDoc, type DocDef } from '../storage/docs';
import { BROKERS } from '../broker/brokers';
import { BrokerError, BrokerLink, type Shown } from '../broker/BrokerLink';
import { NIFTY50, addDays, dateIn, startOf, type Broker, type BrokerId, type Contract, type Fill, type Line, type Live, type RealPosition } from '../broker/types';
import { foMinutes, makeReal, tradesOn, type RealMarket } from './market';
import { RealPaper, paperBusy, paperPath, type PaperDoc } from './RealPaper';
import { RealSource } from './RealSource';
import { OWN } from './kept';

/** The key to the lock of the broker's keys: here, in his Google Drive. What it opens lies on the live server and nowhere else. */
export const LOCK_DOC: DocDef<{ k: string }> = { schema: 'broker-lock', version: 1, defaults: () => ({ k: '' }), migrations: {} }, lockPath = 'broker/lock';
/** ask: the server is being asked. idle: his broker is known, and nobody looks at real NIFTY yet. keys: no broker yet. login: he has to log in at the broker. trades: his trades come from there, but no
 *  prices. load: prices are coming. on: they are here. stop: something is in the way (text says what). */
export type Phase = 'off' | 'ask' | 'idle' | 'keys' | 'login' | 'trades' | 'load' | 'on' | 'stop';
interface Google { call<T>(op: string, body?: Record<string, unknown>, limit?: number): Promise<T> }
interface Clock { set(f: () => void, ms: number): unknown; every(f: () => void, ms: number): unknown; clear(t: unknown): void }
const BROWSER: Clock = { set: (f, ms) => setTimeout(f, ms), every: (f, ms) => setInterval(f, ms), clear: t => { clearTimeout(t as number); clearInterval(t as number); } };
const FIRST_DAYS = 58, DAYS_FROM = '2015-01-01', SAY_MS = 120, WIDTH = 15;
/** Without a live line MAARG asks so often. Upstox answers 2,000 such questions in half an hour, Zerodha one a second, and that for all his screens together (0.57.1). */
const AWAY_MS = 6_000; export const ASK_MS = 3_000;
/** While the exchange is open his own trades are read so often (0.58.0; a minute before), and at once when he comes back to this window from his broker's. */
const MINE_MS = 20_000, BACK_MS = 3_000;
/** The exchange's list of contracts is new once a day, at about half past eight in the morning. It is several MB, so this device keeps NIFTY's part of it until then. */
const LIST_AT = (8 * 60 + 35) * 60_000, LIST = 'maarg-real-list';
type Box = { get(k: string): string | null; set(k: string, v: string | null): void };
const DEVICE: Box = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* asked again next time */ } } };

/** This tab of this browser: a reload keeps its name, so it goes on writing the paper account. */
const tabName = () => { const k = 'maarg-paper-tab', n = () => Math.random().toString(36).slice(2, 12); try { let v = sessionStorage.getItem(k); if (!v) sessionStorage.setItem(k, v = n()); return v; } catch { return n(); } };

export class RealHub {
  phase: Phase = 'off'; /** what he should know now */ text = ''; code = ''; brokers: Shown[] = []; /** the broker the prices come from */ who: BrokerId | null = null; src: RealSource | null = null;
  /** The line of live prices is up. */ line = false; /** how old the last price of the index is, ms */ lag: number | null = null;
  fills: Fill[] = []; positions: RealPosition[] = []; /** free at his broker for new trades, ₹ */ money: number | null = null; /** when his own trades were read last */ readAt = 0;
  readonly link: BrokerLink; /** something is different */ onChange: () => void = () => undefined; /** his trades of today were read */ onFills: (l: Fill[]) => void = () => undefined; /** the paper account filled something by itself, in words */ onPaper: (text: string) => void = () => undefined;
  private store: Store | null = null; private key: string | null = null; private keying: Promise<string> | null = null; private api: Broker | null = null; private wire: Line | null = null; private index: Contract | null = null; private run = 0; private timers: unknown[] = []; private said = 0; private saying: unknown = null;
  private done = 0; private freshMin = 0; private day = ''; private center = new Map<number, number>(); private extra: { exp: number | null; keys: string[] } = { exp: null, keys: [] }; private watched = ''; private busy = false; private offSince = 0; private askedAt = 0; private caught = 0; private own: { id: BrokerId; own: NonNullable<Broker['own']> } | null = null; /** logged in, but without prices: Zerodha's free plan */ private poor = new Set<string>();
  /** The contract in the order ticket: its price has to come too. */ private ticket: string | null = null; /** the paper account holds something, as far as anybody here knows: then the market opens quietly */ held = false;
  constructor(google: Google, private clock: Clock = BROWSER, link?: BrokerLink, private box: Box = DEVICE, private me = tabName()) { this.link = link ?? new BrokerLink(google, () => this.lock()); }
  /** The documents of this person: every market that opens brings its own copy of them. */
  attach(s: Store) { this.store = s; }

  /** The live line has been away for a while, and the prices come by asking. */
  get slow(): boolean { return this.phase === 'on' && !this.line && !!this.offSince && this.link.now() - this.offSince > AWAY_MS; }

  // ---------------------------------------------------------------- the key in Google Drive
  private lock(): Promise<string> {
    if (this.key) return Promise.resolve(this.key); return (this.keying ??= (async () => {
      if (!this.store) throw new BrokerError('store', 'MAARG is still opening. Try again.'); const had = (await loadDoc(this.store, LOCK_DOC, lockPath)).data.k; if (had) return (this.key = had);
      const b = crypto.getRandomValues(new Uint8Array(32)), k = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); await saveDoc(this.store, LOCK_DOC, lockPath, { k }); await (this.store as { flush?: () => Promise<unknown> }).flush?.(); return (this.key = k);
    })().finally(() => { this.keying = null; }));
  }
  /** Another device of his made it. */
  applyRemote(path: string, data: unknown): boolean {
    if (path === paperPath) { this.held = paperBusy(data as PaperDoc | null); if (data) this.src?.paper?.adopt(data as PaperDoc); this.onChange(); return true; } if (path !== lockPath) return false; const k = (data as { k?: string } | null)?.k; if (k && k !== this.key) { this.key = k; if (this.phase !== 'off') void this.start(); } return true; }

  // ---------------------------------------------------------------- brokers
  private set(phase: Phase, text = '', code = '') { this.phase = phase; this.text = text; this.code = code; this.onChange(); }
  private trip(e: unknown) { const x = e as BrokerError; this.set('stop', x.message || 'Something went wrong.', x.code ?? 'error'); }
  info(b: string) { return BROKERS[b as BrokerId]; }
  /** Whoever is logged in and has prices. */
  private ready(): Shown | null { const now = this.link.now(), l = this.brokers.filter(b => (b.until ?? 0) > now && BROKERS[b.id as BrokerId]?.prices && !this.poor.has(b.id)); return l.find(b => b.id === this.who) ?? l.find(b => !BROKERS[b.id as BrokerId].daily) ?? l[0] ?? null; }
  /** Prices can come: a broker that has them is logged in. */
  get can() { return !!this.ready(); }
  /** Quietly, when MAARG opens: is he logged in at a broker? His trades of today are read then. The market itself opens when somebody looks at it, or an alert waits there. */
  async peek(): Promise<void> {
    if (this.phase !== 'off' || !this.store) return; const run = this.run; let l: Shown[]; try { if (!this.key && !(await loadDoc(this.store, LOCK_DOC, lockPath)).data.k) return; l = (await this.link.say('look')).brokers; } catch { return; } if (run !== this.run || (this.phase as Phase) !== 'off') return; this.brokers = l; if (!l.some(b => b.at)) return; this.set('idle'); this.rest();
  }
  /** Asks the server, and opens the market when a broker is logged in. */
  async start(): Promise<void> {
    const run = ++this.run; this.set('ask'); try { this.brokers = (await this.link.say('look')).brokers; } catch (e) { if (run === this.run) this.trip(e); return; } if (run !== this.run) return; const back = this.brokers.find(b => b.back); if (back) { await this.finish(back.id).catch(() => undefined); if (run !== this.run) return; }
    await this.settle();
  }
  /** Where he stands now. */
  private async settle() { const b = this.ready(); if (b) return this.open(b.id as BrokerId); this.close(); this.who = null; const own = this.mineBy(); this.set(own ? 'trades' : this.brokers.some(x => x.at && !x.locked) ? 'login' : 'keys'); if (own) this.rest(); }
  /** Without prices his trades are read all the same: at once, every 20 seconds while the exchange is open, now and then after that. */
  private rest() {
    const by = this.mineBy(); if (!by) return; const run = this.run; void this.mine(); this.timers.push(this.clock.every(() => { if (run !== this.run) return; const now = this.link.now(), day = dateIn(now), m = (now - startOf(day)) / 60_000 - 555; if (!((this.brokers.find(x => x.id === by.id)?.until ?? 0) > now)) { if (this.phase === 'trades') void this.settle(); return; } if (now - this.readAt > (tradesOn(day) && m >= 0 && m < foMinutes(day) + 5 ? MINE_MS : 600_000)) void this.mine(); }, 5_000));
  }
  /** Two brokers are logged in: the prices come from this one. */
  async prefer(b: BrokerId) { if (this.who === b && this.src) return; this.close(); this.who = b; await this.settle(); }
  async save(b: string, f: Record<string, string>) { this.poor.delete(b); this.brokers = (await this.link.say('keys', { b, f })).brokers; if (this.who === b) this.close(); await this.settle(); }
  async forget(b: string) { this.poor.delete(b); this.brokers = (await this.link.say('forget', { b })).brokers; if (this.who === b) { this.close(); this.who = null; this.src = null; } this.gone(b); await this.settle(); }
  async logout(b: string) { this.brokers = (await this.link.say('logout', { b })).brokers; if (this.who === b) this.close(); this.gone(b); await this.settle(); }
  /** What he had there is not shown any longer. */
  private gone(b: string) { if (!BROKERS[b as BrokerId]?.trades) return; this.fills = []; this.positions = []; this.money = null; if (this.src) { this.src.money = null; this.hold(this.src.rk, false); } }
  /** Does the broker answer the live server at all? Asked without any key, before he pays for anything. */
  async knock(b: string): Promise<{ here: boolean; status: number }> { return this.link.say<{ here: boolean; status: number }>('knock', { b }); }
  /** The address of the broker's own login page. */
  async login(b: string, site: string): Promise<string> { this.poor.delete(b); return (await this.link.say<{ url: string }>('login', { b, site })).url; }
  /** He came back from there: true when he is logged in now. */
  async finish(b: string): Promise<boolean> { const a = await this.link.say<{ waiting?: boolean; brokers?: Shown[] }>('finish', { b }); if (!a.brokers) return false; this.brokers = a.brokers; const ok = (a.brokers.find(x => x.id === b)?.until ?? 0) > this.link.now(); if (ok && this.phase !== 'ask') void this.settle(); return ok; }
  /** The broker says that the session is over, or that it does not take this token. His trades may still come from another one. */
  private async ended(b: string) {
    const over = async () => { try { this.brokers = (await this.link.say('over', { b })).brokers; } catch { this.brokers = this.brokers.map(x => (x.id === b ? { ...x, until: undefined } : x)); } }; if (this.who && b !== this.who) { await over(); this.onChange(); return; }
    const i = BROKERS[b as BrokerId], text = i.daily ? `${i.name} ended the session.` : `${i.name} does not take this token. Make a new one there and type it in.`; this.close(); this.set('login', text, 'login'); const run = this.run; await over(); if (run !== this.run) return; if (this.mineBy()) { this.set('trades', text, 'login'); this.rest(); } else this.onChange();
  }

  // ---------------------------------------------------------------- the market
  /** Stops the line and all timers; what is on the chart stays. */
  private close() { this.run++; this.src?.paper?.stop(); this.wire?.close(); this.wire = null; this.line = false; for (const t of this.timers) this.clock.clear(t); this.timers = []; if (this.saying) this.clock.clear(this.saying); this.saying = null; this.watched = ''; }
  /** Signed out: nothing is left. */
  end() { this.close(); this.link.forget(); this.key = null; this.src = null; this.brokers = []; this.who = null; this.fills = []; this.positions = []; this.money = null; this.poor.clear(); this.phase = 'off'; this.onChange = this.onFills = this.onPaper = () => undefined; }
  private async open(b: BrokerId) {
    this.close(); const run = this.run, same = () => run === this.run, api = this.api = BROKERS[b].make(this.link.pipe(b)), name = BROKERS[b].name; this.who = b; this.set('load', `Reading NIFTY 50 and its options from ${name}…`);
    try {
      const now = () => this.link.now(), today = this.day = dateIn(now()), C = await this.list(api, b), index = this.index = C.find(c => c.kind === 'IDX')!; if (!same()) return; this.text = 'Reading candles…'; this.onChange();
      const [daily, mins] = await Promise.all([api.candles(index, 'day', DAYS_FROM, today), api.candles(index, 'minute', addDays(today, -FIRST_DAYS), today)]); if (!same()) return;
      const mk = makeReal({ name: 'NIFTY 50', daily, contracts: C, now }); mk.put(mins); this.done = mins.length ? mins[mins.length - 1].t : startOf(today); const src = new RealSource(mk, name, now); src.money = this.money; this.center.clear();
      if (BROKERS[b].paper) { src.paper = new RealPaper(mk, { me: this.me, now, store: () => this.store, candles: (c, from, to) => api.candles(c, 'minute', from, to), changed: () => { if (same()) { this.watch(); this.say(); this.onChange(); } }, told: t => this.onPaper(t), later: (f, ms) => this.clock.set(f, ms), never: t => this.clock.clear(t) }); await src.paper.load(); if (!same()) return; }
      this.src = src; const first = this.wanted(mk); try { this.take(mk, await api.look(first)); } catch (e) { if ((e as BrokerError).code === 'login' || (e as BrokerError).code === 'plan') throw e; /* the line brings them too */ } if (!same()) return;
      this.set('on'); this.wire = api.line({ live: l => { if (same()) { this.take(mk, l); this.say(); } }, open: () => src.awake, order: () => { if (same()) this.clock.set(() => void this.mine(), 800); }, state: (on, why) => { if (!same()) return; this.line = on; this.offSince = on ? 0 : now(); if (why === 'login') void this.ended(b); else this.onChange(); } });
      this.offSince = now(); this.watch(); void src.paper?.past(); this.timers.push(this.clock.every(() => this.beat(run), 1_000)); void this.mine(); void this.older(run, mk, index).then(() => { if (same()) { src.whole = true; this.onChange(); } });
    } catch (e) { if (!same()) return; this.box.set(LIST, null); if ((e as BrokerError).code === 'login') { await this.ended(b); return; } if ((e as BrokerError).code === 'plan') { this.poor.add(b); this.who = null; await this.settle(); return; } this.trip(e); }
  }
  private async list(api: Broker, b: BrokerId): Promise<Contract[]> {
    const day = dateIn(this.link.now() - LIST_AT); try { const h = JSON.parse(this.box.get(LIST) ?? 'null') as { b: string; day: string; l: [string, string, Contract['kind'], string | null, number, number][] } | null; if (h?.b === b && h.day === day && h.l.length > 1) return h.l.map(([id, name, kind, exp, K, lot]) => ({ id, name, kind, exp, K, lot })); } catch { /* asked again */ }
    const l = await api.contracts(NIFTY50); this.box.set(LIST, JSON.stringify({ b, day, l: l.map(c => [c.id, c.name, c.kind, c.exp, c.K, c.lot]) })); return l;
  }
  /** Prices of one message. */
  private take(mk: RealMarket, l: Live[]) {
    const other: Live[] = []; for (const q of l) { if (q.id === this.index?.id) { mk.tick(q.px, q.at, undefined, q.prev); if (q.at) this.lag = Math.max(0, this.link.now() - q.at); } else { other.push(q); if (q.id === mk.fut?.id && q.v) mk.tickVolume(q.v, q.at); } } if (other.length) mk.live(other); const s = this.src; if (s?.rk === mk) { s.fed = this.link.now(); s.paper?.live(s.awake); }
  }
  /** The screens follow at most eight times a second. */
  private say() { const t = Date.now(), go = () => { this.saying = null; this.said = Date.now(); this.src?.say(); }; if (t - this.said >= SAY_MS) go(); else this.saying ??= this.clock.set(go, SAY_MS - (t - this.said)); }

  // ---------------------------------------------------------------- which options are looked at
  /** The chain on the screen, and the contracts of patches and positions. */
  want(exp: number | null, keys: string[]) { this.extra = { exp, keys }; this.watch(); }
  /** The contract that stands in the order ticket ("day|strike|CE"). */
  choose(key: string | null) { if (key === this.ticket) return; this.ticket = key; this.watch(); }
  private wanted(mk: RealMarket): Contract[] {
    const out = new Map<string, Contract>(), put = (c: Contract | null) => { if (c) out.set(c.id, c); }; put(this.index); put(mk.fut); const E = mk.expiries(), days = [...new Set([E[0]?.d, this.extra.exp ?? undefined].filter((d): d is number => d !== undefined))];
    for (const d of days) { const l = mk.strikesOf(d); if (!l.length) continue; let near = 0; const S = mk.spot(); for (let i = 1; i < l.length; i++) if (Math.abs(l[i] - S) < Math.abs(l[near] - S)) near = i; let c = this.center.get(d); if (c === undefined || Math.abs(c - near) >= 3) this.center.set(d, c = near); for (const K of l.slice(Math.max(0, c - WIDTH), c + WIDTH + 1)) { put(mk.contractOf({ type: 'CE', K, exp: d })); put(mk.contractOf({ type: 'PE', K, exp: d })); } }      // the middle moves on when NIFTY is three strikes away from it
    for (const p of this.positions) if (p.qty) put(mk.find(p.name)?.c ?? null); for (const c of this.src?.rk === mk ? this.src.paper?.contracts() ?? [] : []) put(c); for (const k of [...this.extra.keys, ...(this.ticket ? [this.ticket] : [])]) { const [d, K, t] = k.split('|'); if (t) put(mk.contractOf({ type: t as 'CE' | 'PE', K: Number(K), exp: Number(d) })); } return [...out.values()];
  }
  private watch() { const mk = this.src?.rk; if (!mk || !this.wire) return; const l = this.wanted(mk), sig = l.map(c => c.id).join(); if (sig === this.watched) return; this.watched = sig; this.wire.watch(l); }

  // ---------------------------------------------------------------- once a second
  private beat(run: number) {
    if (run !== this.run || !this.src) return; const now = this.link.now(), s = Math.floor(now / 1000) % 60, src = this.src, on = src.awake; if (dateIn(now) !== this.day && now % 86_400_000 > 3 * 3600_000) { void this.start(); return; }      // a new day: after half past eight in India everything is read again
    const min = Math.floor(now / 60_000); this.watch(); if (on && s >= 4 && this.freshMin !== min) { this.freshMin = min; void this.fresh(run); } if (on && this.slow && !this.busy && now - this.askedAt >= ASK_MS) void this.ask(run); if (now - this.readAt > (on ? MINE_MS : 600_000)) void this.mine();      // counted by the clock and not by the beat: in a tab in the background it comes once a minute
    const b = this.brokers.find(x => x.id === this.who); if (b?.until && b.until <= now) { void this.ended(b.id); return; }
    const P = src.paper; if (P?.loaded) { P.live(on); if (P.behind && now - this.caught > 5_000) { this.caught = now; void this.fresh(run); } }      // also without a new price: an option ends at half past three, and a device that slept reads what it missed
    if (on) this.say();      // the clock on the screen
  }
  /** The broker's own candles take the place of those that were built from live prices. */
  async fresh(run = this.run) {
    const mk = this.src?.rk, api = this.api, i = this.index; if (!mk || !api || !i || run !== this.run) return; const from = Math.max(startOf(dateIn(this.link.now())), this.done - 60_000);
    try { const [a, v] = await Promise.all([api.fresh(i, from), mk.fut ? api.fresh(mk.fut, from).catch(() => []) : []]); if (run !== this.run) return; if (v.length) mk.putVolume(v); mk.put(a); const over = a.filter(c => c.t + 60_000 <= this.link.now()); if (over.length) this.done = over[over.length - 1].t; await this.src?.paper?.past(); if (run !== this.run) return; this.say(); } catch (e) { if (run === this.run && (e as BrokerError).code === 'login' && this.who) void this.ended(this.who); }
  }
  /** Without a line: one look every three seconds. */
  private async ask(run: number) { const mk = this.src?.rk, api = this.api; if (!mk || !api) return; this.busy = true; this.askedAt = this.link.now(); try { const l = await api.look(this.wanted(mk)); if (run === this.run) { this.take(mk, l); this.say(); } } catch (e) { if (run === this.run && (e as BrokerError).code === 'login' && this.who) void this.ended(this.who); } finally { this.busy = false; } }
  /** The year before, piece by piece, while he looks at the last weeks already; and the volume of the futures. */
  private async older(run: number, mk: RealMarket, index: Contract) {
    const api = this.api!, today = this.day, ok = () => run === this.run; try { if (mk.fut) { const v = await api.candles(mk.fut, 'minute', addDays(today, -FIRST_DAYS), today); if (!ok()) return; mk.putVolume(v); this.say(); } } catch { /* the chart is right without it */ }
    if (api.vix) try { const l = await api.vix(addDays(today, -400), today); if (!ok()) return; mk.setVix(l); } catch { /* a replay says that it is missing */ }
    for (let to = addDays(today, -FIRST_DAYS - 1), end = addDays(today, -365); to > end && ok(); to = addDays(to, -59)) { try { const l = await api.candles(index, 'minute', addDays(to, -58), to); if (!ok()) return; if (!l.length) return; mk.put(l); this.say(); } catch { return; } }
  }

  // ---------------------------------------------------------------- his own trades there
  /** Another broker than the one of the prices may have them: Zerodha's free plan has no prices, but his trades. */
  private mineBy(): { id: BrokerId; own: NonNullable<Broker['own']> } | null {
    const now = this.link.now(), b = this.brokers.find(x => (x.until ?? 0) > now && BROKERS[x.id as BrokerId]?.trades); if (!b) return null; const id = b.id as BrokerId; if (id === this.who && this.api?.own) return { id, own: this.api.own };
    if (this.own?.id !== id) { const own = BROKERS[id].make(this.link.pipe(id)).own; this.own = own ? { id, own } : null; } return this.own;
  }
  /** He looks at MAARG again: what he did at his broker meanwhile is read at once. */
  back() { if ((this.phase === 'on' || this.phase === 'trades' || this.phase === 'idle') && this.link.now() - this.readAt > BACK_MS) void this.mine(); }
  async mine() {
    const by = this.mineBy(); if (!by) return; const run = this.run; this.readAt = this.link.now();
    try { const [f, p, m] = await Promise.all([by.own.fills(), by.own.positions(), by.own.free()]); if (run !== this.run) return; this.fills = f; this.positions = p; this.money = m; if (this.src) { this.src.money = m; this.hold(this.src.rk); this.say(); } this.onFills(f); this.onChange(); } catch (e) { if (run === this.run && (e as BrokerError).code === 'login') { if (this.phase === 'idle') { this.brokers = this.brokers.map(b => (b.id === by.id ? { ...b, until: undefined } : b)); this.onChange(); } else void this.ended(by.id); } }
  }
  /** His open positions in NIFTY, on the chart. */
  private hold(mk: RealMarket, /** they were read just now */ known = true) {
    const by = this.brokers.find(x => BROKERS[x.id as BrokerId]?.trades && x.until); if (this.src) this.src.ownAt = by ? BROKERS[by.id as BrokerId].name : '';
    const pos: Record<string, unknown> = {}; for (const p of this.positions) { const x = p.qty ? mk.find(p.name) : null; if (!x) continue; const k = mk.ikey(x.i), first = this.fills.filter(f => f.name === p.name && f.side === Math.sign(p.qty)).sort((a, b) => a.at - b.at)[0], g0 = first ? mk.gAt(Math.floor(first.at / 60_000) * 60_000) : null; pos[k] = { inst: x.i, q: p.qty, avg: p.avg, real: 0, fee: undefined, n: 1, t0: g0 == null ? '' : `${mk.dlabel(Math.floor(g0 / mk.DAY))} ${mk.hhmm(g0 % mk.DAY)}`, g0, s0: g0 == null ? null : mk.M[mk.idxOfG(g0)]?.c ?? null }; } mk.own.pos = pos;
    const s = this.src; if (s) { s.ownKnown = known; s.ownFills = this.fills.flatMap(f => { const x = mk.find(f.name); return x ? [{ key: OWN + mk.ikey(x.i), side: f.side, qty: f.qty, px: f.px, at: f.at }] : []; }); }
  }
}
