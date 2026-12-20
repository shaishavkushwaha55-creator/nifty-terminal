// Drawing tools: the toolbar on the chart's left, the style bar for the selected drawing, and the text dialog.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { COLORS, TOOLS, isLocked, type DrawingSet, type DrawStyle, type ToolKind } from '../chart/drawings';

const I = (d: string) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
export const TOOL_ICON: Record<ToolKind | 'cursor', ReactElement> = {
  cursor: I('M5 3l13 8-6 1.5L9 19z'),
  trend: I('M4 19L20 5M4 19h0M20 5h0'),
  ray: I('M4 18L14 9M14 9l6-5M4 18h0'),
  arrow: I('M5 19L19 5M19 5h-7M19 5v7'),
  hline: I('M3 12h18'),
  hray: I('M7 12h14M7 12h0'),
  vline: I('M12 3v18'),
  rect: I('M4 6h16v12H4z'),
  text: I('M6 6h12M12 6v13M9 19h6'),
  range: I('M12 4v16M8 8l4-4 4 4M8 16l4 4 4-4')
};

interface BarProps {
  tool: ToolKind | null; onTool: (t: ToolKind | null) => void;
  ds: DrawingSet; version: number; shown: boolean; onShown: (on: boolean) => void;
  selected: string | null; onDelete: () => void;
}
export function DrawingToolbar({ tool, onTool, ds, version, shown, onShown, selected, onDelete }: BarProps) {
  void version;
  return (
    <div className="draw-bar" role="toolbar" aria-label="Drawing tools" aria-orientation="vertical">
      <button className={'db' + (tool === null ? ' on' : '')} aria-pressed={tool === null} title="Cursor: select, move and resize drawings (Esc)" onClick={() => onTool(null)}>{TOOL_ICON.cursor}</button>
      {TOOLS.map(t => (
        <button key={t.kind} className={'db' + (tool === t.kind ? ' on' : '')} aria-pressed={tool === t.kind} aria-label={t.label}
          title={t.label + (t.key ? ` (${t.key})` : '') + (t.points === 2 ? ': drag, or click two points' : ': click once')}
          onClick={() => onTool(tool === t.kind ? null : t.kind)}>{TOOL_ICON[t.kind]}</button>
      ))}
      <span className="db-sep" />
      <button className="db" disabled={!ds.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" onClick={() => ds.undo()}>{I('M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3')}</button>
      <button className="db" disabled={!ds.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo" onClick={() => ds.redo()}>{I('M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3')}</button>
      <button className={'db' + (!shown ? ' on' : '')} aria-pressed={!shown} title={shown ? 'Hide all drawings' : 'Show all drawings'} aria-label={shown ? 'Hide all drawings' : 'Show all drawings'} onClick={() => onShown(!shown)}>
        {shown ? I('M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z') : I('M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.3 4.2M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 004.4-1')}
      </button>
      <button className="db" disabled={!selected || (!!selected && !!ds.items[selected] && isLocked(ds.items[selected], ds.folders))} title="Delete the selected drawing (Delete)" aria-label="Delete the selected drawing" onClick={onDelete}>{I('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3')}</button>
    </div>
  );
}

interface StyleProps { ds: DrawingSet; id: string; version: number; onStyle: (s: DrawStyle) => void; onEditText: () => void; onDelete: () => void; onClose: () => void }
/** Floating bar above the chart for the selected drawing. */
export function SelectionBar({ ds, id, version, onStyle, onEditText, onDelete, onClose }: StyleProps) {
  void version;
  const d = ds.items[id]; if (!d) return null;
  const locked = isLocked(d, ds.folders);
  const set = (p: Partial<DrawStyle>) => { const s = { ...d.style, ...p }; ds.update(id, { style: s }); onStyle(s); };
  return (
    <div className="sel-bar" role="toolbar" aria-label="Selected drawing">
      {COLORS.map(c => <button key={c} className={'sw' + (d.style.color === c ? ' on' : '')} style={{ background: c }} aria-label={`Colour ${c}`} aria-pressed={d.style.color === c} disabled={locked} onClick={() => set({ color: c })} />)}
      <span className="sb-sep" />
      {([1, 2, 3] as const).map(w => <button key={w} className={'sbw' + (d.style.width === w ? ' on' : '')} aria-pressed={d.style.width === w} disabled={locked} title={`Line width ${w}`} onClick={() => set({ width: w })}><i style={{ height: w + 0.5 }} /></button>)}
      <button className={'sbt' + (d.style.dash ? ' on' : '')} aria-pressed={d.style.dash} disabled={locked} onClick={() => set({ dash: !d.style.dash })}>Dashed</button>
      {d.kind === 'rect' && <button className={'sbt' + (d.style.fill ? ' on' : '')} aria-pressed={d.style.fill} disabled={locked} onClick={() => set({ fill: !d.style.fill })}>Fill</button>}
      {d.kind === 'text' && <button className="sbt" disabled={locked} onClick={onEditText}>Edit text</button>}
      <span className="sb-sep" />
      <button className={'sbt' + (d.locked ? ' on' : '')} aria-pressed={d.locked} onClick={() => ds.update(id, { locked: !d.locked })}>{d.locked ? 'Locked' : 'Lock'}</button>
      <button className="sbt danger" disabled={locked} onClick={onDelete}>Delete</button>
      <button className="sbt" aria-label="Close" onClick={onClose}>×</button>
    </div>
  );
}

/** Small in-page dialog for a text drawing's words (alert/prompt are blocked inside Claude). */
export function TextDialog({ initial, onSave, onCancel }: { initial: string; onSave: (t: string) => void; onCancel: () => void }) {
  const [t, setT] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <form className="dialog small-dialog" role="dialog" aria-modal="true" aria-label="Text on the chart" onSubmit={e => { e.preventDefault(); if (t.trim()) onSave(t.trim()); }}>
        <h2>Text on the chart</h2>
        <label className="field wide">Text<input ref={ref} value={t} maxLength={120} onChange={e => setT(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') onCancel(); }} /></label>
        <div className="row-gap"><button className="btn primary" type="submit" disabled={!t.trim()}>Save</button><button className="btn" type="button" onClick={onCancel}>Cancel</button></div>
      </form>
    </div>
  );
}
