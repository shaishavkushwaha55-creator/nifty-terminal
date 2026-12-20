import { useState } from 'react';
import type { OptionChain, Tick } from '../core/data/DataSource';
import { f2, speedLabel } from './format';
import type { SimSource } from '../core/data/SimSource';
import { SimClock } from './SimClock';
import { MarketLab } from './MarketLab';

const d2 = (d?: number) => d == null ? '–' : (Math.abs(d) < 0.005 ? 0 : d).toFixed(2);

interface Props { xray: boolean; tickKey: number; src: SimSource; chain: OptionChain; tick: Tick; seed: number; steps: number; speed: number; playing: boolean }

export function Dock({ xray, tickKey, src, chain, tick, seed, steps, speed, playing }: Props) {
  const [tab, setTab] = useState<'chain' | 'lab' | 'sim'>('chain');
  return (
    <aside className="dock" aria-label="Side panel">
      <div className="seg full" role="tablist" aria-label="Panels">
        <button role="tab" aria-selected={tab === 'chain'} className={tab === 'chain' ? 'on' : ''} onClick={() => setTab('chain')}>Option Chain</button>
        <button role="tab" aria-selected={tab === 'lab'} className={tab === 'lab' ? 'on' : ''} onClick={() => setTab('lab')}>Market Lab</button>
        <button role="tab" aria-selected={tab === 'sim'} className={tab === 'sim' ? 'on' : ''} onClick={() => setTab('sim')}>Simulation</button>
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
                    <td className="mono">{f2(r.ce.ltp)}</td><td className="mono muted">{d2(r.ce.delta)}</td>
                    <th scope="row" className="mono">{r.K.toLocaleString('en-IN')}</th>
                    <td className="mono muted">{d2(r.pe.delta)}</td><td className="mono">{f2(r.pe.ltp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">Prices come from the simulator's option model. Live chain with OI arrives with Kite.</p>
        </section>
      )}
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
