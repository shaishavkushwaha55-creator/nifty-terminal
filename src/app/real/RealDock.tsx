// The side panel beside the real chart (0.57.0): paper trading on these prices (0.58.0), the exchange's option chain, his own account at the broker (only to read), and the drawings.
// Nothing here sends an order to a broker: whoever trades with real money does it there, and what he did appears here by itself.
import { useEffect, useMemo, useState } from 'react';
import type { DrawingSet } from '../../chart/drawings';
import type { TF } from '../../chart/Chart';
import type { RealHub } from '../../core/real/RealHub';
import type { RealSource } from '../../core/real/RealSource';
import type { RealReplay } from '../../core/real/RealReplay';
import { barsBetween, contractText, geoOf, patchProgress, planPatch, pnlAt, whenText, type RiskPrefs } from '../../core/patch';
import type { RealQuote } from '../../core/real/market';
import { BROKERS } from '../../core/broker/brokers';
import type { BrokerId } from '../../core/broker/types';
import type { DayLimits } from '../../core/calc/guard';
import { amount } from '../../core/money';
import { clockText } from '../../core/time';
import { DataWindow } from '../DataWindow';
import { GREEKS, type Q } from '../Dock';
import { lotsShort } from '../Market';
import { ObjectTree } from '../ObjectTree';
import type { AutoPatch } from '../Positions';
import type { MarkBook } from '../TradeMarks';
import { SettleNote } from '../SettleNote';
import { TradePanel, type TicketPreset } from '../TradePanel';
import { f2, leftText } from '../format';

type Tab = 'paper' | 'chain' | 'account' | 'objects'; type Pick = { type: 'CE' | 'PE'; K: number };
const KEY = 'maarg-real-tab', tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'dn' : ''), lots = (n: number) => `${n.toLocaleString('en-IN')} lot${n === 1 ? '' : 's'}`;
/** What stands beside the prices of the chain: the exchange's own numbers first, then what they imply. */
const COLS: { k: string; label: string; hint: string; of: (q: RealQuote) => string; bar?: (q: RealQuote) => number }[] = [
  { k: 'oi', label: 'OI', hint: 'Open interest: lots that are open in this contract', of: q => (q.oi == null || q.made ? '–' : lotsShort(q.oi)), bar: q => q.oi ?? 0 }, { k: 'v', label: 'Vol', hint: 'Lots traded today', of: q => (q.v == null || q.made ? '–' : lotsShort(q.v)), bar: q => q.v ?? 0 },
  { k: 'iv', label: 'IV', hint: 'Implied volatility, % a year of 365 days, as other option chains write it', of: q => (q.ivCal == null ? '–' : (q.ivCal * 100).toFixed(1)) }, ...GREEKS.filter(g => g.k !== 'iv' && g.k !== 'v').map(g => ({ k: g.k as string, label: g.label, hint: g.hint, of: (q: RealQuote) => g.fmt(q as Q) }))
];
export interface JournalFeed { on: boolean; set: (on: boolean) => void; /** how many of today's trades came from here */ n: number; where: string }
interface Props { src: RealSource; /** Bar Replay on its candles (0.57.0) */ past?: RealReplay | null; risk: RiskPrefs; hub: RealHub; tickKey: number; ds: DrawingSet; dsVersion: number; sel: string[]; onSel: (ids: string[]) => void; tf: TF; picked: Pick | null; onPick: (type: 'CE' | 'PE', K: number) => void; /** the expiry that is looked at (its number on the chart's calendar), so that its prices come */ onExpiry: (d: number | null) => void; openTab: { tab: 'objects' | 'trade'; n: number } | null; journal: JournalFeed; onJournal: () => void; /** paper trading (0.58.0) */ trade: { can: boolean; charges: boolean; onCharges: (on: boolean) => void; ticket: TicketPreset | null; limits?: DayLimits; auto: AutoPatch; marks: MarkBook; onTraded: () => void; onBroker: () => void } }
let lastTicket = 0;      // a ticket that was taken once does not open the panel again when it is shown later
export function RealDock(p: Props) {
  const [tab, setT] = useState<Tab>(() => { try { const t = sessionStorage.getItem(KEY); return t === 'account' || t === 'objects' || t === 'paper' ? t : 'chain'; } catch { return 'chain'; } }), set = (t: Tab) => { setT(t); try { sessionStorage.setItem(KEY, t); } catch { /* not remembered */ } }, [data, setData] = useState(false), n = p.openTab?.n;
  useEffect(() => { if (p.openTab?.tab === 'objects') set('objects'); else if (p.openTab?.tab === 'trade') set('paper'); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [preset, setPreset] = useState<TicketPreset | null>(null), take = (t: TicketPreset) => { setPreset(t); set('paper'); }; useEffect(() => { const t = p.trade.ticket; if (t && t.nonce > lastTicket) { lastTicket = t.nonce; take(t); } }, [p.trade.ticket?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const names: [Tab, string][] = p.past ? [['chain', 'Patches'], ['objects', 'Objects']] : [['paper', 'Paper'], ['chain', 'Chain'], ['account', 'Account'], ['objects', 'Objects']], on: Tab = p.past && (tab === 'account' || tab === 'paper') ? 'chain' : tab;
  return (<aside className="dock" aria-label="Side panel">
    <div className="seg full" role="tablist" aria-label="Panels">{names.map(([k, l]) => <button key={k} role="tab" aria-selected={on === k} className={on === k ? 'on' : ''} onClick={() => set(k)}>{l}</button>)}</div>
    {on === 'paper' && <Paper {...p} preset={preset} />}
    {on === 'chain' && (p.past ? <Past past={p.past} ds={p.ds} risk={p.risk} sel={p.sel} onSel={p.onSel} /> : <Chain {...p} onTicket={p.src.paper ? take : undefined} />)}{on === 'account' && <Account src={p.src} hub={p.hub} journal={p.journal} onJournal={p.onJournal} />}
    {on === 'objects' && <><div className="seg full sub" role="tablist" aria-label="Objects or numbers"><button role="tab" aria-selected={!data} className={data ? '' : 'on'} onClick={() => setData(false)}>Object tree</button><button role="tab" aria-selected={data} className={data ? 'on' : ''} onClick={() => setData(true)}>Data window</button></div>{data ? <DataWindow /> : <ObjectTree ds={p.ds} version={p.dsVersion} selected={p.sel} onSelect={p.onSel} currentTf={p.tf} />}</>}
  </aside>);
}
/** What became of the patches in a replay: decided by the candles alone, by the first touch. */
function Past({ past, ds, risk, sel, onSel }: { past: RealReplay; ds: DrawingSet; risk: RiskPrefs; sel: string[]; onSel: (ids: string[]) => void }) {
  const m = past.patchMarket(), b = past.rm.bars(1), v = past.vix;
  const rows = ds.list().filter(d => (d.kind === 'long' || d.kind === 'short') && d.patch).map(d => {
    const geo = geoOf(d.kind as 'long' | 'short', d.pts), r = planPatch(geo, d.patch, m, risk), x = patchProgress(geo, barsBetween(b.bars as { g: number; h: number; l: number; c?: number }[], b.n, geo.g0, Math.min(geo.g1, m.now + 1)), false, m.now < geo.g1 ? m.spot : null);
    const done = x.decided === 'tp' || x.decided === 'sl', lvl = x.decided === 'tp' ? geo.tp : geo.sl, pts = Math.abs(lvl - geo.en) * (x.decided === 'tp' ? 1 : -1), rs = done ? pnlAt(r, r.c.type === 'FUT' ? lvl : m.prem(r.c, lvl, x.gHit! + 1), risk.charges, m.rates) : null, over = m.now >= geo.g1, when = (g: number) => whenText(m, g, m.now);
    return { d, name: contractText(r.c, 'NIFTY').replace(' · Buy', '').replace(' · Sell', ' sell'), lots: r.lots, pts: done ? pts : null, rs, how: x.decided, text: x.decided === 'tp' ? `Target at ${when(x.gHit!)}` : x.decided === 'sl' ? `Stop at ${when(x.gHit!)}` : x.decided ? `Target and stop in the minute ${when(x.gHit!)}` : !x.started ? (over ? 'The entry never came' : 'Waiting for the entry') : over ? 'Time over, neither reached' : x.nowPct == null ? 'Running' : `${Math.round(Math.abs(x.nowPct) * 100)}% of the way to ${x.nowPct >= 0 ? 'target' : 'stop'}` };
  }).sort((a, z) => z.d.pts[0].g - a.d.pts[0].g), n = (k: string) => rows.filter(x => x.how === k).length, sum = rows.reduce((a, x) => a + (x.rs ?? 0), 0);
  return (<section className="card" aria-label="Patches of this replay"><div className="head"><h2>Patches</h2><span className="muted small">{rows.length || ''}</span></div>
    {!rows.length ? <p>Put a Long or a Short patch on the chart and let the candles go on: here stands what became of it.</p> : <>
      <dl className="kv"><dt>Target reached</dt><dd className="mono">{n('tp')}</dd><dt>Stopped</dt><dd className="mono">{n('sl')}</dd><dt>Together</dt><dd className={'mono ' + tone(sum)}>{n('tp') + n('sl') ? amount(sum, { plus: true }) : '–'}</dd></dl>
      <ul className="rd-list pick">{rows.map(x => <li key={x.d.id} className={sel.includes(x.d.id) ? 'on' : ''} onClick={() => onSel([x.d.id])}><b><button type="button" className="link-btn" onClick={e => { e.stopPropagation(); onSel([x.d.id]); }}>{x.d.patch!.pid}</button> {x.d.kind === 'long' ? 'Long' : 'Short'} {x.name}</b><b className={'mono ' + tone(x.rs ?? 0)}>{x.rs == null ? '' : amount(x.rs, { plus: true })}</b><small className="muted">{x.text}</small><small className={'mono ' + tone(x.pts ?? 0)}>{x.pts == null ? `${x.lots} lot${x.lots === 1 ? '' : 's'}` : `${x.pts > 0 ? '+' : '−'}${Math.abs(x.pts).toFixed(0)} pts`}</small></li>)}</ul></>}
    <p className="note">The candles are real. What an option cost on that day is not to be had, so the ₹ are worked out {v == null ? 'at today’s volatility (India VIX of that day is not here)' : `from India VIX of that day, ${v.toFixed(1)}`}. So there is no paper account in a replay: its fills would be made up. On live prices there is one, under Paper.</p></section>);
}
/** Paper trading on real prices: the ticket, positions, orders and closed trades of every market here, and the account. */
function Paper({ src, hub, ds, risk, tickKey, trade: t, preset }: Props & { preset: TicketPreset | null }) {
  const P = src.paper, [sure, setSure] = useState<string | null>(null);
  if (!P) { const up = hub.brokers.find(b => BROKERS[b.id as BrokerId]?.paper && (b.until ?? 0) > hub.link.now()), now = hub.who ? BROKERS[hub.who].name : 'Your broker'; return (<section className="card" aria-label="Paper trading"><div className="head"><h2>Paper trading</h2></div><p>{now}’s prices may not be used for paper trading: its people call it restricted. Upstox allows it with its prices, for your own private use.</p>
    {up ? <button type="button" className="btn primary" onClick={() => void hub.prefer(up.id as BrokerId)}>Take prices from {BROKERS[up.id as BrokerId].name}</button> : <button type="button" className="btn primary" onClick={t.onBroker}>Connect Upstox</button>}<p className="note">Your trades and positions go on coming from {now} beside it.</p></section>); }
  const S = P.sums(), margin = P.margin(), net = S.real - S.charges, n = Number((sure ?? '').replace(/[^\d]/g, '')), ok = n >= 10_000 && n <= 100_000_000;
  return (<>
    <TradePanel src={src} ds={ds} onTraded={t.onTraded} tickKey={tickKey} canTrade={t.can} chargesInPnl={t.charges} onCharges={t.onCharges} preset={preset} risk={risk} lockedText={hub.phase === 'on' ? undefined : 'No live prices at the moment: nothing can be traded.'} dayLimits={t.limits} marks={t.marks} autoPatch={t.auto} real={{ onContract: k => hub.choose(k) }} />
    <section className="card" aria-label="Paper account"><div className="head"><h2>Paper account</h2><span className="pill sim paper">PAPER</span></div>
      <dl className="kv"><dt>Began with</dt><dd className="mono">{amount(P.cash)}</dd><dt>Booked, after charges</dt><dd className={'mono ' + tone(net)}>{amount(net, { plus: true })}</dd><dt>Charges paid</dt><dd className="mono">{amount(S.charges)}</dd>{S.open !== 0 && <><dt>Open, before charges</dt><dd className={'mono ' + tone(S.open)}>{amount(S.open, { plus: true })}</dd></>}{margin > 0 && <><dt>Margin of sold options</dt><dd className="mono">{amount(margin)}</dd></>}<dt>Free for new trades</dt><dd className="mono">{amount(P.free())}</dd></dl>
      <p className="note">One account on all your devices. While MAARG is closed, your orders are held against the candles of the exchange when it opens again, minute by minute: a stop that was passed was hit then. An option that you still hold at 15:30 of its last day is settled at the average of NIFTY from 15:00 to 15:30, as at the exchange. MAARG takes that average from the candles of the minutes, the exchange from the trades in the shares, so the two can differ a little.</p>
      {sure == null ? <button type="button" className="btn small" disabled={!t.can} onClick={() => setSure(String(P.cash))}>Start again…</button>
        : <form className="confirm" aria-label="Start the paper account again" onSubmit={e => { e.preventDefault(); if (ok) { P.again(n); setSure(null); } }}><label className="field">Begin with ₹<input className="mono" inputMode="numeric" value={sure} autoFocus aria-invalid={!ok || undefined} onChange={e => setSure(e.target.value.replace(/[^\d]/g, '').slice(0, 9))} /></label><p className="note tight">{ok ? <>With {amount(n)}. {P.open ? 'Open positions and orders are gone. ' : ''}Closed trades stay in the list and in the Journal.</> : 'From ₹10,000 to ₹10 crore.'}</p><div className="row-gap"><button type="submit" className="btn danger" disabled={!ok}>Yes, start again</button><button type="button" className="btn" onClick={() => setSure(null)}>Cancel</button></div></form>}</section></>);
}
function Chain({ src, hub, picked, onPick, onExpiry, onTicket }: Props & { /** a click on a price opens a paper order for it */ onTicket?: (t: TicketPreset) => void }) {
  const E = src.expiryList(), [exp, setExp] = useState<number | null>(null), i = Math.max(0, E.findIndex(e => e.d === exp)), at = E[i]?.d ?? null, [col, setCol] = useState(() => { try { return localStorage.getItem('maarg-real-col') ?? 'oi'; } catch { return 'oi'; } }), c = COLS.find(x => x.k === col) ?? COLS[0];
  useEffect(() => { onExpiry(at); return () => onExpiry(null); }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  const ch = src.getOptionChain(8, i), most = c.bar ? Math.max(1, ...ch.rows.flatMap(r => [c.bar!(r.ce as RealQuote), c.bar!(r.pe as RealQuote)])) : 1, atm = ch.rows.find(r => r.K === ch.atm), iv = (atm?.ce as RealQuote | undefined)?.ivCal, one = picked && ch.rows.find(r => r.K === picked.K), q = one ? (picked!.type === 'CE' ? one.ce : one.pe) as RealQuote : null;
  const n = at == null ? 0 : Math.round((Date.parse(src.rk.keys[at]) - Date.parse(src.rk.today())) / 86_400_000), until = at == null ? '' : n < 1 ? leftText(Math.max(0, Math.ceil((src.rk.openAt(at) + 375 * 60_000 - hub.link.now()) / 60_000))) : n === 1 ? '1 day' : `${n} days`, cell = (x: RealQuote, side: 'ce' | 'pe') => <td className="mono muted">{c.bar && !x.made && <i className={'vol-bar ' + side} style={{ width: `${c.bar(x) / most * 100}%` }} aria-hidden="true" />}{c.of(x)}</td>;
  const order = (kind: 'CE' | 'PE', strike: number) => onTicket?.({ kind, strike, side: 1, nonce: Date.now(), ...(at != null ? { exp: at } : {}) }), price = (x: RealQuote, type: 'CE' | 'PE', K: number) => <td className="mono"><button className={'ltp-btn' + (picked?.K === K && picked.type === type ? ' on' : '')} title={x.made ? 'No price has come for it yet: this one is worked out' : `Bid ${f2(x.bid)}, ask ${f2(x.ask)}`} onClick={() => { onPick(type, K); if (onTicket && picked?.K === K && picked.type === type) order(type, K); }} aria-label={`${K} ${type}`}>{x.made ? <span className="muted">{f2(x.ltp)}</span> : f2(x.ltp)}</button></td>;
  return (<section className="card" aria-label="Option chain">
    <div className="head"><h2>Option Chain</h2><select className="ch-exp" aria-label="Expiry" value={at ?? ''} onChange={e => setExp(Number(e.target.value))}>{E.map(x => <option key={x.d} value={x.d}>{x.label}</option>)}</select></div>
    <div className="ch-bar"><div className="seg" role="group" aria-label="Shown beside the prices">{COLS.map(x => <button key={x.k} className={c.k === x.k ? 'on' : ''} aria-pressed={c.k === x.k} title={x.hint} onClick={() => { setCol(x.k); try { localStorage.setItem('maarg-real-col', x.k); } catch { /* this visit only */ } }}>{x.label}</button>)}</div>
      <span className="muted small mono" title="Implied volatility at the money, and the time to this expiry">{iv == null ? 'IV –' : `IV ${(iv * 100).toFixed(1)}%`} · {until}</span></div>
    <SettleNote src={src} exp={at} real />
    <div className="table-box"><table className="chain"><thead><tr><th scope="col">CE {c.label}</th><th scope="col">CE LTP</th><th scope="col">Strike</th><th scope="col">PE LTP</th><th scope="col">PE {c.label}</th></tr></thead>
      <tbody>{ch.rows.map(r => { const a = r.ce as RealQuote, b = r.pe as RealQuote; return <tr key={r.K} className={r.K === ch.atm ? 'atm' : ''}>{cell(a, 'ce')}{price(a, 'CE', r.K)}<th scope="row" className="mono">{r.K.toLocaleString('en-IN')}</th>{price(b, 'PE', r.K)}{cell(b, 'pe')}</tr>; })}</tbody></table></div>
    {q && picked ? <dl className="kv rd-one"><dt><b>{picked.K.toLocaleString('en-IN')} {picked.type}</b></dt><dd className="mono"><b>{f2(q.ltp)}</b>{q.prev ? <span className={tone(q.ltp - q.prev)}> {q.ltp >= q.prev ? '+' : '−'}{Math.abs((q.ltp / q.prev - 1) * 100).toFixed(1)}%</span> : null}</dd><dt>Bid</dt><dd className="mono">{f2(q.bid)}{q.bidQ != null && <span className="muted"> × {lots(q.bidQ)}</span>}</dd><dt>Ask</dt><dd className="mono">{f2(q.ask)}{q.askQ != null && <span className="muted"> × {lots(q.askQ)}</span>}</dd><dt>Δ, Θ a day</dt><dd className="mono">{(q.delta ?? 0).toFixed(2)}, {(q.theta ?? 0).toFixed(2)}</dd></dl> : null}
    {q && picked && onTicket && <button type="button" className="btn primary" onClick={() => order(picked.type, picked.K)}>Paper order for {picked.K.toLocaleString('en-IN')} {picked.type}</button>}
    <p className="note">Prices of the exchange, through your broker. A click on one chooses the strike: a new Long patch plans with that call, a new Short patch with that put.{onTicket ? ' A second click opens a paper order for it.' : ''}</p></section>);
}
/** src: absent when no prices come; his trades and positions are here all the same. */
export function Account({ src, hub, journal, onJournal }: { src?: RealSource; hub: RealHub; journal: JournalFeed; onJournal: () => void }) {
  const own = hub.brokers.find(b => (b.until ?? 0) > hub.link.now() && BROKERS[b.id as BrokerId]?.trades), P = hub.positions, F = useMemo(() => [...hub.fills].sort((a, b) => b.at - a.at), [hub.fills]), sum = P.reduce((a, x) => a + x.pnl, 0);
  const known = hub.brokers.find(b => b.at && BROKERS[b.id as BrokerId]?.trades); if (!own) return <section className="card" aria-label="Your account"><div className="head"><h2>Your account</h2></div><p>{known ? `Your trades and positions come from ${BROKERS[known.id as BrokerId].name}, once you have logged in there today.` : 'Your trades and positions come from Zerodha. Its Personal app is free, and enough for them: prices go on coming from here.'}</p><p className="note">{known ? 'Log in' : 'Connect it'} with the button Broker above the chart.</p></section>;
  return (<>
    <section className="card" aria-label="Your account"><div className="head"><h2>Your account</h2><span className="pill rv">{BROKERS[own.id as BrokerId].name}</span></div>
      <dl className="kv"><dt>Free for new trades</dt><dd className="mono">{hub.money == null ? '–' : amount(hub.money)}</dd><dt>Positions, today</dt><dd className={'mono ' + tone(sum)}>{P.length ? amount(sum, { plus: true }) : '–'}</dd></dl>
      {P.length > 0 && <ul className="rd-list">{P.map(x => { const c = src?.rk.find(x.name); return <li key={x.name + x.product} className={x.qty ? '' : 'over'}><b>{x.name}</b><b className={'mono ' + tone(x.pnl)}>{amount(x.pnl, { plus: true })}</b><small className="muted">{x.qty ? <>{x.qty < 0 ? 'Sold ' : ''}{c ? lots(Math.abs(x.qty) / c.c.lot) : Math.abs(x.qty).toLocaleString('en-IN')} at <span className="mono">{f2(x.avg)}</span></> : 'Closed'}, {x.product}</small><small className="muted">now <span className="mono">{f2(x.ltp)}</span></small></li>; })}</ul>}
      <p className="note">Results before charges, as {BROKERS[own.id as BrokerId].name} counts them. {src ? 'An open position in NIFTY stands on the chart with its entry. ' : ''}MAARG cannot send, change or cancel an order.</p>
      <div className="row-gap tight"><a className="btn small" href="https://kite.zerodha.com/positions" target="_blank" rel="noopener noreferrer">Open Kite</a><button type="button" className="btn small" onClick={() => void hub.mine()}>Read again</button><span className="muted small">{hub.readAt ? `read at ${clockText(hub.readAt, true)}` : ''}</span></div></section>
    <section className="card" aria-label="Trades of today"><div className="head"><h2>Trades of today</h2><span className="muted small">{F.length}</span></div>
      {!F.length ? <p className="note">None yet.</p> : <ul className="rd-list">{F.slice(0, 60).map(f => <li key={f.id}><b>{f.name}</b><b className="mono">{f2(f.px)}</b><small className={f.side > 0 ? 'up' : 'dn'}>{f.side > 0 ? 'Buy' : 'Sell'} {f.qty.toLocaleString('en-IN')}</small><small className="muted mono">{clockText(f.at)}</small></li>)}</ul>}
      <label className="check"><input type="checkbox" checked={journal.on} onChange={e => journal.set(e.target.checked)} /> <span>Write them into the Journal by itself<small className="muted">Real Trades, {journal.where}. The tradebook of that day, read later, adds nothing twice.</small></span></label>
      {journal.on && F.length > 0 && <button type="button" className="btn small" onClick={onJournal}>Open the Journal</button>}</section></>);
}
