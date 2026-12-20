import { f2, inr, pct } from './format';

interface Props {
  spot: number; change: number; paperBalance: number; saveText: string; saveOk: boolean;
  onSettings: () => void;
}

const WORKSPACES: { name: string; soon?: string }[] = [
  { name: 'Trade' }, { name: 'Journal', soon: 'Release 4' }, { name: 'Sim Lab', soon: 'Release 3' }, { name: 'Data', soon: 'Release 2' }
];

export function TopBar({ spot, change, paperBalance, saveText, saveOk, onSettings }: Props) {
  return (
    <header className="topbar">
      <div className="ribbon sim" />
      <div className="row">
        <div className="brand" title="MAARG: Khoji ko maarg mil jayega. (The seeker will find the path.)"><span className="logo" aria-hidden="true">M</span><span className="brand-name">MAARG</span><span className="brand-tag">Khoji ko maarg mil jayega.</span></div>
        <nav aria-label="Workspaces" className="tabs">
          {WORKSPACES.map(w => (
            <button key={w.name} className={w.soon ? '' : 'on'} disabled={!!w.soon} title={w.soon ? 'Coming in ' + w.soon : undefined}>{w.name}</button>
          ))}
        </nav>
        <div className="tick mono" aria-live="off">
          <span className="muted">NIFTY SIM</span> {f2(spot)} <span className={change >= 0 ? 'up' : 'down'}>{pct(change)}</span>
        </div>
        <div className="mode" role="group" aria-label="Market mode">
          <button disabled title="Live trading arrives with the Zerodha Kite integration">REAL</button>
          <button className="on" aria-pressed="true">SIM</button>
        </div>
        <span className="chip" title="Paper trading balance (simulated money)"><span className="muted">Paper</span> <b className="mono">{inr(paperBalance)}</b></span>
        <span className={'chip small ' + (saveOk ? '' : 'warn')} title="Where your data is saved">
          <span className={'dot ' + (saveOk ? 'ok' : 'bad')} aria-hidden="true" />{saveText}
        </span>
        <button className="icon-btn" onClick={onSettings} aria-label="Settings" title="Settings">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
        </button>
      </div>
    </header>
  );
}
