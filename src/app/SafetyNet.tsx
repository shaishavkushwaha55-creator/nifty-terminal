// When a part of the screen fails, React takes the whole page away and leaves it black. This shows what happened instead, with a way back (0.38.0).
// Nothing is lost: every change is on the device within half a second, and goes to Google Drive after the reload.
import { Component, type ErrorInfo, type ReactNode } from 'react';

export class SafetyNet extends Component<{ children: ReactNode }, { err: Error | null; where: string; copied: boolean }> {
  state = { err: null as Error | null, where: '', copied: false };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(_: Error, info: ErrorInfo) { this.setState({ where: (info.componentStack ?? '').trim().split('\n').slice(0, 6).join('\n') }); }
  render() {
    const { err, where, copied } = this.state; if (!err) return this.props.children;
    const text = `MAARG stopped: ${err.message}\n${(err.stack ?? '').split('\n').slice(0, 6).join('\n')}\n${where}`;
    return (
      <div className="overlay" role="alertdialog" aria-label="The terminal stopped"><div className="dialog small-dialog net"><div className="dialog-head"><h2>The terminal stopped</h2></div>
        <div className="tab-body"><p>A part of the screen failed. Your trades, drawings and settings are saved. Reload to go on where you were.</p>
          <div className="row-btns"><button className="btn primary" autoFocus onClick={() => location.reload()}>Reload</button><button className="btn" onClick={() => { void navigator.clipboard?.writeText(text).then(() => this.setState({ copied: true })).catch(() => {}); }}>{copied ? 'Copied' : 'Copy the details'}</button></div>
          <pre className="muted small">{err.message}</pre></div></div></div>);
  }
}
