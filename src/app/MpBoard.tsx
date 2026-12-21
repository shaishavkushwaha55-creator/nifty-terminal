// Multiplayer (0.21.0): the mini dashboard under the top bar: the competition, the Top 3 and how many players.
import type { MultiFeed } from '../core/mp/MultiFeed';
import { inr } from './format';

export function MpBoardStrip({ feed }: { feed: MultiFeed }) {
  const b = feed.board, mp = feed.mp, err = feed.status === 'error';
  return (
    <div className="mp-strip" role="region" aria-label="Multiplayer board">
      <span className="mp-tag">MULTIPLAYER</span>
      <b className="mp-name">{mp.name || 'Competition'}</b>
      <span className="muted mp-rules">{inr(mp.capital)} each · same market for all</span>
      <span className="mp-top" aria-label="Top 3">
        {b && b.top.length
          ? b.top.slice(0, 3).map((t, i) => <span key={i} className="mp-rank"><b className={'medal m' + (i + 1)}>{i + 1}</b>{t.name} <span className="mono">{inr(t.equity)}</span></span>)
          : <span className="muted">Top 3 starts with trading (next update)</span>}
      </span>
      <span className="mp-players"><b className="mono">{b ? b.players : '–'}</b> <span className="muted">players</span></span>
      {err && <span className="err mp-err">Reconnecting…</span>}
    </div>
  );
}
