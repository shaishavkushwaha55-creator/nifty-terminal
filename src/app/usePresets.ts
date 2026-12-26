// Drawing templates: loaded once, saved to Google Drive on every change (drawings/presets). Starter templates are added the first time.
import { useCallback, useEffect, useState } from 'react';
import { STARTER_PRESETS, presetsPath, type Preset } from '../chart/drawings';
import type { Store } from '../core/storage/Store';
import { loadDoc, saveDoc } from '../core/storage/docs';
import { SyncStore } from '../core/storage/SyncStore';
import { DRAWING_PRESETS } from '../core/storage/schemas';

export function usePresets(store: Store) {
  const [presets, setPresets] = useState<Preset[]>([]), [ready, setReady] = useState(false);      // ready: the user's own list is here; before that nothing may be added to it (0.48.1)
  useEffect(() => {
    let live = true;
    (async () => {
      const first = (await loadDoc(store, DRAWING_PRESETS, presetsPath)).data, early = store instanceof SyncStore ? store.early : null;
      if (early) { if (live && first.seeded) setPresets(first.presets); await early; if (!live) return; }      // the first screen comes from this device (0.66.0): whether he has templates of his own, only Google knows
      const d = early ? (await loadDoc(store, DRAWING_PRESETS, presetsPath)).data : first;
      if (!d.seeded) { const l = [...STARTER_PRESETS, ...d.presets]; await saveDoc(store, DRAWING_PRESETS, presetsPath, { presets: l, seeded: true }); if (live) setPresets(l); }
      else if (live) setPresets(d.presets);
      if (live) setReady(true);
    })().catch(() => undefined);
    return () => { live = false; };
  }, [store]);
  const save = useCallback((next: Preset[]) => {
    setPresets(next);
    void saveDoc(store, DRAWING_PRESETS, presetsPath, { presets: next, seeded: true }).catch(() => undefined);
  }, [store]);
  /** Live sync: templates changed on another device. */
  const applyRemote = useCallback((list: Preset[]) => setPresets(list), []);
  return { presets, save, applyRemote, ready };
}
