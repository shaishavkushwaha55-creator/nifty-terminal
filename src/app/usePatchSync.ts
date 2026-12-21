// Trades and patches share one truth, the paper position (0.13.0): a fill makes or links its patch, a close marks it.
// Moved out of App.tsx (0.27.0) so the live market and a Bar Replay use the same rule, each on its own account and drawings.
import { useEffect, useRef } from 'react';
import type { SimSource } from '../core/data/SimSource';
import { DEFAULT_STYLE, newId, type DrawingSet } from '../chart/drawings';
import type { TF } from '../chart/Chart';
import { syncTradePatches, tpForRupeeRR, type OpenOption, type PatchContract, type PatchItem, type RiskPrefs } from '../core/patch';

/** on: this device may make patches here (it runs the market, and the drawings are loaded, so nothing is made twice).
 *  key: changes whenever the account may have changed. */
export function usePatchSync(src: SimSource, ds: DrawingSet, on: boolean, key: string | number, risk: RiskPrefs, tf: TF) {
  const seen = useRef<{ src: SimSource | null; ver: number }>({ src: null, ver: -1 });
  useEffect(() => {
    if (!on) return;
    const ver = src.mk.A.ver as number; if (seen.current.src === src && ver === seen.current.ver) return; seen.current = { src, ver };
    const opens: OpenOption[] = src.positionsDetailed().map(x => ({ key: x.key, type: x.type, K: x.K, exp: x.exp, qty: x.qty, g0: x.g0, spotIn: x.spotIn, niftyExits: x.niftyExits }));
    const items: PatchItem[] = ds.list().filter(d => d.patch).map(d => ({ id: d.id, kind: d.kind, patch: d.patch, pts: d.pts }));
    const m = src.patchMarket();
    const solve = (side: 'long' | 'short', p: { g: number; p: number }[], c: PatchContract) =>
      tpForRupeeRR({ side, g0: p[0].g, g1: p[1].g, en: p[0].p, tp: p[1].p, sl: p[2].p }, { pid: '', contract: c, lots: null, inTrade: true }, m, risk);
    for (const a of syncTradePatches(items, opens, risk.rr, m.day, solve)) {
      if (a.op === 'update') ds.update(a.id, a.pts ? { patch: a.patch, pts: a.pts } : { patch: a.patch }, false);
      else { const now = new Date().toISOString();
        ds.add({ id: newId(), kind: a.side, pts: a.pts, style: { ...DEFAULT_STYLE }, patch: a.patch, folder: null, hidden: false, locked: false, tfs: null, tf0: tf, created: now, updated: now }, false); }
    }
  }, [key, on, src, ds]); // eslint-disable-line react-hooks/exhaustive-deps
}
