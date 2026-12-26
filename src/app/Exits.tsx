// Leaving a trade, and orders that are still filling (0.36.0): one press on Exit closes all of a position and goes on until it is done; a part
// of it is one more press; "Exit all" asks once. The same controls stand in the Positions card, in Open orders and in the patch of the trade.
import { useState } from 'react';
import type { SimSource } from '../core/data/SimSource';
import { moneyText } from '../core/money';
import { f2, lots1 } from './format';
import type { Pos, Trades } from './tradeLines';

const lotsWord = (n: number) => `${lots1(n)} lot${n === 1 ? '' : 's'}`;
type Say = (text: string, bad: boolean) => void;
type OpenOrder = ReturnType<SimSource['openOrders']>[number];

export const FillBar = ({ done, all }: { done: number; all: number }) => <span className="fill-bar" role="progressbar" aria-valuemin={0} aria-valuemax={all} aria-valuenow={done}><i style={{ width: Math.min(100, done / Math.max(1, all) * 100) + '%' }} /></span>;

/** Takes away an order, or what is left of it. */
export async function dropOrder(src: SimSource, id: number, say: Say) { if (src.multi) { const r = await src.cancelRemote(id); say(r.message || (r.ok ? 'Cancelled.' : 'Not cancelled.'), !r.ok); } else { src.cancelOrder(id); say('Cancelled.', false); } }

/** Exit, and with the arrow a part: "Exit 2 of 5 lots". */
export function ExitControl({ t, x, disabled, onSay, onChanged }: { t: Trades; x: Pos; disabled: boolean; onSay: Say; onChanged: () => void }) {
  const lots = Math.abs(x.lots), [part, setPart] = useState<string | null>(null), [busy, setBusy] = useState(false), [sure, setSure] = useState<{ text: string; k?: number } | null>(null), n = Number(part), { min, step } = t.src.fx ?? { min: 1, step: 1 }, snap = (v: number) => Math.round(Math.round(v / step) * step * 1e4) / 1e4, ok = part !== '' && Math.abs(snap(n) - n) < 1e-9 && n >= min && n <= lots, can = t.can && !disabled && !busy;
  const go = async (k?: number, yes = false) => { const hurts = yes ? null : t.src.exitHurts(x.key, k); if (hurts) { setSure({ text: hurts, k }); return; } setSure(null); setBusy(true); onSay('Closing…', false); const r = await t.src.exitLots(x.key, k); setBusy(false); if (r.ok) setPart(null); onSay(r.ok ? `${x.name}: ${r.message ?? (k && k < lots ? `${lotsWord(k)} closed at market.` : 'closed at market.')}` : r.message || 'Not closed.', !r.ok); onChanged(); };
  return (<>
    <span className="exit-ctl">
      <button className="btn small" disabled={!can} onClick={() => void go()} title={`Closes all ${lotsWord(lots)} at market`}>Exit</button>
      {lots > min && t.src.canExitPart && <button className={'btn small arrow' + (part != null ? ' on' : '')} disabled={!can} aria-expanded={part != null} aria-label={`Exit a part of ${x.name}`} title="Exit a part" onClick={() => setPart(part == null ? String(step < 1 ? Math.max(min, snap(lots / 2)) : Math.floor(lots / 2)) : null)}>▾</button>}
    </span>
    {part != null && <div className="exit-part">
      <label>Exit <input className="mono" inputMode={step < 1 ? 'decimal' : 'numeric'} value={part} aria-label="Lots to exit" onFocus={e => e.target.select()} onChange={e => setPart(e.target.value.replace(step < 1 ? /[^\d.]/g : /\D/g, ''))} onKeyDown={e => { if (e.key === 'Enter' && ok) void go(n); if (e.key === 'Escape') setPart(null); }} autoFocus /> of {lotsWord(lots)}</label>
      {[0.25, 0.5, 0.75].map(q => snap(lots * q)).filter((v, i, a) => v >= min && v < lots && a.indexOf(v) === i).map(v => <button key={v} type="button" className={'btn small' + (n === v ? ' on' : '')} onClick={() => setPart(String(v))}>{lots1(v)}</button>)}
      <button type="button" className="btn small primary" disabled={!can || !ok} onClick={() => void go(n)}>Exit {ok ? lotsWord(n) : ''}</button>
    </div>}
    {sure && <div className="confirm exit-bare" role="alertdialog" aria-label={`Exit ${x.name}?`}><p>{moneyText(sure.text)}</p><div className="row-gap tight"><button className="btn small" onClick={() => setSure(null)} autoFocus>Keep it</button><button className="btn small danger" disabled={!can} onClick={() => void go(sure.k, true)}>Exit anyway</button></div></div>}
  </>);
}

/** What is still being bought, sold or closed for a position, with a button that stops it. */
export function Filling({ t, x, onSay, onChanged }: { t: Trades; x: Pos; onSay: Say; onChanged: () => void }) {
  const [busy, setBusy] = useState(0), rows = [x.coming ? { ...x.coming, text: `${x.qty > 0 ? 'Buying' : 'Selling'}: ${lots1(x.coming.done)} of ${lotsWord(x.coming.all)}`, stop: 'Cancel rest' } : null, x.leaving ? { ...x.leaving, text: `Exiting: ${lots1(x.leaving.done)} of ${lotsWord(x.leaving.all)}`, stop: 'Stop exit' } : null];
  return <>{rows.map(r => r && <div className="filling" key={r.id}><span>{r.text}</span><FillBar done={r.done} all={r.all} /><button className="btn small" disabled={!t.can || busy === r.id} onClick={() => { setBusy(r.id); void dropOrder(t.src, r.id, onSay).then(() => { setBusy(0); onChanged(); }); }}>{busy === r.id ? 'Stopping…' : r.stop}</button></div>)}</>;
}

/** Everything at once, after one question. */
export function ExitAll({ t, positions, waiting, onSay, onChanged }: { t: Trades; positions: number; waiting: number; onSay: Say; onChanged: () => void }) {
  const [sure, setSure] = useState(false), [orders, setOrders] = useState(true), [busy, setBusy] = useState(false); if (!t.src.canExitPart || (positions < 2 && !(positions && waiting))) return null;
  const go = async () => { setBusy(true); const r = await t.src.exitAll(orders); setBusy(false); setSure(false); onSay(r.message || (r.ok ? 'All positions closed at market.' : 'Not closed.'), !r.ok); onChanged(); };
  return !sure ? <button className="btn small danger exit-all" disabled={!t.can} onClick={() => setSure(true)}>Exit all…</button>
    : <div className="confirm exit-all" role="alertdialog" aria-label="Exit all positions"><p>Close {positions === 1 ? 'the position' : `all ${positions} positions`} at market?</p>
        {waiting > 0 && <label className="check"><input type="checkbox" checked={orders} onChange={e => setOrders(e.target.checked)} /> Cancel {waiting === 1 ? 'the waiting order' : `the ${waiting} waiting orders`} too</label>}
        <div className="row-gap"><button className="btn danger" disabled={busy || !t.can} onClick={() => void go()} autoFocus>{busy ? 'Closing…' : 'Yes, exit all'}</button><button className="btn" onClick={() => setSure(false)}>Cancel</button></div></div>;
}

/** An order that is filling, in Open orders: how far, at what average, and how to stop it. */
export function WorkingOrder({ t, o, onSay }: { t: Trades; o: OpenOrder; onSay: Say }) {
  const [busy, setBusy] = useState(false);
  return (<div className="t-row working"><div><b>{o.exit ? 'Exit' : o.side > 0 ? 'Buy' : 'Sell'} {lotsWord(o.all)}</b> <span className="muted">{o.name}</span><br /><small className="mono">{lots1(o.done)} filled{o.avg != null ? ` at ${f2(o.avg)}` : ''} · {lots1(o.all - o.done)} to go{o.type === 'LMT' ? ` · up to ${f2(o.price!)}` : ''}</small></div>
    <button className="btn small" disabled={!t.can || busy} onClick={() => { setBusy(true); void dropOrder(t.src, o.id, onSay).then(() => setBusy(false)); }}>{busy ? 'Stopping…' : o.exit ? 'Stop exit' : o.done ? 'Cancel rest' : 'Cancel'}</button><FillBar done={o.done} all={o.all} /></div>);
}

/** Every order that got something, newest first: one line each, with its single fills inside. */
export function OrderHistory({ src }: { src: SimSource }) {
  const [open, setOpen] = useState(false), [one, setOne] = useState<number | null>(null), H = open ? src.orderHistory(40) : [];
  return (<section className="card" aria-label="Order history"><button className="head hist-head" aria-expanded={open} onClick={() => setOpen(!open)}><h2>Order history</h2><span className="muted" aria-hidden="true">{open ? '▴' : '▾'}</span></button>
    {open && (!H.length ? <p className="note">No orders were filled yet.</p> : H.map((h, i) => (<div className="t-row" key={i}>
      <div><b>{h.side > 0 ? 'Buy' : 'Sell'} {lotsWord(h.qty / src.lotSize)}</b> <span className="muted">{h.name}</span><br /><small className="muted mono">{src.shown(h.t)} · {f2(h.px)}{h.fills.length > 1 ? ' on average' : ''}{h.why ? ` · ${h.why}` : ''}{h.ch != null && (h.ch || !src.fx) ? ` · ${src.fx ? 'commission' : 'charges'} ₹${f2(h.ch)}` : ''}</small></div>
      {h.fills.length > 1 ? <button className="link-btn" aria-expanded={one === i} onClick={() => setOne(one === i ? null : i)}>{h.fills.length} fills</button> : <span />}
      {one === i && <ul className="fills mono">{h.fills.map((f, j) => <li key={j}><span>{src.shownFill(h.t, f[0])}</span><span>{lotsWord(f[1] / src.lotSize)}</span><span>{f2(f[2])}</span></li>)}</ul>}
    </div>)))}</section>);
}
