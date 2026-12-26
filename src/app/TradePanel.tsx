// Side panel › Trade (R4): paper order ticket, positions, open orders and closed trades. SIM only.
import { bare, moneyText } from '../core/money';
import type { ArenaFeed } from '../core/arena/ArenaFeed';
import { marginOf } from '../core/arena/margin';
import { myPrices } from './Arena';
import { OrderBook } from './Market';
import type { MarkBook } from './TradeMarks';
import { ClosedTrades, OpenOrders } from './TradeLists';
import { useEffect, useMemo, useState } from 'react';
import type { SimSource } from '../core/data/SimSource';
import type { OrderRequest } from '../core/data/DataSource';
import type { RealQuote } from '../core/real/market';
import { f2, inr } from './format';
import { suggestLots } from '../core/calc/lots';
import { newPatchPoints, planPatch, sideOfTrade, type RiskPrefs } from '../core/patch';
import { NO_LIMITS, dayState, guardMessage, type DayLimits } from '../core/calc/guard';
import { SettleNote } from './SettleNote';
import { OrderHistory } from './Exits';
import { FeeEstimate } from './Charges';
import { AutoPatchSwitch, PositionsCard, type AutoPatch } from './Positions';
import type { Trades } from './tradeLines';
import type { DrawingSet } from '../chart/drawings';
import { sound } from './sound';

export interface TicketPreset {
  kind: 'CE' | 'PE' | 'FUT'; strike: number; nonce: number;
  /** An order at a price of the chart (0.32.0): futures, waiting at that price. */
  type?: OType; price?: number;
  /** From a patch ("Trade this patch", 0.13.0): expiry, side, lots and a NIFTY-level target and stop. */
  exp?: number; side?: 1 | -1; lots?: number; niftyTarget?: number; niftyStop?: number; from?: string; patchEnd?: number;
  /** For the paper account on real prices (0.58.0): never for the market that goes on behind it, nor the other way round. */ real?: true;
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
  /** A trade that fills gets its patch on the chart by itself (0.40.0). */
  autoPatch: AutoPatch;
  /** Paper trading on real prices (0.58.0): options only. onContract: the one in the ticket, whose price has to come. */
  real?: { onContract: (key: string | null) => void } | null;
}

const num = (s: string) => { const v = Number(s.replace(/[,₹\s]/g, '')); return s.trim() !== '' && Number.isFinite(v) ? v : NaN; };
const sideWord = (s: number) => (s > 0 ? 'Buy' : 'Sell');
const lotsWord = (n: number) => `${n} lot${n === 1 ? '' : 's'}`;
const pnlClass = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

export function TradePanel({ src, ds, onKind, onTraded, tickKey, canTrade, chargesInPnl, onCharges, preset, risk, lockedText, dayLimits = NO_LIMITS, replay, marks, arena = null, autoPatch, real = null }: Props) {
  const [sending, setSending] = useState(false);                     // one order at a time: a second click while the first is on its way does nothing
  const [guardAsk, setGuardAsk] = useState<string | null>(null);     // a daily limit is reached: ask before this order
  void tickKey;                                               // re-render on every market tick
  const expiries = src.expiryList();
  const [kind, setKind] = useState<Kind>('CE');
  useEffect(() => { onKind?.(kind); }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const [exp, setExp] = useState<number>(() => expiries[0]?.d ?? 0);
  const [strike, setStrike] = useState<number>(() => src.getOptionChain(0).atm);
  const chosen = kind === 'FUT' ? null : `${exp}|${strike}|${kind}`, watch = real?.onContract; useEffect(() => { watch?.(chosen); return () => watch?.(null); }, [chosen, !watch]); // eslint-disable-line react-hooks/exhaustive-deps
  const [side, setSide] = useState<1 | -1>(1);
  const [lots, setLots] = useState('1');
  const [otype, setOtype] = useState<OType>('MKT');
  const [price, setPrice] = useState('');
  const [bracket, setBracket] = useState(false);
  const [bmode0, setBmode] = useState<'premium' | 'nifty'>('premium');
  const [tgt, setTgt] = useState('');
  const [stop, setStop] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (msg && !msg.ok) sound('rejected'); }, [msg]);      // also what the ticket refuses by itself (0.38.0)
  const [patchEnd, setPatchEnd] = useState<number | null>(null);       // the patch's end, when the ticket came from a patch

  // an expiry that has passed drops out of the list: fall back to the nearest one. After a jump of months in a replay the chosen strike can be far away from the price as well: then at the money (0.59.0)
  const expOk = expiries.some(e => e.d === exp);
  useEffect(() => { if (!expOk && expiries[0]) { const e = expiries[0].d; setExp(e); if (!src.strikes(e, 12).includes(strike)) setStrike(src.getOptionChain(0).atm); } }, [expOk]); // eslint-disable-line react-hooks/exhaustive-deps
  // a click on the option chain fills the ticket
  useEffect(() => {
    if (!preset) return;
    setOtype('MKT'); setPrice(''); setBracket(false); setTgt(''); setStop('');          // another contract: the price, target and stop typed for the last one are not for it (0.32.0)
    setKind(preset.kind); setStrike(preset.strike || src.getOptionChain(0).atm); setExp(preset.exp ?? expiries[0]?.d ?? exp); setSide(preset.side ?? 1); setMsg(null);
    if (preset.lots) setLots(String(preset.lots));
    setPatchEnd(preset.patchEnd ?? null);
    if (preset.type) { setOtype(preset.type); setPrice(preset.price != null ? String(preset.price) : ''); setBracket(false); setMsg({ ok: true, text: 'Filled from the chart: check the lots and place it.' }); }
    if (preset.from != null || preset.niftyTarget != null || preset.niftyStop != null) {
      setOtype('MKT'); if (preset.niftyTarget != null || preset.niftyStop != null) { setBracket(true); setBmode('nifty'); setTgt(preset.niftyTarget != null ? String(preset.niftyTarget) : ''); setStop(preset.niftyStop != null ? String(preset.niftyStop) : ''); }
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
  // futures and sold options need margin. In a competition: what this order alone would need (a hedge lowers it). In SIM and in a replay (0.65.0): what it adds to the margin of the whole account
  const need = arena && (kind === 'FUT' || side < 0) ? marginOf(kind === 'FUT' ? null : { K: strike, type: kind, prem: q.bid, value: S => src.mk.bsFull(S, strike, src.mk.T(exp), src.mk.iv(strike, S, exp), kind).p }, spot) * qty : 0;

  const asks = kind === 'FUT' || side < 0 || (src.marginUse()?.need ?? 0) > 0 ? src.asks({ instrument: inst, side, lots: lotN, type: otype, price: num(price), trigger: num(price) }) : null, ties = arena ? need : kind === 'FUT' || side < 0 ? asks?.need ?? 0 : 0;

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
    const t = num(tgt), end = patchEnd != null && patchEnd > g ? patchEnd : newPatchPoints(ps, { g, p: spot }, risk.rr, m.day, m.stop, m.dayLen, m.most)[1].g;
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
  const held = positions.find(p => (kind === 'FUT' ? p.type === 'FUT' : p.type === kind && p.K === strike && p.exp === exp)), closes = !!held && Math.sign(held.qty) === -side && qty <= Math.abs(held.qty);      // this order only makes a position smaller
  const closed = src.closedTrades();
  const bal = src.getBalance().available;
  const day = dayState(dayLimits, { day: src.dayStamp(), closed, open: positions, chargesInPnl });

  return (
    <div className="trade">
      <section className="card ticket" aria-label="Paper order ticket">
        <div className="head"><h2>{replay ? 'Replay order' : 'Paper order'}</h2><span className={'pill sim' + (replay ? ' rp' : src.multi ? ' multi' : real ? ' paper' : '')}>{replay ? 'REPLAY' : src.multi ? 'MULTI' : real ? 'PAPER' : 'SIM'}</span></div>
        {real && <p className="note tight tk-note">Prices of the exchange, paper money. Nothing goes to a broker.</p>}
        {replay && <p className="note tight tk-note">This replay's own practice account. Your live paper account is not touched. Orders fill at the price shown; targets and stops follow the candle as it forms.</p>}
        {!canTrade && <p className="note warn-note">{lockedText ?? 'This market is running on another device. Take it over to trade here.'}</p>}
        {arena?.acct?.wind != null && <p className="note warn-note">The Master took your role back. Here you can only close your open positions; then your Retail account starts with {inr(arena.acct.wind)}.</p>}
        <fieldset disabled={!canTrade}>
          <div className="seg full" role="group" aria-label="Instrument">
            {((real ? ['CE', 'PE'] : ['CE', 'PE', 'FUT']) as Kind[]).map(k => <button key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{k}</button>)}
          </div>
          {kind !== 'FUT' && (
            <div className="t-grid">
              <label>Expiry<select value={exp} onChange={e => setExp(Number(e.target.value))}>{expiries.map(e => <option key={e.d} value={e.d}>{e.label}</option>)}</select></label>
              <label>Strike<select value={strike} onChange={e => setStrike(Number(e.target.value))}>
                {(strikes.includes(strike) ? strikes : [...strikes, strike].sort((a, b) => a - b)).map(k => <option key={k} value={k}>{k.toLocaleString('en-IN')}</option>)}
              </select></label>
            </div>
          )}
          <div className="quote-line mono"><span>LTP <b>{f2(q.ltp)}</b></span><span className="muted">{real && (q as RealQuote).made ? 'Worked out: no price of the exchange yet' : <>Bid {f2(q.bid)} · Ask {f2(q.ask)}</>}</span></div>
          {kind !== 'FUT' && <SettleNote src={src} exp={exp} real={!!real} />}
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
          <AutoPatchSwitch a={autoPatch} />
          {riskLots && (
            <p className={'note tight risk-lots' + (riskLots.inRange ? '' : ' warn-t')}>
              <span>By your risk {inr(risk.minLoss)}–{bare(risk.maxLoss)}: <b>{riskLots.lots} lots</b>, loss about {inr(riskLots.risk)} {riskLots.note}{riskLots.by === 'paise' ? ` (limited by the ${side < 0 ? 'margin' : 'balance'})` : ''}{riskLots.inRange ? '' : ' · outside your range'}</span>
              {riskLots.lots > 0 && String(riskLots.lots) !== lots && <button className="btn small" onClick={() => setLots(String(riskLots.lots))}>Use {riskLots.lots}</button>}
            </p>
          )}
          <p className="note tight">{kind !== 'FUT' && side > 0 ? `Premium about ${inr((Number.isFinite(entryRef) ? entryRef : q.ask) * qty)} · ` : ties > 0 ? <span title={arena ? undefined : 'What this order adds to the margin of your whole account. A bought option beside a sold one lowers it.'}>Margin about <b className={'mono' + (asks && !asks.ok ? ' down' : '')}>{inr(ties)}</b> · </span> : ''}Available {inr(bal)}{asks && asks.frees > 0.5 && !closes ? <span title="It protects what you sold, so less margin is needed"> · frees about <b className="mono">{inr(asks.frees)}</b> of margin</span> : ''}{asks && ties > 0 ? (asks.most < 200 ? <span className={asks.ok ? undefined : 'down'}>{asks.most ? `, enough for ${lotsWord(asks.most)}` : ', not enough for one lot'}</span> : '') : ''}{arena?.bal?.take != null && (src.canExitPart ? <> · <span title="A larger order is not refused: the lots beyond this number fill more slowly">{arena.bal.take} lots fill at once, more a little slower</span></> : <> · at market up to {arena.bal.take} futures lots now</>)}</p>
          <FeeEstimate kind={kind} side={side} value={(Number.isFinite(entryRef) ? entryRef : q.ltp) * qty} rates={src.rates} closing={closes} />
          {day.on && (
            <p className={'note tight day-line' + (day.lossHit || day.tradesHit ? ' hit' : '')} role="status">
              Today: <b className={'mono ' + pnlClass(day.pnl)}>{inr(day.pnl)}</b>{dayLimits.maxLoss > 0 && <> of −{inr(dayLimits.maxLoss)}</>}
              {dayLimits.maxTrades > 0 && <> · <b className="mono">{day.trades}</b> of {dayLimits.maxTrades} trades</>}
              {(day.lossHit || day.tradesHit) && <> · <b>limit reached</b></>}
            </p>)}
          {guardAsk && (
            <div className="guard-ask" role="alertdialog" aria-label="Daily limit reached">
              <p>{moneyText(guardAsk)} Your rule says stop for today.</p>
              <div className="row-gap tight">
                <button className="btn primary" onClick={() => { setGuardAsk(null); setMsg({ ok: true, text: 'Stopped for today. Your limit worked.' }); }}>Stop for today</button>
                <button className="btn danger" onClick={() => place(true)}>Place anyway</button>
              </div>
            </div>)}
          <button className={'btn place ' + (side > 0 ? 'buy' : 'sell')} disabled={sending} onClick={() => place()}>{sending ? 'Sending… ' : ''}{sideWord(side)} {lotsWord(lotN > 0 ? lotN : 0)} · {kind === 'FUT' ? 'FUT' : `${strike.toLocaleString('en-IN')} ${kind}`}</button>
        </fieldset>
        {msg && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{moneyText(msg.text)}</p>}
      </section>

      {!replay && <OrderBook src={src} contract={inst} name={kind === 'FUT' ? 'Futures' : `${strike.toLocaleString('en-IN')} ${kind}`} order={otype === 'MKT' && lotN > 0 ? { side, lots: lotN } : null} rest={real ? 'they pay the last of these prices' : undefined}
        mine={arena && kind === 'FUT' ? myPrices(arena) : src.openOrders().filter(o => o.type === 'LMT' && !o.off && o.key === src.mk.ikey(inst.type === 'FUT' ? inst : { type: inst.type, K: inst.strike, exp: inst.expiry })).map(o => o.price!)} />}

      <PositionsCard t={trades} arena={arena} charges={chargesInPnl} sending={sending} onChanged={() => onTraded?.()} />

      <OpenOrders src={src} t={trades} />

      <OrderHistory src={src} />

      <ClosedTrades src={src} charges={chargesInPnl} onCharges={onCharges} replay={replay} marks={marks} real={!!real} />
    </div>
  );
}
