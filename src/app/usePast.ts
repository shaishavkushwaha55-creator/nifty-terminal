// Finished competitions in the journal (0.45.0): the list, the one that is chosen, its trades, and this player's reviews of them.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { askArena } from '../core/arena/ArenaFeed';
import type { PastItem } from '../core/arena/keeper';
import { pastKey, pastTrades, type PastRecord } from '../core/arena/past';
import { journalPrefix, plannedStops } from '../core/journal';
import { MARKETS } from '../core/markets';
import { drawingsPrefix } from '../chart/drawings';
import type { Gateway } from '../core/storage/Gateway';
import type { Store } from '../core/storage/Store';
import type { ClosedTrade } from '../core/data/SimSource';
import { dayYear } from './format';
import type { PastChoice } from './JournalView';
import { useJournal } from './useJournal';

interface Loaded { rec: PastRecord; wk: string; trades: ClosedTrade[]; stops: Record<number, number> }
/** open: the journal is on the screen. running: the competition that is loaded as the market now; its journal is the first book. */
export function usePast(gate: Gateway | null, store: Store, uid: string, open: boolean, running: string | null) {
  const [list, setList] = useState<PastItem[]>([]), [id, setId] = useState<string | null>(null), [got, setGot] = useState<Loaded | null>(null), [msg, setMsg] = useState('');
  useEffect(() => { if (!open || !gate) return; let on = true; askArena(gate, { past: true }).then(r => { if (on) setList(((r as unknown as { past?: PastItem[] }).past ?? []).filter(x => (x as { mine?: boolean }).mine)); }).catch(() => undefined); return () => { on = false; }; }, [gate, open]);
  useEffect(() => {
    if (!id || !gate) return; let on = true; setGot(null); setMsg('Loading its trades…');
    (async () => {
      const rec = (await askArena(gate, { open: id }) as unknown as { record: PastRecord | null }).record; if (!rec) throw new Error('This record could not be opened.');
      const wk = pastKey(rec, [...await store.list('journal/paper/'), ...await store.list(drawingsPrefix('').slice(0, -1))]), trades = pastTrades(rec, uid), patches: Parameters<typeof plannedStops>[1] = [];
      for (const p of await store.list(drawingsPrefix(wk))) { const d = (await store.get(p))?.data as Parameters<typeof plannedStops>[1][number] | undefined; if (d?.patch) patches.push(d); }
      if (on) { setGot({ rec, wk, trades, stops: plannedStops(trades, patches) }); setMsg(''); }
    })().catch(e => { if (on) setMsg((e as Error).message || 'This record could not be opened.'); });
    return () => { on = false; };
  }, [id, gate, store, uid]);
  const J = useJournal(store, got ? journalPrefix(got.wk) : 'journal/none/'), item = list.find(x => x.id === id), def = MARKETS[got?.rec.market ?? item?.market ?? 'nifty'], pick = useCallback((x: string | null) => { setId(x); if (!x) setGot(null); }, []);
  const choice = useMemo((): PastChoice => ({ list: list.filter(x => x.id !== running).map(x => ({ id: x.id, label: `${x.name} · ${dayYear(x.ended)}${x.market ? ' · ' + MARKETS[x.market].name : ''}` })), id, msg, name: got?.rec.name ?? item?.name ?? '', when: got ? (dayYear(got.rec.created) === dayYear(got.rec.ended) ? dayYear(got.rec.ended) : `${dayYear(got.rec.created)} to ${dayYear(got.rec.ended)}`) : '', market: def.name, fx: def.money === '$', zone: def.zone, book: got ? { trades: got.trades, journal: J, stops: got.stops, no: t => t.id } : null }), [list, running, id, msg, got, item, def, J]);
  return { choice, pick, applyRemote: J.applyRemote };
}
