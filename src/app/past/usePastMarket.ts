// BACKTEST for the screens (0.59.0): the hub (core/past/PastHub.ts) lives as long as somebody is signed in; this tells React when something is new, opens what was open last, and gives
// what drawings, replays and the chart need.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SimSource } from '../../core/data/SimSource';
import type { PastHub } from '../../core/past/PastHub';
import { PLANS, type PlanId } from '../../core/past/plan';
import type { PastSource } from '../../core/past/source';
import type { Kept } from '../../core/real/kept';
import type { Far } from '../useReplay';

/** Where drawings, replays and reviews of a market of files lie. */
export const PAST_WK = 'past-', pastWk = (p: PlanId) => PAST_WK + p;
/** "NIFTY 50", "NAS100", "NAS100, US session": in the Journal and in lists. */
export const pastName = (p: PlanId) => (p === 'nifty' ? 'NIFTY 50' : p === 'nas100' ? 'NAS100' : 'NAS100, US session');
export interface PastMarketCtl {
  /** the market, while BACKTEST is on the screen */ src: PastSource | null; plan: PlanId; wk: string; kept: Kept | null; far: Far | null; make: ((s: SimSource, capital: number) => ReturnType<PastHub['replayOf']>) | undefined;
  /** changes with the hub, and with every month that comes */ n: number; k: number; /** opens a set, at a moment or at its end */ open: (p: PlanId, at?: number | null) => Promise<void>;
  /** A place on the chart: its months are brought first, then it is shown. */ show: (iso: string, time: string, then: () => void) => void;
}
/** last: what was open the last time. */
export function usePastMarket(hub: PastHub, here: boolean, last: PlanId | null, onOpen: (p: PlanId) => void): PastMarketCtl {
  const [n, setN] = useState(0), [k, setK] = useState(0), tried = useRef(false), opened = useRef(onOpen); opened.current = onOpen;
  useEffect(() => { hub.onChange = () => setN(x => x + 1); return () => { hub.onChange = () => undefined; }; }, [hub]);
  const open = useCallback((p: PlanId, at?: number | null) => { opened.current(p); tried.current = true; return hub.open(p, at); }, [hub]);
  // the first time: what this device knows is there at once, the server's answer a moment later
  useEffect(() => { if (here && hub.phase === 'off') void hub.look(); }, [hub, here]);
  const known = !!last && hub.entries.some(e => e.set.id === PLANS[last].market); useEffect(() => { if (here && last && known && !tried.current && (hub.phase === 'idle' || hub.phase === 'off')) { tried.current = true; void hub.open(last); } }, [hub, here, last, known, hub.phase]);
  const src = here ? hub.src : null, all = hub.src, plan = hub.now?.plan ?? last ?? 'nifty'; useEffect(() => all?.subscribe(() => setK(x => x + 1)), [all]);
  const kept = all?.pm.kept ?? null, far = useMemo<Far | null>(() => { if (!all) return null; const mk = all.pm, d = mk.days0 - 1; return { has: g => hub.has(g), aim: (g, hold) => hub.aim(g, hold), first: mk.lenOf(0) - 1, last: d * mk.DAY + mk.lenOf(d) - 1 }; }, [all, hub]), make = useMemo(() => (all ? (s: SimSource, capital: number) => hub.replayOf(s, capital) : undefined), [all, hub]);
  const show = useCallback((iso: string, time: string, then: () => void) => { const mk = hub.src?.pm; if (!mk) return; void hub.aim(Math.min(mk.minuteAt(iso, time), mk.days0 * mk.DAY - 1), hub.where()).then(r => { if (r === 'ok') then(); }); }, [hub]);
  return { src, plan, wk: pastWk(plan), kept, far, make, n, k, open, show };
}
