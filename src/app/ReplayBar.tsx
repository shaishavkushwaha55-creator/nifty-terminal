// The Bar Replay strip under the chart (0.27.0): where to start, then play, step, speed and exit. It has its own row, so it
// never covers candles. Keys on the chart, as in TradingView: Shift+↓ play or pause, Shift+→ next candle; Shift+← back. Crop (0.61.0, Shift+↑): an earlier candle
// becomes the last one, as often as he likes, without leaving the replay. The name of the open log (0.64.0) leads to the other two.
import { useEffect, useRef, useState } from 'react';
import type { TF } from '../chart/Chart';
import { REPLAY_RATES } from '../core/data/ReplaySource';
import type { ReplayCtl } from './useReplay';
import { replayTradeId } from '../core/replayJournal';
import { logName } from '../core/replayLogs';
import { TradeMarks, type MarkBook } from './TradeMarks';
import { tfName } from '../chart/timeframes';
import { f2, inr } from './format';

const dayText = (s: string) => new Date(s + 'T00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const rateText = (r: number) => (r < 1 ? `1 per ${Math.round(1 / r)} s` : `${r} per s`);

/** "Go to": a date and time, a random candle, the first day, or a click on the chart. Opens upwards. */
function GoTo({ r, label, primary }: { r: ReplayCtl; label: string; primary?: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [date, setDate] = useState(''), [typed, setTime] = useState<string | null>(null), time = typed ?? r.range.open, within = r.range.open < r.range.close;
  const btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setAt(null); };
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k);
    return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k); };
  }, [at]);
  const run = (f: () => void) => { setAt(null); f(); };
  const ok = date >= r.range.first && date <= r.range.last && /^\d\d:\d\d$/.test(time);     // the box keeps a half-typed date; Go waits for a whole one
  return (<>
    <button ref={btn} className={'btn rp-go' + (primary ? ' primary' : '')} aria-haspopup="dialog" aria-expanded={!!at} onClick={() => {
      const b = btn.current!.getBoundingClientRect(); setDate(r.src ? r.src.rm.dayOf(r.src.rm.S.cursor) : r.range.last); setAt(at ? null : { x: Math.max(8, Math.min(window.innerWidth - 268, b.left)), y: window.innerHeight - b.top + 6 }); }}>{label} <span aria-hidden="true">▾</span></button>
    {at && (
      <div ref={box} className="rp-goto" role="dialog" aria-label="Go to" style={{ left: at.x, bottom: at.y }}>
        <form onSubmit={e => { e.preventDefault(); if (ok) run(() => r.goTo(date, time)); }}>
          <label>Date<input type="date" min={r.range.first} max={r.range.last} value={date} onChange={e => setDate(e.target.value)} /></label>
          <label>Time<input type="time" min={within ? r.range.open : undefined} max={within ? r.range.close : undefined} value={time} onChange={e => setTime(e.target.value)} /></label>
          <button className="btn primary" type="submit" disabled={!ok}>Go</button>
        </form>
        <button className="rp-item" onClick={() => run(r.random)}>Random candle <small>a surprise day, for an honest test</small></button>
        <button className="rp-item" onClick={() => run(r.firstDay)}>First day <small>{dayText(r.range.first)}</small></button>
        {r.state === 'on' && <button className="rp-item" onClick={() => run(r.pickAgain)}>Choose an earlier candle on the chart</button>}
        <p className="muted small">A holiday or weekend opens the next trading day. A later moment plays your open orders on the way.</p>
      </div>)}
  </>);
}

const SCISSORS = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="6" cy="6.5" r="3" /><circle cx="6" cy="17.5" r="3" /><path d="M8.6 8.1 20 17.5M8.6 15.9 20 6.5" /></svg>;
const I = (d: string) => <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={d} /></svg>;

/** narrow: a phone; two rows, shorter words, and the live market only when it holds a position. */
export function ReplayBar({ r, tf, live, narrow, marks }: { r: ReplayCtl; tf: TF; live: { spot: number; open: number; pnl: number } | null; narrow?: boolean; marks?: MarkBook }) {
  const s = r.src, tfText = tfName(tf);
  const done = (e: { currentTarget: HTMLElement }) => e.currentTarget.blur();     // the replay keys work again right after a choice
  if (r.state === 'pick') return (
    <div className="replay-bar pick" role="region" aria-label="Bar Replay">
      <span className="rp-tag">REPLAY</span>
      <span className="rp-hint">{s ? 'Crop: choose the last candle to keep.' : <>Choose the candle to start from.{r.log && <span className="rp-into"> {r.logs[r.log.no - 1] ? 'It replaces' : 'It becomes'} {logName(r.log.no, r.logs[r.log.no - 1])}.</span>}</>}</span>
      <GoTo r={r} label="Date or random" />
      {r.note && <span className="rp-note" role="status">{r.note.text}</span>}
      <button className="btn rp-exit" onClick={r.cancelPick}>Cancel</button>
    </div>
  );
  if (!s) return null;
  // on a phone the first row has to hold the log, the moment, scissors and Exit: without the day of the week, and what happens stands in the place of the time
  const at = s.label(), waits = !!(s as { waiting?: boolean }).waiting, moment = narrow ? at.slice(4).replace(/ · .*/, waits ? ' · loading' : '$&') : at + (waits ? ' · loading' : s.atClose ? ' · day over' : '');
  return (
    <div className="replay-bar" role="region" aria-label="Bar Replay">
      {r.log && <button className="rp-tag rp-log" onClick={r.openBox} aria-haspopup="dialog" aria-label={`${r.log.name}: the logs of this market`} title={`Replay: ${r.log.name}. Click for your logs: go on with another one, give it a name, or start new`}><span>{r.log.name}</span> <span aria-hidden="true">▾</span></button>}
      <span className="mono rp-when" role="status" aria-label="Replay time">{moment}</span>
      <span className="rp-ctl" role="group" aria-label="Replay controls">
        <button className="icon-btn" onClick={r.back} aria-label={`Back one ${s.unit === 'minute' ? 'minute' : 'candle'}`} title="Back (Shift+←); not past your last trade">{I('M7 5h2v14H7zM19 5v14L10 12z')}</button>
        <button className={'icon-btn' + (s.playing ? ' on' : ' rp-play')} onClick={r.playPause} aria-label={s.playing ? 'Pause the replay' : 'Play the replay'} title={(s.playing ? 'Pause' : 'Play') + ' (Shift+↓)'}>{s.playing ? I('M7 5h4v14H7zM13 5h4v14h-4z') : I('M7 4.5v15l12-7.5z')}</button>
        <button className="icon-btn" onClick={r.step} aria-label={`Next ${s.unit === 'minute' ? 'minute' : 'candle'}`} title="Next (Shift+→)">{I('M15 5h2v14h-2zM5 5v14l9-7z')}</button>
      </span>
      <button className="btn rp-crop" onClick={r.pickAgain} aria-label="Crop the chart at an earlier candle" title="Crop (Shift+↑): choose an earlier candle, and everything after it is hidden. As often as you like">{SCISSORS}{!narrow && ' Crop'}</button>
      <select aria-label="Replay step" title="One step shows a whole candle of the active chart, or one minute of it" value={s.unit} onChange={e => { r.setUnit(e.target.value as 'candle' | 'minute'); done(e); }}>
        <option value="candle">{narrow ? '1 candle' : `Step: 1 candle (${tfText})`}</option><option value="minute">{narrow ? '1 minute' : 'Step: 1 minute'}</option>
      </select>
      <select aria-label="Replay speed" title="Steps while playing" value={s.currentSpeed} onChange={e => { r.setRate(Number(e.target.value)); done(e); }}>
        {REPLAY_RATES.map(x => <option key={x} value={x}>{rateText(x)}</option>)}
      </select>
      <GoTo r={r} label="Go to" />
      {r.ask
        ? <span className="rp-ask" role="alertdialog" aria-label="Start a new replay?">{r.ask.text} <button className="btn small primary" onClick={() => { const f = r.ask!.run; r.clearAsk(); f(); }}>{r.ask.yes}</button> <button className="btn small" onClick={r.clearAsk}>Stay</button></span>
        : r.note && <span className={'rp-note' + (r.note.good ? ' good' : '')} role="status"><span>{r.note.text}</span>{r.note.undo && <button className="btn small" onClick={r.note.undo}>Undo</button>}{marks && r.note.trade != null && <TradeMarks compact id={replayTradeId(r.created, r.note.trade)} book={marks} />}</span>}
      {live && (!narrow || live.open > 0) && <span className="rp-live muted" title="The live market goes on behind the replay">{narrow ? 'Live' : <>Live <b className="mono">{f2(live.spot)}</b></>}{live.open > 0 && <>{narrow ? ' ' : ` · ${live.open} open `}<b className={'mono ' + (live.pnl >= 0 ? 'up' : 'down')}>{inr(live.pnl)}</b></>}</span>}
      <button className="btn rp-exit" onClick={r.close} aria-label="Exit replay" title={`${live ? 'Back to the live market' : 'Back to all candles'}. ${r.log?.no ? `This replay waits in ${r.log.name}` : 'This replay is saved'}.`}>{narrow ? 'Exit' : 'Exit replay'}</button>
    </div>
  );
}
