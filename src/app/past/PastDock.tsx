// The panel beside the chart of a file while no replay is open (0.59.0): where to begin, and the backtests that were made before.
import { useEffect, useMemo, useState } from 'react';
import type { DrawingSet } from '../../chart/drawings';
import type { TF } from '../../chart/Chart';
import { amount } from '../../core/money';
import type { ReplayDoc } from '../../core/storage/schemas';
import { DataWindow } from '../DataWindow';
import { NumBox } from '../inputs';
import { ObjectTree } from '../ObjectTree';
import type { ReplayCtl } from '../useReplay';

/** On a phone this panel stands under the chart: what was started here is shown there. */
const toChart = () => { if (window.innerWidth <= 900) setTimeout(() => { const c = document.querySelector('.chart-card'), top = c?.getBoundingClientRect().top ?? 0; if (c && (top < 0 || top > window.innerHeight / 2)) window.scrollTo({ top: Math.max(0, window.scrollY + top - 8), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, 120); };
const KEY = 'maarg-past-tab', day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
/** What a saved replay has made so far, after charges. */
export const madeBy = (d: ReplayDoc, charges: boolean) => ((d.paper as { closed?: { gross: number; charges: number | null }[] } | null)?.closed ?? []).reduce((a, t) => a + t.gross - (charges ? t.charges ?? 0 : 0), 0);
interface Props { rp: ReplayCtl; name: string; options: boolean; ds: DrawingSet; dsVersion: number; sel: string[]; onSel: (ids: string[]) => void; tf: TF; capital: number; onCapital: (v: number) => void; charges: boolean; onJournal: () => void; openTab: { tab: 'objects' | 'trade'; n: number } | null }
export function PastDock({ rp, name, options, ds, dsVersion, sel, onSel, tf, capital, onCapital, charges, onJournal, openTab }: Props) {
  const [tab, setT] = useState<'test' | 'objects'>(() => { try { return sessionStorage.getItem(KEY) === 'objects' ? 'objects' : 'test'; } catch { return 'test'; } }), set = (t: 'test' | 'objects') => { setT(t); try { sessionStorage.setItem(KEY, t); } catch { /* not remembered */ } }, [data, setData] = useState(false), n = openTab?.n;
  useEffect(() => { if (openTab) set(openTab.tab === 'objects' ? 'objects' : 'test'); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [date, setDate] = useState(''), [time, setTime] = useState(''), at = time || rp.range.open, ok = date >= rp.range.first && date <= rp.range.last && /^\d\d:\d\d$/.test(at), list = useMemo(() => rp.list.filter(d => d.trades > 0 || d.drawings.length > 0 || d === rp.saved), [rp.list, rp.saved]), [gone, setGone] = useState<string | null>(null);
  return (<aside className="dock" aria-label="Side panel"><div className="seg full" role="tablist" aria-label="Panels"><button role="tab" aria-selected={tab === 'test'} className={tab === 'test' ? 'on' : ''} onClick={() => set('test')}>Backtest</button><button role="tab" aria-selected={tab === 'objects'} className={tab === 'objects' ? 'on' : ''} onClick={() => set('objects')}>Objects</button></div>
    {tab === 'objects' && <><div className="seg full sub" role="tablist" aria-label="Objects or numbers"><button role="tab" aria-selected={!data} className={data ? '' : 'on'} onClick={() => setData(false)}>Object tree</button><button role="tab" aria-selected={data} className={data ? 'on' : ''} onClick={() => setData(true)}>Data window</button></div>{data ? <DataWindow /> : <ObjectTree ds={ds} version={dsVersion} selected={sel} onSelect={onSel} currentTf={tf} />}</>}
    {tab === 'test' && <><section className="card" aria-label="Start a backtest"><div className="head"><h2>Start a backtest</h2></div><p className="note tight">Choose a moment. What came after it is hidden; you let it come candle by candle and trade it.</p>
      <div className="pd-go"><form className="pd-date" onSubmit={e => { e.preventDefault(); if (ok) { rp.goTo(date, at); toChart(); } }}><input type="date" aria-label="Date" min={rp.range.first} max={rp.range.last} value={date} onChange={e => setDate(e.target.value)} /><input type="time" aria-label="Time" value={at} onChange={e => setTime(e.target.value)} /><button type="submit" className="btn primary" disabled={!ok}>Start</button></form>
        <button type="button" className="btn" onClick={() => { rp.random(); toChart(); }} title="A day you do not know, for an honest test">Random day</button><button type="button" className="btn" onClick={() => { rp.pickAgain(); toChart(); }}>Choose a candle on the chart</button></div>
      <label className="field">Practice money of a new backtest, ₹<NumBox value={capital} min={10_000} max={1_000_000_000} step={10_000} when="done" onValue={onCapital} /></label>
      {rp.note && <p className={'note' + (rp.note.good ? '' : ' err')} role="status">{rp.note.text}</p>}
      <p className="note">{options ? 'Option prices are worked out from how much NIFTY moved until that moment, with the expiries of that time. ' : ''}Charges{options ? ' and lot size' : ''} are those of today.</p></section>
      <section className="card" aria-label="Your backtests"><div className="head"><h2>Your backtests on {name}</h2>{list.length > 0 && <button type="button" className="link-btn" onClick={onJournal}>Journal</button>}</div>
        {!list.length ? <p className="note">Every backtest is kept with its trades and drawings, on all your devices. You go on with it from here, and the Journal has all its trades.</p>
          : <ul className="pd-list">{list.map(d => { const m = madeBy(d, charges); return <li key={d.id}><button type="button" onClick={() => { rp.openSaved(d.id); toChart(); }} title="Go on with it"><b>{d.label}</b><small>{d.trades ? `${d.trades} trade${d.trades === 1 ? '' : 's'}` : 'No trade yet'}, used on {day(d.updated)}</small></button><span className={'mono ' + (m > 0 ? 'up' : m < 0 ? 'dn' : '')}>{d.trades ? amount(m, { plus: true }) : ''}</span>
            {gone === d.id ? <button type="button" className="btn small danger" onClick={() => { rp.remove(d.id); setGone(null); }} onBlur={() => setGone(null)} autoFocus>Delete</button> : <button type="button" className="icon-btn" onClick={() => setGone(d.id)} aria-label={`Delete the backtest of ${d.label}`} title="Delete it with its trades">×</button>}</li>; })}</ul>}</section></>}
  </aside>);
}
