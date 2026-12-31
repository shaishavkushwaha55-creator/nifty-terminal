// One visit of a signed-in person (0.66.0): the connection to Google, the documents, what this device keeps, and the markets that were open in it.
//
// Before, every change between SIM and MULTI began like the first opening of the terminal: four questions to Google (two to three seconds), one more for the competition, and the SIM
// market worked out anew. Now a visit begins once. A change of the market takes what is here: the documents, which live sync keeps fresh, the list of the competitions, and the market
// itself when it was open before; only what is new comes from the server, while its chart is on the screen already.
import { Keeper } from '../core/data/Keeper';
import { AT_ONCE, CALM, FAR, Left, workOut, type Calm } from '../core/data/workOut';
import { SimSource } from '../core/data/SimSource';
import { ArenaFeed, askBoth, both, sendArena, type Hello } from '../core/arena/ArenaFeed';
import { canOpen, forgetLive, lastCup, noteCup, pickCup, saveCup, savedLive } from '../core/arena/cups';
import { cupStamp } from '../core/arena/past';
import { worldKey } from '../core/journal';
import { AWAY } from '../core/live/LiveLink';
import { FX_KEYS, MARKETS, defOf, fxPrefsOf, type MarketId } from '../core/markets';
import { MultiFeed, type MpPublic } from '../core/mp/MultiFeed';
import { TapeEngine } from '../core/mp/TapeEngine';
import { tradingBefore } from '../core/mp/tape';
import { REAL_PRICES, REAL_SIZE, REAL_SPREAD, SMART_DEFAULTS } from '../core/sim/lab';
import { Device, isHeld } from '../core/storage/Device';
import { APP_VERSION, loadDoc } from '../core/storage/docs';
import { Gateway, GatewayStore, whoAmI, type Profile, type SavedLogin } from '../core/storage/Gateway';
import { LiveSync } from '../core/storage/LiveSync';
import { BrowserOutbox, type Outbox } from '../core/storage/Outbox';
import { PATHS, SETTINGS, SIM_LIVE, SIM_WORLD, worldPath, type SettingsV2, type SimWorldV2 } from '../core/storage/schemas';
import { MemoryStore, openBestStore, type Envelope, type Store } from '../core/storage/Store';
import { SyncStore, type Arrival, type RemoteStore } from '../core/storage/SyncStore';
import { sawNifty } from './MarketMenu';

/** Which market this device shows: the private simulator or a shared Multiplayer market (remembered per device). */
export type MarketMode = 'sim' | 'multi';
/** What a screen begins with. */
export interface Boot { store: Store; settings: SettingsV2; world: SimWorldV2; src: SimSource; notice: string | null; drive: string | null;
  /** How many changes of the last visit had not reached Google Drive: they were on this device and go up now (0.33.0). */
  late?: number;
  /** Multiplayer (0.21.0): the shared market from the gatekeeper; null in the private Sim market. */
  multi?: MultiFeed | ArenaFeed | null;
  /** This browser keeps the private market, so that it opens at once the next time (0.66.0). */
  device?: Device | null;
  /** The visit that this screen belongs to (0.66.0): its store and its live sync go on when the screen is closed. null inside Claude. */
  visit?: Visit | null;
  /** This screen comes from what the device kept (0.66.0): what Google has is on its way. Until then nothing is saved, and the private market does not go on. */
  early?: Promise<Arrival> | null;
  /** The private market as he left it in this visit (0.66.0): running or paused, and how fast. The screen writes it down, and the next screen of this market begins with it. */
  run?: { on: boolean; speed: number } | null }

/** Which market SIM shows (0.43.0): saved with the settings, so every device opens the same one. */
export const marketOf = (s: SettingsV2): MarketId => (s.market && s.market in MARKETS ? s.market : 'nifty');
/** A new SIM market: smart bots in the size of the real market. */
export const FRESH = (m: MarketId) => (m === 'nifty' ? { ...SMART_DEFAULTS, ...REAL_SIZE, ...REAL_PRICES, ...REAL_SPREAD } : { ...SMART_DEFAULTS });
export const simOf = (seed: number, m: MarketId, w: Pick<SimWorldV2, 'fx' | 'late' | 'mean'>, later = false) => (m === 'nifty' ? (sawNifty(!!w.late), new SimSource(seed, undefined, null, undefined, w.late ? { def: defOf(m, w.late, w.mean) } : undefined, later)) : new SimSource(seed, undefined, null, undefined, { def: MARKETS[m], fx: fxPrefsOf(w.fx, MARKETS[m]) }, later));
/** A NIFTY market that begins now has the hours of today (0.60.0) and the settlement of the exchange (0.62.0). One that runs keeps what it began with. */
export const AS_TODAY: Pick<SimWorldV2, 'late' | 'mean'> = { late: true, mean: true };
/** The name of a private market on this device (0.66.0): its seed and when it was started, and by which hours and rules it goes. */
export const keptName = (m: MarketId, w: Pick<SimWorldV2, 'seed' | 'createdAt' | 'late' | 'mean'>) => `${m}${w.late ? '-late' : ''}${w.mean ? '-mean' : ''}/${worldKey(w.seed, w.createdAt)}`;

/** SIM as it is in this store. was: the same market from before in this visit; it goes on when it still is the one that is saved. calm: how something that takes seconds is done. */
async function openSim(store: Store, device: Device | null, was: SimSource | null = null, calm: Calm = CALM): Promise<Boot> {
  const s = await loadDoc(store, SETTINGS, PATHS.settings), market = marketOf(s.data), w = await loadDoc(store, SIM_WORLD, worldPath(market));
  if (market !== 'nifty') { w.data.market = market; w.data.fx = fxPrefsOf(w.data.fx ?? s.data.fx?.[market], MARKETS[market]); }      // the rate and the rules it starts with stay
  if (w.status === 'new' && market === 'nifty') Object.assign(w.data, AS_TODAY);
  // meanwhile another device may have moved it, or changed something in it: it goes along, or it is opened anew
  const behind = was ? w.data.steps - was.steps : 0; if (behind > AT_ONCE && behind <= FAR) await calm.long(); const on = was && w.status === 'ok' && behind <= FAR && was.follow(w.data.steps, w.data.actions || []) === 'ok' ? was : null; if (on) { on.setCapital(s.data.paper.capital); if (w.data.fx && on.fx && FX_KEYS.some(k => k !== 'volume' && w.data.fx![k] !== on.mk.fx[k])) on.setMoney(w.data.fx, true); }
  const src = on ?? await workOut(later => { const x = simOf(w.data.seed, market, w.data, later); x.setCapital(s.data.paper.capital); return x; }, w.data.steps, w.data.actions || [], device, keptName(market, w.data), calm); src.restorePaper(w.data.paper);      // paper positions, orders and closed trades
  const { data: at } = await loadDoc(store, SIM_LIVE, PATHS.live);    // the market is saved whole every few seconds, where it is much more often: on from there (0.33.0)
  if (at.k === worldKey(w.data.seed, w.data.createdAt) && at.a === src.actions.length) { if (at.steps - src.steps > 4_000) await src.replayCalmly(at.steps, [], undefined, calm.rest); else src.catchUp(at.steps); }
  if (!src.actions.length) src.setControls(FRESH(market));   // a new market starts with smart bots, in the size of the real one
  let notice: string | null = null;
  if (s.status === 'migrated' || w.status === 'migrated') notice = 'Saved data was upgraded to the new version. The original was kept as a backup.';
  if (s.status === 'newer' || w.status === 'newer') notice = 'Some saved data was created by a newer version of the terminal. It is shown read-only and will not be overwritten.';
  if (device) void Promise.all((Object.keys(MARKETS) as MarketId[]).map(async m => { const d = m === market ? w.data : (await store.get<SimWorldV2>(worldPath(m)))?.data; return d ? keptName(m, d) : ''; })).then(l => device.onlyMarkets(l.filter(Boolean))).catch(() => undefined);      // what another market left here goes
  return { store, settings: s.data, world: { ...w.data, steps: src.steps, actions: src.actions }, src, notice, drive: null, device };
}
/** Inside Claude: Google Drive through the Sheets connector (or this browser alone), with a whole copy in this browser. */
export async function openInClaude(remote: RemoteStore | null, driveError: string | null, me: string): Promise<Boot> {
  const here = await openBestStore(), store: Store = remote ? new SyncStore(here, remote, null) : here, late = store instanceof SyncStore ? await takeBack(store, me) : 0; return { ...await openSim(store, null), drive: driveError, late };
}

/** What this device had not sent the last time goes on from here (SyncStore.restore). Counted for the user: what he did himself, not where the running market was, and not what he did seconds ago:
 *  whoever reloads the page right after a step of a replay had this message over its buttons each time (0.64.0). */
const JUST_NOW = 20_000;
async function takeBack(store: SyncStore, me: string): Promise<number> {
  const worlds = (Object.keys(MARKETS) as MarketId[]).map(worldPath), account = async (from: Store, path: string) => { const st = (await from.get<SimWorldV2>(path))?.data.paper?.state as { nid?: number; cid?: number; pos?: unknown; orders?: unknown } | undefined; return st ? JSON.stringify([st.nid, st.cid, st.pos, st.orders]) : ''; };
  const before = await Promise.all(worlds.map(p => account(store.remote, p))), up = await store.restore(me), waited = async (p: string) => !(Date.now() - Date.parse((await store.local.get(p))?.savedAt ?? '') < JUST_NOW); let n = 0;
  for (const p of up) if (!p.startsWith('sim/') && await waited(p)) n++;
  for (const [i, p] of worlds.entries()) if (up.includes(p) && before[i] !== await account(store.local, p) && await waited(p)) n++; return n;
}

/** Until he has not moved the mouse, scrolled or typed for a moment. */
const stillness = () => new Promise<void>(done => {
  let last = Date.now(); const began = last, on = ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const, h = () => { last = Date.now(); }; for (const e of on) window.addEventListener(e, h, { passive: true, capture: true });
  const t = setInterval(() => { const now = Date.now(); if (now - last < 1_200 && now - began < 60_000) return; clearInterval(t); for (const e of on) window.removeEventListener(e, h, { capture: true }); done(); }, 200);
});
const codeOf = (e: unknown) => (e as { code?: string } | null)?.code, SILENT = 'Google did not say which competitions run. This happens now and then; the market itself goes on.';
export class Visit {
  readonly gate: Gateway; readonly remote: GatewayStore; store: SyncStore | null = null; live: LiveSync | null = null; device: Device | null = null;
  profile: Profile | null = null; /** the older kind of Multiplayer market, when one runs */ mp: MpPublic | null = null; /** he asked for that one */ older = false;
  /** Google said which competitions there are. */ known = false; /** the one that shall open */ wanted: string | null = null; /** a competition runs that he is not in yet: the window to join it comes up */ invited = false;
  /** the start is done: there is a screen, and it can be changed */ started = false; /** the screen that he sees; the app says it (put), because one that comes too late is not shown */ now: Boot | null = null;
  over = false; private boxed: Promise<Outbox | null> = Promise.resolve(null); private kept: Promise<Device | null> = Promise.resolve(null);
  /** Markets that were open in this visit and wait in the memory, the last one last: "sim/…" and "cup/…". They stand still, and catch up when they are on the screen again. */ private aside = new Map<string, SimSource | ArenaFeed>(); private runs = new Map<string, Boot['run']>();
  /** me: this device. room: so many markets may wait in its memory beside the one on the screen. */
  constructor(readonly login: SavedLogin, private me: string, private room: number, onCups: (l: Hello[]) => void) {
    this.calm = { long: () => this.onLong(), part: x => { if (!this.over) this.onPart(x); }, rest: async () => { await CALM.rest(); if (this.over) throw new Left('Another start took its place.'); } };
    this.gate = new Gateway(login.url, login.token); this.remote = new GatewayStore(this.gate, me); this.gate.onLive = l => { l.onCups = () => { if (!this.over) onCups(both(this.gate)); }; };
  }
  /** Something begins that takes seconds: the screen says "Opening…" first. */
  onLong: () => Promise<void> = async () => undefined;
  /** How far it is (0.66.1), 0 to 1; null: it is done. */ onPart: (share: number | null) => void = () => undefined;
  /** How a long way is worked out, as long as this visit goes on. */ private readonly calm: Calm;
  /** Every competition that this person can see. */
  get list(): Hello[] { return both(this.gate); }

  // ---------------------------------------------------------------- the start
  /** What Google is asked at the start, all at the same time (0.30.0): it needs two to three seconds for each answer. */
  private ask(multi: boolean, join = '') {
    const { gate, login } = this;
    const who = whoAmI(gate, login.id).catch((e): Profile => { if (codeOf(e) !== 'bad_request') throw e;      /* only a gatekeeper that does not know the question is an old one (0.47.1; before, a broken connection counted too) */ return { id: login.id, uid: 'admin', name: login.id, role: 'admin', version: 2, mustChange: false }; });
    const which = async (): Promise<Hello[] | null> => { for (let go = 0; ; go++) try { return await askBoth(gate, 20_000, multi ? 8_000 : 3_000); } catch (e) { const c = codeOf(e); if (c === 'signed_out') throw e; if (c === 'bad_request') return []; if (go || !multi) return null; } };      // null: Google did not say
    const soon = <T,>(p: Promise<T>, other: T) => (multi ? p : Promise.race([p, new Promise<T>(r => setTimeout(() => r(other), 6_000))]));      // SIM does not wait for what only MULTI needs
    const older = soon(gate.call<{ mp: MpPublic | null }>('mpInfo', {}, 20_000).then(r => (r.mp && r.mp.on ? r.mp : null)).catch(() => null), null), newer = soon(join ? sendArena(gate, { a: 'join', code: join }).then(r => { if (r.r?.ok && r.hello) { saveCup(r.hello.id, r.hello.live); this.wanted = r.hello.id; } return r.cups; }).catch(which) : which(), null);
    return Promise.all([this.remote.fetchAll(), who, older, newer]);
  }
  private know(prof: Profile, mp: MpPublic | null, list: Hello[] | null) { this.profile = prof; this.mp = prof.version >= 3 ? mp : null; this.known = !!list; this.remote.many = prof.version >= 4; if (list) void this.device?.onlyCups(this.list.map(h => h.id)).catch(() => undefined); }
  /** The first opening, and everything anew. join: a code typed at the registration. look: the first screen may come from this device. */
  async start(mode: MarketMode, join = '', look = true): Promise<Boot> {
    const { gate, login, remote } = this, multi = mode === 'multi', boxed = this.boxed = BrowserOutbox.open(login.id), kept = this.kept = Device.open(login.id), asked = this.ask(multi, join); asked.catch(() => undefined);
    // the competition that was open the last time is asked for at once, not after these answers (0.66.0)
    const guess = this.wanted ? { id: this.wanted, live: savedLive(this.wanted) } : lastCup(), first = multi && !join && !this.older && guess && !guess.live ? kept.then(d => ArenaFeed.open(gate, this.me, '', guess.id, undefined, 15_000, false, d)).catch(() => null) : null;
    const box = await boxed, device = this.device = await kept, copy = look && !join && box && device ? await device.first(APP_VERSION).catch(() => null) : null; if (this.over) throw new Error('Another start took its place.');
    const store = this.store = new SyncStore(new MemoryStore(), remote, box), back = () => takeBack(store, this.me); this.live = new LiveSync(gate, remote, store); this.live.listen(null);
    const keep = (docs: Map<string, Envelope>) => void device?.keepAll(APP_VERSION, this.profile!, docs).catch(() => undefined); remote.onHas = l => device?.keepDocs(l);
    if (copy && this.enough(copy.docs, multi)) {
      let done = () => undefined as void; const until = new Promise<void>(r => { done = () => r(); }); remote.begin(copy.docs, isHeld, until); await store.begin(until); this.profile = copy.profile; this.refused = asked.then(() => new Promise<never>(() => undefined), e => e);
      this.early = (async () => { const [docs, prof, mp, list] = await this.again(asked, multi); if (this.over) throw new Error('Another start took its place.'); this.know(prof, mp, list); const r = await store.arrived(isHeld, () => remote.take(docs), back); keep(docs); remote.onAll = keep; this.early = null; done(); return r; })(); this.early.catch(() => undefined);
      const early = this.early; return this.show(await this.market(mode, first), early);
    }
    const [docs, prof, mp, list] = await asked; this.know(prof, mp, list); remote.take(docs); keep(docs); remote.onAll = keep; const late = await back(); return this.show({ ...await this.market(mode, first), late });
  }
  /** Until Google has answered. */ private early: Promise<Arrival> | null = null; /** the first questions got no answer: why */ private refused: Promise<unknown> = new Promise<never>(() => undefined);
  /** The first screen needs, for SIM, his market. A document of an older version is brought to this one by the opening, and that has to be the latest of it: then Google is waited for. */
  private enough(docs: Map<string, Envelope>, multi: boolean) { const s = docs.get(PATHS.settings) as Envelope<SettingsV2> | undefined, w = docs.get(worldPath(s ? marketOf(s.data) : 'nifty')); return (!s || s.version === SETTINGS.version) && (multi || (!!w && w.version === SIM_WORLD.version)); }
  /** Google does not answer: the screen says so, and it is asked again. */
  onSilent: (why: string | null) => void = () => undefined;
  private async again<T extends Awaited<ReturnType<Visit['ask']>>>(asked: Promise<T>, multi: boolean): Promise<T> {
    const slow = setTimeout(() => this.onSilent('Google Drive is slow to answer.'), 8_000);
    for (let go = 0; ; go++) try { const r = await asked; clearTimeout(slow); this.onSilent(null); return r; } catch (e) {
      clearTimeout(slow);
      if (codeOf(e) === 'signed_out' || this.over) throw e; this.onSilent((e as Error).message); const back = new Promise<void>(r => { const h = () => { if (typeof window !== 'undefined') window.removeEventListener('online', h); r(); }; if (typeof window !== 'undefined') window.addEventListener('online', h); setTimeout(h, Math.min(15_000, 2_000 * 2 ** go)); });
      await back; if (this.over) throw e; asked = this.ask(multi) as Promise<T>;
    }
  }

  /** Another market comes on the screen, or the same one once more. anew: what is in the memory of it does not count any more. */
  async open(mode: MarketMode, anew = false): Promise<Boot> {
    const my = ++this.way, calm: Calm = { ...this.calm, rest: async () => { await this.calm.rest(); if (my !== this.way) throw new Left('Another market was chosen.'); } };
    const early = this.early; await this.store!.gather();                    // whoever saves a moment after a change saves it now
    if (this.live?.status === 'unsupported') await this.remote.load();      // a gatekeeper without live sync: only now it is known what other devices did
    this.release(anew); return this.show(await this.market(mode, null, calm), early);
  }
  /** The market that was on the screen waits in the memory, or goes: a phone has no room for it while the next one is worked out (0.66.1). */
  private release(anew: boolean) {
    const was = this.now; this.now = null; if (!was) return; const x = was.multi ?? was.src, k = was.multi ? 'cup/' + was.multi.mp.id : 'sim/' + keptName(was.src.def.id, was.world);
    this.aside.delete(k); this.runs.set(k, was.run); if (!anew && !(x instanceof MultiFeed)) { this.aside.set(k, x); while (this.aside.size > this.room) this.aside.delete(this.aside.keys().next().value!); }
  }
  /** Every opening has its number: one that takes long stops when the next one begins (0.66.1). */ private way = 0;
  /** One that waited, if it did. */
  private take(k: string) { const x = this.aside.get(k) ?? null; this.aside.delete(k); return x; }
  /** early: Google had not answered when this screen was put together: what comes from there goes to it, even when it came in that very moment. */
  private show(b: Boot, early: Promise<Arrival> | null = null): Boot { b.visit = this; b.early = early; if (b.multi?.kind === 'arena') noteCup(b.multi.mp.id, b.multi.hello?.live); return b; }
  /** He is in SIM and nothing else is to be done: the competition that he opened the last time comes into the memory, so that MULTI is there at once as well. */
  async prepare(): Promise<void> {
    const id = this.wanted ?? lastCup()?.id, h = this.list.find(x => x.id === id), idle = () => !this.over && !this.early && !!this.now && !this.now.multi && this.aside.size < this.room; if (!h?.me || h.st !== 'live' || this.aside.has('cup/' + h.id) || !idle()) return;      // it waits there already
    // a market in forward time waits while nobody is in it, and this look must not wake it. Google knows such a look since version 19; one before it counted him in the first of his list anyway. Real time goes on by itself
    const peek = !h.live && this.profile!.version >= 19; if (!peek && !h.live && h.hours !== 'real' && this.list.find(x => !x.live && x.me && x.st !== 'ended')?.id !== h.id) return;
    const f = await ArenaFeed.open(this.gate, this.me, this.profile!.uid, h.id, stillness, undefined, peek, this.device).catch(() => null); if (f && idle()) this.aside.set('cup/' + h.id, f);
  }
  /** A new private market was started on this screen. */
  began(src: SimSource, world: SimWorldV2) { if (!this.now) return; this.now.src = src; this.now.world = world; if (this.device) new Keeper(this.device, keptName(src.def.id, world), src, null); }

  private async market(mode: MarketMode, first: Promise<ArenaFeed | null> | null = null, calm = this.calm): Promise<Boot> {
    let behind: string | null = null; this.invited = false;
    if (mode === 'multi') { const b = await this.multi(first); if (typeof b !== 'string') return b; behind = b || null; }
    const store = this.store!, m = marketOf((await loadDoc(store, SETTINGS, PATHS.settings)).data), w = (await loadDoc(store, SIM_WORLD, worldPath(m))).data, k = 'sim/' + keptName(m, w), b = await openSim(store, this.device, this.take(k) as SimSource | null, calm); b.run = this.runs.get(k); if (behind) b.notice = behind; return b;
  }
  /** The market of a competition; or a word about why it is SIM after all ('': nothing to say). */
  private async multi(first: Promise<ArenaFeed | null> | null): Promise<Boot | string> {
    const gate = this.gate, early = this.early; if (!this.known && early) {      // nobody has said yet which competitions there are; the one from the last time may have answered already
      const f = await Promise.race([first, early.then(() => null, () => null)]); if (f && f.view.st !== 'ended' && canOpen(f.hello, this.profile!.role === 'admin') && (!this.wanted || f.mp.id === this.wanted)) { f.uid = this.profile!.uid; return this.cupBoot(f); }
      const no = await Promise.race([early.then(() => null), this.refused]); if (no) throw no;
    }
    if (!this.known && !this.older && this.started) this.known = await askBoth(gate, 20_000, 8_000).then(() => true, e => { if (codeOf(e) === 'signed_out') throw e; return false; });      // it did not say at the start; now it is asked for that alone
    const prof = this.profile!, mp = this.mp; let list = this.list, h = pickCup(list, this.wanted);
    if (!this.known && !(mp && this.older)) throw new Error(SILENT);
    const L = gate.live, on = () => gate.live?.state === 'on', gone = () => savedLive(this.wanted) && !list.some(x => x.id === this.wanted);
    if (!this.older && L && !on() && (h?.live || gone())) { await Promise.race([L.open().catch(() => undefined), new Promise(r => setTimeout(r, 8_000))]); list = this.list; h = pickCup(list, this.wanted); }      // nobody needed that connection in SIM, and after some quiet minutes it closes by itself
    if (gone() && on()) forgetLive(); else if (!this.older && !on() && (h?.live || gone())) throw new Error(AWAY);      // the chosen one runs there: another competition must not open in its place without a word
    if (canOpen(h, prof.role === 'admin') && !(mp && this.older)) {
      const feed = await this.cup(h!.id, first); if (feed) return this.cupBoot(feed);
      list = this.list; const again = pickCup(list, this.wanted);         // with that answer came the list as it is now
      if (again?.id === h!.id && canOpen(again, prof.role === 'admin')) return `${h!.name} cannot be shown: this page is older than the server. Refresh it (Ctrl + F5). Until then this is your own SIM market.`;      // 0.46.0: the server gives no picture to a page that would show other prices
      h = again; if (canOpen(h, prof.role === 'admin')) { const other = await this.cup(h!.id, null); if (other) return this.cupBoot(other); }
    }
    const runs = !!h && h.st !== 'ended'; if (mp && (this.older || !runs)) return this.tape(mp); this.invited = runs; return '';
  }
  private async cup(id: string, first: Promise<ArenaFeed | null> | null): Promise<ArenaFeed | null> {
    const was = this.take('cup/' + id) as ArenaFeed | null; if (was?.goesOn()) { was.back(); return was; }
    const f = first && await Promise.race([first, new Promise<null>(r => setTimeout(() => r(null), 4_000))]);      // that question may have got lost while the others were answered
    if (f && f.mp.id === id) { f.uid = this.profile!.uid; return f; } return ArenaFeed.open(this.gate, this.me, this.profile!.uid, id, undefined, undefined, false, this.device);
  }
  private async cupBoot(feed: ArenaFeed): Promise<Boot> {
    const s = await loadDoc(this.store!, SETTINGS, PATHS.settings), world: SimWorldV2 = { ...SIM_WORLD.defaults(), seed: feed.mp.hseed, createdAt: cupStamp(feed.mp.id), steps: 0, actions: [] };
    return { store: this.store!, settings: s.data, world, src: feed.src, notice: null, drive: null, multi: feed };
  }
  /** Multiplayer of the older kind (0.21.0): the same settings and drawings, the shared market from the gatekeeper, nothing saved as a world. */
  private async tape(mp: MpPublic): Promise<Boot> {
    const s = await loadDoc(this.store!, SETTINGS, PATHS.settings), eng = new TapeEngine(mp.price0), [y, m, d] = tradingBefore(mp.start).split('-').map(Number);
    const src = new SimSource(mp.hseed, undefined, { engine: eng, histEnd: new Date(y, m - 1, d), endPrice: mp.price0 }); src.setCapital(mp.capital); const feed = new MultiFeed(this.gate, eng, src, mp, this.me); await feed.load();
    return { store: this.store!, settings: s.data, world: { ...SIM_WORLD.defaults(), seed: mp.hseed, createdAt: 'mp-' + mp.created, steps: 0, actions: [] }, src, notice: null, drive: null, multi: feed };
  }

  /** Everything to Google Drive now (before signing out); how many changes did not get there. */
  async settle() { return (await this.store?.settle()) ?? 0; }
  /** Another start takes its place. What is not sent yet is on this device, and the next visit sends it. */
  end(out = false) {
    if (this.over) return; this.over = true; this.live?.stop(); if (out) this.store?.stop(); else this.store?.retire(); this.gate.live?.close(); this.aside.clear(); this.now = null;
  }
  /** Signed out: this device holds nothing of the account any more. How many changes had not reached Google Drive and went with it. */
  async leave(): Promise<number> {
    this.end(true); void this.kept.then(d => d?.clear()).catch(() => undefined); const box = await this.boxed.catch(() => null); if (!box) return 0; const left = (await box.all()).filter(x => !/^sim\/live/.test(x.path)).length; await box.clear(); return left;
  }
}
