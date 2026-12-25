// The three journals (0.54.0): what each of them holds, where it is kept, and how it becomes rows (core/book.ts).
//   Real Trades: written by hand or read from a broker's file, one document per month.
//   Sim Trades: only what was picked (★), marked or reviewed. A picked trade is kept as it was, so it stays when a new market is started.
//   Multiplayer: every trade of every competition; a copy is kept, so the Journal opens at once and still has them when the server has forgotten a competition.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Store } from '../../core/storage/Store';
import type { Gateway } from '../../core/storage/Gateway';
import type { DocDef } from '../../core/storage/docs';
import { loadDoc, saveDoc } from '../../core/storage/docs';
import type { ClosedTrade } from '../../core/data/SimSource';
import { askArena, type Hello } from '../../core/arena/ArenaFeed';
import type { PastItem } from '../../core/arena/keeper';
import { SCREEN } from '../../core/arena/world';
import { cupStamp, pastDays, pastKey, pastTrades, type PastRecord } from '../../core/arena/past';
import { journalPrefix, plannedStops, worldKey, type JournalEntryV1 } from '../../core/journal';
import { MARKETS, type MarketId } from '../../core/markets';
import { REPLAY, replayPrefix, worldPath, type SimWorldV2 } from '../../core/storage/schemas';
import { replayBook, replayJournalPrefix } from '../../core/replayJournal';
import { drawingsPrefix } from '../../chart/drawings';
import { BOOK_SETUP, CUP_TRADES, REAL_MONTH, SIM_PICKS, cupsPrefix, isMarked, isOpen, mergeMonth, monthPath, picksPrefix, pickKey, realNotes, realPrefix, rowOfReal, rowOfSim, setupPath, type BookSetup, type CupTrades, type Expiries, type RealMonth, type RealTrade, type Row, type SimPicks } from '../../core/book';
import { shownMoney } from '../../core/money';
import { MAIN, pfOf, type Portfolio } from '../../core/portfolio';
import { TRADE_FILE, filesPrefix, mergeFile, unlisted, type TradeFile } from '../../core/tradeFiles';
import type { Notes } from '../useJournal';
import { PAPER_DOC, paperBook, paperPath } from '../../core/real/RealPaper';
import { REAL_PAPER, REAL_WK } from '../real/useRealMarket';

const readAll = async <T,>(store: Store, def: DocDef<T>, prefix: string): Promise<Record<string, T>> => { const out: Record<string, T> = {}; for (const p of await store.list(prefix)) out[p] = (await loadDoc(store, def, p)).data; return out; };
/** Something that is kept in documents under one prefix: read when it is first needed, then the newest is always here. The prefix may grow (from this market's documents to all of
 *  them, when the Journal is opened): what is here already stays, and what was written in that moment is not lost. */
function useDocs<T>(store: Store, def: DocDef<T>, prefix: string, on: boolean) {
  const [docs, setDocs] = useState<Record<string, T>>({}), [got, setGot] = useState(''), [msg, setMsg] = useState(''), now = useRef(docs), have = useRef({ store, read: new Set<string>() });
  const put = useCallback((d: Record<string, T>) => { now.current = d; setDocs(d); }, []);
  /** Whether what lies under this path was read: only then may it be written. */
  const ready = useCallback((path: string) => have.current.store === store && [...have.current.read].some(p => path.startsWith(p)), [store]);
  useEffect(() => {
    let live = true; if (have.current.store !== store) { have.current = { store, read: new Set() }; put({}); } if (!on) return; if (ready(prefix)) { setGot(prefix); return; }
    readAll(store, def, prefix).then(d => { if (!live) return; have.current.read.add(prefix); put({ ...d, ...now.current }); setGot(prefix); setMsg(''); }, () => { if (live) setMsg('This journal could not be read. Reload the page.'); }); return () => { live = false; };
  }, [store, def, prefix, on, put, ready]);
  const save = useCallback((path: string, d: T) => { put({ ...now.current, [path]: d }); return saveDoc(store, def, path, d).then(() => setMsg(''), () => setMsg('Could not be saved on this device.')); }, [store, def, put]), loaded = on && got === prefix;
  const drop = useCallback((path: string) => { const { [path]: _, ...rest } = now.current; put(rest); void store.remove(path).catch(() => setMsg('Could not be removed on this device.')); }, [store, put]);
  return useMemo(() => ({ docs, now, ready, loaded, msg, save, put, drop }), [docs, ready, loaded, msg, save, put, drop]);
}

// ---------------------------------------------------------------- Real Trades
export interface RealBook {
  trades: RealTrade[]; loaded: boolean; msg: string; setup: BookSetup; change: (p: Partial<BookSetup>) => void;
  /** Adds and changes trades, and removes others (by number). */ put: (list: RealTrade[], gone?: number[]) => void;
  /** The files that brought trades, the newest first (0.55.0, core/tradeFiles.ts). */ files: TradeFile[]; keepFile: (f: TradeFile) => void; dropFile: (f: TradeFile) => void;
  /** This trade was here and was taken out: what comes from the broker by itself leaves it out (0.57.0). */ gone: (id: number) => boolean;
  applyRemote: (path: string, data: unknown) => boolean;
}
const filePath = (f: TradeFile) => filesPrefix + f.id;
export function useReal(store: Store, on: boolean): RealBook {
  const D = useDocs<RealMonth>(store, REAL_MONTH, realPrefix, on), F = useDocs<TradeFile>(store, TRADE_FILE, filesPrefix, on), [setup, setSetup] = useState<BookSetup>(BOOK_SETUP.defaults()), setupNow = useRef(setup);
  useEffect(() => { if (!on) return; let live = true; loadDoc(store, BOOK_SETUP, setupPath).then(d => { if (live) { setupNow.current = d.data; setSetup(d.data); } }).catch(() => undefined); return () => { live = false; }; }, [store, on]);
  const change = useCallback((p: Partial<BookSetup>) => { const s = { ...setupNow.current, ...p }; setupNow.current = s; setSetup(s); void saveDoc(store, BOOK_SETUP, setupPath, s).catch(() => undefined); }, [store]);
  // one trade, one row, also when two devices filed it under two months
  const trades = useMemo(() => { const by = new Map<number, RealTrade>(); for (const m of Object.values(D.docs)) for (const t of m.trades) { const had = by.get(t.id); if (!had || t.saved > had.saved) by.set(t.id, t); } return [...by.values()].sort((a, b) => a.at0 - b.at0 || a.id - b.id); }, [D.docs]);
  const put = useCallback((list: RealTrade[], gone: number[] = []) => {
    if (!D.ready(realPrefix)) return; const at = Date.now(), docs = D.now.current, next: Record<string, RealMonth> = {}, of = (p: string) => (next[p] ??= { trades: [...(docs[p]?.trades ?? [])], gone: { ...(docs[p]?.gone ?? {}) } }), out = new Set([...gone, ...list.map(t => t.id)]);
    for (const [p, m] of Object.entries(docs)) for (const t of m.trades) if (out.has(t.id)) { const x = of(p); x.trades = x.trades.filter(y => y.id !== t.id); x.gone[t.id] = at - 1; }      // from its old month, also when it only moves
    for (const t of list) { const x = of(monthPath(t.at0)); x.trades.push({ ...t, saved: at }); delete x.gone[t.id]; }
    for (const [p, m] of Object.entries(next)) { m.trades.sort((a, b) => a.at0 - b.at0 || a.id - b.id); for (const [id, t] of Object.entries(m.gone)) if (at - t > 90 * 86_400_000) delete m.gone[id]; void D.save(p, m); }
  }, [D]);
  const files = useMemo(() => Object.values(F.docs).filter(f => f.id > 0).sort((a, b) => b.id - a.id), [F.docs]), keepFile = useCallback((f: TradeFile) => { void F.save(filePath(f), f); }, [F]), dropFile = useCallback((f: TradeFile) => F.drop(filePath(f)), [F]);
  // files that 0.54.0 read stand in no list: they get their place in it once, when the Journal is opened. What another device read only just now is on its way with its name.
  const listed = useRef<Store | null>(null), all = useRef(trades); all.current = trades;
  useEffect(() => { if (!D.loaded || !F.loaded || listed.current === store) return; listed.current = store; for (const f of unlisted(all.current, Object.values(F.now.current), Date.now())) if (Date.now() - f.id > 600_000) void F.save(filePath(f), f); }, [D, F, store]);
  const gone = useCallback((id: number) => { const l = Object.values(D.now.current); return l.some(m => m.gone[id] != null) && !l.some(m => m.trades.some(t => t.id === id)); }, [D]);
  const applyRemote = useCallback((path: string, data: unknown) => {
    if (path.startsWith(filesPrefix)) {
      if (!F.ready(filesPrefix)) return true; const mine = F.now.current[path]; if (!data) { const { [path]: _, ...rest } = F.now.current; F.put(rest); return true; }
      const theirs = { ...TRADE_FILE.defaults(), ...(data as TradeFile) }, f = mine && !theirs.name && mine.name ? mergeFile(mine, theirs) : theirs; F.put({ ...F.now.current, [path]: f }); if (f !== theirs) void F.save(path, f); return true;
    }
    if (path === setupPath) { if (data) { const s = { ...BOOK_SETUP.defaults(), ...(data as BookSetup) }; setupNow.current = s; setSetup(s); } return true; } if (!path.startsWith(realPrefix)) return false; if (!D.ready(realPrefix)) return true;
    const mine = D.now.current[path], theirs = { ...REAL_MONTH.defaults(), ...((data as RealMonth | null) ?? {}) }, m = mine ? mergeMonth(mine, theirs) : theirs; D.put({ ...D.now.current, [path]: m });
    if (mine && data && JSON.stringify(m.trades) !== JSON.stringify(theirs.trades)) void D.save(path, m); return true;                  // both devices had something new: now both have both
  }, [D, F]);
  return useMemo(() => ({ trades, loaded: D.loaded && F.loaded, msg: D.msg || F.msg, setup, change, put, files, keepFile, dropFile, gone, applyRemote }), [trades, D.loaded, D.msg, F.loaded, F.msg, setup, change, put, files, keepFile, dropFile, gone, applyRemote]);
}

// ---------------------------------------------------------------- Sim Trades
/** The trades of one market's account or of its replays: what can be picked. */
export interface Source { wk: string; src: 'paper' | 'replay'; name: string; market: MarketId; trades: ClosedTrade[]; stops: Record<number, number>; exp: Expiries; /** the number that is shown */ no?: Record<number, number> }
export interface SimBook {
  docs: Record<string, SimPicks>; loaded: boolean; msg: string;
  has: (wk: string, key: string) => boolean;
  /** Picks trades or takes them out again. */ set: (s: Pick<Source, 'wk' | 'src' | 'name' | 'market' | 'stops' | 'exp'>, trades: ClosedTrade[], on: boolean) => void;
  applyRemote: (path: string, data: unknown) => boolean;
}
export function usePicks(store: Store, here: Source[], notes: Notes, open: boolean): SimBook {
  const wk = here[0]?.wk ?? '', D = useDocs<SimPicks>(store, SIM_PICKS, open ? picksPrefix : picksPrefix + wk, true);
  const later = useRef<Parameters<SimBook['set']>[]>([]);                  // asked for before the documents were read: done right after
  const set = useCallback<SimBook['set']>((s, trades, on) => {
    const path = picksPrefix + s.wk; if (!trades.length) return; if (!D.ready(path)) { later.current.push([s, trades, on]); return; } const d = D.now.current[path] ?? SIM_PICKS.defaults(), picks = { ...d.picks }, off = new Set(d.off), exp = { ...d.exp };
    for (const t of trades) { const k = pickKey(s.src, t.id); if (on) { picks[k] = { t, ...(s.stops[t.id] ? { stop: s.stops[t.id] } : {}) }; off.delete(k); const e = t.inst?.exp; if (e != null && s.exp[e]) exp[e] = s.exp[e]; } else { delete picks[k]; off.add(k); } }
    void D.save(path, { name: s.src === 'paper' ? s.name : d.name || s.name, market: s.market, picks, off: [...off], exp });
  }, [D]);
  useEffect(() => { for (const x of later.current.splice(0)) set(...x); }, [set]);
  // a trade that was marked or reviewed belongs in the journal: it is picked by itself, unless it was taken out by hand
  useEffect(() => {
    for (const s of here) {
      if (!D.ready(picksPrefix + s.wk)) continue; const d = D.now.current[picksPrefix + s.wk], j = notes.of(s.src === 'paper' ? journalPrefix(s.wk) : replayJournalPrefix(s.wk)); if (!j.loaded) continue;
      const add = s.trades.filter(t => { const k = pickKey(s.src, t.id); return !d?.picks[k] && !d?.off.includes(k) && isMarked(j.entries[t.id]); }); if (add.length) set(s, add, true);
    }
  }, [here, notes, D, set]);
  const has = useCallback((w: string, key: string) => !!D.docs[picksPrefix + w]?.picks[key], [D.docs]);
  const applyRemote = useCallback((path: string, data: unknown) => { if (!path.startsWith(picksPrefix)) return false; if (D.ready(path)) { const { [path]: _, ...rest } = D.now.current; D.put(data ? { ...rest, [path]: { ...SIM_PICKS.defaults(), ...(data as SimPicks) } } : rest); } return true; }, [D]);
  return useMemo(() => ({ docs: D.docs, loaded: D.loaded, msg: D.msg, has, set, applyRemote }), [D.docs, D.loaded, D.msg, has, set, applyRemote]);
}
/** What can be picked beside what is on the screen: the saved SIM markets of this person and their replays, and the paper account on real prices. */
export async function otherSources(store: Store, here: string[]): Promise<Source[]> {
  const out: Source[] = [];
  for (const m of Object.keys(MARKETS) as MarketId[]) {
    const w = (await store.get<SimWorldV2>(worldPath(m)))?.data; if (!w?.seed || !w.createdAt) continue; const wk = worldKey(w.seed, w.createdAt), closed = (w.paper?.state as { closed?: ClosedTrade[] } | null)?.closed ?? []; if (here.includes(wk)) continue;
    const patches = Object.values(await readRaw<{ patch?: object }>(store, drawingsPrefix(wk))), name = `${MARKETS[m].name} SIM`; if (closed.length) out.push({ wk, src: 'paper', name, market: m, trades: closed, stops: plannedStops(closed, patches), exp: {} });
    const docs = []; for (const p of await store.list(replayPrefix(wk))) docs.push((await loadDoc(store, REPLAY, p)).data); const b = replayBook(docs); if (b.trades.length) out.push({ wk, src: 'replay', name, market: m, trades: b.trades, stops: b.stops, exp: {}, no: b.no });
  }
  // paper trading on real prices (0.58.0) while its market is not open here: as it was saved, with dates instead of the numbers of days
  if (!here.includes(REAL_WK)) { const closed = ((await loadDoc(store, PAPER_DOC, paperPath)).data.state?.closed ?? []) as ClosedTrade[]; if (closed.length) out.push({ wk: REAL_WK, src: 'paper', name: REAL_PAPER, market: 'nifty', ...paperBook(closed, String), stops: plannedStops(closed, Object.values(await readRaw<{ patch?: object }>(store, drawingsPrefix(REAL_WK)))) }); }
  return out;
}
const readRaw = async <T,>(store: Store, prefix: string) => { const out: Record<string, T> = {}; for (const p of await store.list(prefix)) { const e = await store.get<T>(p); if (e) out[p] = e.data; } return out; };

// ---------------------------------------------------------------- Multiplayer
export interface Cup extends CupTrades { /** it runs, or ran, on this screen now */ here: boolean; running: boolean }
export interface CupsBook { cups: Cup[]; loaded: boolean; /** "Loading 2 of 3 finished competitions…" */ msg: string; /** asks the server for the newest trades of a running competition */ refresh: (id: string) => Promise<string>; applyRemote: (path: string, data: unknown) => boolean }
/** now: the competition (or shared market) that is loaded as the market on this screen. hellos: the competitions that this person can see. */
export function useCups(store: Store, gate: Gateway | null, uid: string, open: boolean, now: { id: string; name: string; market: MarketId; wk: string; created: number; ended: number | null; trades: ClosedTrade[]; stops: Record<number, number>; exp: Expiries } | null, hellos: Hello[]): CupsBook {
  const D = useDocs<CupTrades>(store, CUP_TRADES, cupsPrefix, open || !!now), [msg, setMsg] = useState('');
  // the one on the screen: its trades are kept a few seconds after each of them, so every other device and the time after its end have them
  const last = useRef(''), nowRef = useRef(now); nowRef.current = now; const n = now?.trades.length ?? 0, sig = now ? `${now.id}|${n}|${now.trades[0]?.id ?? 0}|${Object.keys(now.stops).length}|${now.ended ?? ''}` : '';
  useEffect(() => {
    if (!sig || !D.loaded || sig === last.current) return; const t = setTimeout(() => { const x = nowRef.current; if (!x || !x.trades.length) return; last.current = sig; const had = D.now.current[cupsPrefix + x.id]; if (had && had.trades.length === x.trades.length && had.trades[0]?.id === x.trades[0]?.id && Object.keys(had.stops).length === Object.keys(x.stops).length && had.ended === x.ended) return; void D.save(cupsPrefix + x.id, { id: x.id, name: x.name, market: x.market, wk: x.wk, created: x.created, ended: x.ended, trades: x.trades, stops: { ...had?.stops, ...x.stops }, exp: { ...had?.exp, ...x.exp }, at: Date.now() }); }, 3_000); return () => clearTimeout(t);
  }, [sig, D]);
  // the finished ones that are not here yet: read once from the server's record
  useEffect(() => {
    if (!open || !gate || !D.loaded) return; let live = true;
    (async () => {
      const list = ((await askArena(gate, { past: true }) as unknown as { past?: (PastItem & { mine?: boolean })[] }).past ?? []).filter(x => x.mine), miss = list.filter(x => !D.now.current[cupsPrefix + x.id]?.ended);
      for (const [i, x] of miss.entries()) {
        if (!live) return; setMsg(`Loading finished competitions: ${i + 1} of ${miss.length}`); const rec = (await askArena(gate, { open: x.id }) as unknown as { record: PastRecord | null }).record; if (!rec || !live) continue;
        const wk = pastKey(rec, [...await store.list('journal/paper/'), ...await store.list(drawingsPrefix('').slice(0, -1))]), trades = pastTrades(rec, uid), patches = Object.values(await readRaw<{ patch?: object }>(store, drawingsPrefix(wk)));
        if (live) await D.save(cupsPrefix + x.id, { id: x.id, name: rec.name, market: rec.market ?? 'nifty', wk, created: rec.created, ended: rec.ended, trades, stops: plannedStops(trades, patches), exp: pastDays(rec, trades), at: Date.now() });
      }
      if (live) setMsg('');
    })().catch(() => { if (live) setMsg('The finished competitions could not be loaded. They are tried again when you open the Journal the next time.'); });
    return () => { live = false; };
  }, [open, gate, D.loaded, store, uid]); // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = useCallback(async (id: string) => {
    if (!gate) return 'Sign in first.'; const had = D.now.current[cupsPrefix + id];
    const r = await askArena(gate, { c: id, cur: { G: had ? -2 : -1, ver: -1, fn: 1e9, bn: -1, cid: 0, mk: SCREEN, ...(had ? { quick: true } : {}) } }) as unknown as { view?: { name: string; mp?: { hseed: number; created: number; start: string; market?: MarketId; fx?: { rate: number } }; fx?: { rate: number }; acct?: { state: { closed: PastRecord['accounts'][number]['closed'] } } } | null };
    const v = r.view, mp = v?.mp; if (!v?.acct || (!had && !mp)) return 'No trades of yours there.'; const market = had?.market ?? mp!.market ?? 'nifty', rec = { id, name: v.name, market: market === 'nifty' ? undefined : market, fx: v.fx ?? mp?.fx, created: had?.created ?? mp!.created, ended: 0, start: mp?.start, accounts: [{ uid, closed: v.acct.state.closed }] } as PastRecord, trades = pastTrades(rec, uid);
    await D.save(cupsPrefix + id, { id, name: v.name, market, wk: had?.wk || worldKey(mp!.hseed, cupStamp(id)), created: rec.created, ended: null, trades, stops: had?.stops ?? {}, exp: { ...had?.exp, ...(mp ? pastDays(rec, trades) : {}) }, at: Date.now() }); return '';
  }, [gate, uid, D]);
  const cups = useMemo(() => {
    const out: Cup[] = Object.values(D.docs).filter(c => c.id && c.id !== now?.id).map(c => ({ ...c, here: false, running: !c.ended && hellos.some(h => h.id === c.id && h.st !== 'ended') }));
    for (const h of hellos) if (h.me && h.st !== 'ended' && h.id !== now?.id && !out.some(c => c.id === h.id)) out.push({ ...CUP_TRADES.defaults(), id: h.id, name: h.name, market: h.market ?? 'nifty', here: false, running: true });      // he plays in it, but no screen of his has kept its trades yet
    if (now) out.push({ ...now, here: true, running: !now.ended, at: Date.now() }); return out.sort((a, b) => Number(b.here) - Number(a.here) || Number(b.running) - Number(a.running) || (b.ended ?? b.created) - (a.ended ?? a.created));
  }, [D.docs, now, hellos]);
  const applyRemote = useCallback((path: string, data: unknown) => { if (!path.startsWith(cupsPrefix)) return false; if (D.ready(cupsPrefix) && data) D.put({ ...D.now.current, [path]: { ...CUP_TRADES.defaults(), ...(data as CupTrades) } }); return true; }, [D]);
  return useMemo(() => ({ cups, loaded: D.loaded, msg: D.msg || msg, refresh, applyRemote }), [cups, D.loaded, D.msg, msg, refresh, applyRemote]);
}

// ---------------------------------------------------------------- rows
export const numbered = (rows: Row[]) => { [...rows].sort((a, b) => a.at1 - b.at1 || a.at0 - b.at0 || a.id - b.id).forEach((r, i) => { r.no = i + 1; }); return rows; };
/** Amounts are kept in ₹; what is written is ₹ ÷ rate. A trade that was made in the money he reads in is turned so that its own amount comes out. */
export function asRead(rows: Row[]): Row[] { const { c, rate } = shownMoney(); return c.id === 'INR' ? rows : rows.map(x => (x.cur === c.sign && x.rate > 0 && x.rate !== rate ? { ...x, gross: x.gross * rate / x.rate, fees: x.fees * rate / x.rate } : x)); }
/** The portfolio that a trade stands in; one that was deleted on another device meanwhile: the first. */
export const pfIn = (t: RealTrade, list: Portfolio[]) => (list.some(p => p.id === pfOf(t)) ? pfOf(t) : MAIN);
export const realRows = (trades: RealTrade[], notes: Record<string, JournalEntryV1 | undefined>, list: Portfolio[]): { rows: Row[]; open: RealTrade[] } => ({ rows: numbered(trades.flatMap(t => { const r = rowOfReal(t, notes[realNotes + t.id], 0); return r ? { ...r, pf: pfIn(t, list) } : []; })), open: trades.filter(isOpen) });
/** live: the accounts on the screen, whose trades are newer than the copies that were kept. */
export function simRows(docs: Record<string, SimPicks>, live: Source[], notes: Record<string, JournalEntryV1 | undefined>): Row[] {
  const out: Row[] = [];
  for (const [path, d] of Object.entries(docs)) {
    const wk = path.slice(picksPrefix.length), by = (['paper', 'replay'] as const).map(src => { const s = live.find(x => x.wk === wk && x.src === src); return { src, s, at: new Map(s?.trades.map(t => [t.id, t])) }; });
    for (const [k, p] of Object.entries(d.picks)) { const { src, s, at } = by[k[0] === 'r' ? 1 : 0], id = Number(k.slice(1)), note = (src === 'paper' ? journalPrefix(wk) : replayJournalPrefix(wk)) + id; out.push(rowOfSim(at.get(id) ?? p.t, { book: 'sim', key: `${wk}:${k}`, note, from: src === 'paper' ? d.name || `${MARKETS[d.market].name} SIM` : 'Bar Replay', market: d.market, e: notes[note], stop: s?.stops[id] ?? p.stop, exp: { ...d.exp, ...s?.exp } })); }
  }
  return numbered(out);
}
export const cupRows = (cups: Cup[], notes: Record<string, JournalEntryV1 | undefined>): Row[] => numbered(cups.flatMap(c => c.trades.map(t => { const note = journalPrefix(c.wk) + t.id; return rowOfSim(t, { book: 'multi', key: `${c.id}:${t.id}`, note, from: c.name, market: c.market, e: notes[note], stop: c.stops[t.id], exp: c.exp }); })));
