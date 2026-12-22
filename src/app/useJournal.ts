// The reviews of closed trades (0.28.0): shared by the Journal and by the quick marks next to a closed trade, so both always show
// the same. One row per trade in Google Drive (the same rows as before). While you type, this device saves every 0.4 s and Google Drive
// right after (0.33.0); at once when the page is hidden or closed. A review written on another device arrives while this one is open.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Store } from '../core/storage/Store';
import { SyncStore } from '../core/storage/SyncStore';
import { loadDoc, saveDoc } from '../core/storage/docs';
import { JOURNAL_ENTRY, type JournalEntryV1 } from '../core/journal';

export type Entries = Record<number, JournalEntryV1 | undefined>;
export interface Journal {
  entries: Entries; loaded: boolean;
  /** "Saving…", "Review saved", or what went wrong. */
  msg: string;
  edit: (id: number, patch: Partial<JournalEntryV1>) => void;
  /** Live sync: takes a review that changed on another device; false when the path is not one of these. */
  applyRemote: (path: string, data: JournalEntryV1 | null) => boolean;
}

export function useJournal(store: Store, prefix: string): Journal {
  const [entries, setEntries] = useState<Entries>({});
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState('');
  const now = useRef<Entries>({}), ready = useRef(false);        // the newest, also between two redraws
  const pending = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const put = useCallback((e: Entries) => { now.current = e; setEntries(e); }, []);
  const flushOne = useCallback(async (id: number) => {
    const t = pending.current[id], e = now.current[id]; if (t == null || !e) return;
    clearTimeout(t); delete pending.current[id];
    // "Review saved" only when you stop typing: between two letters it would only flicker
    await saveDoc(store, JOURNAL_ENTRY, prefix + id, e).then(() => { setTimeout(() => { if (!Object.keys(pending.current).length) setMsg('Review saved'); }, 300); }).catch(() => setMsg('Could not save the review'));
  }, [store, prefix]);
  useEffect(() => {
    let live = true; ready.current = false; setLoaded(false); put({});
    (async () => {
      const out: Entries = {};
      for (const p of await store.list(prefix)) { const d = (await loadDoc(store, JOURNAL_ENTRY, p)).data; if (d.tradeId) out[d.tradeId] = d; }
      if (live) put(out);
    })().catch(() => undefined).finally(() => { if (live) { ready.current = true; setLoaded(true); } });
    const flushAll = () => Promise.all(Object.keys(pending.current).map(id => flushOne(+id)));
    if (store instanceof SyncStore) store.before.add(flushAll);
    const hide = () => { if (document.visibilityState === 'hidden') { void flushAll(); if (store instanceof SyncStore) void store.flush(); } };
    document.addEventListener('visibilitychange', hide); window.addEventListener('pagehide', flushAll);
    return () => { live = false; void flushAll(); if (store instanceof SyncStore) store.before.delete(flushAll); document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', flushAll); };
  }, [store, prefix, flushOne, put]);
  const edit = useCallback((id: number, patch: Partial<JournalEntryV1>) => {
    if (!ready.current) { setMsg('Your reviews are still loading. Try again in a moment.'); return; }     // never over a review that was not read yet
    put({ ...now.current, [id]: { ...(now.current[id] ?? JOURNAL_ENTRY.defaults()), ...patch, tradeId: id } });
    pending.current[id] ??= setTimeout(() => void flushOne(id), 400); setMsg('Saving…');
  }, [put, flushOne]);
  const applyRemote = useCallback((path: string, data: JournalEntryV1 | null) => {
    if (!path.startsWith(prefix)) return false;
    const id = Number(path.slice(prefix.length)); if (!Number.isFinite(id) || pending.current[id]) return true;       // a change this device is still saving wins
    put({ ...now.current, [id]: data ? { ...JOURNAL_ENTRY.defaults(), ...data } : undefined }); return true;
  }, [prefix, put]);
  return useMemo(() => ({ entries, loaded, msg, edit, applyRemote }), [entries, loaded, msg, edit, applyRemote]);
}
