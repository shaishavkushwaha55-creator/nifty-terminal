import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { askRates, keptRates, moneyKey, moneyText, showMoney } from '../core/money';
import { type ClosedTrade, SimSource } from '../core/data/SimSource';
import type { Tick } from '../core/data/DataSource';
import { MemoryStore, openBestStore, type Store } from '../core/storage/Store';
import { SheetStore, type McpLike } from '../core/storage/SheetStore';
import { SyncStore, LOCK_PATH, LOCK_STALE_MS, errText, type Lock, type RemoteStore, type SyncState } from '../core/storage/SyncStore';
import { BrowserOutbox, type Outbox } from '../core/storage/Outbox';
import { Seat } from '../core/seat';
import { saveSign } from './saveSign';
import { LiveSync, type LiveChange, type LiveStatus } from '../core/storage/LiveSync';
import { Gateway, GatewayStore, clearLogin, gatewayLink, readLogin, saveLogin, whoAmI, type Profile, type SavedLogin } from '../core/storage/Gateway';
import { MasterControl } from './MasterControl';
import { ModeDialog, type MultiStatus } from './ModeDialog';
import { TapeEngine } from '../core/mp/TapeEngine';
import { MultiFeed, type MpPublic } from '../core/mp/MultiFeed';
import { ArenaFeed, askArena, askBoth, both, sendArena, type Hello } from '../core/arena/ArenaFeed';
import { canOpen, isNews, pickCup, saveCup, savedCup, savedLive } from '../core/arena/cups';
import { AWAY } from '../core/live/LiveLink';
import { ROLES, TURNOVER_1 } from '../core/arena/rules';
import { ArenaPill, ArenaStrip, CompDialog, RoleDialog } from './Arena';
import { CupTime } from './TimeChoice';
import { cupStamp } from '../core/arena/past';
import { inviteFrom } from './Invites';
import { ImportTools } from './ImportTools';
import { mergePack, packCode, packFrom, packIn, packOf, readPack, type PackParts, type ToolPack } from '../chart/toolpack';
import { tradingBefore } from '../core/mp/tape';
import { MpBoardStrip } from './MpBoard';
import { limitsOf } from '../core/calc/guard';
import { Login } from './Login';
import { DRIVE } from '../core/storage/driveConfig';
import { exportAll, importAll, keepDoc, loadDoc, saveDoc, type BackupFile } from '../core/storage/docs';
import { PATHS, SETTINGS, SIM_LIVE, SIM_WORLD, breakMsOf, worldPath, type ReplayDoc, type SettingsV2, type SimLive, type SimWorldV2 } from '../core/storage/schemas';
import { REAL_PRICES, REAL_SIZE, REAL_SPREAD, SMART_DEFAULTS } from '../core/sim/lab';
import { TurnoverLine } from './Market';
import { CupMenu, MarketMenu, sawNifty } from './MarketMenu';
import { FX_KEYS, MARKETS, defOf, fxPrefsOf, type FxPrefs, type MarketId } from '../core/markets';
import { onChart, palette } from '../chart/themes';
import type { Chart } from '../chart/Chart';
import { TopBar, type Place } from './TopBar';
import { Search, type OptionHit } from './Search';
import { RealView } from './RealView';
import { REAL_NIFTY, REAL_PAPER, REAL_WK, useRealMarket } from './real/useRealMarket';
import { RealNifty } from './real/RealNifty';
import { RealDock } from './real/RealDock';
import { BrokerDialog, RealStrip } from './real/RealStrip';
import { RealHub } from '../core/real/RealHub';
import { paperBook } from '../core/real/RealPaper';
import { isOwn } from '../core/real/kept';
import { RealReplay } from '../core/real/RealReplay';
import type { RealSource } from '../core/real/RealSource';
import { intoJournal } from '../core/real/today';
import { dateIn } from '../core/broker/types';
import { BROKERS } from '../core/broker/brokers';
import { expiryFits, type OptionAsk } from '../core/instruments';
import { PastHub } from '../core/past/PastHub';
import { PLANS, plansOf, type PlanId } from '../core/past/plan';
import { spanText } from '../core/past/sets';
import type { PastReplay } from '../core/past/source';
import { AddData } from './past/AddData';
import { PastDock } from './past/PastDock';
import { PastStrip } from './past/PastStrip';
import { PastView } from './past/PastView';
import { usePastBook } from './past/usePastBook';
import { PAST_WK, pastName, pastWk, usePastMarket } from './past/usePastMarket';
import { isLight } from '../chart/look';
import { comboOf, keyOf } from './keys';
import { ChartPanel, chartActions, type SavedLayouts } from './ChartPanel';
import { Dock } from './Dock';
import { Clocks } from './Clocks';
import { SettingsDialog } from './SettingsDialog';
import { createPortal } from 'react-dom';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { drawingMenu } from './chartMenu';
import { GoToDate, Shortcuts } from './Shortcuts';
import { ChartSettings } from './ChartSettings';
import { SimClock } from './SimClock';
import { Splitter } from './Splitter';
import { JOURNAL_START, JournalView, atTrade, keptJournal } from './journal/JournalView';
import { useCups, usePicks, useReal, type Source } from './journal/useBooks';
import { dayOf, pickKey, type BookId } from '../core/book';
import { portfoliosOf } from '../core/portfolio';
import { journalPrefix, plannedStops, worldKey, type JournalEntryV1 } from '../core/journal';
import { replayJournalPrefix, replayTradeId } from '../core/replayJournal';
import { forgetOpen, keepOpen } from '../core/replayLogs';
import { ReplayLogs } from './ReplayLogs';
import { useNotes } from './useJournal';
import type { MarkBook } from './TradeMarks';
import { useDrawings } from './useDrawings';
import { useOwnPatches, usePatchSync } from './usePatchSync';
import { useReplay } from './useReplay';
import { openPnl } from '../core/calc/pnl';
import { usePresets } from './usePresets';
import { magnetModeOf } from './ChartPanel';
import { DEFAULT_STYLE, drawingTitle, newId, drawingsPrefix, presetsPath, type Drawing, type DrawingSet, type DrawStyle, type Folder, type Preset, type ToolKind } from '../chart/drawings';
import { contractOf, contractText, geoOf, sinceFill, whenText } from '../core/patch';
import { AlertEngine, alertPrefsOf, type AlertEvent, type AlertPatch } from '../core/alerts';
import { LineAlerts } from '../core/lineAlerts';
import { keyText, own as ownKeys } from './keys';
import { Front } from './Front';
import { changedSince, openWorkspace, takeWorkspace } from '../core/workspaces';
import { READY_TEMPLATES } from '../chart/look';
import { AlertBell, AlertToasts, sticky, type AlertItem } from './Alerts';
import { soundPrefsOf } from '../core/sounds';
import { HOME_ZONE, showZone } from '../core/time';
import { notifyDesktop, setSounds, sound, unlockAudioOnFirstGesture } from './sound';
import { useCupSounds, useMarginWarning, useScreenSounds, useTradeSounds } from './useSounds';
import type { TicketPreset } from './TradePanel';

const DEFAULT_LAYOUT = { dockWidth: 340, dockOpen: true, chartHeight: 520 };
function useMediaQuery(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const mq = window.matchMedia(q), h = () => setM(mq.matches); mq.addEventListener('change', h); return () => mq.removeEventListener('change', h); }, [q]);
  return m;
}
const iso10 = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

import { clockTime, f2, speedLabel } from './format';

interface Boot { store: Store; settings: SettingsV2; world: SimWorldV2; src: SimSource; notice: string | null; drive: string | null;
  /** How many changes of the last visit had not reached Google Drive: they were on this device and go up now (0.33.0). */
  late?: number;
  /** Multiplayer (0.21.0): the shared market from the gatekeeper; null in the private Sim market. */
  multi?: MultiFeed | ArenaFeed | null }
/** Which market this device shows: the private simulator or the shared Multiplayer market (remembered per device). */
export type MarketMode = 'sim' | 'multi';
/** How the other tab is called where another device would have its name. */
const TAB = 'another tab of this browser';
const MODE_KEY = 'maarg-mode';
/** Which market SIM shows (0.43.0): saved with the settings, so every device opens the same one. */
const marketOf = (s: SettingsV2): MarketId => (s.market && s.market in MARKETS ? s.market : 'nifty');
/** A new SIM market: smart bots in the size of the real market. */
const FRESH = (m: MarketId) => (m === 'nifty' ? { ...SMART_DEFAULTS, ...REAL_SIZE, ...REAL_PRICES, ...REAL_SPREAD } : { ...SMART_DEFAULTS });
const simOf = (seed: number, m: MarketId, w: Pick<SimWorldV2, 'fx' | 'late' | 'mean'>) => (m === 'nifty' ? (sawNifty(!!w.late), new SimSource(seed, undefined, null, undefined, w.late ? { def: defOf(m, w.late, w.mean) } : undefined)) : new SimSource(seed, undefined, null, undefined, { def: MARKETS[m], fx: fxPrefsOf(w.fx, MARKETS[m]) }));
/** A NIFTY market that begins now has the hours of today (0.60.0) and the settlement of the exchange (0.62.0). One that runs keeps what it began with. */
const AS_TODAY: Pick<SimWorldV2, 'late' | 'mean'> = { late: true, mean: true };
const readMode = (): MarketMode => { try { return localStorage.getItem(MODE_KEY) === 'multi' ? 'multi' : 'sim'; } catch { return 'sim'; } };

/** What this device had not sent the last time goes on from here (SyncStore.restore). Counted for the user: what he did himself, not where the running market was, and not what he did seconds ago:
 *  whoever reloads the page right after a step of a replay had this message over its buttons each time (0.64.0). */
const JUST_NOW = 20_000;
async function takeBack(store: SyncStore): Promise<number> {
  const worlds = (Object.keys(MARKETS) as MarketId[]).map(worldPath), account = async (from: Store, path: string) => { const st = (await from.get<SimWorldV2>(path))?.data.paper?.state as { nid?: number; cid?: number; pos?: unknown; orders?: unknown } | undefined; return st ? JSON.stringify([st.nid, st.cid, st.pos, st.orders]) : ''; };
  const before = await Promise.all(worlds.map(p => account(store.remote, p))), up = await store.restore(deviceId()), waited = async (p: string) => !(Date.now() - Date.parse((await store.local.get(p))?.savedAt ?? '') < JUST_NOW); let n = 0;
  for (const p of up) if (!p.startsWith('sim/') && await waited(p)) n++;
  for (const [i, p] of worlds.entries()) if (up.includes(p) && before[i] !== await account(store.local, p) && await waited(p)) n++; return n;
}
/** Multiplayer: the same settings and drawings store, the shared market from the gatekeeper, nothing saved as a world. */
async function bootMulti(remote: GatewayStore, gate: Gateway, mp: MpPublic, box: Outbox | null): Promise<Boot> {
  const store = new SyncStore(new MemoryStore(), remote, box), late = await takeBack(store);
  const s = await loadDoc(store, SETTINGS, PATHS.settings);
  const eng = new TapeEngine(mp.price0);
  const [y, m, d] = tradingBefore(mp.start).split('-').map(Number);
  const src = new SimSource(mp.hseed, undefined, { engine: eng, histEnd: new Date(y, m - 1, d), endPrice: mp.price0 });
  src.setCapital(mp.capital);
  const feed = new MultiFeed(gate, eng, src, mp, deviceId());
  await feed.load();
  const world: SimWorldV2 = { ...SIM_WORLD.defaults(), seed: mp.hseed, createdAt: 'mp-' + mp.created, steps: 0, actions: [] };
  return { store, settings: s.data, world, src, notice: null, drive: null, multi: feed, late };
}
/** A competition with a live market (0.30.0); null when this person is not in it. */
async function bootArena(remote: GatewayStore, gate: Gateway, uid: string, box: Outbox | null, id: string): Promise<Boot | null> {
  const feed = await ArenaFeed.open(gate, deviceId(), uid, id); if (!feed) return null;
  const store = new SyncStore(new MemoryStore(), remote, box), late = await takeBack(store), s = await loadDoc(store, SETTINGS, PATHS.settings);
  const world: SimWorldV2 = { ...SIM_WORLD.defaults(), seed: feed.mp.hseed, createdAt: cupStamp(feed.mp.id), steps: 0, actions: [] };
  return { store, settings: s.data, world, src: feed.src, notice: null, drive: null, multi: feed, late };
}
/** The older kind of Multiplayer market (0.21.0: the real Indian clock, NIFTY only, a small volume) opens when it is asked for in the Markets window, for this visit only, or when there is no competition at all (0.47.1).
 *  Before, a browser remembered it, and it also came up without a word when Google did not say which competitions run: MULTI showed a closed market while a competition was open. */
let olderNow = false; try { localStorage.removeItem('maarg-older'); } catch { /* nothing was kept */ }
/** Website version: who is signed in on this device. */
export interface Account { id: string; gate: Gateway; signOut: (message?: string) => void;
  /** Sends everything to Google Drive now (before signing out); gives how many changes did not get there. */
  settle: () => Promise<number>;
  /** Who is signed in (0.20.0): display name, role (the owner is 'admin'), the gatekeeper's version. */
  profile: Profile; setProfile: (p: Profile) => void }

/** Inside Claude the page can reach Google Sheets (Drive) through the user's connector. */
type Claudeish = { use?: (name: string) => Promise<unknown> };
const claudeHost = () => { const c = (window as unknown as { claude?: Claudeish }).claude; return c && typeof c.use === 'function' ? c : null; };
async function connectDrive(): Promise<{ sheet: SheetStore } | { error: string } | null> {
  const c = claudeHost();
  if (!c) return null;
  const mcp = await Promise.race([c.use!('mcp'), new Promise<null>(r => setTimeout(() => r(null), 20_000))]) as McpLike | null;
  if (!mcp) return { error: 'Google Sheets is not available to this page.' };
  const sheet = new SheetStore(mcp, DRIVE.sheetId);
  try { await sheet.load(); return { sheet }; } catch (e) { return { error: errText(e) }; }
}

/** local: this device's copy. The website keeps only what Drive does not have yet (box); inside Claude there is a whole copy in the browser. */
async function boot(remote: RemoteStore | null, driveError: string | null, local?: Store, box: Outbox | null = null): Promise<Boot> {
  const here = local ?? await openBestStore();
  const store: Store = remote ? new SyncStore(here, remote, box) : here, late = store instanceof SyncStore ? await takeBack(store) : 0;
  const s = await loadDoc(store, SETTINGS, PATHS.settings);
  const market = marketOf(s.data), w = await loadDoc(store, SIM_WORLD, worldPath(market));
  if (market !== 'nifty') { w.data.market = market; w.data.fx = fxPrefsOf(w.data.fx ?? s.data.fx?.[market], MARKETS[market]); }      // the rate and the rules it starts with stay
  if (w.status === 'new' && market === 'nifty') Object.assign(w.data, AS_TODAY);
  const src = simOf(w.data.seed, market, w.data);
  src.setCapital(s.data.paper.capital);
  src.replay(w.data.steps, w.data.actions || []);                    // same seed + same recorded actions = same market
  src.restorePaper(w.data.paper);                                    // paper positions, orders and closed trades
  const { data: at } = await loadDoc(store, SIM_LIVE, PATHS.live);    // the market is saved whole every few seconds, where it is much more often: on from there (0.33.0)
  if (at.k === worldKey(w.data.seed, w.data.createdAt) && at.a === src.actions.length) src.catchUp(at.steps);
  if (!src.actions.length) src.setControls(FRESH(market));   // a new market starts with smart bots, in the size of the real one
  let notice: string | null = null;
  if (s.status === 'migrated' || w.status === 'migrated') notice = 'Saved data was upgraded to the new version. The original was kept as a backup.';
  if (s.status === 'newer' || w.status === 'newer') notice = 'Some saved data was created by a newer version of the terminal. It is shown read-only and will not be overwritten.';
  return { store, settings: s.data, world: { ...w.data, steps: src.steps, actions: src.actions }, src, notice, drive: driveError, late };
}

/** The terminal was already on the screen in this visit: what a change of the market takes along is not "from your last visit" (0.43.0). */
let visited = false;
/** This tab's seat at the SIM market of the signed-in person (0.33.1): it stays through a restart of the market, and is given back in Multiplayer and at signing out. */
let seat: Seat | null = null;
const seatOf = (id: string) => { const name = 'maarg-market:' + id.toLowerCase(); if (seat?.name !== name) { seat?.leave(); seat = new Seat(name); } return seat; };

export default function App() {
  return claudeHost() ? <ClaudeApp /> : <SiteApp />;
}

/** Website version: sign in, then the market is read from and saved to Google Drive through the gatekeeper. */
function SiteApp() {
  const [login, setLogin] = useState<SavedLogin | null>(readLogin);
  const [msg, setMsg] = useState<string | null>(null);
  const [b, setB] = useState<Boot | null>(null);
  const [acct, setAcct] = useState<Omit<Account, 'profile' | 'setProfile'> | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const account = useMemo<Account | null>(() => (acct && profile ? { ...acct, profile, setProfile } : null), [acct, profile]);
  const [err, setErr] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const [mode, setModeState] = useState<MarketMode>(readMode);
  const [mpInfo, setMpInfo] = useState<MpPublic | null>(null);          // a Multiplayer market is running (gatekeeper 3 with 0.21)
  const [cups, setCups] = useState<Hello[]>([]), [cup, setCup] = useState(savedCup), wanted = useRef(cup); wanted.current = cup;      // the competitions with a live market (gatekeeper 4, 0.30.0; several at a time since 0.47.0), and the chosen one
  const joinCode = useRef('');                                          // typed at the registration
  const open = useRef(b); open.current = b; const hub = useRef<RealHub | null>(null), past = useRef<PastHub | null>(null);      // the owner's broker (0.57.0) and the market data for backtests (0.59.0): they go on when he changes from SIM to a competition
  const setMode = (m: MarketMode) => { try { localStorage.setItem(MODE_KEY, m); } catch { /* this visit only */ } setModeState(m); };
  const label = useMemo(deviceLabel, []), fresh = useRef(false);            // just registered: the competition window opens once
  useEffect(() => {
    if (!login) return;
    let live = true; setB(null); setErr(null);
    const gate = new Gateway(login.url, login.token), boxed = BrowserOutbox.open(login.id); gate.onLive = l => { l.onCups = () => { if (live) setCups(both(gate)); }; };
    const syncNow = () => (open.current?.store instanceof SyncStore ? open.current.store : null);
    const signOut = (m?: string) => {
      syncNow()?.stop(); gate.live?.close(); hub.current?.end(); hub.current = null; past.current?.end(); past.current = null; seat?.leave(); clearLogin(); toTrade(); forgetOpen(); setB(null); setAcct(null); setMsg(m ?? null); setLogin(null);
      void boxed.then(async box => {                                    // after signing out this device holds nothing of the account
        if (!box) return; const left = (await box.all()).filter(x => !/^sim\/live/.test(x.path)).length; await box.clear();
        if (left) setMsg(`${m ? m + ' ' : ''}${left === 1 ? 'One change that' : left + ' changes that'} had not reached Google Drive ${left === 1 ? 'was' : 'were'} removed from this device.`);
      }).catch(() => undefined);
    };
    const settle = async () => (await syncNow()?.settle()) ?? 0;
    (async () => {
      const remote = new GatewayStore(gate, deviceId());
      // asked at the same time (0.30.0): Google needs one to two seconds for each answer
      const who = whoAmI(gate, login.id).catch((e): Profile => { if ((e as { code?: string }).code !== 'bad_request') throw e;      /* only a gatekeeper that does not know the question is an old one (0.47.1; before, a broken connection counted too) */ return { id: login.id, uid: 'admin', name: login.id, role: 'admin', version: 2, mustChange: false }; });
      const which = async (): Promise<Hello[] | null> => { for (let go = 0; ; go++) try { return await askBoth(gate, 20_000, mode === 'multi' ? 8_000 : 3_000); } catch (e) { const c = (e as { code?: string }).code; if (c === 'signed_out') throw e; if (c === 'bad_request') return []; if (go || mode !== 'multi') return null; } };      // null: Google did not say
      const soon = <T,>(p: Promise<T>, other: T) => (mode === 'multi' ? p : Promise.race([p, new Promise<T>(r => setTimeout(() => r(other), 6_000))]));      // SIM does not wait for what only MULTI needs
      const older = soon(gate.call<{ mp: MpPublic | null }>('mpInfo', {}, 20_000).then(r => (r.mp && r.mp.on ? r.mp : null)).catch(() => null), null), newer = soon(joinCode.current ? sendArena(gate, { a: 'join', code: joinCode.current }).then(r => { if (r.r?.ok && r.hello) { saveCup(r.hello.id, r.hello.live); wanted.current = r.hello.id; setCup(r.hello.id); } return r.cups; }).catch(which) : which(), null);
      const [, prof, mp0, list0, box] = await Promise.all([remote.load(), who, older, newer, boxed]), mp = prof.version >= 3 ? mp0 : null, list = list0 ?? [], h = pickCup(list, wanted.current), runs = !!h && h.st !== 'ended';
      remote.many = prof.version >= 4;
      let res: Boot | null = null, behind = false;
      if (mode === 'multi') {
        if (!list0 && !(mp && olderNow)) throw new Error('Google did not say which competitions run. This happens now and then; the market itself goes on.');
        if (!olderNow && gate.live?.state !== 'on' && (h?.live || (savedLive(wanted.current) && !list.some(x => x.id === wanted.current)))) { if (live) setCups(list); throw new Error(AWAY); }      // the chosen one runs there: another competition must not open in its place without a word
        if (canOpen(h, prof.role === 'admin') && !(mp && olderNow)) { res = await bootArena(remote, gate, prof.uid, box, h!.id); behind = !res; }
        if (!res && mp && (olderNow || !runs)) res = await bootMulti(remote, gate, mp, box); else if (!res && runs && !behind) fresh.current = true;      // not in it yet: the window to join it comes up, over the own SIM market
      }
      res ??= await boot(remote, null, new MemoryStore(), box); if (behind) res.notice = `${h!.name} cannot be shown: this page is older than the server. Refresh it (Ctrl + F5). Until then this is your own SIM market.`;      // 0.46.0: the server gives no picture to a page that would show other prices
      if (live) { if (prof.role === 'admin' && prof.version >= 13) hub.current ??= new RealHub(gate); past.current ??= PastHub.of(gate, login.id, { small: smallDevice() }); setAcct({ id: login.id, gate, signOut, settle }); setProfile(prof); setMpInfo(mp); setCups(list); setB(res); } else if (res.store instanceof SyncStore) res.store.retire();       // another market was chosen meanwhile
    })().catch(e => {
      if (!live) return;
      if ((e as { code?: string }).code === 'signed_out') signOut((e as Error).message);
      else setErr((e as Error).message || String(e));
    });
    return () => { live = false; gate.live?.close(); };
  }, [login, run, mode]);
  // a new competition, an answered request: the sign in the top bar follows within half a minute (inside its market: at once)
  const inArena = b?.multi?.kind === 'arena', onLive = b?.multi?.kind === 'arena' && b.multi.ms !== undefined;      // the live server tells its own list by itself; Google's is asked now and then (0.49.0)
  useEffect(() => {
    if (!account || account.profile.version < 4 || (inArena && !onLive)) return;
    const look = () => { if (document.visibilityState === 'visible') askArena(account.gate, {}, 20_000).then(r => setCups(r.cups)).catch(() => undefined); }, t = setInterval(look, onLive ? 60_000 : 25_000);
    document.addEventListener('visibilitychange', look); return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); };
  }, [account, inArena, onLive]);
  // a Multiplayer market started (or stopped) by the organizer shows up within a minute, without reloading
  useEffect(() => {
    if (!account || account.profile.version < 3) return;
    const t = setInterval(() => { account.gate.call<{ mp: MpPublic | null }>('mpInfo').then(r => setMpInfo(r.mp && r.mp.on ? r.mp : null)).catch(() => undefined); }, 60_000);
    return () => clearInterval(t);
  }, [account]);
  if (!login) return <Login link={gatewayLink()} message={msg} label={label} onDone={(l, code) => { joinCode.current = code ?? ''; fresh.current = code !== undefined; saveLogin(l); setMsg(null); setLogin(l); }} />;
  if (err) return (
    <div className="boot"><h1 className="brand-name">MAARG</h1><p className="brand-tag" title="The seeker will find the path.">Khoji ko maarg mil jayega.</p><p className="err">Could not open your market: {err}</p>
      <div className="row-gap"><button className="btn primary" onClick={() => setRun(r => r + 1)}>Try again</button>{mode === 'multi' && err === AWAY && cups.filter(h => h.st !== 'ended' && h.me && !h.live).map(h => <button key={h.id} className="btn" onClick={() => { toTrade(); saveCup(h.id, h.live); setCup(h.id); setRun(r => r + 1); }}>Open {h.name}</button>)}{mode === 'multi' && <button className="btn" onClick={() => { toTrade(); setMode('sim'); }}>Open SIM</button>}</div></div>);
  if (!b || !account) return <div className="boot"><h1 className="brand-name">MAARG</h1><p className="brand-tag" title="The seeker will find the path.">Khoji ko maarg mil jayega.</p><p className="muted">{mode === 'multi' ? 'Opening the Multiplayer market…' : 'Opening your market…'}</p></div>;
  const here = b.multi ? 'multi' : 'sim';
  return <Terminal key={run + ':' + here} hub={hub.current} past={past.current!} boot={b} account={account} restart={() => setRun(r => r + 1)} cups={cups} cup={cup} onCups={setCups} onCup={id => { toTrade(); saveCup(id, cups.find(h => h.id === id)?.live); setCup(id); olderNow = false; setB(null); if (here === 'multi') setRun(r => r + 1); else setMode('multi'); }} welcome={fresh}
    mode={here} multiInfo={mpInfo} onMode={(m, older) => { toTrade(); const was = olderNow; olderNow = m === 'multi' && !!older; if (m !== here) { setB(null); setMode(m); } else if (was !== olderNow) { setB(null); setRun(r => r + 1); } }} />;
}

/** Inside Claude: Google Drive through the Sheets connector, with a copy in this browser. */
function ClaudeApp() {
  const [b, setB] = useState<Boot | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [stage, setStage] = useState<'drive' | 'market'>('drive');
  const [run, setRun] = useState(0);              // bumped to start again (e.g. after taking the market over)
  const past = useMemo(() => PastHub.of(null, 'here', { small: smallDevice() }), []);
  const skip = useRef<(() => void) | null>(null);
  useEffect(() => {
    let live = true; setB(null); setStage('drive');
    (async () => {
      const skipped = new Promise<'skip'>(r => { skip.current = () => r('skip'); });
      const d = await Promise.race([connectDrive(), skipped]);
      if (!live) return;
      setStage('market');
      const sheet = d && d !== 'skip' && 'sheet' in d ? d.sheet : null;
      const error = d === 'skip' ? 'Skipped for this session.' : d && 'error' in d ? d.error : null;
      const res = await boot(sheet, error);
      if (live) setB(res);
    })().catch(e => { if (live) setErr(String(e && e.message || e)); });
    return () => { live = false; };
  }, [run]);
  if (err) return <div className="boot"><h1 className="brand-name">MAARG</h1><p className="brand-tag" title="The seeker will find the path.">Khoji ko maarg mil jayega.</p><p className="err">Could not start: {err}</p></div>;
  if (!b) return (
    <div className="boot"><h1 className="brand-name">MAARG</h1><p className="brand-tag" title="The seeker will find the path.">Khoji ko maarg mil jayega.</p>
      {stage === 'drive'
        ? <><p className="muted">Connecting to your Google Drive… If Claude asks for permission to use Google Sheets, choose Allow.</p>
            <button className="btn" onClick={() => skip.current?.()}>Continue on this device only</button></>
        : <p className="muted">Restoring your simulated market…</p>}
    </div>);
  return <Terminal key={run} past={past} boot={b} account={null} restart={() => setRun(r => r + 1)} />;
}

/** A phone or an old computer keeps fewer candles of the past in its memory (0.59.0). */
const smallDevice = () => ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4 || Math.min(screen.width, screen.height) < 600;
function deviceId(): string {
  try { const k = 'nifty-device-id'; let id = localStorage.getItem(k); if (!id) { id = Math.random().toString(36).slice(2, 10); localStorage.setItem(k, id); } return id; }
  catch { return 'session-' + Math.random().toString(36).slice(2, 8); }
}
function deviceLabel(): string {
  const u = navigator.userAgent;
  const os = /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iPhone/iPad' : /Windows/.test(u) ? 'Windows' : /Mac/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : 'device';
  const br = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'browser';
  return `${os} · ${br}`;
}

/** The dates of the expiries that these trades name by the number of a market day (0.54.0). */
function expiriesOf(src: SimSource, zone: string, l: ClosedTrade[]): Record<number, string> {
  const out: Record<number, string> = {}; for (const t of l) { const e = t.inst?.type === 'FUT' ? undefined : t.inst?.exp; if (e != null && !out[e]) try { out[e] = dayOf(src.mk.utc(e * src.mk.DAY), zone); } catch { /* a day this market does not know */ } } return out;
}
const NONE: Hello[] = [];
/** How a replay of real prices is made. */
const realReplay = (s: SimSource) => new RealReplay(s as RealSource);
/** Whoever reloads the page in REAL or BACKTEST is there again (0.57.0), only in this tab. */
const PLACE = 'maarg-place';
const firstPlace = (): Place => { try { const p = sessionStorage.getItem(PLACE); return p === 'real' || p === 'past' ? p : 'trade'; } catch { return 'trade'; } };
/** He goes to SIM or to a competition. Without that the terminal stays where it is when it is built anew by itself, a competition that connects again for one (0.64.0). */
const toTrade = () => { try { sessionStorage.removeItem(PLACE); } catch { /* nothing was kept */ } };
function Terminal({ boot, account, restart, mode = 'sim', multiInfo = null, onMode, cups = NONE, cup = null, onCups, onCup, welcome, hub = null, past }: { boot: Boot; /** market data for backtests (0.59.0) */ past: PastHub; account: Account | null; restart: () => void; /** the owner's broker (0.57.0) */ hub?: RealHub | null;
  mode?: MarketMode; multiInfo?: MpPublic | null; /** older: open the competition of the older kind */ onMode?: (m: MarketMode, older?: boolean) => void;
  /** the competitions this person can see, the chosen one, and opening the market of one */ cups?: Hello[]; cup?: string | null; onCups?: (l: Hello[]) => void; onCup?: (id: string) => void; welcome?: React.RefObject<boolean> }) {
  const { store } = boot;
  const multi = boot.multi ?? null;                            // Multiplayer: the gatekeeper runs the market, never this device
  const arena = multi?.kind === 'arena' ? multi : null;        // a competition with a live market (0.30.0)
  const hello = arena ? arena.hello : pickCup(cups, cup);      // the one this screen is about: its market is open here, or it would open with MULTI
  const sync = store instanceof SyncStore ? store : null;
  const [syncState, setSyncState] = useState<SyncState>(sync ? { kind: 'ok', at: null } : { kind: 'off' }), inDrive = useRef<Date | null>(null);      // when Google Drive last had everything
  const [holding, setHolding] = useState(!sync);              // this device runs the market (always true without Drive)
  const holdingRef = useRef(holding); holdingRef.current = holding;
  const [other, setOther] = useState<Lock | null>(null);
  const myId = useMemo(deviceId, []), myLabel = useMemo(deviceLabel, []);
  const claimedAt = useRef('');
  const [src, setSrc] = useState(boot.src), def = src.def, savedAt = worldPath(boot.world.market);      // which market this is, and where it is saved
  const [world, setWorld] = useState(boot.world);
  const [settings, setSettings] = useState(boot.settings);
  useMemo(() => showZone(settings.zone), [settings.zone]);      // before anything is drawn: every time on the screen is written in this zone (0.39.0)
  const [ticketFut, setTicketFut] = useState(false);                                      // the order ticket stands on FUT: a new Long or Short patch plans futures (0.35.0)
  const [picked, setPicked] = useState<{ type: 'CE' | 'PE'; K: number } | null>(null);   // last contract clicked in the chain (patch links to it)
  const [tick, setTick] = useState<Tick>(() => boot.src.tick());
  const [tickKey, setTickKey] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeedState] = useState(1);
  const [showSettings, setShowSettings] = useState<boolean | 'data'>(false);
  const [showControl, setShowControl] = useState<false | 'players' | 'multi'>(false), [make, setMake] = useState<MarketId | null>(null);      // Master Control (0.20.0), the organizer only; make: it opens with the form for a competition on this market
  const [showBroker, setShowBroker] = useState(false);        // the window about his broker (0.57.0)
  const [showModes, setShowModes] = useState(false);          // the Markets window (0.26.1)
  const isOrganizer = !!account && account.profile.role === 'admin' && account.profile.version >= 3;
  const closeModes = useCallback(() => setShowModes(false), []);
  const mayOpen = canOpen(hello, isOrganizer), [showComp, setShowComp] = useState<boolean | string>(false), [about, setAbout] = useState<string | null>(null);     // the window about the competitions; with an id: the results of that one. about: which one it shows first
  const openAbout = (id?: string | null) => { setAbout(id ?? null); setShowComp(true); };
  const multiStatus: MultiStatus = !account ? { k: 'site' } : { k: 'gate', organizer: account.profile.role === 'admin', version: account.profile.version, cups: cups.filter(h => h.st !== 'ended'), mayOpen: h => canOpen(h, isOrganizer), at: arena?.mp.id ?? null, older: multiInfo?.name ?? null, here: arena ? 'arena' : multi ? 'older' : null };
  const linked = useRef(inviteFrom(location.hash)).current;      // opened with a link that has a code in it (0.33.0): the competition's window comes up with it
  useEffect(() => {
    if (linked) history.replaceState(null, '', location.pathname + location.search);
    if (hello && hello.st !== 'ended' && (welcome?.current || (linked && cups.some(h => h.st !== 'ended' && !h.me)))) openAbout(welcome?.current ? hello.id : cups.find(h => h.st !== 'ended' && !h.me)!.id);
    if (welcome) welcome.current = false;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // the owner hears once on each device that the new kind of competition is there (0.33.0)
  useEffect(() => {
    if (!isOrganizer || account.profile.version < 4 || (hello && hello.st !== 'ended')) return;
    try { if (localStorage.getItem('maarg-told-comp')) return; localStorage.setItem('maarg-told-comp', '1'); } catch { return; }
    setTimeout(() => setToast({ text: 'New: competitions with roles and capital in one live market, at any hour. Friends join with a code.', act: { label: 'Create one', run: () => setShowControl('multi') } }), 1_500);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const openArena = (id = hello?.id) => { setShowComp(false); setShowControl(false); if (id && arena?.mp.id !== id) onCup?.(id); };
  // news about competitions that are not on this screen: he got in, he was removed, the Master opened the market (0.33.1; every competition since 0.47.0)
  const wasCups = useRef<Hello[] | null>(null);
  useEffect(() => {
    const was = wasCups.current; wasCups.current = cups; if (!was) return;
    for (const h of cups) {
      const w = was.find(x => x.id === h.id), here = arena?.mp.id === h.id, act = { label: arena ? 'Open it' : 'Go to the market', run: () => openArena(h.id) };
      if (h.me && !w?.me && !here) setToast({ text: `You are in ${h.name} as ${ROLES[h.me.role].name}.`, act });
      else if (w?.me && !h.me && h.out === 'removed') setToast({ text: `The Master removed you from ${h.name}. You can still watch it.` });
      else if (w && h.me && !here && h.st === 'live' && (w.st === 'paused' || w.st === 'lobby')) setToast({ text: `${h.name}: the market is open.`, act });
    }
  }, [cups]); // eslint-disable-line react-hooks/exhaustive-deps
  const [ws, setWs] = useState<Place>(firstPlace), [find, setFind] = useState(false);      // find: the search window (0.53.0)
  useEffect(() => { try { if (ws === 'real' || ws === 'past') sessionStorage.setItem(PLACE, ws); else sessionStorage.removeItem(PLACE); } catch { /* the next reload opens the market */ } }, [ws]);
  // amounts as he reads them: his currency, in full or in words (0.55.0). While a market in $ is on the screen, its $ are worth what they are worth there.
  const [rates, setRates] = useState(keptRates), money = settings.money, market$ = ws === 'trade' ? src.fx?.rate ?? null : ws === 'past' ? past.src?.fx?.rate ?? null : null; useMemo(() => showMoney(money, rates, market$), [money, rates, market$]);
  useEffect(() => { const c = money?.cur; if (!c || c === 'INR' || money?.own?.[c] || (rates && Date.now() - rates.at < 12 * 3_600_000)) return; let live = true; void askRates().then(r => { if (live && r) setRates(r); }); return () => { live = false; }; }, [money, rates]);
  // drawing tools (one set per market; saved one row per drawing)
  const wk = worldKey(world.seed, world.createdAt);
  const { ds, version: dsVersion, ready: dsReady, applyRemote: applyRemoteDrawing, applyFolders } = useDrawings(store, wk);
  const [paperKey, setPaperKey] = useState(0);
  const riskPrefs = useMemo(() => ({ minLoss: settings.risk.minLoss, maxLoss: settings.risk.maxLoss, rr: settings.risk.rr, charges: settings.risk.chargesInPnl }), [settings.risk]);
  // Trades and patches share one truth, the paper position (usePatchSync). Live: only the device that runs the market makes
  // patches; in Multiplayer the device that placed the player's last order does (any device may have placed it, 0.21.1).
  usePatchSync(src, ds, dsReady && (boot.multi ? boot.multi.dev === deviceId() : holding), tickKey + ':' + paperKey + ':' + dsVersion, riskPrefs, settings.chart.tf, settings.autoPatch !== false);
  const [ticketReq, setTicketReq] = useState<TicketPreset | null>(null);
  const [tool, setTool] = useState<ToolKind | null>(null);
  const [selDrawing, setSelDrawing] = useState<string[]>([]);
  const [drawStyle, setDrawStyle] = useState<DrawStyle>(DEFAULT_STYLE);
  const { presets, save: savePresets, applyRemote: applyRemotePresets, ready: presetsReady } = usePresets(store);
  // 0.48.1: tools and templates from a link ("…#tools=…", it stays in this browser) or a file: a window shows what is in it before anything changes
  const [pack, setPack] = useState<ToolPack | 'bad' | null>(null);
  useEffect(() => {
    const look = () => { const c = packIn(location.hash); if (!c) return; history.replaceState(null, '', location.pathname + location.search); void packFrom(c).then(x => setPack(x ?? 'bad')); };
    look(); window.addEventListener('hashchange', look); return () => window.removeEventListener('hashchange', look);      // also when the link is put into the address of a terminal that is open
  }, []);
  const importTools = (x: ToolPack, take: PackParts) => {
    const s0 = latest.current, before = { presets, defaults: s0.chart.toolDefaults, looks: s0.chartTemplates }, r = mergePack(x, take, presets, s0); setPack(null); if (take.templates) savePresets(r.presets); update(r.settings);
    const said = [take.templates && x.templates.length ? `${x.templates.length} template${x.templates.length === 1 ? '' : 's'}` : '', take.tools && Object.keys(x.tools).length ? `the default look of ${Object.keys(x.tools).length} tools` : '', take.looks && x.looks.length ? `${x.looks.length} look${x.looks.length === 1 ? '' : 's'} of the chart` : ''].filter(Boolean);
    setToast({ text: `Imported: ${said.join(', ')}.`, act: { label: 'Undo', run: () => { savePresets(before.presets); const s = latest.current; update({ ...s, chart: { ...s.chart, toolDefaults: before.defaults }, chartTemplates: before.looks }); } } });
  };
  const exportTools = async (how: 'file' | 'link') => {
    const raw = packOf(account ? account.profile.name : 'MAARG', presets, latest.current); if (how === 'file') { void download('maarg-tools.json', JSON.stringify(raw, null, 1), 'application/json'); return; }
    const url = location.origin + location.pathname + '#tools=' + await packCode(raw); try { await navigator.clipboard.writeText(url); setToast({ text: 'Link copied. Whoever opens it sees your templates and can take them over.' }); } catch { setNotice('The link could not be copied. Use "Save to a file".'); }
  };
  const [menu, setMenu] = useState<{ x: number; y: number; price: number | null; g: number | null; drawing?: string; plus?: boolean } | null>(null);
  /** A short message over the chart that goes by itself (0.29.0); the banner is for what needs an answer. */
  const [toast, setToast] = useState<{ text: string; act?: { label: string; run: () => void } } | null>(null);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.act ? 8000 : 5000); return () => clearTimeout(t); }, [toast]);
  const [showChart, setShowChart] = useState(false), [activeChart, setActiveChart] = useState<0 | 1>(0);
  const [showKeys, setShowKeys] = useState(false), [showGoTo, setShowGoTo] = useState(false), [dockOpenTab, setDockOpenTab] = useState<{ tab: 'objects' | 'trade'; n: number } | null>(null);
  const [saved, setSaved] = useState<{ ok: boolean; at: Date | null }>({ ok: store.kind !== 'memory', at: null });
  useEffect(() => { const first = !visited; visited = true; if (boot.late && first) setToast({ text: `${boot.late === 1 ? '1 change' : boot.late + ' changes'} from your last visit had not reached Google Drive. ${boot.late === 1 ? 'It was' : 'They were'} safe on this device and ${boot.late === 1 ? 'goes' : 'go'} there now.` }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [notice, setNotice] = useState<string | null>(boot.notice ?? (boot.drive ? `Google Drive is not connected (${boot.drive}) Saving on this device only.` : null));
  const chartRef = useRef<Chart | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const narrow = useMediaQuery('(max-width: 1000px)');
  const layout = settings.layout;
  const [dockW, setDockW] = useState(layout.dockWidth);     // live value while dragging
  const [chartH, setChartH] = useState(layout.chartHeight);
  const [fs, setFs] = useState(false);                        // chart is full screen (browser API or fallback)
  const [winW, setWinW] = useState(window.innerWidth);
  useEffect(() => { const h = () => setWinW(window.innerWidth); window.addEventListener('resize', h); return () => window.removeEventListener('resize', h); }, []);
  useEffect(() => { const h = () => setFs(!!document.fullscreenElement && document.fullscreenElement === cardRef.current); document.addEventListener('fullscreenchange', h); return () => document.removeEventListener('fullscreenchange', h); }, []);

  // Bar Replay (0.27.0): while one is open, the chart, option chain, patches, ticket and positions show it (view, vds); saving,
  // live sync, alerts and the paper account below stay with the live market (src, ds), which goes on behind it.
  const rpS = useReplay({ src, store, wk, capital: settings.paper.capital, charges: settings.risk.chargesInPnl, ready: ws !== 'real' && ws !== 'past', say: text => setToast({ text }),
    onSwitch: () => { setSelDrawing([]); setTool(null); setPicked(null); setTicketReq(null); setMenu(null); } });
  // the journal (0.28.0; made new in 0.54.0): what was written about every trade; real trades; the trades of SIM and of replays that were chosen; the competitions
  const [jst, setJst] = useState(keptJournal), [jOpen, setJOpen] = useState(false); if (ws === 'journal' && !jOpen) setJOpen(true);      // read when it is opened the first time, not when the terminal starts
  const notes = useNotes(store, [journalPrefix(wk), replayJournalPrefix(wk), ...(hub ? [journalPrefix(REAL_WK)] : []), ...(Object.keys(PLANS) as PlanId[]).map(p => replayJournalPrefix(PAST_WK + p))], jOpen), paperJ = notes.of(journalPrefix(wk)), replayJ = notes.of(replayJournalPrefix(wk));
  // real NIFTY through his broker (0.57.0): on its own screen the chart, the chain, patches and drawings are those of the real market; SIM or the competition goes on behind it
  const rm = useRealMarket(hub, store, ws === 'real' && settings.real?.last === REAL_NIFTY, alertPrefsOf(settings.alerts).on), rdraw = useDrawings(store, REAL_WK, rm.kept);
  // paper trading on its prices (0.58.0)
  const realPaper = rm.all?.paper ? rm.all.closedTrades() : null, rBook = useMemo(() => paperBook([...(realPaper ?? [])], e => rm.all?.rk.keys[e]), [realPaper, realPaper?.length, realPaper?.[0]?.id]), rStops = useMemo(() => plannedStops([...(realPaper ?? [])], rdraw.ds.every()), [rBook, rdraw.version, rdraw.ds]); // eslint-disable-line react-hooks/exhaustive-deps
  const paperNow = src.closedTrades(), paperTrades = useMemo(() => [...paperNow], [paperNow, paperNow.length, paperNow[0]?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const paperStops = useMemo(() => plannedStops(paperTrades, ds.every()), [paperTrades, dsVersion, ds]);
  const here = useMemo((): Source[] => { const exp = (l: ClosedTrade[]) => expiriesOf(src, def.zone, l), name = `${def.name} SIM`; return [...(multi ? [] : [{ wk, src: 'paper' as const, name, market: def.id, trades: paperTrades, stops: paperStops, exp: exp(paperTrades) }]), { wk, src: 'replay', name, market: def.id, trades: rpS.book.trades, stops: rpS.book.stops, exp: exp(rpS.book.trades), no: rpS.book.no }, ...(rm.all?.paper ? [{ wk: REAL_WK, src: 'paper' as const, name: REAL_PAPER, market: 'nifty' as const, ...rBook, stops: rStops }] : [])]; }, [src, def, multi, wk, paperTrades, paperStops, rpS.book, rm.all, rBook, rStops]);
  const cupHere = useMemo(() => (multi ? { id: multi.mp.id, name: multi.name, market: def.id, wk, created: Number(multi.mp.created) || 0, ended: null, trades: paperTrades, stops: paperStops, exp: expiriesOf(src, def.zone, paperTrades) } : null), [multi, def, wk, paperTrades, paperStops, src]);
  const real = useReal(store, jOpen || !!hub?.fills.length), picks = usePicks(store, here, notes, jOpen || !!rm.all?.paper), cupsBook = useCups(store, account?.gate ?? null, account?.profile.uid ?? '', jOpen, cupHere, cups);
  // what he traded today at his broker goes into Real Trades by itself (0.57.0)
  const doneToday = hub?.fills.map(f => f.id).join() ?? '', feedOn = !settings.real?.noJournal, realPf = useMemo(() => { const l = portfoliosOf(real.setup); return l.find(p => p.id === settings.real?.pf) ?? l[0]; }, [real.setup, settings.real?.pf]);
  useEffect(() => {
    const b = hub?.brokers.find(x => BROKERS[x.id as 'zerodha']?.trades && (x.until ?? 0) > hub.link.now()); if (!hub || !b || !feedOn || !real.loaded || !hub.fills.length) return;
    // by the day of the fills: after midnight the broker still names those of yesterday
    let add = 0; for (const day of new Set(hub.fills.map(f => dateIn(f.at)))) { const r = intoJournal(hub.fills, { day, broker: BROKERS[b.id as 'zerodha'].name, pf: realPf.id, now: Date.now(), have: real.trades, files: real.files, gone: real.gone }); if (!r) continue; real.put(r.put, r.drop); real.keepFile(r.file); add += r.add; }
    if (add) setToast({ text: `${add} real trade${add === 1 ? '' : 's'} of today written into the Journal.`, act: { label: 'Open', run: () => { setJst(s => ({ ...s, book: 'real' })); setWs('journal'); } } });
  }, [doneToday, feedOn, real.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const openJournal = (b: BookId, key: string | null) => { setJst(s => atTrade(s, b, key)); setWs('journal'); };
  /** From the results of a competition: its trades alone. */
  const openPast = (id: string | null) => { const c = cupsBook.cups.find(x => x.id === id); setJst(s => ({ ...atTrade(s, 'multi', null), part: 'overview', f: { ...s.f, multi: { ...JOURNAL_START.f.multi, source: c?.name ?? '' } } })); setWs('journal'); };
  // Bar Replay on its real candles (0.57.0): a replay of its own beside that of SIM. rl: real NIFTY live on the screen; rr: a replay of it; rx: one of the two
  const deep = (rm.all?.rk.M.length ?? 0) > 800, rpR = useReplay({ src: deep ? rm.all! : src, store, wk: REAL_WK, capital: 0, charges: settings.risk.chargesInPnl, kept: rm.kept, make: deep ? realReplay : undefined, ready: deep && !!rm.src, say: text => setToast({ text }), onSwitch: () => { setSelDrawing([]); setTool(null); setPicked(null); setMenu(null); } });
  // BACKTEST (0.59.0): candles from files, with drawings and replays of their own. pl: such a market without a replay; pr: with one. shelf: the page with all data sets lies over the chart
  past.fx = () => fxPrefsOf(settings.fx?.nas100, MARKETS.nas100); const pm = usePastMarket(past, ws === 'past', settings.past?.last ?? null, p => { if (latest.current.past?.last !== p) update({ ...latest.current, past: { ...latest.current.past, last: p } }); }), pdraw = useDrawings(store, pm.wk, pm.kept);
  const [shelf, setShelf] = useState(false), [adding, setAdding] = useState(false), /** a saved backtest: its market first, then the replay */ [goOn, setGoOn] = useState<{ plan: PlanId; id: string } | null>(null), rpP = useReplay({ src: pm.far ? past.src! : src, store, wk: pm.wk, capital: settings.past?.capital ?? settings.paper.capital, charges: settings.risk.chargesInPnl, kept: pm.kept, make: pm.make, far: pm.far, ready: !!pm.src && !!pm.far && !goOn, say: text => setToast({ text }), onSwitch: () => { setSelDrawing([]); setTool(null); setPicked(null); setTicketReq(null); setMenu(null); } }), pbook = usePastBook(store, jOpen || ws === 'past', pm.far ? { plan: pm.plan, list: rpP.list, book: rpP.book } : null);
  past.where = () => rpP.src?.rm.S.cursor ?? null; const pl = rpP.src ? null : pm.src, pr = rpP.src ? pm.src : null, atShelf = ws === 'past' && (shelf || !pm.src); useEffect(() => { if (ws === 'real' || ws === 'past') rpS.rest(); if (ws !== 'past') { rpP.rest(); setShelf(false); } }, [ws]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!goOn || !pm.src || pm.plan !== goOn.plan || !rpP.list.some(d => d.id === goOn.id)) return; setGoOn(null); setShelf(false); rpP.openSaved(goOn.id); }, [goOn, pm.src, pm.plan, rpP.list]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The chart of a set: at its end, or on a day (days since 1970). It is shown when its market and its chart are there. */
  const [look, setLook] = useState<{ plan: PlanId; day: number | null } | null>(null), openFile = (plan: PlanId, day?: number) => { setShelf(false); if (pm.plan === plan) rpP.close(); else keepOpen(pastWk(plan), null); setLook({ plan, day: day ?? null }); if (!past.src || past.now?.plan !== plan || past.stale) void pm.open(plan, day == null ? null : day * 86_400_000 + 43_200_000); }, /** as he left it, with its replay (0.64.0) */ goFile = (plan: PlanId) => { setWs('past'); setShelf(false); if (!past.src || past.now?.plan !== plan || past.stale) void pm.open(plan); }, goOnWith = (plan: PlanId, id: string) => { setWs('past'); setGoOn({ plan, id }); if (!past.src || past.now?.plan !== plan) void pm.open(plan); };
  useEffect(() => { if (!look || !pm.src || pm.plan !== look.plan || atShelf) return; const mk = pm.src.pm, end = look.day == null, d = end ? mk.days0 - 1 : mk.dayFrom(look.day!), g = d * mk.DAY; setLook(null); void past.aim(g, null).then(r => { const c = chartRef.current; if (r !== 'ok' || !c) return; if (end) c.goLive(); else if (typeof c.st.tf === 'number') c.goToDate(mk.dayOf(g), mk.clock(g)); else c.goToDate(mk.keys[d], '00:00'); }); }, [look, pm.src, pm.plan, atShelf]); // eslint-disable-line react-hooks/exhaustive-deps
  const rp = pm.src ? rpP : rm.src ? rpR : rpS, rl = rpR.src || pm.src ? null : rm.src, rr = rpR.src && !pm.src ? rm.src : null, rx = rl ?? rr; useEffect(() => { if (!rm.src) rpR.rest(); }, [!rm.src]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!rm.remind) return; const k = 'maarg-real-login'; try { if (localStorage.getItem(k) === rm.remind.day) return; localStorage.setItem(k, rm.remind.day); } catch { /* told again at the next visit */ } setToast({ text: `Your alerts on real NIFTY ring when you are logged in to ${rm.remind.name} today.`, act: { label: 'Log in', run: () => setShowBroker(true) } }); }, [rm.remind?.day]); // eslint-disable-line react-hooks/exhaustive-deps
  // the chain on the screen, and the contracts that his patches plan with: their prices have to come
  const [realExp, setRealExp] = useState<number | null>(null), patchKeys = useMemo(() => { const m = rm.all?.patchMarket(); if (!m) return ''; const out = new Set<string>(); for (const d of rdraw.ds.list()) if ((d.kind === 'long' || d.kind === 'short') && d.patch && !d.patch.closed) { const c = contractOf(geoOf(d.kind, d.pts), d.patch, m).c; if (c.type !== 'FUT') out.add(`${c.exp}|${c.K}|${c.type}`); } return [...out].slice(-40).join(); }, [rm.all, rdraw.version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (rm.all) hub?.want(realExp, patchKeys ? patchKeys.split(',') : []); }, [rm.all, realExp, patchKeys]); // eslint-disable-line react-hooks/exhaustive-deps
  const before = useRef<Place>('trade');      // from the Journal, Trade leads back to where he traded
  const openRealBook = () => { setJst(s => ({ ...s, book: 'real' })); setWs('journal'); }, feedCtl = { on: feedOn, set: (on: boolean) => { const r = { ...latest.current.real }; if (on) delete r.noJournal; else r.noJournal = true; update({ ...latest.current, real: r }); }, n: hub?.fills.length ?? 0, where: `portfolio ${realPf.name}` };
  const view: SimSource = rp.src ?? pl ?? rl ?? src, vds = rp.ds ?? (pl ? pdraw.ds : rl ? rdraw.ds : ds), vKey = rp.src ? (pr ? -2e9 : rr ? -1e9 : -1) - rp.key : pl ? 2e9 + pm.k + pm.n : rl ? 1e9 + rm.k + rm.n : tickKey;
  useEffect(() => { setSelDrawing([]); setTool(null); setPicked(null); setMenu(null); setTicketReq(null); }, [!rx, !pm.src]); // eslint-disable-line react-hooks/exhaustive-deps
  // paper trades on real prices: their patches follow them, on the screen that acted last; what is filled by itself is said, wherever he is
  usePatchSync(rm.all ?? src, rdraw.ds, !!rm.all?.paper?.lead && rdraw.ready, `real:${rm.n}:${rm.slow}:${paperKey}:${rdraw.version}`, riskPrefs, settings.chart.tf, settings.autoPatch !== false); useOwnPatches(rdraw.ready ? rm.all : null, rdraw.ds, `${rm.n}:${rdraw.version}`);
  useEffect(() => { if (!hub) return; hub.onPaper = text => setToast({ text: moneyText(text), act: { label: 'Show', run: () => { openReal(REAL_NIFTY, true); setDockOpenTab(t => ({ tab: 'trade', n: (t?.n ?? 0) + 1 })); } } }); return () => { hub.onPaper = () => undefined; }; }); if (rm.all) rm.all.purse = settings.real?.purse ?? 'paper';
  usePatchSync(view, vds, !!rp.src, rp.key + ':' + vds.version, riskPrefs, settings.chart.tf, settings.autoPatch !== false);
  const feed = useMemo(() => view.chartFeed(), [view]);
  const pal = useMemo(() => { const p = palette(settings.theme, settings.customColors); onChart.bg = p.bg; onChart.ink = p.ink; onChart.theme = settings.theme; return p; }, [settings.theme, settings.customColors]);

  // theme for the whole app
  useEffect(() => { document.documentElement.dataset.theme = settings.theme; }, [settings.theme]);

  useEffect(() => { if (!multi) src.breakMs = breakMsOf(settings); }, [src, multi, settings.sim.timer, settings.sim.breakSec]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { src.onRest = () => { setPlaying(false); setToast({ text: 'Paused: 250 sessions ran without a break. Press Play to go on.' }); void persistWorld(); }; return () => { src.onRest = null; }; }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  // live ticks
  useEffect(() => src.subscribe(t => { setTick(t); setTickKey(k => k + 1); }), [src]);
  // the market runs from the moment the terminal opens, at real-time speed, until the user pauses it
  useEffect(() => {
    src.breakMs = breakMsOf(settings);
    if (!holding || multi) return;                              // another device runs this market (or the gatekeeper does)
    if (def.id === 'nifty' && src.controls().iv == null) {      // a market from before 0.46.0: from this step on
      const c = src.controls(), held = src.getPositions().some(p => p.key !== 'FUT'); src.setControls({ ...(c.fut == null ? REAL_SIZE : c.opt === TURNOVER_1.opt ? { opt: REAL_SIZE.opt } : {}), ...REAL_PRICES, ...REAL_SPREAD });
      setToast({ text: 'New in this market: options cost what real NIFTY options cost, on average more than before.' + (held ? ' The options you hold were priced anew just now.' : '') });
    } else if (def.id === 'nifty' && src.controls().spread == null) {      // from before 0.52.0: the same, for the gap between bid and ask
      src.setControls({ ...REAL_SPREAD }); setToast({ text: 'New in this market: the gap between an option\'s bid and ask is like the real one: a few paise at the money, more deep in the money, at the open and while NIFTY runs.' });
    }
    src.play(1); setSpeedState(1); setPlaying(true);
    return () => src.pause();
  }, [src, holding]); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- Google Drive: one device at a time -----
  const claimNow = useCallback(async () => {
    if (!sync) return;
    const at = new Date().toISOString(); claimedAt.current = at;
    await sync.claim({ deviceId: myId, label: myLabel, at });
  }, [sync, myId, myLabel]);
  useEffect(() => {
    if (!sync) return;
    sync.onState = st => { if (st.kind === 'ok' && st.at) inDrive.current = st.at; setSyncState(st); };
    sync.onLost = lock => { src.pause(); setPlaying(false); setHolding(false); setOther(lock ?? { deviceId: '', label: 'another device', at: new Date().toISOString() }); };
    sync.onSignedOut = () => account?.signOut('This device was signed out. Please sign in again.');
  }, [sync, src, account]);
  useEffect(() => {
    if (multi) seat?.leave();                                   // another tab of this browser may run it now
    if (!sync || multi) return;                                 // Multiplayer never takes the private market's lock
    (async () => {
      const s = account ? seatOf(account.id) : null;
      if (s && !(await s.ask())) { setOther({ deviceId: myId, label: TAB, at: new Date().toISOString() }); setHolding(false); s.watch(); return; }
      const lock = await sync.readLock(false);
      if (lock && lock.deviceId !== myId && Date.now() - Date.parse(lock.at) < LOCK_STALE_MS) { setOther(lock); setHolding(false); }
      else { await claimNow(); setHolding(true); }
    })().catch(e => setSyncState({ kind: 'error', message: errText(e) }));
  }, [sync]); // eslint-disable-line react-hooks/exhaustive-deps
  // two tabs of one browser (0.33.1): one runs the market, the other follows it like another device; when the first is closed, the other goes on by itself
  useEffect(() => {
    if (!account || !sync || multi) return; const s = seatOf(account.id);
    s.onFree = restart; s.onLost = () => { const last = persistWorld(); src.pause(); setPlaying(false); setHolding(false); setOther({ deviceId: myId, label: TAB, at: new Date().toISOString() }); void last.then(() => sync.flush()); s.watch(); };
  });
  const takeOver = async () => { try { if (account) { const s = seatOf(account.id); if (!s.mine) { await s.take(); await new Promise(r => setTimeout(r, 400)); } } await claimNow(); restart(); } catch (e) { setSyncState({ kind: 'error', message: errText(e) }); } };

  // ----- live sync between devices (0.14.0) -----
  // The device that runs the market writes where it is (sim/live) every 2 s while playing; every device asks the
  // gatekeeper every 2.5 s what changed and takes it: drawings, patches, templates, settings (not the layout, which
  // is per device), the lock, and — on a following device — the market itself, so its chart keeps moving.
  const gate = account?.gate ?? null;                          // a name change gives a new account object, not a new connection
  const signOutRef = useRef((m: string) => { account?.signOut(m); }); signOutRef.current = (m: string) => { account?.signOut(m); };
  const live = useMemo(() => (gate && sync && sync.remote instanceof GatewayStore ? new LiveSync(gate, sync.remote, sync) : null), [gate, sync]);
  const [liveStatus, setLiveStatus] = useState<LiveStatus | 'off'>(live ? 'starting' : 'off');
  const toMarketRef = useRef<(s: SettingsV2) => void>(() => undefined);
  const applyRef = useRef<(c: LiveChange[]) => void>(() => undefined);
  applyRef.current = (changes: LiveChange[]) => {
    const prefix = drawingsPrefix(wk);
    let paper = false;
    for (const { path, env } of changes) {
      if (path === PATHS.settings && env) {
        const merged = { ...(env.data as SettingsV2), layout: settings.layout };
        remoteSettings.current = JSON.stringify(merged);
        setSettings(merged); toMarketRef.current(merged);
        if (!multi && marketOf(merged) !== def.id) { src.pause(); setPlaying(false); void persistWorld().then(restart); return; }      // SIM shows another market now, on every device (0.43.0)
      } else if (path.startsWith(prefix)) {
        const id = path.slice(prefix.length);
        if (id === 'folders') { if (env) applyFolders((env.data as { folders: Folder[] }).folders || []); }
        else applyRemoteDrawing(id, env ? env.data as Drawing : null);
      } else if (path.startsWith(drawingsPrefix(REAL_WK))) { const id = path.slice(drawingsPrefix(REAL_WK).length); if (id === 'folders') { if (env) rdraw.applyFolders((env.data as { folders: Folder[] }).folders || []); } else rdraw.applyRemote(id, env ? env.data as Drawing : null);
      } else if (path.startsWith(drawingsPrefix(PAST_WK).slice(0, -1))) { const at = drawingsPrefix(pm.wk); if (!path.startsWith(at)) continue; const id = path.slice(at.length); if (id === 'folders') { if (env) pdraw.applyFolders((env.data as { folders: Folder[] }).folders || []); } else pdraw.applyRemote(id, env ? env.data as Drawing : null);
      } else if (hub?.applyRemote(path, env?.data ?? null)) { /* the key to the lock of the broker's keys was made on another device */
      } else if (notes.applyRemote(path, env ? env.data as JournalEntryV1 : null) || real.applyRemote(path, env?.data ?? null) || picks.applyRemote(path, env?.data ?? null) || cupsBook.applyRemote(path, env?.data ?? null) || rpS.applyRemote(path, env ? env.data as ReplayDoc : null) || rpR.applyRemote(path, env ? env.data as ReplayDoc : null) || rpP.applyRemote(path, env ? env.data as ReplayDoc : null) || pbook.applyRemote(path, env ? env.data as ReplayDoc : null)) { /* a review or a replay from another device (0.28.0) */
      } else if (path === presetsPath && env) applyRemotePresets((env.data as { presets: Preset[] }).presets || []);
      else if (multi) continue;                                  // the private market's lock, world and live position do not concern this screen
      else if (path === LOCK_PATH && env) {
        const lock = env.data as Lock;
        if (holdingRef.current && lock.deviceId !== myId && lock.at > claimedAt.current) { src.pause(); setPlaying(false); setHolding(false); setOther(lock); }
        else if (!holdingRef.current && lock.deviceId !== myId) setOther(lock);
      } else if (!holdingRef.current && path === savedAt && env) {
        const w = env.data as SimWorldV2;
        if (w.seed !== world.seed || w.createdAt !== world.createdAt) { restart(); return; }     // a new market was started there
        if (src.follow(w.steps, w.actions || []) === 'rebuild') { restart(); return; }
        src.restorePaper(w.paper); if (w.fx && src.fx && FX_KEYS.some(k => k !== 'volume' && w.fx![k] !== src.mk.fx[k])) { src.setMoney(w.fx, true); setWorld(x => ({ ...x, fx: w.fx })); } paper = true; heard.current = Date.now();
      } else if (!holdingRef.current && path === PATHS.live && env) {
        const l = env.data as SimLive; if (l.k && l.k !== wk) continue;                          // another market runs there: this device is about to be told
        if (src.follow(l.steps, src.actions) === 'rebuild') { restart(); return; }
        setPlaying(false); setFollowSpeed(l.playing ? l.speed : 0); heard.current = Date.now();
      }
    }
    if (paper) setPaperKey(k => k + 1);
    setTickKey(k => k + 1);
  };
  const [followSpeed, setFollowSpeed] = useState<number | null>(null);    // a following device: the other device's speed (0 = paused)
  const heard = useRef(Date.now());                              // when that device was last heard
  useEffect(() => {                                              // what it was doing when this screen opened
    if (!live || multi) return;
    void loadDoc(store, SIM_LIVE, PATHS.live).then(({ data: l }) => {
      if (l.k && l.k !== wk) return;
      const age = Date.now() - Date.parse(l.at); if (!l.at || !Number.isFinite(age)) return;
      setFollowSpeed(s => s ?? (!l.playing ? 0 : age < 30_000 ? l.speed : null));       // "playing" that is old: that device closed without a pause
    }).catch(() => undefined);
  }, [live, multi, store]);
  useEffect(() => {
    if (!live) return;
    live.onChanges = c => applyRef.current(c);
    live.onStatus = setLiveStatus;
    live.onSignedOut = () => signOutRef.current('This device was signed out. Please sign in again.');
    live.start();
    return () => live.stop();
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps
  const [showRole, setShowRole] = useState(false);               // ask for another role in the competition
  const [mpKey, setMpKey] = useState(0);                         // Multiplayer: the clock or the board changed
  useEffect(() => {
    if (!multi) return;
    multi.onUpdate = () => { setMpKey(k => k + 1); if (multi.kind === 'arena') onCups?.(multi.cups); };
    if (multi.kind === 'arena') { multi.onRebuild = restart; multi.onNews = text => setToast({ text }); multi.onEnd = () => { if (document.querySelector('.overlay')) setToast({ text: `${multi.name} is over.`, act: { label: 'See the results', run: () => setShowComp(multi.view.id) } }); else setShowComp(multi.view.id); }; }
    multi.onSignedOut = () => signOutRef.current('This device was signed out. Please sign in again.');
    multi.start();
    const t = multi.kind === 'arena' ? setInterval(() => { if (multi.view.until != null) setMpKey(k => k + 1); }, 1000) : null;     // the time to the next day counts down
    return () => { multi.stop(); if (t) clearInterval(t); };
  }, [multi]); // eslint-disable-line react-hooks/exhaustive-deps
  // the device that runs the market: where it is, every 2 s while playing, and at once on pause or a step
  const where = useCallback((): SimLive => ({ steps: src.steps, playing: src.playing, speed: src.currentSpeed, at: new Date().toISOString(), k: worldKey(world.seed, world.createdAt), a: src.actions.length }), [src, world.seed, world.createdAt]);
  const writeLive = useCallback(async () => {
    if (!sync || !live || !holdingRef.current || live.status === 'unsupported') return;
    try { await saveDoc(store, SIM_LIVE, PATHS.live, where()); } catch { /* the next round tries again */ }
  }, [sync, live, store, where]);
  useEffect(() => { if (!playing || !live) return; const t = setInterval(() => void writeLive(), 2_000); return () => clearInterval(t); }, [playing, live, writeLive]);
  // the same on this device twice a second (0.33.0): after a crash or a power cut the market goes on from less than a second before
  useEffect(() => {
    if (!playing || !sync || multi) return;
    let kept = -1; const keep = () => { if (!holdingRef.current || src.steps === kept) return; kept = src.steps; void keepDoc(store, SIM_LIVE, PATHS.live, where()); };
    const t = setInterval(keep, 500); return () => { clearInterval(t); keep(); };
  }, [playing, sync, multi, store, src, where]);
  useEffect(() => { if (holding) void writeLive(); }, [playing, holding]); // eslint-disable-line react-hooks/exhaustive-deps

  // saving
  const persistWorld = useCallback(async () => {
    if (!holdingRef.current) return;                            // never overwrite the device that runs the market
    try { const w = { ...world, steps: src.steps, actions: src.actions, paper: src.paperSnapshot() }; await saveDoc(store, SIM_WORLD, savedAt, w); setSaved({ ok: true, at: new Date() }); }
    catch { setSaved({ ok: false, at: null }); }
  }, [store, src, world, savedAt]);
  // the settings as last read from Drive (at opening, or taken from another device): not saved back. Before 0.17.1 a
  // device that had just opened wrote its copy back at once and could undo a newer change made on another device.
  const remoteSettings = useRef(JSON.stringify(boot.settings));
  // 0.26.0 fix: after a save, Drive holds this device's copy, so that copy is the one to compare with. Before, a setting changed
  // and changed back (After charges off, then on) matched the old copy and was never saved: Drive and the phone kept "off".
  // A change made while a save is on its way is saved right after it.
  const latestSettings = useRef(settings); latestSettings.current = settings;
  const savingSettings = useRef(false);
  const saveSettings = useCallback(async () => {
    if (savingSettings.current) return;                          // the running save checks again when it ends
    savingSettings.current = true;
    try {
      for (let i = 0; i < 5; i++) {
        const s = latestSettings.current, json = JSON.stringify(s);
        if (json === remoteSettings.current) break;
        await saveDoc(store, SETTINGS, PATHS.settings, s);
        remoteSettings.current = json; setSaved({ ok: true, at: new Date() });
      }
    } catch { setSaved({ ok: false, at: null }); }
    finally { savingSettings.current = false; }
  }, [store]);
  const settingsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);      // 0.33.0: 0.4 s after the first change, not after the last one: a long drag is saved on the way
  const settingsNow = useCallback(async () => { if (!settingsTimer.current) return; clearTimeout(settingsTimer.current); settingsTimer.current = null; await saveSettings(); }, [saveSettings]);
  useEffect(() => { if (JSON.stringify(settings) !== remoteSettings.current || savingSettings.current) settingsTimer.current ??= setTimeout(() => void settingsNow(), 400); }, [settings, settingsNow]);
  useEffect(() => () => { void settingsNow(); }, [settingsNow]);                               // another market is opened: what was just changed is saved first
  useEffect(() => { if (!playing) return; const t = setInterval(persistWorld, sync ? 5000 : 15000); return () => clearInterval(t); }, [playing, persistWorld, sync]);
  useEffect(() => { src.onAction = () => { void persistWorld().then(() => sync?.flush()); }; return () => { src.onAction = null; }; }, [src, persistWorld, sync]);
  // paper orders and fills are saved at once: on this device in the same moment, in Drive one to two seconds later
  useEffect(() => {
    src.onPaper = () => {
      setPaperKey(k => k + 1);                                  // a fill: patches follow the position (0.13.0)
      setTickKey(k => k + 1);                                   // the entry line and the monitor too, also while the market is paused (0.30.0)
      void persistWorld();
    };
    return () => { src.onPaper = null; };
  }, [src, persistWorld]);
  useEffect(() => () => { sync?.retire(); }, [sync]);           // another market, or this one opened again: the next one takes over what is not in Drive yet
  useEffect(() => { const s = [src, rp.src, rm.all]; for (const x of s) if (x) x.onNote = text => setToast({ text }); return () => { for (const x of s) if (x) x.onNote = null; }; }, [src, rp.src, rm.all]);
  // Patch alerts (0.15.0): every device reads the same 1-minute bars, so a device that follows rings too.
  const alertPrefs = useMemo(() => alertPrefsOf(settings.alerts), [settings.alerts]);
  // Sounds (0.38.0): his own orders and trades (also those of a practice replay), competitions, buttons
  const soundPrefs = useMemo(() => soundPrefsOf(settings.sounds, settings.alerts), [settings.sounds, settings.alerts]);
  useEffect(() => { setSounds(soundPrefs); }, [soundPrefs]);
  useTradeSounds(src, `${tickKey}:${paperKey}`); useTradeSounds(rp.src, `${rp.key}:${paperKey}`); useTradeSounds(rm.all?.paper ? rm.all : null, `${rm.n}:${rm.slow}:${paperKey}`); useCupSounds(hello, arena); useMarginWarning(arena, src, `${tickKey}:${paperKey}`, text => setToast({ text })); useMarginWarning(null, rp.src, `${rp.key}:${paperKey}`, text => setToast({ text })); useScreenSounds();
  // another market (or a rebuilt one) starts fresh; it watches from the minute it opened, not from when the drawings arrived
  const alertEng = useMemo(() => new AlertEngine(src.patchMarket().now, src.def.name), [src]), lineEng = useMemo(() => new LineAlerts(), [src]); // eslint-disable-line react-hooks/exhaustive-deps
  const alertNow = useRef<number | null>(null), alertSeq = useRef(0);
  const [alertLog, setAlertLog] = useState<AlertItem[]>([]);
  const [toasts, setToasts] = useState<AlertItem[]>([]);
  const [unread, setUnread] = useState(0);
  useEffect(() => { unlockAudioOnFirstGesture(); }, []);
  useEffect(() => { alertNow.current = null; setToasts([]); }, [src]);
  useEffect(() => { const m = src.patchMarket(), r = rm.all?.patchMarket() ?? m, again = (l: AlertItem[]) => l.map(a => { const x = a.real ? r : m; return { ...a, when: whenText(x, a.g, x.now) }; }); setAlertLog(again); setToasts(again); setTick(src.tick()); }, [settings.zone]); // eslint-disable-line react-hooks/exhaustive-deps
  /** What an alert is about: a drawing of SIM or the competition, or one on real NIFTY (0.57.0). */
  const aboutOf = (a: AlertItem) => (a.real ? rdraw.ds : ds).items[a.id];
  const ring = (src: SimSource, ds: DrawingSet, alertEng: AlertEngine, lineEng: LineAlerts, alertNow: { current: number | null }, name: string, real = false) => {
    const m = src.patchMarket(), now = m.now, from = alertNow.current ?? now;
    const items: AlertPatch[] = [], open = src.positionsDetailed();
    const liveOf = (pos: { key: string; n?: number } | undefined, closed: boolean) => { const x = pos && !closed ? open.find(q => q.key === pos.key && (!q.n || !pos.n || q.n === pos.n)) : null; return x ? { live: { tp: !!x.tp, sl: !!x.sl } } : {}; };
    for (const d of ds.list()) {
      if (!d.patch || (d.kind !== 'long' && d.kind !== 'short') || d.pts.length < 3) continue;
      const plan = geoOf(d.kind, d.pts), geo = sinceFill(plan, d.patch);
      if (geo.g1 <= from && !(d.patch.pos && (!d.patch.closed || (d.patch.pos.out ?? 0) >= from - 2))) continue;      // its time was over before the last check (a trade that is still open, or was closed just now, counts)
      const { c } = contractOf(plan, d.patch, m), held = m.positionLots(c, d.patch.closed ? undefined : d.patch.pos?.key);
      items.push({ id: d.id, pid: d.patch.pid, geo, linked: held > 0 || !!d.patch.pos, ...(d.patch.pos && !isOwn(d.patch.pos.key) ? { trade: true } : {}),      // of a position at his broker no order is known here: its levels ring by the price (0.58.0)
        ...liveOf(d.patch.pos, !!d.patch.closed), inTrade: d.patch.inTrade, muted: d.patch.alerts === false, closed: !!d.patch.closed, closedBy: d.patch.pos?.how, ...(d.patch.pos?.out != null ? { out: d.patch.pos.out } : {}), from: d.patch.pos?.g0,
        label: contractText(c, src.def.name).replace(' · Buy', '').replace(' · Sell', ' sell') + (held > 0 ? ` ×${held}` : '') });
    }
    alertNow.current = now;
    const m1 = src.mk.bars(1) as { bars: { g: number; h: number; l: number; c: number }[]; n: number };
    const evs: AlertEvent[] = alertEng.check(items, m1.bars, m1.n, now, m.spot, alertPrefs);
    const rang = lineEng.check(ds.list(), m1.bars, m1.n, now, m.spot);                    // lines and zones with a bell (0.32.0)
    if (alertPrefs.on && alertPrefs.kinds.line) for (const e of rang) { const d = ds.items[e.id]; if (d) evs.push({ key: `${e.id}|line|${e.edge}|${e.g}`, id: e.id, pid: '', kind: 'line', tone: 'warn', g: e.g, level: e.level, title: `${name} at ${f2(e.level)}`, text: d.text || d.name || drawingTitle(d) }); }
    if (!evs.length) return;
    const born = Date.now();
    const got: AlertItem[] = evs.map(e => ({ ...e, when: whenText(m, e.g, now), seq: ++alertSeq.current, born, ...(real ? { real: true as const, title: e.title.startsWith(name) ? e.title : `${name}: ${e.title}` } : {}) }));
    setAlertLog(l => [...got.slice().reverse(), ...l].slice(0, 200));
    setUnread(u => u + got.length);
    setToasts(t => {                                            // at most 3 on screen (0.30.0: five covered half the chart); those that would go anyway leave first, the bell keeps all
      let all = [...t, ...got];
      while (all.length > 3) { const i = all.findIndex(a => !sticky(a) || aboutOf(a)?.patch?.closed); all.splice(i >= 0 ? i : 0, 1); }
      return all;
    });
    if (alertPrefs.sound) sound('alert');
    if (alertPrefs.desktop) got.slice(-3).forEach(a => notifyDesktop(a.title, `${a.text} · ${a.when}`, a.key, () => pickAlert(a)));
    const stop = alertPrefs.pause === 'all' || (alertPrefs.pause === 'tpsl' && got.some(a => a.kind === 'tp' || a.kind === 'sl'));
    if (stop && !real && holdingRef.current && src.playing) {
      src.pause(); setPlaying(false); void persistWorld().then(() => sync?.flush());
      setNotice(`Market paused by the alert "${got[got.length - 1].title}" (Settings → Alerts). Press Play to go on.`);
    }
  };
  useEffect(() => { if (dsReady) ring(src, ds, alertEng, lineEng, alertNow, def.name); }, [tickKey, dsVersion, dsReady]); // eslint-disable-line react-hooks/exhaustive-deps
  // the same on real NIFTY, once a second, whatever he looks at (0.57.0)
  const realEng = useMemo(() => (rm.all ? { eng: new AlertEngine(rm.all.patchMarket().now, 'Real NIFTY'), lines: new LineAlerts(), now: { current: null as number | null } } : null), [rm.all]);
  useEffect(() => { if (realEng && rm.all && rdraw.ready) ring(rm.all, rdraw.ds, realEng.eng, realEng.lines, realEng.now, 'Real NIFTY', true); }, [rm.slow, realEng, rdraw.version, rdraw.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickAlert = (a: AlertItem) => { const there = !!rx; if (a.real) openReal(REAL_NIFTY, true); else { rpS.close(); setWs('trade'); } if (aboutOf(a)) { setSelDrawing([a.id]); if (there !== !!a.real) setTimeout(() => setSelDrawing([a.id]), 60); } };   // alerts are the live market's: a replay is left first. Coming from the other market, the choice is made when its drawings are there
  const dismissToast = useCallback((key: string) => setToasts(t => t.filter(a => a.key !== key)), []);
  // a pop-up about a trade that is closed (or a patch that was deleted) goes after 10 seconds like the others; it stays in the bell's log
  const staleToasts = toasts.filter(a => sticky(a) && (!aboutOf(a) || aboutOf(a).patch?.closed)).map(a => a.key).join(',');
  useEffect(() => { if (!staleToasts) return; const keys = staleToasts.split(','), t = setTimeout(() => setToasts(x => x.filter(a => !keys.includes(a.key))), 10_000); return () => clearTimeout(t); }, [staleToasts]);

  useEffect(() => {                                             // every minute: check who runs the market, save to Drive
    if (!sync || !holding) return;
    const t = setInterval(async () => {
      try {
        const lock = await sync.readLock(live?.status !== 'on');
        if (lock && lock.deviceId !== myId && lock.at > claimedAt.current) {
          src.pause(); setPlaying(false); setHolding(false); setOther(lock); return;
        }
        await persistWorld(); await claimNow(); await sync.flush();
      } catch (e) { setSyncState({ kind: 'error', message: errText(e) }); }
    }, 60_000);
    return () => clearInterval(t);
  }, [sync, holding, src, myId, persistWorld, claimNow, live]);
  useEffect(() => {
    const put = async () => { await Promise.all([settingsNow(), persistWorld()]); }, save = async () => { if (sync) { await sync.gather(); await sync.flush(); } else await put(); };
    sync?.before.add(put);
    const h = () => { if (document.visibilityState === 'hidden') void save(); };
    document.addEventListener('visibilitychange', h); window.addEventListener('pagehide', save);
    return () => { sync?.before.delete(put); document.removeEventListener('visibilitychange', h); window.removeEventListener('pagehide', save); };
  }, [persistWorld, settingsNow, sync]);


  // the capital and the break belong to the own SIM market: in Multiplayer a change of the theme put the SIM capital on the screen (0.30.0)
  const toMarket = (s: SettingsV2) => { if (multi) return; src.setCapital(s.paper.capital); src.breakMs = breakMsOf(s); };
  toMarketRef.current = toMarket;
  // the settings as they are now, also between two changes of the same click: the second one must not undo the first (0.32.0)
  const latest = useRef(settings); latest.current = settings;
  const update = (s: SettingsV2) => { latest.current = s; setSettings(s); toMarket(s); setTickKey(k => k + 1); };
  const togglePlay = () => {
    if (!holding) { void takeOver(); return; }                 // Play on a device that does not run the market takes it over
    if (src.playing) { src.pause(); setPlaying(false); void persistWorld().then(() => sync?.flush()); } else { src.play(src.currentSpeed); setPlaying(true); }   // the speed just chosen, even before the screen has re-drawn
  };
  // only the device that runs the market moves it: here these would move this screen's copy alone (0.27.1)
  const following = !!other && !holding && !multi;
  const setSpeed = (sp: number) => { if (following) return; setSpeedState(sp); src.setSpeed(sp); };
  const step = () => { if (following) return; if (src.atClose) src.openNextSession(); else src.advance(); persistWorld(); void writeLive(); };
  const openNow = () => { if (following) return; src.openNextSession(); persistWorld(); };

  const newWorld = async (seed: number, prefs?: FxPrefs) => {
    if (multi || rp.src) return;                                 // this market is not the device's own (0.30.0)
    src.pause(); setPlaying(false);
    const kind = def.id === 'nifty' ? AS_TODAY : { market: def.id, fx: fxPrefsOf(prefs ?? settings.fx?.[def.id], def) }, s2 = simOf(seed, def.id, kind); s2.setCapital(settings.paper.capital); s2.setControls(FRESH(def.id));
    const w: SimWorldV2 = { seed, steps: s2.steps, createdAt: new Date().toISOString(), engine: 'smart@1', actions: s2.actions, paper: null, ...kind };
    await saveDoc(store, SIM_WORLD, savedAt, w);
    setWorld(w); setSrc(s2); setTick(s2.tick()); setShowSettings(false); setToast({ text: `New simulated ${def.name} started (seed ${seed}).` });
  };
  /** Another rate, lot, margin, commission or volume for the market in dollars on this screen (0.43.0): why not, or null. */
  const setMoney = (v: FxPrefs): string | null => {
    if (multi || !holding || !world.fx) return 'This market is run by another device.'; const was = src.mk.fx;
    if (FX_KEYS.some(k => k !== 'volume' && v[k] !== was[k])) { const no = src.setMoney(v); if (no) return no; const w = { ...world, fx: { ...v, volume: world.fx.volume } }; setWorld(w); void saveDoc(store, SIM_WORLD, savedAt, { ...w, steps: src.steps, actions: src.actions, paper: src.paperSnapshot() }).then(() => sync?.flush()).catch(() => setSaved({ ok: false, at: null })); }
    if (v.volume !== (src.controls().per ?? was.volume)) src.setControls({ per: v.volume }); return null;
  };
  /** SIM shows another market (0.43.0): this one is saved where it is, and waits. */
  const openMarket = (m: MarketId) => {
    if (multi || m === def.id) return; src.pause(); setPlaying(false); const next = { ...latest.current, market: m }; latest.current = next; setSettings(next);
    void (async () => { await persistWorld(); try { await saveDoc(store, SETTINGS, PATHS.settings, next); remoteSettings.current = JSON.stringify(next); } catch { setNotice('The other market could not be opened: this device could not save. Please try again.'); return; } restart(); })();
  };
  // ----- the search (0.53.0) -----
  /** A market of SIM, from wherever he is: a competition stays as it is, and so does a replay (0.64.0); only who asks for the chart that is on the screen leaves the replay on it. */
  const goMarket = (m: MarketId) => {
    if (ws === 'trade' && !multi && m === def.id) rpS.close(); setWs('trade'); if (!multi) { if (m !== def.id) openMarket(m); return; }
    const next = { ...latest.current, market: m }; latest.current = next; setSettings(next); void saveDoc(store, SETTINGS, PATHS.settings, next).then(() => { remoteSettings.current = JSON.stringify(next); }).catch(() => undefined).then(() => onMode?.('sim'));
  };
  /** A real chart, and it is the one that opens the next time. live: without the replay on it. */
  const openReal = (id: string, live = false) => { if (id === REAL_NIFTY && (live || !!rx)) rpR.close(); update({ ...latest.current, real: { ...latest.current.real, last: id } }); setWs('real'); };
  /** The strikes that fit "24100 pe", in the next expiries that fit, with the price they have now. */
  const findOptions = (ask: OptionAsk): OptionHit[] | null => { if (rr || pl) return null;      // what options cost on that day is not to be had
    if (view.fx || !def.options) return null; const out: OptionHit[] = [], atm = view.getOptionChain(0).atm;
    for (const x of view.expiryList()) {
      if (out.length >= 6) break; if (!expiryFits(x.label, ask.exp)) continue; const K = Math.round((ask.K ?? atm) / 50) * 50; if (Math.abs(K - atm) > 2500) break;      // strikes every 50 points
      for (const type of ask.types) out.push({ key: `${x.d}|${K}|${type}`, name: `NIFTY ${K.toLocaleString('en-IN')} ${type}`, full: `${x.label.replace(' (W)', ', weekly').replace(' (M)', ', monthly')}${K === atm ? ', at the money' : ''}`, price: '₹' + f2(view.quote({ type, strike: K, expiry: x.d }).ltp), run: () => { setPicked({ type, K }); if (rl) { if (rl.paper) paperTicket({ kind: type, strike: K, exp: x.d, side: 1, nonce: Date.now() }); else if (!narrow && !layout.dockOpen) setLayout({ dockOpen: true }); return; } if (!pr) setWs('trade'); setTicketReq({ kind: type, strike: K, exp: x.d, side: 1, nonce: Date.now() }); if (!narrow && !layout.dockOpen) setLayout({ dockOpen: true }); if (narrow) setTimeout(() => document.querySelector('.ticket')?.scrollIntoView({ block: 'center' }), 120); } });
    }
    return out;
  };
  const findTests = useMemo(() => { const l = past.entries.flatMap(e => plansOf(e.set.id).map(p => ({ key: p.id, name: pastName(p.id), full: `candles of the past, ${spanText(e.set)}`, here: ws === 'past' && pm.plan === p.id && !!pm.src, run: () => { if (ws === 'past' && pm.plan === p.id && pm.src) openFile(p.id); else goFile(p.id); } }))); return l.length ? l : [{ key: 'all', name: 'Backtest', full: 'NIFTY 50 and NAS100 on candles of the past', here: ws === 'past', run: () => setWs('past') }]; }, [find, ws, pm.n, pm.plan, !!pm.src]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Fills the paper order ticket beside the real chart (0.58.0). */
  const paperTicket = (t: TicketPreset) => { setTicketReq({ ...t, real: true }); if (!narrow && !layout.dockOpen) setLayout({ dockOpen: true }); if (narrow) setTimeout(() => document.querySelector('.ticket')?.scrollIntoView({ block: 'center' }), 120); };
  const openSearch = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined); setFs(false); setFind(true); };
  const findKey = useRef(() => undefined as void); findKey.current = () => { if (!find && !document.querySelector('.overlay')) openSearch(); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (comboOf(e) !== (keyOf('search', latest.current.keys) || '-') || (!e.ctrlKey && !e.metaKey && !e.altKey && /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? ''))) return; e.preventDefault(); findKey.current(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Hands a file to the user: a normal download on the website, Claude's downloads capability inside Claude. */
  const download = async (name: string, text: string | Blob, mime: string) => {
    const c = claudeHost();
    if (c) {
      const dl = await c.use!('downloads') as { save(f: { filename: string; data: Blob | string }): Promise<unknown> } | null;
      if (!dl) { setNotice('Downloads are not available here.'); return; }
      try { await dl.save({ filename: name, data: new Blob([text], { type: mime }) }); } catch { setNotice('The download was not saved.'); }
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = document.createElement('a'); a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const doExport = async () => {
    await persistWorld();
    const file = await exportAll(store);
    await download(`maarg-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(file, null, 1), 'application/json');
  };
  const doCopy = async () => {
    try { await persistWorld(); await navigator.clipboard.writeText(JSON.stringify(await exportAll(store), null, 1)); return true; } catch { return false; }
  };
  const doImport = async (f: File) => {
    try {
      const file = JSON.parse(await f.text()) as BackupFile;
      await importAll(store, file);
      if (sync) await sync.flush();
      setShowSettings(false); restart();
    } catch (e) { setNotice('Could not restore: ' + ((e as Error).message || e)); }
  };

  // ----- layout -----
  const setLayout = (l: Partial<typeof layout>) => { const s = latest.current; update({ ...s, layout: { ...layout, ...s.layout, ...l } }); };
  const toggleFs = () => {
    const el = cardRef.current; if (!el) return;
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => undefined); return; }
    if (fs) { setFs(false); return; }                                   // leave the fallback mode
    if (document.fullscreenEnabled && el.requestFullscreen) el.requestFullscreen().catch(() => setFs(true));
    else setFs(true);                                                   // e.g. iPhone: fill the window instead
  };
  const toggleFsRef = useRef(toggleFs); toggleFsRef.current = toggleFs;
  useEffect(() => { if (!fs || document.fullscreenElement) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setFs(false); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [fs]);
  const openSettings = (at?: 'data') => { if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined); setFs(false); setShowSettings(at ?? true); };
  const resetLayout = () => { setDockW(DEFAULT_LAYOUT.dockWidth); setChartH(DEFAULT_LAYOUT.chartHeight); setLayout({ ...DEFAULT_LAYOUT, dockSide: undefined }); };
  const maxDock = Math.max(260, Math.min(760, winW - 480));
  const dockWidth = Math.min(dockW, maxDock);
  const dockOpen = layout.dockOpen || narrow, dockLeft = layout.dockSide === 'left';

  /** Alert popups lie over the older candles on the left of the chart; on a phone at the top of the screen, the ticket is below. */
  const alertAt = () => { if ((ws !== 'trade' && !rx && !pm.src) || atShelf) return { top: 'auto', bottom: narrow ? 12 : 52 }; const r = !narrow ? cardRef.current?.getBoundingClientRect() : null; return r && r.width > 460 ? { top: Math.round(r.top + 188), left: Math.round(r.left + 48), right: 'auto', width: 290 } : undefined; };
  const openObjects = () => { if (!layout.dockOpen) setLayout({ dockOpen: true }); setDockOpenTab(t => ({ tab: 'objects', n: (t?.n ?? 0) + 1 })); if (narrow) setTimeout(() => document.querySelector('.dock')?.scrollIntoView({ block: 'start' }), 60); };
  /** The chart as a PNG file, with the name, time and timeframe in the file name (Alt+S). */
  const saveImage = async () => {
    const c = chartRef.current; if (!c) return; const blob = await c.snapshot(); if (!blob) { setNotice('The chart image could not be made.'); return; }
    const t = view.tick(), name = `maarg-${settings.chart.tf}-${iso10(new Date())}-${String(t.time ?? '').replace(':', '')}.png`; await download(name, blob, 'image/png'); if (!claudeHost()) setToast({ text: `Saved ${name} in your downloads.` });
  };
  ownKeys.keys = settings.keys;                                              // for the menus and tips drawn below
  // saved layouts (0.32.0)
  const spaces = settings.workspaces ?? [], spaceNow = spaces.find(w => w.id === settings.workspace);
  const savedLayouts: SavedLayouts = {
    list: spaces, now: spaceNow?.id ?? null, changed: !!spaceNow && changedSince(settings, spaceNow), dockLeft, onDockLeft: left => setLayout({ dockSide: left ? 'left' : undefined }),
    open: id => { const w = spaces.find(x => x.id === id); if (!w) return; const next = openWorkspace(settings, w); update(next); setDockW(next.layout.dockWidth); setChartH(next.layout.chartHeight); setToast({ text: `Layout “${w.name}” opened.`, act: { label: 'Undo', run: () => { update(settings); setDockW(settings.layout.dockWidth); setChartH(settings.layout.chartHeight); } } }); },
    save: (name, id) => { const old = spaces.find(x => x.id === id || x.name === name), w = takeWorkspace(settings, name, old?.id); update({ ...settings, workspaces: old ? spaces.map(x => (x.id === old.id ? w : x)) : [...spaces, w], workspace: w.id }); setToast({ text: `Layout “${name}” saved.` }); },
    remove: id => { const before = settings; update({ ...settings, workspaces: spaces.filter(x => x.id !== id), ...(settings.workspace === id ? { workspace: undefined } : {}) }); setToast({ text: 'Layout deleted.', act: { label: 'Undo', run: () => update(before) } }); }
  };
  /** The shortcuts that are not about the chart alone. */
  const onAction = (id: string) => {
    const ticket = (kind: 'CE' | 'PE') => { if (rr) return; if (pl) { if (!narrow && !layout.dockOpen) setLayout({ dockOpen: true }); setToast({ text: 'Start a backtest first: an order needs a moment of the past.' }); return; } if (rl) { const K = rl.getOptionChain(0).atm; setPicked({ type: kind, K }); if (rl.paper) paperTicket({ kind, strike: K, side: 1, nonce: Date.now() }); else if (!narrow && !layout.dockOpen) setLayout({ dockOpen: true }); return; } if (!narrow && !layout.dockOpen) setLayout({ dockOpen: true }); setTicketReq(view.fx ? { kind: 'FUT', strike: 0, side: kind === 'CE' ? 1 : -1, nonce: Date.now() } : { kind, strike: view.getOptionChain(0).atm, side: 1, nonce: Date.now() }); };
    if (id === 'reset') chartRef.current?.reset(); else if (id === 'live') toLatest(); else if (id === 'goto') setShowGoTo(true); else if (id === 'help') setShowKeys(true); else if (id === 'chart') setShowChart(true);
    else if (id === 'image') void saveImage(); else if (id === 'full') toggleFs(); else if (id === 'dock') { if (!narrow) setLayout({ dockOpen: !layout.dockOpen }); } else if (id === 'buyce') ticket('CE'); else if (id === 'buype') ticket('PE');
    else if (id === 'ticket') { if (!layout.dockOpen) setLayout({ dockOpen: true }); setDockOpenTab(t => ({ tab: 'trade', n: (t?.n ?? 0) + 1 })); }
    else if (id === 'play' && !rp.src && !rl && !pm.src && !multi && holding) togglePlay();
  };
  /** In a file the latest candle may lie in months that are not here now (0.59.0). */
  const toLatest = () => { if (pl) pm.show(rpP.range.last, rpP.range.close, () => chartRef.current?.goLive()); else chartRef.current?.goLive(); };
  /** What can be done at a price of the chart (0.32.0): from the ⊕ at the axis, or in the right-click menu. */
  const lineAt = (price: number, alert: boolean) => {
    const now = new Date().toISOString(), id = newId(), g = view.patchMarket().now;
    vds.add({ id, kind: 'hline', pts: [{ g, p: price }], style: { ...drawStyle, ...(alert ? { color: '#ffb020', width: 1, line: 'dashed' as const, dash: true } : {}) }, ...(alert ? { alert: true } : {}), folder: null, hidden: false, locked: false, tfs: null, tf0: settings.chart.tf, created: now, updated: now }); setSelDrawing([id]);
  };
  const orderAt = (price: number, side: 1 | -1, type: 'LMT' | 'SL') => { setTicketReq({ kind: 'FUT', strike: 0, side, type, price, nonce: Date.now() }); if (!narrow && !layout.dockOpen) setLayout({ dockOpen: true }); if (narrow) setTimeout(() => document.querySelector('.ticket')?.scrollIntoView({ block: 'center' }), 60); };
  const atPrice = (price: number): MenuItem[] => { const t = f2(price), above = price > view.tick().spot, fut = view.fx ? '' : 'futures ', opt = (k: string) => (view.fx ? '' : ` (${k})`); return [
    ...(rp.src || pl ? [] : [{ label: `Alert at ${t}`, hint: keyText('alert'), onClick: () => lineAt(price, true) }]), { label: `Horizontal line at ${t}`, onClick: () => lineAt(price, false) },
    ...(rx || pl ? [] : [{ label: `Buy ${fut}at ${t}, ${above ? 'stop' : 'limit'}…`, sep: true, onClick: () => orderAt(price, 1, above ? 'SL' : 'LMT') }, { label: `Sell ${fut}at ${t}, ${above ? 'limit' : 'stop'}…`, onClick: () => orderAt(price, -1, above ? 'LMT' : 'SL') }] as MenuItem[]),
    { label: `Long plan from ${t}${opt('CE')}`, onClick: () => chartActions.current?.planAt('long', price) }, { label: `Short plan from ${t}${opt('PE')}`, onClick: () => chartActions.current?.planAt('short', price) }
  ]; };
  const lookMenu: MenuItem[] = [{ id: '', name: 'MAARG standard', theme: 'graphite' as const, colors: null, look: undefined }, ...READY_TEMPLATES, ...(settings.chartTemplates ?? [])].map(t => ({ label: t.name, onClick: () => update({ ...settings, theme: t.theme, customColors: t.colors ? { ...t.colors } : null, chart: { ...settings.chart, look: t.look ? { ...t.look } : undefined } }) }));
  const menuItems: MenuItem[] = menu ? menu.plus && menu.price != null ? [...atPrice(menu.price), { label: `Copy price ${f2(menu.price)}`, sep: true, onClick: () => { navigator.clipboard?.writeText(menu.price!.toFixed(2)); } }]
    : menu.drawing && chartActions.current ? drawingMenu(vds, selDrawing.includes(menu.drawing) ? selDrawing : [menu.drawing], chartActions.current,
    { tf: settings.chart.tf, alerts: !rp.src && !pl, onObjects: openObjects, onRemoved: ids => setSelDrawing(s => s.filter(x => !ids.includes(x))), onNote: (text, act) => setToast({ text, act }) }) : [
    ...(chartActions.current?.canPaste() ? [{ label: 'Paste', hint: 'Ctrl+V', onClick: () => chartActions.current?.paste() }] : []),
    ...(!rp.src && (!rl || deep) && menu.g != null ? [{ label: 'Bar Replay from this candle', onClick: () => rp.startAt(menu.g as number) }] : []),
    ...(rp.src && menu.g != null ? [{ label: 'Crop here', onClick: () => rp.startAt(menu.g as number) }] : []),
    ...(menu.price != null ? [{ label: `At ${f2(menu.price)}`, sub: atPrice(menu.price) }] : []),
    { label: 'Reset chart view', hint: keyText('reset'), onClick: () => chartRef.current?.reset() },
    { label: menu.price != null ? `Copy price ${f2(menu.price)}` : 'Copy price', disabled: menu.price == null, onClick: () => { if (menu.price != null) navigator.clipboard?.writeText(menu.price.toFixed(2)); } },
    { label: rp.src || pl ? 'Go to the latest candle' : 'Go to live', onClick: toLatest },
    { label: 'Go to date…', hint: keyText('goto'), onClick: () => setShowGoTo(true) },
    ...(menu.g != null || chartActions.current?.locked() ? [{ label: 'Lock vertical cursor line by time', checked: !!chartActions.current?.locked(), onClick: () => chartActions.current?.lockCursor(chartActions.current.locked() ? null : menu.g) }] : []),
    ...(vds.list().length ? [{ label: settings.chart.drawings === false ? 'Show all drawings' : 'Hide all drawings', hint: keyText('hide'), sep: true, onClick: () => update({ ...settings, chart: { ...settings.chart, drawings: settings.chart.drawings === false } }) }] : []),
    ...(vds.list().length ? [{ label: 'Object tree…', onClick: openObjects }, { label: `Remove ${vds.list().length} drawing${vds.list().length === 1 ? '' : 's'}`, danger: true, onClick: () => chartActions.current?.removeAll() }] : []),
    { label: `Magnet: ${({ off: 'Off', weak: 'Weak', strong: 'Strong' })[magnetModeOf(settings.chart)]} (click for ${({ off: 'Weak', weak: 'Strong', strong: 'Off' })[magnetModeOf(settings.chart)]})`,
      onClick: () => { const m = ({ off: 'weak', weak: 'strong', strong: 'off' } as const)[magnetModeOf(settings.chart)]; update({ ...settings, chart: { ...settings.chart, magnetMode: m, magnet: m !== 'off' } }); } },
    { label: 'Save chart as an image', hint: keyText('image'), sep: true, onClick: () => { void saveImage(); } },
    { label: fs ? 'Exit full screen' : 'Full screen chart', hint: keyText('full'), onClick: toggleFs },
    ...(narrow ? [] : [{ label: layout.dockOpen ? 'Hide side panel' : 'Show side panel', onClick: () => setLayout({ dockOpen: !layout.dockOpen }) }]),
    { label: 'Reset layout', onClick: resetLayout },
    { label: 'Keyboard and mouse…', hint: keyText('help'), sep: true, onClick: () => setShowKeys(true) },
    { label: 'Chart template', sub: lookMenu },
    { label: 'Chart settings…', hint: keyText('chart'), onClick: () => setShowChart(true) }
  ] : [];

  const mpLabel = multi ? multi.label() : null;            // Multiplayer: the gatekeeper's clock says open or closed
  void mpKey;
  /** After 15:30 the index stands still, its futures and later options trade on (0.60.0). */
  const afterIndex = def.index != null && src.mk.isLive() && src.mk.now().m >= def.index;
  const session = multi ? { market: (multi.open ? 'open' : 'closed') as 'open' | 'closed', nextOpen: null, reopensInMs: null } : src.session();
  const vTick = rp.src ? rp.src.tick() : pl ? pl.tick() : rl ? rl.tick() : tick;
  const prev = view.mk.prevClose(), change = (vTick.spot - prev) / prev * 100;
  const equity = view.marginAccount()?.equity, balance = equity == null ? view.getBalance().available : Math.round(equity);      // a margin account: what is free to trade with stands in its panel (0.43.0)
  /** ☆ beside a closed trade: into the Journal, or out of it (0.54.0). Whoever reviews a trade wants it there. */
  const star = (kind: 'paper' | 'replay', id: number, on = !picks.has(wk, pickKey(kind, id))) => { const s = here.find(x => x.src === kind && x.wk === wk), t = s?.trades.find(x => x.id === id); if (s && t) picks.set(s, [t], on); };
  const realStar = (id: number, on = !picks.has(REAL_WK, pickKey('paper', id))) => { const s = here.find(x => x.wk === REAL_WK), t = s?.trades.find(x => x.id === id); if (s && t) picks.set(s, [t], on); };
  const review = (kind: 'paper' | 'replay', id: number) => { star(kind, id, true); openJournal('sim', `${wk}:${pickKey(kind, id)}`); };
  const realMarks: MarkBook = { journal: notes.of(journalPrefix(REAL_WK)), idOf: t => t.id, stops: rStops, onReview: id => { realStar(id, true); openJournal('sim', `${REAL_WK}:${pickKey('paper', id)}`); }, star: { has: id => picks.has(REAL_WK, pickKey('paper', id)), toggle: id => realStar(id) } };
  const testMarks: MarkBook = { journal: notes.of(replayJournalPrefix(pm.wk)), idOf: t => replayTradeId(rpP.created, t.id), stops: rpP.book.stops, onReview: id => openJournal('test', `${pm.wk}:${id}`) };
  const marks: MarkBook = pm.src ? testMarks : rl ? realMarks : rp.src
    ? { journal: replayJ, idOf: t => replayTradeId(rp.created, t.id), stops: rp.book.stops, onReview: id => review('replay', id), star: { has: id => picks.has(wk, pickKey('replay', id)), toggle: id => star('replay', id) } }
    : { journal: paperJ, idOf: t => t.id, stops: paperStops, onReview: id => (multi ? openJournal('multi', `${multi.mp.id}:${id}`) : review('paper', id)), ...(multi ? {} : { star: { has: (id: number) => picks.has(wk, pickKey('paper', id)), toggle: (id: number) => star('paper', id) } }) };
  const mayTrade = pl ? false : rl ? !!rl.paper?.loaded && hub?.phase === 'on' : rr ? false : rp.src ? true : multi ? multi.open && tick.market !== 'closed' && (!arena || !!arena.hello?.me) : holding;
  const livePos = rp.src && !pr ? src.positionsDetailed() : [];      // behind a replay: the live positions, in the replay strip
  const localText = saved.ok ? (saved.at ? `Saved on this device ${clockTime(saved.at)}` : 'Saved on this device') : 'Not saved: storage blocked';
  const sign = sync ? saveSign({ state: syncState, last: inDrive.current, since: sync.since, n: sync.unsaved, keeps: sync.keeps, now: Date.now() }) : { text: localText, tip: localText, tone: saved.ok ? 'ok' as const : 'bad' as const };

  return (
    <div className="app">
      <TopBar spot={vTick.spot} change={change} realNifty={!!rx} past={pm.src && !atShelf ? pastName(pm.plan) : null} replay={!!rp.src} equity={equity != null} paperBalance={pl ? null : rx ? (rl?.paper ? balance : null) : arena && (!arena.acct || !!arena.acct.out) && !rp.src ? null : balance} save={sign} onSave={() => openSettings('data')} onSettings={() => openSettings()} workspace={ws} onSearch={openSearch} onWorkspace={w => { if (w === 'journal' && ws === 'past') setJst(s => ({ ...s, book: 'test' })); else if (w === 'journal' && !jOpen) setJst(s => ({ ...s, book: multi ? 'multi' : rp.src ? 'sim' : s.book })); if (w === 'journal' && ws !== 'journal') before.current = ws; setWs(w === 'trade' && ws === 'journal' && before.current !== 'journal' ? before.current : w); }}
        bell={<AlertBell log={alertLog} unread={unread} on={alertPrefs.on} onOpen={() => setUnread(0)} onClear={() => { setAlertLog([]); setUnread(0); }} onPick={pickAlert} sounds={{ mute: soundPrefs.mute, toggle: () => update({ ...latest.current, sounds: { ...soundPrefs, mute: !soundPrefs.mute } }) }} />}
        control={isOrganizer ? <button className="icon-btn" onClick={() => setShowControl('players')} aria-label="Master Control" title="Master Control: players, activity, invite codes">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M9 12l2 2 4-4" /></svg>
        </button> : undefined}
        name={view.def.name} market={!multi && !rp.src ? <MarketMenu now={def.id} at={src.mk.utc(src.mk.S.cursor)} onPick={openMarket} /> : multi && !rp.src ? <CupMenu cups={cups.filter(h => isNews(h))} now={arena?.mp.id ?? ''} name={def.name} may={h => canOpen(h, isOrganizer)} most={account?.gate.live ? 6 : 3} onPick={h => (canOpen(h, isOrganizer) ? openArena(h.id) : openAbout(h.id))} onStart={isOrganizer && account && (account.profile.version >= 11 || account.profile.version >= 9 && !cups.some(h => h.st !== 'ended')) ? m => { setMake(m ?? 'nifty'); setShowControl('multi'); } : undefined} /> : undefined}
        mode={mode} multiOn={!!multiInfo || mayOpen} onMode={m => { if (m === 'multi' && !multi && hello && hello.st !== 'ended' && !mayOpen) openAbout(hello.id); else onMode?.(m); }} onModes={() => { if (mode === 'sim' && hello && hello.st !== 'ended' && !mayOpen) openAbout(hello.id); else setShowModes(true); }}
        comp={<ArenaPill cups={cups} first={hello?.id} inside={arena?.mp.id ?? null} onClick={h => { setAbout(h?.id ?? null); if (isOrganizer && (h?.asks ?? 0) > 0) setShowControl('multi'); else setShowComp(true); }} />} />
      {ws === 'past' ? pm.src && !atShelf && <PastStrip hub={past} plan={pm.plan} replay={rpP.src ? { waits: !!(rpP.src as PastReplay).waiting } : null} onOpen={goFile} onData={() => { rpP.src?.pause(); setShelf(true); }} onBack={() => setWs('trade')} back={`${def.name} ${multi ? 'MULTI' : 'SIM'}`} /> : rx && hub ? <RealStrip hub={hub} src={rx} replay={rr && rp.src ? { when: rp.src.label() } : null} favs={settings.real?.favs ?? []} onOpen={openReal} onBack={() => setWs('trade')} back={`${def.name} ${multi ? 'MULTI' : 'SIM'}`} onBroker={() => setShowBroker(true)} /> : arena ? <ArenaStrip feed={arena} master={isOrganizer} onOpen={() => openAbout(arena.mp.id)} onResults={() => setShowComp(arena.view.id)} /> : multi?.kind === 'tape' && <MpBoardStrip feed={multi} go={hello && hello.st !== 'ended' ? { name: hello.name, run: () => (mayOpen ? openArena(hello.id) : openAbout(hello.id)) } : undefined} onNew={isOrganizer && account.profile.version >= 4 && !(hello && hello.st !== 'ended') ? () => { setMake('nifty'); setShowControl('multi'); } : undefined} />}
      <AlertToasts live={!!rp.src} items={(ws !== 'trade' && !rx && !pm.src) || atShelf ? toasts.slice(-1) : toasts} at={alertAt()} onDismiss={dismissToast} onPick={a => { pickAlert(a); dismissToast(a.key); }} />
      {other && !holding && !rp.src && ws !== 'real' && ws !== 'past' && (
        <div className="banner warn" role="status">
          <span>{liveStatus === 'on'
            ? `Following the market ${other.label === TAB ? 'in ' + TAB : 'on ' + other.label} live${followSpeed === 0 ? ' (paused there)' : followSpeed ? ` (${speedLabel(followSpeed)})` : ''}. Drawings, patches and settings you change here go there too. To play, pause or trade here, take the market over.`
            : `This market is running ${other.label === TAB ? 'in ' + TAB : `on another device (${other.label}, last saved ${clockTime(new Date(other.at))})`}. ${liveStatus === 'unsupported' ? 'Live following needs the gatekeeper update (Darbaan v2). ' : ''}The market here does not move until you take it over.`}</span>
          <button className="btn primary" onClick={() => void takeOver()}>Use the market here</button>
        </div>
      )}
      {notice && <div className="banner" role="status"><span>{notice}</span><button className="icon-btn" onClick={() => setNotice(null)} aria-label="Dismiss message">×</button></div>}
      {account?.profile.mustChange && <div className="banner warn" role="status"><span>The organizer reset your password. Choose your own now: Settings → Account → Change password.</span><button className="btn small" onClick={() => openSettings()}>Open Settings</button></div>}
      {ws === 'journal' && <JournalView st={jst} onSt={setJst} store={store} notes={notes} real={real} sim={picks} cups={cupsBook} tests={pbook} onTests={() => setWs('past')} here={here} signed={!!account} phone={narrow && winW <= 760} look={settings.journal?.look} onLook={look => update({ ...settings, journal: { ...settings.journal, look } })}
        charges={settings.risk.chargesInPnl} onCharges={on => update({ ...settings, risk: { ...settings.risk, chargesInPnl: on } })} download={(n, t, m) => void download(n, t, m)} say={(text, act) => setToast({ text, act })}
        canReplay={w => w === wk} onReplay={(w, id) => { const test = pbook.replayOf(w, id); if (test) { goOnWith(test.plan, test.id); return; } const t = rpS.book.trades.find(x => x.id === id); if (t && rpS.openSaved(t.replay)) setWs('trade'); }} />}
      {ws === 'real' && !rx && <RealView nifty={<RealNifty hub={hub} onNote={text => setToast({ text })} onNifty={() => goMarket('nifty')} journal={feedCtl} onJournal={openRealBook} />} id={settings.real?.last ?? null} favs={settings.real?.favs ?? []} onFavs={favs => update({ ...latest.current, real: { ...latest.current.real, favs } })} onOpen={openReal} onBack={() => setWs('trade')} back={`${def.name} ${multi ? 'MULTI' : 'SIM'}`} onNifty={() => goMarket('nifty')} zone={settings.zone ?? HOME_ZONE} dark={!isLight(pal.bg)} bg={pal.bg} />}
      {atShelf && <PastView hub={past} n={pm.n} last={pbook.last} hours={settings.past?.last ?? 'nifty'} onOpen={openFile} onGoOn={goOnWith} onAdd={() => setAdding(true)} onNote={(text, act) => setToast({ text, act })} signed={!!account} onBack={() => (pm.src ? setShelf(false) : setWs('trade'))} back={pm.src ? 'the chart' : `${def.name} ${multi ? 'MULTI' : 'SIM'}`} />}
      <main className={'workspace' + (narrow ? ' narrow' : dockLeft && dockOpen ? ' dock-left' : '')} hidden={(ws !== 'trade' && !rx && !pm.src) || atShelf}
        style={narrow ? undefined : { gridTemplateColumns: !dockOpen ? 'minmax(0, 1fr)' : dockLeft ? `${dockWidth}px 10px minmax(0, 1fr)` : `minmax(0, 1fr) 10px ${dockWidth}px` }}>
        <ChartPanel timer={!!settings.sim.timer} onTimer={on => { const s = latest.current; update({ ...s, sim: { ...s.sim, timer: on } }); }} money={moneyKey()} zone={settings.zone ?? HOME_ZONE} onZone={zone => update({ ...latest.current, zone })} canTrade={mayTrade} onTraded={() => setPaperKey(k => k + 1)} futures={ticketFut} feed={feed} pal={pal} chart={settings.chart} tickKey={vKey} playing={playing} speed={speed} live={vTick.live} session={rp.src ? rp.src.session() : pl ? pl.session() : rl ? rl.session() : session} onOpenNow={openNow} src={view} canReplay={!rx || deep} multi={pl ? { state: 'closed', text: 'BACKTEST', past: true } : rx ? { state: rx.awake && hub?.phase === 'on' ? 'live' : 'closed', text: hub?.phase === 'on' ? 'Closed' : 'No live prices', real: true } : mpLabel}
          marks={marks} replay={rp} behind={pm.src ? null : rr ? { spot: rr.tick().spot, open: 0, pnl: 0 } : { spot: tick.spot, open: livePos.length, pnl: livePos.reduce((a, x) => a + openPnl(x, settings.risk.chargesInPnl), 0) }}
          follow={following && !rx && !pm.src ? { speed: followSpeed, heard } : null}
          onChart={c => { const s = latest.current; update({ ...s, chart: { ...s.chart, ...c } }); }}
          onPlay={togglePlay} onSpeed={setSpeed} onStep={step} onContext={setMenu} onHelp={() => setShowKeys(true)} onGoTo={() => setShowGoTo(true)} onSnapshot={() => { void saveImage(); }} chartRef={chartRef}
          cardRef={cardRef} fullscreen={fs} onFullscreen={toggleFs} height={narrow && !fs ? chartH : undefined}
          dockOpen={narrow ? null : layout.dockOpen} onDock={() => setLayout({ dockOpen: !layout.dockOpen })}
          ds={vds} dsVersion={vds.version} tool={tool} onTool={setTool} selected={selDrawing} onSelect={setSelDrawing} drawStyle={drawStyle} onDrawStyle={setDrawStyle}
          presets={presets} onPresets={savePresets} onImportTools={f => { void f.text().then(t => setPack(readPack(JSON.parse(t)) ?? 'bad')).catch(() => setPack('bad')); }} onExportTools={how => { void exportTools(how); }} picked={picked} onNote={(text, act) => setToast({ text, act })} onChartSettings={() => setShowChart(true)} saved={savedLayouts} keys={settings.keys} onAction={onAction} onActive={setActiveChart} onAlertAt={price => { if (pm.src) setToast({ text: 'Alerts are for markets that go on. In a backtest the stop and the target of a trade do this.' }); else if (rp.src) setToast({ text: 'Alerts are for the live market. Leave the replay first.' }); else lineAt(price, true); }}
          onPurse={k => { const real = { ...latest.current.real }; if (k === 'own') real.purse = 'own'; else delete real.purse; update({ ...latest.current, real }); }}
          onTradePatch={(d, r, w) => {
            if (d.patch) vds.update(d.id, { patch: { ...d.patch, pending: true, contract: r.c } }, false);   // the trade fixes the contract
            setTicketReq({ kind: r.c.type, strike: r.c.K, exp: r.c.type === 'FUT' ? undefined : r.c.exp, side: r.c.side === 'buy' ? 1 : -1, lots: r.lots, ...(w.tp ? { niftyTarget: d.pts[1].p } : {}), ...(w.sl ? { niftyStop: d.pts[2].p } : {}), from: d.patch?.pid, patchEnd: d.pts[1].g, nonce: Date.now(), ...(rl ? { real: true } : {}) });
            if (!narrow && !layout.dockOpen) setLayout({ dockOpen: true });
          }}
          risk={riskPrefs}
          onRisk={r => update({ ...settings, risk: { ...settings.risk, ...(r.minLoss != null ? { minLoss: r.minLoss } : {}), ...(r.maxLoss != null ? { maxLoss: r.maxLoss } : {}), ...(r.rr != null ? { rr: r.rr } : {}), ...(r.charges != null ? { chargesInPnl: r.charges } : {}) } })} />
        {narrow
          ? <Splitter orientation="horizontal" value={chartH} min={300} max={Math.max(400, Math.round(window.innerHeight * 0.9))} dir={1} label="Chart height"
              onChange={setChartH} onCommit={v => setLayout({ chartHeight: v })} onReset={() => { setChartH(DEFAULT_LAYOUT.chartHeight); setLayout({ chartHeight: DEFAULT_LAYOUT.chartHeight }); }} />
          : dockOpen && <Splitter orientation="vertical" value={dockWidth} min={260} max={maxDock} dir={dockLeft ? 1 : -1} label="Side panel width"
              onChange={setDockW} onCommit={v => setLayout({ dockWidth: v })} onReset={() => { setDockW(DEFAULT_LAYOUT.dockWidth); setLayout({ dockWidth: DEFAULT_LAYOUT.dockWidth }); }} />}
        {dockOpen && rx && hub && <RealDock src={rx} past={rr ? rp.src as RealReplay : null} risk={riskPrefs} hub={hub} tickKey={vKey} ds={vds} dsVersion={vds.version} sel={selDrawing} onSel={setSelDrawing} tf={settings.chart.tf} picked={picked} onPick={(type, K) => setPicked({ type, K })} onExpiry={setRealExp} openTab={dockOpenTab} journal={feedCtl} onJournal={openRealBook}
          trade={{ can: mayTrade, charges: settings.risk.chargesInPnl, onCharges: on => update({ ...latest.current, risk: { ...latest.current.risk, chargesInPnl: on } }), ticket: ticketReq?.real ? ticketReq : null, limits: limitsOf(settings.risk.day), auto: { on: settings.autoPatch !== false, set: on => update({ ...latest.current, autoPatch: on }) }, marks: realMarks, onTraded: () => setPaperKey(k => k + 1), onBroker: () => setShowBroker(true) }} />}
        {dockOpen && pl && <PastDock rp={rpP} name={pastName(pm.plan)} options={pl.def.options} ds={vds} dsVersion={vds.version} sel={selDrawing} onSel={setSelDrawing} tf={settings.chart.tf} capital={settings.past?.capital ?? settings.paper.capital} onCapital={capital => update({ ...latest.current, past: { ...latest.current.past, capital } })} charges={settings.risk.chargesInPnl} onJournal={() => openJournal('test', null)} openTab={dockOpenTab} />}
        {dockOpen && !rx && !pl && <Dock key={rp.src ? rp.id : 'live'} onMoney={setMoney} autoPatch={{ on: settings.autoPatch !== false, set: on => update({ ...latest.current, autoPatch: on }) }} wide={narrow || maxDock < 620 ? null : { on: dockWidth >= 600, toggle: () => { const w = dockWidth >= 600 ? DEFAULT_LAYOUT.dockWidth : Math.min(700, maxDock); setDockW(w); setLayout({ dockWidth: w }); } }} xray={settings.chart.xray} tickKey={vKey} src={view} chain={view.getOptionChain(6)} tick={vTick} seed={world.seed} steps={src.steps} speed={speed} playing={playing}
          dayLimits={limitsOf(settings.risk.day)}
          replay={rp.src ? { when: rp.src.label(), started: rp.started, drawings: vds.list().length, test: !!pr } : null}
          following={following} marks={marks}
          canTrade={mayTrade} onKind={k => setTicketFut(k === 'FUT')} onTraded={() => setPaperKey(k => k + 1)} arena={pr ? null : arena} onAskRole={() => setShowRole(true)}
          multi={multi && !pr ? { name: multi.name, players: multi.kind === 'tape' ? multi.board?.players ?? 0 : multi.view.players, closedText: multi.closedText } : null} chargesInPnl={settings.risk.chargesInPnl} onCharges={on => update({ ...settings, risk: { ...settings.risk, chargesInPnl: on } })}
          ds={vds} dsVersion={vds.version} selDrawing={selDrawing} onSelDrawing={setSelDrawing} tf={settings.chart.tf} onPick={(type, K) => setPicked({ type, K })} ticket={ticketReq?.real ? null : ticketReq}
          risk={riskPrefs} openTab={dockOpenTab} />}
      </main>
      <footer className={'statusbar' + (ws === 'real' || ws === 'past' ? ' only' : '')}>{ws === 'past' ? <><span className="pill past">BACKTEST</span>{pr && <span className="pill sim rp">REPLAY</span>}{pm.src && !atShelf && <span className="mono">{vTick.date} · {vTick.clock}</span>}<span className="muted sb-note">Real candles of the past, from files.{pm.src?.def.options ? ' Option prices are worked out from them.' : ''}{pr ? ' Practice money.' : ''} Your {multi ? 'competition' : 'simulated market'} goes on behind them.</span><span className="spacer" /></> : rr ? <><span className="pill rv">REAL</span><span className="pill sim rp" title="The chart shows the past; real NIFTY goes on behind it">REPLAY</span><span className="mono">{vTick.date} · {vTick.clock}</span><span className="muted sb-note">Real candles of the past, to look and to plan with patches. There is no account in this replay: what an option cost then is not to be had.</span><span className="spacer" /></> : rl ? <><span className="pill rv">REAL</span><span className={'pill ' + (rl.awake ? 'open' : 'closed')}>{rl.awake ? 'Market open' : 'Market closed'}</span><span className="mono">{vTick.date} · {vTick.clock}</span><span className="muted sb-note">Prices of the exchange through {hub?.who ? BROKERS[hub.who].name : 'your broker'}, for you alone. {rl.paper ? 'Orders here are on paper; nothing goes to a broker.' : 'MAARG sends no orders.'} Your {multi ? 'competition' : 'simulated market'} goes on behind them.</span><span className="spacer" /></> : ws === 'real' ? <><span className="muted">Real charts, only to look at. Your {multi ? 'competition' : 'simulated market'} goes on behind them.</span><span className="spacer" /></> : <>
        <span className={'pill sim' + (multi ? ' multi' : '')}>{multi ? 'MULTI' : 'SIM'}</span>
        {rp.src && <span className="pill sim rp" title="The chart shows the past; the live market goes on behind it">REPLAY</span>}
        <span className={'pill ' + (session.market === 'closed' ? 'closed' : 'open')}>{multi?.status === 'error' ? 'Not connected' : session.market === 'closed' ? 'Market closed' : afterIndex ? 'Index closed' : 'Market open'}</span>{afterIndex && session.market !== 'closed' && <span className="muted sb-late" title="The index has closed. Futures, and options of later expiries, trade on; what expired today was settled at 15:30.">F&O until {src.mk.clock(src.mk.now().d * src.mk.DAY + src.mk.lenOf(src.mk.now().d) - 1, 60)}</span>}
        <span className="mono">{tick.date} · <SimClock src={src} /></span>
        <span className="muted">{multi ? (multi.status === 'error' ? 'Reconnecting…' : arena ? (arena.real ? 'Real time' : `Forward time · ${arena.view.speed}x`) : 'Real time (IST)') : playing ? speedLabel(speed) : following ? 'Following' + (followSpeed ? ` · ${speedLabel(followSpeed)}` : followSpeed === 0 ? ' · paused there' : '') : 'Paused'}</span>
        {arena && arena.ms !== undefined && multi?.status !== 'error' && <span className="pill open" title="This competition runs on the live server: the time that a message needs to get there and back">Live server{arena.ms == null ? '' : ` · ${arena.ms} ms`}</span>}
        {live && <span className={'pill ' + (liveStatus === 'on' ? 'open' : 'closed')} title={liveStatus === 'unsupported' ? 'Update the gatekeeper to Darbaan v2 for live sync between devices' : 'Changes on your other devices appear here within a few seconds'}>{liveStatus === 'on' ? 'Live sync' : liveStatus === 'unsupported' ? 'Live sync: update needed' : liveStatus === 'error' ? 'Live sync: retrying' : 'Live sync…'}</span>}
        {!rp.src && <TurnoverLine src={src} />}
        <span className="muted sb-note" title={`Not real ${def.name} data`}>{multi ? `Shared simulated market. Not real ${def.name} data.` : `Simulated market. Not real ${def.name} data.`}</span>
        <span className="muted sb-who"><span title={account ? `Signed in as ${account.profile.name} (${account.id}). Data in Google Drive` : undefined}>{account ? `Signed in as ${account.profile.name}${account.profile.name.toLowerCase() !== account.id.toLowerCase() ? ` (${account.id})` : ''}${account.profile.role === 'admin' && account.profile.version >= 3 ? ' · organizer' : ''} · Data in Google Drive` : sync ? 'Google Drive: My Drive › NIFTY_Terminal' : boot.drive ? 'Google Drive: not connected' : 'Google Drive: open the terminal inside Claude to sync'}</span></span></>}
        <Clocks prefs={settings.clocks} onChange={clocks => update({ ...latest.current, clocks })} />
      </footer>
      {menu && menuItems.length > 0 && <ContextMenu key={menu.x + ':' + menu.y} x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />}
      {toast && createPortal(<div className="toast" role="status"><span>{moneyText(toast.text)}</span>{toast.act && <button className="btn small" onClick={() => { toast.act!.run(); setToast(null); }}>{toast.act.label}</button>}</div>, document.fullscreenElement ?? document.body)}
      {showChart && <Front><ChartSettings settings={settings} onChange={update} onClose={() => setShowChart(false)} second={activeChart === 1} flow={!multi} /></Front>}
      {pack && <Front><ImportTools pack={pack} presets={presets} ready={presetsReady} id={account?.id ?? 'this terminal'} onImport={importTools} onClose={() => setPack(null)} /></Front>}
      {showKeys && <Front><Shortcuts touch={navigator.maxTouchPoints > 0} keys={settings.keys} onKeys={k => update({ ...settings, keys: k })} onClose={() => setShowKeys(false)} /></Front>}
      {showGoTo && (() => { const r = pl ? rpP.range : chartRef.current?.dateRange(); return r && <Front><GoToDate first={r.first} last={r.last} start={r.last} open={view.mk.clock(view.mk.now().d * view.mk.DAY)} onClose={() => setShowGoTo(false)} onGo={(d, t) => { if (pl) pm.show(d, t, () => chartRef.current?.goToDate(d, t)); else chartRef.current?.goToDate(d, t); }} /></Front>; })()}
      {showControl && account && isOrganizer && <MasterControl account={account} start={showControl} make={make} onClose={() => { setShowControl(false); setMake(null); }} onCups={l => onCups?.(l)} cup={about ?? hello?.id ?? null} onOpenArena={openArena}
        fx={{ saved: settings.fx ?? {}, save: (m, v) => update({ ...latest.current, fx: { ...latest.current.fx, [m]: v } }), now: !multi && src.fx && holding ? { id: def.id, use: setMoney } : null }} />}
      {adding && <AddData hub={past} n={pm.n} by={account?.profile.name} onClose={() => setAdding(false)} onDone={(text, id) => { setAdding(false); setToast({ text }); if (past.now?.entry.set.id === id && past.stale) past.shut(); }} />}
      {find && <Search market={multi || ws === 'real' || ws === 'past' ? null : def.id} cup={ws === 'real' || ws === 'past' ? null : arena?.mp.id ?? null} tag={rp.src ? 'REPLAY' : rl ? 'REAL' : multi ? 'MULTI' : 'SIM'} nifty={!hub?.brokers.some(b => b.at) ? null : hub.phase === 'on' ? { state: rm.all?.awake ? 'live' : 'closed now', ok: !!rm.all?.awake } : { state: hub.can ? 'connected' : hub.phase === 'trades' ? 'no prices yet' : 'log in at the broker', ok: false }} cups={cups.filter(h => isNews(h))} may={h => canOpen(h, isOrganizer)} options={findOptions} favs={settings.real?.favs ?? []} tests={findTests} onMarket={goMarket} onReal={openReal} onClose={() => setFind(false)}
        onCup={h => { if (ws === 'trade' && h.id === arena?.mp.id) rpS.close(); setWs('trade'); if (h.id === arena?.mp.id) return; if (canOpen(h, isOrganizer)) openArena(h.id); else openAbout(h.id); }} />}
      {rp.box !== 'off' && <Front><ReplayLogs r={rp} name={pm.src ? `${pastName(pm.plan)} BACKTEST` : rx ? 'NIFTY 50 REAL' : multi ? multi.name : `${def.name} SIM`} charges={settings.risk.chargesInPnl} account={!rx} /></Front>}
      {showBroker && hub && <BrokerDialog hub={hub} onNote={text => setToast({ text })} onClose={() => setShowBroker(false)} />}
      {showModes && <ModeDialog mode={mode} real={ws === 'real'} past={{ here: ws === 'past', text: past.entries.length ? past.entries.map(e => (e.set.id === 'nifty' ? 'NIFTY 50' : 'NAS100') + ', ' + spanText(e.set)).join('; ') : 'NIFTY 50 and NAS100, from files', open: () => setWs('past') }} nifty={{ state: !hub ? 'Needs a broker, which only the owner of MAARG can connect' : hub.phase === 'on' && hub.who ? `Connected through ${BROKERS[hub.who].name}` : hub.phase === 'login' || (hub.phase === 'idle' && !hub.can) ? 'Log in to your broker' : hub.phase === 'idle' ? 'Connected' : hub.phase === 'trades' ? 'Your trades come through, prices do not yet' : 'Through your broker: Zerodha or Upstox', on: hub?.phase === 'on', open: () => openReal(REAL_NIFTY), ...(hub ? { broker: () => { if (hub.phase === 'off') void hub.start(); setShowBroker(true); } } : {}) }} onSearch={openSearch} onReal={() => setWs('real')} multi={multiStatus} market={!multi ? { now: def.id, at: src.mk.utc(src.mk.S.cursor), pick: goMarket } : undefined} onMode={(m, older) => onMode?.(m, older)} onCup={h => { setShowModes(false); setWs('trade'); if (canOpen(h, isOrganizer)) openArena(h.id); else openAbout(h.id); }} onComp={() => { setShowModes(false); openAbout(); }} onMaster={() => { setShowModes(false); setShowControl('multi'); }} onClose={closeModes} />}
      {showComp && account && <CompDialog key={String(showComp)} code={linked} record={typeof showComp === 'string' ? showComp : undefined} gate={account.gate} cups={cups} first={about ?? hello?.id ?? null} here={arena?.mp.id ?? null} master={isOrganizer} onCups={l => onCups?.(l)} onOpen={openArena} onMaster={id => { setAbout(id ?? null); setShowComp(false); setShowControl('multi'); }} me={account.profile.uid} onReview={id => { setShowComp(false); openPast(id); }} onClose={() => setShowComp(false)} />}
      {showRole && arena && <RoleDialog feed={arena} onClose={() => setShowRole(false)} onDone={text => { setShowRole(false); setToast({ text }); }} />}
      {showSettings && <SettingsDialog def={def} rates={rates} start={showSettings === true ? undefined : showSettings} settings={settings} seed={world.seed} storageKind={store.kind} account={account} save={sync ? sign : undefined} onChange={update} onClose={() => setShowSettings(false)} onKeys={() => { setShowSettings(false); setShowKeys(true); }} onLook={() => { setShowSettings(false); setWs('trade'); setShowChart(true); }} following={following} notSim={multi ? 'multi' : rpS.src ? 'replay' : null} cupTime={arena?.master && arena.view.st !== 'ended' ? <><h3>Multiplayer: time of {arena.name}</h3><p className="note tight">For all players in the same moment.</p><CupTime feed={arena} /></> : undefined} trades={src.closedTrades().length}
        onNewWorld={newWorld} onExport={doExport} onCopy={doCopy} onImport={doImport} />}
    </div>
  );
}
