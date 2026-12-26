// The Positions card (Trade tab, and the panel of players with a role): what is held, its result, target and stop, and every way out of it.
// For players with a role also: turn a futures position round, and a stop that follows the price (0.37.0).
import { useState } from 'react';
import { inDollars, moneyText } from '../core/money';
import type { ArenaFeed } from '../core/arena/ArenaFeed';
import { openPnl } from '../core/calc/pnl';
import { ExitBoxes } from './ExitBoxes';
import { ExitAll, ExitControl, Filling } from './Exits';
import { f2, inr, lots1, sgn, usd, usdText } from './format';
import { patchOf, showPatch, type Pos, type Trades } from './tradeLines';

const lotsWord = (n: number) => `${lots1(n)} lot${n === 1 ? '' : 's'}`, tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
/** "Auto patch" in the trading panel (0.40.0): saved with the player's settings. */
export interface AutoPatch { on: boolean; set: (on: boolean) => void }
export const AutoPatchSwitch = ({ a }: { a: AutoPatch }) => <button type="button" role="switch" aria-checked={a.on} className={'sw-row' + (a.on ? ' on' : '')} onClick={() => a.set(!a.on)} title={'On: a trade that fills gets its patch on the chart. Off: it does not.\nA patch is only a drawing and places no order. Add or remove it at any time with "Patch" in Positions.'}><span>Auto patch</span><small>{a.on ? 'drawn when a trade fills' : 'no patch when a trade fills'}</small><span className="sw" aria-hidden="true"><i /></span></button>;
/** This player may use advanced orders, and the server knows them. */
export const pro = (feed: ArenaFeed | null | undefined) => !!feed && (feed.view.can ?? 0) >= 7 && !!feed.acct?.adv;

export function PositionsCard({ t, arena, charges, sending = false, onChanged }: { t: Trades; arena: ArenaFeed | null; charges: boolean; sending?: boolean; onChanged: () => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), say = (text: string, bad: boolean) => setMsg(text ? { ok: !bad, text } : null);
  const { src } = t, fx = src.fx, list = src.positionsDetailed(), row = (p: Pos) => (p.type === 'FUT' ? p.pnl : openPnl(p, charges)), total = list.reduce((a, p) => a + openPnl(p, charges), 0), waiting = src.openOrders().filter(o => !o.exit).length + (arena?.acct?.adv ?? []).filter(x => (x.st === 'on' || x.st === 'paused') && x.k !== 'lad').length;
  return (
    <section className="card" aria-label="Open positions">
      <div className="head"><h2>Positions</h2>{list.length > 0 && <span className="pos-total"><small className="muted">{charges ? 'after' : 'before'} {fx ? 'commission' : 'charges'}</small> <span className={'mono ' + tone(total)}>{inr(total)}</span></span>}</div>
      {!list.length ? <p className="note">No open positions.</p> : list.map(p => (
        <div className="t-row" key={p.key}>
          <div><b>{p.name}</b><br /><small className="muted mono">{p.qty > 0 ? 'Long' : 'Short'} {lotsWord(Math.abs(p.lots))} · {f2(p.avg)} → {f2(p.ltp)}</small><br /><PatchToggle t={t} x={p} onSay={say} onChanged={onChanged} /></div>
          <div className="t-right" title={fx ? `(${f2(p.ltp)} − ${f2(p.avg)}) × ${p.qty} lots × ${usdText(fx.usd)} = ${usd(p.usd ?? 0)}; ₹${fx.rate} for one $${charges && fx.fee ? `; after commission ${inr(openPnl(p, true))}` : ''}` : p.type === 'FUT' ? `(${f2(p.ltp)} − ${f2(p.avg)}) × ${p.qty.toLocaleString('en-IN')}${charges ? `; after charges ${inr(openPnl(p, true))}` : ''}` : undefined}><span className={'mono ' + tone(row(p))}>{inr(row(p))}</span>{p.usd != null && !inDollars() && <><br /><small className={'mono ' + tone(p.usd)}>{usd(p.usd, true)}</small></>}<br /><small className={'mono ' + tone(p.pts)} title={p.type === 'FUT' ? 'Points' : 'Premium points'}>{p.type === 'FUT' ? 'pts' : 'prem'} {sgn(p.pts)}</small></div>
          <ExitControl key={'e' + p.key + (p.n ?? '')} t={t} x={p} disabled={sending} onSay={say} onChanged={onChanged} />
          <Filling t={t} x={p} onSay={say} onChanged={onChanged} />
          <ExitBoxes key={p.key + (p.n ?? '')} t={t} x={p} onSay={say} onChanged={onChanged} />
          {pro(arena) && <Pro key={'p' + p.key + (p.n ?? '')} t={t} x={p} feed={arena!} onSay={say} onChanged={onChanged} />}
        </div>
      ))}
      <MarginLine src={src} />
      <ExitAll t={t} positions={list.length} waiting={waiting} onSay={say} onChanged={onChanged} />
      {msg && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{moneyText(msg.text)}</p>}
    </section>
  );
}

/** Futures and sold options tie up margin (0.65.0): how much, what is left, and where everything would be closed. */
function MarginLine({ src }: { src: Trades['src'] }) {
  const m = src.marginUse(); if (!m || !(m.need > 0 || m.wait > 0.5)) return null; const part = m.need > 0 ? m.equity / m.need : 9, low = part < 0.7 && !m.spared;
  return (
    <div className={'margin-line' + (low ? ' low' : '')} role="group" aria-label="Margin" title={m.need > 0 ? `What the account would lose if NIFTY moved 10% against it now, and 2% of the value of futures and sold options (4% on their last day).\n${m.spared ? 'A position from before margin was counted is open: nothing is closed for its margin.' : `Equity below ${inr(m.need / 2)}, half of it: everything is closed at market.`}` : 'What your waiting orders tie up'}>
      {m.need > 0 && <span>Margin in use <b className="mono">{inr(m.need)}</b></span>}{m.wait > 0.5 && <span>Waiting orders <b className="mono">{inr(m.wait)}</b></span>}<span>Equity <b className="mono">{inr(m.equity)}</b></span><span>Free <b className={'mono' + (m.free < 0 ? ' down' : '')}>{inr(m.free)}</b></span>
      {low && <span className="ml-low">Below {inr(m.need / 2)} equity everything is closed.</span>}
    </div>
  );
}

/** The patch of this trade on the chart, or not. The trade, its target and its stop do not change (0.40.0). */
function PatchToggle({ t, x, onSay, onChanged }: { t: Trades; x: Pos; onSay: (text: string, bad: boolean) => void; onChanged: () => void }) {
  const d = patchOf(t.ds, x), on = !!d && !d.hidden;
  return <button type="button" className={'patch-on' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label={`Patch of ${x.name} on the chart`} title={on ? 'Take its patch off the chart. The trade stays, and so does a live TP or SL.' : 'Draw its patch on the chart. This places no order.'} onClick={() => { if (!showPatch(t, x, !on) && !on) onSay('This trade has no entry on the chart, so it cannot have a patch.', true); onChanged(); }}>Patch <span className="sw" aria-hidden="true"><i /></span></button>;
}

/** Reverse, and a stop that follows. */
function Pro({ t, x, feed, onSay, onChanged }: { t: Trades; x: Pos; feed: ArenaFeed; onSay: (text: string, bad: boolean) => void; onChanged: () => void }) {
  const [busy, setBusy] = useState(false), [sure, setSure] = useState(false), [dist, setDist] = useState(''), off = !t.can || busy, n = Number(dist || 30), lots = Math.abs(x.lots);
  const go = async (m: Record<string, unknown>) => { setBusy(true); const r = await feed.send(m); setBusy(false); setSure(false); onSay(r.msg ?? (r.ok ? 'Done.' : 'That did not work.'), !r.ok); onChanged(); }, key = feed.serverKey(x.key);
  return (
    <div className="pos-pro">
      {x.trail != null ? <span className="trail on">Stop follows {x.trail} points behind <button className="link-btn" disabled={off} onClick={() => void go({ a: 'trail', key, dist: null })}>Stop following</button></span>
        : <form className="trail" onSubmit={e => { e.preventDefault(); if (n >= 1) void go({ a: 'trail', key, dist: n }); }}><label>Trailing stop <input className="mono" inputMode="numeric" value={dist} placeholder="30" aria-label="Points the stop follows behind the price" onChange={e => setDist(e.target.value.replace(/\D/g, '').slice(0, 4))} /> points</label> <button className="btn small" disabled={off || !(n >= 1 && n <= 2000)} title="The stop moves with every new best price and never goes back">Follow</button></form>}
      {x.type === 'FUT' && (!sure ? <button className="btn small" disabled={off} onClick={() => setSure(true)}>Reverse…</button>
        : <span className="confirm inline" role="alertdialog" aria-label="Reverse the position"><span>{x.qty > 0 ? 'Sell' : 'Buy'} {lotsWord(2 * lots)}: {x.qty > 0 ? 'long' : 'short'} {lots1(lots)} becomes {x.qty > 0 ? 'short' : 'long'} {lots1(lots)}. Target and stop go.</span><button className="btn small danger" disabled={off} onClick={() => void go({ a: 'reverse' })} autoFocus>Yes, reverse</button><button className="btn small" onClick={() => setSure(false)}>No</button></span>)}
    </div>
  );
}
