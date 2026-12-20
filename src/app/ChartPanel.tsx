import { useEffect, useRef, useState } from 'react';
import { Chart, type ChartFeed } from '../chart/Chart';
import type { ChartPalette } from '../chart/themes';
import type { SettingsV2 } from '../core/storage/schemas';
import { SPEEDS, TF_LIST, speedLabel } from './format';
import type { SessionInfo, SimSource } from '../core/data/SimSource';
import { RunState } from './SimClock';
import { isLocked, newId, type Anchor, type DrawingSet, type DrawStyle, type ToolKind } from '../chart/drawings';
import { DrawingToolbar, SelectionBar, TextDialog } from './DrawingToolbar';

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
  // drawing tools
  ds: DrawingSet; dsVersion: number; tool: ToolKind | null; onTool: (t: ToolKind | null) => void;
  selected: string | null; onSelect: (id: string | null) => void;
  drawStyle: DrawStyle; onDrawStyle: (s: DrawStyle) => void;
}

export function ChartPanel(p: Props) {
  const host = useRef<HTMLDivElement>(null);
  const cbs = useRef(p);
  cbs.current = p;

  const [textReq, setTextReq] = useState<{ anchor: Anchor } | { id: string } | null>(null);
  useEffect(() => {
    const c = new Chart(host.current!, p.feed, p.pal, {
      onContext: info => cbs.current.onContext(info),
      onDrawingSelect: id => cbs.current.onSelect(id),
      onToolDone: () => cbs.current.onTool(null),
      onTextRequest: r => setTextReq(r)
    });
    c.set({ tf: p.chart.tf, type: p.chart.type, vol: p.chart.volume, vwap: p.chart.vwap, xray: p.chart.xray, magnet: p.chart.magnet });
    c.style = p.drawStyle; c.showDrawings = p.chart.drawings !== false; c.setDrawings(p.ds);
    p.chartRef.current = c;
    return () => { c.destroy(); p.chartRef.current = null; };
  }, [p.feed, p.ds]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const c = p.chartRef.current; if (c && c.tool !== p.tool) c.setTool(p.tool); }, [p.tool]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { p.chartRef.current?.select(p.selected); }, [p.selected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const c = p.chartRef.current; if (c) c.style = p.drawStyle; }, [p.drawStyle]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { p.chartRef.current?.requestDraw(); }, [p.dsVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const c = p.chartRef.current; if (c) { c.showDrawings = p.chart.drawings !== false; if (!c.showDrawings) p.onSelect(null); c.requestDraw(); } }, [p.chart.drawings]); // eslint-disable-line react-hooks/exhaustive-deps
  const deleteSelected = () => {
    const id = p.selected, d = id ? p.ds.items[id] : null;
    if (d && !isLocked(d, p.ds.folders)) { p.ds.remove([d.id]); p.onSelect(null); }
  };
  // keyboard: Delete removes, Esc cancels or deselects, Ctrl+Z / Ctrl+Y undo and redo, Alt+T/H/V pick a tool
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const P = cbs.current, c = P.chartRef.current;
      if (e.key === 'Escape') { if (c?.cancelDrawing()) return; if (P.tool) P.onTool(null); else if (P.selected) P.onSelect(null); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && P.selected) { e.preventDefault(); deleteSelectedRef.current(); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) P.ds.redo(); else P.ds.undo(); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); P.ds.redo(); return; }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const m: Record<string, ToolKind> = { t: 'trend', h: 'hline', v: 'vline' }, tool = m[e.key.toLowerCase()];
        if (tool) { e.preventDefault(); P.onTool(tool); }
      }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const deleteSelectedRef = useRef(deleteSelected); deleteSelectedRef.current = deleteSelected;
  // a selected drawing that was undone or deleted elsewhere is no longer selected
  useEffect(() => { if (p.selected && !p.ds.items[p.selected]) p.onSelect(null); }, [p.dsVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveText = (text: string) => {
    const r = textReq; setTextReq(null); if (!r) return;
    if ('id' in r) p.ds.update(r.id, { text });
    else {
      const now = new Date().toISOString(), id = newId();
      p.ds.add({ id, kind: 'text', pts: [r.anchor], text, style: { ...p.drawStyle }, folder: null, hidden: false, locked: false, tfs: null, tf0: p.chart.tf, created: now, updated: now });
      p.onSelect(id);
    }
  };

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
        <DrawingToolbar tool={p.tool} onTool={p.onTool} ds={p.ds} version={p.dsVersion} shown={p.chart.drawings !== false}
          onShown={on => p.onChart({ drawings: on })} selected={p.selected} onDelete={deleteSelected} />
        <div className="chart-host" ref={host} />
        {p.selected && p.ds.items[p.selected] && (
          <SelectionBar ds={p.ds} id={p.selected} version={p.dsVersion} onStyle={p.onDrawStyle} onDelete={deleteSelected} onClose={() => p.onSelect(null)}
            onEditText={() => setTextReq({ id: p.selected! })} />
        )}
        {textReq && <TextDialog initial={'id' in textReq ? (p.ds.items[textReq.id]?.text ?? '') : ''} onSave={saveText} onCancel={() => setTextReq(null)} />}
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
