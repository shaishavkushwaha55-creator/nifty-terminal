// Which trades of SIM and of the Bar Replays belong in the Journal (0.54.0): a list with a star for each. A star is saved at once; nothing has to be confirmed.
import { useMemo, useState } from 'react';
import { net, pickKey, rowOfSim, setupOf, type Row } from '../../core/book';
import { journalPrefix } from '../../core/journal';
import { replayJournalPrefix } from '../../core/replayJournal';
import { inOrder } from '../../core/bookStats';
import type { Notes } from '../useJournal';
import { useDialog } from '../inputs';
import { sgn } from '../format';
import { plus, tone } from './Graphs';
import { when } from './Parts';
import { sizeWord } from './Trades';
import type { SimBook, Source } from './useBooks';

const MOST = 80;
export function PickTrades({ sources, sim, notes, charges, onClose }: { sources: Source[]; sim: SimBook; notes: Notes; charges: boolean; onClose: () => void }) {
  const dlg = useDialog(onClose), [show, setShow] = useState<'all' | 'won' | 'lost' | 'out'>('all'), [most, setMost] = useState<Record<string, number>>({});
  const parts = useMemo(() => sources.map(s => { const pre = s.src === 'paper' ? journalPrefix(s.wk) : replayJournalPrefix(s.wk), by = new Map(s.trades.map(t => [t.id, t])); return { s, id: s.wk + s.src, by, rows: inOrder(s.trades.map(t => rowOfSim(t, { book: 'sim', key: pickKey(s.src, t.id), note: pre + t.id, from: s.name, market: s.market, e: notes.all[pre + t.id], stop: s.stops[t.id], exp: s.exp, no: s.no?.[t.id] }))).reverse() }; }), [sources, notes.all]);
  const total = parts.reduce((a, p) => a + p.rows.length, 0), inn = parts.reduce((a, p) => a + p.rows.filter(x => sim.has(p.s.wk, x.key)).length, 0), fits = (x: Row, wk: string) => (show === 'all' ? true : show === 'won' ? net(x, charges) > 0 : show === 'lost' ? net(x, charges) <= 0 : !sim.has(wk, x.key));
  return (<div className="overlay" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}><div className="dialog jr-form jr-pick" role="dialog" aria-modal="true" aria-label="Choose trades for the Journal" tabIndex={-1} ref={dlg}>
    <div className="dialog-head"><h2>Choose trades for the Journal</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close">×</button></div>
    <div className="jf-body">
      <div className="jp-top"><div className="seg small" role="group" aria-label="Show">{([['all', 'All'], ['out', 'Not in the Journal'], ['won', 'Won'], ['lost', 'Lost']] as const).map(([k, l]) => <button key={k} type="button" className={show === k ? 'on' : ''} aria-pressed={show === k} onClick={() => setShow(k)}>{l}</button>)}</div><p role="status"><b>{inn}</b> of {total} in the Journal</p></div>
      {!total && <p className="jr-empty">No closed trades yet. Trade in SIM or in a Bar Replay; every closed trade can be chosen here, or with ☆ in the side panel.</p>}
      {parts.map(p => { const l = p.rows.filter(x => fits(x, p.s.wk)), on = l.filter(x => sim.has(p.s.wk, x.key)).length, n = most[p.id] ?? MOST, trades = (r: Row[]) => r.flatMap(x => p.by.get(x.id) ?? []); return p.rows.length > 0 && <section key={p.id} aria-label={`${p.s.name}, ${p.s.src === 'paper' ? 'account' : 'Bar Replay'}`}>
        <header><h4>{p.s.src === 'paper' ? `${p.s.name}, your account` : `Bar Replay of ${p.s.name.replace(' SIM', '')}`}</h4>{l.length > 0 && <button type="button" className="link-btn" onClick={() => (on === l.length ? sim.set(p.s, trades(l), false) : sim.set(p.s, trades(l.filter(x => !sim.has(p.s.wk, x.key))), true))}>{on === l.length ? `Take ${l.length === 1 ? 'it' : `all ${l.length}`} out` : `Add ${l.length - on === 1 ? 'the one' : `all ${l.length - on}`} shown`}</button>}</header>
        {!l.length ? <p className="jr-note">None here.</p> : l.slice(0, n).map(x => { const has = sim.has(p.s.wk, x.key), v = net(x, charges), s = setupOf(x.e); return <button key={x.key} type="button" className={'jp-row' + (has ? ' on' : '')} role="checkbox" aria-checked={has} onClick={() => sim.set(p.s, trades([x]), !has)}><i aria-hidden="true">{has ? '★' : '☆'}</i><span><b>{x.name}</b><small>{when(x.at1)}, {x.dir > 0 ? 'long' : 'short'} {sizeWord(x)}{s ? `, ${s}` : ''}</small></span><span className={'num ' + tone(v)}>{plus(v)}{x.r != null && <small>{sgn(x.r)}R</small>}</span></button>; })}
        {l.length > n && <button type="button" className="btn small jr-more" onClick={() => setMost(m => ({ ...m, [p.id]: n + 200 }))}>Show more of {l.length}</button>}</section>; })}
    </div></div></div>);
}
