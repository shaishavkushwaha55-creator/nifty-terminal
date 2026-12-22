import { describe, expect, it } from 'vitest';
import { ACTIONS, actionOf, comboOf, keyOf, refused, setKey } from '../src/app/keys';
import { TOOLS } from '../src/chart/drawings';

const ev = (key: string, code: string, m = '') => ({ key, code, ctrlKey: m.includes('c'), altKey: m.includes('a'), shiftKey: m.includes('s'), metaKey: m.includes('m') });
describe('shortcuts', () => {
  it('one action per key, and every tool can have one', () => { const k = ACTIONS.map(a => a.key).filter(Boolean); expect(new Set(k).size).toBe(k.length); expect(new Set(ACTIONS.map(a => a.id)).size).toBe(ACTIONS.length); for (const t of TOOLS) if (t.kind !== 'icon') expect(ACTIONS.some(a => a.id === 'tool:' + t.kind && a.name === t.label)).toBe(true); for (const a of ACTIONS) if (a.key) expect(refused(a.key), a.key).toBeNull(); });
  it('TradingView’s keys', () => { expect(actionOf(comboOf(ev('t', 'KeyT', 'a')))).toBe('tool:trend'); expect(actionOf(comboOf(ev('R', 'KeyR', 'as')))).toBe('tool:rect'); expect(actionOf(comboOf(ev('F', 'KeyF', 's')))).toBe('full'); expect(actionOf(comboOf(ev('?', 'Slash', 's')))).toBe('help'); expect(actionOf(comboOf(ev('/', 'Slash')))).toBe('indicators'); expect(actionOf(comboOf(ev('h', 'KeyH', 'ca')))).toBe('hide'); expect(actionOf(comboOf(ev('Enter', 'Enter', 'a')))).toBe('solo'); });
  it('a Mac: ⌥ types another sign, ⌘ is Ctrl', () => { expect(comboOf(ev('†', 'KeyT', 'a'))).toBe('Alt+T'); expect(comboOf(ev('h', 'KeyH', 'ma'))).toBe('Ctrl+Alt+H'); expect(comboOf(ev('¡', 'Digit1', 'a'))).toBe('Alt+1'); });
  it('only a modifier is no key; digits and signs', () => { expect(comboOf(ev('Shift', 'ShiftLeft', 's'))).toBe(''); expect(comboOf(ev('!', 'Digit1', 's'))).toBe('Shift+1'); expect(comboOf(ev('5', 'Digit5'))).toBe('5'); expect(comboOf(ev('F2', 'F2'))).toBe('F2'); expect(comboOf(ev('b', 'KeyB'))).toBe('B'); });
  it('some belong to the chart or the browser', () => { for (const c of ['', 'Escape', 'Delete', 'ArrowLeft', '5', 'D', 'H', 'Ctrl+Z', 'Ctrl+V', 'F5']) expect(refused(c), c).not.toBeNull(); for (const c of ['B', 'Alt+B', 'Ctrl+Shift+B', 'F2', '/', 'Shift+1']) expect(refused(c), c).toBeNull(); });
  it('a key moves from one action to another; only differences are kept', () => {
    const a = setKey(undefined, 'magnet', 'Alt+T'); expect(a).toEqual({ magnet: 'Alt+T', 'tool:trend': '' }); expect(actionOf('Alt+T', a)).toBe('magnet'); expect(keyOf('tool:trend', a)).toBe('');
    const b = setKey(a, 'tool:trend', 'Alt+T'); expect(b).toEqual({}); expect(actionOf('Alt+T', b)).toBe('tool:trend'); expect(keyOf('magnet', b)).toBe('');
    const c = setKey(undefined, 'help', ''); expect(c).toEqual({ help: '' }); expect(actionOf('?', c)).toBeNull();
  });
});
