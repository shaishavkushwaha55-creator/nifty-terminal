// The right-click menu of a drawing (0.29.0), in the order TradingView has it, in this terminal's words.
import { ALL_TFS, TF_NAME, drawingTitle, isLocked, type DrawingSet } from '../chart/drawings';
import type { TF } from '../chart/Chart';
import type { MenuItem } from './ContextMenu';
import type { SettingsTab } from './DrawingSettings';

/** What the chart panel can do with drawings; also used by the keys and the selection bar. */
export interface DrawingActions {
  clone(ids: string[]): void; copy(ids: string[]): void; paste(): void; canPaste(): boolean;
  settings(id: string, tab: SettingsTab): void; editText(id: string): void;
}
export function drawingMenu(ds: DrawingSet, ids: string[], act: DrawingActions, o: { tf: TF; onObjects: () => void; onRemoved: (ids: string[]) => void; onNote: (text: string, act?: { label: string; run: () => void }) => void }): MenuItem[] {
  const items = ids.map(id => ds.items[id]).filter(Boolean); if (!items.length) return [];
  const one = items.length === 1 ? items[0] : null, real = items.map(d => d.id), free = items.filter(d => !isLocked(d, ds.folders)).map(d => d.id);
  const allLocked = items.every(d => d.locked), n = items.length, tf = TF_NAME[String(o.tf)], at = ALL_TFS.indexOf(o.tf);
  const same = (a: TF[] | null, b: TF[] | null) => JSON.stringify(a) === JSON.stringify(b);
  const show = (label: string, tfs: TF[] | null): MenuItem => ({ label, checked: items.every(d => same(d.tfs, tfs)), onClick: () => ds.updateMany(real, () => ({ tfs: tfs ? [...tfs] : null })) });
  return [
    { label: one ? drawingTitle(one) : `${n} drawings`, head: true },
    ...(one && !one.patch ? [{ label: 'Settings…', hint: 'Double-click', onClick: () => act.settings(one.id, 'style') }] : []),
    ...(one && !one.patch && one.kind !== 'range' ? [{ label: one.kind === 'text' ? 'Edit text…' : one.text ? 'Edit label…' : 'Add a label…', disabled: !free.length, onClick: () => act.editText(one.id) }] : []),
    { label: 'Clone', hint: 'Ctrl + drag', sep: true, onClick: () => act.clone(real) },
    { label: 'Copy', hint: 'Ctrl+C', onClick: () => act.copy(real) },
    { label: 'Order', sep: true, sub: [{ label: 'Bring to front', onClick: () => ds.stack(real, 'front') }, { label: 'Send to back', onClick: () => ds.stack(real, 'back') }] },
    { label: 'Show on timeframes', sub: [show('All timeframes', null), show(`${tf} and higher`, ALL_TFS.slice(at)), show(`${tf} and lower`, ALL_TFS.slice(0, at + 1)), show(`Only ${tf}`, [o.tf])] },
    { label: allLocked ? 'Unlock' : 'Lock', onClick: () => ds.updateMany(real, () => ({ locked: !allLocked })) },
    { label: 'Hide', onClick: () => { ds.updateMany(real, () => ({ hidden: true })); o.onRemoved(real); o.onNote(`${one ? drawingTitle(one) : `${n} drawings`} hidden.`, { label: 'Show again', run: () => ds.updateMany(real, () => ({ hidden: false })) }); } },
    { label: 'Object tree…', onClick: o.onObjects },
    { label: n > 1 ? `Delete ${free.length}` : 'Delete', hint: 'Del', sep: true, danger: true, disabled: !free.length, onClick: () => { ds.remove(free); o.onRemoved(free); } }
  ];
}
