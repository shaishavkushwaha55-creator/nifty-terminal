import { useEffect, useRef } from 'react';
import { Chart, type ChartFeed } from '../chart/Chart';
import type { ChartPalette } from '../chart/themes';
import type { SettingsV2 } from '../core/storage/schemas';
import { SPEEDS, TF_LIST, speedLabel } from './format';
import type { SessionInfo, SimSource } from '../core/data/SimSource';
import { RunState } from './SimClock';

interface Props {
  feed: ChartFeed; pal: ChartPalette; chart: SettingsV2['chart']; tickKey: number;
  playing: boolean; speed: number; live: boolean; session: SessionInfo; onOpenNow: () => void; src: SimSource;
  onChart: (c: Partial<SettingsV2['chart']>) => void;
  onPlay: () => void; onSpeed: (s: number) => void; onStep: () => void;
  onContext: (info: { x: number; y: number; price: number | null }) => void;
  chartRef: React.MutableRefObject<Chart | null>;
  cardRef: React.MutableRefObject<HTMLElement | null>;
  fullscreen: boolean; onFullscreen: () => void;
  height?: number;                      // fixed chart height on narrow screens
  dockOpen: boolean | null;             // null = side panel button not shown (narrow screens)
  onDock: () => void;
}

export function ChartPanel(p: Props) {
  const host = useRef<HTMLDivElement>(null);
  const cbs = useRef(p);
  cbs.current = p;

  useEffect(() => {
    const c = new Chart(host.current!, p.feed, p.pal, { onContext: info => cbs.current.onContext(info) });
    c.set({ tf: p.chart.tf, type: p.chart.type, vol: p.chart.volume, vwap: p.chart.vwap, xray: p.chart.xray, magnet: p.chart.magnet });
    p.chartRef.current = c;
    return () => { c.destroy(); p.chartRef.current = null; };
  }, [p.feed]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { p.chartRef.current?.setPalette(p.pal); }, [p.pal]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    p.chartRef.current?.set({ tf: p.chart.tf, type: p.chart.type, vol: p.chart.volume, vwap: p.chart.vwap, xray: p.chart.xray, magnet: p.chart.magnet });
  }, [p.chart]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { p.chartRef.current?.requestDraw(); }, [p.tickKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (k: 'volume' | 'vwap' | 'xray' | 'magnet', label: string, title: string) => (
    <button className={'tb' + (p.chart[k] ? ' on' : '')} aria-pressed={p.chart[k]} title={title} onClick={() => p.onChart({ [k]: !p.chart[k] })}>{label}</button>
  );

  return (
    <section className={'chart-card' + (p.fullscreen ? ' fs' : '')} aria-label="Chart" ref={el => { p.cardRef.current = el; }} style={p.height ? { height: p.height } : undefined}>
      <div className="chart-tools">
        <div className="seg" role="group" aria-label="Timeframe">
          {TF_LIST.map(t => <button key={String(t.tf)} className={p.chart.tf === t.tf ? 'on' : ''} aria-pressed={p.chart.tf === t.tf} onClick={() => p.onChart({ tf: t.tf })}>{t.label}</button>)}
        </div>
        <div className="seg" role="group" aria-label="Chart type">
          <button className={p.chart.type === 'candle' ? 'on' : ''} aria-pressed={p.chart.type === 'candle'} onClick={() => p.onChart({ type: 'candle' })}>Candles</button>
          <button className={p.chart.type === 'flow' ? 'on' : ''} aria-pressed={p.chart.type === 'flow'} onClick={() => p.onChart({ type: 'flow' })} title="Footprint: bought and sold volume at each price">Footprint</button>
        </div>
        {toggle('volume', 'Volume', 'Show volume')}
        {toggle('vwap', 'VWAP', 'Session VWAP')}
        {toggle('xray', 'X-ray', 'Show hidden stop orders and large-player activity (simulator only)')}
        {toggle('magnet', 'Magnet', 'Crosshair snaps to open, high, low or close')}
        <div className="spacer" />
        <div className="sim-ctl" role="group" aria-label="Simulator controls">
          <RunState src={p.src} playing={p.playing} closed={p.session.market === 'closed'} />
          <button className={'btn ' + (p.playing ? '' : 'primary')} onClick={p.onPlay} aria-label={p.playing ? 'Pause the simulation' : 'Play the simulation'}>
            <span aria-hidden="true">{p.playing ? '❚❚' : '▶'}</span> {p.playing ? 'Pause' : 'Play'}
          </button>
          <select aria-label="Simulation speed" value={p.speed} onChange={e => p.onSpeed(+e.target.value)}>
            {SPEEDS.map(s => <option key={s} value={s}>{speedLabel(s)}</option>)}
          </select>
          <button className="btn" onClick={p.onStep} disabled={p.playing} title="Advance one minute (opens the next session when the market is closed)">+1 min</button>
          <button className="btn" onClick={() => p.chartRef.current?.goLive()} title="Scroll to the latest candle">{p.live ? 'Live' : 'Go live'}</button>
        </div>
        <div className="view-ctl" role="group" aria-label="Layout">
          {p.dockOpen !== null && !p.fullscreen && (
            <button className={'icon-btn' + (p.dockOpen ? '' : ' on')} onClick={p.onDock} aria-pressed={!p.dockOpen}
              aria-label={p.dockOpen ? 'Hide side panel' : 'Show side panel'} title={p.dockOpen ? 'Hide side panel (wider chart)' : 'Show side panel'}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" />{p.dockOpen && <path d="M17.5 9l1.5 3-1.5 3" />}</svg>
            </button>
          )}
          <button className={'icon-btn' + (p.fullscreen ? ' on' : '')} onClick={p.onFullscreen} aria-pressed={p.fullscreen}
            aria-label={p.fullscreen ? 'Exit full screen' : 'Full screen chart'} title={(p.fullscreen ? 'Exit full screen' : 'Full screen chart') + ' (Shift+F)'}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">{p.fullscreen
              ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
              : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}</svg>
          </button>
        </div>
      </div>
      <div className="chart-wrap">
        <div className="chart-host" ref={host} />
        {p.session.market === 'closed' && (
          <div className="closed-chip" role="status">
            <b>Market closed</b>
            <span className="muted">{p.session.nextOpen ? 'Next session ' + p.session.nextOpen : 'Next session 09:15'}
              {p.playing && p.session.reopensInMs != null ? ` · opens in ${Math.ceil(p.session.reopensInMs / 1000)} s` : p.playing ? '' : ' · paused'}</span>
            <button className="btn primary" onClick={p.onOpenNow}>Open now</button>
          </div>
        )}
      </div>
    </section>
  );
}
