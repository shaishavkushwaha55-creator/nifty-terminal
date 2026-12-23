// Drawing tools: the toolbar on the chart's left, the style bar for the selected drawing, and the text dialog.
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { canAlert } from '../core/lineAlerts';
import { keyText } from './keys';
import { Front } from './Front';
import { useDialog } from './inputs';
import { useFloat, type Place } from './useFloat';
import { LookIcon, TemplateMenu } from './TemplateMenu';
import { onPanel } from '../chart/themes';
import { type MagnetMode, COLORS, GANN_LEVELS, ICONS, TOOL_GROUPS, TOOLS, TOOL_OPTIONS, canExtend, canExtendSides, defaultLevels, hasZoneFill, isMark, optOf, toolPoints, favPreset, favTool, hasLevels, isLocked, levelText, levelsOf, lineOf, presetPatch, presetsFor, tlevelsOf, toolLabel, type Drawing, type DrawingSet, type DrawStyle, type Level, type Preset, type ToolKind } from '../chart/drawings';

const I = (d: string) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
/** A point of a drawing in an icon. */
const N = (x: number, y: number) => `M${x - 1.8} ${y}a1.8 1.8 0 103.6 0a1.8 1.8 0 10-3.6 0`;
const W = (t: string, x: number, y: number, size = 8) => <text x={x} y={y} fontSize={size} fontWeight="700" fill="currentColor" stroke="none" fontFamily="Manrope, Inter, sans-serif" textAnchor="middle">{t}</text>;
const IT = (d: string, t: ReactElement) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} />{t}</svg>;
export const TOOL_ICON: Record<ToolKind | 'cursor', ReactElement> = {
  cursor: I('M5 3l13 8-6 1.5L9 19z'),
  trend: I(`M6.3 17.7L17.7 6.3${N(5, 19)}${N(19, 5)}`),
  ray: I(`M6.3 17.7l5.4-5.4M14.3 9.7L21 3${N(5, 19)}${N(13, 11)}`),
  info: IT(`M5.8 17.3L13 7.5${N(4.7, 18.8)}${N(14, 6)}`, W('i', 19, 21, 11)),
  xline: I(`M2 22l4.7-4.7M9.3 14.7l5.4-5.4M17.3 6.7L22 2${N(8, 16)}${N(16, 8)}`),
  angle: I(`M6.3 17.6L17 6M7 19h13M12.6 19a7 7 0 00-1.9-5.6${N(5, 19)}${N(18.4, 4.6)}`),
  hline: I(`M2 12h8M14 12h8${N(12, 12)}`),
  hray: I(`M7 12h15${N(5, 12)}`),
  vline: I(`M12 2v8M12 14v8${N(12, 12)}`),
  cross: I(`M12 2v8M12 14v8M2 12h8M14 12h8${N(12, 12)}`),
  channel: I(`M5.5 13.2L15 5M9 21l12-10.5M3 21h0${N(4, 14.5)}${N(16.5, 3.8)}`),
  regress: I('M3 19L21 8M3 14L21 3M3 23.5L21 12.5M6 17h.01M10 12h.01M13 15h.01M17 8h.01'),
  fork: I(`M5.6 17.6L21 6M10 5l9-3.5M14.5 21L22 15.5M9.2 6.8l4.3 12.4${N(4.3, 18.6)}${N(8.4, 5)}${N(14, 21)}`),
  fib: I(`M3 5h18M3 9.7h14.5M3 14.3h18M7 19h14${N(5, 19)}${N(19.4, 9.7)}`),
  fibext: I(`M6.2 9.2l8.6-3.6M4.5 11.8v2M7 15h14M4 18.5h17M4 22h17${N(4.5, 10)}${N(16.5, 5)}${N(4.5, 15.4)}`),
  fibchan: I(`M5.5 9.2L16 3M4 15.5L21 5.5M4 19L21 9M7 21.5l14-8.4${N(4, 10)}${N(17.6, 2.4)}`),
  fibtime: I(`M4 3v18M8 3v18M13 3v18M20.5 3v18`),
  fibfan: I(`M5.6 17.6L20 3M6 18.3L21.5 9.5M6.2 19H22M5 17L11 3${N(4.4, 19)}`),
  fibcircle: I('M12 12h.01M8.5 12a3.5 3.5 0 107 0a3.5 3.5 0 10-7 0M5.3 12a6.7 6.7 0 1013.4 0a6.7 6.7 0 10-13.4 0M2 12a10 10 0 1020 0a10 10 0 10-20 0'),
  gann: I(`M4 4h14M4 4v14M6 20h14V6M4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16${N(4, 20)}${N(20, 4)}`),
  gannfan: I(`M5.6 17.8L20 4M5.8 18.6L22 12M5.8 19.2L22 17M5 17.4L13 3M4.4 17L8 2.5${N(4.4, 19)}`),
  xabcd: I(`M4.6 17.4L7 7.4M8.8 7l3.6 5M14 12l3.2-5M18.8 7.3l1.8 9.8M6 19h13${N(4.2, 19)}${N(7.6, 5.6)}${N(13.2, 13.4)}${N(18.2, 5.6)}${N(20.6, 18.8)}`),
  abcd: I(`M4.4 16.6L7.6 7.6M9.4 7l5 7.6M16 14.8l3.6-8.4${N(3.8, 18.2)}${N(8.2, 5.8)}${N(15.4, 16.2)}${N(20.2, 4.8)}`),
  hs: I('M2 20l3-8 3 5 4-13 4 13 3-5 3 8'),
  ell5: IT('M2 21l4-9 3 5 6-13 3 7 4-8', W('5', 19, 23, 9)),
  ell3: IT('M2 5l6 12 5-7 5 11', W('C', 20, 11, 9)),
  cycle: I('M4 4v16M9.3 4v16M14.6 4v16M20 4v16'),
  text: I('M5 7V5h14v2M12 5v14M9.5 19h5'),
  prange: I(`M4 4h16M4 20h16M12 7v10M9 9.5L12 6.5l3 3M9 14.5l3 3 3-3`),
  drange: I(`M4 4v16M20 4v16M7 12h10M9.5 9L6.5 12l3 3M14.5 9l3 3-3 3`),
  range: I('M4 4h16v16H4zM12 7v10M7 12h10M10 9l2-2 2 2M15 10l2 2-2 2'),
  long: IT(`M6 5h15M6 14.6h15M6 19h15${N(4.2, 5)}${N(4.2, 19)}`, W('L', 13.5, 12.6, 7.5)),
  short: IT(`M6 5h15M6 9.4h15M6 19h15${N(4.2, 5)}${N(4.2, 19)}`, W('S', 13.5, 17, 7.5)),
  avwap: I(`M5.6 17.4c2.4-5 4.4-6.4 7-5.4s5-2.5 8.4-7.5M4.2 13V3${N(4.4, 19)}`),
  frvp: I(`M4 3v14.5M4 5h5M4 8.3h9M4 11.6h12M4 14.9h6M20 7v14${N(4, 19.5)}${N(20, 5)}`),
  avp: I(`M4 3v14.5M4 5h6M4 8.3h11M4 11.6h16M4 14.9h8${N(4, 19.5)}`),
  brush: I('M20.5 3.5c-4 2.6-7.8 6-10 9.4l2.6 2.6c3.4-2.2 6.8-6 9.4-10M9.4 14c-2.4 0-3.6 1.6-3.8 3.4C5.4 19 4.6 20 3 20.4c3.6 1.6 8.4.6 8.8-3.6'),
  marker: I('M14 4l6 6-8.5 8.5h-6v-6zM11 7l6 6M3 22h10'),
  arrow: I(`M6.3 17.7L19 5M19 5h-7M19 5v7${N(5, 19)}`),
  upm: I('M12 3l7 8h-4v10H9V11H5z'), dnm: I('M12 21l-7-8h4V3h6v10h4z'),
  rect: I(`M6.8 6h10.4M6.8 18h10.4M5 7.8v8.4M19 7.8v8.4${N(5, 6)}${N(19, 6)}${N(5, 18)}${N(19, 18)}`),
  rrect: I(`M4.6 14L13 5.6M10 19.4L18.4 11M14.8 5.8l4 4M4.8 15.8l4 4${N(3.6, 15)}${N(14, 4.6)}${N(9.4, 20.6)}${N(19.8, 10)}`),
  path: I(`M3 17l4.2-5M9.6 11.6l3 3M15.2 14.6L21 7M21 7h-5M21 7v5${N(8.4, 10.4)}${N(13.9, 15.8)}`),
  circle: I(`M20.4 13.6a8.5 8.5 0 11-.1-3.6M12 12h.01${N(20.6, 12)}`),
  ellipse: I(`M21.5 12c0 3.6-4.2 6-9.5 6s-9.5-2.4-9.5-6S6.7 6 12 6s9.5 2.4 9.5 6z`),
  poly: I(`M5.8 7.4l4 8.4M12.2 16l5-4.4M18 8.8L14.6 6M12.8 4.8l-6 .8${N(5, 5.8)}${N(10.7, 17.4)}${N(18.6, 10.4)}`),
  tri: I(`M11 6.6L5.4 17.4M13 6.6l5.6 10.8M6.4 19h11.2${N(12, 5)}${N(4.6, 19)}${N(19.4, 19)}`),
  arc: I(`M5.6 17c.6-7 4.2-11 11.6-11.6M6 18L17.6 6.6${N(5, 18.8)}${N(18.8, 5.2)}`),
  curve: I(`M5.4 17c.4-8 4-11.4 12-11.8${N(5, 18.8)}${N(19, 5.2)}`),
  note: I('M5 4h14v11l-5 5H5zM14 20v-5h5M8.5 8.5h7M8.5 12h4'),
  callout: I('M4 4h16v11h-8l-5 5v-5H4zM8 8h8M8 11.4h5'),
  plabel: IT('M4 5h16v10h-7l-3 4v-4H4z', W('₹', 12, 13, 8)),
  flag: I('M6 21V4M6 4h12l-3 4 3 4H6'),
  icon: I('M3.5 12a8.5 8.5 0 1017 0a8.5 8.5 0 10-17 0M9 10h.01M15 10h.01M8.6 14.4c1.8 2.4 5 2.4 6.8 0')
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
  /** 0.31.0: the tool each group shows, an icon to put on the chart, measure and zoom, lock all, remove all. */
  last: Record<string, ToolKind>; onIcon: (icon: string) => void;
  aid: 'measure' | 'zoom' | null; onAid: (a: 'measure' | 'zoom' | null) => void; canZoomOut: boolean; onZoomOut: () => void;
  lockAll: boolean; onLockAll: (on: boolean) => void; onRemoveAll: () => void;
}
const STAY_ICON = I('M4 20l1-4 9-9 3 3-9 9-4 1zM12 9l3 3M15 15h6v5h-6zM16.5 15v-1.5a1.5 1.5 0 013 0V15');
const MAGNET_ICON = I('M6 4v7a6 6 0 0012 0V4M6 4h4v7a2 2 0 004 0V4h4M6 8h4M14 8h4');
const RULER_ICON = I('M3.5 15.5l12-12 5 5-12 12zM7 12l2 2M10 9l2.6 2.6M13 6l2 2');
const ZOOM_IN = I('M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.3 15.3L21 21M10.5 7.8v5.4M7.8 10.5h5.4'), ZOOM_OUT = I('M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.3 15.3L21 21M7.8 10.5h5.4');
/** How a tool is used, for its tooltip. */
export const toolHow = (k: ToolKind) => { const n = toolPoints(k); return n === 1 ? 'click once' : n === 2 ? 'drag, or click two points' : n === 0 ? 'click the points, double-click or Enter ends it' : n < 0 ? 'press and draw' : `click ${n} points`; };

/** A list that opens beside a button of the rail and stays whole on the screen (0.31.0). */
function RailMenu({ at, label, onClose, children, wide }: { at: DOMRect; label: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const box = useRef<HTMLSpanElement>(null), close = useRef(onClose); close.current = onClose;
  const [pos, setPos] = useState({ left: at.right + 6, top: at.top });
  useLayoutEffect(() => { const r = box.current!.getBoundingClientRect(); setPos({ left: Math.max(6, Math.min(at.right + 6, window.innerWidth - r.width - 6)), top: Math.max(6, Math.min(at.top, window.innerHeight - r.height - 6)) }); }, [at]);
  useEffect(() => {
    const off = (e: PointerEvent) => { const t = e.target as HTMLElement; if (!box.current?.contains(t) && !t.closest?.('.draw-bar')) close.current(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); close.current(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const b = [...(box.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])], i = b.indexOf(document.activeElement as HTMLButtonElement); e.preventDefault(); e.stopImmediatePropagation(); b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus();
    };
    window.addEventListener('pointerdown', off, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', off, true); window.removeEventListener('keydown', key, true); };
  }, []);
  return <Front><span ref={box} className={'db-menu rail-menu' + (wide ? ' wide' : '')} role="menu" aria-label={label} style={pos}>{children}</span></Front>;
}

export function DrawingToolbar({ tool, onTool, ds, version, shown, onShown, selected, onDelete, templatesOpen, onTemplates, magnet, onMagnet, favorites, onFavorites, stay, onStay, last, onIcon, aid, onAid, canZoomOut, onZoomOut, lockAll, onLockAll, onRemoveAll }: BarProps) {
  void version;
  const [menu, setMenu] = useState<{ id: string; at: DOMRect } | null>(null);
  // the buttons share the height of the chart, so the last ones (undo, redo, hide, delete) are always in sight (0.30.0)
  const bar = useRef<HTMLDivElement>(null), n = TOOL_GROUPS.length + 13 + (canZoomOut ? 1 : 0);
  useLayoutEffect(() => {
    const el = bar.current; if (!el) return;
    const fit = () => el.style.setProperty('--h', Math.max(18, Math.min(34, Math.floor((el.clientHeight - 34) / n))) + 'px');
    const more = () => { el.toggleAttribute('data-more', el.scrollTop + el.clientHeight < el.scrollHeight - 4); };
    fit(); more(); const ro = new ResizeObserver(() => { fit(); more(); }); ro.observe(el); el.addEventListener('scroll', more, { passive: true }); return () => { ro.disconnect(); el.removeEventListener('scroll', more); };
  }, [n]);
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;                  // a finger opens the list: the small arrow is hard to hit
  const fav = (k: ToolKind) => favorites.includes(favTool(k));
  const toggleFav = (k: ToolKind) => onFavorites(fav(k) ? favorites.filter(f => f !== favTool(k)) : [...favorites, favTool(k)]);
  const open = (id: string, e: { currentTarget: Element }) => { const at = (e.currentTarget.closest('.db-wrap') ?? e.currentTarget).getBoundingClientRect(); setMenu(m => (m?.id === id ? null : { id, at })); };
  const pick = (k: ToolKind) => { setMenu(null); onTool(tool === k ? null : k); };
  const count = Object.keys(ds.items).length, canDelete = selected.some(id => ds.items[id] && !isLocked(ds.items[id], ds.folders));
  const more = (id: string, label: string) => <button className="db-more" aria-haspopup="menu" aria-expanded={menu?.id === id} aria-label={label} title={label} onClick={e => open(id, e)}><svg width="6" height="8" viewBox="0 0 6 8" aria-hidden="true"><path d="M1.5 1L4.5 4 1.5 7" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg></button>;
  return (
    <div className="draw-bar" ref={bar} role="toolbar" aria-label="Drawing tools" aria-orientation="vertical">
      <button className={'db' + (tool === null && !aid ? ' on' : '')} aria-pressed={tool === null && !aid} aria-label="Cursor" title="Cursor: select, move and resize drawings (Esc)" onClick={() => { onAid(null); onTool(null); }}>{TOOL_ICON.cursor}</button>
      {TOOL_GROUPS.map(g => {
        const kinds = g.sets.flatMap(x => x.kinds), k = last[g.id] && kinds.includes(last[g.id]) ? last[g.id] : kinds[0], on = !!tool && kinds.includes(tool), show = on ? tool! : k, t = TOOLS.find(x => x.kind === show)!;
        return (
          <span key={g.id} className={'db-wrap grp' + (menu?.id === g.id ? ' open' : '')} onContextMenu={e => { e.preventDefault(); open(g.id, e); }}>
            <button className={'db' + (on ? ' on' : '')} aria-pressed={on} aria-label={coarse ? g.label : t.label} aria-haspopup={coarse ? 'menu' : undefined} title={`${t.label}${keyText('tool:' + show) ? ` (${keyText('tool:' + show)})` : ''}: ${toolHow(show)}`} onClick={e => (coarse ? open(g.id, e) : pick(show))}>{TOOL_ICON[show]}</button>
            {more(g.id, g.label + ': all tools')}
            {menu?.id === g.id && (
              <RailMenu at={menu.at} label={g.label} onClose={() => setMenu(null)} wide>
                {g.sets.map(x => (
                  <span key={x.label} className="rm-set" role="group" aria-label={x.label}><b>{x.label}</b>
                    {x.kinds.map(kd => { const q = TOOLS.find(y => y.kind === kd)!; return (
                      <span key={kd} className={'rm-row' + (tool === kd ? ' on' : '')}>
                        <button role="menuitemradio" aria-checked={tool === kd} title={toolHow(kd)} onClick={() => pick(kd)}><i>{TOOL_ICON[kd]}</i>{q.label}{keyText('tool:' + kd) && <kbd>{keyText('tool:' + kd)}</kbd>}</button>
                        <button className={'rm-star' + (fav(kd) ? ' on' : '')} aria-pressed={fav(kd)} aria-label={`${fav(kd) ? 'Remove' : 'Add'} ${q.label} ${fav(kd) ? 'from' : 'to'} favourites`} title={fav(kd) ? 'In the favourites bar' : 'Add to the favourites bar'} onClick={() => toggleFav(kd)}>{STAR(fav(kd))}</button>
                      </span>); })}
                  </span>
                ))}
              </RailMenu>)}
          </span>);
      })}
      <span className={'db-wrap grp' + (menu?.id === 'icons' ? ' open' : '')}>
        <button className={'db' + (tool === 'icon' ? ' on' : '')} aria-pressed={tool === 'icon'} aria-haspopup="menu" aria-expanded={menu?.id === 'icons'} aria-label="Icons" title="Icons: pick one, then click on the chart" onClick={e => open('icons', e)}>{TOOL_ICON.icon}</button>
        {menu?.id === 'icons' && <RailMenu at={menu.at} label="Icons" onClose={() => setMenu(null)}><span className="rm-icons">{ICONS.map(x => <button key={x} role="menuitem" aria-label={`Icon ${x}`} onClick={() => { setMenu(null); onIcon(x); }}>{x}</button>)}</span></RailMenu>}
      </span>
      <button className={'db' + (aid === 'measure' ? ' on' : '')} aria-pressed={aid === 'measure'} aria-label="Measure" title="Measure: points, %, bars and time between two places (Shift + click). It is not saved." onClick={() => onAid(aid === 'measure' ? null : 'measure')}>{RULER_ICON}</button>
      <button className={'db' + (aid === 'zoom' ? ' on' : '')} aria-pressed={aid === 'zoom'} aria-label="Zoom in" title="Zoom in: drag a box around the part you want to see larger" onClick={() => onAid(aid === 'zoom' ? null : 'zoom')}>{ZOOM_IN}</button>
      {canZoomOut && <button className="db" aria-label="Zoom out" title="Zoom out: back to the view before" onClick={onZoomOut}>{ZOOM_OUT}</button>}
      <span className="db-sep" />
      <span className="db-wrap">
        <button className={'db' + (magnet !== 'off' ? ' on' : '')} aria-pressed={magnet !== 'off'} aria-haspopup="menu" aria-expanded={menu?.id === 'magnet'}
          aria-label={`Magnet: ${magnet === 'off' ? 'off' : magnet === 'weak' ? 'weak' : 'strong'}`}
          title="Magnet: Weak snaps near a candle's open, high, low or close; Strong always snaps. Hold Ctrl to flip it while drawing, and to snap a patch to your trade's entry line."
          onClick={e => open('magnet', e)}>{MAGNET_ICON}{magnet !== 'off' && <i className="db-badge">{magnet === 'weak' ? 'W' : 'S'}</i>}</button>
        {menu?.id === 'magnet' && (
          <RailMenu at={menu.at} label="Magnet" onClose={() => setMenu(null)}>
            {([['off', 'Magnet off'], ['weak', 'Weak magnet'], ['strong', 'Strong magnet']] as [MagnetMode, string][]).map(([m, l]) => (
              <button key={m} role="menuitemradio" aria-checked={magnet === m} className={magnet === m ? 'on' : ''} onClick={() => { onMagnet(m); setMenu(null); }}>{l}</button>
            ))}
            <small>Hold Ctrl to flip it while drawing</small>
          </RailMenu>
        )}
      </span>
      <button className={'db' + (stay ? ' on' : '')} aria-pressed={stay} aria-label="Stay in drawing mode"
        title="Stay in drawing mode: the tool stays on after each drawing, for several levels in a row (Esc stops). Text and Long/Short patches still end after one."
        onClick={() => onStay(!stay)}>{STAY_ICON}</button>
      <button className={'db' + (lockAll ? ' on' : '')} aria-pressed={lockAll} aria-label={lockAll ? 'Unlock all drawings' : 'Lock all drawings'} title={lockAll ? 'All drawings are locked: click to unlock' : 'Lock all drawings: nothing can be moved or deleted by accident'} onClick={() => onLockAll(!lockAll)}>{lockAll ? ICON.lock : ICON.unlock}</button>
      <button className={'db' + (!shown ? ' on' : '')} aria-pressed={!shown} title={(shown ? 'Hide all drawings' : 'Show all drawings') + ' (Ctrl+Alt+H)'} aria-label={shown ? 'Hide all drawings' : 'Show all drawings'} onClick={() => onShown(!shown)}>
        {shown ? I('M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z') : I('M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.3 4.2M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 004.4-1')}
      </button>
      <button className={'db' + (templatesOpen ? ' on' : '')} aria-pressed={templatesOpen} aria-label="Templates and favourites" title="Templates and favourites: star tools and templates for the floating bar" onClick={onTemplates}>{STAR(templatesOpen)}</button>
      <span className="db-sep" />
      <button className="db" disabled={!ds.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" onClick={() => ds.undo()}>{I('M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3')}</button>
      <button className="db" disabled={!ds.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo" onClick={() => ds.redo()}>{I('M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3')}</button>
      <span className={'db-wrap grp' + (menu?.id === 'bin' ? ' open' : '')} onContextMenu={e => { e.preventDefault(); if (count) open('bin', e); }}>
        <button className="db" disabled={!count} title={canDelete ? 'Delete the selected drawings (Delete)' : 'Remove drawings'} aria-label={canDelete ? 'Delete the selected drawings' : 'Remove drawings'} onClick={e => (canDelete ? (setMenu(null), onDelete()) : open('bin', e))}>{ICON.bin}</button>
        {count > 0 && more('bin', 'Remove drawings: choose which')}
        {menu?.id === 'bin' && (
          <RailMenu at={menu.at} label="Remove drawings" onClose={() => setMenu(null)}>
            <button role="menuitem" disabled={!canDelete} onClick={() => { setMenu(null); onDelete(); }}>Delete the selected{canDelete ? ` (${selected.length})` : ''}</button>
            <button role="menuitem" className="danger" disabled={lockAll} onClick={() => { setMenu(null); onRemoveAll(); }}>Remove all {count} drawing{count === 1 ? '' : 's'}</button>
            <small>{lockAll ? 'All drawings are locked now' : 'Ctrl+Z brings them back. Locked drawings stay.'}</small>
          </RailMenu>)}
      </span>
    </div>
  );
}

interface StyleProps {
  /** the live market: a line can ring */ alerts: boolean;
  ds: DrawingSet; ids: string[]; version: number; onStyle: (s: DrawStyle) => void; onEditText: () => void; onDelete: () => void; onClose: () => void;
  presets: Preset[]; onPresets: (l: Preset[]) => void; onGroup: () => void; onLevels: () => void; /** the default look of its tool: is there one of the user's own, save this look as it, give it to the drawing (0.48.1) */ own: boolean; onDefault: () => void; onUseDefault: () => void; favorites: string[]; onFavorites: (f: string[]) => void; onNote?: (text: string) => void;
  /** Open the drawing's settings window (0.18.0). */
  onSettings?: () => void;
  /** Copy the selected drawing(s) a little to the right (0.23.0). */
  onClone?: () => void;
  /** Where the bar floats (0.29.0); a phone keeps it at the bottom. */
  pos: Place; onPos: (p: Place) => void; pinned?: boolean;
}
const ICON = {
  tpl: I('M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13v7M13 16.5h7'),
  bell: I('M6 9a6 6 0 0112 0c0 6 2.5 8 2.5 8h-17S6 15 6 9M10 20.5a2.2 2.2 0 004 0'),
  pen: I('M4 20l1-4 11-11 3 3L8 19zM13.5 7.5l3 3'), fill: I('M5 12l7-7 7 7-6.5 6.5a1.5 1.5 0 01-2 0zM5 12h14M20 16s1.6 2 1.6 3a1.6 1.6 0 01-3.2 0c0-1 1.6-3 1.6-3z'), text: I('M6 6h12M12 6v13'), gear: I('M12 9a3 3 0 100 6 3 3 0 000-6zM12 3l1 2.6 2.7.9 2.5-1.2 1.5 2.6-1.8 2.1.3 2-.3 2 1.8 2.1-1.5 2.6-2.5-1.2-2.7.9L12 21l-1-2.6-2.7-.9-2.5 1.2-1.5-2.6 1.8-2.1-.3-2 .3-2-1.8-2.1 1.5-2.6 2.5 1.2 2.7-.9z'),
  lock: I('M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3'), unlock: I('M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 016.7-1.4'), bin: I('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'), more: I('M5 12h.01M12 12h.01M19 12h.01'), copy: I('M9 9h11v11H9zM5 15H4V4h11v1'), group: I('M3 6h6l2 2h10v11H3z')
};
type Pop = 'tpl' | 'color' | 'fill' | 'line' | 'more' | null;
const LINES = [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']] as const;

/** The frame both bars share: the grip, and one open list at a time (closed by Esc or a click elsewhere). */
function FloatBar({ label, pos, onPos, pinned, pop, setPop, list, children }: { label: string; pos: Place; onPos: (p: Place) => void; pinned?: boolean; pop: Pop; setPop: (p: Pop) => void; list: ReactElement | null; children: React.ReactNode }) {
  const f = useFloat(pos, onPos);
  useEffect(() => {
    if (!pop) return;
    const off = (e: PointerEvent) => { if (!f.ref.current?.contains(e.target as Node)) setPop(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); setPop(null); } };      // the first Esc closes the list, the next one deselects
    window.addEventListener('pointerdown', off, true); window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', off, true); window.removeEventListener('keydown', esc, true); };
  }, [pop]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={'sel-bar' + (pinned ? ' pinned' : '')} ref={f.ref} style={pinned ? undefined : f.style} role="toolbar" aria-label={label}>
      {!pinned && <span className="fav-grip" title="Drag to move this bar" aria-label="Move this bar" role="button" tabIndex={0} onPointerDown={f.onGrip}>⋮⋮</span>}
      {children}
      {list && <div className={'sb-pop' + (pinned || f.low ? ' up' : '')} role="group">{list}</div>}
    </div>
  );
}
const Swatches = ({ value, onPick, what }: { value: string | null; onPick: (c: string) => void; what: string }) => (
  <div className="sb-sws">{COLORS.map(c => <button key={c} className={'sw' + (value === c ? ' on' : '')} style={{ background: c }} aria-label={`${what} ${c}`} aria-pressed={value === c} onClick={() => onPick(c)} />)}
    <label className="sw sw-any" title="Any colour" style={{ background: value && !COLORS.includes(value) ? value : undefined }}><input type="color" aria-label="Any colour" value={value ?? '#2962ff'} onChange={e => onPick(e.target.value)} /></label></div>);
const Lines = ({ s, set }: { s: DrawStyle | null; set: (p: Partial<DrawStyle>) => void }) => (<>
  <div className="sb-row" role="group" aria-label="Line width">{([1, 2, 3, 4] as const).map(w => <button key={w} className={'sbw' + (s?.width === w ? ' on' : '')} aria-pressed={s?.width === w} title={`Line width ${w}`} aria-label={`Line width ${w}`} onClick={() => set({ width: w })}><i style={{ height: w + 0.5 }} /></button>)}</div>
  <div className="sb-row" role="group" aria-label="Line style">{LINES.map(([l, n]) => <button key={l} className={'sbt' + (s && lineOf(s) === l ? ' on' : '')} aria-pressed={!!s && lineOf(s) === l} onClick={() => set({ line: l, dash: l !== 'solid' })}>{n}</button>)}</div></>);

/** Floating bar for the selected drawing(s): small, with its choices in lists, so it does not cover the chart (0.29.0; before, it was
 *  one row of 1,000 px over the candles). It can be moved by its grip. */
export function SelectionBar({ alerts, ds, ids, version, onStyle, onEditText, onDelete, onClone, onClose, presets, onPresets, own, onDefault, onUseDefault, favorites, onFavorites, onNote, onGroup, onLevels, onSettings, pos, onPos, pinned }: StyleProps) {
  void version;
  const [pop, setPop] = useState<Pop>(null), open = (p: Pop) => setPop(o => (o === p ? null : p));
  const key = ids.join(); useEffect(() => { setPop(null); }, [key]);
  if (ids.length > 1) return <MultiBar {...{ ds, ids, onStyle, onDelete, onClone, onClose, onGroup, pos, onPos, pinned, pop, setPop }} />;
  const id = ids[0], d = ds.items[id]; if (!d) return null;
  const locked = isLocked(d, ds.folders), s = d.style, isText = d.kind === 'text', zone = hasZoneFill(d.kind), filled = zone || hasLevels(d.kind), words = d.kind === 'text' || d.kind === 'note' || d.kind === 'callout', lined = !isMark(d.kind);
  const set = (p: Partial<DrawStyle>) => { const n = { ...s, ...p }; ds.update(id, { style: n }); onStyle(n); };
  const flag = (label: string, on: boolean, patch: Partial<Drawing>) => <button className={'sb-item' + (on ? ' on' : '')} aria-pressed={on} onClick={() => ds.update(id, patch)}><i className="ctx-tick" aria-hidden="true">{on ? '✓' : ''}</i>{label}</button>;
  const list = pop === 'tpl' ? <TemplateMenu key={id} d={d} presets={presets} onPresets={onPresets} own={own} locked={locked} onNote={onNote} onDefault={() => { onDefault(); setPop(null); }} onUseDefault={() => { onUseDefault(); setPop(null); }} favorites={favorites} onStar={f => onFavorites(favorites.includes(f) ? favorites.filter(x => x !== f) : [...favorites, f])}
      onApply={p => { ds.update(id, presetPatch(p)); onStyle(p.style); setPop(null); }} />
    : pop === 'color' ? <Swatches what="Colour" value={isText ? s.textColor ?? s.color : s.color} onPick={c => set(isText ? { color: c, textColor: undefined } : { color: c })} />
    : pop === 'line' ? <Lines s={s} set={set} />
    : pop === 'fill' ? <><label className="check sb-row"><input type="checkbox" checked={s.fill} onChange={e => set({ fill: e.target.checked })} /> {d.kind === 'rect' ? 'Fill the zone' : zone ? 'Fill the shape' : 'Colour between the levels'}</label>
        {zone && s.fill && <><Swatches what="Fill" value={s.fillColor ?? s.color} onPick={c => set({ fillColor: c })} />
          <label className="sb-row small">Opacity <input type="range" min={5} max={80} step={5} value={Math.round((s.fillOpacity ?? 0.16) * 100)} onChange={e => set({ fillOpacity: Number(e.target.value) / 100 })} aria-label="Background opacity" /></label></>}</>
    : pop === 'more' ? <>
        {canExtendSides(d.kind) && flag('Extend left', !!d.extendLeft, { extendLeft: !d.extendLeft })}{canExtendSides(d.kind) && flag('Extend right', !!d.extendRight, { extendRight: !d.extendRight })}
        {(TOOL_OPTIONS[d.kind] ?? []).filter(o => o.type === 'check').map(o => <span key={o.key} style={{ display: 'contents' }}>{flag(o.label, !!optOf(d, o.key), { opt: { ...d.opt, [o.key]: !optOf(d, o.key) } })}</span>)}
        {canExtend(d.kind) && flag('Extend right', !!d.extend, { extend: !d.extend })}
        {(d.kind === 'fib' || d.kind === 'gann' || d.kind === 'fibext') && flag('Reverse the levels', !!d.reverse, { reverse: !d.reverse })}
        {onClone && <button className="sb-item" title="Ctrl + drag also copies it" onClick={onClone}><i className="ctx-tick" />Clone</button>}</>
    : null;
  const btn = (p: Exclude<Pop, null>, label: string, icon: ReactElement, mark?: string) => <button className={'sb-i' + (pop === p ? ' on' : '')} aria-label={label} title={label} aria-expanded={pop === p} disabled={locked} onClick={() => open(p)}>{icon}{mark !== undefined && <u style={{ background: mark }} />}</button>;
  return (
    <FloatBar label="Selected drawing" {...{ pos, onPos, pinned, pop, setPop, list }}>
      <button className={'sb-i' + (pop === 'tpl' ? ' on' : '')} aria-label="Template" title="Template: save this look, or take a saved one" aria-expanded={pop === 'tpl'} onClick={() => open('tpl')}>{ICON.tpl}</button>
      {btn('color', isText ? 'Text colour' : 'Line colour', ICON.pen, isText ? s.textColor ?? s.color : s.color)}
      {filled && btn('fill', zone ? 'Fill' : 'Background', ICON.fill, s.fill ? s.fillColor ?? s.color : 'transparent')}
      {lined && <button className={'sb-i sb-line' + (pop === 'line' ? ' on' : '')} aria-label="Line width and style" title="Line width and style" aria-expanded={pop === 'line'} disabled={locked} onClick={() => open('line')}><i className={lineOf(s)} style={{ borderTopWidth: s.width }} />{s.width}px</button>}
      {d.kind !== 'range' && d.kind !== 'icon' && d.kind !== 'plabel' && <button className="sb-i" disabled={locked} aria-label={words ? 'Edit text' : d.text ? 'Edit label' : 'Add text'} title={words ? 'Edit text' : d.text ? 'Edit label' : 'Add text'} onClick={onEditText}>{ICON.text}</button>}
      {hasLevels(d.kind) && <button className="sb-i" disabled={locked} title="Levels: show, hide, add, colours" onClick={onLevels}>Levels…</button>}
      <span className="sb-sep" />
      {onSettings && <button className="sb-i" onClick={onSettings} title="All settings (double-click the drawing)" aria-label="Drawing settings">{ICON.gear}</button>}
      {alerts && canAlert(d.kind) && <button className={'sb-i' + (d.alert ? ' on' : '')} aria-pressed={!!d.alert} aria-label="Alert" title={d.alert ? 'Alert is on: rings when price touches it' : 'Alert: ring when price touches it'} onClick={() => ds.update(id, { alert: d.alert ? undefined : true })}>{ICON.bell}</button>}
      <button className={'sb-i' + (d.locked ? ' on' : '')} aria-pressed={d.locked} aria-label={d.locked ? 'Locked' : 'Lock'} title={d.locked ? 'Locked: click to unlock' : 'Lock: it cannot be moved or deleted'} onClick={() => ds.update(id, { locked: !d.locked })}>{d.locked ? ICON.lock : ICON.unlock}</button>
      <button className="sb-i danger" disabled={locked} aria-label="Delete" title="Delete (Del)" onClick={onDelete}>{ICON.bin}</button>
      {btn('more', 'More', ICON.more)}
      <button className="sb-i" aria-label="Close" title="Deselect (Esc)" onClick={onClose}>×</button>
    </FloatBar>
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
  /** the tools of a full TradingView bar, besides the ones that are starred already (0.31.0) */
  onFull: () => void;
  /** 0.48.1: tools and templates from a file, and as a file or a link */ onImport: (f: File) => void; onExport: (how: 'file' | 'link') => void;
}
/** Templates and favourites: star a tool or a template to put it on the floating bar; click a template to draw with it. */
export function TemplatesPanel({ presets, onPresets, favorites, onFavorites, favBar, onFavBar, onPickTool, onPickPreset, onFull, onImport, onExport, onClose }: TplProps) {
  const [renaming, setRenaming] = useState<string | null>(null), [find, setFind] = useState(''), file = useRef<HTMLInputElement>(null);
  const star = (id: string) => onFavorites(favorites.includes(id) ? favorites.filter(x => x !== id) : [...favorites, id]);
  const q = find.trim().toLowerCase(), hit = (t: string) => !q || t.toLowerCase().includes(q), shown = presets.filter(p => hit(`${p.name} ${p.text ?? ''}`)), kinds = TOOL_GROUPS.flatMap(g => g.sets.flatMap(x => x.kinds)).filter(k => shown.some(p => p.kind === k)), few = shown.length <= 8;
  const row = (p: Preset) => (
    <li key={p.id}>
      <button className={'tpl-star' + (favorites.includes(favPreset(p.id)) ? ' on' : '')} aria-pressed={favorites.includes(favPreset(p.id))} aria-label={`Favourite: ${p.name}`} onClick={() => star(favPreset(p.id))}>{STAR(favorites.includes(favPreset(p.id)))}</button>
      {renaming === p.id
        ? <input className="ot-name-input" autoFocus defaultValue={p.name} aria-label="Template name" onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
            onBlur={e => { const v = e.target.value.trim(); if (v) onPresets(presets.map(x => x.id === p.id ? { ...x, name: v } : x)); setRenaming(null); }} />
        : <button className="tpl-name" title="Draw with this template (double-click to rename)" onClick={() => onPickPreset(p)} onDoubleClick={() => setRenaming(p.id)}>
            <LookIcon p={p} />{p.name} <small className="muted">{[p.text && p.text !== p.name ? `writes “${p.text}”` : '', p.extend ? 'extended' : '', p.reverse ? 'reversed' : '', p.levels ? `${p.levels.filter(l => l.on).length} levels` : ''].filter(Boolean).join(' · ')}</small></button>}
      <button className="ot-btn" aria-label={`Delete template ${p.name}`} title="Delete template" onClick={() => { onPresets(presets.filter(x => x.id !== p.id)); onFavorites(favorites.filter(x => x !== favPreset(p.id))); }}>×</button>
    </li>);
  return (
    <div className="tpl-panel" role="dialog" aria-label="Templates and favourites">
      <div className="head"><h2>Templates and favourites</h2><button className="icon-btn" aria-label="Close" onClick={onClose}>×</button></div>
      <label className="check small"><input type="checkbox" checked={favBar} onChange={e => onFavBar(e.target.checked)} /> Show the favourites bar on the chart</label>
      <button className="btn small" onClick={onFull} title="Fib, Short, Long, Zone, Trend line, Fib extension, Gann Box, Vertical and Horizontal line, Path, Circle, Volume profile, Text, Horizontal ray">Put the 14 usual tools on the bar</button>
      <h3>Templates{presets.length ? ` · ${presets.length}` : ''}</h3>
      {!presets.length && <p className="note">No templates yet. Select a drawing, then Template › Save as template.</p>}
      {presets.length > 8 && <input className="tpm-find" type="search" value={find} placeholder="Find a template or a tool" aria-label="Find a template or a tool" onChange={e => setFind(e.target.value)} />}
      {kinds.map(k => { const l = presetsFor(shown.filter(p => p.kind === k), k); return (
        <details key={k + (q ? '?' : '')} className="tpl-group" open={few || !!q || undefined}><summary>{toolLabel(k)}<small className="muted"> · {l.length}</small></summary><ul className="tpl-list">{l.map(row)}</ul></details>); })}
      {q && !shown.length && <p className="note">No template with “{find.trim()}”.</p>}
      <h3>Tools</h3>
      {TOOL_GROUPS.map(g => { const all = g.sets.flatMap(x => x.kinds), kinds = all.filter(k => hit(toolLabel(k))), on = all.filter(k => favorites.includes(favTool(k))).length; if (!kinds.length) return null; return (
        <details key={g.id + (q ? '?' : '')} className="tpl-group" open={!!q || undefined}><summary>{g.label}{on > 0 && <small className="muted"> · {on} on the bar</small>}</summary>
          <ul className="tpl-list">
            {kinds.map(k => (
              <li key={k}>
                <button className={'tpl-star' + (favorites.includes(favTool(k)) ? ' on' : '')} aria-pressed={favorites.includes(favTool(k))} aria-label={`Favourite: ${toolLabel(k)}`} onClick={() => star(favTool(k))}>{STAR(favorites.includes(favTool(k)))}</button>
                <button className="tpl-name" onClick={() => onPickTool(k)}><span className="tpl-ico">{TOOL_ICON[k]}</span>{toolLabel(k)}</button>
              </li>
            ))}
          </ul></details>); })}
      <h3>Keep or share</h3>
      <div className="row-gap tight tpl-io"><button className="btn small" onClick={() => file.current?.click()}>Import…</button><button className="btn small" onClick={() => onExport('file')}>Save to a file</button><button className="btn small" title="Whoever opens it can take your templates over; nothing else of your account is in it" onClick={() => onExport('link')}>Copy a link</button>
        <input ref={file} type="file" accept=".json,application/json" hidden aria-label="File with tools and templates" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onImport(f); }} /></div>
      <p className="note">Your templates, the default look of each tool and your saved looks of the chart. They are kept in your Google Drive and work in every market and on every device.</p>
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
  const f0 = useFloat(pos, onPos);
  const items = favorites.map(f => {
    if (f.startsWith('tool:')) { const k = f.slice(5) as ToolKind; return TOOLS.some(t => t.kind === k) ? { f, k, p: null as Preset | null } : null; }
    const p = presets.find(x => favPreset(x.id) === f); return p ? { f, k: p.kind, p } : null;
  }).filter(Boolean) as { f: string; k: ToolKind; p: Preset | null }[];
  if (!items.length) return null;
  return (
    <div className={'fav-bar' + (pinned ? ' pinned' : '')} ref={f0.ref} role="toolbar" aria-label="Favourite drawing tools" style={pinned ? undefined : f0.style} onPointerDown={e => e.stopPropagation()}>
      {!pinned && <span className="fav-grip" title="Drag to move" aria-label="Move the favourites bar" role="button" tabIndex={0} onPointerDown={f0.onGrip}>⋮⋮</span>}
      {items.map(({ f, k, p }) => {
        const on = p ? activePreset === p.id : tool === k && !activePreset;
        return <button key={f} className={'db' + (on ? ' on' : '') + (p ? ' fav-preset' : '')} aria-pressed={on} aria-label={p ? `${p.name} (${toolLabel(k)})` : toolLabel(k)} title={p ? `${p.name} (${toolLabel(k)})` : toolLabel(k)}
          onClick={() => (p ? onPickPreset(p) : onPickTool(k))}>{TOOL_ICON[k]}{p && <span className="fav-name" style={{ color: onPanel(p.style.color) }}>{p.name}</span>}</button>;
      })}
      <button className="db fav-x" aria-label="Hide the favourites bar" title="Hide the favourites bar (Templates and favourites › show it again)" onClick={onHide}>×</button>
    </div>
  );
}

/** Several drawings selected (Ctrl+click or Ctrl+drag): style, lock, group into a folder or delete them together. */
function MultiBar({ ds, ids, onStyle, onDelete, onClone, onClose, onGroup, pos, onPos, pinned, pop, setPop }: { ds: DrawingSet; ids: string[]; onStyle: (s: DrawStyle) => void; onDelete: () => void; onClone?: () => void; onClose: () => void; onGroup: () => void;
  pos: Place; onPos: (p: Place) => void; pinned?: boolean; pop: Pop; setPop: (p: Pop) => void }) {
  const items = ids.map(id => ds.items[id]).filter(Boolean); if (!items.length) return null;
  const free = items.filter(d => !isLocked(d, ds.folders)).map(d => d.id), allLocked = items.every(d => d.locked), last = items[items.length - 1].style;
  const set = (p: Partial<DrawStyle>) => { ds.updateMany(free, d => ({ style: { ...d.style, ...p } })); onStyle({ ...last, ...p }); };
  const one = <T,>(f: (s: DrawStyle) => T) => (items.every(d => f(d.style) === f(last)) ? f(last) : null);
  const color = one(s => s.color), same = one(s => s.width) != null && one(lineOf) != null ? last : null;
  const list = pop === 'color' ? <Swatches what="Colour" value={color} onPick={c => set({ color: c })} /> : pop === 'line' ? <Lines s={same} set={set} /> : null;
  return (
    <FloatBar label={`${ids.length} drawings selected`} {...{ pos, onPos, pinned, pop, setPop, list }}>
      <span className="sb-count">{ids.length} selected</span>
      <button className={'sb-i' + (pop === 'color' ? ' on' : '')} aria-label="Colour for all" title="Colour for all" aria-expanded={pop === 'color'} disabled={!free.length} onClick={() => setPop(pop === 'color' ? null : 'color')}>{ICON.pen}<u style={{ background: color ?? 'transparent' }} /></button>
      <button className={'sb-i sb-line' + (pop === 'line' ? ' on' : '')} aria-label="Line width and style for all" title="Line width and style for all" aria-expanded={pop === 'line'} disabled={!free.length} onClick={() => setPop(pop === 'line' ? null : 'line')}><i className={same ? lineOf(same) : 'solid'} style={{ borderTopWidth: same?.width ?? 2 }} /></button>
      <span className="sb-sep" />
      <button className="sb-i" onClick={onGroup} aria-label="Group…" title="Put them in a new folder in the Object tree">{ICON.group}</button>
      <button className={'sb-i' + (allLocked ? ' on' : '')} aria-pressed={allLocked} aria-label={allLocked ? 'Unlock all' : 'Lock all'} title={allLocked ? 'Unlock all' : 'Lock all'} onClick={() => ds.updateMany(ids, () => ({ locked: !allLocked }))}>{allLocked ? ICON.lock : ICON.unlock}</button>
      {onClone && <button className="sb-i" aria-label={`Clone ${ids.length}`} title="Copy them (Ctrl + drag also does)" onClick={onClone}>{ICON.copy}</button>}
      <button className="sb-i danger" disabled={!free.length} aria-label={`Delete ${free.length}`} title={`Delete ${free.length} (Del)`} onClick={onDelete}>{ICON.bin}</button>
      <button className="sb-i" aria-label="Clear selection" title="Deselect (Esc)" onClick={onClose}>×</button>
    </FloatBar>
  );
}

/** Levels of a Fib or Gann Box: show/hide, value, colour; add, remove, reset. One Save = one undo step. */
export function LevelsDialog({ d, onSave, onCancel }: { d: Drawing; onSave: (patch: Partial<Drawing>) => void; onCancel: () => void }) {
  const gann = d.kind === 'gann';
  const dlg = useDialog<HTMLFormElement>(onCancel);
  const [lv, setLv] = useState<Level[]>(() => levelsOf(d).map(l => ({ ...l })));
  const [tl, setTl] = useState<Level[]>(() => tlevelsOf(d).map(l => ({ ...l })));
  const def = defaultLevels(d.kind);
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
        <p className="note tight">{gann ? '0 is the first point you clicked, 1 the second (Reverse swaps the price levels).' : d.kind === 'fib' ? '1 is the first point you clicked, 0 the second, like TradingView (Reverse swaps them). 1.618 and beyond are extensions.' : d.kind === 'fibext' ? '0 is the third point; 1 is as far as the move from the first to the second point.' : d.kind === 'fibtime' ? '1 is the time between the two points; the other lines stand at these multiples of it.' : d.kind === 'fibchan' ? '0 is the line through the first two points, 1 the line through the third.' : '1 goes through the second point.'}</p>
        {section(gann ? 'Price levels' : 'Levels', lv, setLv, def)}
        {gann && section('Time levels', tl, setTl, GANN_LEVELS)}
        <div className="row-gap"><button className="btn primary" type="submit" disabled={!ok(lv) || !ok(tl)}>Save</button><button className="btn" type="button" onClick={onCancel}>Cancel</button></div>
      </form>
    </div>
  );
}
