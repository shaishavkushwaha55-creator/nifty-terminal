// Drawing settings (0.18.0): TradingView-like window for one drawing, opened by double-clicking it or with ⚙ in the
// selection bar. Tabs: Style, Text, Coordinates, Visibility. Changes show at once; Cancel puts everything back (one
// undo step), OK keeps them (also one undo step). "Save as default" makes this look the start of every new drawing of
// the same tool; "Use default" gives this drawing that look.
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { hasTextPos, isLocked, lineOf, textPosOf, toolLabel, type DrawStyle, type Drawing, type DrawingSet, type TextH, type TextV, type ToolDefault, type ToolKind } from '../chart/drawings';
import { TF_LIST } from './format';
import { NumBox, useDialog } from './inputs';

/** Enter in a coordinate box applies it, like leaving the box. */
const enterDone = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur(); };

export type SettingsTab = 'style' | 'text' | 'coords' | 'visibility';
const DAY = 375;
const pad = (n: number) => String(n).padStart(2, '0');
const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (m: number) => { const t = 555 + m; return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`; };
const hasFill = (k: ToolKind) => k === 'rect' || k === 'fib' || k === 'gann';
const hasLine = (k: ToolKind) => k !== 'text';
const pointNames = (k: ToolKind) => (k === 'hline' || k === 'hray' || k === 'vline' || k === 'text' ? ['Point'] : ['First point', 'Second point']);

interface Props {
  ds: DrawingSet; id: string; version: number; tab: SettingsTab; days: Date[];
  defaults: Partial<Record<ToolKind, ToolDefault>>; base: DrawStyle;
  onDefaults: (d: Partial<Record<ToolKind, ToolDefault>>) => void;
  onLevels: () => void; onClose: () => void;
}

export function DrawingSettings({ ds, id, version, tab: tab0, days, defaults, base, onDefaults, onLevels, onClose }: Props) {
  void version;
  const [tab, setTab] = useState<SettingsTab>(tab0);
  const changed = useRef(false);
  const d = ds.items[id];
  const dayIdx = useMemo(() => { const m = new Map<string, number>(); days.forEach((x, i) => m.set(dateKey(x), i)); return m; }, [days]);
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
  const lookOf = (): ToolDefault => ({ style: { ...s }, ...(k === 'trend' ? { extendLeft: !!d.extendLeft, extendRight: !!d.extendRight } : {}), ...(k === 'rect' || k === 'fib' ? { extend: !!d.extend } : {}),
    ...(hasTextPos(k) && d.textH ? { textH: d.textH } : {}), ...(hasTextPos(k) && d.textV ? { textV: d.textV } : {}) });
  const tabs: [SettingsTab, string][] = [['style', 'Style'], ['text', 'Text'], ['coords', 'Coordinates'], ['visibility', 'Visibility']];
  const tfs = d.tfs ?? TF_LIST.map(t => t.tf);
  const pct = (v: number | undefined, def: number) => Math.round((v ?? def) * 100);

  const setPoint = (i: number, field: 'p' | 'date' | 'time', value: string) => {
    const pts = d.pts.map(x => ({ ...x }));
    const a = pts[i], day = Math.floor(a.g / DAY), min = ((a.g % DAY) + DAY) % DAY;
    if (field === 'p') { const v = Number(value); if (!(v > 0)) { setCoordErr('Enter a price above 0.'); return; } a.p = Math.round(v * 100) / 100; }
    else if (field === 'date') { const di = dayIdx.get(value); if (di == null) { setCoordErr(`${value} is not a trading day in this market.`); return; } a.g = di * DAY + min; }
    else { const m = /^(\d{1,2}):(\d{2})$/.exec(value); const mm = m ? Number(m[1]) * 60 + Number(m[2]) - 555 : -1; if (!(mm >= 0 && mm < DAY)) { setCoordErr('Time must be between 09:15 and 15:29.'); return; } a.g = day * DAY + mm; }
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
              <div className="ds-row"><span className="ds-lbl">Width</span>
                <div className="seg" role="group" aria-label="Line width">{([1, 2, 3, 4] as const).map(w => <button key={w} className={s.width === w ? 'on' : ''} aria-pressed={s.width === w} disabled={locked} onClick={() => setStyle({ width: w })}>{w}px</button>)}</div></div>
              <div className="ds-row"><span className="ds-lbl">Style</span>
                <div className="seg" role="group" aria-label="Line style">{(['solid', 'dashed', 'dotted'] as const).map(l => <button key={l} className={lineOf(s) === l ? 'on' : ''} aria-pressed={lineOf(s) === l} disabled={locked} onClick={() => setStyle({ line: l })}>{l[0].toUpperCase() + l.slice(1)}</button>)}</div></div>
            </fieldset>}
            {hasFill(k) && <fieldset className="ds-set"><legend>Background</legend>
              <div className="ds-row"><label className="check"><input type="checkbox" checked={!!s.fill} disabled={locked} onChange={e => setStyle({ fill: e.target.checked })} /> {k === 'rect' ? 'Fill the zone' : 'Colour between the levels'}</label></div>
              {k === 'rect' && <div className="ds-row"><label>Colour <input type="color" value={s.fillColor ?? s.color} disabled={locked || !s.fill} onChange={e => setStyle({ fillColor: e.target.value })} /></label>
                <label className="ds-grow">Opacity <input type="range" min={5} max={80} step={5} value={pct(s.fillOpacity, 0.16)} disabled={locked || !s.fill} onChange={e => setStyle({ fillOpacity: Number(e.target.value) / 100 })} aria-label="Background opacity" /><span className="mono">{pct(s.fillOpacity, 0.16)}%</span></label></div>}
            </fieldset>}
            {(k === 'trend' || k === 'rect' || k === 'fib' || k === 'gann') && <fieldset className="ds-set"><legend>Lines</legend>
              {k === 'trend' && <div className="ds-row">
                <label className="check"><input type="checkbox" checked={!!d.extendLeft} disabled={locked} onChange={e => apply({ extendLeft: e.target.checked })} /> Extend left</label>
                <label className="check"><input type="checkbox" checked={!!d.extendRight} disabled={locked} onChange={e => apply({ extendRight: e.target.checked })} /> Extend right</label></div>}
              {(k === 'rect' || k === 'fib') && <label className="check"><input type="checkbox" checked={!!d.extend} disabled={locked} onChange={e => apply({ extend: e.target.checked })} /> {k === 'rect' ? 'Continue the zone to the right edge' : 'Continue the level lines to the right edge'}</label>}
              {(k === 'fib' || k === 'gann') && <div className="ds-row">
                <label className="check"><input type="checkbox" checked={!!d.reverse} disabled={locked} onChange={e => apply({ reverse: e.target.checked })} /> Reverse</label>
                <button className="btn small" disabled={locked} onClick={() => { onClose(); onLevels(); }}>Levels…</button></div>}
            </fieldset>}
          </>)}
          {tab === 'text' && <fieldset className="ds-set"><legend>{k === 'text' ? 'Text' : 'Label on the drawing'}</legend>
            <textarea rows={3} value={empty ? '' : d.text ?? ''} disabled={locked} placeholder={k === 'text' ? 'Text' : 'Label (optional)'} aria-label="Text" autoFocus
              onChange={e => { const t = e.target.value, none = k === 'text' && !t.trim(); setEmpty(none); if (!none) apply({ text: t || undefined }); }} onBlur={() => setEmpty(false)} />
            <div className="ds-row">
              <label>Size <NumBox min={8} max={40} value={s.textSize ?? (k === 'text' ? 12 + s.width : 12)} disabled={locked} onValue={v => setStyle({ textSize: v })} /></label>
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
            {k !== 'text' && <p className="muted small">The label shows on the drawing in this size and colour{hasTextPos(k) ? ', where Position puts it' : ''}.</p>}
          </fieldset>}
          {tab === 'coords' && <fieldset className="ds-set"><legend>Coordinates</legend>
            {d.pts.slice(0, pointNames(k).length).map((a, i) => {
              const day = Math.floor(a.g / DAY), min = ((a.g % DAY) + DAY) % DAY, date = days[day] ? dateKey(days[day]) : '';
              return (
                <div className="ds-point" key={i}><b>{pointNames(k)[i]}</b>
                  {k !== 'vline' && <label>Price <input type="number" step="0.05" defaultValue={a.p} key={'p' + a.p} disabled={locked} onKeyDown={enterDone} onBlur={e => { if (Number(e.target.value) !== a.p) setPoint(i, 'p', e.target.value); }} /></label>}
                  {k !== 'hline' && <label>Date <input type="date" defaultValue={date} min={days.length ? dateKey(days[0]) : undefined} max={days.length ? dateKey(days[days.length - 1]) : undefined} key={'d' + date} disabled={locked} onKeyDown={enterDone} onBlur={e => { if (e.target.value && e.target.value !== date) setPoint(i, 'date', e.target.value); }} /></label>}
                  {k !== 'hline' && <label>Time <input type="time" step={60} min="09:15" max="15:29" defaultValue={hhmm(min)} key={'t' + min} disabled={locked} onKeyDown={enterDone} onBlur={e => { if (e.target.value && e.target.value !== hhmm(min)) setPoint(i, 'time', e.target.value); }} /></label>}
                </div>
              );
            })}
            {coordErr && <p className="small warn-t" role="alert">{coordErr}</p>}
            <p className="muted small">Times are the market's (09:15 to 15:29). A drawing made on a daily or bigger chart keeps the day.</p>
          </fieldset>}
          {tab === 'visibility' && <fieldset className="ds-set"><legend>Show on these timeframes</legend>
            <label className="check"><input type="checkbox" checked={!d.tfs} disabled={locked} onChange={e => apply({ tfs: e.target.checked ? null : [d.tf0] })} /> All timeframes</label>
            <div className="ds-tfs">{TF_LIST.map(t => (
              <label key={String(t.tf)} className="check"><input type="checkbox" checked={tfs.includes(t.tf)} disabled={locked}
                onChange={e => { const next = e.target.checked ? [...tfs, t.tf] : tfs.filter(x => x !== t.tf); apply({ tfs: next.length === TF_LIST.length ? null : next.length ? next : [t.tf] }); }} /> {t.label}</label>
            ))}</div>
            <p className="muted small">Drawn on {TF_LIST.find(t => t.tf === d.tf0)?.label ?? String(d.tf0)}. At least one timeframe stays on; to hide it everywhere use the eye in the object tree.</p>
          </fieldset>}
        </div>
        <div className="ds-foot">
          <button className="btn small" disabled={locked} onClick={() => { onDefaults({ ...defaults, [k]: lookOf() }); setSaved(`Saved: new ${toolLabel(k).toLowerCase()}s start like this.`); }} title={`New ${toolLabel(k).toLowerCase()}s start with this look`}>Save as default</button>
          <button className="btn small" disabled={locked} onClick={() => { const t = defaults[k]; apply({ style: { ...base, ...(t?.style ?? {}) } as DrawStyle, ...(t && k === 'trend' ? { extendLeft: !!t.extendLeft, extendRight: !!t.extendRight } : {}) }); }}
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
