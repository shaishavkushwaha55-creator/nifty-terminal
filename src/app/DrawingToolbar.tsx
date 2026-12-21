// Drawing tools: the toolbar on the chart's left, the style bar for the selected drawing, and the text dialog.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useDialog } from './inputs';
import { type MagnetMode, COLORS, FIB_LEVELS, GANN_LEVELS, TOOLS, favPreset, favTool, hasLevels, isLocked, levelText, levelsOf, presetPatch, tlevelsOf, toolLabel, type Drawing, type DrawingSet, type DrawStyle, type Level, type Preset, type ToolKind } from '../chart/drawings';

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
  range: I('M12 4v16M8 8l4-4 4 4M8 16l4 4 4-4'),
  fib: I('M3 5h18M3 9.5h18M3 14h18M3 19h18M6 19L18 5'),
  gann: I('M4 4h16v16H4zM4 9.5h16M4 14.5h16M9.5 4v16M14.5 4v16'),
  long: I('M4 5h16v14H4zM4 13h16M9 9.5l3-2.5 3 2.5'),
  short: I('M4 5h16v14H4zM4 11h16M9 14.5l3 2.5 3-2.5')
};

const STAR = (on: boolean) => <svg width="15" height="15" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 3l2.7 5.6 6.2.9-4.5 4.4 1 6.1L12 17.1 6.6 20l1-6.1L3.1 9.5l6.2-.9z" /></svg>;

interface BarProps {
  tool: ToolKind | null; onTool: (t: ToolKind | null) => void;
  ds: DrawingSet; version: number; shown: boolean; onShown: (on: boolean) => void;
  selected: string[]; onDelete: () => void;
  templatesOpen: boolean; onTemplates: () => void;
  /** Magnet in the drawing rail, like TradingView (0.14.0); favourites: a star on each tool. */
  magnet: MagnetMode; onMagnet: (m: MagnetMode) => void;
  /** Stay in drawing mode (0.24.0). */
  stay: boolean; onStay: (on: boolean) => void;
  favorites: string[]; onFavorites: (f: string[]) => void;
}
const STAY_ICON = I('M4 20l1-4 9-9 3 3-9 9-4 1zM12 9l3 3M15 15h6v5h-6zM16.5 15v-1.5a1.5 1.5 0 013 0V15');
const MAGNET_ICON = I('M6 4v7a6 6 0 0012 0V4M6 4h4v7a2 2 0 004 0V4h4M6 8h4M14 8h4');
export function DrawingToolbar({ tool, onTool, ds, version, shown, onShown, selected, onDelete, templatesOpen, onTemplates, magnet, onMagnet, favorites, onFavorites, stay, onStay }: BarProps) {
  void version;
  const [magOpen, setMagOpen] = useState<{ x: number; y: number } | null>(null);   // the rail scrolls, so the menu is placed on the page
  const fav = (k: ToolKind) => favorites.includes(favTool(k));
  const toggleFav = (k: ToolKind) => onFavorites(fav(k) ? favorites.filter(f => f !== favTool(k)) : [...favorites, favTool(k)]);
  return (
    <div className="draw-bar" role="toolbar" aria-label="Drawing tools" aria-orientation="vertical">
      <button className={'db' + (tool === null ? ' on' : '')} aria-pressed={tool === null} title="Cursor: select, move and resize drawings (Esc)" onClick={() => onTool(null)}>{TOOL_ICON.cursor}</button>
      {TOOLS.map(t => (
        <span key={t.kind} className="db-wrap">
          <button className={'db' + (tool === t.kind ? ' on' : '')} aria-pressed={tool === t.kind} aria-label={t.label}
            title={t.label + (t.key ? ` (${t.key})` : '') + (t.points === 2 ? ': drag, or click two points' : ': click once')}
            onClick={() => onTool(tool === t.kind ? null : t.kind)}>{TOOL_ICON[t.kind]}</button>
          <button className={'db-star' + (fav(t.kind) ? ' on' : '')} aria-pressed={fav(t.kind)} aria-label={`${fav(t.kind) ? 'Remove' : 'Add'} ${t.label} ${fav(t.kind) ? 'from' : 'to'} favourites`}
            title={fav(t.kind) ? 'In the favourites bar' : 'Add to the favourites bar'} onClick={() => toggleFav(t.kind)}>{STAR(fav(t.kind))}</button>
        </span>
      ))}
      <span className="db-wrap">
        <button className={'db' + (magnet !== 'off' ? ' on' : '')} aria-pressed={magnet !== 'off'} aria-haspopup="menu" aria-expanded={!!magOpen}
          aria-label={`Magnet: ${magnet === 'off' ? 'off' : magnet === 'weak' ? 'weak' : 'strong'}`}
          title="Magnet: Weak snaps near a candle's open, high, low or close; Strong always snaps. Hold Ctrl to flip it while drawing, and to snap a patch to your trade's entry line."
          onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setMagOpen(magOpen ? null : { x: r.right + 6, y: r.top }); }}>{MAGNET_ICON}{magnet !== 'off' && <i className="db-badge">{magnet === 'weak' ? 'W' : 'S'}</i>}</button>
        {magOpen && (
          <span className="db-menu" role="menu" aria-label="Magnet" style={{ left: magOpen.x, top: magOpen.y }}>
            {([['off', 'Magnet off'], ['weak', 'Weak magnet'], ['strong', 'Strong magnet']] as [MagnetMode, string][]).map(([m, l]) => (
              <button key={m} role="menuitemradio" aria-checked={magnet === m} className={magnet === m ? 'on' : ''} onClick={() => { onMagnet(m); setMagOpen(null); }}>{l}</button>
            ))}
            <small>Hold Ctrl to flip it while drawing</small>
          </span>
        )}
      </span>
      <button className={'db' + (stay ? ' on' : '')} aria-pressed={stay} aria-label="Stay in drawing mode"
        title="Stay in drawing mode: the tool stays on after each drawing, for several levels in a row (Esc stops). Text and Long/Short patches still end after one."
        onClick={() => onStay(!stay)}>{STAY_ICON}</button>
      <button className={'db' + (templatesOpen ? ' on' : '')} aria-pressed={templatesOpen} aria-label="Templates and favourites" title="Templates and favourites: star tools and templates for the floating bar" onClick={onTemplates}>{STAR(templatesOpen)}</button>
      <span className="db-sep" />
      <button className="db" disabled={!ds.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" onClick={() => ds.undo()}>{I('M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3')}</button>
      <button className="db" disabled={!ds.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo" onClick={() => ds.redo()}>{I('M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3')}</button>
      <button className={'db' + (!shown ? ' on' : '')} aria-pressed={!shown} title={shown ? 'Hide all drawings' : 'Show all drawings'} aria-label={shown ? 'Hide all drawings' : 'Show all drawings'} onClick={() => onShown(!shown)}>
        {shown ? I('M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z') : I('M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.3 4.2M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 004.4-1')}
      </button>
      <button className="db" disabled={!selected.some(id => ds.items[id] && !isLocked(ds.items[id], ds.folders))} title="Delete the selected drawings (Delete)" aria-label="Delete the selected drawings" onClick={onDelete}>{I('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3')}</button>
    </div>
  );
}

interface StyleProps {
  ds: DrawingSet; ids: string[]; version: number; onStyle: (s: DrawStyle) => void; onEditText: () => void; onDelete: () => void; onClose: () => void;
  presets: Preset[]; onSaveTemplate: () => void; onGroup: () => void; onLevels: () => void;
  /** Open the drawing's settings window (0.18.0). */
  onSettings?: () => void;
  /** Copy the selected drawing(s) a little to the right (0.23.0). */
  onClone?: () => void;
}
/** Floating bar above the chart for the selected drawing(s). */
export function SelectionBar({ ds, ids, version, onStyle, onEditText, onDelete, onClone, onClose, presets, onSaveTemplate, onGroup, onLevels, onSettings }: StyleProps) {
  void version;
  const [menu, setMenu] = useState(false);
  if (ids.length > 1) return <MultiBar ds={ds} ids={ids} onStyle={onStyle} onDelete={onDelete} onClone={onClone} onClose={onClose} onGroup={onGroup} />;
  const id = ids[0], d = ds.items[id]; if (!d) return null;
  const locked = isLocked(d, ds.folders);
  const mine = presets.filter(p => p.kind === d.kind);
  const set = (p: Partial<DrawStyle>) => { const s = { ...d.style, ...p }; ds.update(id, { style: s }); onStyle(s); };
  return (<>
    <div className="sel-bar" role="toolbar" aria-label="Selected drawing">
      {COLORS.map(c => <button key={c} className={'sw' + (d.style.color === c ? ' on' : '')} style={{ background: c }} aria-label={`Colour ${c}`} aria-pressed={d.style.color === c} disabled={locked} onClick={() => set({ color: c })} />)}
      <label className="sw sw-any" title="Any colour" style={{ background: COLORS.includes(d.style.color) ? undefined : d.style.color }}><input type="color" aria-label="Any colour" value={d.style.color} disabled={locked} onChange={e => set({ color: e.target.value })} /></label>
      <span className="sb-sep" />
      {([1, 2, 3, 4] as const).map(w => <button key={w} className={'sbw' + (d.style.width === w ? ' on' : '')} aria-pressed={d.style.width === w} disabled={locked} title={`Line width ${w}`} onClick={() => set({ width: w })}><i style={{ height: w + 0.5 }} /></button>)}
      <button className={'sbt' + (d.style.dash ? ' on' : '')} aria-pressed={d.style.dash} disabled={locked} onClick={() => set({ dash: !d.style.dash })}>Dashed</button>
      {(d.kind === 'rect' || hasLevels(d.kind)) && <button className={'sbt' + (d.style.fill ? ' on' : '')} aria-pressed={d.style.fill} disabled={locked} title={d.kind === 'rect' ? 'Fill the zone' : 'Colour between the levels'} onClick={() => set({ fill: !d.style.fill })}>{d.kind === 'rect' ? 'Fill' : 'Background'}</button>}
      {(d.kind === 'rect' || d.kind === 'fib') && <button className={'sbt' + (d.extend ? ' on' : '')} aria-pressed={!!d.extend} disabled={locked} title={d.kind === 'rect' ? 'Continue the zone to the right edge' : 'Continue the level lines to the right edge'} onClick={() => ds.update(id, { extend: !d.extend })}>Extend right</button>}
      {hasLevels(d.kind) && <button className={'sbt' + (d.reverse ? ' on' : '')} aria-pressed={!!d.reverse} disabled={locked} title="Count the levels from the other end" onClick={() => ds.update(id, { reverse: !d.reverse })}>Reverse</button>}
      {hasLevels(d.kind) && <button className="sbt" disabled={locked} onClick={onLevels}>Levels…</button>}
      {d.kind !== 'range' && <button className="sbt" disabled={locked} onClick={onEditText}>{d.kind === 'text' ? 'Edit text' : d.text ? 'Edit label' : 'Add text'}</button>}
      <span className="sb-sep" />
      <span className="sb-menu-wrap">
        <button className={'sbt' + (menu ? ' on' : '')} aria-expanded={menu} disabled={locked} onClick={() => setMenu(!menu)}>Template ▾</button>
      </span>
      <span className="sb-sep" />
      <button className={'sbt' + (d.locked ? ' on' : '')} aria-pressed={d.locked} onClick={() => ds.update(id, { locked: !d.locked })}>{d.locked ? 'Locked' : 'Lock'}</button>
      {onSettings && <button className="sbt" onClick={onSettings} title="All settings of this drawing (double-click it, too)" aria-label="Drawing settings">⚙ Settings</button>}
      {onClone && <button className="sbt" title="Copy it a little to the right (Ctrl+C, Ctrl+V)" onClick={onClone}>Clone</button>}
      <button className="sbt danger" disabled={locked} onClick={onDelete}>Delete</button>
      <button className="sbt" aria-label="Close" onClick={onClose}>×</button>
    </div>
      {menu && (
          <div className="sb-menu" role="menu">
            {mine.length ? mine.map(p => (
              <button key={p.id} role="menuitem" onClick={() => { ds.update(id, presetPatch(p)); onStyle(p.style); setMenu(false); }}>
                <i className="dot" style={{ background: p.style.color }} />{p.name}</button>
            )) : <span className="muted sb-empty">No templates for {toolLabel(d.kind).toLowerCase()} yet</span>}
            <button role="menuitem" className="sb-save" onClick={() => { setMenu(false); onSaveTemplate(); }}>Save this style as a template…</button>
          </div>
        )}
    </>
  );
}

/** Small in-page dialog for words: a text drawing, a label, a template name (alert/prompt are blocked inside Claude). */
export function TextDialog({ initial, onSave, onCancel, title = 'Text on the chart', label = 'Text', allowEmpty = false }:
  { initial: string; onSave: (t: string) => void; onCancel: () => void; title?: string; label?: string; allowEmpty?: boolean }) {
  const [t, setT] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <form className="dialog small-dialog" role="dialog" aria-modal="true" aria-label={title} onSubmit={e => { e.preventDefault(); if (t.trim() || allowEmpty) onSave(t.trim()); }}>
        <h2>{title}</h2>
        <label className="field wide">{label}<input ref={ref} value={t} maxLength={120} onChange={e => setT(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') onCancel(); }} /></label>
        {allowEmpty && <p className="note tight">Leave it empty to remove the text.</p>}
        <div className="row-gap"><button className="btn primary" type="submit" disabled={!t.trim() && !allowEmpty}>Save</button><button className="btn" type="button" onClick={onCancel}>Cancel</button></div>
      </form>
    </div>
  );
}

interface TplProps {
  presets: Preset[]; onPresets: (p: Preset[]) => void; favorites: string[]; onFavorites: (f: string[]) => void;
  favBar: boolean; onFavBar: (on: boolean) => void; onPickTool: (k: ToolKind) => void; onPickPreset: (p: Preset) => void; onClose: () => void;
}
/** Templates and favourites: star a tool or a template to put it on the floating bar; click a template to draw with it. */
export function TemplatesPanel({ presets, onPresets, favorites, onFavorites, favBar, onFavBar, onPickTool, onPickPreset, onClose }: TplProps) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const star = (id: string) => onFavorites(favorites.includes(id) ? favorites.filter(x => x !== id) : [...favorites, id]);
  return (
    <div className="tpl-panel" role="dialog" aria-label="Templates and favourites">
      <div className="head"><h2>Templates and favourites</h2><button className="icon-btn" aria-label="Close" onClick={onClose}>×</button></div>
      <label className="check small"><input type="checkbox" checked={favBar} onChange={e => onFavBar(e.target.checked)} /> Show the favourites bar on the chart</label>
      <h3>Tools</h3>
      <ul className="tpl-list">
        {TOOLS.map(t => (
          <li key={t.kind}>
            <button className={'tpl-star' + (favorites.includes(favTool(t.kind)) ? ' on' : '')} aria-pressed={favorites.includes(favTool(t.kind))} aria-label={`Favourite: ${t.label}`} onClick={() => star(favTool(t.kind))}>{STAR(favorites.includes(favTool(t.kind)))}</button>
            <button className="tpl-name" onClick={() => onPickTool(t.kind)}><span className="tpl-ico">{TOOL_ICON[t.kind]}</span>{t.label}</button>
          </li>
        ))}
      </ul>
      <h3>Templates</h3>
      {!presets.length && <p className="note">No templates yet. Select a drawing, then Template ▾ › Save this style as a template.</p>}
      <ul className="tpl-list">
        {presets.map(p => (
          <li key={p.id}>
            <button className={'tpl-star' + (favorites.includes(favPreset(p.id)) ? ' on' : '')} aria-pressed={favorites.includes(favPreset(p.id))} aria-label={`Favourite: ${p.name}`} onClick={() => star(favPreset(p.id))}>{STAR(favorites.includes(favPreset(p.id)))}</button>
            {renaming === p.id
              ? <input className="ot-name-input" autoFocus defaultValue={p.name} aria-label="Template name" onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
                  onBlur={e => { const v = e.target.value.trim(); if (v) onPresets(presets.map(x => x.id === p.id ? { ...x, name: v } : x)); setRenaming(null); }} />
              : <button className="tpl-name" title="Draw with this template (double-click to rename)" onClick={() => onPickPreset(p)} onDoubleClick={() => setRenaming(p.id)}>
                  <i className="dot" style={{ background: p.style.color }} />{p.name} <small className="muted">{toolLabel(p.kind)}{p.extend ? ' · extended' : ''}{p.style.dash ? ' · dashed' : ''}{p.reverse ? ' · reversed' : ''}{p.levels ? ` · ${p.levels.filter(l => l.on).length} levels` : ''}</small></button>}
            <button className="ot-btn" aria-label={`Delete template ${p.name}`} title="Delete template" onClick={() => { onPresets(presets.filter(x => x.id !== p.id)); onFavorites(favorites.filter(x => x !== favPreset(p.id))); }}>×</button>
          </li>
        ))}
      </ul>
      <p className="note">Templates are saved to your Google Drive and work in every market and on every device.</p>
    </div>
  );
}

interface FavProps {
  favorites: string[]; presets: Preset[]; tool: ToolKind | null; activePreset: string | null;
  onPickTool: (k: ToolKind) => void; onPickPreset: (p: Preset) => void;
  pos: { x: number; y: number }; onPos: (p: { x: number; y: number }) => void; onHide: () => void;
  /** Phones (0.26.0): fixed below the price legend, right of the drawing rail, not draggable. */
  pinned?: boolean;
}
/** The floating favourites bar (TradingView style). Drag it by its grip; its place is remembered. */
export function FavoritesBar({ favorites, presets, tool, activePreset, onPickTool, onPickPreset, pos, onPos, onHide, pinned }: FavProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<{ x: number; y: number } | null>(null);
  const items = favorites.map(f => {
    if (f.startsWith('tool:')) { const k = f.slice(5) as ToolKind; return TOOLS.some(t => t.kind === k) ? { f, k, p: null as Preset | null } : null; }
    const p = presets.find(x => favPreset(x.id) === f); return p ? { f, k: p.kind, p } : null;
  }).filter(Boolean) as { f: string; k: ToolKind; p: Preset | null }[];
  if (!items.length) return null;
  const at = live ?? pos;
  const startDrag = (e: React.PointerEvent) => {
    const bar = ref.current, host = bar?.parentElement; if (!bar || !host) return;
    e.preventDefault(); (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const hr = host.getBoundingClientRect(), br = bar.getBoundingClientRect(), dx = e.clientX - br.left, dy = e.clientY - br.top;
    const place = (cx: number, cy: number) => ({ x: Math.max(0, Math.min(1, (cx - dx - hr.left) / Math.max(1, hr.width - br.width))), y: Math.max(0, Math.min(1, (cy - dy - hr.top) / Math.max(1, hr.height - br.height))) });
    const move = (ev: PointerEvent) => setLive(place(ev.clientX, ev.clientY));
    const up = (ev: PointerEvent) => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setLive(null); onPos(place(ev.clientX, ev.clientY)); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  return (
    <div className={'fav-bar' + (pinned ? ' pinned' : '')} ref={ref} role="toolbar" aria-label="Favourite drawing tools"
      style={pinned ? undefined : { left: `${at.x * 100}%`, top: `${at.y * 100}%`, transform: `translate(${-at.x * 100}%, ${-at.y * 100}%)` }}
      onPointerDown={e => e.stopPropagation()}>
      {!pinned && <span className="fav-grip" title="Drag to move" aria-label="Move the favourites bar" role="button" tabIndex={0} onPointerDown={startDrag}>⋮⋮</span>}
      {items.map(({ f, k, p }) => {
        const on = p ? activePreset === p.id : tool === k && !activePreset;
        return <button key={f} className={'db' + (on ? ' on' : '') + (p ? ' fav-preset' : '')} aria-pressed={on} aria-label={p ? `${p.name} (${toolLabel(k)})` : toolLabel(k)} title={p ? `${p.name} (${toolLabel(k)})` : toolLabel(k)}
          onClick={() => (p ? onPickPreset(p) : onPickTool(k))}>{TOOL_ICON[k]}{p && <span className="fav-name" style={{ color: p.style.color }}>{p.name}</span>}</button>;
      })}
      <button className="db fav-x" aria-label="Hide the favourites bar" title="Hide the favourites bar (Templates and favourites › show it again)" onClick={onHide}>×</button>
    </div>
  );
}

/** Several drawings selected (Ctrl+click or Ctrl+drag): style, lock, group into a folder or delete them together. */
function MultiBar({ ds, ids, onStyle, onDelete, onClone, onClose, onGroup }: { ds: DrawingSet; ids: string[]; onStyle: (s: DrawStyle) => void; onDelete: () => void; onClone?: () => void; onClose: () => void; onGroup: () => void }) {
  const items = ids.map(id => ds.items[id]).filter(Boolean);
  const free = items.filter(d => !isLocked(d, ds.folders)).map(d => d.id);
  const allLocked = items.every(d => d.locked);
  const set = (p: Partial<DrawStyle>) => { ds.updateMany(free, d => ({ style: { ...d.style, ...p } })); onStyle({ ...items[items.length - 1].style, ...p }); };
  return (
    <div className="sel-bar" role="toolbar" aria-label={`${ids.length} drawings selected`}>
      <span className="sb-count">{ids.length} selected</span>
      {COLORS.map(c => <button key={c} className="sw" style={{ background: c }} aria-label={`Colour ${c} for all`} disabled={!free.length} onClick={() => set({ color: c })} />)}
      <span className="sb-sep" />
      {([1, 2, 3] as const).map(w => <button key={w} className="sbw" disabled={!free.length} title={`Line width ${w} for all`} onClick={() => set({ width: w })}><i style={{ height: w + 0.5 }} /></button>)}
      <button className="sbt" disabled={!free.length} onClick={() => set({ dash: !items.every(d => d.style.dash) })}>Dashed</button>
      <span className="sb-sep" />
      <button className="sbt" onClick={onGroup} title="Put them in a new folder in the Object tree">Group…</button>
      <button className={'sbt' + (allLocked ? ' on' : '')} aria-pressed={allLocked} onClick={() => ds.updateMany(ids, () => ({ locked: !allLocked }))}>{allLocked ? 'Unlock all' : 'Lock all'}</button>
      {onClone && <button className="sbt" title="Copy them a little to the right (Ctrl+C, Ctrl+V)" onClick={onClone}>Clone {ids.length}</button>}
      <button className="sbt danger" disabled={!free.length} onClick={onDelete}>Delete {free.length}</button>
      <button className="sbt" aria-label="Clear selection" onClick={onClose}>×</button>
    </div>
  );
}

/** Levels of a Fib or Gann Box: show/hide, value, colour; add, remove, reset. One Save = one undo step. */
export function LevelsDialog({ d, onSave, onCancel }: { d: Drawing; onSave: (patch: Partial<Drawing>) => void; onCancel: () => void }) {
  const gann = d.kind === 'gann';
  const dlg = useDialog<HTMLFormElement>(onCancel);
  const [lv, setLv] = useState<Level[]>(() => levelsOf(d).map(l => ({ ...l })));
  const [tl, setTl] = useState<Level[]>(() => tlevelsOf(d).map(l => ({ ...l })));
  const def = gann ? GANN_LEVELS : FIB_LEVELS;
  const ok = (l: Level[]) => l.every(x => Number.isFinite(x.v));
  const section = (title: string, list: Level[], put: (l: Level[]) => void, defaults: Level[]) => (
    <fieldset className="lv-set">
      <legend>{title}</legend>
      <ul className="lv-list">
        {list.map((l, i) => (
          <li key={i}>
            <input type="checkbox" checked={l.on} aria-label={`Show level ${levelText(l.v)}`} onChange={e => put(list.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
            <input className="lv-v" type="number" step="0.001" value={Number.isFinite(l.v) ? l.v : ''} aria-label={`${title}: value of level ${i + 1}`}
              onChange={e => put(list.map((x, j) => (j === i ? { ...x, v: e.target.value === '' ? NaN : Number(e.target.value) } : x)))} />
            <input className="lv-c" type="color" value={l.color} aria-label={`Colour of level ${levelText(l.v)}`} onChange={e => put(list.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))} />
            <button type="button" className="ot-btn" aria-label={`Remove level ${levelText(l.v)}`} onClick={() => put(list.filter((_, j) => j !== i))}>×</button>
          </li>
        ))}
      </ul>
      <div className="row-gap tight">
        <button type="button" className="btn small" onClick={() => put([...list, { v: 0.705, on: true, color: d.style.color }])}>Add level</button>
        <button type="button" className="btn small" onClick={() => put(list.map(x => ({ ...x, color: d.style.color })))} title="Give every level the drawing's colour">One colour</button>
        <button type="button" className="btn small" onClick={() => put(defaults.map(x => ({ ...x })))}>Reset</button>
      </div>
    </fieldset>
  );
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <form className="dialog small-dialog lv-dialog" role="dialog" aria-modal="true" aria-label={`${toolLabel(d.kind)} levels`} tabIndex={-1} ref={dlg}
        onSubmit={e => { e.preventDefault(); if (ok(lv) && ok(tl)) onSave(gann ? { levels: lv, tlevels: tl } : { levels: lv }); }}>
        <h2>{toolLabel(d.kind)} levels</h2>
        <p className="note tight">{gann ? '0 is the first point you clicked, 1 the second (Reverse swaps the price levels).' : '1 is the first point you clicked, 0 the second, like TradingView (Reverse swaps them). 1.618 and beyond are extensions.'}</p>
        {section(gann ? 'Price levels' : 'Levels', lv, setLv, def)}
        {gann && section('Time levels', tl, setTl, GANN_LEVELS)}
        <div className="row-gap"><button className="btn primary" type="submit" disabled={!ok(lv) || !ok(tl)}>Save</button><button className="btn" type="button" onClick={onCancel}>Cancel</button></div>
      </form>
    </div>
  );
}
