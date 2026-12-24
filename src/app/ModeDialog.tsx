// Markets window (0.26.1): REAL, SIM and MULTIPLAYER are always listed with their status and, when one is not on yet, what
// to do. Before, the MULTI switch was hidden until a competition ran, so nobody could tell that the mode exists.
import { useEffect, useState } from 'react';
import { gatewayLink } from '../core/storage/Gateway';
import type { Hello } from '../core/arena/ArenaFeed';
import { useDialog } from './inputs';
import { MarketList, stateWord } from './MarketMenu';
import { FindButton } from './Search';
import { MARKETS, type MarketId } from '../core/markets';

export type MultiStatus =
  | { k: 'site' }                                            // not the website version (no gatekeeper here)
  | { k: 'gate'; organizer: boolean; version: number;
      /** The competitions with a live market that run (gatekeeper 4; several since 0.47.0), whether this person can open one, and the one on this screen. */
      cups: Hello[]; mayOpen: (h: Hello) => boolean; at: string | null;
      /** The name of a running competition of the older kind (real clock, prices made in advance). */
      older: string | null; here: 'arena' | 'older' | null };

interface Props {
  mode: 'sim' | 'multi'; multi: MultiStatus;
  onMode: (m: 'sim' | 'multi', older?: boolean) => void;
  /** The market SIM shows, its moment now, and opening another one (0.43.0). */
  market?: { now: MarketId; at: number; pick: (m: MarketId) => void };
  /** Opens the market of a competition, or the window to join it. */
  onCup: (h: Hello) => void;
  /** Opens the competition's window (join, role, past ones). */
  onComp: () => void;
  /** Opens Master Control on its Competition tab (the organizer only). */
  onMaster: () => void;
  onClose: () => void;
  /** The search, and the real charts (0.53.0). */ onSearch: () => void; onReal: () => void; /** a real chart is on the screen */ real: boolean; /** BACKTEST (0.59.0): it is on the screen, what there is, and the way there */ past: { here: boolean; text: string; open: () => void };
  /** Real NIFTY through a broker (0.57.0): what it says now, and the window about the broker (the owner only). */ nifty: { state: string; on: boolean; open: () => void; broker?: () => void };
}

/** The new gatekeeper file, served next to the website, for the "Copy" button. */
const CODE_FILE = 'Code.gs.txt';     // .txt: a browser shows it instead of downloading it
const looksRight = (t: string) => t.length > 50_000 && t.includes('MAARG_MP') && t.includes('function doPost');

export function ModeDialog({ mode, multi, onMode, market, onCup, onComp, onMaster, onClose, onSearch, onReal, real: real0, nifty, past }: Props) {
  const real = real0 || past.here;      // neither SIM nor a competition is on the screen
  const dlg = useDialog(onClose);
  const [code, setCode] = useState<string | null>(null);      // read when the window opens, so the click can copy at once
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('');
  const g = multi.k === 'gate' ? { ...multi, at: real ? null : multi.at } : null, first = g?.cups.find(x => stateWord(x) === 'LIVE') ?? g?.cups[0] ?? null, h = first, old = !!g && g.version < 4 && g.organizer;      // the gatekeeper needs its new file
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
          <FindButton wide onClick={() => { onClose(); onSearch(); }} />
          <section className={'mode-card' + (mode === 'sim' ? ' on' : '')} aria-label="Sim market">
            <div className="mode-head"><b>SIM</b><span className="pill open">{mode === 'sim' && !real ? 'You are here' : 'Ready'}</span></div>
            <p>Your own simulated market. You control the clock: play, pause, speed.</p>
            {mode === 'sim' && market && <div className="mk-list" role="radiogroup" aria-label="Market in SIM"><MarketList now={market.now} at={market.at} role="radio" onPick={m => { onClose(); if (m !== market.now || real) market.pick(m); }} /></div>}
            <p className="muted small"><b>Replay:</b> any candle of its five years, with a practice account of its own.</p>
            {mode !== 'sim' && <button className="btn primary" onClick={() => go('sim')}>Open SIM</button>}
          </section>
          <section className={'mode-card' + (mode === 'multi' ? ' on' : '')} aria-label="Multiplayer market">
            <div className="mode-head"><b>MULTI</b>
              <span className={'pill ' + (first && stateWord(first) === 'LIVE' || g?.older ? 'open' : 'closed')}>{mode === 'multi' && !real ? 'You are here' : first ? (g!.cups.length > 1 ? `${g!.cups.length} competitions` : stateWord(first) === 'LIVE' ? 'Live now' : stateWord(first)) : g?.older ? 'Running' : g ? 'No competition now' : 'On the website'}</span></div>
            <p>One simulated market for everybody in a competition. Players, institutions and bots trade with each other; every trade moves the price and money only changes hands.</p>
            {g && <p className="muted small"><b>Replay:</b> the competition's past candles, with a practice account. Your competition account and rank are never touched.</p>}
            {g?.cups.map(h => <div key={h.id} className="mode-comp"><span><b>{h.name}</b><br /><small className="muted">{MARKETS[h.market ?? 'nifty'].name} · {h.players} player{h.players === 1 ? '' : 's'}{h.speed > 1 ? ` · ${h.speed}x speed` : ''}{h.live ? ' · live server' : ''}{h.hours === 'real' ? ' · Real time' : h.then ? ' · Real time next' : ''}{g.cups.length > 1 ? ' · ' + stateWord(h) : ''}</small></span>{h.id === g.at ? g.cups.length > 1 && <span className="pill open">You are here</span> : <button className={'btn' + (h.id === (g.at ? null : first?.id) ? ' primary' : '')} onClick={() => onCup(h)}>{g.mayOpen(h) ? 'Open' : 'Join'}</button>}</div>)}
            {g?.older && <div className="mode-comp"><span>Older market: {g.older}<br /><small className="muted">NIFTY only, open Mon to Fri, 09:15 to 15:30, small volume</small></span>{g.here !== 'older' && <button className={'btn' + (h || g.organizer && g.version >= 4 ? '' : ' primary')} onClick={() => { onClose(); onMode('multi', true); }}>Open</button>}</div>}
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
          <section className={'mode-card' + (past.here ? ' on' : '')} aria-label="Backtest">
            <div className="mode-head"><b>BACKTEST</b><span className={'pill ' + (past.here ? 'open' : 'past')}>{past.here ? 'You are here' : 'Bar Replay'}</span></div>
            <p>Real candles of the past, from files. Go to any day, let it form again, and trade it with practice money.</p>
            <div className="mode-comp"><span><small className="muted">{past.text}</small></span>{!past.here && <button className="btn primary" onClick={() => { onClose(); past.open(); }}>Open BACKTEST</button>}</div>
          </section>
          <section className={'mode-card' + (real0 ? ' on' : '')} aria-label="Real market">
            <div className="mode-head"><b>REAL</b><span className="pill open">{real0 ? 'You are here' : 'Only to look at'}</span></div>
            <div className="mode-comp"><span><b>NIFTY 50</b><br /><small className="muted">{nifty.state}</small></span><span className="row-gap tight">{nifty.broker && <button className="btn" onClick={() => { onClose(); nifty.broker!(); }}>Broker</button>}<button className={'btn' + (nifty.on ? ' primary' : '')} onClick={() => { onClose(); nifty.open(); }}>Open</button></span></div>
            <p className="muted small">With its option chain, your drawings, patches and alerts, and your own trades from the broker. MAARG only reads there: real orders are sent at the broker. Paper trading on the exchange’s prices comes with Upstox, which allows it for your own use.</p>
            <p className="muted small"><b>Replay:</b> NIFTY’s real candles of the last year, to plan with patches.</p>
            <p>NAS100, gold, oil, forex, crypto and shares: charts by TradingView, to look at.</p>
            {!real0 && <button className="btn primary" onClick={() => { onClose(); onReal(); }}>Open real charts</button>}
          </section>
        </div>
      </div>
    </div>
  );
}
