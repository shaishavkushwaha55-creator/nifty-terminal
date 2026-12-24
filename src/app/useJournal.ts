// The reviews of closed trades: shared by the Journal and by the quick marks next to a closed trade, so both always show the same (0.28.0). Since 0.54.0 every review of every
// journal lies in one place here (useNotes), and a `Journal` is the view of one market's account on it. One row per trade in Google Drive (the same rows as before). While you
// type, this device saves every 0.4 s and Google Drive right after (0.33.0); at once when the page is hidden or closed. A review written on another device arrives while this one is open.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Store } from '../core/storage/Store';
import { SyncStore } from '../core/storage/SyncStore';
import { loadDoc, saveDoc } from '../core/storage/docs';
import { JOURNAL_ENTRY, type JournalEntryV1 } from '../core/journal';
import { realNotes } from '../core/book';

export type Entries = Record<number, JournalEntryV1 | undefined>;
export interface Journal {
  entries: Entries; loaded: boolean;
  /** "Saving…", "Review saved", or what went wrong. */
  msg: string;
  edit: (id: number, patch: Partial<JournalEntryV1>) => void;
}
export interface Notes {
  /** Every review that was read, by its path. */ all: Record<string, JournalEntryV1 | undefined>;
  /** Everything that was asked for is here. */ loaded: boolean; msg: string;
  edit: (path: string, patch: Partial<JournalEntryV1>) => void;
  /** Many at once (0.55.0): one redraw. */ editAll: (list: [path: string, patch: Partial<JournalEntryV1>][]) => void;
  /** With the trade it belongs to. Gives what was there, for an Undo. */ remove: (path: string) => JournalEntryV1 | undefined;
  /** The reviews of one account: journal/paper/<market>/, journal/replay/<market>/. */ of: (prefix: string) => Journal;
  /** Live sync: takes a review that changed on another device; false when the path is not a review. */
  applyRemote: (path: string, data: JournalEntryV1 | null) => boolean;
}
/** Where reviews lie: of paper accounts and competitions, of replays, of trades with real money. */
const ROOTS = ['journal/paper/', 'journal/replay/', realNotes];
const noOf = (path: string) => Number(path.slice(path.lastIndexOf('/') + 1));

/** first: the accounts on the screen, read when the terminal opens. all: the Journal is open, so all the others are read too. */
export function useNotes(store: Store, first: string[], all: boolean): Notes {
  const [map, setMap] = useState<Notes['all']>({}), [msg, setMsg] = useState(''), [readN, setReadN] = useState(0);
  const now = useRef<Notes['all']>({}), have = useRef(new Set<string>()), pending = useRef<Record<string, ReturnType<typeof setTimeout>>>({});      // now: the newest, also between two redraws; have: the prefixes that were read
  const put = useCallback((m: Notes['all']) => { now.current = m; setMap(m); }, []);
  const ready = useCallback((path: string) => [...have.current].some(p => path.startsWith(p)), []);
  const flushOne = useCallback(async (path: string) => {
    const t = pending.current[path], e = now.current[path]; if (t == null || !e) return;
    clearTimeout(t); delete pending.current[path];
    // "Review saved" only when you stop typing: between two letters it would only flicker
    await saveDoc(store, JOURNAL_ENTRY, path, e).then(() => { setTimeout(() => { if (!Object.keys(pending.current).length) setMsg('Review saved'); }, 300); }).catch(() => setMsg('Could not save the review'));
  }, [store]);
  useEffect(() => {
    have.current = new Set(); put({}); setReadN(0);
    const flushAll = () => Promise.all(Object.keys(pending.current).map(flushOne));
    if (store instanceof SyncStore) store.before.add(flushAll);
    const hide = () => { if (document.visibilityState === 'hidden') { void flushAll(); if (store instanceof SyncStore) void store.flush(); } };
    document.addEventListener('visibilitychange', hide); window.addEventListener('pagehide', flushAll);
    return () => { void flushAll(); if (store instanceof SyncStore) store.before.delete(flushAll); document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', flushAll); };
  }, [store, flushOne, put]);
  const want = (all ? [...first, ...ROOTS] : first).join('|');
  useEffect(() => {
    let live = true;
    (async () => {
      for (const prefix of want.split('|')) {
        if (!live || !prefix || ready(prefix)) continue; const got: Notes['all'] = {};
        for (const p of await store.list(prefix)) if (!now.current[p]) { const d = (await loadDoc(store, JOURNAL_ENTRY, p)).data; if (d.tradeId) got[p] = d; }
        if (!live) return; have.current.add(prefix); put({ ...got, ...now.current }); setReadN(n => n + 1);                                  // what was read or written meanwhile is newer
      }
    })().catch(() => { if (live) setMsg('Your reviews could not be read. Reload the page.'); });
    return () => { live = false; };
  }, [store, want, put, ready]);
  const editAll = useCallback((list: [string, Partial<JournalEntryV1>][]) => {
    if (!list.length) return; if (!list.every(x => ready(x[0]))) { setMsg('Your reviews are still loading. Try again in a moment.'); return; }     // never over a review that was not read yet
    const m = { ...now.current }; for (const [path, patch] of list) { m[path] = { ...(m[path] ?? JOURNAL_ENTRY.defaults()), ...patch, tradeId: noOf(path) }; pending.current[path] ??= setTimeout(() => void flushOne(path), 400); } put(m); setMsg('Saving…');
  }, [put, flushOne, ready]), edit = useCallback((path: string, patch: Partial<JournalEntryV1>) => editAll([[path, patch]]), [editAll]);
  const remove = useCallback((path: string) => {
    const was = now.current[path], t = pending.current[path]; if (t != null) { clearTimeout(t); delete pending.current[path]; } if (!was) return undefined;
    const { [path]: _, ...rest } = now.current; put(rest); void store.remove(path).catch(() => setMsg('Could not remove the review')); return was;
  }, [put, store]);
  const applyRemote = useCallback((path: string, data: JournalEntryV1 | null) => {
    if (!ROOTS.some(r => path.startsWith(r))) return false;
    if (!Number.isFinite(noOf(path)) || pending.current[path] || !ready(path)) return true;       // a change this device is still saving wins; what was not read yet is read when it is needed
    put({ ...now.current, [path]: data ? { ...JOURNAL_ENTRY.defaults(), ...data } : undefined }); return true;
  }, [put, ready]);
  const loaded = want.split('|').every(p => !p || ready(p));
  const cache = useRef(new Map<string, { all: Notes['all']; loaded: boolean; j: Journal }>());
  const of = useCallback((prefix: string): Journal => {
    const here = [...have.current].some(p => prefix.startsWith(p)), had = cache.current.get(prefix); if (had && had.all === map && had.loaded === here && had.j.msg === msg) return had.j;
    const entries: Entries = {}; for (const [p, e] of Object.entries(map)) if (e && p.startsWith(prefix)) entries[noOf(p)] = e;
    const j: Journal = { entries, loaded: here, msg, edit: (id, patch) => edit(prefix + id, patch) }; cache.current.set(prefix, { all: map, loaded: here, j }); return j;
  }, [map, msg, edit, readN]); // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => ({ all: map, loaded, msg, edit, editAll, remove, of, applyRemote }), [map, loaded, msg, edit, editAll, remove, of, applyRemote]);
}
