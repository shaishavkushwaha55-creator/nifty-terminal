// Bar Replay in the terminal (0.27.0): choosing where to start, playing, saving and coming back.
// A replay is its own session: a moment in the past, a practice account and its own drawings. The live market goes on
// behind it. Time never goes back past a trade inside one session (that would make the test false): an earlier start is a
// new session, and the old one stays saved with its trades.
// Since 0.64.0 a replay that is open stays open: after a reload, and when he comes back from another market, it stands where it was, paused. And every market has three logs
// (core/replayLogs.ts): replays that wait side by side; a new one takes an empty log, or the one he chooses, and what was in that one goes to the older replays.
import { WD, shownZone, wallOf } from '../core/time';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { SimSource, ClosedTrade } from '../core/data/SimSource';
import { REPLAY_RATES, ReplaySource, type ReplayUnit } from '../core/data/ReplaySource';
import { makeReplay, type ReplayTf } from '../core/sim/replay';
import { DrawingSet } from '../chart/drawings';
import { FRESH_MS, NAME_MAX, freeLog, hasNothing, keepOpen, logName, logsOf, numbered, olderOf, openReplay, type LogNo } from '../core/replayLogs';
import { Seat } from '../core/seat';
import type { TF } from '../chart/Chart';
import type { Store } from '../core/storage/Store';
import { SyncStore } from '../core/storage/SyncStore';
import { keepDoc, loadDoc, saveDoc } from '../core/storage/docs';
import { REPLAY, replayPrefix, type ReplayDoc } from '../core/storage/schemas';
import { netOf } from '../core/journal';
import { replayBook, type ReplayBook } from '../core/replayJournal';
import { inr } from './format';
import type { Kept } from '../core/real/kept';

/** A market from a file (0.59.0): its days are many years, the minutes of only some months are here. */
export interface Far { /** the minutes around a place are here */ has(g: number): boolean; /** brings them; hold: a replay with an open trade stands there and goes along */ aim(g: number, hold: number | null): Promise<'ok' | 'far' | 'no'>; /** the end of its first day, and its last minute */ first: number; last: number }
const BUSY = 'A position or an order is open. An earlier start begins a new replay in this log, and this one goes to Older replays as it stands.';
interface Session { id: string; created: string; startG: number; src: ReplaySource; ds: DrawingSet; /** how its places in time are saved */ kept: Kept | null; /** its market */ wk: string; /** its log; 0: an older replay */ slot: 0 | LogNo; name: string; /** on candles from a file */ far: boolean }
export interface ReplayCtl {
  state: 'off' | 'pick' | 'on';
  src: ReplaySource | null; ds: DrawingSet | null; id: string;
  /** Where this replay began: "14 Mar '24 · 10:35". */
  started: string;
  /** Changes with every step, trade and drawing: what shows the replay redraws on it. */
  key: number;
  /** trade: the closed trade it is about (its number in this replay), to mark its setup right there. undo: back to where the replay stood before the chart was cropped (0.61.0). */
  note: { text: string; good: boolean; trade?: number; undo?: () => void } | null;
  /** A choice to confirm (an open position would be left unfinished). */
  ask: { text: string; yes: string; run: () => void } | null; clearAsk: () => void;
  /** The replays of this market, the one used last first, and taking one away for good (0.59.0). */
  list: ReplayDoc[]; remove: (id: string) => void;
  /** Log 1 to 3, null where one is empty, and the older replays (0.64.0). */
  logs: (ReplayDoc | null)[]; older: ReplayDoc[];
  /** The log that is open, or that the next replay begins in; no 0: an older replay. */
  log: { no: 0 | LogNo; name: string } | null;
  /** The window with the logs. full: a new replay waits, and he says which log makes room for it. */
  box: 'off' | 'choose' | 'full'; openBox: () => void; closeBox: () => void;
  /** From that window: a new replay (the candle comes next), one in the place of this log, and a name. */
  startNew: () => void; replace: (no: LogNo) => void; rename: (id: string, name: string) => void;
  /** The closed trades of every replay of this market, for the journal (0.28.0). */
  book: ReplayBook;
  /** When the open replay was made (real time): with a trade's number it gives the trade's number in the journal. */
  created: string;
  /** Opens a saved replay again, from the journal. */
  openSaved: (id: string) => boolean;
  /** Live sync: a replay changed on another device. */
  applyRemote: (path: string, doc: ReplayDoc | null) => boolean;
  /** The days a replay can start on (YYYY-MM-DD), and when a session opens and closes, in the player's time zone. */
  range: { first: string; last: string; open: string; close: string };
  /** The active chart's timeframe, set by the chart panel. */
  tf: React.MutableRefObject<TF>;
  toggle: () => void; close: () => void;
  /** Stop choosing a candle: back to the replay, or to the live chart when none is open. */
  cancelPick: () => void;
  startAt: (g: number) => void; goTo: (date: string, time: string) => void; random: () => void; firstDay: () => void; /** Crop the chart again: choose an earlier candle, as often as he likes */ pickAgain: () => void; /** another market comes on the screen: it waits where it is */ rest: () => void;
  step: () => void; back: () => void; playPause: () => void; setRate: (n: number) => void; setUnit: (u: ReplayUnit) => void;
}

export function useReplay(o: { src: SimSource; store: Store; wk: string; capital: number; charges: boolean; onSwitch: () => void; /** real prices (0.57.0): their own kind of replay, and how its places in time are saved */ make?: (src: SimSource, capital: number) => ReplaySource; kept?: Kept | null; far?: Far | null; /** the market is on the screen: the replay that was open there goes on (0.64.0) */ ready: boolean; /** Google has not answered yet, and this device may not have the latest of it (0.66.0): the replay is shown, and saved only when he did something in it */ wait?: boolean; /** what has to be said while no replay is open */ say: (text: string) => void }): ReplayCtl {
  const [cur, setCur] = useState<Session | null>(null);
  const curRef = useRef(cur); curRef.current = cur;
  const [picking, setPicking] = useState(false);
  const [key, bump] = useReducer((k: number) => k + 1, 0);
  const [note, setNote] = useState<ReplayCtl['note']>(null);
  const [ask, setAsk] = useState<ReplayCtl['ask']>(null);
  const [all, setAllState] = useState<ReplayDoc[]>([]);
  const allRef = useRef<ReplayDoc[]>([]);
  const setAll = useCallback((l: ReplayDoc[]) => { allRef.current = l; setAllState(l); }, []);
  const putDoc = useCallback((d: ReplayDoc) => setAll([...allRef.current.filter(x => x.id !== d.id), d]), [setAll]);
  const [here, setHere] = useState('');                              // the market whose replays were read
  const [box, setBox] = useState<ReplayCtl['box']>('off');
  /** The log the next new replay begins in, and what waits until he has said which one makes room. */
  const goal = useRef<{ no: LogNo; name?: string } | null>(null), [next, setNext] = useState<LogNo | null>(null), waits = useRef<(() => void) | null>(null);
  const aim = useCallback((to: { no: LogNo; name?: string } | null) => { goal.current = to; setNext(to?.no ?? null); }, []);
  const quiet = useRef(false);                                    // taking another device's state over: not a change to save
  const tf = useRef<TF>(5);
  const opt = useRef(o); opt.current = o;
  /** Only for finding minutes (which candle, which day); it never moves. */
  const probe = useMemo(() => makeReplay(o.src.mk, { capital: 1 }), [o.src]); useEffect(() => () => probe.leave(), [probe]);

  // ----- saving -----
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null), due = useRef(0), /** something is to be saved, once Google has answered; and it is something that he did */ owed = useRef(false), did = useRef(false);
  const docOf = (s: Session): ReplayDoc => { const st = s.src.save(), t = (g: number) => (s.kept ? s.kept.ms(g) : g); return { id: s.id, created: s.created, updated: new Date().toISOString(), startG: t(s.startG), g: t(st.g), ...(st.k ? { k: st.k } : {}), lockG: st.lockG == null ? null : t(st.lockG), capital: s.src.mk.A.cash0 as number, paper: s.kept?.paper ? s.kept.paper.out(st.paper) : st.paper,
    drawings: s.kept ? s.ds.every().map(s.kept.out) : s.ds.every(), folders: s.ds.folderList(), trades: s.src.closedTrades().length, label: s.src.label(), slot: s.slot, ...(s.name ? { name: s.name } : {}), rate: s.src.currentSpeed, unit: s.src.unit }; };
  const write = useCallback(async (s: Session | null = curRef.current) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (!s || (opt.current.wait && !did.current)) return;
    const doc = docOf(s), { store, wk } = opt.current; if (s.wk === wk) putDoc(doc);
    try { await saveDoc(store, REPLAY, replayPrefix(s.wk) + s.id, doc); } catch { /* the next change tries again */ }
  }, [putDoc]);
  /** One that is not open here: its number or its name changed. */
  const put = useCallback((d: ReplayDoc) => { const { store, wk } = opt.current; putDoc(d); void saveDoc(store, REPLAY, replayPrefix(wk) + d.id, d).catch(() => undefined); }, [putDoc]);
  const drop = useCallback((id: string) => { const { store, wk } = opt.current; setAll(allRef.current.filter(x => x.id !== id)); void store.remove(replayPrefix(wk) + id).catch(() => undefined); }, [setAll]);
  /** The numbers of the logs are written down as they are now. */
  const settleNumbers = useCallback(() => { if (opt.current.wait) return; for (const d of numbered(allRef.current)) if (d.id !== curRef.current?.id) put(d); }, [put]);
  /** While it plays: on this device at most every half second (0.33.0), in Google Drive every 10 s and at once with every trade, drawing and pause. */
  const keptAt = useRef(0);
  const keep = useCallback(() => { const s = curRef.current, now = Date.now(); did.current = true; if (!s || opt.current.wait || now - keptAt.current < 500) return; keptAt.current = now; void keepDoc(opt.current.store, REPLAY, replayPrefix(s.wk) + s.id, docOf(s)); }, []);
  const soon = useCallback((ms: number) => {
    did.current = true; if (opt.current.wait) { owed.current = true; return; }
    const at = Date.now() + ms; if (timer.current && due.current <= at) return;
    if (timer.current) clearTimeout(timer.current);
    due.current = at; timer.current = setTimeout(() => { timer.current = null; void write(); }, ms);
  }, [write]);
  useEffect(() => { if (!o.wait && owed.current) { owed.current = false; soon(400); } }, [o.wait, soon]);
  useEffect(() => {
    const now = () => { if (document.visibilityState === 'hidden') void write().then(() => { const s = opt.current.store; if (s instanceof SyncStore) void s.flush(); }); };
    const s = opt.current.store, all = () => write(); if (s instanceof SyncStore) s.before.add(all);
    document.addEventListener('visibilitychange', now); window.addEventListener('pagehide', now);
    return () => { if (s instanceof SyncStore) s.before.delete(all); document.removeEventListener('visibilitychange', now); window.removeEventListener('pagehide', now); };
  }, [write, o.store]);
  useEffect(() => {                                              // the saved replays of this market
    let live = true; setAll([]); setHere('');
    (async () => {
      const list: ReplayDoc[] = [];
      for (const p of await o.store.list(replayPrefix(o.wk))) { const d = (await loadDoc(o.store, REPLAY, p)).data; if (d.id) list.push(d); }
      if (live) { setAll([...list.filter(d => !allRef.current.some(x => x.id === d.id && x.updated >= d.updated)), ...allRef.current.filter(x => !list.some(d => d.id === x.id && d.updated > x.updated))]); setHere(o.wk); }
    })().catch(() => undefined);
    return () => { live = false; };
  }, [o.store, o.wk, setAll]);

  // ----- a session -----
  /** One tab of this browser has a replay open: another tab does not open it by itself, or the two would save over each other. */
  const seat = useRef<{ s: Seat; ok: Promise<boolean> } | null>(null), rise = useCallback(() => { const x = seat.current; seat.current = null; if (x) void x.ok.then(() => x.s.leave()); }, []);
  const sit = useCallback((id: string) => { const n = 'maarg-replay:' + id; if (seat.current?.s.name !== n) { rise(); const t = new Seat(n), x = { s: t, ok: t.ask() }; seat.current = x; void x.ok.then(got => { if (!got && seat.current === x) seat.current = null; }); } return seat.current!.ok; }, [rise]);
  const undoRef = useRef<(s: Session, was: ReplayDoc) => void>(() => undefined), /** a saved replay whose candles are still on their way (real NIFTY, the months before): it opens when they are here */ later = useRef<string | null>(null);
  const open = useCallback((j: number, doc?: ReplayDoc) => {
    const last = curRef.current, { src, capital, wk, make, kept = null } = opt.current, at = (t: number) => (kept ? kept.g(t) : t), id = doc ? doc.id : 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    last?.src.pause(); settleNumbers();
    const mine = doc ? null : goal.current, no: 0 | LogNo = doc ? allRef.current.find(d => d.id === id)?.slot ?? doc.slot ?? 0 : mine?.no ?? freeLog(allRef.current) ?? 0; aim(null); waits.current = null; later.current = null;
    // a new replay in a log that is in use: what was there goes to the older replays, and when there was nothing in it, it goes for good. Undo brings it back
    const had = doc || !no ? null : logsOf(allRef.current)[no - 1], was = had && last?.id === had.id ? docOf(last) : had, stays = !!was && (!hasNothing(was) || !!was.name);
    if (last && last.id !== was?.id) void write(last); else if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    last?.src.rm.leave(); curRef.current = null; if (was) { if (stays) put({ ...was, slot: 0 }); else drop(was.id); }
    const rs = make ? make(src, doc ? doc.capital : capital) : new ReplaySource(src, doc ? doc.capital : capital), ds = new DrawingSet();
    if (doc) { ds.load(kept ? doc.drawings.map(kept.in) : doc.drawings, doc.folders); rs.load({ g: at(doc.g), k: doc.k, lockG: doc.lockG == null ? null : at(doc.lockG), paper: kept?.paper ? kept.paper.in(doc.paper) : doc.paper }); } else rs.rm.seek(j);
    // he goes on at the speed he had; a new one begins at that of the replay before it
    const like = doc ?? (last ? { rate: last.src.currentSpeed, unit: last.src.unit } : [...allRef.current].sort((a, b) => (a.updated < b.updated ? 1 : -1))[0]); rs.unit = like?.unit === 'minute' ? 'minute' : 'candle'; rs.setSpeed(REPLAY_RATES.includes(like?.rate ?? 1) ? like?.rate ?? 1 : 1);
    const s: Session = { id, created: doc ? doc.created : new Date().toISOString(), startG: doc ? at(doc.startG) : rs.rm.S.cursor, src: rs, ds, kept, wk, slot: no, name: (doc ?? mine)?.name ?? '', far: !!opt.current.far };
    rs.tf = () => tf.current as ReplayTf;
    rs.onExit = (t: ClosedTrade[]) => {
      const net = t.reduce((a, x) => a + netOf(x, opt.current.charges), 0);
      setNote({ good: net > 0, text: `${t[0].exitWhy} · ${s.src.shown(t[0].closedAt, t[0].at1).slice(-5)} · ${net > 0 ? '+' : ''}${inr(net)}${t.length > 1 ? ` (${t.length} exits)` : ''}.${t[0].exitWhy === 'Margin call' ? ' Equity fell below half of the margin.' : ''} Paused.`, trade: t[0].id });
    };
    rs.onEnd = () => setNote({ good: false, text: opt.current.far ? 'This is the last candle of the data.' : 'This is the latest finished candle. Exit to go on with the live market.' });
    rs.onStuck = () => setNote({ good: false, text: 'The next months did not come. Press Play to try again.' });
    rs.onPaper = () => { bump(); if (!quiet.current) soon(400); };                 // an order or an exit while paused: the patches and the chart follow at once
    ds.onChange = () => { bump(); if (!quiet.current) soon(400); };
    curRef.current = s; setCur(s); setPicking(false); setAsk(null); setBox('off');
    setNote(was ? { good: true, text: `New replay in ${logName(no, s)}.${stays ? ' The one before is in Older replays.' : ''}`, undo: () => undoRef.current(s, { ...was, slot: no }) } : null);
    keepOpen(wk, id); void sit(id); opt.current.onSwitch();
    rs.subscribe(() => { bump(); if (quiet.current) return; if (rs.playing) keep(); soon(rs.playing ? 10_000 : 400); });
    if (doc) did.current = false; else soon(400);                // a new one is a log from its first moment; one that is only opened again has nothing new
  }, [soon, keep, write, put, drop, settleNumbers, aim, sit]);
  /** A new replay needs a log: the one he chose, or the first empty one; when all three are in use he is asked. own: the log of the replay that begins anew. */
  const place = useCallback((run: () => void, own?: Session) => {
    const no = own?.slot || goal.current?.no || freeLog(allRef.current); if (!no) { waits.current = run; setAsk(null); setBox('full'); return; }
    aim(own?.slot ? { no, name: own.name } : { no }); run();
  }, [aim]);
  /** crop: he chose the candle on the chart while the replay was on (0.61.0). */
  const go = useCallback((j: number, crop = false) => {
    j = Math.max(probe.FIRST, Math.min(probe.last(), j)); setPicking(false); setNote(null); setAsk(null);
    const s = curRef.current; if (!s) { open(j); return; }
    const at = s.src.rm.curIdx();
    if (j >= at) { s.src.goForward(j); return; }                 // later: time goes on, orders and expiries play on the way
    // an earlier start than a trade allows: a new replay in the same log
    if (s.src.rm.busy()) { setAsk({ text: BUSY, yes: 'Start a new replay', run: () => place(() => open(j), s) }); return; }
    const lock = s.src.rm.lockedAt(); if (lock != null && (probe.M[j].g as number) < lock) { place(() => open(j), s); return; }
    const from = s.src.rm.S.cursor as number; s.src.seek(j); if (crop) setNote({ good: true, text: `Cropped at ${s.src.label()}.`, undo: () => back.current(s, from) });
  }, [open, place, probe]);
  /** Undo of a crop: time goes on to where the replay stood. */
  const back = useRef<(s: Session, g: number) => void>(() => undefined);

  /** Leaves the replay that is open: saved as it stands. */
  const leave = useCallback(async () => { const s = curRef.current; if (!s) return; s.src.pause(); const w = write(s); s.src.rm.leave(); curRef.current = null; setCur(null); opt.current.onSwitch(); await w; }, [write]);
  /** trip: only the last way counts; moving: one is on its way, and nothing opens by itself meanwhile. retry: looks again whether a replay should be open. */
  const trip = useRef(0), moving = useRef(0), [again, retry] = useReducer((k: number) => k + 1, 0);
  /** then(): with the minutes around g here. In a file they may have to be brought first (0.59.0); a replay that cannot go along is left before that. */
  const reach = useCallback((g: number, then: () => void) => {
    const far = opt.current.far; if (!far) { then(); return; } if (far.has(g)) { void far.aim(g, null); then(); return; } const s = curRef.current, my = ++trip.current;
    const travel = async (hold: number | null, out = false) => {
      setAsk(null); setNote({ good: true, text: `Bringing the candles of ${opt.current.src.mk.date(g, true)}…` }); moving.current++;
      try {
        if (out) await leave(); const r = await far.aim(g, hold); if (my !== trip.current) return;
        if (r === 'ok') { then(); setNote(n => (n?.text.startsWith('Bringing') ? null : n)); return; }
        aim(null); if (out) retry(); setNote({ good: false, text: r === 'far' ? 'A trade is open, and this date is too far away to play everything in between. Close it first.' : 'The candles of this date did not come. Try again.' });
      } finally { moving.current--; }
    };
    if (!s) { void travel(null); return; } const at = s.src.rm.S.cursor as number, busy = s.src.rm.busy(), lock = s.src.rm.lockedAt(); s.src.pause();
    if (g >= at) void travel(busy ? at : null); else if (busy) setAsk({ text: BUSY, yes: 'Start a new replay', run: () => place(() => void travel(null, true), s) }); else if (lock != null && g < lock) place(() => void travel(null, true), s); else void travel(null);
  }, [leave, place, aim]);
  /** Goes on with a saved replay. self: nobody asked, it was open here before. */
  const openDoc = useCallback((d: ReplayDoc, self = false) => {
    const { far, kept, src, say } = opt.current, M = src.mk.M; later.current = null; setBox('off'); setPicking(false);
    if (kept && !far && M.length && d.g < src.mk.utc(M[0].g)) {                    // real candles come from the newest to the oldest
      if ((src as { whole?: boolean }).whole) { if (!self) say('Its candles are not here any more: real NIFTY goes back one year.'); } else { later.current = d.id; if (!self) say('The candles of that day are still coming. The replay opens when they are here.'); } return;
    }
    if (!far || !kept) { open(0, d); return; } const my = ++trip.current; moving.current++; setNote({ good: true, text: `Opening ${d.label}…` });
    void (async () => { try { await leave(); const r = await far.aim(kept.g(d.g), null); if (my !== trip.current) return; if (r === 'ok') open(0, allRef.current.find(x => x.id === d.id) ?? d); else setNote({ good: false, text: 'Its candles did not come. Try again.' }); } finally { moving.current--; } })();
  }, [open, leave]);
  // the replay that was open in this market goes on: after a reload, a change of the market and back, and when the market itself is opened again (0.64.0)
  const from = o.kept && !o.far ? (o.src.mk.M[0]?.g as number | undefined) ?? 0 : 0, whole = !!(o.src as { whole?: boolean }).whole;
  useEffect(() => {
    if (!o.ready || here !== o.wk || curRef.current || picking || moving.current) return; const was = later.current ? { id: later.current, own: true } : openReplay(o.wk), d = was && allRef.current.find(x => x.id === was.id); if (!d || (!was.own && Date.now() - Date.parse(d.updated) > FRESH_MS)) return;
    if (later.current) { openDoc(d, !whole); return; } let on = true; void sit(d.id).then(free => { if (on && free && !curRef.current && !moving.current) openDoc(d, true); }); return () => { on = false; };
  }, [o.ready, here, o.wk, o.src, cur, picking, again, from, whole]); // eslint-disable-line react-hooks/exhaustive-deps

  // another market (a new one, or this one opened again): its replay belongs to the old copy
  useEffect(() => () => { const s = curRef.current; if (s) { s.src.pause(); void write(s); s.src.rm.leave(); curRef.current = null; } rise(); }, [write, rise]);
  useEffect(() => { const s = curRef.current; if (s && s.src.parent !== o.src) { s.src.pause(); void write(s); s.src.rm.leave(); curRef.current = null; setCur(null); setPicking(false); } }, [o.src]);

  // ----- the journal, and other devices -----
  const closedNow = cur ? cur.src.closedTrades().length : 0;
  const book = useMemo(() => {
    const s = curRef.current;                                    // the open replay as it is now, not as it was last saved
    const p = s?.kept?.paper, now = s && { id: s.id, created: s.created, paper: p ? p.out(s.src.save().paper) as ReplayDoc['paper'] : s.src.save().paper, drawings: p ? s.ds.every().map(s.kept!.out) : s.ds.every() };
    return replayBook(now ? [...all.filter(d => d.id !== now.id), now] : all);
  }, [all, cur, closedNow]);
  const openSaved = (id: string) => {
    if (curRef.current?.id === id) { setPicking(false); return true; }
    const d = allRef.current.find(x => x.id === id); if (!d) return false; openDoc(d); return true;
  };
  const applyRemote = (path: string, d: ReplayDoc | null) => {
    if (!path.startsWith(replayPrefix(o.wk))) return false;
    const id = path.slice(replayPrefix(o.wk).length), s = curRef.current;
    if (s?.id === id) {                                          // the same replay went on elsewhere: this screen takes it over, unless it is moving itself
      if (!d || s.src.playing || timer.current) return true;
      const k = s.kept, t = (x: number) => (k ? k.g(x) : x), take = () => { if (curRef.current !== s) return; quiet.current = true; try { s.src.load({ g: t(d.g), k: d.k, lockG: d.lockG == null ? null : t(d.lockG), paper: k?.paper ? k.paper.in(d.paper) : d.paper }); s.ds.load(k ? d.drawings.map(k.in) : d.drawings, d.folders); s.slot = d.slot ?? s.slot; s.name = d.name ?? ''; bump(); } finally { quiet.current = false; } setNote({ good: true, text: 'Moved on from another device.' }); }, far = opt.current.far;
      if (far && !far.has(t(d.g))) void far.aim(t(d.g), null).then(r => { if (r === 'ok') take(); }); else take();
    }
    if (d) putDoc({ ...REPLAY.defaults(), ...d }); else setAll(allRef.current.filter(x => x.id !== id));
    return true;
  };

  // the log is as it was before the new replay began in it. What he did in the new one meanwhile is not lost
  undoRef.current = (s, was) => { if (curRef.current !== s) return; s.src.pause(); if (timer.current) { clearTimeout(timer.current); timer.current = null; } const d = docOf(s); s.src.rm.leave(); curRef.current = null; setCur(null); setNote(null); if (hasNothing(d)) drop(d.id); else put({ ...d, slot: 0 }); put(was); openDoc(was); };
  back.current = (s, g) => { if (curRef.current !== s) return; setNote(null); reach(g, () => { if (curRef.current === s) s.src.goForward(o.src.mk.idxOfG(g)); }); };
  const candle = (j: number) => probe.candleEnd(tf.current as ReplayTf, Math.max(probe.FIRST, j));
  const close = () => {
    const s = curRef.current; if (s) { s.src.pause(); void write(s); s.src.rm.leave(); } trip.current++; later.current = null; keepOpen(o.wk, null); rise();
    curRef.current = null; setCur(null); setPicking(false); setNote(null); setAsk(null); setBox('off'); aim(null); if (s) o.onSwitch();
  };
  const cancelPick = () => { setPicking(false); setNote(null); aim(null); }, pick = () => { setNote(null); setAsk(null); setPicking(true); };
  /** Without an open replay a start is a new one, and needs its log first. */
  const begin = (run: () => void) => { if (curRef.current) run(); else place(run); };
  const mk = o.src.mk, L = probe.last(), far = o.far ?? null;
  /** The first minute of the candle that begins at g: in a file it may be missing. */
  const idxAt = (g: number) => { const j = mk.idxOfG(g); return far && j + 1 < mk.M.length && (j < 0 || mk.M[j].g !== g) ? j + 1 : j; };
  const range = useMemo(() => { if (far) { const d = Math.floor(far.last / mk.DAY); return { first: mk.dayOf(far.first), last: mk.dayOf(far.last), open: mk.clock(d * mk.DAY), close: mk.clock(d * mk.DAY + mk.lenOf(d) - 1, 60) }; } return { first: mk.dayOf(mk.M[probe.FIRST].g), last: mk.dayOf(mk.M[L].g), open: mk.clock(mk.M[L].d * mk.DAY), close: mk.clock(mk.M[L].d * mk.DAY + mk.DAY - 1, 60) }; }, [probe, mk.M[0].g, mk.M[L].d, far?.last, shownZone()]); // eslint-disable-line react-hooks/exhaustive-deps
  const logs = useMemo(() => logsOf(all), [all]), older = useMemo(() => olderOf(all), [all]);
  return {
    state: cur ? (picking ? 'pick' : 'on') : picking ? 'pick' : 'off',
    src: cur?.src ?? null, ds: cur?.ds ?? null, id: cur?.id ?? '', key,
    started: cur ? (() => { const m = cur.src.parent.mk, g = cur.far ? cur.startG : m.M[m.idxOfG(cur.startG)].g; return `${m.date(g, true)} · ${m.clock(g, 60)}`; })() : '', note, ask, clearAsk: () => setAsk(null), range, tf, list: useMemo(() => [...all].sort((a, b) => (a.updated < b.updated ? 1 : -1)), [all]),
    remove: id => { const s = curRef.current; if (s?.id === id) { s.src.pause(); s.src.rm.leave(); if (timer.current) { clearTimeout(timer.current); timer.current = null; } keepOpen(o.wk, null); rise(); curRef.current = null; setCur(null); setPicking(false); setNote(null); setAsk(null); o.onSwitch(); } drop(id); },
    // ----- the logs (0.64.0) -----
    logs, older, log: cur ? { no: cur.slot, name: logName(cur.slot, cur) } : next ? { no: next, name: logName(next) } : null,
    box, openBox: () => { if (cur) { cur.src.pause(); void write(); bump(); } setAsk(null); setBox('choose'); }, closeBox: () => { setBox('off'); if (waits.current) { waits.current = null; aim(null); } },
    startNew: () => { setBox('off'); aim(null); place(() => { void leave(); pick(); }); },
    replace: no => { const run = waits.current; waits.current = null; setBox('off'); aim({ no }); if (run) run(); else { void leave(); pick(); } },
    rename: (id, name) => {
      const t = name.trim().slice(0, NAME_MAX), s = curRef.current; settleNumbers(); if (s?.id === id) { if (s.name !== t) { s.name = t; void write(s); bump(); } return; }
      const d = allRef.current.find(x => x.id === id); if (!d || (d.name ?? '') === t) return; const { name: was, ...rest } = d; void was; put(t ? { ...rest, name: t } : rest);
    },
    book, created: cur?.created ?? '', openSaved, applyRemote,
    toggle: () => { if (cur) close(); else if (picking) cancelPick(); else if (here !== o.wk || all.length) { setNote(null); setBox('choose'); } else place(pick); },
    close, cancelPick,
    startAt: g => {
      if (!far && g < (mk.M[0].g as number)) { setNote({ good: false, text: `A replay needs 1-minute candles. They start on ${mk.date(mk.M[probe.FIRST].g, true)}: choose a later candle.` }); return; }
      const s = curRef.current; if (s && candle(idxAt(g)) >= s.src.rm.curIdx()) { setNote({ good: false, text: 'The replay stands at this candle already. Choose an earlier one.' }); return; }      // still choosing
      begin(() => reach(g, () => go(candle(idxAt(g)), true)));
    },
    goTo: (date, time) => {
      // the clock stands at exactly the time that was asked for (0.34.0): 11:15 shows everything up to 11:15 on every timeframe, and a longer candle is unfinished.
      // The date and the time are the player's (0.39.0); a holiday or a weekend: the same time on the next trading day.
      const g = mk.minuteFrom(date, time);
      begin(() => reach(Math.max(far?.first ?? 0, g - 1), () => {
        const L = probe.last(), j = Math.max(probe.FIRST, Math.min(L, mk.idxOfG(g - 1))); go(j);
        if (g % mk.DAY === 0 && j < L && mk.dayOf(g) !== mk.dayOf(g - 1) && mk.dayOf(g - 1) !== date) setNote({ good: true, text: `${WD[wallOf(shownZone(), mk.utc(g)).wd]} ${mk.date(g)} opens at ${mk.clock(g)} with the next candle.` });
      }));
    },
    random: () => begin(() => {
      if (far) { const n = Math.floor(far.last / mk.DAY), d = Math.min(n, 20 + Math.floor(Math.random() * Math.max(1, n - 20))), g = d * mk.DAY + Math.floor(Math.random() * Math.max(1, mk.lenOf(d) - 45)); reach(g, () => go(candle(idxAt(g)))); return; }
      const d0 = mk.INTRA0 + 20, d1 = Math.max(d0, (mk.M[L].d as number) - 1), d = d0 + Math.floor(Math.random() * (d1 - d0 + 1)); go(candle(mk.idxOfG(d * mk.DAY + Math.floor(Math.random() * 330))));
    }),
    firstDay: () => begin(() => (far ? reach(far.first, () => go(probe.FIRST)) : go(probe.FIRST))),
    pickAgain: () => { if (cur?.src.playing) { cur.src.pause(); soon(400); } begin(pick); },
    rest: () => { if (cur?.src.playing) { cur.src.pause(); soon(400); bump(); } if (picking) cancelPick(); },
    step: () => { setNote(null); if (cur?.src.playing) cur.src.pause(); cur?.src.stepSmooth(); },
    back: () => { setNote(null); if (cur && !cur.src.canBack()) { setNote({ good: false, text: cur.src.rm.busy() ? 'Close the position (or cancel the order) before going back.' : 'A replay does not go back past your last trade. Choose an earlier start for a new one.' }); return; } cur?.src.back(); },
    playPause: () => { if (!cur) return; setNote(null); if (cur.src.playing) { cur.src.pause(); bump(); soon(400); } else cur.src.play(); },
    setRate: n => { cur?.src.setSpeed(n); bump(); soon(400); },
    setUnit: u => { if (cur) { cur.src.unit = u; bump(); soon(400); } }
  };
}
