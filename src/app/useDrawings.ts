// Loads this market's drawings from the store and saves every change (one row per drawing): on this device within 0.4 s, also in the
// middle of a long drag, and in Google Drive right after (0.33.0; before, 0.7 s after the last movement).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DrawingSet, drawingPath, drawingsPrefix, foldersPath, type Drawing, type Folder } from '../chart/drawings';
import type { Store } from '../core/storage/Store';
import { SyncStore } from '../core/storage/SyncStore';
import { loadDoc, saveDoc } from '../core/storage/docs';
import { DRAWING, DRAWING_FOLDERS } from '../core/storage/schemas';
import type { Kept } from '../core/real/kept';

/** kept: how a drawing is saved, when that is not as the chart has it (core/real/kept.ts, 0.57.0). null: the calendar for it is not there yet, so nothing is read. */
export function useDrawings(store: Store, wk: string, kept?: Kept | null) {
  const ds = useMemo(() => new DrawingSet(), [wk]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = useRef(kept), can = kept !== null;
  const [version, setVersion] = useState(0);
  const [ready, setReady] = useState(false);
  const pending = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  useEffect(() => {      // another calendar (a new day, another broker): what is on the chart goes over to it
    const was = now.current; now.current = kept; if (!kept || !was || was === kept) return; const l = Object.values(ds.items); if (!l.length) return; ds.load(l.map(d => kept.in(was.out(d))), ds.folderList()); setVersion(v => v + 1);
  }, [kept, ds]);
  useEffect(() => {
    if (!can) return; let live = true; const into = (d: Drawing) => now.current?.in(d) ?? d;
    const timers: Record<string, ReturnType<typeof setTimeout>> = {};
    pending.current = timers;
    const save = async (id: string) => { const d = ds.items[id], k = now.current; if (d && k !== null) await saveDoc(store, DRAWING, drawingPath(wk, id), k ? k.out(d) : d).catch(() => undefined); };
    ds.onChange = (changed, removed, foldersChanged) => {
      setVersion(v => v + 1);
      for (const id of changed) timers[id] ??= setTimeout(() => { delete timers[id]; void save(id); }, 400);
      for (const id of removed) { clearTimeout(timers[id]); delete timers[id]; void store.remove(drawingPath(wk, id)).catch(() => undefined); }
      if (foldersChanged) void saveDoc(store, DRAWING_FOLDERS, foldersPath(wk), { folders: ds.folderList() }).catch(() => undefined);
    };
    (async () => {
      const paths = (await store.list(drawingsPrefix(wk))).filter(p => p !== foldersPath(wk));
      const items: Drawing[] = [];
      for (const p of paths) { const d = (await loadDoc(store, DRAWING, p)).data; if (d.id && d.pts.length) items.push(into(d)); }
      const f = (await loadDoc(store, DRAWING_FOLDERS, foldersPath(wk))).data.folders;
      if (live) { ds.load(items, f); setVersion(v => v + 1); setReady(true); }
    })().catch(() => { if (live) setReady(true); });
    const all = () => Promise.all(Object.keys(timers).map(id => { clearTimeout(timers[id]); delete timers[id]; return save(id); })), hide = () => { if (document.visibilityState === 'hidden') void all(); };
    if (store instanceof SyncStore) store.before.add(all);
    document.addEventListener('visibilitychange', hide); window.addEventListener('pagehide', all);                 // the page is left: what was just drawn is saved first
    return () => { live = false; void all(); if (store instanceof SyncStore) store.before.delete(all); document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', all); ds.onChange = () => undefined; };
  }, [ds, store, wk, can]);
  /** Live sync: a drawing (or the folders) changed on another device. A drawing this device is still saving wins. */
  const applyRemote = useCallback((id: string, d: Drawing | null) => {
    if (pending.current[id] || ds.held.includes(id) || now.current === null) return;
    if (d) { if (d.id && d.pts?.length) ds.putRemote(now.current?.in(d) ?? d); } else ds.dropRemote(id);
    setVersion(v => v + 1);
  }, [ds]);
  const applyFolders = useCallback((list: Folder[]) => { ds.foldersRemote(list); setVersion(v => v + 1); }, [ds]);
  return { ds, version, ready, applyRemote, applyFolders };
}
