// Every key and mouse action of the chart in one window (0.29.0): from the chart's right-click menu, Settings, or the ? key.
// 0.32.0: the keys can be changed: press Change, then the new keys.
import { useEffect, useState } from 'react';
import { ACTIONS, ACTION_GROUPS, comboOf, keyOf, refused, setKey } from './keys';
import { useDialog } from './inputs';

type Row = [string, ...string[]];
const DRAW: Row[] = [
  ['Select a drawing', 'Click it'], ['Move it', 'Drag its line, or its inside once it is selected'], ['Resize a zone, patch, Fib, Gann Box or range', 'Drag any side, line or corner'],
  ['Copy it', 'Ctrl + drag'], ['Move only sideways, or only up and down', 'Drag, then hold Shift'], ['Level, upright or 45° line; square zone', 'Hold Shift while drawing'],
  ['Flip the magnet for a moment', 'Hold Ctrl while drawing'], ['Select several', 'Ctrl + click, or Ctrl + drag over an area'], ['Settings of a drawing', 'Double-click'], ['Its menu', 'Right-click'],
  ['Move by one candle, or about one pixel', '←', '→', '↑', '↓'], ['Delete', 'Del'], ['Cancel, put the tool down, deselect', 'Esc'],
  ['Copy, paste', 'Ctrl+C', 'Ctrl+V'], ['Undo, redo', 'Ctrl+Z', 'Ctrl+Y'], ['Path or polyline: end it', 'Double-click', 'Enter'], ['Measure', 'Shift + click, then click']
];
const CHART: Row[] = [
  ['Scroll', 'Drag', '←', '→'], ['Scroll half a screen', 'Ctrl+←', 'Ctrl+→'], ['Scroll with the wheel', 'Shift + wheel'], ['Zoom', 'Wheel', 'Ctrl+↑', 'Ctrl+↓'], ['Zoom at the pointer', 'Ctrl + wheel'],
  ['Stretch the price or time axis', 'Drag the axis'], ['Automatic price scale again', 'Double-click the price axis'], ['Order, line or alert at a price', 'Click ⊕ at the price axis'], ['Height of a pane (RSI, MACD…)', 'Drag its upper border'], ['Settings of an indicator', 'Double-click its line, or click its name'],
  ['Change the timeframe', 'Type 5, 15, 1H, 4H, D… then Enter']
];
const REPLAY: Row[] = [['Play or pause', 'Shift+↓'], ['Next candle', 'Shift+→'], ['Back one candle', 'Shift+←'], ['Crop: choose an earlier candle, as often as you like', 'Shift+↑']];
const TOUCH: Row[] = [['Select a drawing', 'Tap it, then drag its sides, corners or inside'], ['Scroll, zoom', 'One finger, two fingers'], ['Crosshair', 'Tap a candle, or press and hold, then move'], ['Menu', 'Press and hold, then let go']];

export function Shortcuts({ onClose, touch, keys, onKeys }: { onClose: () => void; touch: boolean; keys?: Record<string, string>; onKeys: (k: Record<string, string> | undefined) => void }) {
  const [wait, setWait] = useState<string | null>(null), [say, setSay] = useState<string | null>(null), [all, setAll] = useState(false), [tab, setTab] = useState<'mine' | 'fixed'>(touch ? 'fixed' : 'mine');
  const ref = useDialog(() => { if (wait) setWait(null); else onClose(); });
  useEffect(() => {                                                          // the next keys belong to the action
    if (!wait) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return; const c = comboOf(e); if (!c) return; e.preventDefault(); e.stopPropagation();
      const no = refused(c); if (no) { setSay(no); return; }
      const had = ACTIONS.find(a => a.id !== wait && keyOf(a.id, keys) === c); onKeys(setKey(keys, wait, c)); setWait(null); setSay(had ? `${c} was the key of “${had.name}”, which has no key now.` : null);
    };
    window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true);
  }, [wait, keys, onKeys]);
  const block = (title: string, rows: Row[]) => (
    <section><h3>{title}</h3><dl className="keys">{rows.map(([what, ...ks]) => (<div key={what}><dt>{what}</dt><dd>{ks.map(k => <kbd key={k} className={k.length > 16 ? 'long' : ''}>{k}</kbd>)}</dd></div>))}</dl></section>);
  const mine = (g: string) => { const l = ACTIONS.filter(a => a.group === g && (all || g !== 'Drawing tools' || a.key || keyOf(a.id, keys))); return (
    <section key={g}><h3>{g}</h3><ul className="keys-mine">{l.map(a => { const k = keyOf(a.id, keys), own = keys?.[a.id] != null; return (
      <li key={a.id} className={wait === a.id ? 'wait' : ''}><span>{a.name}</span>
        <button className={'km-key' + (own ? ' own' : '')} aria-label={`${a.name}: ${wait === a.id ? 'press the new keys' : k || 'no key'}. Change`} title="Click, then press the new keys" onClick={() => { setSay(null); setWait(wait === a.id ? null : a.id); }}>{wait === a.id ? 'Press keys…' : k ? <kbd>{k}</kbd> : <small>set a key</small>}</button>
        {k ? <button className="km-x" title="No key" aria-label={`${a.name}: no key`} onClick={() => { setWait(null); onKeys(setKey(keys, a.id, '')); }}>×</button> : <i />}</li>); })}</ul>
      {g === 'Drawing tools' && <button className="btn" onClick={() => setAll(!all)}>{all ? 'Only tools with a key' : 'All drawing tools…'}</button>}</section>); };
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog keys-dialog" role="dialog" aria-modal="true" aria-label="Keyboard and mouse" tabIndex={-1} ref={ref}>
        <div className="dialog-head"><h2>Keyboard and mouse</h2><button className="icon-btn" aria-label="Close" onClick={onClose}>×</button></div>
        <div className="is-tabs" role="tablist" aria-label="Keys"><button role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>Your keys</button><button role="tab" aria-selected={tab === 'fixed'} className={tab === 'fixed' ? 'on' : ''} onClick={() => { setTab('fixed'); setWait(null); }}>Mouse and fixed keys</button></div>
        {tab === 'mine' ? <>
          {say && <p className="note warn-note" role="status">{say}</p>}
          <div className="keys-cols">{ACTION_GROUPS.map(mine)}</div>
          <div className="row-gap"><button className="btn" disabled={!keys || !Object.keys(keys).length} onClick={() => { setWait(null); setSay(null); onKeys(undefined); }}>All keys as they came</button><p className="muted small">Click a key, then press the new one. The order keys only fill the ticket; nothing is sent without your click.</p></div>
        </> : <>
          <div className="keys-cols">
            {touch && block('On a phone or tablet', TOUCH)}
            {block('Drawings', DRAW)}
            {block('Chart', CHART)}
            {block('Bar Replay', REPLAY)}
          </div>
          <p className="muted small">As in TradingView, with one thing more: a zone or patch can be resized by its whole side, not only by its corners. On a Mac, ⌘ works like Ctrl and ⌥ like Alt.</p>
        </>}
      </div>
    </div>
  );
}

/** "Go to date" (Alt+G): the chart scrolls to that day and time. */
export function GoToDate({ first, last, start, open, onGo, onClose }: { first: string; last: string; start: string; /** when a session opens, in the player's time zone */ open: string; onGo: (date: string, time: string) => void; onClose: () => void }) {
  const ref = useDialog<HTMLFormElement>(onClose);
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="dialog small-dialog" role="dialog" aria-modal="true" aria-label="Go to date" ref={ref} tabIndex={-1}
        onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onGo(String(f.get('date')), String(f.get('time') || open)); onClose(); }}>
        <h2>Go to date</h2>
        <div className="row-gap"><label className="field">Date<input name="date" type="date" required min={first} max={last} defaultValue={start} /></label>
          <label className="field">Time<input name="time" type="time" defaultValue={open} /></label></div>
        <p className="note tight">A weekend or holiday goes to the next trading day.</p>
        <div className="row-gap"><button className="btn primary" type="submit">Go</button><button className="btn" type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </div>
  );
}
