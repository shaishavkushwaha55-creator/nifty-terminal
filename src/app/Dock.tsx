import { useEffect, useState } from 'react';
import type { OptionChain, Tick } from '../core/data/DataSource';
import { f2, speedLabel } from './format';
import type { SimSource } from '../core/data/SimSource';
import { SimClock } from './SimClock';
import { MarketLab } from './MarketLab';
import { TradePanel, type TicketPreset } from './TradePanel';
import type { RiskPrefs } from '../core/patch';
import { ObjectTree } from './ObjectTree';
import type { DrawingSet } from '../chart/drawings';
import type { TF } from '../chart/Chart';

const d2 = (d?: number) => d == null ? '–' : (Math.abs(d) < 0.005 ? 0 : d).toFixed(2);

interface Props {
  xray: boolean; tickKey: number; src: SimSource; chain: OptionChain; tick: Tick; seed: number; steps: number; speed: number; playing: boolean;
  canTrade: boolean; chargesInPnl: boolean; onCharges: (on: boolean) => void;
  ds: DrawingSet; dsVersion: number; selDrawing: string[]; onSelDrawing: (ids: string[]) => void; tf: TF;
  onPick: (type: 'CE' | 'PE', K: number) => void;
  /** A ticket filled from a patch ("Trade this patch"). */
  ticket: TicketPreset | null;
  risk: RiskPrefs;
}

export function Dock({ xray, tickKey, src, chain, tick, seed, steps, speed, playing, canTrade, chargesInPnl, onCharges, ds, dsVersion, selDrawing, onSelDrawing, tf, onPick, ticket, risk }: Props) {
  const [tab, setTab] = useState<'trade' | 'chain' | 'objects' | 'lab' | 'sim'>('chain');
  const [preset, setPreset] = useState<TicketPreset | null>(null);
  useEffect(() => { if (ticket) { setPreset(ticket); setTab('trade'); } }, [ticket?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (kind: 'CE' | 'PE', strike: number) => { setPreset({ kind, strike, nonce: Date.now() }); onPick(kind, strike); setTab('trade'); };
  return (
    <aside className="dock" aria-label="Side panel">
      <div className="seg full" role="tablist" aria-label="Panels">
        <button role="tab" aria-selected={tab === 'trade'} className={tab === 'trade' ? 'on' : ''} onClick={() => setTab('trade')}>Trade</button>
        <button role="tab" aria-selected={tab === 'chain'} className={tab === 'chain' ? 'on' : ''} onClick={() => setTab('chain')} aria-label="Option Chain" title="Option Chain">Chain</button>
        <button role="tab" aria-selected={tab === 'objects'} className={tab === 'objects' ? 'on' : ''} onClick={() => setTab('objects')}>Objects</button>
        <button role="tab" aria-selected={tab === 'lab'} className={tab === 'lab' ? 'on' : ''} onClick={() => setTab('lab')} aria-label="Market Lab" title="Market Lab: market events and intensity">Lab</button>
        <button role="tab" aria-selected={tab === 'sim'} className={tab === 'sim' ? 'on' : ''} onClick={() => setTab('sim')} title="Simulation status">Status</button>
      </div>
      {tab === 'chain' && (
        <section className="card" aria-label="Option chain">
          <div className="head"><h2>Option Chain</h2><span className="pill">{chain.expiry}</span></div>
          <div className="table-box">
            <table className="chain">
              <thead><tr><th scope="col">CE LTP</th><th scope="col">CE Δ</th><th scope="col">Strike</th><th scope="col">PE Δ</th><th scope="col">PE LTP</th></tr></thead>
              <tbody>
                {chain.rows.map(r => (
                  <tr key={r.K} className={r.K === chain.atm ? 'atm' : ''}>
                    <td className="mono"><button className="ltp-btn" onClick={() => pick('CE', r.K)} aria-label={`Trade ${r.K} CE`}>{f2(r.ce.ltp)}</button></td><td className="mono muted">{d2(r.ce.delta)}</td>
                    <th scope="row" className="mono">{r.K.toLocaleString('en-IN')}</th>
                    <td className="mono muted">{d2(r.pe.delta)}</td><td className="mono"><button className="ltp-btn" onClick={() => pick('PE', r.K)} aria-label={`Trade ${r.K} PE`}>{f2(r.pe.ltp)}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">Click a CE or PE price to open a paper order for it; a new Long (CE) or Short (PE) patch uses that strike. Prices come from the simulator's option model. Live chain with OI arrives with Kite.</p>
        </section>
      )}
      {tab === 'trade' && <TradePanel src={src} tickKey={tickKey} canTrade={canTrade} chargesInPnl={chargesInPnl} onCharges={onCharges} preset={preset} risk={risk} />}
      {tab === 'objects' && <ObjectTree ds={ds} version={dsVersion} selected={selDrawing} onSelect={onSelDrawing} currentTf={tf} />}
      {tab === 'lab' && <MarketLab src={src} xray={xray} tickKey={tickKey} />}
      {tab === 'sim' && (
        <section className="card" aria-label="Simulation status">
          <div className="head"><h2>Simulation</h2><span className="pill sim">SIMULATED</span></div>
          <dl className="kv">
            <dt>Sim date and time</dt><dd className="mono">{tick.date} · <SimClock src={src} /></dd>
            <dt>Market</dt><dd>{tick.market === 'closed' ? 'Closed' : 'Open'} · 09:15 to 15:30</dd>
            <dt>NIFTY SIM</dt><dd className="mono">{f2(tick.spot)}</dd>
            <dt>State</dt><dd>{playing ? `Running at ${speedLabel(speed)}` : 'Paused'}</dd>
            <dt>World seed</dt><dd className="mono">{seed}</dd>
            <dt>Engine steps</dt><dd className="mono">{steps.toLocaleString('en-IN')}</dd>
          </dl>
          <p className="note">This market is simulated by bots. It is not real NIFTY data, and results here do not prove an edge in the real market.</p>
        </section>
      )}
    </aside>
  );
}
