// Drawing settings (0.18.0): TradingView-like window for one drawing, opened by double-clicking it or with ⚙ in the
// selection bar. Tabs: Style, Text, Coordinates, Visibility. Changes show at once; Cancel puts everything back (one
// undo step), OK keeps them (also one undo step). "Save as default" makes this look the start of every new drawing of
// the same tool; "Use default" gives this drawing that look.
import { CLASS_SPAN, tfClass, tfName } from '../chart/timeframes';
import { useRef, useState, type KeyboardEvent } from 'react';
import { cityOf, shownZone, utcOf } from '../core/time';
import type { Market } from '../core/sim/market';
import { TOOL_OPTIONS, canExtend, canExtendSides, hasLevels, hasTextPos, hasZoneFill, isFree, isMark, isTimeOnly, optOf, toolPoints, isLocked, lineOf, textPosOf, toolLabel, type OptValue, type DrawStyle, type Drawing, type DrawingSet, type TextH, type TextV, type ToolDefault, type ToolKind } from '../chart/drawings';
import { TF_LIST } from './format';
import { NumBox, useDialog } from './inputs';

/** Enter in a coordinate box applies it, like leaving the box. */
const enterDone = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur(); };

export type SettingsTab = 'style' | 'text' | 'coords' | 'visibility';
const hasFill = (k: ToolKind) => hasZoneFill(k) || hasLevels(k);
const hasLine = (k: ToolKind) => k !== 'text' && k !== 'icon';
const hasWidth = (k: ToolKind) => !isMark(k) || k === 'upm' || k === 'dnm';
const NTH = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh'];
/** Which points can be typed: none for a stroke drawn by hand; a circle's are its middle and its edge. */
const pointNames = (k: ToolKind, n: number) => (isFree(k) ? [] : toolPoints(k) === 1 ? ['Point'] : k === 'circle' ? ['Centre', 'Edge'] : k === 'callout' ? ['Tip', 'Text box'] : Array.from({ length: Math.min(n, 20) }, (_, i) => (NTH[i] ? NTH[i] + ' point' : `Point ${i + 1}`)));

interface Props {
  ds: DrawingSet; id: string; version: number; tab: SettingsTab; mk: Market;
  defaults: Partial<Record<ToolKind, ToolDefault>>; base: DrawStyle;
  onDefaults: (d: Partial<Record<ToolKind, ToolDefault>>) => void;
  onLevels: () => void; onClose: () => void;
}

export function DrawingSettings({ ds, id, version, tab: tab0, mk, defaults, base, onDefaults, onLevels, onClose }: Props) {
  void version;
  const [tab, setTab] = useState<SettingsTab>(tab0);
  const changed = useRef(false);
  const d = ds.items[id];
  const [coordErr, setCoordErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);                      // the text box of a Text drawing was emptied: the chart keeps the last text
  const cancelRef = useRef<() => void>(onClose);
  const dlg = useDialog(() => cancelRef.current());               // Esc works at once, not only after a click in the window (0.26.3)
  if (!d) return null;
  const locked = isLocked(d, ds.folders), s = d.style, k = d.kind;
  const apply = (patch: Partial<Drawing>) => { if (locked) return; ds.update(id, patch, !changed.current); changed.current = true; setSaved(null); };
  const setStyle = (p: Partial<DrawStyle>) => apply({ style: { ...s, ...p, ...(p.line ? { dash: p.line !== 'solid' } : {}) } });
  const cancel = () => { if (changed.current) ds.undo(); onClose(); };
  cancelRef.current = cancel;
  const lookOf = (): ToolDefault => ({ style: { ...s }, ...(canExtendSides(k) ? { extendLeft: !!d.extendLeft, extendRight: !!d.extendRight } : {}), ...(canExtend(k) ? { extend: !!d.extend } : {}), ...(d.opt && TOOL_OPTIONS[k] ? { opt: { ...d.opt } } : {}),
    ...(hasLevels(k) && d.levels ? { levels: d.levels.map(l => ({ ...l })) } : {}), ...(k === 'gann' && d.tlevels ? { tlevels: d.tlevels.map(l => ({ ...l })) } : {}), ...(d.reverse ? { reverse: true } : {}),
    ...(hasTextPos(k) && d.textH ? { textH: d.textH } : {}), ...(hasTextPos(k) && d.textV ? { textV: d.textV } : {}) });
  const names = pointNames(k, d.pts.length), words = k === 'text' || k === 'note' || k === 'callout', noText = k === 'plabel' || k === 'icon' || k === 'range' || k === 'prange' || k === 'drange';
  const tabs: [SettingsTab, string][] = [['style', 'Style'], ...(k === 'range' || k === 'prange' || k === 'drange' ? [] : [['text', noText ? 'Size' : 'Text']] as [SettingsTab, string][]), ...(names.length ? [['coords', 'Coordinates']] as [SettingsTab, string][] : []), ['visibility', 'Visibility']];
  const setOpt = (key: string, v: OptValue) => apply({ opt: { ...d.opt, [key]: v } });
  const tfs = d.tfs ?? TF_LIST.map(t => t.tf);
  const pct = (v: number | undefined, def: number) => Math.round((v ?? def) * 100);

  const setPoint = (i: number, field: 'p' | 'date' | 'time', value: string) => {
    const pts = d.pts.map(x => ({ ...x }));
    const a = pts[i], day = Math.floor(a.g / mk.DAY), at = (date: string, time: string) => { const [y, mo, dd] = date.split('-').map(Number), [h, m] = time.split(':').map(Number); return utcOf(shownZone(), y, mo, dd, h * 60 + m); };      // what is typed is in the player's time zone (0.39.0)
    if (field === 'p') { const v = Number(value); if (!(v > 0)) { setCoordErr('Enter a price above 0.'); return; } a.p = Math.round(v * 100) / 100; }
    else if (field === 'date') { const ms = /^\d{4}-\d\d-\d\d$/.test(value) ? at(value, mk.clock(a.g)) : NaN, g = ms > mk.utc(0) - 1 && ms < mk.utc(mk.days.length * mk.DAY - 1) ? mk.gAt(ms) : -1; if (g < 0 || mk.utc(g) !== ms) { setCoordErr(`${value} is not a trading day in this market.`); return; } a.g = g; }
    else { const ms = /^\d{1,2}:\d{2}$/.test(value) ? at(mk.dayOf(a.g), value) : NaN, g = ms > 0 ? mk.gAt(ms) : -1; if (g < 0 || mk.utc(g) !== ms) { setCoordErr(`Time must be between ${mk.clock(day * mk.DAY)} and ${mk.clock(day * mk.DAY + mk.DAY - 1)}.`); return; } a.g = g; }
    setCoordErr(null); apply({ pts });
  };

  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) cancel(); }}>
      <div className="dialog ds-dialog" role="dialog" aria-modal="true" aria-label={`${toolLabel(k)} settings`} tabIndex={-1} ref={dlg}>
        <div className="dialog-head"><h2>{toolLabel(k)}{d.name ? ` · ${d.name}` : ''}</h2><button className="icon-btn" aria-label="Close" onClick={cancel}>×</button></div>
        <div className="ds-tabs seg" role="tablist" aria-label="Settings">
          {tabs.map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{l}</button>)}
        </div>
        <div className="ds-body">
          {locked && <p className="note warn-t">This drawing is locked. Unlock it to change it.</p>}
          {tab === 'style' && (<>
            {hasLine(k) && <fieldset className="ds-set"><legend>Line</legend>
              <div className="ds-row"><label>Colour <input type="color" value={s.color} disabled={locked} onChange={e => setStyle({ color: e.target.value })} /></label>
                <label className="ds-grow">Opacity <input type="range" min={10} max={100} step={5} value={pct(s.opacity, 1)} disabled={locked} onChange={e => setStyle({ opacity: Number(e.target.value) / 100 })} aria-label="Line opacity" /><span className="mono">{pct(s.opacity, 1)}%</span></label></div>
              {hasWidth(k) && <div className="ds-row"><span className="ds-lbl">{k === 'upm' || k === 'dnm' ? 'Size' : 'Width'}</span>
                <div className="seg" role="group" aria-label="Line width">{([1, 2, 3, 4] as const).map(w => <button key={w} className={s.width === w ? 'on' : ''} aria-pressed={s.width === w} disabled={locked} onClick={() => setStyle({ width: w })}>{w}px</button>)}</div></div>}
              {!isMark(k) && k !== 'marker' && <div className="ds-row"><span className="ds-lbl">Style</span>
                <div className="seg" role="group" aria-label="Line style">{(['solid', 'dashed', 'dotted'] as const).map(l => <button key={l} className={lineOf(s) === l ? 'on' : ''} aria-pressed={lineOf(s) === l} disabled={locked} onClick={() => setStyle({ line: l })}>{l[0].toUpperCase() + l.slice(1)}</button>)}</div></div>}
            </fieldset>}
            {hasFill(k) && <fieldset className="ds-set"><legend>Background</legend>
              <div className="ds-row"><label className="check"><input type="checkbox" checked={!!s.fill} disabled={locked} onChange={e => setStyle({ fill: e.target.checked })} /> {k === 'rect' ? 'Fill the zone' : hasZoneFill(k) ? 'Fill the shape' : 'Colour between the levels'}</label></div>
              {hasZoneFill(k) && <div className="ds-row"><label>Colour <input type="color" value={s.fillColor ?? s.color} disabled={locked || !s.fill} onChange={e => setStyle({ fillColor: e.target.value })} /></label>
                <label className="ds-grow">Opacity <input type="range" min={5} max={80} step={5} value={pct(s.fillOpacity, 0.16)} disabled={locked || !s.fill} onChange={e => setStyle({ fillOpacity: Number(e.target.value) / 100 })} aria-label="Background opacity" /><span className="mono">{pct(s.fillOpacity, 0.16)}%</span></label></div>}
            </fieldset>}
            {(canExtendSides(k) || canExtend(k) || hasLevels(k)) && <fieldset className="ds-set"><legend>Lines</legend>
              {canExtendSides(k) && <div className="ds-row">
                <label className="check"><input type="checkbox" checked={!!d.extendLeft} disabled={locked} onChange={e => apply({ extendLeft: e.target.checked })} /> Extend left</label>
                <label className="check"><input type="checkbox" checked={!!d.extendRight} disabled={locked} onChange={e => apply({ extendRight: e.target.checked })} /> Extend right</label></div>}
              {canExtend(k) && <label className="check"><input type="checkbox" checked={!!d.extend} disabled={locked} onChange={e => apply({ extend: e.target.checked })} /> {k === 'rect' ? 'Continue the zone to the right edge' : k === 'frvp' ? 'Continue the POC line to the right edge' : k === 'regress' ? 'Continue the lines to the right edge' : 'Continue the level lines to the right edge'}</label>}
              {hasLevels(k) && <div className="ds-row">
                {(k === 'fib' || k === 'gann' || k === 'fibext') && <label className="check"><input type="checkbox" checked={!!d.reverse} disabled={locked} onChange={e => apply({ reverse: e.target.checked })} /> Reverse</label>}
                <button className="btn small" disabled={locked} onClick={() => { onClose(); onLevels(); }}>Levels…</button></div>}
            </fieldset>}
            {TOOL_OPTIONS[k] && <fieldset className="ds-set"><legend>{toolLabel(k)}</legend>
              {TOOL_OPTIONS[k]!.map(o => { const v = optOf(d, o.key)!; return (
                <div key={o.key} className="ds-row">
                  {o.type === 'check' ? <label className="check"><input type="checkbox" checked={!!v} disabled={locked} onChange={e => setOpt(o.key, e.target.checked)} /> {o.label}</label>
                    : <label className="ds-opt"><span>{o.label}</span>
                        {o.type === 'num' ? <NumBox min={o.min!} max={o.max!} step="any" value={Number(v)} disabled={locked} onValue={x => setOpt(o.key, x)} />
                          : o.type === 'color' ? <input type="color" value={String(v)} disabled={locked} onChange={e => setOpt(o.key, e.target.value)} />
                          : <select value={String(v)} disabled={locked} onChange={e => setOpt(o.key, e.target.value)}>{o.choices!.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select>}
                      </label>}
                </div>); })}
            </fieldset>}
          </>)}
          {tab === 'text' && <fieldset className="ds-set"><legend>{noText ? 'Size and look' : words ? 'Text' : 'Label on the drawing'}</legend>
            {!noText && <textarea rows={3} value={empty ? '' : d.text ?? ''} disabled={locked} placeholder={words ? 'Text' : 'Label (optional)'} aria-label="Text" autoFocus
              onChange={e => { const t = e.target.value, none = k === 'text' && !t.trim(); setEmpty(none); if (!none) apply({ text: t || undefined }); }} onBlur={() => setEmpty(false)} />}
            <div className="ds-row">
              <label>Size <NumBox min={8} max={k === 'icon' ? 120 : 40} value={s.textSize ?? (k === 'text' ? 12 + s.width : k === 'icon' ? 26 : 12)} disabled={locked} onValue={v => setStyle({ textSize: v })} /></label>
              <label className="check"><input type="checkbox" checked={s.bold !== false} disabled={locked} onChange={e => setStyle({ bold: e.target.checked ? undefined : false })} /> Bold</label>
              <label className="check"><input type="checkbox" checked={!!s.italic} disabled={locked} onChange={e => setStyle({ italic: e.target.checked })} /> Italic</label>
              <label>Colour <input type="color" value={s.textColor ?? s.color} disabled={locked} onChange={e => setStyle({ textColor: e.target.value })} /></label>
            </div>
            {hasTextPos(k) && (() => {
              const pos = textPosOf(d);
              const H: [TextH, string][] = k === 'vline' ? [['left', 'Left'], ['center', 'On line'], ['right', 'Right']] : [['left', 'Left'], ['center', 'Center'], ['right', 'Right']];
              const V: [TextV, string][] = k === 'rect' || k === 'vline' ? [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']] : [['top', 'Above'], ['middle', 'On line'], ['bottom', 'Below']];
              return (<div className="ds-row">
                <span className="ds-lab">Position</span>
                <div className="seg" role="group" aria-label="Label position along the drawing">{H.map(([v, l]) => <button key={v} className={pos.h === v ? 'on' : ''} aria-pressed={pos.h === v} disabled={locked} onClick={() => apply({ textH: v })}>{l}</button>)}</div>
                <div className="seg" role="group" aria-label="Label position up or down">{V.map(([v, l]) => <button key={v} className={pos.v === v ? 'on' : ''} aria-pressed={pos.v === v} disabled={locked} onClick={() => apply({ textV: v })}>{l}</button>)}</div>
              </div>);
            })()}
            {!words && !noText && <p className="muted small">The label shows on the drawing in this size and colour{hasTextPos(k) ? ', where Position puts it' : ''}.</p>}
          </fieldset>}
          {tab === 'coords' && <fieldset className="ds-set"><legend>Coordinates</legend>
            {d.pts.slice(0, names.length).map((a, i) => {
              const date = mk.dayOf(Math.round(a.g)), time = mk.clock(Math.round(a.g));
              return (
                <div className="ds-point" key={i}><b>{names[i]}</b>
                  {!isTimeOnly(k) && <label>Price <input type="number" step="0.05" defaultValue={a.p} key={'p' + a.p} disabled={locked} onKeyDown={enterDone} onBlur={e => { if (Number(e.target.value) !== a.p) setPoint(i, 'p', e.target.value); }} /></label>}
                  {k !== 'hline' && <label>Date <input type="date" defaultValue={date} min={mk.dayOf(0)} max={mk.dayOf(mk.days.length * mk.DAY - 1)} key={'d' + date} disabled={locked} onKeyDown={enterDone} onBlur={e => { if (e.target.value && e.target.value !== date) setPoint(i, 'date', e.target.value); }} /></label>}
                  {k !== 'hline' && <label>Time <input type="time" step={60} defaultValue={time} key={'t' + time} disabled={locked} onKeyDown={enterDone} onBlur={e => { if (e.target.value && e.target.value !== time) setPoint(i, 'time', e.target.value); }} /></label>}
                </div>
              );
            })}
            {coordErr && <p className="small warn-t" role="alert">{coordErr}</p>}
            <p className="muted small">Times are in your time zone, {cityOf(shownZone())}: a session runs from {mk.clock(0)} to {mk.clock(mk.DAY - 1)}. A drawing made on a daily or bigger chart keeps the day.</p>
          </fieldset>}
          {tab === 'visibility' && <fieldset className="ds-set"><legend>Show on these timeframes</legend>
            <label className="check"><input type="checkbox" checked={!d.tfs} disabled={locked} onChange={e => apply({ tfs: e.target.checked ? null : [tfClass(d.tf0)] })} /> All timeframes</label>
            <div className="ds-tfs">{TF_LIST.map(t => (
              <label key={String(t.tf)} className="check" title={CLASS_SPAN[String(t.tf)]}><input type="checkbox" checked={tfs.includes(t.tf)} disabled={locked}
                onChange={e => { const next = e.target.checked ? [...tfs, t.tf] : tfs.filter(x => x !== t.tf); apply({ tfs: next.length === TF_LIST.length ? null : next.length ? next : [t.tf] }); }} /> {t.label}</label>
            ))}</div>
            <p className="muted small">Drawn on {tfName(d.tf0)}. At least one timeframe stays on; to hide it everywhere use the eye in the object tree.</p>
          </fieldset>}
        </div>
        <div className="ds-foot">
          <button className="btn small" disabled={locked} onClick={() => { onDefaults({ ...defaults, [k]: lookOf() }); setSaved(`Saved: new ${toolLabel(k).toLowerCase()}s start like this.`); }} title={`New ${toolLabel(k).toLowerCase()}s start with this look`}>Save as default</button>
          <button className="btn small" disabled={locked} onClick={() => { const t = defaults[k]; apply({ style: { ...base, ...(t?.style ?? {}) } as DrawStyle, ...(t && canExtendSides(k) ? { extendLeft: !!t.extendLeft, extendRight: !!t.extendRight } : {}), ...(t && canExtend(k) ? { extend: !!t.extend } : {}), ...(TOOL_OPTIONS[k] ? { opt: t?.opt ? { ...t.opt } : undefined } : {}), ...(hasLevels(k) ? { levels: t?.levels?.map(l => ({ ...l })), reverse: !!t?.reverse } : {}) }); }}
            title={defaults[k] ? 'Give this drawing the saved default look' : 'Give this drawing the normal look'}>Use default</button>
          <span className="ds-saved small muted" role="status">{saved}</span>
          <span className="spacer" />
          <button className="btn" onClick={cancel}>Cancel</button>
          <button className="btn primary" onClick={onClose}>OK</button>
        </div>
      </div>
    </div>
  );
}
