// How large the market is and what stands in its books (0.42.0): the order book of a contract with 20 prices a side, what was traded today in ₹ crore,
// and the two numbers that set how much trades on an average day.
import { useEffect, useState } from 'react';
import type { SimSource } from '../core/data/SimSource';
import { TURNOVER, TURNOVER_MOST } from '../core/arena/rules';
import { doneBy } from '../core/arena/optionMarket';
import { f2 } from './format';

type Contract = { type: 'FUT' } | { type: 'CE' | 'PE'; strike: number; expiry: number };
/** Lots in the words of a chain: 940 · 12.4k · 3.2 L · 1.5 cr. */
export const lotsShort = (n: number) => { const f = (x: number, d: number) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString('en-IN'); return n >= 1e7 ? f(n / 1e7, 2) + ' cr' : n >= 1e5 ? f(n / 1e5, n < 1e6 ? 2 : 1) + ' L' : n >= 1e4 ? f(n / 1e3, 0) + 'k' : n >= 1000 ? f(n / 1e3, 1) + 'k' : String(n); };
const crore = (v: number) => '₹' + (v < 100 ? Math.round(v * 10) / 10 : Math.round(v)).toLocaleString('en-IN') + ' cr';

// ---------------------------------------------------------------- order book
const OPEN = 'maarg-book-20';
/** The lots that wait at each price. order: the market order in the ticket: the prices it would take are marked. mine: prices at which this player's orders wait. */
export function OrderBook({ src, contract, name, order, mine = [], rest = 'they fill as new orders come' }: { src: SimSource; contract: Contract; name: string; order: { side: number; lots: number } | null; mine?: number[]; /** what becomes of the lots that find nobody here */ rest?: string }) {
  const [all, setAll] = useState(() => { try { return localStorage.getItem(OPEN) !== '0'; } catch { return true; } }), key = contract.type === 'FUT' ? 'FUT' : `${contract.expiry}|${contract.strike}|${contract.type}`;
  useEffect(() => { src.shared?.look({ bk: key }); return () => src.shared?.look({ bk: null }); }, [src, key]);
  const [, turn] = useState(0); useEffect(() => { if (src.multi || src.mk.moves()) return; const t = setInterval(() => turn(src.bookBeat), 200); return () => clearInterval(t); }, [src]);      // the private market: between two steps of 3 seconds the sizes in its books go on moving (0.50.0); where options trade, the whole screen is told of every beat (0.51.0). Paused: the same number, and nothing is drawn
  const B = src.book20(contract); if (!B) return null;
  const fut = contract.type === 'FUT', px = (v: number) => (fut ? Math.round(v).toLocaleString('en-IN') : f2(v)), sum = (a: number[][]) => a.reduce((n, x) => n + x[1], 0), tb = sum(B.b), ta = sum(B.a), more = Math.max(B.b.length, B.a.length) > 5, n = all ? 20 : 5, rows = Math.min(n, Math.max(B.b.length, B.a.length)), max = Math.max(1, ...B.b.slice(0, n).map(x => x[1]), ...B.a.slice(0, n).map(x => x[1]));
  // what the order in the ticket would take
  let left = order && order.lots > 0 ? order.lots : 0, val = 0, take = 0; for (const [p, q] of order ? (order.side > 0 ? B.a : B.b) : []) { if (left <= 0) break; const f = Math.min(left, q); val += f * p; left -= f; take++; }
  const got = (order?.lots ?? 0) - left, cell = (x: number[] | undefined, s: 'b' | 'a', i: number) => {
    const hit = !!order && (s === 'a') === order.side > 0 && i < take, own = !!x && mine.includes(x[0]), P = <td key="p" className={'mono ' + (s === 'b' ? 'up' : 'dn') + (own ? ' own' : '') + (hit ? ' hit' : '')} title={own ? 'Your order waits here' : undefined}>{x ? px(x[0]) : ''}</td>, Q = <td key="q" className={'mono' + (hit ? ' hit' : '')}>{x && <i className={s === 'b' ? 'p' : 'l'} style={{ width: `${x[1] / max * 100}%` }} />}{x ? x[1].toLocaleString('en-IN') : ''}</td>;
    return s === 'b' ? [Q, P] : [P, Q];
  };
  return (<section className="card book" aria-label="Order book">
    <div className="head"><h2>Order book</h2><span className="muted small">{name}</span>{more && <button type="button" className="link-btn" aria-pressed={all} onClick={() => { setAll(!all); try { localStorage.setItem(OPEN, all ? '0' : '1'); } catch { /* not remembered */ } }}>{all ? 'Show 5' : 'Show 20'}</button>}</div>
    <table className="depth" aria-label={`Order book of ${name}, lots`}><thead><tr><th scope="col">Lots</th><th scope="col">Bid</th><th scope="col">Ask</th><th scope="col">Lots</th></tr></thead>
      <tbody>{Array.from({ length: rows }, (_, i) => <tr key={i}>{cell(B.b[i], 'b', i)}{cell(B.a[i], 'a', i)}</tr>)}</tbody></table>
    <div className="book-sum"><span className="mono">{tb.toLocaleString('en-IN')} lots</span><span className="book-bar" role="img" aria-label={`${tb} lots wait to buy, ${ta} to sell`}><i style={{ width: `${tb / Math.max(1, tb + ta) * 100}%` }} /></span><span className="mono">{ta.toLocaleString('en-IN')} lots</span></div>
    {order && got > 0 && <p className="note tight">{order.side > 0 ? 'Buying' : 'Selling'} {order.lots.toLocaleString('en-IN')} lot{order.lots === 1 ? '' : 's'} at market now: about <b className="mono">{f2(val / got)}</b> on average{take > 1 ? `, from ${take} prices` : ''}{left > 0 ? `. ${left.toLocaleString('en-IN')} more than stand here: ${rest}` : ''}.</p>}
  </section>);
}

// ---------------------------------------------------------------- traded today
/** ₹ crore traded today in the whole market, in futures and in options, with the lots. */
export function Turnover({ src }: { src: SimSource }) {
  const t = src.turnover(); if (!t) return null; const [fl, fc, ol, oc, wf, wo] = t, n = src.mk.now(), part = src.mk.isLive() ? (src.atClose ? 1 : Math.min(1, doneBy((src.mk.stepIn(src.mk.eng.step) || src.mk.DAY * 20) * 15))) : 1;
  const row = (name: string, lots: number | null, cr: number, want: number) => { const plan = want * part; return (<li key={name}><span>{name}</span><span className="tv-bar" role="img" aria-label={`${Math.round(cr)} crore of about ${Math.round(plan)} by now`}><i style={{ width: `${Math.min(100, cr / Math.max(1, want) * 100)}%` }} /><b style={{ left: `${Math.min(100, part * 100)}%` }} /></span><strong className="mono">{crore(cr)}</strong><small className="mono muted">{lots == null ? '' : `${lotsShort(lots)} lots`}</small></li>); };
  return (<section className="card" aria-label="Traded today"><div className="head"><h2>Traded today</h2><span className="muted small">{src.mk.dlabel(n.d)}</span></div>
    <ul className="tv">{row('Whole market', null, fc + oc, wf + wo)}{row('Futures', fl, fc, wf)}{row('Options', ol, oc, wo)}</ul>
    <p className="note">Bar: against an average day (₹{(wf + wo).toLocaleString('en-IN')} crore). The mark shows where such a day stands at this time. Options count by their premium. Every lot is a trade between two different traders.</p></section>);
}
/** 1.24 million, 845,200. */
const million = (v: number) => (v >= 1e6 ? (v / 1e6).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' million' : Math.round(v).toLocaleString('en-IN'));
/** The same for a market that counts contracts (0.43.0). */
export function ContractsToday({ src }: { src: SimSource }) {
  const t = src.contracts(); if (!t) return null; const n = src.mk.now(), short = src.mk.lenOf(n.d) < src.mk.DAY;
  return (<section className="card" aria-label="Traded today"><div className="head"><h2>Traded today</h2><span className="muted small">{src.mk.dlabel(n.d)}</span></div>
    <ul className="tv"><li><span>{src.def.unit[0].toUpperCase() + src.def.unit.slice(1)}</span><span className="tv-bar" role="img" aria-label={`${million(t.n)} of about ${million(Math.round(t.want * t.part))} by now`}><i style={{ width: `${Math.min(100, t.n / t.want * 100)}%` }} /><b style={{ left: `${Math.min(100, t.part * 100)}%` }} /></span><strong className="mono">{million(t.n)}</strong></li></ul>
    <p className="note">Bar: against an average day ({million(t.want)}{short ? '; the market closes early today' : ''}). The mark shows where such a day stands at this time. Every contract is a trade between two different traders; the volume bars on the chart are these trades.</p></section>);
}
/** One line for the status bar. */
export function TurnoverLine({ src }: { src: SimSource }) { const c = src.contracts(); if (c) return <span className="tv-line" title={`On an average day ${million(c.want)} ${src.def.unit}`}>Traded today <b className="mono">{million(c.n)}</b> {src.def.unit}</span>; const t = src.turnover(); if (!t) return null; return <span className="tv-line" title={`Futures ${crore(t[1])} (${t[0].toLocaleString('en-IN')} lots) · options ${crore(t[3])} of premium (${lotsShort(t[2])} lots)`}>Traded today <b className="mono">{crore(t[1] + t[3])}</b></span>; }

// ---------------------------------------------------------------- how much shall trade
/** ₹ crore a day in futures and in options: the owner of a private market and the Master of a competition set them. std: the usual size there. */
export function SizeEditor({ value, std = TURNOVER, busy, onSave, live }: { /** what it began with: a competition from before 0.46.0 with less than SIM has now */ std?: { fut: number; opt: number }; value: { fut: number; opt: number }; busy?: boolean; onSave: (v: { fut: number; opt: number } | null) => void; live: string }) {
  const [v, setV] = useState({ fut: String(value.fut), opt: String(value.opt) }), [was, setWas] = useState(value); if (was.fut !== value.fut || was.opt !== value.opt) { setWas(value); setV({ fut: String(value.fut), opt: String(value.opt) }); }
  const lim = { fut: [500, TURNOVER_MOST.fut], opt: [1000, TURNOVER_MOST.opt] } as const, num = (k: 'fut' | 'opt') => Number(v[k]), bad = (k: 'fut' | 'opt') => !(num(k) >= lim[k][0] && num(k) <= lim[k][1]), changed = num('fut') !== value.fut || num('opt') !== value.opt, usual = value.fut === std.fut && value.opt === std.opt, like = (x: { fut: number; opt: number }) => value.fut === x.fut && value.opt === x.opt;
  const field = (k: 'fut' | 'opt', label: string) => <label className="field">{label}<input className="mono" inputMode="numeric" value={v[k]} aria-invalid={bad(k) || undefined} onFocus={e => e.target.select()} onChange={e => setV({ ...v, [k]: e.target.value.replace(/[^\d]/g, '').slice(0, 6) })} /><small className={bad(k) ? 'err' : 'muted'}>{bad(k) ? `${lim[k][0].toLocaleString('en-IN')} to ${lim[k][1].toLocaleString('en-IN')}` : '₹ crore a day'}</small></label>;
  return (<form className="size-form" onSubmit={e => { e.preventDefault(); if (changed && !bad('fut') && !bad('opt')) onSave({ fut: num('fut'), opt: num('opt') }); }}>
    <div className="t-grid">{field('fut', 'Futures')}{field('opt', 'Options (premium)')}</div>
    <p className="note tight">Together <b className="mono">₹{((num('fut') || 0) + (num('opt') || 0)).toLocaleString('en-IN')} crore</b> on an average day. The real NIFTY market traded ₹35,000 to 80,000 crore a day in December 2026. {live}</p>
    <div className="row-gap tight"><button className="btn primary" type="submit" disabled={busy || !changed || bad('fut') || bad('opt')}>Save the size</button>{!usual && <button type="button" className="btn" disabled={busy} onClick={() => onSave(null)}>Back to ₹{(std.fut + std.opt).toLocaleString('en-IN')} crore</button>}{std !== TURNOVER && !like(TURNOVER) && <button type="button" className="btn" disabled={busy} onClick={() => onSave({ ...TURNOVER })}>As in SIM: ₹{(TURNOVER.fut + TURNOVER.opt).toLocaleString('en-IN')} crore</button>}</div></form>);
}
