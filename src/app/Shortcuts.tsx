// Every key and mouse action of the chart in one window (0.29.0): from the chart's right-click menu, Settings, or the ? key.
import { useDialog } from './inputs';

type Row = [string, ...string[]];
const DRAW: Row[] = [
  ['Select a drawing', 'Click it'], ['Move it', 'Drag its line, or its inside once it is selected'], ['Resize a zone, patch, Fib, Gann Box or range', 'Drag any side, line or corner'],
  ['Copy it', 'Ctrl + drag'], ['Move only sideways, or only up and down', 'Drag, then hold Shift'], ['Level, upright or 45° line; square zone', 'Hold Shift while drawing'],
  ['Flip the magnet for a moment', 'Hold Ctrl while drawing'], ['Select several', 'Ctrl + click, or Ctrl + drag over an area'], ['Settings of a drawing', 'Double-click'], ['Its menu', 'Right-click'],
  ['Move by one candle, or about one pixel', '←', '→', '↑', '↓'], ['Delete', 'Del'], ['Cancel, put the tool down, deselect', 'Esc'],
  ['Copy, paste', 'Ctrl+C', 'Ctrl+V'], ['Undo, redo', 'Ctrl+Z', 'Ctrl+Y'], ['Hide or show all drawings', 'Ctrl+Alt+H']
];
const TOOLS: Row[] = [['Trend line', 'Alt+T'], ['Horizontal line', 'Alt+H'], ['Horizontal ray', 'Alt+J'], ['Vertical line', 'Alt+V'], ['Rectangle (zone)', 'Alt+Shift+R'], ['Fib retracement', 'Alt+F'], ['Measure', 'Shift + click, then click']];
const CHART: Row[] = [
  ['Scroll', 'Drag', '←', '→'], ['Scroll half a screen', 'Ctrl+←', 'Ctrl+→'], ['Scroll with the wheel', 'Shift + wheel'], ['Zoom', 'Wheel', 'Ctrl+↑', 'Ctrl+↓'], ['Zoom at the pointer', 'Ctrl + wheel'],
  ['Stretch the price or time axis', 'Drag the axis'], ['Automatic price scale again', 'Double-click the price axis'], ['Reset the view', 'Alt+R'], ['Go to a date', 'Alt+G'], ['Save the chart as an image', 'Alt+S'],
  ['Change the timeframe', 'Type 5, 15, 1H, 4H, D… then Enter'], ['One of two charts large, and back', 'Alt+Enter'], ['Full screen', 'Shift+F'], ['This window', '?']
];
const REPLAY: Row[] = [['Play or pause', 'Shift+↓'], ['Next candle', 'Shift+→'], ['Back one candle', 'Shift+←']];
const TOUCH: Row[] = [['Select a drawing', 'Tap it, then drag its sides, corners or inside'], ['Scroll, zoom', 'One finger, two fingers'], ['Crosshair', 'Tap a candle, or press and hold, then move'], ['Menu', 'Press and hold, then let go']];

export function Shortcuts({ onClose, touch }: { onClose: () => void; touch: boolean }) {
  const ref = useDialog(onClose);
  const block = (title: string, rows: Row[]) => (
    <section><h3>{title}</h3><dl className="keys">{rows.map(([what, ...keys]) => (<div key={what}><dt>{what}</dt><dd>{keys.map(k => <kbd key={k} className={k.length > 16 ? 'long' : ''}>{k}</kbd>)}</dd></div>))}</dl></section>);
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog keys-dialog" role="dialog" aria-modal="true" aria-label="Keyboard and mouse" tabIndex={-1} ref={ref}>
        <div className="dialog-head"><h2>Keyboard and mouse</h2><button className="icon-btn" aria-label="Close" onClick={onClose}>×</button></div>
        <div className="keys-cols">
          {touch && block('On a phone or tablet', TOUCH)}
          {block('Drawings', DRAW)}
          <div>{block('Drawing tools', TOOLS)}{block('Bar Replay', REPLAY)}</div>
          {block('Chart', CHART)}
        </div>
        <p className="muted small">As in TradingView, with one thing more: a zone or patch can be resized by its whole side, not only by its corners. On a Mac, ⌘ works like Ctrl and ⌥ like Alt.</p>
      </div>
    </div>
  );
}

/** "Go to date" (Alt+G): the chart scrolls to that day and time. */
export function GoToDate({ first, last, start, onGo, onClose }: { first: string; last: string; start: string; onGo: (date: string, time: string) => void; onClose: () => void }) {
  const ref = useDialog<HTMLFormElement>(onClose);
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="dialog small-dialog" role="dialog" aria-modal="true" aria-label="Go to date" ref={ref} tabIndex={-1}
        onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); onGo(String(f.get('date')), String(f.get('time') || '09:15')); onClose(); }}>
        <h2>Go to date</h2>
        <div className="row-gap"><label className="field">Date<input name="date" type="date" required min={first} max={last} defaultValue={start} /></label>
          <label className="field">Time<input name="time" type="time" min="09:15" max="15:30" defaultValue="09:15" /></label></div>
        <p className="note tight">A weekend or holiday goes to the next trading day.</p>
        <div className="row-gap"><button className="btn primary" type="submit">Go</button><button className="btn" type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </div>
  );
}
