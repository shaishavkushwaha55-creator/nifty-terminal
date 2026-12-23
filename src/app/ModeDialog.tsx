// Markets window (0.26.1): REAL, SIM and MULTIPLAYER are always listed with their status and, when one is not on yet, what
// to do. Before, the MULTI switch was hidden until a competition ran, so nobody could tell that the mode exists.
import { useEffect, useState } from 'react';
import { gatewayLink } from '../core/storage/Gateway';
import { resting, type Hello } from '../core/arena/ArenaFeed';
import { useDialog } from './inputs';
import { MarketList } from './MarketMenu';
import { MARKETS, type MarketId } from '../core/markets';

export type MultiStatus =
  | { k: 'site' }                                            // not the website version (no gatekeeper here)
  | { k: 'gate'; organizer: boolean; version: number;
      /** A competition with a live market (gatekeeper 4), and whether this person can open it. */
      hello: Hello | null; mayOpen: boolean;
      /** The name of a running competition of the older kind (real clock, prices made in advance). */
      older: string | null; here: 'arena' | 'older' | null };

interface Props {
  mode: 'sim' | 'multi'; multi: MultiStatus;
  onMode: (m: 'sim' | 'multi', older?: boolean) => void;
  /** The market SIM shows, its moment now, and opening another one (0.43.0). */
  market?: { now: MarketId; at: number; pick: (m: MarketId) => void };
  /** Opens the competition's window (join, role, past ones). */
  onComp: () => void;
  /** Opens Master Control on its Competition tab (the organizer only). */
  onMaster: () => void;
  onClose: () => void;
}

/** The new gatekeeper file, served next to the website, for the "Copy" button. */
const CODE_FILE = 'Code.gs.txt';     // .txt: a browser shows it instead of downloading it
const looksRight = (t: string) => t.length > 50_000 && t.includes('MAARG_MP') && t.includes('function doPost');

export function ModeDialog({ mode, multi, onMode, market, onComp, onMaster, onClose }: Props) {
  const dlg = useDialog(onClose);
  const [code, setCode] = useState<string | null>(null);      // read when the window opens, so the click can copy at once
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('');
  const g = multi.k === 'gate' ? multi : null, h = g?.hello && g.hello.st !== 'ended' ? g.hello : null, old = !!g && g.version < 4 && g.organizer;      // the gatekeeper needs its new file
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
            <p>Your own simulated market. You control the clock: play, pause, speed.</p>
            {mode === 'sim' && market && <div className="mk-list" role="radiogroup" aria-label="Market in SIM"><MarketList now={market.now} at={market.at} role="radio" onPick={m => { onClose(); if (m !== market.now) market.pick(m); }} /></div>}
            <p className="muted small"><b>Replay:</b> any candle of its five years, with a practice account of its own.</p>
            {mode !== 'sim' && <button className="btn primary" onClick={() => go('sim')}>Open SIM</button>}
          </section>
          <section className={'mode-card' + (mode === 'multi' ? ' on' : '')} aria-label="Multiplayer market">
            <div className="mode-head"><b>MULTI</b>
              <span className={'pill ' + (h?.st === 'live' || g?.older ? 'open' : 'closed')}>{mode === 'multi' ? 'You are here' : h ? { lobby: 'Starts soon', live: resting(h) ? 'Market closed' : 'Live now', paused: 'Market closed', ended: '' }[h.st] : g?.older ? 'Running' : g ? 'No competition now' : 'On the website'}</span></div>
            <p>One simulated market for everybody in a competition. Players, institutions and bots trade with each other; every trade moves the price and money only changes hands.</p>
            {g && <p className="muted small"><b>Replay:</b> the competition's past candles, with a practice account. Your competition account and rank are never touched.</p>}
            {h && <div className="mode-comp"><span><b>{h.name}</b><br /><small className="muted">{MARKETS[h.market ?? 'nifty'].name} · {h.players} player{h.players === 1 ? '' : 's'}{h.speed > 1 ? ` · ${h.speed}x speed` : ''}{h.hours === 'real' ? ' · real market hours' : ''}</small></span>{g!.mayOpen ? (g!.here !== 'arena' && <button className="btn primary" onClick={() => { onClose(); onMode('multi', false); }}>Open</button>) : <button className="btn primary" onClick={onComp}>{h.asked ? 'Details' : 'Join…'}</button>}</div>}
            {g?.older && <div className="mode-comp"><span><b>{g.older}</b><br /><small className="muted">older kind: real clock, Mon–Fri 09:15–15:30</small></span>{g.here !== 'older' && <button className={'btn' + (h || g.organizer && g.version >= 4 ? '' : ' primary')} onClick={() => { onClose(); onMode('multi', true); }}>Open</button>}</div>}
            {g?.older && !h && !old && g.organizer && <div className="mode-comp"><span><b>New kind of competition</b><br /><small className="muted">starts and ends whenever you like, roles with capital, one live market for all</small></span><button className="btn primary" onClick={onMaster}>Create</button></div>}
            {g && !h && !g.older && !old && (g.organizer
              ? <button className="btn primary" onClick={onMaster}>Create a competition</button>
              : <p className="muted small">When the Master starts one, a small sign appears in the top bar.</p>)}
            {g && g.version >= 4 && <button className="link-btn" onClick={onComp}>Past competitions</button>}
            {multi.k === 'site' && <p className="muted small">Competitions run on the MAARG website, where you sign in with your own ID.</p>}
            {old && (<>
              <p className="muted small"><b>One step left for competitions at any time, roles and registration:</b> your gatekeeper in Google is still the older version. Update it once; your data and a running competition stay as they are.</p>
              <ol className="mode-steps">
                <li><button className="btn small" onClick={copy} disabled={!code && copied !== 'fail'}>{copied === 'ok' ? 'Copied ✓' : 'Copy the new Code.gs'}</button>
                  {copied === 'ok' && <span className="muted small"> {code!.length.toLocaleString('en-IN')} characters copied.</span>}
                  {copied === 'fail' && <span className="muted small"> Could not copy here. <a href={CODE_FILE} target="_blank" rel="noopener noreferrer">Open the file</a>, select everything (Ctrl+A) and copy it.</span>}</li>
                <li>Open <a href="https://script.google.com/home" target="_blank" rel="noopener noreferrer">script.google.com</a> → project <b>NIFTY Terminal Gatekeeper</b> → Code.gs: select everything (Ctrl+A), paste (Ctrl+V), save (Ctrl+S).</li>
                <li><b>Deploy → Manage deployments</b> → choose the one whose URL has <span className="mono">{linkId ? linkId + '…' : 'this website\'s link'}</span> → <b>pencil → Version: New version → Deploy.</b> The link stays the same.</li>
                <li>Refresh this page, open Master Control (the shield in the top bar) → <b>Competition</b> and press <b>Create</b>.</li>
              </ol>
            </>)}
          </section>
          <section className="mode-card" aria-label="Real market">
            <div className="mode-head"><b>REAL</b><span className="pill closed">Not connected</span></div>
            <p>Live NIFTY and your real orders. It opens here once your Zerodha Kite Connect subscription is linked.</p>
            <p className="muted small"><b>Replay:</b> real NIFTY candles from Kite. Option prices in a replay will come from the pricing model, because Zerodha gives no price history for expired options.</p>
            <p className="muted small"><b>Order flow candles and heatmap:</b> from the moment Kite is connected. Kite sends the 5 best bids and asks and no list of single trades, so in REAL both will be marked as estimates.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
