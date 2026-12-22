// Side panel › Trade (R4): paper order ticket, positions, open orders and closed trades. SIM only.
import type { ArenaFeed } from '../core/arena/ArenaFeed';
import { marginOf } from '../core/arena/margin';
import { Depth, myPrices } from './Arena';
import { JOURNAL_ENTRY, rMultiple } from '../core/journal';
import { TradeMarks, marksText, type MarkBook } from './TradeMarks';
import { useEffect, useMemo, useState } from 'react';
import type { SimSource } from '../core/data/SimSource';
import type { OrderRequest } from '../core/data/DataSource';
import { f2, inr, sgn } from './format';
import { suggestLots } from '../core/calc/lots';
import { newPatchPoints, planPatch, sideOfTrade, type RiskPrefs } from '../core/patch';
import { NO_LIMITS, dayState, guardMessage, type DayLimits } from '../core/calc/guard';
import { openPnl } from '../core/calc/pnl';
import { ExitBoxes } from './ExitBoxes';
import { ExitAll, ExitControl, Filling, OrderHistory, WorkingOrder } from './Exits';
import type { Trades } from './tradeLines';
import type { DrawingSet } from '../chart/drawings';

export interface TicketPreset {
  kind: 'CE' | 'PE' | 'FUT'; strike: number; nonce: number;
  /** An order at a price of the chart (0.32.0): futures, waiting at that price. */
  type?: OType; price?: number;
  /** From a patch ("Trade this patch", 0.13.0): expiry, side, lots and a NIFTY-level target and stop. */
  exp?: number; side?: 1 | -1; lots?: number; niftyTarget?: number; niftyStop?: number; from?: string; patchEnd?: number;
}
type Kind = 'CE' | 'PE' | 'FUT';
export type OType = 'MKT' | 'LMT' | 'SL';

interface Props {
  src: SimSource; tickKey: number; canTrade: boolean; chargesInPnl: boolean;
  /** Drawings of this market: the patch of a trade gives its ₹ at target and stop (0.35.0). */
  ds: DrawingSet; onKind?: (k: Kind) => void; onTraded?: () => void;
  onCharges: (on: boolean) => void; preset: TicketPreset | null;
  /** Risk range for the lots suggestion (0.13.0). */
  risk: RiskPrefs;
  /** A competition with a live market (0.30.0): the order book, margins and the limits of a large role. */
  arena?: ArenaFeed | null;
  /** Why trading is off here, when it is (default: another device runs the market). */
  lockedText?: string;
  /** Daily guardrails (0.22.0). */
  dayLimits?: DayLimits;
  /** Bar Replay (0.27.0): this is the replay's own practice account. */
  replay?: boolean;
  /** Quick marks for the journal next to each closed trade (0.28.0). */
  marks?: MarkBook;
}

const num = (s: string) => { const v = Number(s.replace(/[,₹\s]/g, '')); return s.trim() !== '' && Number.isFinite(v) ? v : NaN; };
const sideWord = (s: number) => (s > 0 ? 'Buy' : 'Sell');
const lotsWord = (n: number) => `${n} lot${n === 1 ? '' : 's'}`;
const pnlClass = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

export function TradePanel({ src, ds, onKind, onTraded, tickKey, canTrade, chargesInPnl, onCharges, preset, risk, lockedText, dayLimits = NO_LIMITS, replay, marks, arena = null }: Props) {
  const [sending, setSending] = useState(false);                     // one order at a time: a second click while the first is on its way does nothing
  const [markId, setMarkId] = useState<number | null>(null);         // the closed trade whose marks are open (else the newest one not marked yet)
  const [guardAsk, setGuardAsk] = useState<string | null>(null);     // a daily limit is reached: ask before this order
  void tickKey;                                               // re-render on every market tick
  const expiries = src.expiryList();
  const [kind, setKind] = useState<Kind>('CE');
  useEffect(() => { onKind?.(kind); }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const [exp, setExp] = useState<number>(() => expiries[0]?.d ?? 0);
  const [strike, setStrike] = useState<number>(() => src.getOptionChain(0).atm);
  const [side, setSide] = useState<1 | -1>(1);
  const [lots, setLots] = useState('1');
  const [otype, setOtype] = useState<OType>('MKT');
  const [price, setPrice] = useState('');
  const [bracket, setBracket] = useState(false);
  const [bmode0, setBmode] = useState<'premium' | 'nifty'>('premium');
  const [tgt, setTgt] = useState('');
  const [stop, setStop] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; /** the card with the button that was pressed (0.30.1); without it the order ticket */ at?: 'pos' | 'ord' } | null>(null);
  const [patchEnd, setPatchEnd] = useState<number | null>(null);       // the patch's end, when the ticket came from a patch

  // an expiry that has passed drops out of the list: fall back to the nearest one
  const expOk = expiries.some(e => e.d === exp);
  useEffect(() => { if (!expOk && expiries[0]) setExp(expiries[0].d); }, [expOk]); // eslint-disable-line react-hooks/exhaustive-deps
  // a click on the option chain fills the ticket
  useEffect(() => {
    if (!preset) return;
    setOtype('MKT'); setPrice(''); setBracket(false); setTgt(''); setStop('');          // another contract: the price, target and stop typed for the last one are not for it (0.32.0)
    setKind(preset.kind); setStrike(preset.strike || src.getOptionChain(0).atm); setExp(preset.exp ?? expiries[0]?.d ?? exp); setSide(preset.side ?? 1); setMsg(null);
    if (preset.lots) setLots(String(preset.lots));
    setPatchEnd(preset.patchEnd ?? null);
    if (preset.type) { setOtype(preset.type); setPrice(preset.price != null ? String(preset.price) : ''); setBracket(false); setMsg({ ok: true, text: 'Filled from the chart: check the lots and place it.' }); }
    if (preset.niftyTarget != null || preset.niftyStop != null) {
      setOtype('MKT'); setBracket(true); setBmode('nifty');
      setTgt(preset.niftyTarget != null ? String(preset.niftyTarget) : ''); setStop(preset.niftyStop != null ? String(preset.niftyStop) : '');
      setMsg({ ok: true, text: `Filled from patch ${preset.from ?? ''}: check the order and place it. The fill links to that patch.` });
    }
  }, [preset?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const strikes = useMemo(() => (kind === 'FUT' ? [] : src.strikes(expOk ? exp : expiries[0]?.d ?? 0, 12)), [kind, exp, expOk, src, Math.round(src.getOptionChain(0).atm / 50)]); // eslint-disable-line react-hooks/exhaustive-deps
  const bmode = kind === 'FUT' ? 'premium' : bmode0, word = kind === 'FUT' ? 'price' : 'premium';      // futures: the price is the NIFTY level, there is nothing to choose
  const inst: OrderRequest['instrument'] = kind === 'FUT' ? { type: 'FUT' } : { type: kind, strike, expiry: exp };
  const q = src.quote(inst);
  const lotN = Math.floor(num(lots)), qty = (lotN > 0 ? lotN : 0) * src.lotSize;
  const expLabel = expiries.find(e => e.d === exp)?.label ?? '';
  const instName = kind === 'FUT' ? 'NIFTY SIM FUT' : `${strike.toLocaleString('en-IN')} ${kind} · ${expLabel}`;
  const entryRef = otype === 'LMT' ? num(price) : otype === 'SL' ? num(price) : side > 0 ? q.ask : q.bid;
  const spot = src.tick().spot;
  const bullish = kind === 'PE' ? side < 0 : side > 0;
  // futures and sold options need margin in a competition: what this order alone would need (a hedge lowers it)
  const need = arena && (kind === 'FUT' || side < 0) ? marginOf(kind === 'FUT' ? null : { K: strike, type: kind, prem: q.bid, value: S => src.mk.bsFull(S, strike, src.mk.T(exp), src.mk.iv(strike, S, exp), kind).p }, spot) * qty : 0;

  const check = (): string | null => {
    const most = src.maxLots; if (!(lotN >= 1 && lotN <= most)) return `Enter 1 to ${most.toLocaleString('en-IN')} lots.`;
    if (otype !== 'MKT' && !(num(price) > 0)) return otype === 'LMT' ? 'Enter a limit price.' : 'Enter a trigger price.';
    if (!bracket) return null;
    const t = num(tgt), s = num(stop);
    if (Number.isNaN(t) && Number.isNaN(s)) return 'Enter a target, a stop, or both (or turn the bracket off).';
    if (bmode === 'premium') {
      const e = entryRef;
      if (!Number.isNaN(t) && (side > 0 ? t <= e : t >= e)) return `The target ${word} must be ${side > 0 ? 'above' : 'below'} the entry (${f2(e)}).`;
      if (!Number.isNaN(s) && (side > 0 ? s >= e || s <= 0 : s <= e)) return `The stop ${word} must be ${side > 0 ? 'below' : 'above'} the entry (${f2(e)}).`;
    } else {
      if (!Number.isNaN(t) && (bullish ? t <= spot : t >= spot)) return `This trade gains when NIFTY ${bullish ? 'rises' : 'falls'}: the NIFTY target must be ${bullish ? 'above' : 'below'} ${f2(spot)}.`;
      if (!Number.isNaN(s) && (bullish ? s >= spot : s <= spot)) return `The NIFTY stop must be ${bullish ? 'below' : 'above'} ${f2(spot)}.`;
    }
    return null;
  };

  // Lots by risk (0.13.0): the most lots whose loss at the stop stays within your maximum, and within your balance.
  // Premium stop: exact (entry − stop) × lot size. NIFTY stop: the option model reprices the contract at that NIFTY level by 15:15.
  const riskLots = useMemo(() => {
    if (kind === 'FUT' || !bracket) return null;
    const s = num(stop); if (!(s > 0)) return null;
    const e = Number.isFinite(entryRef) ? entryRef : q.ask;
    if (bmode === 'premium') {
      if (side < 0 || !(s < e)) return null;
      const r = suggestLots({ entryPrem: e, slPrem: s, lotSize: src.lotSize, maxLoss: risk.maxLoss, minLoss: risk.minLoss, balance: src.getBalance().available, freezeQty: 1800 });
      return { lots: r.lots, risk: r.risk, inRange: r.inRange, by: r.bind, note: 'at the stop premium' };
    }
    const m = src.patchMarket(), g = src.mk.S.cursor as number, ps = sideOfTrade(kind, side > 0), dir = ps === 'long' ? 1 : -1;
    if ((s - spot) * dir >= 0) return null;
    const t = num(tgt), end = patchEnd != null && patchEnd > g ? patchEnd : newPatchPoints(ps, { g, p: spot }, risk.rr, m.day)[1].g;
    const r = planPatch({ side: ps, g0: g, g1: end, en: spot, tp: t > 0 ? t : spot + dir * Math.abs(spot - s) * risk.rr, sl: s }, { pid: '', contract: { type: kind, K: strike, exp, side: side > 0 ? 'buy' : 'sell' }, lots: null, inTrade: false }, m, risk);
    return { lots: r.lot.lots, risk: r.lot.risk, inRange: r.lot.inRange, by: r.lot.bind, note: `if NIFTY reaches ${f2(s)} by ${m.clock(end)}` };
  }, [kind, bracket, bmode, stop, tgt, side, strike, exp, tickKey, risk, patchEnd]); // eslint-disable-line react-hooks/exhaustive-deps

  const place = (force = false) => {
    const bad = check(); if (bad) { setMsg({ ok: false, text: bad }); return; }
    const g = guardMessage(dayLimits, day);
    if (g && !force) {
      if (dayLimits.rule === 'block') { setGuardAsk(null); setMsg({ ok: false, text: g + ' New orders are blocked for the rest of the day (Settings → General → Daily limits).' }); return; }
      setMsg(null); setGuardAsk(g); return;
    }
    setGuardAsk(null);
    const t = num(tgt), s = num(stop);
    const b = !bracket ? undefined : bmode === 'premium'
      ? { target: Number.isNaN(t) ? undefined : t, stop: Number.isNaN(s) ? undefined : s }
      : { niftyTarget: Number.isNaN(t) ? undefined : t, niftyStop: Number.isNaN(s) ? undefined : s };
    const req = { instrument: inst, side, lots: lotN, type: otype, price: otype === 'LMT' ? num(price) : undefined, trigger: otype === 'SL' ? num(price) : undefined, source: 'Ticket', bracket: b } as const;
    if (src.multi) {                                            // Multiplayer (0.21.1): the gatekeeper fills it at its price
      if (sending) return; setSending(true); setMsg({ ok: true, text: 'Sending the order…' });
      void src.placeRemote(req).then(r => {
        setSending(false); if (arena) { setMsg({ ok: r.ok, text: r.ok ? `${sideWord(side)} ${lotsWord(lotN)} ${instName}: ${r.message ?? 'done.'}` : r.message || 'The order was not placed.' }); return; }
        const px = src.mk.A.trades[0]?.px as number | undefined;
        setMsg(r.ok ? { ok: true, text: `${sideWord(side)} ${lotsWord(lotN)} ${instName}: ${otype === 'MKT' ? `filled${px != null ? ' at ' + px.toFixed(2) : ''}` : 'order placed'} (Multiplayer).` } : { ok: false, text: r.message || 'The order was not placed.' });
      });
      return;
    }
    const r = src.placeOrder(req);
    setMsg(r.ok ? { ok: true, text: `${sideWord(side)} ${lotsWord(lotN)} ${instName}: ${otype === 'MKT' ? 'filled' : 'order placed'}.` } : { ok: false, text: r.message || 'The order was not placed.' });
  };

  const trades: Trades = { src, ds, m: src.patchMarket(), risk, can: canTrade };
  const positions = src.positionsDetailed();
  const orders = src.openOrders();
  const closed = src.closedTrades();
  const net = (c: { gross: number; charges: number | null }) => c.gross - (chargesInPnl && c.charges != null ? c.charges : 0);
  const pnlOf = (p: (typeof positions)[number]) => openPnl(p, chargesInPnl);   // 0.26.0: the same ₹ as the chart line and the monitor
  const sayPos = (text: string, bad: boolean) => setMsg(m => (text ? { ok: !bad, text, at: 'pos' } : m?.at === 'pos' ? null : m));
  const rowPnl = (p: (typeof positions)[number]) => (p.type === 'FUT' ? p.pnl : pnlOf(p));      // futures: (price − entry) × quantity, as it can be worked out by hand (0.35.0)
  const openTotal = positions.reduce((a, p) => a + pnlOf(p), 0);
  const closedPnl = closed.reduce((a, c) => a + net(c), 0);
  const wins = closed.filter(c => net(c) > 0).length;
  const anyFut = closed.some(c => c.charges == null);
  // the newest trade's marks stay open until both are set (entry type and rules); a click on another trade's marks opens those
  const e0 = marks && closed[0] ? marks.journal.entries[marks.idOf(closed[0])] : undefined;
  const openMark = markId ?? (marks && closed[0] && !(e0?.entryCl && e0.rulesFollowed != null) ? closed[0].id : null);
  useEffect(() => setMarkId(null), [closed[0]?.id, src]); // eslint-disable-line react-hooks/exhaustive-deps
  const bal = src.getBalance().available;
  const day = dayState(dayLimits, { day: src.dayStamp(), closed, open: positions, chargesInPnl });

  return (
    <div className="trade">
      <section className="card ticket" aria-label="Paper order ticket">
        <div className="head"><h2>{replay ? 'Replay order' : 'Paper order'}</h2><span className={'pill sim' + (replay ? ' rp' : src.multi ? ' multi' : '')}>{replay ? 'REPLAY' : src.multi ? 'MULTI' : 'SIM'}</span></div>
        {replay && <p className="note tight">This replay's own practice account. Your live paper account is not touched. Orders fill at the last candle shown; targets and stops are played minute by minute.</p>}
        {!canTrade && <p className="note warn-note">{lockedText ?? 'This market is running on another device. Take it over to trade here.'}</p>}
        <fieldset disabled={!canTrade}>
          <div className="seg full" role="group" aria-label="Instrument">
            {(['CE', 'PE', 'FUT'] as Kind[]).map(k => <button key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{k}</button>)}
          </div>
          {kind !== 'FUT' && (
            <div className="t-grid">
              <label>Expiry<select value={exp} onChange={e => setExp(Number(e.target.value))}>{expiries.map(e => <option key={e.d} value={e.d}>{e.label}</option>)}</select></label>
              <label>Strike<select value={strike} onChange={e => setStrike(Number(e.target.value))}>
                {(strikes.includes(strike) ? strikes : [...strikes, strike].sort((a, b) => a - b)).map(k => <option key={k} value={k}>{k.toLocaleString('en-IN')}</option>)}
              </select></label>
            </div>
          )}
          <div className="quote-line mono"><span>LTP <b>{f2(q.ltp)}</b></span><span className="muted">Bid {f2(q.bid)} · Ask {f2(q.ask)}</span></div>
          <div className="t-grid">
            <div className="seg buy-sell" role="group" aria-label="Side">
              <button className={side > 0 ? 'on buy' : ''} aria-pressed={side > 0} onClick={() => setSide(1)}>Buy</button>
              <button className={side < 0 ? 'on sell' : ''} aria-pressed={side < 0} onClick={() => setSide(-1)}>Sell</button>
            </div>
            <label className="lots">Lots<input inputMode="numeric" value={lots} onChange={e => setLots(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-describedby="qty-note" /></label>
          </div>
          <p className="note tight" id="qty-note">{qty.toLocaleString('en-IN')} qty ({src.lotSize} per lot)</p>
          <div className="seg full" role="group" aria-label="Order type">
            {([['MKT', 'Market'], ['LMT', 'Limit'], ['SL', 'Stop']] as [OType, string][]).map(([t, l]) => <button key={t} className={otype === t ? 'on' : ''} aria-pressed={otype === t} onClick={() => setOtype(t)}>{l}</button>)}
          </div>
          {otype !== 'MKT' && <label className="field wide">{otype === 'LMT' ? 'Limit price' : 'Trigger price'}<input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></label>}
          <label className="check"><input type="checkbox" checked={bracket} onChange={e => setBracket(e.target.checked)} /> Add target and stop (bracket)</label>
          {bracket && (<>
            {kind !== 'FUT' && <div className="seg full" role="group" aria-label="Bracket levels">
              <button className={bmode === 'premium' ? 'on' : ''} aria-pressed={bmode === 'premium'} onClick={() => setBmode('premium')}>Premium</button>
              <button className={bmode === 'nifty' ? 'on' : ''} aria-pressed={bmode === 'nifty'} onClick={() => setBmode('nifty')}>NIFTY level</button>
            </div>}
            <div className="t-grid">
              <label>Target<input inputMode="decimal" value={tgt} onChange={e => setTgt(e.target.value)} placeholder={bmode === 'nifty' ? 'NIFTY' : word} /></label>
              <label>Stop<input inputMode="decimal" value={stop} onChange={e => setStop(e.target.value)} placeholder={bmode === 'nifty' ? 'NIFTY' : word} /></label>
            </div>
          </>)}
          {riskLots && (
            <p className={'note tight risk-lots' + (riskLots.inRange ? '' : ' warn-t')}>
              <span>By your risk {inr(risk.minLoss)}–{inr(risk.maxLoss).replace('₹', '')}: <b>{riskLots.lots} lots</b>, loss about {inr(riskLots.risk)} {riskLots.note}{riskLots.by === 'paise' ? ' (limited by the balance)' : ''}{riskLots.inRange ? '' : ' · outside your range'}</span>
              {riskLots.lots > 0 && String(riskLots.lots) !== lots && <button className="btn small" onClick={() => setLots(String(riskLots.lots))}>Use {riskLots.lots}</button>}
            </p>
          )}
          {arena && kind === 'FUT' && <Depth dep={arena.view.dep} mine={myPrices(arena)} />}
          <p className="note tight">{kind !== 'FUT' && side > 0 ? `Premium about ${inr((Number.isFinite(entryRef) ? entryRef : q.ask) * qty)} · ` : arena && need > 0 ? <>Margin about <b className="mono">{inr(need)}</b> · </> : ''}Available {inr(bal)}{arena?.bal?.take != null && (src.canExitPart ? <> · <span title="A larger order is not refused: the lots beyond this number fill more slowly">{arena.bal.take} lots fill at once, more a little slower</span></> : <> · at market up to {arena.bal.take} futures lots now</>)}</p>
          {day.on && (
            <p className={'note tight day-line' + (day.lossHit || day.tradesHit ? ' hit' : '')} role="status">
              Today: <b className={'mono ' + pnlClass(day.pnl)}>{inr(day.pnl)}</b>{dayLimits.maxLoss > 0 && <> of −{inr(dayLimits.maxLoss)}</>}
              {dayLimits.maxTrades > 0 && <> · <b className="mono">{day.trades}</b> of {dayLimits.maxTrades} trades</>}
              {(day.lossHit || day.tradesHit) && <> · <b>limit reached</b></>}
            </p>)}
          {guardAsk && (
            <div className="guard-ask" role="alertdialog" aria-label="Daily limit reached">
              <p>{guardAsk} Your rule says stop for today.</p>
              <div className="row-gap tight">
                <button className="btn primary" onClick={() => { setGuardAsk(null); setMsg({ ok: true, text: 'Stopped for today. Your limit worked.' }); }}>Stop for today</button>
                <button className="btn danger" onClick={() => place(true)}>Place anyway</button>
              </div>
            </div>)}
          <button className={'btn place ' + (side > 0 ? 'buy' : 'sell')} disabled={sending} onClick={() => place()}>{sending ? 'Sending… ' : ''}{sideWord(side)} {lotsWord(lotN > 0 ? lotN : 0)} · {kind === 'FUT' ? 'FUT' : `${strike.toLocaleString('en-IN')} ${kind}`}</button>
        </fieldset>
        {msg && !msg.at && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{msg.text}</p>}
      </section>

      <section className="card" aria-label="Open positions">
        <div className="head"><h2>Positions</h2>{positions.length > 0 && <span className="pos-total"><small className="muted">{chargesInPnl ? 'after charges' : 'before charges'}</small> <span className={'mono ' + pnlClass(openTotal)}>{inr(openTotal)}</span></span>}</div>
        {!positions.length ? <p className="note">No open positions.</p> : positions.map(p => (
          <div className="t-row" key={p.key}>
            <div><b>{p.name}</b><br /><small className="muted mono">{p.qty > 0 ? 'Long' : 'Short'} {lotsWord(Math.abs(p.lots))} · {f2(p.avg)} → {f2(p.ltp)}</small></div>
            <div className="t-right" title={p.type === 'FUT' ? `(${f2(p.ltp)} − ${f2(p.avg)}) × ${p.qty.toLocaleString('en-IN')}${chargesInPnl ? `; after charges ${inr(openPnl(p, true))}` : ''}` : undefined}><span className={'mono ' + pnlClass(rowPnl(p))}>{inr(rowPnl(p))}</span><br /><small className={'mono ' + pnlClass(p.pts)} title={p.type === 'FUT' ? 'Points' : 'Premium points'}>{p.type === 'FUT' ? 'pts' : 'prem'} {sgn(p.pts)}</small></div>
            <ExitControl key={'e' + p.key + (p.n ?? '')} t={trades} x={p} disabled={sending} onSay={sayPos} onChanged={() => onTraded?.()} />
            <Filling t={trades} x={p} onSay={sayPos} onChanged={() => onTraded?.()} />
            <ExitBoxes key={p.key + (p.n ?? '')} t={trades} x={p} onSay={sayPos} onChanged={() => onTraded?.()} />
          </div>
        ))}
        <ExitAll t={trades} positions={positions.length} waiting={orders.filter(o => !o.exit).length} onSay={sayPos} onChanged={() => onTraded?.()} />
        {msg?.at === 'pos' && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{msg.text}</p>}
      </section>

      <section className="card" aria-label="Open orders">
        <div className="head"><h2>Open orders</h2><span className="muted">{orders.length || ''}</span></div>
        {!orders.length ? <p className="note">No open orders.</p> : orders.map(o => (o.working ? <WorkingOrder key={o.id} t={trades} o={o} onSay={(text, bad) => setMsg({ ok: !bad, text, at: 'ord' })} /> :
          <div className="t-row" key={o.id}>
            <div><b>{o.exit ? 'Exit' : sideWord(o.side)} {lotsWord(o.qty / src.lotSize)}</b> <span className="muted">{o.name}</span><br />
              <small className="muted mono">{o.type === 'LMT' ? `${o.exit ? 'Target' : 'Limit'} ${f2(o.price!)}` : o.type === 'SL' ? `Stop ${f2(o.trigger!)}` : `At NIFTY ${f2(o.level!)}`}{o.exit ? ' · bracket' : ''}</small></div>
            <button className="btn small" disabled={!canTrade} onClick={() => { if (src.multi) void src.cancelRemote(o.id).then(r => { if (!r.ok) setMsg({ ok: false, text: r.message || 'Not cancelled.', at: 'ord' }); }); else src.cancelOrder(o.id); }}>Cancel</button>
          </div>
        ))}
        {msg?.at === 'ord' && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{msg.text}</p>}
      </section>

      <OrderHistory src={src} />

      <section className="card" aria-label="Closed trades">
        <div className="head"><h2>Closed trades</h2>
          <label className="check small"><input type="checkbox" checked={chargesInPnl} onChange={e => onCharges(e.target.checked)} /> After charges</label></div>
        {!closed.length ? <p className="note">No closed trades yet. Every closed paper trade is listed here with its result.</p> : (<>
          <p className="note tight">{closed.length} trade{closed.length === 1 ? '' : 's'} · {wins} in profit · total <b className={pnlClass(closedPnl)}>{inr(closedPnl)}</b>{chargesInPnl ? ' after charges' : ' before charges'}</p>
          {closed.slice(0, 20).map(c => { const jid = marks ? marks.idOf(c) : 0, je = marks?.journal.entries[jid], r = rMultiple(c, { ...JOURNAL_ENTRY.defaults(), plannedSlPts: je?.plannedSlPts ?? marks?.stops[jid] ?? null }); return (
            <div className="t-row" key={c.id}>
              <div><b>{c.name}</b><br /><small className="muted mono">{c.dir > 0 ? 'Long' : 'Short'} {lotsWord(c.lots)} · {f2(c.entry)} → {f2(c.exit)} · {c.closedAt}</small>
                {c.exitWhy && c.exitWhy !== 'Manual exit' && <><br /><small className="muted">{c.exitWhy}</small></>}</div>
              <div className="t-right"><span className={'mono ' + pnlClass(net(c))}>{inr(net(c))}</span><br /><small className={'mono ' + pnlClass(c.pts)} title={c.inst?.type === 'FUT' ? 'Points' : 'Premium points'}>{c.inst?.type === 'FUT' ? 'pts' : 'prem'} {sgn(c.pts)}</small>
                {r != null && <><br /><small className={'mono ' + pnlClass(r)} title="NIFTY points ÷ the stop planned at entry">{sgn(r)}R</small></>}</div>
              {marks && (openMark === c.id ? <TradeMarks id={jid} book={marks} />
                : <span className="tm"><button className={'link-btn tm-tag' + (marksText(je) ? '' : ' muted')} onClick={() => setMarkId(c.id)} title="Change the entry type or the rules mark">{marksText(je) || 'Mark setup'}</button>
                    {marksText(je) && <button className="link-btn" onClick={() => marks.onReview(jid)} title="The full review in the Journal">Review</button>}</span>)}
            </div>); })}
          {anyFut && chargesInPnl && <p className="note">Older futures trades are listed without charges: they are counted since version 0.30.0.</p>}
        </>)}
        <p className="note">{replay ? 'Trades of this replay.' : 'Paper trading in the simulated market.'} Charges follow Zerodha's rates. Results here do not prove an edge in the real market.</p>
      </section>
    </div>
  );
}
