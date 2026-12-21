// Markets window (0.26.1): REAL, SIM and MULTIPLAYER are always listed with their status and, when one is not on yet, what
// to do. Before, the MULTI switch was hidden until a competition ran, so nobody could tell that the mode exists.
import { useEffect, useState } from 'react';
import { gatewayLink } from '../core/storage/Gateway';
import { useDialog } from './inputs';

export type MultiStatus =
  | { k: 'on'; name: string }                                // a competition is running
  | { k: 'none'; organizer: boolean }                        // the gatekeeper is ready, no competition runs
  | { k: 'old' }                                             // the gatekeeper is older than version 3
  | { k: 'site' };                                           // not the website version (no gatekeeper here)

interface Props {
  mode: 'sim' | 'multi'; multi: MultiStatus;
  onMode: (m: 'sim' | 'multi') => void;
  /** Opens Master Control on its Multiplayer tab (the organizer only). */
  onMaster: () => void;
  onClose: () => void;
}

/** The new gatekeeper file, served next to the website, for the "Copy" button. */
const CODE_FILE = 'Code.gs.txt';     // .txt: a browser shows it instead of downloading it
const looksRight = (t: string) => t.length > 50_000 && t.includes('MAARG_MP') && t.includes('function doPost');

export function ModeDialog({ mode, multi, onMode, onMaster, onClose }: Props) {
  const dlg = useDialog(onClose);
  const [code, setCode] = useState<string | null>(null);      // read when the window opens, so the click can copy at once
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('');
  const old = multi.k === 'old';
  useEffect(() => {
    if (!old) return;
    let live = true;
    fetch(new URL(CODE_FILE, document.baseURI).href, { cache: 'no-cache' }).then(r => (r.ok ? r.text() : '')).then(t => { if (live && looksRight(t)) setCode(t); }).catch(() => undefined);
    return () => { live = false; };
  }, [old]);
  const copy = () => { if (!code) { setCopied('fail'); return; } navigator.clipboard.writeText(code).then(() => setCopied('ok')).catch(() => setCopied('fail')); };
  const linkId = gatewayLink().match(/\/s\/([A-Za-z0-9_-]{12})/)?.[1];     // a project can have several deployments: only this one is the website's
  const go = (m: 'sim' | 'multi') => { onClose(); if (m !== mode) onMode(m); };

  return (
    <div className="overlay" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog modes" role="dialog" aria-modal="true" aria-label="Markets" tabIndex={-1} ref={dlg}>
        <div className="dialog-head"><h2>Markets</h2><button className="icon-btn" onClick={onClose} aria-label="Close the markets window">×</button></div>
        <div className="modes-body">
          <section className={'mode-card' + (mode === 'sim' ? ' on' : '')} aria-label="Sim market">
            <div className="mode-head"><b>SIM</b><span className="pill open">{mode === 'sim' ? 'You are here' : 'Ready'}</span></div>
            <p>Your own simulated NIFTY. You control the clock: play, pause, speed.</p>
            <p className="muted small"><b>Replay:</b> any candle of its five years, with a practice account of its own.</p>
            {mode !== 'sim' && <button className="btn primary" onClick={() => go('sim')}>Open SIM</button>}
          </section>
          <section className={'mode-card' + (mode === 'multi' ? ' on' : '')} aria-label="Multiplayer market">
            <div className="mode-head"><b>MULTI</b>
              <span className={'pill ' + (multi.k === 'on' ? 'open' : 'closed')}>{mode === 'multi' ? 'You are here' : multi.k === 'on' ? 'Running' : multi.k === 'none' ? 'No competition now' : multi.k === 'old' ? 'One setup step left' : 'On the website'}</span></div>
            <p>One simulated NIFTY for you and your friends on the real Indian clock (Mon–Fri 09:15–15:30), ₹5,00,000 each, ranked by equity.</p>
            {(multi.k === 'on' || multi.k === 'none') && <p className="muted small"><b>Replay:</b> the competition's past candles, with a practice account. Your competition account and rank are never touched.</p>}
            {multi.k === 'on' && mode !== 'multi' && <button className="btn primary" onClick={() => go('multi')}>Open {multi.name || 'Multiplayer'}</button>}
            {multi.k === 'none' && (multi.organizer
              ? <><p className="muted small">Start one in Master Control → Multiplayer. Friends join with an invite code (Master Control → Invite codes).</p><button className="btn primary" onClick={onMaster}>Open Master Control</button></>
              : <p className="muted small">The organizer starts it. This switch turns on by itself within a minute.</p>)}
            {multi.k === 'site' && <p className="muted small">Multiplayer runs on the MAARG website, where you sign in with your own ID.</p>}
            {multi.k === 'old' && (<>
              <p className="muted small">Your gatekeeper in Google is still the older version. Update it once; your data stays where it is.</p>
              <ol className="mode-steps">
                <li><button className="btn small" onClick={copy} disabled={!code && copied !== 'fail'}>{copied === 'ok' ? 'Copied ✓' : 'Copy the new Code.gs'}</button>
                  {copied === 'ok' && <span className="muted small"> {code!.length.toLocaleString('en-IN')} characters copied.</span>}
                  {copied === 'fail' && <span className="muted small"> Could not copy here. <a href={CODE_FILE} target="_blank" rel="noopener noreferrer">Open the file</a>, select everything (Ctrl+A) and copy it.</span>}</li>
                <li>Open <a href="https://script.google.com/home" target="_blank" rel="noopener noreferrer">script.google.com</a> → project <b>NIFTY Terminal Gatekeeper</b> → Code.gs: select everything (Ctrl+A), paste (Ctrl+V), save (Ctrl+S).</li>
                <li><b>Deploy → Manage deployments</b> → choose the one whose URL has <span className="mono">{linkId ? linkId + '…' : 'this website\'s link'}</span> → <b>pencil → Version: New version → Deploy.</b> The link stays the same.</li>
                <li>Refresh this page. The shield button (Master Control) appears in the top bar: open <b>Multiplayer</b> and press <b>Start</b>.</li>
              </ol>
            </>)}
          </section>
          <section className="mode-card" aria-label="Real market">
            <div className="mode-head"><b>REAL</b><span className="pill closed">Not connected</span></div>
            <p>Live NIFTY and your real orders. It opens here once your Zerodha Kite Connect subscription is linked.</p>
            <p className="muted small"><b>Replay:</b> real NIFTY candles from Kite. Option prices in a replay will come from the pricing model, because Zerodha gives no price history for expired options.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
