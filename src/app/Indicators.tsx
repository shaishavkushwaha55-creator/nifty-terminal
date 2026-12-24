// Indicators on the screen (0.32.0): the window to add them, the buttons at their names on the chart, and the settings of one.
import { useRef, useState } from 'react';
import { CATALOG, INDS, IND_GROUPS, defaultParams, newIndicator, paramsOf, readIndicators, styleOf, titleOf, type IndKind, type Indicator, type LineStyle, type Val } from '../chart/indicators';
import type { LineKind } from '../chart/look';
import { ALL_TFS } from '../chart/drawings';
import { CLASS_SPAN, tfName } from '../chart/timeframes';
import type { SettingsV2 } from '../core/storage/schemas';
import { NumBox, useDialog, useMove } from './inputs';

type ChartPrefs = SettingsV2['chart'];
const Ic = (d: string) => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const EYE = Ic('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9a3 3 0 100 6 3 3 0 000-6z'), EYE_OFF = Ic('M4 4l16 16M9.9 5.8A9.6 9.6 0 0112 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 01-3 3.7M6.2 7.6A16.4 16.4 0 002.5 12S6 18.5 12 18.5a9.6 9.6 0 004-.9'), GEAR = Ic('M12 9a3 3 0 100 6 3 3 0 000-6zM19 12a7 7 0 00-.1-1.3l2-1.5-2-3.4-2.3 1a7 7 0 00-2.2-1.3L14 3h-4l-.4 2.5a7 7 0 00-2.2 1.3l-2.3-1-2 3.4 2 1.5a7 7 0 000 2.6l-2 1.5 2 3.4 2.3-1a7 7 0 002.2 1.3L10 21h4l.4-2.5a7 7 0 002.2-1.3l2.3 1 2-3.4-2-1.5c.1-.4.1-.9.1-1.3z'), BIN = Ic('M6 6l12 12M18 6L6 18'), COPY = Ic('M9 9h11v11H9zM5 15H4V4h11v1');
export const FX_ICON = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 17l5-6 4 3 4-8M16 14l5 6M21 14l-5 6" /></svg>;

/** The buttons over the names on the chart: hide, settings, remove. They show when the mouse is on the name (always reachable with Tab). */
export function IndRows({ rows, inds, onChange, onSettings }: { rows: { id: string; y: number }[]; inds: Indicator[]; onChange: (l: Indicator[]) => void; onSettings: (id: string) => void }) {
  return <>{rows.map(r => { const ind = inds.find(x => x.id === r.id); if (!ind) return null; const t = titleOf(ind); return (
    <div key={r.id} className="ind-row" style={{ top: r.y - 10 }}>
      <button className="ir-t" title={`${INDS[ind.kind].full}: settings`} aria-label={`${t}: settings`} onClick={() => onSettings(r.id)}>{t}</button>
      <span className="ir-b"><button title={ind.hidden ? 'Show' : 'Hide'} aria-label={`${ind.hidden ? 'Show' : 'Hide'} ${t}`} onClick={() => onChange(inds.map(x => (x.id === r.id ? { ...x, hidden: !x.hidden || undefined } : x)))}>{ind.hidden ? EYE_OFF : EYE}</button>
        <button title="Settings" aria-label={`Settings of ${t}`} onClick={() => onSettings(r.id)}>{GEAR}</button><button title="Remove" aria-label={`Remove ${t}`} onClick={() => onChange(inds.filter(x => x.id !== r.id))}>{BIN}</button></span>
    </div>); })}</>;
}

const BUILT_IN: { k: 'volume' | 'vwap' | 'heat' | 'xray'; name: string; hint: string }[] = [
  { k: 'volume', name: 'Volume', hint: 'Bars under the candles' }, { k: 'vwap', name: 'VWAP', hint: 'Average price of the session by volume' }, { k: 'heat', name: 'Liquidity heatmap', hint: 'Lots waiting in the order book at each price, minute by minute; levels where many wait are bright' }, { k: 'xray', name: 'X-ray', hint: 'Hidden stop orders and large players (simulator only)' }
];
/** Search, add, and everything that is on the chart now. */
/** flow: the order flow of this market is known (footprint, heatmap); bots: it is the private simulator (X-ray). */
export function IndicatorsWindow({ chart, onChart, flow, bots, dry, onSettings, onClose }: { chart: ChartPrefs; onChart: (p: Partial<ChartPrefs>) => void; flow: boolean; bots: boolean; /** the candles on the chart have no volume */ dry?: boolean; onSettings: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState(''), [name, setName] = useState<string | null>(null), box = useDialog(onClose), list = readIndicators(chart.indicators), sets = chart.indSets ?? [];
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean), hit = (s: string) => words.every(w => s.toLowerCase().includes(w));
  const found = CATALOG.filter(c => hit(`${c.name} ${c.hint} ${c.group} ${c.words ?? ''}`)), can = (k: string) => (k === 'xray' ? bots : k === 'heat' ? flow : true), base = BUILT_IN.filter(b => can(b.k) && hit(`${b.name} ${b.hint}`)), put = (l: Indicator[]) => onChart({ indicators: l });
  const add = (c: (typeof CATALOG)[number]) => put([...list, newIndicator(c, list, chart.indDefaults)]);
  const n = (k: IndKind, type?: Val) => list.filter(x => x.kind === k && (type == null || x.p.type === type)).length;
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog ind-dialog" role="dialog" aria-modal="true" aria-label="Indicators" tabIndex={-1} ref={box}>
        <div className="dialog-head"><h2>Indicators</h2><button className="icon-btn" aria-label="Close" onClick={onClose}>×</button></div>
        <div className="ind-find"><input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search: EMA, RSI, pivots, volume…" aria-label="Search indicators" /></div>
        <div className="ind-body">
          <section aria-label="On the chart"><h3>On the chart</h3>
            {BUILT_IN.filter(b => can(b.k)).map(b => chart[b.k] ? <div key={b.k} className="ind-on"><b>{b.name}</b><span className="spacer" /><button aria-label={`Remove ${b.name}`} title="Remove" onClick={() => onChart({ [b.k]: false })}>{BIN}</button></div> : null)}
            {list.map(x => { const t = titleOf(x), s = INDS[x.kind].lines[0]; return <div key={x.id} className={'ind-on' + (x.hidden ? ' off' : '')}><i style={{ background: styleOf(x, s.k).c }} /><b>{t}</b><span className="spacer" />
              <button aria-label={`${x.hidden ? 'Show' : 'Hide'} ${t}`} title={x.hidden ? 'Show' : 'Hide'} onClick={() => put(list.map(y => (y.id === x.id ? { ...y, hidden: !y.hidden || undefined } : y)))}>{x.hidden ? EYE_OFF : EYE}</button>
              <button aria-label={`Settings of ${t}`} title="Settings" onClick={() => { onClose(); onSettings(x.id); }}>{GEAR}</button><button aria-label={`Copy ${t}`} title="One more like this" onClick={() => put([...list, { ...JSON.parse(JSON.stringify(x)), id: newIndicator({ kind: x.kind }, []).id }])}>{COPY}</button>
              <button aria-label={`Remove ${t}`} title="Remove" onClick={() => put(list.filter(y => y.id !== x.id))}>{BIN}</button></div>; })}
            {!list.length && !chart.volume && !chart.vwap && !(chart.xray && bots) && !(chart.heat && flow) && <p className="note">Nothing yet. Pick one on the right.</p>}
            <h3>Sets</h3>
            {sets.map(t => <div key={t.id} className="ind-on"><button className="ind-set" title={t.list.map(titleOf).join(', ')} onClick={() => put(JSON.parse(JSON.stringify(readIndicators(t.list))).map((x: Indicator) => ({ ...x, id: newIndicator({ kind: x.kind }, []).id })))}>{t.name}</button><span className="spacer" /><button aria-label={`Delete the set ${t.name}`} title="Delete this set" onClick={() => onChart({ indSets: sets.filter(y => y.id !== t.id) })}>{BIN}</button></div>)}
            {name == null ? <button className="btn" disabled={!list.length} onClick={() => setName('')}>Save these as a set…</button>
              : <form className="ind-save" onSubmit={e => { e.preventDefault(); const s = name.trim(); if (!s) return; onChart({ indSets: [...sets.filter(x => x.name !== s), { id: 's' + Date.now().toString(36), name: s, list: JSON.parse(JSON.stringify(list)) }] }); setName(null); }}><input autoFocus maxLength={40} value={name} onChange={e => setName(e.target.value)} placeholder="Name of the set" aria-label="Name of the set" /><button className="btn primary" disabled={!name.trim()}>Save</button></form>}
          </section>
          <section aria-label="Add an indicator">
            {dry && <p className="note">The candles of this chart have no volume. Volume and VWAP stay empty; a volume profile and an anchored VWAP count time instead and say so.</p>}
            {base.length > 0 && <><h3>Built in</h3>{base.map(b => <button key={b.k} className={'ind-add' + (chart[b.k] ? ' has' : '')} aria-pressed={!!chart[b.k]} onClick={() => onChart({ [b.k]: !chart[b.k] })}><b>{b.name}</b><small>{b.hint}</small><em>{chart[b.k] ? 'on' : ''}</em></button>)}</>}
            {IND_GROUPS.map(g => { const l = found.filter(c => c.group === g); return l.length ? <div key={g}><h3>{g}</h3>{l.map(c => { const k = n(c.kind, c.p?.type); return <button key={c.id} className={'ind-add' + (k ? ' has' : '')} onClick={() => add(c)}><b>{c.name}</b><small>{c.hint}</small><em>{k ? `${k} on the chart` : ''}</em></button>; })}</div> : null; })}
            {!found.length && !base.length && <p className="note">Nothing with “{q}”. There are {CATALOG.length} indicators: averages, Supertrend, ADX, levels, pivots, VWAP bands, volume profile, RSI, MACD, stochastic, Bollinger, ATR.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}

const TFS = ALL_TFS.map(String);
/** Inputs, style and timeframes of one indicator. Changes show at once; Cancel takes them back. */
export function IndicatorSettings({ ind, chart, onChart, onClose }: { ind: Indicator; chart: ChartPrefs; onChart: (p: Partial<ChartPrefs>) => void; onClose: () => void }) {
  const [tab, setTab] = useState<'in' | 'style' | 'tf'>(INDS[ind.kind].inputs.length ? 'in' : 'style'), first = useRef(ind), list = readIndicators(chart.indicators), D = INDS[ind.kind], p = paramsOf(ind);
  const put = (x: Indicator) => onChart({ indicators: list.map(y => (y.id === ind.id ? x : y)) }), cancel = () => { put(first.current); onClose(); }, box = useDialog(cancel), move = useMove();
  const inp = (k: string, v: Val) => put({ ...ind, p: { ...p, [k]: v } }), sty = (k: string, v: LineStyle) => put({ ...ind, s: { ...ind.s, [k]: { ...ind.s?.[k], ...v } } });
  const tfs = ind.tfs ?? null, usable = D.intraday ? TFS.filter(t => /^\d+$/.test(t)) : TFS, own = chart.indDefaults?.[ind.kind];
  return (
    <div className="overlay clear" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog cs-dialog is-dialog" role="dialog" aria-modal="true" aria-label={`Settings: ${D.name}`} tabIndex={-1} ref={box} style={move.style}>
        <div className="dialog-head move" {...move.head}><h2>{D.name}</h2><button className="icon-btn" aria-label="Close" onClick={onClose}>×</button></div>
        <div className="is-tabs" role="tablist" aria-label="Settings of the indicator">{([['in', 'Inputs'], ['style', 'Style'], ['tf', 'Timeframes']] as const).map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{l}</button>)}</div>
        <div className="cs-body" role="tabpanel">
          {tab === 'in' && D.inputs.map(i => i.type === 'chk' ? <label key={i.k} className="cs-row check"><input type="checkbox" checked={!!p[i.k]} onChange={e => inp(i.k, e.target.checked)} /> {i.label}</label>
            : i.type === 'sel' ? <label key={i.k} className="cs-row"><span>{i.label}</span><select value={String(p[i.k])} onChange={e => inp(i.k, e.target.value)}>{i.list!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            : <label key={i.k} className="cs-row"><span>{i.label}{i.hint && <small className="muted"> ({i.hint})</small>}</span><NumBox min={i.min ?? 0} max={i.max ?? 1e6} step={i.step ?? 1} value={Number(p[i.k])} onValue={v => inp(i.k, i.step && i.step < 1 ? v : Math.round(v))} aria-label={i.label} /></label>)}
          {tab === 'style' && D.lines.map(l => { const s = styleOf(ind, l.k), draws = !l.as; return <div key={l.k} className="cs-row"><label className="cs-row check"><input type="checkbox" checked={!s.off} onChange={e => sty(l.k, { off: !e.target.checked })} /> {l.label}</label><span className="cs-pair"><span className="cs-color"><input type="color" value={s.c} aria-label={`Colour: ${l.label}`} onChange={e => sty(l.k, { c: e.target.value })} /></span>
            {draws && <><select aria-label={`Width: ${l.label}`} value={s.w} onChange={e => sty(l.k, { w: Number(e.target.value) })}>{[1, 1.5, 2, 3, 4].map(w => <option key={w} value={w}>{w} px</option>)}</select><select aria-label={`Line: ${l.label}`} value={s.l} onChange={e => sty(l.k, { l: e.target.value as LineKind })}><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select></>}</span></div>; })}
          {tab === 'tf' && <><p className="note">Shown on these timeframes.{D.intraday ? ' It needs candles of a day or less.' : ''}</p><div className="is-tfs">{ALL_TFS.filter(t => usable.includes(String(t))).map(t => { const on = !tfs || tfs.includes(String(t)); return <label key={String(t)} className="cs-row check" title={CLASS_SPAN[String(t)]}><input type="checkbox" checked={on} onChange={() => { const next = usable.filter(x => (x === String(t) ? !on : !tfs || tfs.includes(x))); put({ ...ind, tfs: next.length === usable.length ? null : next }); }} /> {tfName(t)}</label>; })}</div></>}
        </div>
        <div className="cs-foot">
          <button className="btn" title="New ones of this kind start like this" onClick={() => onChart({ indDefaults: { ...chart.indDefaults, [ind.kind]: { p, ...(ind.s ? { s: ind.s } : {}) } } })}>Save as default</button>
          <button className="btn" title="The values it came with" onClick={() => { put({ ...ind, p: { ...defaultParams(ind.kind), ...(ind.kind === 'ma' ? { type: p.type } : {}) }, s: undefined }); if (own) { const { [ind.kind]: _, ...rest } = chart.indDefaults!; void _; onChart({ indDefaults: rest, indicators: list.map(y => (y.id === ind.id ? { ...ind, p: { ...defaultParams(ind.kind), ...(ind.kind === 'ma' ? { type: p.type } : {}) }, s: undefined } : y)) }); } }}>Reset</button>
          <span className="spacer" /><button className="btn" onClick={cancel}>Cancel</button><button className="btn primary" onClick={onClose}>OK</button>
        </div>
      </div>
    </div>
  );
}
