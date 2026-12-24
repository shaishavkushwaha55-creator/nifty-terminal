// The trading panel of a market priced in dollars (0.43.0; the owner's document of 22 Dec 2026, 16:01, section 7). NIFTY's panel (TradePanel) stays as it is.
// Lots from 0.1; target and stop as a price, in points or in $; margin and the result in $ and ₹ before the order; the margin account in ₹ at one fixed rate.
import { useEffect, useState } from 'react';
import { bare, inDollars, moneyText } from '../core/money';
import type { ArenaFeed } from '../core/arena/ArenaFeed';
import type { SimSource } from '../core/data/SimSource';
import type { DrawingSet } from '../chart/drawings';
import { dayState, guardMessage, NO_LIMITS, type DayLimits } from '../core/calc/guard';
import { suggestLots } from '../core/calc/lots';
import type { RiskPrefs } from '../core/patch';
import { OrderHistory } from './Exits';
import { f2, inr, sgn, usd, usdText } from './format';
import { OrderBook } from './Market';
import { AutoPatchSwitch, PositionsCard, type AutoPatch } from './Positions';
import { sound } from './sound';
import type { MarkBook } from './TradeMarks';
import { ClosedTrades, OpenOrders } from './TradeLists';
import type { OType, TicketPreset } from './TradePanel';
import type { Trades } from './tradeLines';

type Unit = 'price' | 'pts' | 'usd';
const UNITS: [Unit, string, string][] = [['price', 'Price', 'The price of the chart'], ['pts', 'Points', 'Points away from the entry'], ['usd', '$', 'What this order makes or loses there, in $']], UNIT_KEY = 'maarg-fx-unit';
const num = (s: string) => { const v = Number(s.replace(/[,₹$\s]/g, '')); return s.trim() !== '' && Number.isFinite(v) ? v : NaN; }, tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
/** The price as this market writes it: whole points without ".00". */
const px = (v: number) => (Number.isInteger(v) ? v.toLocaleString('en-IN') : f2(v));

interface Props {
  src: SimSource; tickKey: number; canTrade: boolean; chargesInPnl: boolean; onCharges: (on: boolean) => void;
  ds: DrawingSet; onTraded?: () => void; preset: TicketPreset | null; risk: RiskPrefs;
  lockedText?: string; dayLimits?: DayLimits; replay?: boolean; marks?: MarkBook; autoPatch: AutoPatch; /** the competition it trades in (0.44.0) */ arena?: ArenaFeed | null;
}

export function FxPanel({ src, tickKey, canTrade, chargesInPnl, onCharges, ds, onTraded, preset, risk, lockedText, dayLimits = NO_LIMITS, replay, marks, autoPatch, arena = null }: Props) {
  void tickKey;                                               // drawn again with every tick
  const fx = src.fx!, name = src.def.name, step = src.priceStep, inst = { type: 'FUT' } as const, snap = (v: number) => Math.round(Math.round(v / fx.step) * fx.step * 1e4) / 1e4, lotsWord = (n: number) => `${n.toLocaleString('en-IN')} lot${n === 1 ? '' : 's'}`;
  const [side, setSide] = useState<1 | -1>(1), [type, setType] = useState<OType>('MKT'), [price, setPrice] = useState(''), [lots, setLots] = useState('1'), [tp, setTp] = useState(''), [sl, setSl] = useState('');
  const [unit, setUnitNow] = useState<Unit>(() => { try { const u = localStorage.getItem(UNIT_KEY); return u === 'price' || u === 'usd' ? u : 'pts'; } catch { return 'pts'; } });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), [ask, setAsk] = useState<string | null>(null), [sending, setSending] = useState(false);
  useEffect(() => { if (msg && !msg.ok) sound('rejected'); }, [msg]);

  // ----- the order as it stands in the ticket -----
  const q = src.quote(inst), n = snap(num(lots)), okLots = n >= fx.min && n <= fx.max && Math.abs(n - num(lots)) < 1e-9, L = okLots ? n : 0, waits = type !== 'MKT', at = num(price);
  const entry = waits ? (at > 0 ? at : NaN) : src.dealPrice(inst, side, L || fx.min);
  /** Where a target or stop stands for a trade of this direction. */
  const levelOf = (text: string, k: 'tp' | 'sl', dir: number, u: Unit = unit, e = entry): number | null => { const v = num(text); if (Number.isNaN(v) || Number.isNaN(e)) return null; if (u === 'price') return v; const pts = u === 'pts' ? Math.abs(v) : L ? Math.abs(v) / (fx.usd * L) : NaN; return Number.isNaN(pts) ? null : Math.round(Math.round((e + (k === 'tp' ? dir : -dir) * pts) / step) * step * 100) / 100; };
  const write = (level: number, u: Unit) => (u === 'price' ? String(level) : u === 'pts' ? String(Math.round(Math.abs(level - entry) * 100) / 100) : (Math.abs(level - entry) * fx.usd * L).toFixed(2));
  const setUnit = (u: Unit) => { for (const [k, text, set] of [['tp', tp, setTp], ['sl', sl, setSl]] as const) { const v = levelOf(text, k, side); if (v != null) set(write(v, u)); else if (text) set(''); } setUnitNow(u); try { localStorage.setItem(UNIT_KEY, u); } catch { /* this visit only */ } };      // the levels stay where they are, only their words change
  const tpAt = levelOf(tp, 'tp', side), slAt = levelOf(sl, 'sl', side), made = (level: number) => (level - entry) * side * L * fx.usd;
  const had = src.mk.A.pos.FUT?.q || 0, closes = had && Math.sign(had) === -side ? Math.min(L, Math.abs(had)) : 0, opens = Math.max(0, L - closes), only = closes > 0 && !opens, perLot = (Number.isNaN(entry) ? q.ltp : entry) * fx.value * fx.margin, need = Math.max(0, Math.abs(had + side * L) - Math.abs(had)) * perLot, acc = src.marginAccount()!, most = snap(Math.floor((acc.free / perLot + 2 * (had && Math.sign(had) === -side ? Math.abs(had) : 0)) / fx.step + 1e-9) * fx.step);
  const byRisk = slAt != null && unit !== 'usd' && !closes && (slAt - entry) * side < 0 ? suggestLots({ entryPrem: entry, slPrem: entry - Math.abs(entry - slAt), lotSize: fx.value, maxLoss: risk.maxLoss, minLoss: risk.minLoss, balance: Math.max(0, acc.free), freezeQty: fx.max, perLot, step: fx.step }) : null;

  // a click on the chart or "Trade this patch" fills the ticket
  useEffect(() => {
    if (!preset) return; setType(preset.type ?? 'MKT'); setPrice(preset.type && preset.price != null ? String(preset.price) : ''); setTp(''); setSl(''); if (preset.side) setSide(preset.side); if (preset.lots) setLots(String(preset.lots)); setAsk(null); setMsg(null);
    if (preset.niftyTarget != null || preset.niftyStop != null) { setUnitNow('price'); setTp(preset.niftyTarget != null ? String(preset.niftyTarget) : ''); setSl(preset.niftyStop != null ? String(preset.niftyStop) : ''); }
    if (preset.from != null) setMsg({ ok: true, text: `Filled from patch ${preset.from}: check the order and place it. The fill links to that patch.` }); else if (preset.type) setMsg({ ok: true, text: 'Filled from the chart: check the lots and place it.' });
  }, [preset?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (t: OType) => { setType(t); if (t !== 'MKT' && !(at > 0)) { const away = src.def.stop / 2 * (t === 'LMT' ? -side : side); setPrice(String(Math.round((q.ltp + away) / step) * step)); } };      // a price that can wait there: the player moves it
  const wrong = (): string | null => {
    if (!okLots) return `Enter ${fx.min} to ${fx.max.toLocaleString('en-IN')} lots, in steps of ${fx.step}.`; if (waits && !(at > 0)) return type === 'LMT' ? 'Enter a limit price.' : 'Enter the price of the stop order.';
    for (const [k, text, level] of [['target', tp, tpAt], ['stop', sl, slAt]] as const) {
      if (!text.trim()) continue; if (level == null) return `The ${k} is not a number.`; const good = (level - entry) * side * (k === 'target' ? 1 : -1);
      if (!(good >= step - 1e-9)) return unit === 'price' ? `${side > 0 ? 'Buy' : 'Sell'}: the ${k} must be ${(k === 'target') === side > 0 ? 'above' : 'below'} the entry (${px(entry)}).` : `The ${k} must be at least ${px(step)} point away from the entry.`;
    }
    return null;
  };
  const closed = src.closedTrades(), day = dayState(dayLimits, { day: src.dayStamp(), closed, open: src.positionsDetailed(), chargesInPnl });
  const place = (force = false) => {
    const bad = wrong(); if (bad) { setMsg({ ok: false, text: bad }); return; }
    const g = guardMessage(dayLimits, day); if (g && !force) { if (dayLimits.rule === 'block') { setAsk(null); setMsg({ ok: false, text: g + ' New orders are blocked for the rest of the day (Settings → General → Daily limits).' }); return; } setMsg(null); setAsk(g); return; } setAsk(null);
    const order = { instrument: inst, side, lots: n, type, price: type === 'LMT' ? at : undefined, trigger: type === 'SL' ? at : undefined, source: 'Ticket', ...(type === 'MKT' && unit !== 'price' && (tpAt != null || slAt != null) ? { from: entry } : {}), bracket: tpAt != null || slAt != null ? { target: tpAt ?? undefined, stop: slAt ?? undefined } : undefined }, words = `${side > 0 ? 'Buy' : 'Sell'} ${lotsWord(n)} ${name}`;
    if (src.multi) { if (sending) return; setSending(true); setMsg({ ok: true, text: 'Sending the order…' }); void src.placeRemote(order).then(r => { setSending(false); setMsg({ ok: r.ok, text: r.ok ? `${words}: ${r.message ?? 'done.'}` : r.message || 'The order was not placed.' }); }); return; }
    const r = src.placeOrder(order), done = src.mk.A.trades[0]?.px as number | undefined; setMsg(r.ok ? { ok: true, text: `${words}: ${type === 'MKT' ? `filled${done != null ? ' at ' + f2(done) : ''}` : 'order placed'}.` } : { ok: false, text: r.message || 'The order was not placed.' });
  };

  const trades: Trades = { src, ds, m: src.patchMarket(), risk, can: canTrade }, spread = Math.round((q.ask - q.bid) * 100) / 100;
  const field = (k: 'tp' | 'sl', label: string, text: string, set: (v: string) => void, level: number | null) => { const made$ = level == null || !L ? null : made(level); return (
    <label className={'fx-exit ' + k}><span>{label}</span><input className="mono" inputMode="decimal" value={text} placeholder={unit === 'price' ? 'price' : unit === 'pts' ? 'points' : '$'} aria-label={`${label}, ${unit === 'price' ? 'price' : unit === 'pts' ? 'points from the entry' : 'dollars'}`} onFocus={e => e.target.select()} onChange={e => set(e.target.value.replace(/[^\d.]/g, ''))} />
      <small className="mono">{level == null ? <span className="muted">none</span> : <>{unit === 'price' ? `${sgn((level - entry) * side, 0)} pts` : px(level)}{made$ != null && <> · <b className={tone(made$)}>{usd(made$, true)}</b></>}</>}</small></label>); };
  return (
    <div className="trade">
      <section className="card ticket" aria-label="Paper order ticket">
        <div className="head"><h2>{replay ? 'Replay order' : 'Paper order'}</h2><span className="muted small">{name}</span><span className={'pill sim' + (replay ? ' rp' : src.multi ? ' multi' : '')}>{replay ? 'REPLAY' : src.multi ? 'MULTI' : 'SIM'}</span></div>
        {replay && <p className="note tight tk-note">This replay's own practice account. Your live paper account is not touched. Orders fill at the price shown; targets and stops follow the candle as it forms.</p>}
        {!canTrade && <p className="note warn-note">{lockedText ?? 'This market is running on another device. Take it over to trade here.'}</p>}
        <fieldset disabled={!canTrade}>
          <div className="fx-sides" role="group" aria-label="Side">
            <button type="button" className={'fx-side buy' + (side > 0 ? ' on' : '')} aria-pressed={side > 0} onClick={() => setSide(1)}><small>Buy</small><b className="mono">{px(q.ask)}</b></button>
            <span className="fx-spread" title="Spread: what a round trip costs at once, in points"><b className="mono">{px(spread)}</b><small>{spread === 1 ? 'point' : 'points'}</small></span>
            <button type="button" className={'fx-side sell' + (side < 0 ? ' on' : '')} aria-pressed={side < 0} onClick={() => setSide(-1)}><small>Sell</small><b className="mono">{px(q.bid)}</b></button>
          </div>
          <div className="seg full" role="group" aria-label="Order type">
            {([['MKT', 'Market'], ['LMT', 'Limit'], ['SL', 'Stop']] as [OType, string][]).map(([t, l]) => <button key={t} type="button" className={type === t ? 'on' : ''} aria-pressed={type === t} onClick={() => pick(t)}>{l}</button>)}
          </div>
          <div className="t-grid">
            <div className="lots"><span id="fx-lots">Lots</span><span className="fx-lots"><button type="button" aria-label="Fewer lots" disabled={!(n > fx.min)} onClick={() => setLots(String(Math.max(fx.min, snap((n || fx.min) - fx.step))))}>−</button>
              <input className="mono" inputMode="decimal" aria-labelledby="fx-lots" value={lots} aria-invalid={!okLots || undefined} onFocus={e => e.target.select()} onChange={e => setLots(e.target.value.replace(/[^\d.]/g, '').slice(0, 7))} />
              <button type="button" aria-label="More lots" onClick={() => setLots(String(Math.min(fx.max, snap((n || 0) + fx.step))))}>+</button></span></div>
            {waits ? <label>{type === 'LMT' ? 'Limit price' : 'Stop price'}<input className="mono" inputMode="decimal" value={price} onFocus={e => e.target.select()} onChange={e => setPrice(e.target.value.replace(/[^\d.]/g, ''))} /></label>
              : <p className="note tight fx-one">1 lot = {usdText(fx.usd)} a point{(!inDollars() || (L && L !== 1)) && <><br /><span className="mono">{inDollars() ? usdText(fx.usd * (L || 1)) : inr(fx.value * (L || 1))}</span> a point for {L ? lotsWord(L) : '1 lot'}</>}</p>}
          </div>
          <div className="fx-exits"><div className="fx-exits-head"><span>Target and stop</span><div className="seg small" role="group" aria-label="Target and stop in">{UNITS.map(([u, l, tip]) => <button key={u} type="button" className={unit === u ? 'on' : ''} aria-pressed={unit === u} title={tip} onClick={() => setUnit(u)}>{l}</button>)}</div></div>
            {field('tp', 'TP', tp, setTp, tpAt)}{field('sl', 'SL', sl, setSl, slAt)}</div>
          <AutoPatchSwitch a={autoPatch} />
          <dl className="kv est fx-est" aria-label="Before the order">
            <dt>Margin needed</dt><dd className={'mono' + (need > acc.free + 0.5 ? ' down' : '')}>{L ? (inDollars() ? usd(need / fx.rate) : `${inr(need)} · ${usd(need / fx.rate)}`) : '–'}</dd>
            {([['At target', tpAt, 'no target'], ['At stop', slAt, 'no stop']] as const).map(([k, level, none]) => { const v = level == null || !L ? null : made(level); return <div key={k}><dt>{k}</dt><dd className={'mono ' + (v == null || only ? 'muted' : tone(v))}>{only ? 'only closes' : v == null ? none : inDollars() ? usd(v, true) : `${usd(v, true)} · ${inr(v * fx.rate)}`}</dd></div>; })}
            {fx.fee > 0 && <><dt>Commission</dt><dd className="mono">{usd(fx.fee * L)} now{closes ? '' : ` · ${usd(2 * fx.fee * L)} with the exit`}</dd></>}
          </dl>
          <p className="note tight">{closes ? `This order closes ${closes === Math.abs(had) ? 'your' : `${closes} of your`} ${had > 0 ? 'long' : 'short'} ${lotsWord(Math.abs(had))}${opens ? ` and opens ${lotsWord(opens)} the other way` : ''}.` : `Free margin ${inr(acc.free)}: up to ${lotsWord(Math.max(0, most))} now.`}</p>
          {byRisk && <p className={'note tight risk-lots' + (byRisk.inRange ? '' : ' warn-t')}><span>By your risk {inr(risk.minLoss)}–{bare(risk.maxLoss)}: <b>{lotsWord(byRisk.lots)}</b>, loss {inr(byRisk.risk)} at the stop{byRisk.bind === 'paise' ? ' (limited by the margin)' : ''}{byRisk.inRange ? '' : ' · outside your range'}</span>{byRisk.lots >= fx.min && byRisk.lots !== n && <button type="button" className="btn small" onClick={() => setLots(String(byRisk.lots))}>Use {byRisk.lots}</button>}</p>}
          {day.on && <p className={'note tight day-line' + (day.lossHit || day.tradesHit ? ' hit' : '')} role="status">Today: <b className={'mono ' + tone(day.pnl)}>{inr(day.pnl)}</b>{dayLimits.maxLoss > 0 && <> of −{inr(dayLimits.maxLoss)}</>}{dayLimits.maxTrades > 0 && <> · <b className="mono">{day.trades}</b> of {dayLimits.maxTrades} trades</>}{(day.lossHit || day.tradesHit) && <> · <b>limit reached</b></>}</p>}
          {ask && <div className="guard-ask" role="alertdialog" aria-label="Daily limit reached"><p>{moneyText(ask)} Your rule says stop for today.</p><div className="row-gap tight"><button type="button" className="btn primary" onClick={() => { setAsk(null); setMsg({ ok: true, text: 'Stopped for today. Your limit worked.' }); }}>Stop for today</button><button type="button" className="btn danger" onClick={() => place(true)}>Place anyway</button></div></div>}
          <button type="button" className={'btn place ' + (side > 0 ? 'buy' : 'sell')} disabled={sending} onClick={() => place()}>{sending ? 'Sending… ' : ''}{side > 0 ? 'Buy' : 'Sell'} {lotsWord(L)} · {type === 'MKT' ? 'market' : `${type === 'LMT' ? 'limit' : 'stop'} ${at > 0 ? px(at) : ''}`}</button>
        </fieldset>
        {msg && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{moneyText(msg.text)}</p>}
      </section>

      <PositionsCard t={trades} arena={arena} charges={chargesInPnl} sending={sending} onChanged={() => onTraded?.()} />
      <AccountCard src={src} />
      {!replay && <OrderBook src={src} contract={inst} name={name} order={type === 'MKT' && L > 0 ? { side, lots: L } : null} mine={src.openOrders().filter(o => o.type === 'LMT').map(o => o.price!)} />}
      <OpenOrders src={src} t={trades} />
      <OrderHistory src={src} />
      <ClosedTrades src={src} charges={chargesInPnl} onCharges={onCharges} replay={replay} marks={marks} />
    </div>
  );
}

/** Balance, equity, margin in use and free, and where everything would be closed. */
export function AccountCard({ src }: { src: SimSource }) {
  const fx = src.fx, a = src.marginAccount(); if (!fx || !a) return null; const p = src.mk.A.pos.FUT as { q: number; avg: number } | undefined, held = p?.q ?? 0, V = fx.value, edge = a.used * fx.closeOut, k = fx.margin * fx.closeOut;
  // the price at which equity is half of the margin in use: balance + (price − avg) × q × V = |q| × price × V × margin × ½
  const call = held > 0 ? (p!.avg * held * V - a.balance) / (held * V * (1 - k)) : held < 0 ? (a.balance + p!.avg * -held * V) / (-held * V * (1 + k)) : null, level = a.used ? a.equity / a.used * 100 : null, row = (label: string, v: number, tip: string, cls = '') => <div title={tip}><dt>{label}</dt><dd className={'mono ' + cls}>{inr(v)}</dd></div>;
  return (<section className="card" aria-label="Account"><div className="head"><h2>Account</h2><span className="muted small mono" title="Fixed when this market was started: your balance does not move with the exchange rate">$1 = ₹{fx.rate}</span></div>
    <dl className="kv">{row('Balance', a.balance, 'Your capital and every closed trade, after commission')}{row('Equity', a.equity, 'Balance and the open position at the price now', a.equity < a.balance ? 'down' : a.equity > a.balance ? 'up' : '')}{row('Used margin', a.used, `${Math.round(fx.margin * 1e4) / 100}% of the position's value`)}{row('Free margin', a.free, 'Equity without the margin in use', a.free < 0 ? 'down' : '')}</dl>
    {level != null && <><div className="fx-level" role="img" aria-label={`Equity is ${Math.round(level)} percent of the margin in use; everything is closed below ${fx.closeOut * 100} percent`}><i className={level < fx.closeOut * 200 ? 'low' : ''} style={{ width: `${Math.min(100, level / 5)}%` }} /><b style={{ left: `${fx.closeOut * 20}%` }} /></div>
      <p className="note tight">Equity is <b className="mono">{Math.round(level).toLocaleString('en-IN')}%</b> of the margin in use. Below {fx.closeOut * 100}% ({inr(edge)}) everything is closed{call != null && call > 0 ? <>, at about <b className="mono">{Math.round(call).toLocaleString('en-IN')}</b></> : ''}.</p></>}
  </section>);
}
