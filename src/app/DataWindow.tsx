// Side panel › Objects › Data window (0.32.0, like TradingView's): every number of the candle under the crosshair, or of the last candle.
import { useChartData } from './chartData';

const f2 = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), sg = (v: number) => (v < 0 ? '−' : '+') + f2(Math.abs(v));
export function DataWindow() {
  const d = useChartData(), b = d?.bar;
  return (
    <section className="card data-win" aria-label="Data window">
      <div className="head"><h2>Data window</h2><span className="muted small mono">{d?.when}</span></div>
      {!b ? <p className="note">Move the mouse over the chart.</p> : <>
        <dl className="kv">
          <dt>Open</dt><dd className="mono">{f2(b.o)}</dd><dt>High</dt><dd className="mono">{f2(b.h)}</dd><dt>Low</dt><dd className="mono">{f2(b.l)}</dd><dt>Close</dt><dd className="mono">{f2(b.c)}</dd>
          <dt>Change</dt><dd className={'mono ' + (b.ch >= 0 ? 'up' : 'down')}>{sg(b.ch)} ({sg(b.pct)}%)</dd><dt>High − low</dt><dd className="mono">{f2(b.h - b.l)}</dd>
          <dt>Volume</dt><dd className="mono">{Math.round(b.v).toLocaleString('en-IN')}</dd>{b.delta != null && <><dt title="Bought minus sold volume (simulator)">Δ volume</dt><dd className={'mono ' + (b.delta >= 0 ? 'up' : 'down')}>{b.delta >= 0 ? '+' : '−'}{Math.abs(b.delta).toLocaleString('en-IN')}</dd></>}
        </dl>
        {d!.rows.filter(r => r.vals.length).map(r => <div key={r.id} className="dw-ind"><h3>{r.title}</h3><dl className="kv">{r.vals.map((v, i) => <span key={v.label + i} className="dw-row"><dt>{v.label}</dt><dd className="mono" style={{ color: v.color }}>{v.text}</dd></span>)}</dl></div>)}
      </>}
    </section>
  );
}
