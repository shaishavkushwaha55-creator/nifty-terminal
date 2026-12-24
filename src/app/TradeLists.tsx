// Waiting orders and closed trades in the side panel (moved here from TradePanel, 0.43.0): the same for every market's trading panel.
import { useEffect, useState } from 'react';
import { inDollars, moneyText } from '../core/money';
import type { ClosedTrade, SimSource } from '../core/data/SimSource';
import { NSE_RATES } from '../core/calc/charges';
import { JOURNAL_ENTRY, rMultiple } from '../core/journal';
import { TradeFees } from './Charges';
import { WorkingOrder } from './Exits';
import { f2, inr, lots1, sgn, usd } from './format';
import { sound } from './sound';
import { Star, TradeMarks, marksText, type MarkBook } from './TradeMarks';
import type { Trades } from './tradeLines';

const lotsWord = (n: number) => `${lots1(n)} lot${n === 1 ? '' : 's'}`, tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

export function OpenOrders({ src, t }: { src: SimSource; t: Trades }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), orders = src.openOrders(), n = (qty: number) => lotsWord(Math.round(qty / src.lotSize * 1e4) / 1e4);
  useEffect(() => { if (msg && !msg.ok) sound('rejected'); }, [msg]);
  return (
    <section className="card" aria-label="Open orders">
      <div className="head"><h2>Open orders</h2><span className="muted">{orders.length || ''}</span></div>
      {!orders.length ? <p className="note">No open orders.</p> : orders.map(o => (o.working ? <WorkingOrder key={o.id} t={t} o={o} onSay={(text, bad) => setMsg({ ok: !bad, text })} /> :
        <div className="t-row" key={o.id}>
          <div><b>{o.exit ? 'Exit' : o.side > 0 ? 'Buy' : 'Sell'} {n(o.qty)}</b> <span className="muted">{o.name}</span><br />
            <small className="muted mono">{o.type === 'LMT' ? `${o.exit ? 'Target' : 'Limit'} ${f2(o.price!)}` : o.type === 'SL' ? `Stop ${f2(o.trigger!)}` : `At NIFTY ${f2(o.level!)}`}{o.exit ? ' · bracket' : ''}</small></div>
          <button className="btn small" disabled={!t.can} onClick={() => { if (src.multi) void src.cancelRemote(o.id).then(r => { if (!r.ok) setMsg({ ok: false, text: r.message || 'Not cancelled.' }); }); else src.cancelOrder(o.id); }}>Cancel</button>
        </div>
      ))}
      {msg && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{moneyText(msg.text)}</p>}
    </section>);
}

export function ClosedTrades({ src, charges, onCharges, replay, marks, real }: { src: SimSource; charges: boolean; onCharges: (on: boolean) => void; replay?: boolean; marks?: MarkBook; /** paper on real prices (0.58.0) */ real?: boolean }) {
  const [markId, setMarkId] = useState<number | null>(null);         // the closed trade whose marks are open (else the newest one not marked yet)
  const closed = src.closedTrades(), net = (c: ClosedTrade) => c.gross - (charges && c.charges != null ? c.charges : 0), total = closed.reduce((a, c) => a + net(c), 0), wins = closed.filter(c => net(c) > 0).length, anyFut = closed.some(c => c.charges == null);
  const dollars = (c: ClosedTrade) => (c.usd == null ? null : c.usd - (charges && c.charges && c.rate ? c.charges / c.rate : 0)), fx = src.fx;
  // the newest trade's marks stay open until both are set (entry type and rules); a click on another trade's marks opens those
  const e0 = marks && closed[0] ? marks.journal.entries[marks.idOf(closed[0])] : undefined, openMark = markId ?? (marks && closed[0] && !(e0?.entryCl && e0.rulesFollowed != null) ? closed[0].id : null);
  useEffect(() => setMarkId(null), [closed[0]?.id, src]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="card" aria-label="Closed trades">
      <div className="head"><h2>Closed trades</h2>
        <label className="check small"><input type="checkbox" checked={charges} onChange={e => onCharges(e.target.checked)} /> After {fx ? 'commission' : 'charges'}</label></div>
      {!closed.length ? <p className="note">No closed trades yet. Every closed paper trade is listed here with its result.</p> : (<>
        <p className="note tight">{closed.length} trade{closed.length === 1 ? '' : 's'} · {wins} in profit · total <b className={tone(total)}>{inr(total)}</b>{charges ? ' after' : ' before'} {fx ? 'commission' : 'charges'}</p>
        {closed.slice(0, 20).map(c => { const jid = marks ? marks.idOf(c) : 0, je = marks?.journal.entries[jid], r = rMultiple(c, { ...JOURNAL_ENTRY.defaults(), plannedSlPts: je?.plannedSlPts ?? marks?.stops[jid] ?? null }), $ = dollars(c); return (
          <div className="t-row" key={c.id}>
            <div><b>{c.name}</b><br /><small className="muted mono">{c.dir > 0 ? 'Long' : 'Short'} {lotsWord(c.lots)} · {f2(c.entry)} → {f2(c.exit)} · {src.shown(c.closedAt, c.at1)}</small>
              {c.exitWhy && c.exitWhy !== 'Manual exit' && <><br /><small className="muted">{c.exitWhy}</small></>}</div>
            <div className="t-right"><span className={'mono ' + tone(net(c))}>{inr(net(c))}</span>{$ != null && !inDollars() && <><br /><small className={'mono ' + tone($)}>{usd($, true)}</small></>}<br /><small className={'mono ' + tone(c.pts)} title={c.inst?.type === 'FUT' ? 'Points' : 'Premium points'}>{c.inst?.type === 'FUT' ? 'pts' : 'prem'} {sgn(c.pts)}</small>
              {r != null && <><br /><small className={'mono ' + tone(r)} title={`${src.def.name} points ÷ the stop planned at entry`}>{sgn(r)}R</small></>}</div>
            {(!fx || !!c.charges) && <div className="t-fees">{fx ? <small className="muted mono">Commission {usd((c.charges ?? 0) / (c.rate || fx.rate))}{inDollars() ? '' : ` (${inr(c.charges ?? 0)})`}</small> : <TradeFees charges={c.charges} fees={c.fees} />}</div>}
            {marks && (openMark === c.id ? <TradeMarks id={jid} book={marks} />
              : <span className="tm"><button className={'link-btn tm-tag' + (marksText(je) ? '' : ' muted')} onClick={() => setMarkId(c.id)} title="Change the entry type or the rules mark">{marksText(je) || 'Mark setup'}</button>
                  {marksText(je) && <button className="link-btn" onClick={() => marks.onReview(jid)} title="The full review in the Journal">Review</button>}<Star id={jid} book={marks} /></span>)}
          </div>); })}
        {anyFut && charges && <p className="note">Older futures trades are listed without charges: they are counted since version 0.30.0.</p>}
      </>)}
      <p className="note">{replay ? 'Trades of this replay.' : real ? 'Paper trades on real prices.' : 'Paper trading in the simulated market.'} {fx ? (fx.fee ? `Commission: ${usd(fx.fee)} for one lot, each way.` : 'No commission and no Indian charges.') : src.rates.off ? 'This competition has no charges.' : src.rates === NSE_RATES ? 'Charges follow Zerodha’s rates (December 2026).' : 'Charges follow the rates of this competition.'} {real ? 'A few trades prove no edge; real fills are often a little worse.' : 'Results here do not prove an edge in the real market.'}</p>
    </section>);
}
