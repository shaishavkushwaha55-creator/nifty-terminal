// Multiplayer (0.21.0): the mini dashboard under the top bar: the competition, the Top 3 and how many players.
import type { MultiFeed } from '../core/mp/MultiFeed';
import { inr } from './format';

/** onNew: the owner can start a competition of the new kind (0.30.0); until 0.33.0 nothing in the older one said that it exists. go: one is running, and this is the way to it (0.47.1). */
export function MpBoardStrip({ feed, onNew, go }: { feed: MultiFeed; onNew?: () => void; go?: { name: string; run: () => void } }) {
  const b = feed.board, mp = feed.mp, err = feed.status === 'error';
  return (
    <div className="mp-strip" role="region" aria-label="Multiplayer board">
      <span className="mp-tag">OLDER MARKET</span>
      <b className="mp-name">{mp.name || 'Competition'}</b>
      {go ? <><span className="mp-rules">Open Mon to Fri, 09:15 to 15:30 only.</span><button className="btn small primary mp-new" onClick={go.run} title="The competition with the live market: open at any hour, with the volume of the real market.">Go to {go.name}</button></> : <span className="muted mp-rules">{inr(mp.capital)} each · ranked by equity after charges</span>}
      <span className="mp-top" aria-label="Top 3">
        {b && b.top.length
          ? b.top.slice(0, 3).map((t, i) => <span key={i} className="mp-rank"><b className={'medal m' + (i + 1)}>{i + 1}</b>{t.name} <span className="mono">{inr(t.equity)}</span></span>)
          : <span className="muted">No trades yet</span>}
      </span>
      {b?.me && <span className="mp-me">You <b className="mono">#{b.me.rank}</b> <span className="mono">{inr(b.me.equity)}</span></span>}
      <span className="mp-players"><b className="mono">{b ? b.players : '–'}</b> <span className="muted">{b?.players === 1 ? 'player' : 'players'}</span></span>
      {err && <span className="err mp-err">Reconnecting…</span>}
      {onNew && <button className="btn small mp-new" onClick={onNew} title="This one is of the older kind: it follows the real clock, Mon–Fri 09:15–15:30. The new kind starts and ends whenever you like.">New competition…</button>}
    </div>
  );
}
