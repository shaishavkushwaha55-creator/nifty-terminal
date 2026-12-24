// Trades and patches share one truth, the paper position (0.13.0): a fill makes or links its patch, a close marks it.
// Moved out of App.tsx (0.27.0) so the live market and a Bar Replay use the same rule, each on its own account and drawings.
import { useEffect, useRef } from 'react';
import type { SimSource } from '../core/data/SimSource';
import { DEFAULT_STYLE, newId, type DrawingSet } from '../chart/drawings';
import type { TF } from '../chart/Chart';
import type { ExitAt } from '../core/exits';
import { again, heldOf, onItsWay } from './tradeLines';
import type { RealSource } from '../core/real/RealSource';
import { isOwn } from '../core/real/kept';
import { levelForPremium, syncTradePatches, tpForRupeeRR, type OpenOption, type PatchContract, type PatchItem, type RiskPrefs } from '../core/patch';

/** The global minute of an account's stamp ("22 Dec 10:35", in a replay "22 Dec '26 10:35"); now when it cannot be read. */
function minuteOf(src: SimSource, stamp: string): number {
  const x = /^(\d\d \w{3})(?: '\d\d)? (\d\d):(\d\d)$/.exec(stamp), now = src.mk.S.cursor as number, D = src.mk.DAY; if (!x) return now;
  const today = Math.floor(now / D), m = Number(x[2]) * 60 + Number(x[3]) - src.mk.OPEN;
  for (let d = today; d >= Math.max(0, today - 30); d--) if (src.mk.dlabel(d) === x[1]) return Math.min(now, d * D + Math.max(0, Math.min(D - 1, m)));
  return now;
}

/** on: this device may make patches here (it runs the market, and the drawings are loaded, so nothing is made twice).
 *  key: changes whenever the account may have changed. */
export function usePatchSync(src: SimSource, ds: DrawingSet, on: boolean, key: string | number, risk: RiskPrefs, tf: TF, /** a new trade's patch appears by itself (0.40.0) */ auto: boolean) {
  const seen = useRef<{ src: SimSource | null; ver: number; again: number; undone: number }>({ src: null, ver: -1, again: 0, undone: 0 });
  useEffect(() => {
    if (!on || ds.held.length) return;                                            // the player has a drawing in his hand: nothing moves under it (0.40.0)
    const ver = src.mk.A.ver as number; if (seen.current.src === src && ver === seen.current.ver && again.n === seen.current.again && ds.restored === seen.current.undone) return; seen.current = { src, ver, again: again.n, undone: ds.restored };      // also after an undo: what is live stands where its order is
    const m = src.patchMarket(), items: PatchItem[] = ds.every().filter(d => d.patch).map(d => ({ id: d.id, kind: d.kind, patch: isOwn(d.patch!.pos?.key) ? { ...d.patch!, pos: undefined, pending: false } : d.patch, pts: d.pts }));      // a patch on a position at his broker keeps its number, and nothing else happens to it here (0.58.0)
    // a target or stop on the premium: the patch shows the NIFTY level where the option is worth that (0.30.0), so its SL is the trade's SL
    const level = (x: ReturnType<SimSource['positionsDetailed']>[number], e: ExitAt | null) => (!e ? null : !e.prem ? e.v : x.K == null || x.exp == null || x.spotIn == null ? null : levelForPremium(m, { type: x.type as 'CE' | 'PE', K: x.K, exp: x.exp, side: x.qty > 0 ? 'buy' : 'sell' }, e.v, x.spotIn, x.g0 ?? m.now));
    const opens: OpenOption[] = src.positionsDetailed().map(x => ({ key: x.key, n: x.n, type: x.type, K: x.K, exp: x.exp, qty: x.qty, g0: x.g0, spotIn: x.spotIn, ...(({ tp, sl }) => ({ tp: onItsWay(x.key, 'tp') ? undefined : tp, sl: onItsWay(x.key, 'sl') ? undefined : sl, niftyExits: [tp, sl].filter((v): v is number => v != null) }))({ tp: level(x, x.tp), sl: level(x, x.sl) }) }));
    const solve = (side: 'long' | 'short', p: { g: number; p: number }[], c: PatchContract) =>
      tpForRupeeRR({ side, g0: p[0].g, g1: p[1].g, en: p[0].p, tp: p[1].p, sl: p[2].p }, { pid: '', contract: c, lots: null, inTrade: true }, m, risk);
    // a closed trade: when, and what it made (all its parts: they share the time and the NIFTY of the first entry)
    const ended = (pos: { key: string; n?: number }): { out: number; res: [number, number]; how?: 'tp' | 'sl' } | null => {
      const all = src.closedTrades().filter(c => c.inst && src.mk.ikey(c.inst) === pos.key && (!pos.n || !c.pn || c.pn === pos.n)), f = all[0]; if (!f) return null;
      const mine = pos.n && f.pn ? all : all.filter(c => c.openedAt === f.openedAt && c.spotIn === f.spotIn), r2 = (x: number) => Math.round(x * 100) / 100;
      return { ...(/stop/i.test(f.exitWhy) ? { how: 'sl' as const } : /target/i.test(f.exitWhy) ? { how: 'tp' as const } : {}), out: 'byTime' in src.mk && f.at1 != null ? Math.min(src.mk.S.cursor as number, src.mk.gAt(Math.floor(f.at1 / 60_000) * 60_000)) : minuteOf(src, f.closedAt),      /* days of a file began at other hours in other years (0.59.0) */ res: [r2(mine.reduce((n, c) => n + c.gross, 0)), r2(mine.reduce((n, c) => n + (c.charges ?? 0), 0))] };
    };
    for (const a of syncTradePatches(items, opens, risk.rr, m.day, solve, ended, auto, { stop: m.stop, len: m.dayLen, most: m.most })) {
      if (a.op === 'remove') ds.drop(a.id); else if (a.op === 'update') ds.update(a.id, a.pts ? { patch: a.patch, pts: a.pts } : { patch: a.patch }, false);
      else { const now = new Date().toISOString();
        const step = src.priceStep, grid = (p: number) => Math.round(Math.round(p / step) * step * 100) / 100;      // the sides stand where an order can stand
        ds.add({ id: newId(), kind: a.side, pts: a.pts.map((q, i) => (i ? { g: q.g, p: grid(q.p) } : q)), style: { ...DEFAULT_STYLE }, patch: a.patch, folder: null, hidden: false, locked: false, tfs: null, tf0: tf, created: now, updated: now }, false); }
    }
  }, [key, on, src, ds]); // eslint-disable-line react-hooks/exhaustive-deps
}
/** A patch that he put on a position at his broker is closed when that position is gone (0.58.0). What the trade made stands there when it began and ended today. key: changes when his
 *  positions were read again, or a drawing has changed. */
export function useOwnPatches(src: RealSource | null, ds: DrawingSet, key: string | number) {
  useEffect(() => {
    if (!src?.ownKnown || ds.held.length) return; const open = new Set(heldOf(src).map(x => x.key));
    for (const d of ds.every()) { const pos = d.patch?.pos; if (!pos || !isOwn(pos.key) || d.patch!.closed || open.has(pos.key)) continue; ds.update(d.id, { patch: { ...d.patch!, inTrade: false, closed: true, pos: { ...pos, ...src.ownEnd(pos) } } }, false); }
  }, [key, src, ds]); // eslint-disable-line react-hooks/exhaustive-deps
}
