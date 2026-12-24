// Mini live monitor (0.14.0): the approved design "Panel: mini live monitor" (page "Real: risk aur monitor").
// Every IN patch in one small box in the chart's corner: contract and lots, where NIFTY is between SL and TP,
// live ₹, and a warning when the ₹ RR is below yours. Click a row to open that patch. Chhota/bada with one click.
import type { MonitorRow } from '../core/patch';
import { signedRupees, rupees, pts } from '../core/patch';

interface Props { rows: MonitorRow[]; open: boolean; onOpen: (open: boolean) => void; onPick: (id: string) => void; selected: string | null;
  /** the corner: away from an open patch panel */
  side: 'left' | 'right' }

export function MiniMonitor({ rows, open, onOpen, onPick, selected, side }: Props) {
  if (!rows.length) return null;
  const live = rows.filter(r => r.pnl != null), total = live.reduce((a, r) => a + (r.pnl as number), 0);
  const bare = rows.filter(r => r.noSl).length, risk = rows.filter(r => !r.pending && !r.decided && !r.noSl).reduce((a, r) => a + r.risk, 0), warns = rows.filter(r => r.warn).length;
  if (!open) return (
    <button className={'mm-pill ' + side} onClick={() => onOpen(true)} aria-label={`Open the live monitor: ${rows.length} IN, total ${signedRupees(total)}`}>
      <i className="mm-dot" />{rows.length} IN <b className={'mono ' + (total >= 0 ? 'up' : 'dn')}>{signedRupees(total)}</b>{warns > 0 && <span className="warn-t">⚠ {warns}</span>}<span aria-hidden="true">▴</span>
    </button>
  );
  return (
    <section className={'mini-monitor ' + side} aria-label="Mini live trade monitor">
      <div className="mm-head">
        <span><i className="mm-dot" /><span className="mm-live">LIVE · </span>{rows.length} IN</span>
        <span className="muted">Total <b className={'mono ' + (total >= 0 ? 'up' : 'dn')}>{signedRupees(total)}</b></span>
        <span className="muted"><span className="mm-or">Open risk</span><span className="mm-r">Risk</span> {bare < rows.length && <b className="mono" title="What you lose if every stop is hit at the end of its patch's time: the time decay until then is in it. The label on the stop's line says what it is now.">{rupees(risk)}</b>}{bare > 0 && <b className="warn-t" title="The stop of this trade is only drawn: no order limits the loss. Switch SL on, on its patch.">{bare < rows.length ? ` + ${bare} without SL` : 'no live SL'}</b>}</span>
        <button className="mm-x" onClick={() => onOpen(false)} aria-label="Make the live monitor small">▾</button>
      </div>
      {rows.map(r => {
        const status = r.decided === 'tp' ? 'TP hit' : r.decided === 'sl' ? 'SL hit' : r.decided ? 'TP+SL' : r.pending ? `${pts(r.away)} pts away` : r.nowPct == null ? '–' : `${Math.round(Math.abs(r.nowPct) * 100)}% → ${r.nowPct >= 0 ? 'TP' : 'SL'}`;
        return (
          <button key={r.id} className={'mm-row' + (selected === r.id ? ' on' : '')} onClick={() => onPick(r.id)}
            aria-label={`${r.pid}: ${r.pending ? 'entry pending' : signedRupees(r.pnl ?? 0)}${r.warn ? `, RR ${r.rr.toFixed(2)} is below yours` : ''}`}>
            <span className="mm-id">{r.pid}</span>
            <span className="mm-c"><b className={r.side === 'short' ? 'dn' : 'up'}>{r.side === 'short' ? 'S' : 'L'}</b> {r.contract} ×{r.lots}</span>
            <span className="mm-bar" aria-hidden="true"><i className="sl" style={{ width: `${(r.advPct * 50).toFixed(1)}%` }} /><i className="tp" style={{ width: `${(r.favPct * 50).toFixed(1)}%` }} />{r.nowPct != null && <s style={{ left: `${(50 + r.nowPct * 50).toFixed(1)}%` }} />}</span>
            <span className={'mm-pct ' + (r.decided === 'tp' || (r.nowPct ?? 0) > 0 ? 'up' : r.decided === 'sl' || (r.nowPct ?? 0) < 0 ? 'dn' : 'muted')}>{status}</span>
            <span className={'mono mm-pnl ' + (r.pnl == null ? 'muted' : r.pnl >= 0 ? 'up' : 'dn')}>{r.pnl == null ? 'entry pending' : signedRupees(r.pnl)}</span>
            <span className="warn-t">{r.warn ? '⚠' : ''}</span>
          </button>
        );
      })}
    </section>
  );
}
