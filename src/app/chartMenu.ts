// The right-click menu of a drawing (0.29.0), in the order TradingView has it, in this terminal's words.
import { canAlert } from '../core/lineAlerts';
import { CLASS_SPAN, tfClass, tfName } from '../chart/timeframes';
import { ALL_TFS, drawingTitle, isLocked, type DrawingSet } from '../chart/drawings';
import type { TF } from '../chart/Chart';
import type { MenuItem } from './ContextMenu';
import type { SettingsTab } from './DrawingSettings';

/** What the chart panel can do with drawings; also used by the keys and the selection bar. */
export interface DrawingActions {
  clone(ids: string[]): void; copy(ids: string[]): void; paste(): void; canPaste(): boolean;
  settings(id: string, tab: SettingsTab): void; editText(id: string): void;
  /** every drawing that is not locked, with an undo (0.31.0) */
  removeAll(): void;
  /** a Long or Short plan whose entry is this price, starting now (0.32.0) */
  planAt(kind: 'long' | 'short', price: number): void;
  /** the vertical cursor line stands at a time, on every chart */
  lockCursor(g: number | null): void; locked(): boolean;
}
export function drawingMenu(ds: DrawingSet, ids: string[], act: DrawingActions, o: { tf: TF; /** lines ring only on the live market, not in a replay */ alerts: boolean; onObjects: () => void; onRemoved: (ids: string[]) => void; onNote: (text: string, act?: { label: string; run: () => void }) => void }): MenuItem[] {
  const items = ids.map(id => ds.items[id]).filter(Boolean); if (!items.length) return [];
  const one = items.length === 1 ? items[0] : null, real = items.map(d => d.id), free = items.filter(d => !isLocked(d, ds.folders)).map(d => d.id);
  const allLocked = items.every(d => d.locked), n = items.length, cls = tfClass(o.tf), tf = tfName(cls), at = ALL_TFS.indexOf(cls);
  const same = (a: TF[] | null, b: TF[] | null) => JSON.stringify(a) === JSON.stringify(b);
  const show = (label: string, tfs: TF[] | null): MenuItem => ({ label, checked: items.every(d => same(d.tfs, tfs)), onClick: () => ds.updateMany(real, () => ({ tfs: tfs ? [...tfs] : null })) });
  return [
    { label: one ? drawingTitle(one) : `${n} drawings`, head: true },
    ...(one && !one.patch ? [{ label: 'Settings…', hint: 'Double-click', onClick: () => act.settings(one.id, 'style') }] : []),
    ...(one && !one.patch && !['range', 'prange', 'drange', 'icon', 'plabel'].includes(one.kind) ? [{ label: ['text', 'note', 'callout'].includes(one.kind) ? 'Edit text…' : one.text ? 'Edit label…' : 'Add a label…', disabled: !free.length, onClick: () => act.editText(one.id) }] : []),
    ...(o.alerts && items.every(d => canAlert(d.kind)) ? [{ label: 'Alert when NIFTY touches it', checked: items.every(d => d.alert), onClick: () => { const on = !items.every(d => d.alert); ds.updateMany(real, () => ({ alert: on || undefined })); } }] : []),
    { label: 'Clone', hint: 'Ctrl + drag', sep: true, onClick: () => act.clone(real) },
    { label: 'Copy', hint: 'Ctrl+C', onClick: () => act.copy(real) },
    { label: 'Order', sep: true, sub: [{ label: 'Bring to front', onClick: () => ds.stack(real, 'front') }, { label: 'Send to back', onClick: () => ds.stack(real, 'back') }] },
    { label: 'Show on timeframes', sub: [show('All timeframes', null), show(`${tf} and higher`, ALL_TFS.slice(at)), show(`${tf} and lower`, ALL_TFS.slice(0, at + 1)), show(o.tf !== cls ? `Only ${CLASS_SPAN[String(cls)]}` : `Only ${tf}`, [cls])] },
    { label: allLocked ? 'Unlock' : 'Lock', onClick: () => ds.updateMany(real, () => ({ locked: !allLocked })) },
    { label: 'Hide', onClick: () => { ds.updateMany(real, () => ({ hidden: true })); o.onRemoved(real); o.onNote(`${one ? drawingTitle(one) : `${n} drawings`} hidden.`, { label: 'Show again', run: () => ds.updateMany(real, () => ({ hidden: false })) }); } },
    { label: 'Object tree…', onClick: o.onObjects },
    { label: n > 1 ? `Delete ${free.length}` : 'Delete', hint: 'Del', sep: true, danger: true, disabled: !free.length, onClick: () => { ds.remove(free); o.onRemoved(free); } }
  ];
}
