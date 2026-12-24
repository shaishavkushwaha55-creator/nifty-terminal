// The owner's real market for the screens (0.57.0). The hub (core/real/RealHub.ts) lives as long as he is signed in; this tells React when something is new, and starts it when he
// opens real NIFTY, or quietly when an alert waits there. From then on it goes on while he looks at SIM or a competition: alerts on real NIFTY ring there too.
import { useEffect, useMemo, useRef, useState } from 'react';
import { drawingsPrefix, foldersPath, type Drawing } from '../../chart/drawings';
import { canAlert } from '../../core/lineAlerts';
import { dateIn } from '../../core/broker/types';
import { BROKERS } from '../../core/broker/brokers';
import { keptBy, waits } from '../../core/real/kept';
import { INDEX_DAY, tradesOn } from '../../core/real/market';
import type { RealHub } from '../../core/real/RealHub';
import { PAPER_DOC, paperBusy, paperPath } from '../../core/real/RealPaper';
import type { Store } from '../../core/storage/Store';
import { loadDoc } from '../../core/storage/docs';
import { DRAWING } from '../../core/storage/schemas';

/** What the search and the settings call real NIFTY, where its drawings lie, and what the Journal calls the paper account on its prices (0.58.0). */
export const REAL_NIFTY = 'NSE:NIFTY', REAL_WK = 'real-nifty', REAL_PAPER = 'Paper, real NIFTY';
/** Quietly after MAARG has opened, so that it does not stand in the way of anything. */
const PEEK_MS = 3_000;
/** bells: alerts are switched on. */
export function useRealMarket(hub: RealHub | null, store: Store, here: boolean, bells: boolean) {
  const [n, setN] = useState(0), [k, setK] = useState(0), [slow, setSlow] = useState(0), [waiting, setWaiting] = useState(false), seen = useRef(here); seen.current = here;
  useEffect(() => { if (!hub) return; hub.attach(store); hub.onChange = () => setN(x => x + 1); setN(x => x + 1); return () => { hub.onChange = () => undefined; }; }, [hub, store]);
  useEffect(() => { if (hub && here && (hub.phase === 'off' || hub.phase === 'idle' || hub.phase === 'stop')) void hub.start(); }, [hub, here]);
  useEffect(() => { if (!hub) return; let on = true; const t = setTimeout(() => { void hub.peek(); void (async () => { const l: Drawing[] = []; for (const p of await store.list(drawingsPrefix(REAL_WK))) if (p !== foldersPath(REAL_WK)) l.push((await loadDoc(store, DRAWING, p)).data); if (on) setWaiting(waits(l, Date.now(), canAlert)); const d = (await loadDoc(store, PAPER_DOC, paperPath)).data; if (on && paperBusy(d)) { hub.held = true; setN(x => x + 1); } })().catch(() => undefined); }, PEEK_MS); return () => { on = false; clearTimeout(t); }; }, [hub, store]);
  useEffect(() => { if (!hub) return; const f = () => { if (document.visibilityState === 'visible') hub.back(); }; window.addEventListener('focus', f); document.addEventListener('visibilitychange', f); return () => { window.removeEventListener('focus', f); document.removeEventListener('visibilitychange', f); }; }, [hub]);
  const phase = hub?.phase, can = !!hub?.can, held = !!hub?.held; useEffect(() => { if (hub && ((waiting && bells) || held) && phase === 'idle' && can) void hub.start(); }, [hub, waiting, held, bells, phase, can]);
  const all = hub?.src ?? null, kept = useMemo(() => (all ? keptBy(all.rk) : null), [all]);
  // on its own screen every change is drawn; behind another market one a second is enough for the alerts
  useEffect(() => { if (!all) return; let last = 0; return all.subscribe(() => { const t = Date.now(); if (t - last >= 1000) { last = t; setSlow(x => x + 1); } if (seen.current) setK(x => x + 1); }); }, [all]);
  // alerts wait on real NIFTY, and nobody has logged in today: he is told once, on a trading day before the close
  const login = hub && waiting && bells && phase === 'idle' && !can ? hub.brokers.find(b => b.at && !b.locked && BROKERS[b.id as 'zerodha']?.daily) : undefined, t = Date.now(), day = dateIn(t), m = Math.floor((t + 330 * 60_000) % 86_400_000 / 60_000) - 555;
  const remind = login && tradesOn(day) && m > -60 && m < INDEX_DAY ? { name: BROKERS[login.id as 'zerodha'].name, day } : null;
  return { /** the market, wherever he is */ all, /** the market, while it is on the screen */ src: here ? all : null, /** changes with the hub, with every price on its screen, and once a second */ n, k, slow, /** how its drawings are saved */ kept, /** alerts wait there for a login */ remind };
}
