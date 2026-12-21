// Bar Replay in the terminal (0.27.0): choosing where to start, playing, saving and coming back.
// A replay is its own session: a moment in the past, a practice account and its own drawings. The live market goes on
// behind it. Time never goes back past a trade inside one session (that would make the test false): an earlier start is a
// new session, and the old one stays saved with its trades.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { SimSource, ClosedTrade } from '../core/data/SimSource';
import { ReplaySource, type ReplayUnit } from '../core/data/ReplaySource';
import { makeReplay, type ReplayTf } from '../core/sim/replay';
import { DrawingSet } from '../chart/drawings';
import type { TF } from '../chart/Chart';
import type { Store } from '../core/storage/Store';
import { SyncStore } from '../core/storage/SyncStore';
import { loadDoc, saveDoc } from '../core/storage/docs';
import { REPLAY, replayPrefix, type ReplayDoc } from '../core/storage/schemas';
import { netOf } from '../core/journal';
import { inr } from './format';

interface Session { id: string; created: string; startG: number; src: ReplaySource; ds: DrawingSet }
export interface ReplayCtl {
  state: 'off' | 'pick' | 'on';
  src: ReplaySource | null; ds: DrawingSet | null; id: string;
  /** Where this replay began: "14 Mar '24 · 10:35". */
  started: string;
  /** Changes with every step, trade and drawing: what shows the replay redraws on it. */
  key: number;
  note: { text: string; good: boolean } | null;
  /** A choice to confirm (an open position would be left unfinished). */
  ask: { text: string; yes: string; run: () => void } | null; clearAsk: () => void;
  /** The last replay of this market, to go on with. */
  saved: ReplayDoc | null;
  /** The days a replay can start on (YYYY-MM-DD). */
  range: { first: string; last: string };
  /** The active chart's timeframe, set by the chart panel. */
  tf: React.MutableRefObject<TF>;
  toggle: () => void; close: () => void;
  /** Stop choosing a candle: back to the replay, or to the live chart when none is open. */
  cancelPick: () => void;
  startAt: (g: number) => void; goTo: (date: string, time: string) => void; random: () => void; firstDay: () => void; pickAgain: () => void; resume: () => void;
  step: () => void; back: () => void; playPause: () => void; setRate: (n: number) => void; setUnit: (u: ReplayUnit) => void;
}

const dk = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const hasNothing = (d: ReplayDoc) => { const p = d.paper as { orders?: unknown[]; trades?: unknown[] } | null; return !d.trades && !d.drawings.length && !(p?.orders?.length) && !(p?.trades?.length); };

export function useReplay(o: { src: SimSource; store: Store; wk: string; capital: number; charges: boolean; onSwitch: () => void }): ReplayCtl {
  const [cur, setCur] = useState<Session | null>(null);
  const curRef = useRef(cur); curRef.current = cur;
  const [picking, setPicking] = useState(false);
  const [key, bump] = useReducer((k: number) => k + 1, 0);
  const [note, setNote] = useState<ReplayCtl['note']>(null);
  const [ask, setAsk] = useState<ReplayCtl['ask']>(null);
  const [saved, setSavedState] = useState<ReplayDoc | null>(null);
  const savedRef = useRef<ReplayDoc | null>(null);
  const setSaved = useCallback((d: ReplayDoc | null) => { savedRef.current = d; setSavedState(d); }, []);
  const tf = useRef<TF>(5);
  const opt = useRef(o); opt.current = o;
  /** Only for finding minutes (which candle, which day); it never moves. */
  const probe = useMemo(() => makeReplay(o.src.mk, { capital: 1 }), [o.src]);

  // ----- saving -----
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null), due = useRef(0);
  const write = useCallback(async (s: Session | null = curRef.current) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (!s) return;
    const st = s.src.save(), { store, wk } = opt.current;
    const doc: ReplayDoc = { id: s.id, created: s.created, updated: new Date().toISOString(), startG: s.startG, g: st.g, lockG: st.lockG, capital: s.src.mk.A.cash0 as number, paper: st.paper,
      drawings: s.ds.list(), folders: s.ds.folderList(), trades: s.src.closedTrades().length, label: s.src.label() };
    setSaved(doc);
    try { await saveDoc(store, REPLAY, replayPrefix(wk) + s.id, doc); } catch { /* the next change tries again */ }
  }, [setSaved]);
  const soon = useCallback((ms: number) => {
    const at = Date.now() + ms; if (timer.current && due.current <= at) return;
    if (timer.current) clearTimeout(timer.current);
    due.current = at; timer.current = setTimeout(() => { timer.current = null; void write(); }, ms);
  }, [write]);
  useEffect(() => {
    const now = () => { if (document.visibilityState === 'hidden') void write().then(() => { const s = opt.current.store; if (s instanceof SyncStore) void s.flush(); }); };
    document.addEventListener('visibilitychange', now); window.addEventListener('pagehide', now);
    return () => { document.removeEventListener('visibilitychange', now); window.removeEventListener('pagehide', now); };
  }, [write]);
  useEffect(() => {                                              // the newest saved replay of this market
    let live = true;
    (async () => {
      let best: ReplayDoc | null = null;
      for (const p of await o.store.list(replayPrefix(o.wk))) { const d = (await loadDoc(o.store, REPLAY, p)).data; if (d.id && (!best || d.updated > best.updated)) best = d; }
      if (live && best && !(savedRef.current && savedRef.current.updated > best.updated)) setSaved(best);
    })().catch(() => undefined);
    return () => { live = false; };
  }, [o.store, o.wk, setSaved]);

  // ----- a session -----
  const open = useCallback((j: number, doc?: ReplayDoc) => {
    const last = curRef.current, { src, capital, store, wk } = opt.current; last?.src.pause();
    const id = doc ? doc.id : 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    void (async () => {
      if (last) await write(last);
      const old = savedRef.current;                              // an earlier try with no trade and no drawing is not worth keeping
      if (!doc && old && old.id !== id && hasNothing(old)) await store.remove(replayPrefix(wk) + old.id).catch(() => undefined);
    })();
    const rs = new ReplaySource(src, doc ? doc.capital : capital), ds = new DrawingSet();
    if (doc) { ds.load(doc.drawings, doc.folders); rs.load({ g: doc.g, lockG: doc.lockG, paper: doc.paper }); } else rs.rm.seek(j);
    const s: Session = { id, created: doc ? doc.created : new Date().toISOString(), startG: doc ? doc.startG : rs.rm.S.cursor, src: rs, ds };
    rs.tf = () => tf.current as ReplayTf;
    rs.onExit = (t: ClosedTrade[]) => {
      const net = t.reduce((a, x) => a + netOf(x, opt.current.charges), 0);
      setNote({ good: net > 0, text: `${t[0].exitWhy} · ${t[0].closedAt.slice(-5)} · ${net > 0 ? '+' : ''}${inr(net)}${t.length > 1 ? ` (${t.length} exits)` : ''}. Paused.` });
    };
    rs.onEnd = () => setNote({ good: false, text: 'This is the latest finished candle. Exit to go on with the live market.' });
    rs.onPaper = () => { bump(); soon(1_200); };                 // an order or an exit while paused: the patches and the chart follow at once
    ds.onChange = () => { bump(); soon(1_200); };
    curRef.current = s; setCur(s); setPicking(false); setAsk(null); setNote(null);
    opt.current.onSwitch();
    rs.subscribe(() => { bump(); soon(rs.playing ? 10_000 : 1_200); });
  }, [soon, write]);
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
  useEffect(() => () => { const s = curRef.current; if (s) { s.src.pause(); void write(s); curRef.current = null; } }, [write]);
  useEffect(() => { const s = curRef.current; if (s && s.src.parent !== o.src) { s.src.pause(); curRef.current = null; setCur(null); setPicking(false); } }, [o.src]);

  const candle = (j: number) => probe.candleEnd(tf.current as ReplayTf, Math.max(probe.FIRST, j));
  const close = () => {
    const s = curRef.current; if (s) { s.src.pause(); void write(s); }
    curRef.current = null; setCur(null); setPicking(false); setNote(null); setAsk(null); if (s) o.onSwitch();
  };
  const mk = o.src.mk, L = probe.last(), dayOf = (j: number) => mk.days[mk.M[j].d] as Date;
  const range = useMemo(() => ({ first: dk(dayOf(probe.FIRST)), last: dk(dayOf(L)) }), [probe, mk.M[L].d]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    state: cur ? (picking ? 'pick' : 'on') : picking ? 'pick' : 'off',
    src: cur?.src ?? null, ds: cur?.ds ?? null, id: cur?.id ?? '', key,
    started: cur ? (() => { const j = mk.idxOfG(cur.startG), d = dayOf(j); return `${mk.dlabel(mk.M[j].d)} '${String(d.getFullYear()).slice(2)} · ${mk.hhmm(mk.M[j].m + 1)}`; })() : '', note, ask, clearAsk: () => setAsk(null), saved, range, tf,
    toggle: () => { if (cur) close(); else { setNote(null); setPicking(p => !p); } },
    close, cancelPick: () => { setPicking(false); setNote(null); },
    startAt: g => {
      if (g < (mk.M[0].g as number)) { setNote({ good: false, text: `A replay needs 1-minute candles. They start on ${dayOf(probe.FIRST).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}: choose a later candle.` }); return; }
      go(candle(mk.idxOfG(g)));
    },
    goTo: (date, time) => {
      const [h, mi] = time.split(':').map(Number), m = Math.max(0, Math.min(mk.DAY - 1, (h || 0) * 60 + (mi || 0) - 555));
      let d = mk.INTRA0; const end = mk.M[L].d as number; while (d < end && dk(mk.days[d]) < date) d++;     // a holiday or a weekend: the next trading day
      go(candle(mk.idxOfG(d * mk.DAY + m)));
    },
    random: () => { const d0 = mk.INTRA0 + 20, d1 = Math.max(d0, (mk.M[L].d as number) - 1), d = d0 + Math.floor(Math.random() * (d1 - d0 + 1)); go(candle(mk.idxOfG(d * mk.DAY + Math.floor(Math.random() * 330)))); },
    firstDay: () => go(probe.FIRST),
    pickAgain: () => { setNote(null); setPicking(true); },
    resume: () => { if (saved) open(0, saved); },
    step: () => { setNote(null); cur?.src.pause(); cur?.src.step(); },
    back: () => { setNote(null); if (cur && !cur.src.canBack()) { setNote({ good: false, text: cur.src.rm.busy() ? 'Close the position (or cancel the order) before going back.' : 'A replay does not go back past your last trade. Choose an earlier start for a new one.' }); return; } cur?.src.back(); },
    playPause: () => { if (!cur) return; setNote(null); if (cur.src.playing) { cur.src.pause(); bump(); soon(1_200); } else cur.src.play(); },
    setRate: n => { cur?.src.setSpeed(n); bump(); },
    setUnit: u => { if (cur) { cur.src.unit = u; bump(); } }
  };
}
