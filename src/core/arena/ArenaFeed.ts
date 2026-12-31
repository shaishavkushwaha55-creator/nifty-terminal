// A competition on this screen (0.30.0): brings the shared market from the server into the terminal, sends this player's orders
// and keeps what the screens show (ranking, news, account, role, and for the Master the players and requests).
// The market is the server's: this screen only plays the steps that have already happened there.
import { GatewayError, type Gateway } from '../storage/Gateway';
import { LiveLink, type Follower, type LiveSpot } from '../live/LiveLink';
import { NSE_RATES, type ChargeRates } from '../calc/charges';
import type { OrderResult } from '../data/DataSource';
import { SimSource } from '../data/SimSource';
import type { TapeEngine } from '../mp/TapeEngine';
import { accountToLocal, instToServer, type FeedStatus } from '../mp/MultiFeed';
import { decodeSteps } from '../mp/tape';
import { MARKETS, dayAt, defOfCup, openMs, openNow, type FxPrefs, type MarketId } from '../markets';
import { WD, cityOf, clockText, dateText, shownZone, wallOf, zoneText } from '../time';
import { SPC } from './engine';
import { openHeat } from './flow';
import { historyEnd, tapeFor } from './history';
import type { VolNews } from './prices';
import { SCREEN, worldOf, type Gen, type World } from './world';
import type { Adv } from './advanced';
import type { Closed, Feed, Order, Reply, Row, Status, Tools } from './host';
import { largestOrder, rolesOf, type Control, type Role } from './rules';
import type { Controls } from './engine';

/** 'own': Forward time, the market stays open. 'real': Real time, it opens and closes with the real market. 'then': Forward time to the close of this market day, then Real time (0.48.0). */
export type TimeKind = 'own' | 'then' | 'real';
export interface Hello { id: string; name: string; /** it runs on the live server (0.49.0) */ live?: true; st: Status; ended: number | null; players: number; ask: boolean; codeOn: boolean; speed: number; days: number; day: number; /** 0.44.0: the market it is played in (absent: a server from before, NIFTY); hours 'real': it opens and closes with the real market, `until`: when it opens again */ market?: MarketId; /** NIFTY since 0.46.0 (host.ts: Conf) */ gen?: Gen; hours?: 'real'; until?: number | null; /** Real time begins after the market day that is running (0.48.0) */ then?: 'real'; me: { role: Role; cap?: number; want?: Role | null; wind?: boolean; /** an admin of it: what the Master handed to him (0.56.0) */ adm?: Control[] } | null; asked: Role | null; out: string | null; /** the Master, and an admin who answers them: requests waiting */ asks?: number }
/** A request that an admin can answer: to join, or (inside) for another role. */
export interface Waiting { uid: string; name: string; lid: string; role: Role; was?: number; inside?: true }
export interface ArenaPublic { id: string; name: string; start: string; price0: number; lot: number; hseed: number; created: number; /** 0.44.0, absent: NIFTY, opened by the Master */ market?: MarketId; fx?: FxPrefs; hours?: 'real'; /** 0.46.0: option prices and roles since then */ gen?: Gen }
export interface Balance { cash: number; free: number; need: number; equity: number; /** futures lots a large role may still take at market (null: no limit) */ take: number | null; /** a control role that has not traded: why its controls are locked */ lock: string | null }
export interface MasterPlayer { uid: string; name: string; lid: string; role: Role; cap: number; /** the role was taken back, positions are still open (0.37.0) */ wind?: boolean; adm?: Control[]; want: Role | null; out: string | null; eq: number; n: number; held: { fut: number; opt: number }; on: boolean; idle: number }
export interface MasterView { /** this server knows admins (0.56.0) */ admins?: true; code: string; codeOn: boolean; ask: boolean; days: number; /** 0.36.0: prices a market order takes at once; a minute's break between two market days */ range?: number; /** the charges now (0.41.0) */ rates?: ChargeRates; /** ₹ crore on an average day (0.42.0) */ vol?: { fut: number; opt: number }; /** … or in another market its money, commission and contracts a day (0.44.0) */ fx?: FxPrefs; timer?: boolean; /** 0.48.0: it goes on while nobody is connected; and its time, which can be changed */ alone?: boolean; hours?: TimeKind; caps: Record<Role, number>; asks: { uid: string; name: string; lid: string; role: Role; at: number; was?: number }[]; ctl: Controls; players: MasterPlayer[] }
interface AcctView { ver: number; role: Role; cap: number; base: number; want: Role | null; out: string | null; since: number; dev?: string; note: { n: number; step: number; text: string; bad: boolean } | null; tool: Tools; /** advanced orders of a player with a role (0.37.0) */ adv?: Adv[]; /** the role was taken back: the Retail capital that starts when the open positions are closed */ wind?: number; adm?: Control[]; ctl?: Controls; state: { real: number; ch: number; pos: Record<string, unknown>; orders: Order[]; closed: Closed[]; trades: unknown[]; nid: number; cid: number } }
export interface DayView { k: number; date: string; prev: number; open: number; close: number; bars: string }
type Today = NonNullable<View['today']>;
/** The minutes of a day that is over, as [open, high, low, close, lots]. */
const barsOf = (d: DayView) => { const s = decodeSteps(d.open, d.bars); return s.last.map((c, i) => [i ? s.last[i - 1] : d.open, s.hi[i], s.lo[i], c, s.v[i]]); };
export interface View { id: string; name: string; /** the money, commission and size of another market than NIFTY as they are now (0.44.0) */ fx?: FxPrefs; st: Status; now: number; G: number; speed: number; /** its time now (0.48.0); absent: as it began (ArenaPublic) */ hours?: TimeKind; /** what the server can do: 5 = targets and stops of an open position (0.35.0) */ can?: number; /** steps that are not worked out yet, when they are many, else 0; absent: a server from before 0.67.0 */ due?: number; /** points around the price within which a market order takes lots (0.36.0) */ range?: number; /** charges of this competition; null: Zerodha's (0.41.0) */ rates?: ChargeRates | null; /** 0.42.0: the money in the market, ₹: the bots' and the players' (null while roles are hidden) */ pot?: [number, number | null]; /** 0.42.0: traded today (host.ts: turnover), the option book that was asked for, and lots by contract of an expiry */ tv?: number[]; book?: { k: string; b: number[][]; a: number[][] }; chain?: { exp: number; v: Record<string, number> }; /** the step in progress: last price, high, low, lots */ part?: number[]; /** order flow and the book of the minutes from `from` on, of the one in progress, and the book now (0.36.0) */ flow?: { k: number; from: number; f: string[]; h: string[]; now: string; book: string }; until: number | null; ivx: number; /** 0.46.0: what the server knows of the volatility (prices.ts) */ iv?: VolNews | null; touch: [number | null, number | null]; dep: { b: number[][]; a: number[][] }; players: number; mp?: ArenaPublic; days?: DayView[]; today?: { k: number; date: string; prev: number; open: number; bars: number[][]; from: number; steps: string }; again?: boolean; k?: number; from?: number; open?: number; steps?: string; feed?: Feed[]; bn?: number; board?: Row[]; flows?: { k: string; name: string; v: number }[]; bal?: Balance; acct?: AcctView; master?: MasterView; /** an admin (0.56.0): the usual capital of each role, and the requests he may answer */ caps?: Record<Role, number>; asks?: Waiting[] }
export interface Answer { r?: Reply; hello: Hello | null; view?: View | null; /** every competition that this person can see (0.47.0); an older server knows one */ cups: Hello[] }

/** A competition that follows the real market, while that is closed, or while it still waits for its first opening. The calendar says it too, not only the last answer: a page that only shows the sign asks rarely. */
export const resting = (h: Hello, now = Date.now()) => h.st === 'live' && h.hours === 'real' && ((h.until ?? 0) > now || !openNow(defOfCup(h), now));
/** The server speaks of a pause; on the screens it is the market that closes and opens (0.33.1). One place for the words. */
export const WORDS: Record<string, string> = {
  'The Master paused the competition.': 'The Master closed the market.', 'The competition goes on.': 'The market is open again.',
  'Started.': 'The market is open for everybody. Day 1 begins at 09:15.', 'Paused.': 'The market is closed for everybody. Positions, orders and the clock wait.', 'Running again.': 'The market is open for everybody.',
  'The Master paused the competition. Orders are possible again when it goes on.': 'The market is closed. Orders are possible again when it opens.', 'The competition has not started yet.': 'The market is not open yet.',
  'It has already started.': 'The market is open already.', 'It is not running.': 'The market is closed already.', 'It is not paused.': 'The market is open already.',
};
/** Prices in the server's sentences get their comma: 24,085.97. */
const say = (t: string) => WORDS[t] ?? t.replace(/(^|[^\d.,])(\d{2})(\d{3}\.\d\d)(?!\d)/g, '$1$2,$3');
/** Answers name times in the market's own zone; here they become this player's (0.45.0). The news keeps the market's times until it is shown (newsText): he may change his zone. */
const spoken = <T extends Answer>(r: T): T => { const def = defOfCup(r.hello ?? {}); if (r.r?.msg) r.r.msg = zoneText(say(r.r.msg), def.zone, dayAt(def, Date.now())); for (const f of r.view?.feed ?? []) f.text = say(f.text); return r; };
type Full = Answer & Record<string, unknown>;
/** The competitions of both servers: those on Google, and those on the live server (from itself while this screen is connected, else as it told Google last). */
export function both(gate: Gateway, google: Hello[] | null = null): Hello[] { const L = gate.live; if (google) { gate.cups = google; if (L) L.stamp++; } const G = gate.cups; return [...G.filter(h => !h.live), ...(L && L.state === 'on' ? L.cups.map(h => ({ ...h, live: true as const })) : G.filter(h => h.live))]; }
/** The lists of both servers for the start of the terminal (0.49.0): Google says where the live server is, whose list comes over its own connection. It waits ms for that at most. */
export async function askBoth(gate: Gateway, limit: number, ms: number): Promise<Hello[]> { await askArena(gate, {}, limit); if (gate.live) await Promise.race([gate.live.open().catch(() => undefined), new Promise(r => setTimeout(r, ms))]); return both(gate); }
async function askGoogle(gate: Gateway, q: Record<string, unknown>, limit?: number): Promise<Full> {
  const spot = !gate.live && q.m == null && q.cur === undefined && !q.past && !q.open, r = await gate.call<Full & { live?: LiveSpot }>('ar', spot ? { ...q, lt: 1 } : q, limit); if (r.live && !gate.live) { gate.live = new LiveLink(gate, r.live); gate.onLive?.(gate.live); } r.cups = both(gate, r.cups ?? (r.hello ? [r.hello] : [])); return r;
}
async function askLive(L: LiveLink, gate: Gateway, q: Record<string, unknown>, limit?: number): Promise<Full> { const r = await L.ask(q, limit); r.cups = both(gate, null); if (r.hello) r.hello = { ...r.hello, live: true }; return r; }
/** One question about competitions, to the server that knows (0.49.0): the live server for its own, for a new one that shall run there and for its codes; Google for everything else. */
export async function askArena(gate: Gateway, q: Record<string, unknown> = {}, limit?: number): Promise<Full> {
  const c = q.c, m = q.m as Record<string, unknown> | undefined, code = m?.a === 'join' && !!m.code && c == null; if (code && !gate.live && !gate.cups.length) await askGoogle(gate, {}, limit).catch(() => null);      // the first words of a new player: whether there is a live server
  const L = gate.live;
  if (L && !q.past && !q.open) {
    if (m?.a === 'create' ? m.on === 'live' : c != null && (L.has(c) || gate.cups.some(h => h.live && h.id === c))) return spoken(await askLive(L, gate, q, limit));
    if (code) { const r = await askLive(L, gate, q, 8_000).catch(() => null); if (r && !r.none) return spoken(r); }      // whose code it is, only the servers know
  }
  return spoken(await askGoogle(gate, q, limit));
}
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
/** How long a screen waits before it asks again, and how long a request may take before it is sent again (0.47.1). A look takes 1 to 6 seconds; a request may wait 15 for its turn. */
const LOOK_MS = 12_000, SEND_MS = 24_000;
/** The server works out 20,000 steps at most for one look (host.ts: tick). Whoever sees nearly as many at once has a server that is not in the present yet. */
const FULL = 19_000;
/** What stands still in a competition, as this device keeps it (0.68.0, Device.ts): its beginning, and the days that are over. */
export interface CupBase { mp: ArenaPublic; days: DayView[] }
export interface CupShelf { cup(id: string): Promise<CupBase | null>; keepCup(id: string, mp: ArenaPublic, days: DayView[]): Promise<void> }
/** The answer to a screen that has these days already, made whole. null: it does not fit to them (a server that does not know single days, or that went back to an older copy), so everything is asked for. */
function whole(r: Answer, had: CupBase, at: number): Answer | null {
  const v = r.view; if (!v) return r; const n = had.days.length, next = v.days?.[0] ?? v.today;
  if (v.again || (next ? next.k !== n || next.prev !== had.days[n - 1].close : v.steps ? v.k !== n || v.from !== 0 : v.G !== at)) return null;
  return { ...r, view: { ...v, mp: { ...had.mp, name: v.name, ...(v.fx ? { fx: v.fx } : {}) }, days: [...had.days, ...(v.days ?? [])] } };
}
/** One request that changes something. The connection may break on the way, or Google may never answer: it is sent again with the same mark, and the server
 *  does it once. */
export async function sendArena(gate: Gateway, m: Record<string, unknown>, more: Record<string, unknown> = {}): Promise<Answer> {
  const q = { ...more, m: { ...m, rid: rid() } };
  for (let go = 0; ; go++) { try { return await askArena(gate, q, SEND_MS); } catch (e) { const c = (e as GatewayError).code; if (go >= 2 || (c !== 'offline' && c !== 'http' && c !== 'bad_answer' && c !== 'slow')) throw c === 'slow' ? new GatewayError(c, `${/live server/.test((e as Error).message) ? 'The live server' : 'Google'} did not answer. Your request may have been done: look at the list of positions and orders before you send it again.`) : e; await wait(c === 'slow' ? 200 : go ? 4000 : 1200); } }
}

/** Requests about the player's own trading: a refusal is heard (0.38.0). */
const MINE = new Set(['order', 'exit', 'exitAll', 'exits', 'move', 'cancel', 'cancelAll', 'adv', 'ord', 'reverse', 'trail', 'tool']);
/* eslint-disable @typescript-eslint/no-explicit-any */
export class ArenaFeed {
  readonly kind = 'arena' as const;
  status: FeedStatus = 'loading';
  hello: Hello | null = null; /** all of them, this one too */ cups: Hello[] = []; view: View; rows: Row[] = []; flows: { k: string; name: string; v: number }[] = []; feed: Feed[] = [];
  acct: AcctView | null = null; bal: Balance | null = null; master: MasterView | null = null;
  onUpdate: () => void = () => undefined; onSignedOut: () => void = () => undefined;
  /** The market on this screen can no longer be continued: load it again. Since 0.66.2 only when the server stays behind this screen, or when its picture does not fit: what a screen has missed is put in its place here. */
  onRebuild: () => void = () => undefined;
  /** News for the player: something that happened to the account, or an announcement to everybody. */
  onNews: (text: string, kind: 'mine' | 'bad' | 'all') => void = () => undefined;
  /** The competition has just ended while this screen was open. */
  onEnd: () => void = () => undefined;
  /** The market of the competition: its hours, and how the server counts sizes there. */
  readonly W: World; private D: number;
  private cur: { G: number; ver: number; fn: number; bn: number; cid: number; F: number; mk: typeof SCREEN; join: 1; bk?: string; ch?: number } = { G: -1, ver: -1, fn: 0, bn: -1, cid: 0, F: -1, mk: SCREEN, join: 1 }; private noteN = -1; private skew = 0; private closed = new Map<number, Closed>();
  private timer: ReturnType<typeof setTimeout> | null = null; private pacer: ReturnType<typeof setInterval> | null = null; private stopped = true; private run = 0; private busy = false; private per = 0; private due = 0;

  /** It was open before in this visit and is on the screen again (0.66.0): what it shows is from then, until the first answer. Meanwhile no order can be sent. */
  catching = false;
  /** It goes on from where it stood. */
  back() { this.catching = true; this.behind = false; this.view = { ...this.view, due: this.tells ? 0 : undefined }; }
  /** It can: since 0.66.2 what it missed goes behind what it shows, however long it waited. (Before, only until the market day was over.) */
  goesOn() { return this.view.st !== 'ended' && this.status !== 'error'; }
  /** The server is still working out the time when nobody was here (0.66.2). A market on Google does that while somebody looks, two or three market days with every look. Until 0.66.1 the screen missed the
   *  end of a day each time and the whole terminal was opened again, for minutes. Now it keeps what it shows, says so, and looks on without candles until the server is there. */
  behind = false;
  /** It says itself how far behind it is, and sends the days that a screen lacks (Darbaan 19, 0.67.0): then the chart goes on while the server catches up. */
  private get tells() { return this.view.due != null; }
  /** Where the server was with its last answer, and when; and whether it moved with it: then the next look comes at once, else somebody else's look is moving it. */
  private spot = { G: -1, now: 0 }; private moves = false;
  /** How often in a row the server was behind this screen. */
  private lag = 0;
  /** The next look asks for the whole picture. */
  private get whole() { return this.cur.G === -1; }
  /** The last step that this screen has. */
  private get have() { const n = this.eng.next; return n.day * this.D + n.step; }
  /** The server went back to its last copy: it comes to the same market again, so this screen waits for it. */
  private early(): false { if (++this.lag > 8) { this.lag = 0; this.onRebuild(); } return false; }
  /** This screen misses something, usually the end of a market day. What is on it stays; the rest is asked for at once and goes behind it (join). */
  private missed(v: View): false {
    if (!this.behind && v.G < this.have) return this.early(); const moved = v.G - this.spot.G, due = (v.now - this.spot.now) * this.view.speed / 3000; this.catching = true; this.moves = moved > 0; if (moved) this.spot = { G: v.G, now: v.now };
    this.view = { ...this.view, G: v.G, now: v.now, st: v.st === 'ended' ? this.view.st : v.st, until: v.until, speed: v.speed, players: v.players }; this.skew = v.now - Date.now();      // that it is over comes with the whole picture (onEnd)
    this.behind = v.st === 'live' && (v.until ?? 0) <= v.now && (moved > due + 1_500 || moved >= FULL || (this.behind && moved <= 0)); if (!this.behind) { this.cur.G = -1; if (this.link && this.follower) this.link.follow(this.follower); } return false;
  }
  /** The whole picture for a market that is on the screen already. */
  private join(days: DayView[], today: Today | undefined) {
    const n = this.eng.rewind(), rest = <T>(k: number, bars: T[]) => (k === n.day ? bars.slice(n.minutes) : bars);
    for (const d of days) if (d.k >= n.day) this.eng.addBars(d.k, rest(d.k, barsOf(d))); if (today && today.k >= n.day) { this.eng.addBars(today.k, rest(today.k, today.bars)); if (today.steps) this.eng.addSteps(today.k, today.from, today.open, today.steps); }
    const mk = this.src.mk; mk.sync(); mk.touched(mk.M.length - (this.eng.candles.length - n.at));
  }
  /** The line to the live server, for a competition that runs there (0.49.0). */
  private link: LiveLink | null = null; private follower: Follower | null = null;
  constructor(private gate: Gateway, readonly eng: TapeEngine, readonly src: SimSource, readonly mp: ArenaPublic, readonly device: string, /** this person's own id in the ranking */ public uid: string, first: Answer) {
    this.view = first.view!; src.priceStep = 1; this.W = worldOf(mp); this.D = this.W.DAY * SPC; if (!this.W.inr) src.largest = largestOrder(mp.market, mp.fx?.lot);
    src.remote = { place: o => this.order({ a: 'order', o: { ...o, inst: instToServer(o.inst, src.mk.LIVE0) } }), cancel: id => this.order({ a: 'cancel', id }), exit: (key, lots) => this.order({ a: 'exit', key: this.serverKey(key), ...(lots ? { lots } : {}) }) };
    if ((this.view.can ?? 0) >= 6) src.remote.exitAll = cancel => this.order({ a: 'exitAll', cancel });
    if ((this.view.can ?? 0) >= 5) { src.remote.exits = (key, e) => this.order({ a: 'exits', key: this.serverKey(key), ...e }); src.remote.move = (id, e) => this.order({ a: 'move', id, ...e }); }
    if ((this.view.can ?? 0) >= 7) src.remote.adv = { list: () => this.acct?.adv ?? [], send: m => this.order(m) };
    const L = src.mk.LIVE0, own = (k: string) => (k === 'FUT' ? k : this.serverKey(k));
    src.shared = {      // 0.42.0: what only the server knows: traded value, the books, lots by contract
      tv: null, book: k => (k === 'FUT' ? this.dep() : this.view.book?.k === own(k) ? this.view.book : null), chain: e => (this.view.chain?.exp === e - L ? this.view.chain.v : null),
      look: x => { const c = this.cur, was = c.bk + ' ' + c.ch; if (x.bk !== undefined) { if (x.bk) c.bk = own(x.bk); else delete c.bk; } if (x.ch !== undefined) { if (x.ch != null) c.ch = x.ch - L; else delete c.ch; } if ((this.view.can ?? 0) >= 9 && was !== c.bk + ' ' + c.ch && (c.bk || c.ch != null) && !this.stopped) { if (this.link) this.link.look({ bk: c.bk ?? null, ch: c.ch ?? null }); else void this.poll(); } }
    };
    if (this.W.prints) src.mk.prints(() => (eng.waiting ? eng.step * 15 : this.view.G * 15 + (this.view.part?.[4] ?? 0)));      // 0.51.0: where the options traded last follows from the server's own beat
    this.link = first.hello?.live ? gate.live : null; this.take(first, true); this.latest(); this.catching = this.behind;
  }
  /** Loads the whole market of the competition this person is in. */
  static async open(gate: Gateway, device: string, uid: string, /** which competition; absent: the one this person is in */ id?: string, /** its five years of candles take a quarter of a second: nobody waits for them now, so they can wait for a quiet moment (0.66.0) */ quiet?: () => Promise<void>, /** ms; now and then Google keeps a question for minutes */ limit = 25_000, /** only to have it in the memory: nobody is there yet (0.67.0) */ peek = false, /** this device has the days that are over (0.68.0): only what is new is asked for */ shelf: CupShelf | null = null): Promise<ArenaFeed | null> {
    const ask = (G: number) => askArena(gate, { ...(id ? { c: id } : {}), cur: { G, ver: -1, fn: 0, bn: -1, cid: 0, mk: SCREEN, join: 1, ...(peek ? { peek: 1 } : {}) } }, limit), had = id && shelf ? await shelf.cup(id).catch(() => null) : null, at = had ? had.days.length * worldOf(had.mp).DAY * SPC : -1;
    const r = (had && whole(await ask(at), had, at)) ?? await ask(-1); if (!r.view?.mp) return null; await quiet?.(); const mp = r.view.mp, eng = tapeFor(mp.price0, mp);
    const feed = new ArenaFeed(gate, eng, new SimSource(mp.hseed, undefined, { engine: eng, histEnd: historyEnd(mp.start, mp.market), endPrice: mp.price0, long: true, prices: worldOf(mp).prices, spread: worldOf(mp).spread }, undefined, mp.market && mp.fx ? { def: MARKETS[mp.market], fx: mp.fx } : defOfCup(mp).index ? { def: defOfCup(mp) } : undefined), mp, device, uid, r);
    if (shelf) { feed.shelf = shelf; feed.onShelf = had?.days.length ?? 0; feed.shelve(r.view.days ?? []); } return feed;
  }
  private shelf: CupShelf | null = null; /** so many of its days lie there */ private onShelf = 0;
  /** Days that are over go to this device: the next opening does not ask for them again. */
  private shelve(days: DayView[]) { const l = days.filter(d => d.k >= this.onShelf); if (!this.shelf || !l.length || l[0].k !== this.onShelf) return; this.onShelf += l.length; void this.shelf.keepCup(this.mp.id, this.mp, l).catch(() => { this.shelf = null; }); }
  get name() { return this.view.name; }
  /** It runs on the live server: milliseconds to there and back (null: not measured yet); undefined: it runs on Google. */
  get ms(): number | null | undefined { return this.link ? this.link.rtt : undefined; }
  /** The roles with their limits in this market, in lots; and its name. */
  get roles() { return rolesOf(this.mp.market, this.mp.fx?.lot, this.mp.gen); }
  get symbol() { return this.W.name; }
  get dev() { return this.acct?.dev ?? null; }
  /** Orders are possible now. */
  get open() { return this.view.st === 'live' && this.view.until == null && this.view.G % this.D !== 0 && this.status !== 'error' && !this.catching; }
  serverKey(key: string) { const [e, K, t] = key.split('|'); return t ? `${Number(e) - this.src.mk.LIVE0}|${K}|${t}` : key; }

  // ---------------------------------------------------------------- requests
  async send(m: Record<string, unknown>): Promise<Reply> {
    try { const r = await sendArena(this.gate, { ...m, dev: this.device }, { ...(this.link ? {} : { cur: this.sight }), c: this.mp.id }); if (this.take(r)) this.playAll(); this.status = 'on'; this.onUpdate(); if (r.r && !r.r.ok && MINE.has(String(m.a))) this.src.onRefused?.(); return r.r ?? { ok: false, msg: 'No answer.' }; }
    catch (e) { if ((e as GatewayError).code === 'signed_out') { this.stop(); this.onSignedOut(); } return { ok: false, msg: (e as Error).message }; }
  }
  private async order(m: Record<string, unknown>): Promise<OrderResult> { const r = await this.send(m); return { ok: r.ok, message: r.msg ?? null }; }

  // ---------------------------------------------------------------- what the server says
  /** Sizes come in the smallest order of the market (NAS100: tenths of a lot); every screen reads lots. */
  private lots(q: number) { return this.W.parts === 1 ? q : Math.round(q / this.W.parts * 1e4) / 1e4; }
  dep() { const k = this.W.parts, f = (a: number[][]) => a.map(([p, q]) => [p, q >= 10 * k ? Math.round(q / k) : q / k]), d = this.view.dep; return k === 1 ? d : { b: f(d.b), a: f(d.a) }; }
  private mine(a: AcctView): AcctView {
    if (this.W.parts === 1) return a; const u = (q: number) => this.lots(q), A = JSON.parse(JSON.stringify(a)) as AcctView, S = A.state as unknown as { pos: Record<string, any>; orders: any[]; closed: any[]; trades: any[] }, rate = this.mp.fx!.rate;
    for (const p of Object.values(S.pos)) p.q = u(p.q); for (const o of S.orders) for (const k of ['qty', 'lots', 'all', 'done', 'val']) if (o[k] != null) o[k] = u(o[k]);
    for (const c of S.closed) { c.qty = u(c.qty); c.lots = u(c.lots); c.usd = Math.round(c.gross / rate * 100) / 100; c.rate = rate; } for (const t of S.trades) { t.qty = u(t.qty); for (const f of t.fills ?? []) f[1] = u(f[1]); }
    for (const x of A.adv ?? []) for (const k of ['lots', 'done', 'val', 'show', 'now', 'base'] as const) if (x[k] != null) x[k] = u(x[k]!); const q = A.tool?.mm; if (q) { q.size = u(q.size); q.max = u(q.max); } return A;
  }
  /** What a look asks for: what is new since the last one; while the server catches up nothing but where it is. */
  private get sight(): typeof this.cur & { quick?: true } { return this.behind && !this.tells ? { ...this.cur, G: -2, ver: -2, fn: 1e9, quick: true } : this.cur; }
  /** True: what the screen has now is the present. */
  private take(r: Answer, first = false): boolean {
    if (r.cups) this.cups = r.cups; if (r.hello !== undefined) this.hello = r.hello ?? (this.hello && { ...this.hello, st: 'ended' }); const v = r.view; if (!v) return true;      // it is over and another one has its place: what is on the screen stays
    if (v.again || (this.behind && !this.tells)) return this.missed(v); if (v.days && !first && v.G < this.have) return this.early(); this.lag = 0; if (v.G !== this.spot.G) this.spot = { G: v.G, now: v.now };
    const { feed, board, flows, acct: acct0, bal, master, days, today, flow, ...rest } = v, pub = { ...rest, part: v.part }, over = !first && v.st === 'ended' && this.view.st !== 'ended'; this.view = { ...this.view, due: undefined, ...pub } as View; this.skew = v.now - Date.now(); if (this.tells) this.moves = this.behind = (v.due ?? 0) > 1_500;
    if (days && !first) { try { this.join(days, today); } catch { this.onRebuild(); return false; } this.shelve(days); }
    else { for (const d of days ?? []) this.eng.addBars(d.k, barsOf(d)); if (today) { this.eng.addBars(today.k, today.bars); if (today.steps) this.eng.addSteps(today.k, today.from, today.open, today.steps); } }
    const n = this.eng.next, D = this.D; if (v.steps && v.k != null && v.k * D + (v.from ?? 0) === n.day * D + n.step) this.eng.addSteps(v.k, v.from ?? 0, v.open ?? 0, v.steps);
    this.src.rates = this.view.rates ?? NSE_RATES; if (v.tv && this.src.shared) { this.src.shared.tv = v.tv; if (this.W.inr) this.src.mk.historyFor(v.tv[4]); else { this.eng.ctl.per = v.tv[1]; this.src.mk.historyPer(v.tv[1]); } } this.eng.ivx = v.ivx; if (v.iv !== undefined) this.eng.vs = v.iv; this.eng.touch = v.touch[0] != null && v.touch[1] != null ? [v.touch[0], v.touch[1]] : null;
    if (v.fx && this.src.fx && v.fx.fee !== this.src.fx.fee) this.src.setMoney({ fee: v.fx.fee }, true); if (first || days) this.src.advance(this.eng.waiting);
    if (flow) { const b = flow.k * this.W.DAY + flow.from; flow.f.forEach((t, i) => this.eng.setFlow(b + i, t, flow.h[i])); this.cur.F = b + flow.f.length; this.eng.flowNow = { at: this.cur.F, foot: flow.now }; this.eng.book = this.eng.heat(openHeat(flow.book)); }
    const at = this.eng.next; this.cur.G = at.day * D + at.step;
    if (feed?.length) { this.cur.fn = feed[feed.length - 1].n; this.feed = [...this.feed, ...feed].slice(-200); if (!first) for (const f of feed.slice(-3)) if (f.k === 'ctl' || f.k === 'comp' || f.k === 'margin') this.onNews(this.newsText(f), 'all'); }
    if (board) { this.cur.bn = v.bn!; this.rows = board; } if (flows) this.flows = flows; if (master) this.master = this.W.parts === 1 ? master : { ...master, players: master.players.map(p => ({ ...p, held: { ...p.held, fut: this.lots(p.held.fut) } })) };
    if (bal) { this.bal = bal.take == null ? bal : { ...bal, take: this.lots(bal.take) }; this.src.remoteFree = bal.free; }
    if (acct0) {
      const acct = this.mine(acct0); for (const c of acct.state.closed) this.closed.set(c.id, c); this.cur.ver = acct.ver; this.cur.cid = Math.max(0, acct.state.cid - 1); this.acct = acct;
      const state = { ...acct.state, closed: [...this.closed.values()].sort((a, b) => b.id - a.id) }; this.src.applyRemote(accountToLocal(state, this.src.mk.LIVE0, this.W.DAY), this.mp.lot, acct.cap);
      if (acct.note && acct.note.n !== this.noteN) { if (this.noteN >= 0 || !first) this.onNews(acct.note.text, acct.note.bad ? 'bad' : 'mine'); this.noteN = acct.note.n; } else if (this.noteN < 0) this.noteN = 0;
    }
    if (over) this.onEnd(); return true;
  }
  private playAll() { if (this.eng.waiting) this.src.advance(this.eng.waiting); this.per = 0; this.latest(); this.catching = this.behind; }
  /** Everything that has arrived was played: now the price of the step in progress. */
  private latest() { const p = this.view.part; if (this.eng.waiting) return; if (p && this.view.G === this.src.steps) this.eng.setPart(p); this.src.refresh(); const i = this.eng.applyFlow(); if (i != null) { this.src.mk.touched(this.src.mk.idxOfG(this.src.mk.LIVE0 * this.W.DAY + i)); this.src.refresh(); } }
  /** The live server: what is new, as it happens. */
  private stamp = -1;
  private pushed(view: View, hello: Hello | null | undefined) { if (this.link && this.link.stamp !== this.stamp) { this.stamp = this.link.stamp; this.cups = both(this.gate); } const now = this.take(spoken({ hello: hello ? { ...hello, live: true } : this.hello, view, cups: this.cups })); if (!now) { this.onUpdate(); return; } if (this.view.st === 'ended') this.status = 'stopped'; else this.status = 'on'; this.playAll(); this.onUpdate(); }
  async poll() {
    if (this.link) return; if (this.busy) return; this.busy = true;
    try {
      const r = await askArena(this.gate, { cur: this.sight, c: this.mp.id }, this.whole ? SEND_MS : LOOK_MS), now = this.take(r); this.status = this.view.st === 'ended' ? 'stopped' : 'on'; if (!now) { this.onUpdate(); return; }
      const n = this.eng.waiting; if (n <= 1 || this.catching || document.visibilityState === 'hidden') this.playAll(); else { this.per = Math.min(3000 / this.view.speed, 2300 / n); this.due = performance.now(); }       // several steps came at once: they are played one after the other until the next answer
      this.onUpdate();
    } catch (e) { if ((e as GatewayError).code === 'signed_out') { this.stop(); this.onSignedOut(); return; } this.status = 'error'; this.onUpdate(); }
    finally { this.busy = false; }
  }
  private pace() { if (!this.per || !this.eng.waiting) return; const now = performance.now(); let n = 0; while (this.due <= now && n < this.eng.waiting) { this.due += this.per; n++; } if (n) { this.src.advance(n); if (!this.eng.waiting) { this.per = 0; this.latest(); } } }

  start(visibleMs = 2500, hiddenMs = 15_000) {
    if (!this.stopped) return; this.stopped = false;
    if (this.link) {
      let off: ReturnType<typeof setTimeout> | null = null; const f: Follower = { id: this.mp.id, cur: () => this.cur, take: (v, h) => this.pushed(v, h), gone: () => { this.status = 'stopped'; this.onUpdate(); }, line: on => { if (off) clearTimeout(off); off = null; if (!on) off = setTimeout(() => { if (this.stopped) return; this.status = 'error'; this.onUpdate(); }, 1_500); } };      // a break of a second is not worth a word
      this.follower = f; this.link.follow(f); return;
    }
    this.pacer = setInterval(() => this.pace(), 60); const my = ++this.run, gone = () => this.stopped || this.run !== my;      // left and opened again while an answer was on its way: the round of before ends there
    const loop = async () => { if (gone()) return; await this.poll(); if (gone()) return; const st = this.view.st; this.timer = setTimeout(loop, this.status !== 'error' && (this.behind || this.whole) ? (this.whole || this.moves ? 200 : 1_500) : document.visibilityState === 'hidden' ? hiddenMs : st === 'ended' ? 30_000 : this.filling || this.eager > 0 ? 400 : visibleMs); };      // while it is closed too: when the Master opens the market, it opens on every screen within seconds
    document.addEventListener('visibilitychange', this.wake); this.timer = setTimeout(loop, this.catching ? 0 : 600);
  }
  /** So many parts of the screen need fresh prices now (the price ladder). */
  eager = 0;
  /** An order is filling now: the screen looks again soon, so its progress moves. */
  private get filling() { return this.view.st === 'live' && !!this.acct?.state.orders.some(o => o.type === 'MKT' || o.hot); }
  /** Back on this screen: look at once. */
  private wake = () => { if (document.visibilityState === 'visible' && !this.stopped) void this.poll(); };
  stop() { this.stopped = true; if (this.follower) this.link?.leave(this.follower); this.follower = null; if (this.timer) clearTimeout(this.timer); if (this.pacer) clearInterval(this.pacer); this.timer = null; this.pacer = null; document.removeEventListener('visibilitychange', this.wake); }

  /** A line of the news with its times as this player reads them (0.45.0). */
  newsText(f: Feed) { return zoneText(f.text, this.W.def.zone, this.W.date(Math.floor((f.step ?? this.view.G) / this.W.steps))); }
  /** Its time now; a server before version 12 cannot change it. */
  get time(): TimeKind { return this.view.hours ?? (this.mp.hours === 'real' ? 'real' : 'own'); }
  /** It opens and closes with the real market. */
  get real() { return this.time === 'real'; }
  /** "Thu 24 Dec, 20:00": when the next market day opens, in the time this player reads. With real hours that moment itself, else the time on the market's own clock (0.44.1). */
  nextOpen() { const v = this.view; if (v.until == null) return ''; const u = this.real ? v.until : openMs(this.W.def, this.W.date(Math.floor(v.G / this.W.steps))), w = wallOf(shownZone(), u); return `${WD[w.wd]} ${dateText(u)}, ${clockText(u)}`; }
  opensText() { const t = this.nextOpen(); return t && `${t} (${cityOf(shownZone())} time)`; }
  /** Milliseconds until the next market day opens (between two days). */
  toOpen() { return this.view.until == null ? null : Math.max(0, this.view.until - (Date.now() + this.skew)); }
  label(): { state: 'live' | 'closed' | 'wait'; text: string; extra?: string } {
    const v = this.view; if (this.status === 'error') return { state: 'closed', text: 'RECONNECTING…' }; if (this.behind) return { state: 'wait', text: `CATCHING UP · ${this.toGo || 'day ' + this.dayNow}` }; if (this.catching) return { state: 'wait', text: 'UPDATING…' }; if (v.st === 'lobby') return { state: 'wait', text: 'Not open yet' }; if (v.st === 'paused') return { state: 'closed', text: 'CLOSED by the Master' }; if (v.st === 'ended') return { state: 'closed', text: 'COMPETITION OVER' };
    if (v.until != null && this.real) return { state: 'closed', text: `MARKET CLOSED · opens ${this.nextOpen()}` };
    if (v.until != null) { const s = Math.ceil((this.toOpen() ?? 0) / 1000); return { state: 'closed', text: `CLOSED · ${this.nextOpen()} · in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }; }
    return { state: 'live', text: 'LIVE', extra: v.speed > 1 ? v.speed + 'x' : '' };
  }
  /** "12 days to go", when the server says it. */
  private get toGo() { const n = Math.round((this.view.due ?? 0) / this.D); return this.view.due == null ? '' : n > 1 ? `${n} days to go` : 'nearly there'; }
  /** The market day that the server is in, counted from 1. */
  get dayNow() { return Math.floor(this.view.G / this.D) + 1; }
  /** What the Master handed to this player (0.56.0). */
  get adm(): Control[] { return this.view.st === 'ended' || !this.hello?.me ? [] : this.acct?.adm ?? []; }
  /** Why no order can be sent now. */
  get closedText(): string {
    if (this.status === 'error') return 'Reconnecting… Orders wait until the server answers.'; if (this.behind) return `Nobody was here for a while, and this market goes on without anybody. The server is working out what happened since then: it is at day ${this.dayNow} now${this.toGo && ', ' + this.toGo}. Then orders are possible.`; if (this.catching) return 'Bringing this market up to now… Orders are possible in a moment.'; const v = this.view;
    if (!this.hello?.me) return this.hello?.out === 'removed' ? 'The Master removed you from this competition. You can still watch it.' : 'You manage this competition but do not play in it. Give yourself a role in Master Control to trade.';
    return v.st === 'lobby' ? 'The market is not open yet. It opens for everybody in the same moment.' : v.st === 'paused' ? 'The market is closed. Positions and orders stay as they are; it opens again for everybody in the same moment.' : v.st === 'ended' ? 'This competition is over.' : v.until != null ? (this.real ? `The ${this.W.name} market is closed. It opens ${this.opensText()}.` : `The ${this.W.name} market is closed. The next day opens ${this.opensText()}, in a moment.`) : 'The market opens in a moment.';
  }
}
export type { Closed, Feed, Row, Tools };
