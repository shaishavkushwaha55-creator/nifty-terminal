// Side panel › Trade (R4): paper order ticket, positions, open orders and closed trades. SIM only.
import { useEffect, useMemo, useState } from 'react';
import type { SimSource } from '../core/data/SimSource';
import type { OrderRequest } from '../core/data/DataSource';
import { f2, inr } from './format';

export interface TicketPreset { kind: 'CE' | 'PE'; strike: number; nonce: number }
type Kind = 'CE' | 'PE' | 'FUT';
type OType = 'MKT' | 'LMT' | 'SL';

interface Props {
  src: SimSource; tickKey: number; canTrade: boolean; chargesInPnl: boolean;
  onCharges: (on: boolean) => void; preset: TicketPreset | null;
}

const num = (s: string) => { const v = Number(s.replace(/[,₹\s]/g, '')); return s.trim() !== '' && Number.isFinite(v) ? v : NaN; };
const sideWord = (s: number) => (s > 0 ? 'Buy' : 'Sell');
const lotsWord = (n: number) => `${n} lot${n === 1 ? '' : 's'}`;
const pnlClass = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

export function TradePanel({ src, tickKey, canTrade, chargesInPnl, onCharges, preset }: Props) {
  void tickKey;                                               // re-render on every market tick
  const expiries = src.expiryList();
  const [kind, setKind] = useState<Kind>('CE');
  const [exp, setExp] = useState<number>(() => expiries[0]?.d ?? 0);
  const [strike, setStrike] = useState<number>(() => src.getOptionChain(0).atm);
  const [side, setSide] = useState<1 | -1>(1);
  const [lots, setLots] = useState('1');
  const [otype, setOtype] = useState<OType>('MKT');
  const [price, setPrice] = useState('');
  const [bracket, setBracket] = useState(false);
  const [bmode, setBmode] = useState<'premium' | 'nifty'>('premium');
  const [tgt, setTgt] = useState('');
  const [stop, setStop] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // an expiry that has passed drops out of the list: fall back to the nearest one
  const expOk = expiries.some(e => e.d === exp);
  useEffect(() => { if (!expOk && expiries[0]) setExp(expiries[0].d); }, [expOk]); // eslint-disable-line react-hooks/exhaustive-deps
  // a click on the option chain fills the ticket
  useEffect(() => {
    if (!preset) return;
    setKind(preset.kind); setStrike(preset.strike); setExp(expiries[0]?.d ?? exp); setSide(1); setMsg(null);
  }, [preset?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const strikes = useMemo(() => (kind === 'FUT' ? [] : src.strikes(expOk ? exp : expiries[0]?.d ?? 0, 12)), [kind, exp, expOk, src, Math.round(src.getOptionChain(0).atm / 50)]); // eslint-disable-line react-hooks/exhaustive-deps
  const inst: OrderRequest['instrument'] = kind === 'FUT' ? { type: 'FUT' } : { type: kind, strike, expiry: exp };
  const q = src.quote(inst);
  const lotN = Math.floor(num(lots)), qty = (lotN > 0 ? lotN : 0) * src.lotSize;
  const expLabel = expiries.find(e => e.d === exp)?.label ?? '';
  const instName = kind === 'FUT' ? 'NIFTY SIM FUT' : `${strike.toLocaleString('en-IN')} ${kind} · ${expLabel}`;
  const entryRef = otype === 'LMT' ? num(price) : otype === 'SL' ? num(price) : side > 0 ? q.ask : q.bid;
  const spot = src.tick().spot;
  const bullish = kind === 'PE' ? side < 0 : side > 0;

  const check = (): string | null => {
    if (!(lotN >= 1 && lotN <= 200)) return 'Enter 1 to 200 lots.';
    if (otype !== 'MKT' && !(num(price) > 0)) return otype === 'LMT' ? 'Enter a limit price.' : 'Enter a trigger price.';
    if (!bracket) return null;
    const t = num(tgt), s = num(stop);
    if (Number.isNaN(t) && Number.isNaN(s)) return 'Enter a target, a stop, or both (or turn the bracket off).';
    if (bmode === 'premium') {
      const e = entryRef;
      if (!Number.isNaN(t) && (side > 0 ? t <= e : t >= e)) return `The target premium must be ${side > 0 ? 'above' : 'below'} the entry (${f2(e)}).`;
      if (!Number.isNaN(s) && (side > 0 ? s >= e || s <= 0 : s <= e)) return `The stop premium must be ${side > 0 ? 'below' : 'above'} the entry (${f2(e)}).`;
    } else {
      if (!Number.isNaN(t) && (bullish ? t <= spot : t >= spot)) return `This trade gains when NIFTY ${bullish ? 'rises' : 'falls'}: the NIFTY target must be ${bullish ? 'above' : 'below'} ${f2(spot)}.`;
      if (!Number.isNaN(s) && (bullish ? s >= spot : s <= spot)) return `The NIFTY stop must be ${bullish ? 'below' : 'above'} ${f2(spot)}.`;
    }
    return null;
  };

  const place = () => {
    const bad = check(); if (bad) { setMsg({ ok: false, text: bad }); return; }
    const t = num(tgt), s = num(stop);
    const b = !bracket ? undefined : bmode === 'premium'
      ? { target: Number.isNaN(t) ? undefined : t, stop: Number.isNaN(s) ? undefined : s }
      : { niftyTarget: Number.isNaN(t) ? undefined : t, niftyStop: Number.isNaN(s) ? undefined : s };
    const r = src.placeOrder({ instrument: inst, side, lots: lotN, type: otype, price: otype === 'LMT' ? num(price) : undefined, trigger: otype === 'SL' ? num(price) : undefined, source: 'Ticket', bracket: b });
    setMsg(r.ok ? { ok: true, text: `${sideWord(side)} ${lotsWord(lotN)} ${instName}: ${otype === 'MKT' ? 'filled' : 'order placed'}.` } : { ok: false, text: r.message || 'The order was not placed.' });
  };

  const positions = src.positionsDetailed();
  const orders = src.openOrders();
  const closed = src.closedTrades();
  const net = (c: { gross: number; charges: number | null }) => c.gross - (chargesInPnl && c.charges != null ? c.charges : 0);
  const openPnl = positions.reduce((a, p) => a + p.pnl, 0);
  const closedPnl = closed.reduce((a, c) => a + net(c), 0);
  const wins = closed.filter(c => net(c) > 0).length;
  const anyFut = closed.some(c => c.charges == null);
  const bal = src.getBalance().available;

  return (
    <div className="trade">
      <section className="card ticket" aria-label="Paper order ticket">
        <div className="head"><h2>Paper order</h2><span className="pill sim">SIM</span></div>
        {!canTrade && <p className="note warn-note">This market is running on another device. Take it over to trade here.</p>}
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
            <div className="seg full" role="group" aria-label="Bracket levels">
              <button className={bmode === 'premium' ? 'on' : ''} aria-pressed={bmode === 'premium'} onClick={() => setBmode('premium')}>Premium</button>
              <button className={bmode === 'nifty' ? 'on' : ''} aria-pressed={bmode === 'nifty'} onClick={() => setBmode('nifty')}>NIFTY level</button>
            </div>
            <div className="t-grid">
              <label>Target<input inputMode="decimal" value={tgt} onChange={e => setTgt(e.target.value)} placeholder={bmode === 'nifty' ? 'NIFTY' : 'premium'} /></label>
              <label>Stop<input inputMode="decimal" value={stop} onChange={e => setStop(e.target.value)} placeholder={bmode === 'nifty' ? 'NIFTY' : 'premium'} /></label>
            </div>
          </>)}
          <p className="note tight">{kind !== 'FUT' && side > 0 ? `Premium about ${inr((Number.isFinite(entryRef) ? entryRef : q.ask) * qty)} · ` : ''}Available {inr(bal)}</p>
          <button className={'btn place ' + (side > 0 ? 'buy' : 'sell')} onClick={place}>{sideWord(side)} {lotsWord(lotN > 0 ? lotN : 0)} · {kind === 'FUT' ? 'FUT' : `${strike.toLocaleString('en-IN')} ${kind}`}</button>
        </fieldset>
        {msg && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{msg.text}</p>}
      </section>

      <section className="card" aria-label="Open positions">
        <div className="head"><h2>Positions</h2><span className={'mono ' + pnlClass(openPnl)}>{positions.length ? inr(openPnl) : ''}</span></div>
        {!positions.length ? <p className="note">No open positions.</p> : positions.map(p => (
          <div className="t-row" key={p.key}>
            <div><b>{p.name}</b><br /><small className="muted mono">{p.qty > 0 ? 'Long' : 'Short'} {lotsWord(Math.abs(p.lots))} · {f2(p.avg)} → {f2(p.ltp)}</small></div>
            <div className="t-right"><span className={'mono ' + pnlClass(p.pnl)}>{inr(p.pnl)}</span><br /><small className={'mono ' + pnlClass(p.pts)}>{p.pts >= 0 ? '+' : '−'}{f2(Math.abs(p.pts))} pts</small></div>
            <button className="btn small" disabled={!canTrade} onClick={() => { const why = src.exitPosition(p.key); setMsg(why ? { ok: false, text: why } : { ok: true, text: `${p.name} closed at market.` }); }}>Exit</button>
          </div>
        ))}
      </section>

      <section className="card" aria-label="Open orders">
        <div className="head"><h2>Open orders</h2><span className="muted">{orders.length || ''}</span></div>
        {!orders.length ? <p className="note">No open orders.</p> : orders.map(o => (
          <div className="t-row" key={o.id}>
            <div><b>{o.exit ? 'Exit' : sideWord(o.side)} {lotsWord(o.qty / src.lotSize)}</b> <span className="muted">{o.name}</span><br />
              <small className="muted mono">{o.type === 'LMT' ? `${o.exit ? 'Target' : 'Limit'} ${f2(o.price!)}` : o.type === 'SL' ? `Stop ${f2(o.trigger!)}` : `At NIFTY ${f2(o.level!)}`}{o.exit ? ' · bracket' : ''}</small></div>
            <button className="btn small" disabled={!canTrade} onClick={() => src.cancelOrder(o.id)}>Cancel</button>
          </div>
        ))}
      </section>

      <section className="card" aria-label="Closed trades">
        <div className="head"><h2>Closed trades</h2>
          <label className="check small"><input type="checkbox" checked={chargesInPnl} onChange={e => onCharges(e.target.checked)} /> After charges</label></div>
        {!closed.length ? <p className="note">No closed trades yet. Every closed paper trade is listed here with its result.</p> : (<>
          <p className="note tight">{closed.length} trade{closed.length === 1 ? '' : 's'} · {wins} in profit · total <b className={pnlClass(closedPnl)}>{inr(closedPnl)}</b>{chargesInPnl ? ' after charges' : ' before charges'}</p>
          {closed.slice(0, 20).map(c => (
            <div className="t-row" key={c.id}>
              <div><b>{c.name}</b><br /><small className="muted mono">{c.dir > 0 ? 'Long' : 'Short'} {lotsWord(c.lots)} · {f2(c.entry)} → {f2(c.exit)} · {c.closedAt}</small>
                {c.exitWhy && c.exitWhy !== 'Manual exit' && <><br /><small className="muted">{c.exitWhy}</small></>}</div>
              <div className="t-right"><span className={'mono ' + pnlClass(net(c))}>{inr(net(c))}</span><br /><small className={'mono ' + pnlClass(c.pts)}>{c.pts >= 0 ? '+' : '−'}{f2(Math.abs(c.pts))} pts</small></div>
            </div>
          ))}
          {anyFut && chargesInPnl && <p className="note">Futures charges are not counted yet.</p>}
        </>)}
        <p className="note">Paper trading in the simulated market. Charges follow Zerodha's option rates. Results here do not prove an edge in the real market.</p>
      </section>
    </div>
  );
}
