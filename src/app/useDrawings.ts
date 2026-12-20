// Loads this market's drawings from the store and saves every change (one row per drawing, 0.7 s after the change).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DrawingSet, drawingPath, drawingsPrefix, foldersPath, type Drawing, type Folder } from '../chart/drawings';
import type { Store } from '../core/storage/Store';
import { loadDoc, saveDoc } from '../core/storage/docs';
import { DRAWING, DRAWING_FOLDERS } from '../core/storage/schemas';

export function useDrawings(store: Store, wk: string) {
  const ds = useMemo(() => new DrawingSet(), [wk]); // eslint-disable-line react-hooks/exhaustive-deps
  const [version, setVersion] = useState(0);
  const [ready, setReady] = useState(false);
  const pending = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  useEffect(() => {
    let live = true;
    const timers: Record<string, ReturnType<typeof setTimeout>> = {};
    pending.current = timers;
    const save = (id: string) => {
      const d = ds.items[id];
      if (d) void saveDoc(store, DRAWING, drawingPath(wk, id), d).catch(() => undefined);
    };
    ds.onChange = (changed, removed, foldersChanged) => {
      setVersion(v => v + 1);
      for (const id of changed) { clearTimeout(timers[id]); timers[id] = setTimeout(() => { delete timers[id]; save(id); }, 700); }
      for (const id of removed) { clearTimeout(timers[id]); delete timers[id]; void store.remove(drawingPath(wk, id)).catch(() => undefined); }
      if (foldersChanged) void saveDoc(store, DRAWING_FOLDERS, foldersPath(wk), { folders: ds.folderList() }).catch(() => undefined);
    };
    (async () => {
      const paths = (await store.list(drawingsPrefix(wk))).filter(p => p !== foldersPath(wk));
      const items: Drawing[] = [];
      for (const p of paths) { const d = (await loadDoc(store, DRAWING, p)).data; if (d.id && d.pts.length) items.push(d); }
      const f = (await loadDoc(store, DRAWING_FOLDERS, foldersPath(wk))).data.folders;
      if (live) { ds.load(items, f); setVersion(v => v + 1); setReady(true); }
    })().catch(() => { if (live) setReady(true); });
    return () => { live = false; for (const id in timers) { clearTimeout(timers[id]); save(id); } ds.onChange = () => undefined; };
  }, [ds, store, wk]);
  /** Live sync: a drawing (or the folders) changed on another device. A drawing this device is still saving wins. */
  const applyRemote = useCallback((id: string, d: Drawing | null) => {
    if (pending.current[id]) return;
    if (d) { if (d.id && d.pts?.length) ds.putRemote(d); } else ds.dropRemote(id);
    setVersion(v => v + 1);
  }, [ds]);
  const applyFolders = useCallback((list: Folder[]) => { ds.foldersRemote(list); setVersion(v => v + 1); }, [ds]);
  return { ds, version, ready, applyRemote, applyFolders };
}
