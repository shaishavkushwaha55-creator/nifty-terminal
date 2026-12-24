// The backtests as a journal (0.59.0): every closed trade of every replay on market data from files. Each replay is a document of its own (useReplay.ts); here they become one list.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Store } from '../../core/storage/Store';
import { loadDoc } from '../../core/storage/docs';
import { REPLAY, replayPrefix, type ReplayDoc } from '../../core/storage/schemas';
import { PLANS, type PlanId } from '../../core/past/plan';
import { paperBook } from '../../core/real/RealPaper';
import { replayBook, replayJournalPrefix, type ReplayBook } from '../../core/replayJournal';
import { rowOfSim, type Expiries, type Row } from '../../core/book';
import type { JournalEntryV1 } from '../../core/journal';
import { PAST_WK, pastName, pastWk } from './usePastMarket';

export interface TestBook { /** one part for each market */ parts: { plan: PlanId; wk: string; name: string; trades: ReplayBook['trades']; stops: Record<number, number>; exp: Expiries; no: Record<number, number> }[]; loaded: boolean; msg: string; /** the replay of each market that was used last */ last: Partial<Record<PlanId, ReplayDoc>>; /** the replay a trade was made in */ replayOf: (wk: string, id: number) => { plan: PlanId; id: string } | null; applyRemote: (path: string, d: ReplayDoc | null) => boolean }
const planOf = (path: string): PlanId | null => { const p = path.split('/')[1]?.slice(PAST_WK.length); return p && p in PLANS ? p as PlanId : null; }, ROOT = 'replay/' + PAST_WK;
/** now: the market that is open in BACKTEST, whose replays useReplay.ts keeps. */
export function usePastBook(store: Store, on: boolean, now: { plan: PlanId; list: ReplayDoc[]; book: ReplayBook } | null): TestBook {
  const [docs, setDocs] = useState<Record<string, ReplayDoc>>({}), [loaded, setLoaded] = useState(false), [msg, setMsg] = useState('');
  useEffect(() => {
    if (!on) return; let live = true; (async () => { const out: Record<string, ReplayDoc> = {}; for (const p of await store.list(ROOT)) { const d = (await loadDoc(store, REPLAY, p)).data; if (d.id) out[p] = d; } if (live) { setDocs(o => ({ ...out, ...Object.fromEntries(Object.entries(o).filter(([p, d]) => !out[p] || d.updated > out[p].updated)) })); setLoaded(true); } })().catch(() => { if (live) setMsg('The backtests could not be read. Reload the page.'); });
    return () => { live = false; };
  }, [store, on]);
  // what is open here is newer than what was read
  const all = useMemo(() => { if (!now) return docs; const at = replayPrefix(pastWk(now.plan)); return { ...Object.fromEntries(Object.entries(docs).filter(([p]) => !p.startsWith(at))), ...Object.fromEntries(now.list.map(d => [at + d.id, d])) }; }, [docs, now?.plan, now?.list]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (now?.list.length) setDocs(all); }, [now?.list]); // eslint-disable-line react-hooks/exhaustive-deps
  const parts = useMemo(() => (Object.keys(PLANS) as PlanId[]).flatMap(plan => { const b = now?.plan === plan ? now.book : replayBook(Object.entries(all).filter(([p]) => planOf(p) === plan).map(([, d]) => d)); if (!b.trades.length) return []; const x = paperBook(b.trades, String); return [{ plan, wk: pastWk(plan), name: pastName(plan), trades: x.trades as ReplayBook['trades'], stops: b.stops, exp: x.exp, no: b.no }]; }), [all, now?.plan, now?.book]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = useMemo(() => { const out: TestBook['last'] = {}; for (const [p, d] of Object.entries(all)) { const plan = planOf(p); if (plan && (!out[plan] || d.updated > out[plan]!.updated)) out[plan] = d; } return out; }, [all]);
  const replayOf = useCallback((wk: string, id: number) => { const p = parts.find(x => x.wk === wk), t = p?.trades.find(x => x.id === id); return p && t ? { plan: p.plan, id: t.replay } : null; }, [parts]);
  const applyRemote = useCallback((path: string, d: ReplayDoc | null) => { if (!path.startsWith(ROOT)) return false; setDocs(o => { const { [path]: _, ...rest } = o; return d ? { ...rest, [path]: { ...REPLAY.defaults(), ...d } } : rest; }); return true; }, []);
  return useMemo(() => ({ parts, loaded, msg, last, replayOf, applyRemote }), [parts, loaded, msg, last, replayOf, applyRemote]);
}
/** … as rows. */
export const testRows = (b: TestBook, notes: Record<string, JournalEntryV1 | undefined>): Row[] => b.parts.flatMap(p => p.trades.map(t => { const note = replayJournalPrefix(p.wk) + t.id; return rowOfSim(t, { book: 'test', key: `${p.wk}:${t.id}`, note, from: p.name, market: PLANS[p.plan].market, e: notes[note], stop: p.stops[t.id], exp: p.exp }); }));
