// Keyboard shortcuts that the user can change (0.32.0). An action has a key it came with; settings.keys holds only what was changed
// ('' = no key). Fixed keys (Esc, Del, arrows, Ctrl+Z, a typed timeframe) are not here.
import { TOOLS } from '../chart/drawings';

export interface Action { id: string; name: string; group: string; key: string }
export const ACTIONS: Action[] = [
  { id: 'search', name: 'Search: markets, options, real charts', group: 'Chart', key: 'Ctrl+K' }, { id: 'indicators', name: 'Indicators', group: 'Chart', key: '/' }, { id: 'chart', name: 'Chart settings', group: 'Chart', key: '' }, { id: 'reset', name: 'Reset the view', group: 'Chart', key: 'Alt+R' }, { id: 'goto', name: 'Go to a date', group: 'Chart', key: 'Alt+G' },
  { id: 'live', name: 'Go to the latest candle', group: 'Chart', key: '' }, { id: 'image', name: 'Save the chart as an image', group: 'Chart', key: 'Alt+S' }, { id: 'full', name: 'Full screen', group: 'Chart', key: 'Shift+F' }, { id: 'solo', name: 'One of two charts large, and back', group: 'Chart', key: 'Alt+Enter' },
  { id: 'dock', name: 'Side panel on or off', group: 'Chart', key: '' }, { id: 'replay', name: 'Bar Replay on or off', group: 'Chart', key: '' }, { id: 'help', name: 'This window', group: 'Chart', key: '?' },
  { id: 'alert', name: 'Alert at the pointer’s price', group: 'Trading', key: 'Alt+A' }, { id: 'ticket', name: 'Order ticket', group: 'Trading', key: 'Shift+T' }, { id: 'buyce', name: 'Order ticket: buy the CE at the money (NAS100: buy)', group: 'Trading', key: 'Shift+B' }, { id: 'buype', name: 'Order ticket: buy the PE at the money (NAS100: sell)', group: 'Trading', key: 'Shift+S' }, { id: 'play', name: 'Play or pause the simulator', group: 'Trading', key: '' },
  { id: 'hide', name: 'Hide or show all drawings', group: 'Drawings', key: 'Ctrl+Alt+H' }, { id: 'magnet', name: 'Magnet: off, weak, strong', group: 'Drawings', key: '' }, { id: 'stay', name: 'Stay in drawing mode', group: 'Drawings', key: '' }, { id: 'lockall', name: 'Lock all drawings', group: 'Drawings', key: '' }, { id: 'measure', name: 'Measure', group: 'Drawings', key: '' }, { id: 'removeall', name: 'Remove all drawings', group: 'Drawings', key: '' },
  ...TOOLS.filter(t => t.kind !== 'icon').map(t => ({ id: 'tool:' + t.kind, name: t.label, group: 'Drawing tools', key: t.key ?? '' }))
];
export const ACTION_GROUPS = ['Chart', 'Trading', 'Drawings', 'Drawing tools'];

type Ev = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;
/** The keys pressed, always written the same way: Ctrl, Alt, Shift, then the key. Empty while only Ctrl, Alt or Shift is down. */
export function comboOf(e: Ev): string {
  if (/^(Control|Shift|Alt|Meta|AltGraph|Dead|CapsLock|Tab)$/.test(e.key)) return '';
  const letter = /^Key([A-Z])$/.exec(e.code ?? '')?.[1] ?? (/^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : null), digit = /^Digit(\d)$/.exec(e.code ?? '')?.[1];      // with Alt a Mac types another sign
  const sign = !letter && e.key.length === 1 && !(digit && (e.altKey || e.ctrlKey || e.shiftKey)), k = letter ?? (sign ? e.key : digit ?? e.key);
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey && !sign ? 'Shift+' : ''}${k === ' ' ? 'Space' : k}`;
}
/** Why a combination cannot be used, or null. */
export function refused(c: string): string | null {
  if (!c) return 'Press a letter, a sign or a function key, with or without Ctrl, Alt and Shift.';
  if (/^(Escape|Enter|Delete|Backspace|Tab|Space)$/.test(c) || /Arrow/.test(c)) return `${c} already works on the chart in its own way.`;
  if (/^[0-9DWMH]$/.test(c)) return `${c} is for typing a timeframe (15, 1H, D, W).`;
  if (/^Ctrl\+(Z|Y|C|V|X|A|T|W|N|R|P|S|F|L)$/.test(c) || c === 'Ctrl+Shift+Z' || /^(F5|F11|F12)$/.test(c)) return `${c} belongs to the browser or to copy, paste and undo.`;
  return null;
}
export const keyOf = (id: string, own?: Record<string, string>) => own?.[id] ?? ACTIONS.find(a => a.id === id)?.key ?? '';
/** The user's changes now (set by App before anything is drawn), and the key of an action for menus and tips. */
export const own: { keys?: Record<string, string> } = {};
export const keyText = (id: string) => keyOf(id, own.keys) || undefined;
/** The action of a combination. */
export function actionOf(combo: string, own?: Record<string, string>): string | null {
  if (!combo) return null; for (const a of ACTIONS) if ((own?.[a.id] ?? a.key) === combo) return a.id; return null;
}
/** Gives an action a key; the one that had it before loses it. Only differences to the original keys are kept. */
export function setKey(own: Record<string, string> | undefined, id: string, combo: string): Record<string, string> {
  const next = { ...own }; if (combo) for (const a of ACTIONS) if (a.id !== id && (next[a.id] ?? a.key) === combo) next[a.id] = '';
  next[id] = combo; for (const a of ACTIONS) if (next[a.id] === a.key) delete next[a.id]; return next;
}
