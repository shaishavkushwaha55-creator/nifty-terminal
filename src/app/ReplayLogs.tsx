// The three logs of Bar Replay (0.64.0): the window that comes with the Replay button, and the same list in the panel of BACKTEST. A log saves itself; here he goes on with one, gives it a
// name, takes it away, or begins a new one. When all three are in use, a new replay asks which one makes room; what was in that one is under Older replays.
import { useState } from 'react';
import { amount } from '../core/money';
import { NAME_MAX, holds, logName, type LogNo } from '../core/replayLogs';
import type { ReplayDoc } from '../core/storage/schemas';
import type { ReplayCtl } from './useReplay';
import { useDialog } from './inputs';

/** What a saved replay has made so far, after charges. */
export const madeBy = (d: ReplayDoc, charges: boolean) => ((d.paper as { closed?: { gross: number; charges: number | null }[] } | null)?.closed ?? []).reduce((a, t) => a + t.gross - (charges ? t.charges ?? 0 : 0), 0);
const many = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** Besides its closed trades: "a position open, 2 drawings". */
const also = (d: ReplayDoc, account: boolean) => [holds(d) ? 'a position open' : '', d.drawings.length ? many(d.drawings.length, 'drawing') : ''].filter(Boolean).join(', ') || (d.trades ? '' : account ? 'no trade yet' : 'no drawing yet');
/** "today 20:11", "yesterday", "14 Mar". */
export const usedOn = (iso: string, now = new Date()) => { const d = new Date(iso), day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), n = Math.round((day(now) - day(d)) / 864e5); return n === 0 ? `today ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : n === 1 ? 'yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) }); };
const PEN = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" /></svg>, BIN = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></svg>;

interface RowProps { r: ReplayCtl; d: ReplayDoc; no: 0 | LogNo; charges: boolean; account: boolean; /** what the button does; first: the one he used last */ act: 'go' | 'replace'; first?: boolean; onDone?: () => void }
function Row({ r, d, no, charges, account, act, first, onDone }: RowProps) {
  const [name, setName] = useState<string | null>(null), [sure, setSure] = useState(false), here = r.id === d.id, title = logName(no, d), m = madeBy(d, charges), save = () => { if (name != null) r.rename(d.id, name); setName(null); };
  return (<li className={'lg-row' + (here ? ' on' : '')} aria-label={title}>
    <span className="lg-no" aria-hidden="true">{no || '·'}</span>
    <div className="lg-what">
      {name != null ? <input className="lg-name" autoFocus aria-label={`Name of ${title}`} value={name} maxLength={NAME_MAX} placeholder={logName(no)} onFocus={e => e.currentTarget.select()} onChange={e => setName(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { e.stopPropagation(); setName(null); } }} />
        : <span className="lg-head"><b>{title}</b>{act === 'go' && <button type="button" className="lg-ic" onClick={() => setName(d.name ?? '')} aria-label={`Rename ${title}`} title="Give it a name">{PEN}</button>}{here && <span className="lg-here">open now</span>}</span>}
      <span className="lg-when mono">{d.label}</span>
      <small>{d.trades > 0 && <>{many(d.trades, 'trade')} <b className={'mono ' + (m > 0 ? 'up' : m < 0 ? 'down' : '')}>{amount(m, { plus: true })}</b>{also(d, account) && ', '}</>}{also(d, account)}<span className="lg-used"><span className="lg-c">, </span>used {usedOn(d.updated)}</span></small>
    </div>
    {sure ? <div className="lg-act lg-sure"><span>{d.trades ? `It goes with its ${many(d.trades, 'trade')}.` : 'It goes for good.'}</span><button type="button" className="btn small danger" autoFocus onClick={() => { r.remove(d.id); setSure(false); }}>Delete it</button><button type="button" className="btn small" onClick={() => setSure(false)}>Keep it</button></div>
      : <div className="lg-act">{act === 'go' && <button type="button" className="lg-ic" onClick={() => setSure(true)} aria-label={`Delete ${title}`} title="Delete it">{BIN}</button>}
        {act === 'replace' ? <button type="button" className="btn" onClick={() => r.replace(no as LogNo)} aria-label={`Begin the new replay in ${title}`}>Use this log</button>
          : <button type="button" className={'btn' + (first ? ' primary' : '')} data-first={first || undefined} onClick={() => { if (here) r.closeBox(); else r.openSaved(d.id); onDone?.(); }} aria-label={`${here ? 'Back to' : 'Continue'} ${title}`}>{here ? 'Back to it' : 'Continue'}</button>}</div>}
  </li>);
}

/** Log 1 to 3, and under them what has made room for newer ones. */
export function LogList({ r, charges, account = true, act = 'go', onDone }: Pick<RowProps, 'r' | 'charges' | 'onDone'> & { account?: boolean; act?: 'go' | 'replace' }) {
  const [more, setMore] = useState(false), last = r.logs.reduce<ReplayDoc | null>((a, d) => (d && (!a || d.updated > a.updated) ? d : a), null), row = { r, charges, account, act, onDone };
  return (<><ul className="lg-list">{r.logs.map((d, i) => (d ? <Row key={d.id} {...row} d={d} no={(i + 1) as LogNo} first={act === 'go' && d === last} /> : <li key={i} className="lg-row empty" aria-label={`Log ${i + 1}, empty`}><span className="lg-no" aria-hidden="true">{i + 1}</span><div className="lg-what"><span className="muted">Empty</span></div></li>))}</ul>
    {act === 'go' && r.older.length > 0 && <div className="lg-older"><button type="button" className="link-btn" aria-expanded={more} onClick={() => setMore(x => !x)}>{more ? 'Hide older replays' : `Older replays (${r.older.length})`}</button>
      {more && <ul className="lg-list">{r.older.map(d => <Row key={d.id} {...row} d={d} no={0} />)}</ul>}</div>}</>);
}

export function ReplayLogs({ r, name, charges, account }: { r: ReplayCtl; /** the market: "NIFTY SIM" */ name: string; charges: boolean; /** real NIFTY has no practice account in a replay */ account: boolean }) {
  const dlg = useDialog(r.closeBox), full = r.box === 'full', any = r.logs.some(Boolean);
  return (<div className="overlay" onClick={r.closeBox}>
    <div className="dialog lg-dialog" role="dialog" aria-modal="true" aria-label={full ? 'All three logs are in use' : 'Bar Replay'} tabIndex={-1} ref={el => { dlg.current = el; if (el && !el.dataset.set) { el.dataset.set = '1'; el.querySelector<HTMLElement>('[data-first]')?.focus(); } }} onClick={e => e.stopPropagation()}>
      <div className="dialog-head"><h2>{full ? 'All three logs are in use' : 'Bar Replay'}</h2><span className="muted lg-mk">{name}</span><button type="button" className="icon-btn" onClick={r.closeBox} aria-label="Close">×</button></div>
      <div className="lg-body">
        <p className="lg-say">{full ? 'Choose the log for the new replay. What is in it now stays under Older replays.' : any ? 'Go on where you left a replay, or start a new one.' : 'No replay is saved here yet.'}</p>
        <LogList r={r} charges={charges} account={account} act={full ? 'replace' : 'go'} />
      </div>
      <div className="lg-foot">{full ? <button type="button" className="btn" onClick={r.closeBox}>Cancel</button> : <><span className="muted">A replay saves itself as you go, on all your devices.</span><button type="button" className={'btn' + (any ? '' : ' primary')} data-first={any ? undefined : true} onClick={r.startNew}>Start new</button></>}</div>
    </div></div>);
}
