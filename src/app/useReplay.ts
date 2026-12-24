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

interface Session { id: string; created: string; startG: number; src: ReplaySource; ds: DrawingSet; /** how its places in time are saved */ kept: Kept | null }
export interface ReplayCtl {
  state: 'off' | 'pick' | 'on';
  src: ReplaySource | null; ds: DrawingSet | null; id: string;
  /** Where this replay began: "14 Mar '24 · 10:35". */
  started: string;
  /** Changes with every step, trade and drawing: what shows the replay redraws on it. */
  key: number;
  /** trade: the closed trade it is about (its number in this replay), to mark its setup right there. */
  note: { text: string; good: boolean; trade?: number } | null;
  /** A choice to confirm (an open position would be left unfinished). */
  ask: { text: string; yes: string; run: () => void } | null; clearAsk: () => void;
  /** The last replay of this market, to go on with. */
  saved: ReplayDoc | null;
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
  startAt: (g: number) => void; goTo: (date: string, time: string) => void; random: () => void; firstDay: () => void; pickAgain: () => void; resume: () => void;
  step: () => void; back: () => void; playPause: () => void; setRate: (n: number) => void; setUnit: (u: ReplayUnit) => void;
}

const hasNothing = (d: ReplayDoc) => { const p = d.paper as { orders?: unknown[]; trades?: unknown[] } | null; return !d.trades && !d.drawings.length && !(p?.orders?.length) && !(p?.trades?.length); };

export function useReplay(o: { src: SimSource; store: Store; wk: string; capital: number; charges: boolean; onSwitch: () => void; /** real prices (0.57.0): their own kind of replay, and how its places in time are saved */ make?: (src: SimSource) => ReplaySource; kept?: Kept | null }): ReplayCtl {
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
  const docOf = (s: Session): ReplayDoc => { const st = s.src.save(), t = (g: number) => (s.kept ? s.kept.ms(g) : g); return { id: s.id, created: s.created, updated: new Date().toISOString(), startG: t(s.startG), g: t(st.g), ...(st.k ? { k: st.k } : {}), lockG: st.lockG == null ? null : t(st.lockG), capital: s.src.mk.A.cash0 as number, paper: st.paper,
    drawings: s.kept ? s.ds.every().map(s.kept.out) : s.ds.every(), folders: s.ds.folderList(), trades: s.src.closedTrades().length, label: s.src.label() }; };
  const write = useCallback(async (s: Session | null = curRef.current) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (!s) return;
    const doc = docOf(s), { store, wk } = opt.current; putDoc(doc);
    try { await saveDoc(store, REPLAY, replayPrefix(wk) + s.id, doc); } catch { /* the next change tries again */ }
  }, [putDoc]);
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
      if (last) await write(last);
      const old = allRef.current.filter(d => d.id !== id && hasNothing(d));      // earlier tries with no trade and no drawing are not worth keeping
      if (!doc && old.length) { setAll(allRef.current.filter(d => !old.includes(d))); for (const d of old) await store.remove(replayPrefix(wk) + d.id).catch(() => undefined); }
    })();
    const rs = make ? make(src) : new ReplaySource(src, doc ? doc.capital : capital), ds = new DrawingSet();
    if (doc) { ds.load(kept ? doc.drawings.map(kept.in) : doc.drawings, doc.folders); rs.load({ g: at(doc.g), k: doc.k, lockG: doc.lockG == null ? null : at(doc.lockG), paper: doc.paper }); } else rs.rm.seek(j);
    const s: Session = { id, created: doc ? doc.created : new Date().toISOString(), startG: doc ? at(doc.startG) : rs.rm.S.cursor, src: rs, ds, kept };
    rs.tf = () => tf.current as ReplayTf;
    rs.onExit = (t: ClosedTrade[]) => {
      const net = t.reduce((a, x) => a + netOf(x, opt.current.charges), 0);
      setNote({ good: net > 0, text: `${t[0].exitWhy} · ${s.src.shown(t[0].closedAt, t[0].at1).slice(-5)} · ${net > 0 ? '+' : ''}${inr(net)}${t.length > 1 ? ` (${t.length} exits)` : ''}. Paused.`, trade: t[0].id });
    };
    rs.onEnd = () => setNote({ good: false, text: 'This is the latest finished candle. Exit to go on with the live market.' });
    rs.onPaper = () => { bump(); if (!quiet.current) soon(400); };                 // an order or an exit while paused: the patches and the chart follow at once
    ds.onChange = () => { bump(); if (!quiet.current) soon(400); };
    curRef.current = s; setCur(s); setPicking(false); setAsk(null); setNote(null);
    opt.current.onSwitch();
    rs.subscribe(() => { bump(); if (quiet.current) return; if (rs.playing) keep(); soon(rs.playing ? 10_000 : 400); });
  }, [soon, keep, write, setAll]);
  const go = useCallback((j: number) => {
    j = Math.max(probe.FIRST, Math.min(probe.last(), j)); setPicking(false); setNote(null); setAsk(null);
    const s = curRef.current; if (!s) { open(j); return; }
    const at = s.src.rm.curIdx();
    if (j >= at) { s.src.goForward(j); return; }                 // later: time goes on, orders and expiries play on the way
    if (s.src.rm.busy()) { setAsk({ text: 'A position or an order is open. An earlier start begins a new replay and leaves this one unfinished.', yes: 'Start a new replay', run: () => open(j) }); return; }
    if (j >= s.src.rm.lockIndex()) { s.src.seek(j); return; }
    open(j); setNote({ good: true, text: 'New replay. The trades of the last one are saved.' });
  }, [open, probe]);

  // another market (a new one, or this one opened again): its replay belongs to the old copy
  useEffect(() => () => { const s = curRef.current; if (s) { s.src.pause(); s.src.rm.leave(); void write(s); curRef.current = null; } }, [write]);
  useEffect(() => { const s = curRef.current; if (s && s.src.parent !== o.src) { s.src.pause(); s.src.rm.leave(); if (s.kept) void write(s); curRef.current = null; setCur(null); setPicking(false); } }, [o.src]);

  // ----- the journal, and other devices -----
  const closedNow = cur ? cur.src.closedTrades().length : 0;
  const book = useMemo(() => {
    const s = curRef.current;                                    // the open replay as it is now, not as it was last saved
    return replayBook(s ? [...all.filter(d => d.id !== s.id), { id: s.id, created: s.created, paper: s.src.save().paper, drawings: s.ds.every() }] : all);
  }, [all, cur, closedNow]);
  const openSaved = (id: string) => {
    if (curRef.current?.id === id) { setPicking(false); return true; }
    const d = allRef.current.find(x => x.id === id); if (!d) return false; open(0, d); return true;
  };
  const applyRemote = (path: string, d: ReplayDoc | null) => {
    if (!path.startsWith(replayPrefix(o.wk))) return false;
    const id = path.slice(replayPrefix(o.wk).length), s = curRef.current;
    if (s?.id === id) {                                          // the same replay went on elsewhere: this screen takes it over, unless it is moving itself
      if (!d || s.src.playing || timer.current) return true;
      quiet.current = true;
      try { const k = s.kept, t = (x: number) => (k ? k.g(x) : x); s.src.load({ g: t(d.g), k: d.k, lockG: d.lockG == null ? null : t(d.lockG), paper: d.paper }); s.ds.load(k ? d.drawings.map(k.in) : d.drawings, d.folders); bump(); } finally { quiet.current = false; }
      setNote({ good: true, text: 'Moved on from another device.' });
    }
    if (d) putDoc({ ...REPLAY.defaults(), ...d }); else setAll(allRef.current.filter(x => x.id !== id));
    return true;
  };

  const candle = (j: number) => probe.candleEnd(tf.current as ReplayTf, Math.max(probe.FIRST, j));
  const close = () => {
    const s = curRef.current; if (s) { s.src.pause(); s.src.rm.leave(); void write(s); }
    curRef.current = null; setCur(null); setPicking(false); setNote(null); setAsk(null); if (s) o.onSwitch();
  };
  const mk = o.src.mk, L = probe.last();
  const range = useMemo(() => ({ first: mk.dayOf(mk.M[probe.FIRST].g), last: mk.dayOf(mk.M[L].g), open: mk.clock(mk.M[L].d * mk.DAY), close: mk.clock(mk.M[L].d * mk.DAY + mk.DAY - 1, 60) }), [probe, mk.M[0].g, mk.M[L].d, shownZone()]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    state: cur ? (picking ? 'pick' : 'on') : picking ? 'pick' : 'off',
    src: cur?.src ?? null, ds: cur?.ds ?? null, id: cur?.id ?? '', key,
    started: cur ? (() => { const g = mk.M[mk.idxOfG(cur.startG)].g; return `${mk.date(g, true)} · ${mk.clock(g, 60)}`; })() : '', note, ask, clearAsk: () => setAsk(null), saved, range, tf,
    book, created: cur?.created ?? '', openSaved, applyRemote,
    toggle: () => { if (cur) close(); else { setNote(null); setPicking(p => !p); } },
    close, cancelPick: () => { setPicking(false); setNote(null); },
    startAt: g => {
      if (g < (mk.M[0].g as number)) { setNote({ good: false, text: `A replay needs 1-minute candles. They start on ${mk.date(mk.M[probe.FIRST].g, true)}: choose a later candle.` }); return; }
      go(candle(mk.idxOfG(g)));
    },
    goTo: (date, time) => {
      // the clock stands at exactly the time that was asked for (0.34.0): 11:15 shows everything up to 11:15 on every timeframe, and a longer candle is unfinished.
      // The date and the time are the player's (0.39.0); a holiday or a weekend: the same time on the next trading day.
      const g = mk.minuteFrom(date, time), j = Math.max(probe.FIRST, Math.min(L, mk.idxOfG(g - 1))); go(j);
      if (g % mk.DAY === 0 && j < L && mk.dayOf(g) !== mk.dayOf(g - 1) && mk.dayOf(g - 1) !== date) setNote({ good: true, text: `${WD[wallOf(shownZone(), mk.utc(g)).wd]} ${mk.date(g)} opens at ${mk.clock(g)} with the next candle.` });
    },
    random: () => { const d0 = mk.INTRA0 + 20, d1 = Math.max(d0, (mk.M[L].d as number) - 1), d = d0 + Math.floor(Math.random() * (d1 - d0 + 1)); go(candle(mk.idxOfG(d * mk.DAY + Math.floor(Math.random() * 330)))); },
    firstDay: () => go(probe.FIRST),
    pickAgain: () => { setNote(null); setPicking(true); },
    resume: () => { if (saved) open(0, saved); },
    step: () => { setNote(null); if (cur?.src.playing) cur.src.pause(); cur?.src.stepSmooth(); },
    back: () => { setNote(null); if (cur && !cur.src.canBack()) { setNote({ good: false, text: cur.src.rm.busy() ? 'Close the position (or cancel the order) before going back.' : 'A replay does not go back past your last trade. Choose an earlier start for a new one.' }); return; } cur?.src.back(); },
    playPause: () => { if (!cur) return; setNote(null); if (cur.src.playing) { cur.src.pause(); bump(); soon(400); } else cur.src.play(); },
    setRate: n => { cur?.src.setSpeed(n); bump(); },
    setUnit: u => { if (cur) { cur.src.unit = u; bump(); } }
  };
}
