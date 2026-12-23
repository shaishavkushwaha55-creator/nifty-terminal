// Side panel › Objects: every drawing of this market, in folders, with hide, lock, rename, delete and timeframe visibility.
import { onPanel } from '../chart/themes';
import { tfClass, tfName } from '../chart/timeframes';
import { useState } from 'react';
import { ALL_TFS, drawingTitle, isLocked, toolLabel, type Drawing, type DrawingSet, type Folder } from '../chart/drawings';
import type { TF } from '../chart/Chart';
import { TOOL_ICON } from './DrawingToolbar';

interface Props { ds: DrawingSet; version: number; selected: string[]; onSelect: (ids: string[]) => void; currentTf: TF }

const eye = (on: boolean) => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">{on
  ? <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z" /> : <path d="M3 3l18 18M2 12s3.5-7 10-7c2 0 3.7.6 5.1 1.5M22 12s-3.5 7-10 7c-2 0-3.7-.6-5.1-1.5" />}</svg>;
const lock = (on: boolean) => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d={on ? 'M8 11V8a4 4 0 018 0v3' : 'M8 11V8a4 4 0 017.5-2'} /></svg>;

export function ObjectTree({ ds, version, selected, onSelect, currentTf }: Props) {
  void version;
  const [newFolder, setNewFolder] = useState('');
  const [open, setOpen] = useState<string | null>(null);              // drawing whose settings are expanded
  const [renaming, setRenaming] = useState<string | null>(null);
  const [sureAll, setSureAll] = useState(false);
  const [grouping, setGrouping] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [dropOn, setDropOn] = useState<string | null>(null);
  /** Click selects one; Ctrl/⌘ or Shift + click adds or removes (like TradingView). */
  const pick = (id: string, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) onSelect(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]);
    else onSelect([id]);
  };
  /** Drag a drawing (or the whole selection it belongs to) onto a folder; '' = out of folders. */
  const drop = (folder: string, e: React.DragEvent) => {
    e.preventDefault(); setDropOn(null);
    const id = e.dataTransfer.getData('text/plain'); if (!id || !ds.items[id]) return;
    const ids = selected.includes(id) ? selected : [id];
    ds.updateMany(ids, () => ({ folder: folder || null }));
  };
  const dropProps = (folder: string) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropOn(folder); },
    onDragLeave: () => setDropOn(d => (d === folder ? null : d)),
    onDrop: (e: React.DragEvent) => drop(folder, e)
  });
  // closed trades leave the chart and this list (0.35.0); their patches stay saved: they give the R in the Journal
  const [past, setPast] = useState(false), all = ds.list(), gone = all.filter(d => d.patch?.closed && d.patch.pos).length, items = past ? all : all.filter(d => !(d.patch?.closed && d.patch.pos) || selected.includes(d.id)), folders = ds.folderList();
  const groups: { f: Folder | null; list: Drawing[] }[] = [...folders.map(f => ({ f, list: items.filter(d => d.folder === f.id) })), { f: null, list: items.filter(d => !d.folder || !ds.folders[d.folder]) }];

  const row = (d: Drawing) => {
    const locked = isLocked(d, ds.folders);
    return (
      <li key={d.id} className={'ot-row' + (selected.includes(d.id) ? ' sel' : '') + (d.hidden ? ' off' : '')} draggable={renaming !== d.id}
        onDragStart={e => { e.dataTransfer.setData('text/plain', d.id); e.dataTransfer.effectAllowed = 'move'; }}>
        <div className="ot-line">
          <span className="ot-ico" style={{ color: onPanel(d.style.color) }}>{TOOL_ICON[d.kind]}</span>
          {renaming === d.id
            ? <input className="ot-name-input" autoFocus defaultValue={d.name || drawingTitle(d)} aria-label="Drawing name"
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
                onBlur={e => { const v = e.target.value.trim(); ds.update(d.id, { name: v && v !== drawingTitle({ ...d, name: undefined }) ? v : undefined }); setRenaming(null); }} />
            : <button className="ot-name" onClick={e => pick(d.id, e)} onDoubleClick={() => setRenaming(d.id)} title="Click to select (Ctrl+click for several), double-click to rename, drag onto a folder">{drawingTitle(d)}
                {d.tfs && <small className="muted"> · {d.tfs.map(t => tfName(t)).join(' ')}</small>}</button>}
          <button className="ot-btn" aria-label={d.hidden ? 'Show' : 'Hide'} title={d.hidden ? 'Show' : 'Hide'} onClick={() => ds.update(d.id, { hidden: !d.hidden })}>{eye(!d.hidden)}</button>
          <button className={'ot-btn' + (d.locked ? ' on' : '')} aria-label={d.locked ? 'Unlock' : 'Lock'} title={d.locked ? 'Unlock' : 'Lock'} onClick={() => ds.update(d.id, { locked: !d.locked })}>{lock(d.locked)}</button>
          <button className="ot-btn" aria-expanded={open === d.id} aria-label="Settings" title="Name, folder, timeframes" onClick={() => setOpen(open === d.id ? null : d.id)}>⋯</button>
        </div>
        {open === d.id && (
          <div className="ot-more">
            <div className="row-gap tight">
              <button className="btn small" onClick={() => setRenaming(d.id)}>Rename</button>
              <label className="ot-sel">Folder <select value={d.folder || ''} onChange={e => ds.update(d.id, { folder: e.target.value || null })}>
                <option value="">No folder</option>{folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
              <button className="btn small danger" disabled={locked} onClick={() => { ds.remove([d.id]); onSelect(selected.filter(x => x !== d.id)); }}>Delete</button>
            </div>
            <div className="ot-tfs" role="group" aria-label="Show on timeframes">
              <span className="muted">Show on</span>
              {ALL_TFS.map(t => {
                const on = !d.tfs || d.tfs.includes(t);
                return <button key={String(t)} className={'chip-btn' + (on ? ' on' : '')} aria-pressed={on} onClick={() => {
                  const cur = d.tfs ?? [...ALL_TFS]; const next = on ? cur.filter(x => x !== t) : [...cur, t];
                  ds.update(d.id, { tfs: next.length === ALL_TFS.length ? null : ALL_TFS.filter(x => next.includes(x)) });
                }}>{tfName(t)}</button>;
              })}
            </div>
            <div className="row-gap tight">
              <button className="btn small" onClick={() => ds.update(d.id, { tfs: null })}>All</button>
              <button className="btn small" onClick={() => ds.update(d.id, { tfs: ALL_TFS.slice(ALL_TFS.indexOf(tfClass(d.tf0))) })}>{tfName(d.tf0)} and higher</button>
              <button className="btn small" onClick={() => ds.update(d.id, { tfs: [tfClass(d.tf0)] })}>Only {tfName(d.tf0)}</button>
            </div>
            <p className="note tight">{toolLabel(d.kind)} drawn on {tfName(d.tf0)}.{d.tfs && !d.tfs.includes(currentTf) && !d.tfs.includes(tfClass(currentTf)) ? ` Not shown on ${tfName(currentTf)} (the chart's timeframe now).` : ''}</p>
          </div>
        )}
      </li>
    );
  };

  return (
    <section className="card objects" aria-label="Object tree">
      <div className="head"><h2>Objects</h2><span className="muted">{items.length} drawing{items.length === 1 ? '' : 's'}</span></div>
      <form className="ot-new" onSubmit={e => { e.preventDefault(); const n = newFolder.trim(); if (n) { ds.addFolder(n); setNewFolder(''); } }}>
        <input value={newFolder} onChange={e => setNewFolder(e.target.value)} placeholder="New folder, e.g. Weekly PDA" aria-label="New folder name" maxLength={40} />
        <button className="btn small" type="submit" disabled={!newFolder.trim()}>Add folder</button>
      </form>
      {selected.length > 1 && (!grouping
        ? <div className="row-gap tight ot-selbar"><span className="muted">{selected.length} selected</span>
            <button className="btn small" onClick={() => { setGrouping(true); setGroupName(''); }}>Group selected</button>
            <button className="btn small" onClick={() => onSelect([])}>Clear</button></div>
        : <form className="ot-new" onSubmit={e => { e.preventDefault(); const n = groupName.trim(); if (n) { ds.groupInto(n, selected); setGrouping(false); } }}>
            <input autoFocus value={groupName} onChange={e => setGroupName(e.target.value)} placeholder="Folder name for the selected drawings" aria-label="Folder name" maxLength={40} />
            <button className="btn small primary" type="submit" disabled={!groupName.trim()}>Group</button><button className="btn small" type="button" onClick={() => setGrouping(false)}>Cancel</button>
          </form>)}
      {!items.length && !folders.length && <p className="note">No drawings yet. Pick a tool on the left of the chart. Drawings are saved to your Google Drive and show on every device.</p>}
      {groups.map(({ f, list }) => (f || list.length || folders.length) ? (
        <div key={f ? f.id : '_root'} className="ot-group">
          {f && (
            <div className={'ot-folder' + (f.hidden ? ' off' : '') + (dropOn === f.id ? ' drop' : '')} {...dropProps(f.id)}>
              <button className="ot-btn ot-chev" aria-expanded={!f.collapsed} aria-label={f.collapsed ? `Open folder ${f.name}` : `Close folder ${f.name}`} onClick={() => ds.updateFolder(f.id, { collapsed: !f.collapsed })}>{f.collapsed ? '▸' : '▾'}</button>
              {renaming === f.id
                ? <input className="ot-name-input" autoFocus defaultValue={f.name} aria-label="Folder name"
                    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
                    onBlur={e => { const v = e.target.value.trim(); if (v) ds.updateFolder(f.id, { name: v }); setRenaming(null); }} />
                : <b onDoubleClick={() => setRenaming(f.id)} onClick={e => { const ids = list.map(d => d.id); onSelect(e.ctrlKey || e.metaKey ? [...new Set([...selected, ...ids])] : ids); }} title="Click to select everything inside, double-click to rename"><svg className="ot-fold" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 6h6l2 2h10v11H3z" /></svg> {f.name} <small className="muted">({list.length})</small></b>}
              <button className="ot-btn" aria-label={f.hidden ? 'Show folder' : 'Hide folder'} title={f.hidden ? 'Show folder' : 'Hide folder'} onClick={() => ds.updateFolder(f.id, { hidden: !f.hidden })}>{eye(!f.hidden)}</button>
              <button className={'ot-btn' + (f.locked ? ' on' : '')} aria-label={f.locked ? 'Unlock folder' : 'Lock folder'} title={f.locked ? 'Unlock folder' : 'Lock folder'} onClick={() => ds.updateFolder(f.id, { locked: !f.locked })}>{lock(f.locked)}</button>
              <button className="ot-btn" aria-label="Delete folder" title="Delete folder (its drawings move out of it)" onClick={() => ds.removeFolder(f.id)}>×</button>
            </div>
          )}
          {!f && folders.length > 0 && <div className={'ot-folder plain' + (dropOn === '' ? ' drop' : '')} {...dropProps('')}><b className="muted">Not in a folder</b></div>}
          {!(f && f.collapsed) && <ul className="ot-list">{list.map(row)}</ul>}
        </div>
      ) : null)}
      {gone > 0 && <button className="link-btn note" onClick={() => setPast(p => !p)} title="They stay saved for the Journal (planned stop and R). On the chart: chart settings, Closed trades">{past ? 'Hide closed trades' : `${gone} closed trade${gone === 1 ? '' : 's'} (kept for the Journal)`}</button>}
      {items.length > 0 && (!sureAll
        ? <button className="btn small danger" onClick={() => setSureAll(true)}>Delete all drawings…</button>
        : <div className="confirm" role="alert"><p>Delete all {items.length} drawings of this market? Undo (Ctrl+Z) can bring them back while the terminal stays open.</p>
            <div className="row-gap"><button className="btn danger" onClick={() => { ds.remove(items.map(d => d.id)); onSelect([]); setSureAll(false); }}>Yes, delete all</button><button className="btn" onClick={() => setSureAll(false)}>Cancel</button></div></div>)}
    </section>
  );
}
