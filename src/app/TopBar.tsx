import { amountWords } from '../core/money';
import { f2, inr, pct } from './format';
import { FindButton } from './Search';
import type { SaveSign } from './saveSign';

interface Props {
  spot: number; change: number; /** null: this person has no account in this market (the Master who only manages) */ paperBalance: number | null; save: SaveSign; /** opens Settings › Data & Backup */ onSave: () => void;
  onSettings: () => void;
  /** The alerts bell (0.15.0). */
  bell?: React.ReactNode;
  /** The sign of a competition (0.30.0). */
  comp?: React.ReactNode;
  /** Master Control (0.20.0): shown to the organizer only. */
  control?: React.ReactNode;
  /** Market mode (0.21.0): the private simulator or the shared Multiplayer market. */
  mode?: 'sim' | 'multi'; multiOn?: boolean; onMode?: (m: 'sim' | 'multi') => void;
  /** Opens the Markets window (0.26.1): what each market is, whether it is on, and how to switch it on. */
  onModes: () => void;
  /** 0.43.0: the market's name; and in SIM the button that opens another one. */
  name?: string; market?: React.ReactNode; /** the number is the equity of a margin account */ equity?: boolean;
  /** Bar Replay (0.27.0): the price and the balance are the replay's. */
  replay?: boolean; /** real NIFTY through his broker is on the screen: the price is the exchange's (0.57.0) */ realNifty?: boolean;
  /** BACKTEST is on the screen (0.59.0): the market of a file, or null while none is open */ past?: string | null;
  workspace: Place; onWorkspace: (w: Place) => void;
  /** The search (0.53.0). */ onSearch: () => void;
}
/** real: a real chart, only to look at (0.53.0); past: candles from files, for backtests (0.59.0). The market behind them goes on, as it does behind the Journal. */
export type Place = 'trade' | 'journal' | 'real' | 'past';

// 0.16.0: only workspaces that exist (the "Sim Lab" and "Data" placeholders did nothing; Market Lab is in the side panel)
const WORKSPACES: { name: string; id?: Place; soon?: string }[] = [{ name: 'Trade', id: 'trade' }, { name: 'Journal', id: 'journal' }];

export function TopBar({ spot, change, paperBalance, save, onSave, onSettings, bell, control, comp, workspace, onWorkspace, mode = 'sim', multiOn = false, onMode, onModes, replay, name = 'NIFTY', market, equity = false, onSearch, realNifty = false, past = null }: Props) {
  const multi = mode === 'multi', real = workspace === 'real', test = workspace === 'past', away = real || test, all = 'Markets: REAL, SIM, MULTI and BACKTEST';
  return (
    <header className={'topbar' + (away ? ' real' : '')}>
      <div className={'ribbon ' + (real ? 'real' : test ? 'past' : replay ? 'rp' : multi ? 'multi' : 'sim')} />
      <div className="row">
        <div className="brand" title="MAARG: Khoji ko maarg mil jayega. (The seeker will find the path.)"><span className="logo" aria-hidden="true">M</span><span className="brand-name">MAARG</span><span className="brand-tag">Khoji ko maarg mil jayega.</span></div>
        <nav aria-label="Workspaces" className="tabs">
          {WORKSPACES.map(w => (
            <button key={w.name} className={w.id && w.id === workspace ? 'on' : ''} disabled={!!w.soon} aria-pressed={w.id ? w.id === workspace : undefined}
              title={w.soon ? 'Coming in ' + w.soon : undefined} onClick={() => w.id && onWorkspace(w.id)}>{w.name}</button>
          ))}
        </nav>
        <FindButton onClick={onSearch} />
        {comp}
        {!away && market}
        {test ? <button type="button" className="tick real" onClick={onModes} title={all}><span className="tick-mode real past">{past ? `${past} ${replay ? 'REPLAY' : 'BACKTEST'} ▾` : 'BACKTEST ▾'}</span>{past && <span className="tick-line mono"><span className="muted tick-name">{past}{replay ? ' REPLAY' : ''}</span> {f2(spot)} <span className={change >= 0 ? 'up' : 'down'}>{pct(change)}</span></span>}</button> : real ? <button type="button" className="tick real" onClick={onModes} title={all}><span className="tick-mode real">{realNifty ? `NIFTY 50 ${replay ? 'REPLAY' : 'REAL'} ▾` : 'REAL ▾'}</span>{realNifty && <span className="tick-line mono"><span className="muted tick-name">NIFTY 50{replay ? ' REPLAY' : ''}</span> {f2(spot)} <span className={change >= 0 ? 'up' : 'down'}>{pct(change)}</span></span>}</button> : <button type="button" className={'tick mono' + (market ? ' with' : '')} aria-live="off" onClick={onModes} title={all}>
          <span className={'tick-mode' + (replay ? ' rp' : multi ? ' multi' : '')}>{name} {replay ? 'REPLAY' : multi ? 'MULTI' : 'SIM'} ▾</span>
          <span className="tick-line">{!market && <span className="muted tick-name">{name} {replay ? 'REPLAY' : multi ? 'MULTI' : 'SIM'}</span>} {f2(spot)} <span className={change >= 0 ? 'up' : 'down'}>{pct(change)}</span></span>
        </button>}
        <div className="mode" role="group" aria-label="Market mode">
          <button className={real ? 'on real' : ''} aria-pressed={real} onClick={() => onWorkspace('real')} title="Real charts, to look at: NAS100, gold, forex, crypto, shares">REAL</button>
          <button className={multi || away ? '' : 'on'} aria-pressed={!multi && !away} onClick={() => (away && !multi ? onWorkspace('trade') : onMode?.('sim'))} title="Your own simulated market">SIM</button>
          <button className={multi && !away ? 'on multi' : multiOn || multi ? '' : 'off'} aria-pressed={multi && !away} onClick={() => (away && multi ? onWorkspace('trade') : multiOn && !multi ? onMode?.('multi') : onModes())}
            title={multi ? 'You are here. Click: all markets and competitions' : multiOn ? 'The shared Multiplayer market: the same simulated market for every player' : 'No Multiplayer market is open for you yet. Click for details.'}>MULTI</button>
          <button className={test ? 'on past' : ''} aria-pressed={test} onClick={() => onWorkspace('past')} aria-label="BACKTEST" title="BACKTEST: real candles of the past, from files, with practice money"><span className="m-long">BACK</span>TEST</button>
        </div>
        {paperBalance != null && (!real || realNifty) && (!test || !!past) && <span className="chip paper" title={real ? 'Your paper account on real prices: free for new trades' : equity ? 'Equity: your balance and the open position at the price now (simulated money)' : replay ? 'Practice account of this replay: free for new trades' : 'Paper trading balance (simulated money): free for new trades'}><span className="muted">{replay ? 'Replay' : 'Paper'}</span> <b className="mono" title={inr(paperBalance)}>{amountWords(paperBalance, 1e7)}</b></span>}
        <button type="button" className={'chip small save ' + (save.tone === 'ok' ? '' : save.tone === 'wait' ? 'waits' : 'warn')} title={save.tip} aria-label={save.text + '. Where your data is saved'} onClick={onSave}>
          <span className={'dot ' + save.tone} aria-hidden="true" /><span className="save-text">{save.text}</span>
        </button>
        {bell}
        {control}
        <button className="icon-btn" onClick={onSettings} aria-label="Settings" title="Settings">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
        </button>
      </div>
    </header>
  );
}
