// Forward time or Real time of a competition, for everybody in it (0.48.0): in the form for a new one, in Master Control, over the chart and in Settings. Only the Master has it.
import { useEffect, useId, useState } from 'react';
import type { ArenaFeed, TimeKind } from '../core/arena/ArenaFeed';
import type { Reply } from '../core/arena/host';
import { ALONE } from '../core/arena/rules';
import { MARKETS, type MarketDef } from '../core/markets';
import { cityOf, shownZone } from '../core/time';
import { Drop, sessionText } from './MarketMenu';

/** What it can be set to: the time itself, a minute's break between two market days, and whether it goes on without anybody. */
export interface TimeSet { hours?: 'own' | 'real'; timer?: boolean; alone?: boolean }
interface Props {
  now: TimeKind; /** absent: this server does not have it */ timer?: boolean; alone?: boolean; def: MarketDef; /** why the time cannot be changed here */ off?: string; busy: boolean;
  /** Real time, and closed: when it opens */ opens?: string; /** the form for a new competition */ fresh?: boolean; onSet: (x: TimeSet) => void;
}
export function TimeChoice({ now, timer, alone, def, off, busy, opens, fresh, onSet }: Props) {
  const name = useId(), [want, setWant] = useState<TimeSet | null>(null), own = want?.hours ? want.hours === 'own' : now === 'own', no = !!off || busy, brk = want?.timer ?? timer, on = want?.alone ?? alone;
  // what he pressed shows at once; when the answer is here, it is what the server says
  useEffect(() => { if (!busy) setWant(null); }, [busy]); const set = (x: TimeSet) => { if (busy) return; if (!fresh) setWant(x); onSet(x); };
  return (<div className="ac-time">
    <div className="ac-pick" role="radiogroup" aria-label="Time">
      <label className={(own ? 'on' : '') + (off && !own ? ' off' : '')}><input type="radio" name={name} checked={own} disabled={no && !own} onChange={() => set({ hours: 'own' })} /><span><b>Forward time</b><small className="muted">The market stays open: after the close the next day comes {brk ? 'after one minute' : 'at once'}, also at night and on holidays.</small></span></label>
      <label className={(own ? '' : 'on') + (off && own ? ' off' : '')}><input type="radio" name={name} checked={!own} disabled={no && own} onChange={() => set({ hours: 'real' })} /><span><b>Real time</b><small className="muted">Opens and closes with the real market: Mon to Fri, {sessionText(def, Date.now())} ({cityOf(shownZone())} time), closed on its holidays.</small></span></label></div>
    {off && <p className="note tight">{off}</p>}
    {now === 'then' && !own && <p className="note tight">This market day goes on to its close. Then the market waits for the next opening of the real one. Forward time takes it back.</p>}
    {now === 'real' && !own && opens && !fresh && <p className="note tight">Closed now. It opens {opens}. Forward time opens it at once.</p>}
    {now !== 'real' && brk != null && <label className="check"><input type="checkbox" checked={brk} disabled={busy} onChange={e => set({ timer: e.target.checked })} /> <span>One minute of break between two market days</span></label>}
    {now !== 'real' && on != null && <label className="check"><input type="checkbox" checked={on} disabled={busy} onChange={e => set({ alone: e.target.checked })} /> <span>Goes on while nobody is connected<small className="muted">For up to {ALONE} market days. Off: after 15 minutes without anybody it waits, and nothing is lost.</small></span></label>}
  </div>);
}
/** The same for the competition on the screen. */
export function CupTime({ feed }: { feed: ArenaFeed }) {
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<Reply | null>(null), m = feed.master, can = feed.view.can ?? 0; if (!m || feed.view.st === 'ended') return null;
  const set = async (x: TimeSet) => { if (busy) return; setBusy(true); setMsg(null); const r = await feed.send({ a: 'conf', ...x }); setBusy(false); setMsg(r); };
  return (<><TimeChoice now={feed.time} timer={m.timer} alone={m.alone} def={MARKETS[feed.mp.market ?? 'nifty']} off={can < 12 ? tooOld(can) : undefined} busy={busy} opens={feed.opensText()} onSet={x => void set(x)} />{(busy || msg) && <p className={'note tight ' + (busy ? '' : msg!.ok ? 'ok-note' : 'err')} role="status">{busy ? 'Saving…' : msg!.msg}</p>}</>);
}
export const tooOld = (v: number) => `Changing the time while a competition runs comes with server version 12. The server on Google is version ${v}.`;
/** In the strip over the chart: what the time is, and a click to change it. */
export function TimeButton({ feed }: { feed: ArenaFeed }) {
  const t = feed.time; if (!feed.master || feed.view.st === 'ended') return null;
  const name = t === 'real' ? 'Real time' : t === 'then' ? 'Real time next' : 'Forward time';
  return <Drop kind="dialog" className="btn small" name={name} label={`Time of the competition: ${name}`} title="Forward time or Real time, for all players" menu="Time of the competition">{() => <CupTime feed={feed} />}</Drop>;
}
