// Chart settings (0.32.0): one window for everything about the look of the chart and its scales, in TradingView's order: Symbol,
// Status line, Scales and lines, Canvas, Trading. Changes show at once; Cancel puts everything back. Template: save a look, use it again.
import { useRef, useState, type ReactElement } from 'react';
import { useDialog, useMove, NumBox } from './inputs';
import { CHART_TYPES, READY_TEMPLATES, lookOf, type ChartLook, type ChartTemplate, type ChartType, type FullLook, type LineKind, type LookColors, type ScaleMode } from '../chart/look';
import { THEME_NAMES, palette } from '../chart/themes';
import type { ChartColors, SettingsV2, ThemeName } from '../core/storage/schemas';

type Tab = 'symbol' | 'status' | 'scales' | 'canvas' | 'trading';
const TABS: [Tab, string][] = [['symbol', 'Symbol'], ['status', 'Status line'], ['scales', 'Scales and lines'], ['canvas', 'Canvas'], ['trading', 'Trading']];
interface Props { settings: SettingsV2; onChange: (s: SettingsV2) => void; onClose: () => void; /** a second chart is the active one */ second: boolean; flow: boolean; dayRule?: ReactElement | null }

export function ChartSettings({ settings, onChange, onClose, second, flow }: Props) {
  const [tab, setTab] = useState<Tab>('symbol'), first = useRef(settings), [tpl, setTpl] = useState(false), [name, setName] = useState<string | null>(null);
  const cancel = () => { onChange(first.current); onClose(); };
  const box = useDialog(cancel), move = useMove();
  const chart = settings.chart, look = lookOf(chart.look), pal = palette(settings.theme, settings.customColors), type = (second ? chart.type2 : chart.type) ?? 'candle';
  const put = (p: ChartLook) => onChange({ ...settings, chart: { ...chart, look: { ...chart.look, ...p } } });
  const drop = (k: keyof LookColors) => { const { [k]: _, ...rest } = chart.look ?? {}; void _; onChange({ ...settings, chart: { ...chart, look: rest } }); };
  const color = (k: keyof ChartColors, v: string) => onChange({ ...settings, customColors: { ...(settings.customColors ?? {}), [k]: v } });
  const mine = settings.chartTemplates ?? [];
  const use = (t: ChartTemplate) => { onChange({ ...settings, theme: t.theme, customColors: t.colors ? { ...t.colors } : null, chart: { ...chart, look: { ...t.look } } }); setTpl(false); };
  const save = (n: string) => { const t: ChartTemplate = { id: 't' + Date.now().toString(36), name: n, theme: settings.theme, colors: settings.customColors ? { ...settings.customColors } : null, look: { ...chart.look } }; onChange({ ...settings, chartTemplates: [...mine.filter(x => x.name !== n), t] }); setName(null); setTpl(false); };
  // plain functions, not components: a component made in here would be a new one after every change, and an open colour picker would close
  const check = (k: keyof FullLook, label: string, hint?: string) => <label className="cs-row check" title={hint}><input type="checkbox" checked={!!look[k]} onChange={e => put({ [k]: e.target.checked } as ChartLook)} /> {label}</label>;
  const pick = (k: keyof LookColors, label: string, from: string) => <span className="cs-color"><input type="color" aria-label={label} title={label} value={look[k] ?? from} onChange={e => put({ [k]: e.target.value } as ChartLook)} />{look[k] && <button className="cs-reset" title="Back to the theme's colour" aria-label={`${label}: back to the theme's colour`} onClick={() => drop(k)}>↺</button>}</span>;
  const base = (k: keyof ChartColors, label: string) => <span className="cs-color"><input type="color" aria-label={label} title={label} value={k === 'down' ? pal.dn : (pal as unknown as Record<string, string>)[k]} onChange={e => color(k, e.target.value)} /></span>;
  const seg = <T extends string>(label: string, value: T, list: [T, string][], set: (v: T) => void) => <div className="cs-row"><span>{label}</span><div className="seg" role="group" aria-label={label}>{list.map(([v, l]) => <button key={v} className={value === v ? 'on' : ''} aria-pressed={value === v} onClick={() => set(v)}>{l}</button>)}</div></div>;
  const candles = type === 'candle' || type === 'hollow' || type === 'ha' || type === 'bar';
  return (
    <div className="overlay clear" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog cs-dialog" role="dialog" aria-modal="true" aria-label="Chart settings" tabIndex={-1} ref={box} style={move.style}>
        <div className="dialog-head move" {...move.head}><h2>Chart settings</h2><button className="icon-btn" aria-label="Close" onClick={onClose}>×</button></div>
        <div className="cs-main">
          <div className="cs-tabs" role="tablist" aria-label="Chart settings">{TABS.map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{l}</button>)}</div>
          <div className="cs-body" role="tabpanel" aria-label={TABS.find(t => t[0] === tab)![1]}>
            {tab === 'symbol' && <>
              <label className="cs-row"><span>Chart type</span><select value={type} onChange={e => onChange({ ...settings, chart: { ...chart, ...(second ? { type2: e.target.value as ChartType } : { type: e.target.value as ChartType }) } })}>{CHART_TYPES.filter(t => flow || t.v !== 'flow').map(t => <option key={t.v} value={t.v}>{t.label}</option>)}</select></label>
              {candles && <>
                <h3>{type === 'bar' ? 'Bars' : 'Candles'}</h3>
                <div className="cs-row">{check("body", type === 'bar' ? 'Colours' : 'Body')}<span className="cs-pair">{base("up", "Up candle")}{base("down", "Down candle")}</span></div>
                {type !== 'bar' && <><div className="cs-row">{check("border", "Borders")}<span className="cs-pair">{pick("upBorder", "Border of an up candle", pal.up)}{pick("dnBorder", "Border of a down candle", pal.dn)}</span></div>
                <div className="cs-row">{check("wick", "Wick")}<span className="cs-pair">{pick("upWick", "Wick of an up candle", look.upBorder ?? pal.up)}{pick("dnWick", "Wick of a down candle", look.dnBorder ?? pal.dn)}</span></div></>}
                {type !== 'hollow' && check("byPrev", "Colour by the previous close", "Up when it closed above the candle before, whatever its own open was")}
              </>}
              {(type === 'line' || type === 'area') && <div className="cs-row"><span>Line colour</span>{pick("line", "Line colour", "#2962ff")}</div>}
              <h3>Letters under the candles</h3>
              {check("marks", "News (N), flash moves (F) and the day's open (O)")}
              <p className="note tight">On charts up to 1 hour. A daily or weekly candle has an open and some news every time, so it would always carry a letter.</p>
              {type === 'ha' && <p className="note">Heikin Ashi prices are averages. Orders, stops and the price axis always use the traded prices.</p>}
            </>}
            {tab === 'status' && <><h3>At the top left of the chart</h3>
              {check("sTitle", "Name and timeframe")}{check("sOhlc", "Open, high, low, close")}{check("sChange", "Change since the candle before")}{check("sVol", "Volume")}{flow && check("sFlow", "Δ: bought minus sold volume (simulator)")}</>}
            {tab === 'scales' && <>
              {seg("Price scale", look.scale, [['linear', 'Regular'], ['log', 'Log'], ['percent', 'Percent'], ['index', 'Index 100']] as [ScaleMode, string][], v => put({ scale: v }))}
              <p className="note tight">{look.scale === 'percent' ? 'Change since the first candle on the screen.' : look.scale === 'index' ? 'The first candle on the screen is 100.' : look.scale === 'log' ? 'The same % is the same height at every price: useful over years.' : 'Points.'}</p>
              {check("invert", "Upside down (inverted scale)", "A falling market looks like a rising one")}
              <h3>Lines and labels</h3>
              {check("lastLine", "Line at the last price")}{check("lastTag", "Last price on the axis")}{check("countdown", "Time left in the candle")}{check("hiLo", "High and low of what is on the screen")}{check("plus", "⊕ at the price axis: order, line or copy at that price")}
              {check("breaks", "A line between the days")}{look.breaks && <div className="cs-row"><span>Its colour</span>{pick("breakColor", "Colour of the line between the days", pal.axis)}</div>}
              <label className="cs-row check"><input type="checkbox" checked={chart.ranges !== false} onChange={e => onChange({ ...settings, chart: { ...chart, ranges: e.target.checked } })} /> Buttons 1D to All under the chart</label>
            </>}
            {tab === 'canvas' && <>
              <h3>Theme</h3>
              <div className="theme-row">{THEME_NAMES.map(t => { const p = palette(t.id as ThemeName, null); return <button key={t.id} className={'theme-card' + (settings.theme === t.id ? ' on' : '')} aria-pressed={settings.theme === t.id} onClick={() => onChange({ ...settings, theme: t.id, customColors: null })}><span className="sw" style={{ background: p.bg }}><i style={{ background: p.up }} /><i style={{ background: p.dn }} /></span>{t.label}</button>; })}</div>
              <h3>Background and lines</h3>
              <div className="cs-row"><span>Background</span><span className="cs-pair">{base("bg", "Background")}{pick("bg2", "Second colour of the background, at the bottom", pal.bg)}</span></div>
              <div className="cs-row">{check("hGrid", "Horizontal grid lines")}{base("grid", "Grid lines")}</div>{check("vGrid", "Vertical grid lines")}
              {seg("Crosshair", look.cross, [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']] as [LineKind, string][], v => put({ cross: v }))}
              <div className="cs-row"><span>Its colour and width</span><span className="cs-pair">{pick("crossColor", "Crosshair colour", pal.cross)}<NumBox min={1} max={4} value={look.crossWidth} onValue={v => put({ crossWidth: Math.round(v) })} aria-label="Crosshair width" /></span></div>
              <div className="cs-row"><span>Words on the chart and the axes</span><span className="cs-pair">{base("text", "Words on the chart")}{pick("axisText", "Words on the axes", pal.axis)}</span></div>
              <h3>Room around the candles</h3>
              <div className="cs-row"><span>Above (%)</span><NumBox min={0} max={40} value={look.top} onValue={v => put({ top: v })} aria-label="Room above the candles in percent" /></div><div className="cs-row"><span>Below (%)</span><NumBox min={0} max={40} value={look.bottom} onValue={v => put({ bottom: v })} aria-label="Room below the candles in percent" /></div>
            </>}
            {tab === 'trading' && <><h3>Trades on the chart</h3>
              {check("positions", "Open trades and waiting orders: lines with P&L, TP and SL")}{check("closedBoxes", "Closed trades: their box and result")}{check("quick", "Buy CE and Buy PE under the chart (they fill the order ticket)")}
              <p className="note">Price alerts, risk and P&L after charges are in Settings.</p></>}
          </div>
        </div>
        <div className="cs-foot">
          <span className="cs-tpl"><button className="btn" aria-haspopup="menu" aria-expanded={tpl} onClick={() => { setTpl(!tpl); setName(null); }}>Template ▾</button>
            {tpl && <div className="cs-menu" role="menu" aria-label="Chart templates">
              {name == null ? <button role="menuitem" onClick={() => setName('')}>Save this look as…</button> : <form onSubmit={e => { e.preventDefault(); if (name.trim()) save(name.trim()); }}><input autoFocus maxLength={40} value={name} onChange={e => setName(e.target.value)} placeholder="Name of the look" aria-label="Template name" /><button className="btn small primary" type="submit" disabled={!name.trim()}>Save</button></form>}
              <button role="menuitem" onClick={() => { onChange({ ...settings, theme: 'graphite', customColors: null, chart: { ...chart, look: undefined } }); setTpl(false); }}>MAARG standard</button>
              {[...READY_TEMPLATES, ...mine].map(t => <span key={t.id} className="cs-t"><button role="menuitem" onClick={() => use(t)}><i style={{ background: t.colors?.bg ?? palette(t.theme, null).bg }}><b style={{ background: t.colors?.up ?? palette(t.theme, null).up }} /><b style={{ background: t.colors?.down ?? palette(t.theme, null).dn }} /></i>{t.name}</button>{mine.includes(t) && <button className="ot-btn" aria-label={`Delete template ${t.name}`} title="Delete" onClick={() => onChange({ ...settings, chartTemplates: mine.filter(x => x.id !== t.id) })}>×</button>}</span>)}
            </div>}</span>
          <span className="spacer" /><button className="btn" onClick={cancel}>Cancel</button><button className="btn primary" onClick={onClose}>OK</button>
        </div>
      </div>
    </div>
  );
}

const TYPE_ICON: Record<ChartType, string> = { candle: 'M7 4v3M7 15v5M5 7h4v8H5zM17 3v5M17 17v4M15 8h4v9h-4z', hollow: 'M7 4v3M7 15v5M5 7h4v8H5zM17 3v5M17 17v4M15 8h4v9h-4z', bar: 'M7 4v16M4 8h3M7 16h3M17 3v16M14 14h3M17 7h3', line: 'M3 17l5-7 4 4 8-10', area: 'M3 17l5-7 4 4 8-10v16H3z', ha: 'M5 8h4v8H5zM10 6h4v9h-4zM15 4h4v9h-4z', flow: 'M4 5h7v4H4zM4 10h7v4H4zM4 15h7v4H4zM13 5h7v4h-7zM13 10h7v4h-7zM13 15h7v4h-7z' };
export const typeIcon = (t: ChartType) => <svg width="17" height="17" viewBox="0 0 24 24" fill={t === 'candle' ? 'currentColor' : t === 'area' ? 'currentColor' : 'none'} fillOpacity={t === 'area' ? 0.3 : 1} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={TYPE_ICON[t]} /></svg>;
