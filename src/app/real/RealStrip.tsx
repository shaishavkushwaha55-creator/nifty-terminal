// The line above the real chart (0.57.0): that it is real, where the prices come from and how old they are, and what the exchange does now.
import { BROKERS } from '../../core/broker/brokers';
import { ASK_MS, type RealHub } from '../../core/real/RealHub';
import type { RealSource } from '../../core/real/RealSource';
import { instrument } from '../../core/instruments';
import { clockText } from '../../core/time';
import { useDialog } from '../inputs';
import { Brokers, slowText } from './Brokers';

/** "Open until 15:30", "Index closed; futures and options until 15:45", "Opens Mon 28 Dec 09:15". */
export function hoursNow(src: RealSource): string {
  const p = src.phase(), mk = src.rk, d = mk.LIVE0, end = (m: number) => clockText(mk.openAt(d) + m * 60_000); return p === 'open' ? `Open until ${end(375)}` : p === 'late' ? `Index closed. Futures and options until ${end(mk.DAY)}` : `Closed. Opens ${src.session().nextOpen}`;
}
export function RealStrip({ hub, src, favs, onOpen, onBack, back, onBroker, replay }: { hub: RealHub; src: RealSource; favs: string[]; onOpen: (id: string) => void; onBack: () => void; back: string; /** opens the window about his broker */ onBroker: () => void; /** Bar Replay stands there (0.57.0) */ replay?: { when: string } | null }) {
  const on = src.awake, name = hub.who ? BROKERS[hub.who].name : '', lag = hub.lag, old = on && src.phase() === 'open' && lag != null && lag > 4_000, down = hub.phase !== 'on';      // the exchange's time comes in whole seconds: up to a few of them say nothing
  return (<div className="mp-strip real" role="region" aria-label="Real market">
    <span className="mp-tag">REAL</span><b>NIFTY 50</b>
    {replay ? <span className="mp-me rp"><i className="dot" aria-hidden="true" /> Bar Replay</span> : down ? <span className="err mp-err">{hub.phase === 'login' ? `${name || 'The broker'} wants a new login` : hub.text || 'Connecting…'}</span> : <span className="mp-me" title={hub.slow ? slowText(hub) : hub.line ? 'The live line to the broker is up' : 'The live line to the broker is opening'}><i className={'dot' + (on ? (old || !hub.line ? ' wait' : ' ok') : ' off')} aria-hidden="true" /> {on && !hub.slow ? `Live from ${name}` : `From ${name}`}{on && hub.slow && <span className="warn"> every {ASK_MS / 1000} s</span>}{old && <span className="warn"> {lag! < 90_000 ? `${Math.round(lag! / 1000)} s` : `${Math.round(lag! / 60_000)} min`} old</span>}</span>}
    <span className="muted">{replay ? replay.when : hoursNow(src)}</span><span className="spacer" />
    {favs.length > 0 && <span className="rh-favs" role="group" aria-label="Your real charts">{favs.slice(0, 6).map(f => <button key={f} type="button" className="chip-btn" onClick={() => onOpen(f)}>{instrument(f)?.name ?? f.split(':').pop()}</button>)}</span>}
    <button type="button" className={'btn small' + (down ? ' primary' : '')} aria-haspopup="dialog" onClick={onBroker}>Broker</button><button type="button" className="btn small" onClick={onBack}>Back to {back}</button></div>);
}
export function BrokerDialog({ hub, onNote, onClose }: { hub: RealHub; onNote: (t: string) => void; onClose: () => void }) {
  const dlg = useDialog(onClose);
  return (<div className="overlay" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}><div className="dialog bk-dlg" role="dialog" aria-modal="true" aria-label="Broker" tabIndex={-1} ref={dlg}><div className="dialog-head"><h2>Broker</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close">×</button></div><div className="bk-body"><p>MAARG reads from here and sends nothing there: no order, no change, no cancel.</p>{(hub.phase === 'stop' || hub.phase === 'login') && hub.text && <p className="note err" role="alert">{hub.text}</p>}{(hub.phase === 'ask' || hub.phase === 'off') && !hub.brokers.length ? <p className="note" role="status">Asking your live server which broker is connected…</p> : <Brokers hub={hub} onNote={onNote} />}</div></div></div>);
}
