// The line above the chart of a file (0.59.0): that these are candles of the past, which years there are, and the way to the other sets and back.
import type { PastHub } from '../../core/past/PastHub';
import { PLANS, plansOf, type PlanId } from '../../core/past/plan';
import { spanText } from '../../core/past/sets';
import { pastName } from './usePastMarket';

export function PastStrip({ hub, plan, replay, onOpen, onData, onBack, back }: { hub: PastHub; plan: PlanId; /** a replay stands there */ replay: { waits: boolean } | null; onOpen: (p: PlanId) => void; onData: () => void; onBack: () => void; back: string }) {
  const now = hub.now, ways = [...new Set(hub.entries.map(e => e.set.id))].flatMap(m => plansOf(m).map(p => p.id));
  return (<div className="mp-strip past" role="region" aria-label="Backtest">
    <span className="mp-tag">BACKTEST</span><b>{pastName(plan)}</b>
    {replay?.waits ? <span role="status">The next months are coming…</span> : now && <span className="muted">{spanText(now.entry.set)}</span>}
    {hub.stale && <button type="button" className="btn small primary" onClick={() => onOpen(plan)}>New data: open again</button>}<span className="spacer" />
    {ways.length > 1 && <span className="rh-favs" role="group" aria-label="Markets of the past">{ways.map(p => <button key={p} type="button" className={'chip-btn' + (p === plan ? ' on' : '')} aria-pressed={p === plan} title={PLANS[p].hours} onClick={() => { if (p !== plan) onOpen(p); }}>{pastName(p)}</button>)}</span>}
    <button type="button" className="btn small" onClick={onData}>All data</button><button type="button" className="btn small" onClick={onBack} title={`Back to ${back}`}>Back<span className="ps-w"> to {back}</span></button></div>);
}
