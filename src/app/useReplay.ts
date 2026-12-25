// Bar Replay in the terminal (0.27.0): choosing where to start, playing, saving and coming back.
// A replay is its own session: a moment in the past, a practice account and its own drawings. The live market goes on
// behind it. Time never goes back past a trade inside one session (that would make the test false): an earlier start is a
// new session, and the old one stays saved with its trades.
import { WD, shownZone, wallOf } from '../core/time';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { SimSource, ClosedTrade } from '../core/data/SimSource';
import { ReplaySource, type ReplayUnit } from '../core/data/ReplaySource';
import { makeReplay, type ReplayTf } from '../core/sim/replay';
import { DrawingSet } from '../chart/drawings';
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
interface Session { id: string; created: string; startG: number; src: ReplaySource; ds: DrawingSet; /** how its places in time are saved */ kept: Kept | null }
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
  /** The last replay of this market, to go on with. */
  saved: ReplayDoc | null; /** all of them, the one used last first, and taking one away for good (0.59.0) */ list: ReplayDoc[]; remove: (id: string) => void;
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
  startAt: (g: number) => void; goTo: (date: string, time: string) => void; random: () => void; firstDay: () => void; /** Crop the chart again: choose an earlier candle, as often as he likes */ pickAgain: () => void; resume: () => void;
  step: () => void; back: () => void; playPause: () => void; setRate: (n: number) => void; setUnit: (u: ReplayUnit) => void;
}

const hasNothing = (d: ReplayDoc) => { const p = d.paper as { orders?: unknown[]; trades?: unknown[] } | null; return !d.trades && !d.drawings.length && !(p?.orders?.length) && !(p?.trades?.length); };

export function useReplay(o: { src: SimSource; store: Store; wk: string; capital: number; charges: boolean; onSwitch: () => void; /** real prices (0.57.0): their own kind of replay, and how its places in time are saved */ make?: (src: SimSource, capital: number) => ReplaySource; kept?: Kept | null; far?: Far | null }): ReplayCtl {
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
  /** The one used last: "Resume" goes on with it. */
  const saved = useMemo(() => all.reduce<ReplayDoc | null>((a, d) => (!a || d.updated > a.updated ? d : a), null), [all]);
  const quiet = useRef(false);                                    // taking another device's state over: not a change to save
  const tf = useRef<TF>(5);
  const opt = useRef(o); opt.current = o;
  /** Only for finding minutes (which candle, which day); it never moves. */
  const probe = useMemo(() => makeReplay(o.src.mk, { capital: 1 }), [o.src]); useEffect(() => () => probe.leave(), [probe]);

  // ----- saving -----
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null), due = useRef(0);
  const docOf = (s: Session): ReplayDoc => { const st = s.src.save(), t = (g: number) => (s.kept ? s.kept.ms(g) : g); return { id: s.id, created: s.created, updated: new Date().toISOString(), startG: t(s.startG), g: t(st.g), ...(st.k ? { k: st.k } : {}), lockG: st.lockG == null ? null : t(st.lockG), capital: s.src.mk.A.cash0 as number, paper: s.kept?.paper ? s.kept.paper.out(st.paper) : st.paper,
    drawings: s.kept ? s.ds.every().map(s.kept.out) : s.ds.every(), folders: s.ds.folderList(), trades: s.src.closedTrades().length, label: s.src.label() }; };
  const write = useCallback(async (s: Session | null = curRef.current) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (!s) return;
    const doc = docOf(s), { store, wk } = opt.current; putDoc(doc);
    try { await saveDoc(store, REPLAY, replayPrefix(wk) + s.id, doc); } catch { /* the next change tries again */ }
  }, [putDoc]);
  /** One with no trade and no drawing is not worth keeping: whoever goes back to a saved replay from it leaves nothing behind (0.61.0). */
  const part = useCallback(async (s: Session, toSaved: boolean) => { const d = docOf(s); if (!toSaved || !hasNothing(d)) { await write(s); return; } if (timer.current) { clearTimeout(timer.current); timer.current = null; } setAll(allRef.current.filter(x => x.id !== s.id)); await opt.current.store.remove(replayPrefix(opt.current.wk) + s.id).catch(() => undefined); }, [write, setAll]);
  /** While it plays: on this device at most every half second (0.33.0), in Google Drive every 10 s and at once with every trade, drawing and pause. */
  const keptAt = useRef(0);
  const keep = useCallback(() => { const s = curRef.current, now = Date.now(); if (!s || now - keptAt.current < 500) return; keptAt.current = now; void keepDoc(opt.current.store, REPLAY, replayPrefix(opt.current.wk) + s.id, docOf(s)); }, []);
  const soon = useCallback((ms: number) => {
    const at = Date.now() + ms; if (timer.current && due.current <= at) return;
    if (timer.current) clearTimeout(timer.current);
    due.current = at; timer.current = setTimeout(() => { timer.current = null; void write(); }, ms);
  }, [write]);
  useEffect(() => {
    const now = () => { if (document.visibilityState === 'hidden') void write().then(() => { const s = opt.current.store; if (s instanceof SyncStore) void s.flush(); }); };
    const s = opt.current.store, all = () => write(); if (s instanceof SyncStore) s.before.add(all);
    document.addEventListener('visibilitychange', now); window.addEventListener('pagehide', now);
    return () => { if (s instanceof SyncStore) s.before.delete(all); document.removeEventListener('visibilitychange', now); window.removeEventListener('pagehide', now); };
  }, [write, o.store]);
  useEffect(() => {                                              // the saved replays of this market
    let live = true; setAll([]);
    (async () => {
      const list: ReplayDoc[] = [];
      for (const p of await o.store.list(replayPrefix(o.wk))) { const d = (await loadDoc(o.store, REPLAY, p)).data; if (d.id) list.push(d); }
      if (live) setAll([...list.filter(d => !allRef.current.some(x => x.id === d.id && x.updated >= d.updated)), ...allRef.current.filter(x => !list.some(d => d.id === x.id && d.updated > x.updated))]);
    })().catch(() => undefined);
    return () => { live = false; };
  }, [o.store, o.wk, setAll]);

  // ----- a session -----
  const open = useCallback((j: number, doc?: ReplayDoc) => {
    const last = curRef.current, { src, capital, store, wk, make, kept = null } = opt.current, at = (t: number) => (kept ? kept.g(t) : t); last?.src.pause(); last?.src.rm.leave();
    const id = doc ? doc.id : 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    void (async () => {
      if (last) await part(last, !!doc && last.id !== id);
      const old = allRef.current.filter(d => d.id !== id && hasNothing(d));      // earlier tries with no trade and no drawing are not worth keeping
      if (!doc && old.length) { setAll(allRef.current.filter(d => !old.includes(d))); for (const d of old) await store.remove(replayPrefix(wk) + d.id).catch(() => undefined); }
    })();
    const rs = make ? make(src, doc ? doc.capital : capital) : new ReplaySource(src, doc ? doc.capital : capital), ds = new DrawingSet();
    if (doc) { ds.load(kept ? doc.drawings.map(kept.in) : doc.drawings, doc.folders); rs.load({ g: at(doc.g), k: doc.k, lockG: doc.lockG == null ? null : at(doc.lockG), paper: kept?.paper ? kept.paper.in(doc.paper) : doc.paper }); } else rs.rm.seek(j);
    const s: Session = { id, created: doc ? doc.created : new Date().toISOString(), startG: doc ? at(doc.startG) : rs.rm.S.cursor, src: rs, ds, kept };
    rs.tf = () => tf.current as ReplayTf;
    rs.onExit = (t: ClosedTrade[]) => {
      const net = t.reduce((a, x) => a + netOf(x, opt.current.charges), 0);
      setNote({ good: net > 0, text: `${t[0].exitWhy} · ${s.src.shown(t[0].closedAt, t[0].at1).slice(-5)} · ${net > 0 ? '+' : ''}${inr(net)}${t.length > 1 ? ` (${t.length} exits)` : ''}. Paused.`, trade: t[0].id });
    };
    rs.onEnd = () => setNote({ good: false, text: opt.current.far ? 'This is the last candle of the data.' : 'This is the latest finished candle. Exit to go on with the live market.' });
    rs.onStuck = () => setNote({ good: false, text: 'The next months did not come. Press Play to try again.' });
    rs.onPaper = () => { bump(); if (!quiet.current) soon(400); };                 // an order or an exit while paused: the patches and the chart follow at once
    ds.onChange = () => { bump(); if (!quiet.current) soon(400); };
    curRef.current = s; setCur(s); setPicking(false); setAsk(null); setNote(null);
    opt.current.onSwitch();
    rs.subscribe(() => { bump(); if (quiet.current) return; if (rs.playing) keep(); soon(rs.playing ? 10_000 : 400); });
  }, [soon, keep, part, setAll]);
  /** An earlier start than a trade allows: a new replay. The one before is saved, and Undo opens it again. */
  const again = useRef<(id: string) => void>(() => undefined), fresh = useCallback((j: number, was: string, text: string) => { open(j); setNote({ good: true, text, undo: () => again.current(was) }); }, [open]);
  /** crop: he chose the candle on the chart while the replay was on (0.61.0). */
  const go = useCallback((j: number, crop = false) => {
    j = Math.max(probe.FIRST, Math.min(probe.last(), j)); setPicking(false); setNote(null); setAsk(null);
    const s = curRef.current; if (!s) { open(j); return; }
    const at = s.src.rm.curIdx();
    if (j >= at) { s.src.goForward(j); return; }                 // later: time goes on, orders and expiries play on the way
    if (s.src.rm.busy()) { setAsk({ text: 'A position or an order is open. An earlier start begins a new replay and leaves this one unfinished.', yes: 'Start a new replay', run: () => fresh(j, s.id, 'New replay. The last one is saved as it was.') }); return; }
    const lock = s.src.rm.lockedAt(); if (lock != null && (probe.M[j].g as number) < lock) { fresh(j, s.id, 'New replay. The trades of the last one are saved.'); return; }
    const from = s.src.rm.S.cursor as number; s.src.seek(j); if (crop) setNote({ good: true, text: `Cropped at ${s.src.label()}.`, undo: () => back.current(s, from) });
  }, [open, fresh, probe]);
  /** Undo of a crop: time goes on to where the replay stood. */
  const back = useRef<(s: Session, g: number) => void>(() => undefined);

  /** Leaves the replay that is open: saved as it stands. */
  const leave = useCallback(async (toSaved = false) => { const s = curRef.current; if (!s) return; s.src.pause(); const w = part(s, toSaved); s.src.rm.leave(); curRef.current = null; setCur(null); await w; }, [part]);
  const trip = useRef(0);
  /** then(): with the minutes around g here. In a file they may have to be brought first (0.59.0); a replay that cannot go along is left before that. */
  const reach = useCallback((g: number, then: () => void) => {
    const far = opt.current.far; if (!far) { then(); return; } if (far.has(g)) { void far.aim(g, null); then(); return; } const s = curRef.current, my = ++trip.current;
    const travel = async (hold: number | null, out = false) => {
      const was = s?.id ?? ''; setAsk(null); setNote({ good: true, text: `Bringing the candles of ${opt.current.src.mk.date(g, true)}…` }); if (out) await leave(); const r = await far.aim(g, hold); if (my !== trip.current) return;
      if (r === 'ok') { then(); if (out) setNote({ good: true, text: 'New replay. The trades of the last one are saved.', undo: () => again.current(was) }); else setNote(n => (n?.text.startsWith('Bringing') ? null : n)); } else setNote({ good: false, text: r === 'far' ? 'A trade is open, and this date is too far away to play everything in between. Close it first.' : 'The candles of this date did not come. Try again.' });
    };
    if (!s) { void travel(null); return; } const at = s.src.rm.S.cursor as number, busy = s.src.rm.busy(), lock = s.src.rm.lockedAt(); s.src.pause();
    if (g >= at) void travel(busy ? at : null); else if (busy) setAsk({ text: 'A position or an order is open. An earlier start begins a new replay and leaves this one unfinished.', yes: 'Start a new replay', run: () => void travel(null, true) }); else void travel(null, lock != null && g < lock);
  }, [leave]);
  /** Goes on with a saved replay. */
  const openDoc = useCallback((d: ReplayDoc) => { const { far, kept } = opt.current; if (!far || !kept) { open(0, d); return; } const my = ++trip.current; setPicking(false); setNote({ good: true, text: `Opening ${d.label}…` }); void (async () => { await leave(curRef.current?.id !== d.id); const r = await far.aim(kept.g(d.g), null); if (my !== trip.current) return; if (r === 'ok') open(0, d); else setNote({ good: false, text: 'Its candles did not come. Try again.' }); })(); }, [open, leave]);

  // another market (a new one, or this one opened again): its replay belongs to the old copy
  useEffect(() => () => { const s = curRef.current; if (s) { s.src.pause(); s.src.rm.leave(); void write(s); curRef.current = null; } }, [write]);
  useEffect(() => { const s = curRef.current; if (s && s.src.parent !== o.src) { s.src.pause(); s.src.rm.leave(); if (s.kept) void write(s); curRef.current = null; setCur(null); setPicking(false); } }, [o.src]);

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
      const k = s.kept, t = (x: number) => (k ? k.g(x) : x), take = () => { if (curRef.current !== s) return; quiet.current = true; try { s.src.load({ g: t(d.g), k: d.k, lockG: d.lockG == null ? null : t(d.lockG), paper: k?.paper ? k.paper.in(d.paper) : d.paper }); s.ds.load(k ? d.drawings.map(k.in) : d.drawings, d.folders); bump(); } finally { quiet.current = false; } setNote({ good: true, text: 'Moved on from another device.' }); }, far = opt.current.far;
      if (far && !far.has(t(d.g))) void far.aim(t(d.g), null).then(r => { if (r === 'ok') take(); }); else take();
    }
    if (d) putDoc({ ...REPLAY.defaults(), ...d }); else setAll(allRef.current.filter(x => x.id !== id));
    return true;
  };

  again.current = openSaved; back.current = (s, g) => { if (curRef.current !== s) return; setNote(null); reach(g, () => { if (curRef.current === s) s.src.goForward(o.src.mk.idxOfG(g)); }); };
  const candle = (j: number) => probe.candleEnd(tf.current as ReplayTf, Math.max(probe.FIRST, j));
  const close = () => {
    const s = curRef.current; if (s) { s.src.pause(); s.src.rm.leave(); void write(s); }
    curRef.current = null; setCur(null); setPicking(false); setNote(null); setAsk(null); if (s) o.onSwitch();
  };
  const mk = o.src.mk, L = probe.last(), far = o.far ?? null;
  /** The first minute of the candle that begins at g: in a file it may be missing. */
  const idxAt = (g: number) => { const j = mk.idxOfG(g); return far && j + 1 < mk.M.length && (j < 0 || mk.M[j].g !== g) ? j + 1 : j; };
  const range = useMemo(() => { if (far) { const d = Math.floor(far.last / mk.DAY); return { first: mk.dayOf(far.first), last: mk.dayOf(far.last), open: mk.clock(d * mk.DAY), close: mk.clock(d * mk.DAY + mk.lenOf(d) - 1, 60) }; } return { first: mk.dayOf(mk.M[probe.FIRST].g), last: mk.dayOf(mk.M[L].g), open: mk.clock(mk.M[L].d * mk.DAY), close: mk.clock(mk.M[L].d * mk.DAY + mk.DAY - 1, 60) }; }, [probe, mk.M[0].g, mk.M[L].d, far?.last, shownZone()]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    state: cur ? (picking ? 'pick' : 'on') : picking ? 'pick' : 'off',
    src: cur?.src ?? null, ds: cur?.ds ?? null, id: cur?.id ?? '', key,
    started: cur ? (() => { const g = far ? cur.startG : mk.M[mk.idxOfG(cur.startG)].g; return `${mk.date(g, true)} · ${mk.clock(g, 60)}`; })() : '', note, ask, clearAsk: () => setAsk(null), saved, range, tf, list: useMemo(() => [...all].sort((a, b) => (a.updated < b.updated ? 1 : -1)), [all]), remove: id => { if (curRef.current?.id === id) { const s = curRef.current; s.src.pause(); s.src.rm.leave(); if (timer.current) { clearTimeout(timer.current); timer.current = null; } curRef.current = null; setCur(null); setNote(null); setAsk(null); o.onSwitch(); } setAll(allRef.current.filter(x => x.id !== id)); void o.store.remove(replayPrefix(o.wk) + id).catch(() => undefined); },
    book, created: cur?.created ?? '', openSaved, applyRemote,
    toggle: () => { if (cur) close(); else { setNote(null); setPicking(p => !p); } },
    close, cancelPick: () => { setPicking(false); setNote(null); },
    startAt: g => {
      if (!far && g < (mk.M[0].g as number)) { setNote({ good: false, text: `A replay needs 1-minute candles. They start on ${mk.date(mk.M[probe.FIRST].g, true)}: choose a later candle.` }); return; }
      const s = curRef.current; if (s && candle(idxAt(g)) >= s.src.rm.curIdx()) { setNote({ good: false, text: 'The replay stands at this candle already. Choose an earlier one.' }); return; }      // still choosing
      reach(g, () => go(candle(idxAt(g)), true));
    },
    goTo: (date, time) => {
      // the clock stands at exactly the time that was asked for (0.34.0): 11:15 shows everything up to 11:15 on every timeframe, and a longer candle is unfinished.
      // The date and the time are the player's (0.39.0); a holiday or a weekend: the same time on the next trading day.
      const g = mk.minuteFrom(date, time);
      reach(Math.max(far?.first ?? 0, g - 1), () => {
        const L = probe.last(), j = Math.max(probe.FIRST, Math.min(L, mk.idxOfG(g - 1))); go(j);
        if (g % mk.DAY === 0 && j < L && mk.dayOf(g) !== mk.dayOf(g - 1) && mk.dayOf(g - 1) !== date) setNote({ good: true, text: `${WD[wallOf(shownZone(), mk.utc(g)).wd]} ${mk.date(g)} opens at ${mk.clock(g)} with the next candle.` });
      });
    },
    random: () => { if (far) { const n = Math.floor(far.last / mk.DAY), d = Math.min(n, 20 + Math.floor(Math.random() * Math.max(1, n - 20))), g = d * mk.DAY + Math.floor(Math.random() * Math.max(1, mk.lenOf(d) - 45)); reach(g, () => go(candle(idxAt(g)))); return; } const d0 = mk.INTRA0 + 20, d1 = Math.max(d0, (mk.M[L].d as number) - 1), d = d0 + Math.floor(Math.random() * (d1 - d0 + 1)); go(candle(mk.idxOfG(d * mk.DAY + Math.floor(Math.random() * 330)))); },
    firstDay: () => (far ? reach(far.first, () => go(probe.FIRST)) : go(probe.FIRST)),
    pickAgain: () => { if (cur?.src.playing) { cur.src.pause(); soon(400); } setNote(null); setAsk(null); setPicking(true); },
    resume: () => { if (saved) openDoc(saved); },
    step: () => { setNote(null); if (cur?.src.playing) cur.src.pause(); cur?.src.stepSmooth(); },
    back: () => { setNote(null); if (cur && !cur.src.canBack()) { setNote({ good: false, text: cur.src.rm.busy() ? 'Close the position (or cancel the order) before going back.' : 'A replay does not go back past your last trade. Choose an earlier start for a new one.' }); return; } cur?.src.back(); },
    playPause: () => { if (!cur) return; setNote(null); if (cur.src.playing) { cur.src.pause(); bump(); soon(400); } else cur.src.play(); },
    setRate: n => { cur?.src.setSpeed(n); bump(); },
    setUnit: u => { if (cur) { cur.src.unit = u; bump(); } }
  };
}
