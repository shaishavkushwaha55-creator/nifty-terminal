// Competitions (0.30.0), what a player sees: the small sign in the top bar, the window to join one, the line under the top bar, and
// the two side-panel tabs Ranking (with news, where the money went) and Desk (the tools of institutional and control roles).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { moneyText } from '../core/money';
import { askArena, sendArena, type ArenaFeed, type Hello } from '../core/arena/ArenaFeed';
import { isNews, runsFirst } from '../core/arena/cups';
import type { Gen } from '../core/arena/world';
import type { PastItem } from '../core/arena/keeper';
import type { Closed, Reply, Row, Tools } from '../core/arena/host';
import { BOT_NAMES, EVENTS_A_DAY, GROUPS, ROLES, ROLE_LIST, VOL_LEVELS, rolesOf, scaled, type EventKind, type Group, type Role, type VolLevel } from '../core/arena/rules';
import type { Gateway } from '../core/storage/Gateway';
import type { SimSource } from '../core/data/SimSource';
import { shownStamp } from '../core/time';
import { MARKETS, defOfCup, type MarketId } from '../core/markets';
import { AdminBox, AdminButton } from './AdminPanel';
import { realNow } from './ArenaControl';
import { stateWord } from './MarketMenu';
import { TimeButton } from './TimeChoice';
import { dayYear, f2, inr, inrWords, lots1, opensWords, sgn } from './format';
import { useDialog } from './inputs';

const SPC = 20;
/** The market day of a step (0: the first). */
export const stepDay = (src: SimSource, step: number) => Math.floor(Math.max(0, step - 1) / (src.mk.DAY * SPC));
/** Market time of a step as the player reads it: "10:42", with the day when it is not today's. */
export const stepTime = (src: SimSource, step: number, today?: number) => { const k = stepDay(src, step), D = src.mk.DAY * SPC, s = Math.min(Math.max(0, step - 1), k * D + src.mk.lenOf(src.mk.LIVE0 + k) * SPC - 1), t = src.stepClock(s); return today != null && k !== today ? `Day ${k + 1} ${t}` : t; };
const ret = (v: number) => sgn(v) + '%', cls = (v: number) => (v > 0 ? 'up' : v < 0 ? 'dn' : 'muted');
const day = dayYear, span = (a: number, b: number) => (day(a) === day(b) ? day(a) : `${day(a)} to ${day(b)}`);

/** The sign in the top bar: there is a competition. A click opens the window to join it (or its results). With several of them (0.47.0) it is about the one that needs
 *  something first: a request that waits for the Master, one to join, else the chosen one; "+1" stands for the others. */
export function ArenaPill({ cups, first, inside, onClick }: { cups: Hello[]; first?: string; /** the one whose market is on this screen: the line under the top bar says all about it */ inside: string | null; onClick: (h: Hello | null) => void }) {
  const all = cups.filter(h => isNews(h) && (h.id !== inside || (h.asks ?? 0) > 0)).sort(runsFirst), rest = all.length - 1; if (!all.length) return null;
  const hello = all.find(h => (h.asks ?? 0) > 0) ?? (inside ? all.find(h => h.st !== 'ended' && !h.me && h.asks == null) : null) ?? all.find(h => h.id === first) ?? all[0], n = all.reduce((a, h) => a + (h.asks ?? 0), 0), act = hello.st === 'ended' ? 'Results' : hello.me || hello.asks != null ? '' : hello.asked ? 'Asked' : 'Join';
  return (
    <button type="button" className={'comp-pill ' + (hello.st === 'live' && stateWord(hello) !== 'LIVE' ? 'paused' : hello.st)} onClick={() => onClick(hello)} title={`${all.map(h => `${h.name}: ${stateWord(h).toLowerCase()}`).join('. ')}. Click for details.`}>
      <i aria-hidden="true" /><span className="cp-name">{hello.name}</span><b>{stateWord(hello)}</b>{act && <span className="cp-act">{act}</span>}{rest > 0 && <span className="cp-act" aria-label={`and ${rest} more`}>+{rest}</span>}{n > 0 && <span className="cp-n" aria-label={`${n} request${n === 1 ? '' : 's'} waiting`}>{n}</span>}
    </button>);
}
/** One button for each competition: which of them the window below is about. */
export function CupTabs({ cups, now, onPick, more }: { cups: Hello[]; now: string | null; onPick: (id: string) => void; /** one more button behind them */ more?: ReactNode }) {
  return (<div className="cup-tabs" role="tablist" aria-label="Competitions">{cups.map(h => <button key={h.id} type="button" role="tab" aria-selected={h.id === now} className={h.id === now ? 'on' : ''} onClick={() => onPick(h.id)}>
    <b>{h.name}</b><small>{MARKETS[h.market ?? 'nifty'].name} · {stateWord(h)}</small>{(h.asks ?? 0) > 0 && <span className="cp-n" aria-label={`${h.asks} request${h.asks === 1 ? '' : 's'} waiting`}>{h.asks}</span>}</button>)}{more}</div>);
}

/** The line under the top bar while a competition is open. */
/** The Master's own switch (0.33.1): the market opens and closes for every player in the same moment, at any hour. Positions, orders and the
 *  market's clock wait while it is closed. It stands over the chart; before, it was "Pause" and "Resume" inside Master Control. */
function MarketSwitch({ feed }: { feed: ArenaFeed }) {
  const v = feed.view, [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(''), n = v.players;
  useEffect(() => { setSure(false); setErr(''); }, [v.st]);
  if (v.st === 'ended') return null;
  const go = async (a: 'start' | 'pause' | 'resume') => { if (busy) return; setBusy(true); setErr(''); const r = await feed.send({ a }); setBusy(false); setSure(false); if (!r.ok) setErr(r.msg ?? 'That did not work.'); };
  return (<span className="mk-switch" role="group" aria-label="Market for all players">
    {err && <span className="err">{err}</span>}{!sure && <TimeButton feed={feed} />}
    {feed.real ? null : v.st !== 'live' ? <button type="button" className="btn small primary" disabled={busy} onClick={() => void go(v.st === 'lobby' ? 'start' : 'resume')} title={`Opens the market for ${n === 1 ? 'everybody' : `all ${n} players`} in the same moment`}>{busy ? 'Opening…' : 'Open market'}</button>
      : !sure ? <button type="button" className="btn small danger" disabled={busy} onClick={() => setSure(true)} title="Closes the market for all players in the same moment. Nothing is lost: positions, orders and the clock wait until you open it.">{v.until != null ? 'Keep it closed' : 'Close market'}</button>
      : <><span>Close it for {n === 1 ? 'everybody' : `all ${n} players`}?</span><button type="button" className="btn small danger" disabled={busy} onClick={() => void go('pause')}>{busy ? 'Closing…' : 'Yes, close'}</button><button type="button" className="btn small" disabled={busy} onClick={() => setSure(false)}>No</button></>}
  </span>);
}
/** master: this is the owner's screen. */
export function ArenaStrip({ feed, master, onOpen, onResults }: { feed: ArenaFeed; master?: boolean; onOpen: () => void; onResults: () => void }) {
  const v = feed.view, me = feed.rows.find(r => r.uid === feed.uid), g: Group = me?.group ?? 'retail', hidden = feed.rows.some(r => !r.group), top = feed.rows.filter(r => (hidden || r.group === g) && r.n > 0).slice(0, 3), role = feed.hello?.me?.role;
  return (
    <div className="mp-strip" role="region" aria-label="Competition">
      <span className="mp-tag">MULTIPLAYER</span><button type="button" className="mp-name link-btn" onClick={onOpen} title="About this competition">{v.name}</button>
      {role ? <span className="mp-role">{ROLES[role].name}</span> : <span className="mp-role">{feed.hello?.out ? 'Watching' : 'Master'}</span>}
      {me && feed.bal && <span className="mp-me">You <b className={'mono ' + cls(me.ret)}>{ret(me.ret)}</b> · <span className="mono">{inrWords(feed.bal.equity)}</span>{me.n > 0 && <> · <b className="mono">#{me.rank}</b> <span className="muted">in {GROUPS[g]}</span></>}</span>}
      <span className="mp-top" aria-label="Best three">{top.length ? top.map((t, i) => <span key={t.uid} className="mp-rank"><b className={'medal m' + (i + 1)}>{i + 1}</b>{t.name} <span className={'mono ' + cls(t.ret)}>{ret(t.ret)}</span></span>) : <span className="muted">No trades yet</span>}</span>
      {v.st === 'ended' && <button type="button" className="btn small primary" onClick={onResults}>Results</button>}
      <span className="mp-players"><b className="mono">{v.players}</b> <span className="muted">player{v.players === 1 ? '' : 's'}</span></span>
      {feed.status === 'error' && <span className="err mp-err">Reconnecting…</span>}
      {master ? <MarketSwitch feed={feed} /> : <AdminButton feed={feed} />}
    </div>);
}

// ================================================================ the window: join, my place, past competitions
interface DlgProps { gate: Gateway; cups: Hello[]; /** the one it shows first */ first: string | null; /** the one whose market is on the screen */ here: string | null; master: boolean; onCups: (l: Hello[]) => void; onOpen: (id: string) => void; onMaster: (id?: string) => void; onClose: () => void; code?: string; /** open the results of this competition at once */ record?: string; /** 0.45.0: who is looking, and the way to his trades of a finished competition in the journal */ me?: string; onReview?: (id: string) => void }
export function CompDialog({ gate, cups, first, here, master, onCups, onOpen, onMaster, onClose, code: given = '', record, me, onReview }: DlgProps) {
  const run = cups.filter(h => h.st !== 'ended'), [sel, setSel] = useState(first), h = run.find(x => x.id === sel) ?? run[0] ?? null, inIt = !!h?.me, inMarket = !!h && h.id === here;
  const dlg = useDialog(onClose), [code, setCode] = useState(given), [role, setRole] = useState<Role>('retail'), [busy, setBusy] = useState(false), [msg, setMsg] = useState<Reply | null>(null), [past, setPast] = useState<PastItem[] | null>(null), [rec, setRec] = useState<Rec | null>(null);
  const openRec = (id: string) => askArena(gate, { open: id }).then(r => { const x = (r as unknown as { record: Rec | null }).record; if (x) setRec(x); else setMsg({ ok: false, msg: 'This record could not be opened.' }); }).catch(e => setMsg({ ok: false, msg: (e as Error).message }));
  useEffect(() => { if (record) void openRec(record); }, [record]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { askArena(gate).then(r => onCups(r.cups)).catch(e => setMsg({ ok: false, msg: (e as Error).message })); askArena(gate, { past: true }).then(r => setPast((r as unknown as { past: PastItem[] }).past)).catch(() => setPast([])); }, [gate]); // eslint-disable-line react-hooks/exhaustive-deps
  // a code opens its own competition, whichever one is shown (0.47.0)
  const act = async (m: Record<string, unknown>) => { if (busy) return; setBusy(true); setMsg(null); try { const r = await sendArena(gate, m, m.code || !h ? {} : { c: h.id }); onCups(r.cups); if (r.r?.ok && r.hello) setSel(r.hello.id); setMsg(r.r ?? null); } catch (e) { setMsg({ ok: false, msg: (e as Error).message }); } finally { setBusy(false); } };
  useEffect(() => { if (h?.me) setMsg(m => (m && /request/i.test(m.msg ?? '') ? null : m)); }, [h?.me?.role]); // eslint-disable-line react-hooks/exhaustive-deps
  if (rec) return <Record rec={rec} onBack={() => setRec(null)} onClose={onClose} onReview={onReview && rec.accounts.some(a => a.uid === me && a.closed.length > 0) ? () => onReview(rec.id) : undefined} />;
  if (record && !msg) return <div className="overlay"><div className="dialog comp" role="dialog" aria-modal="true" aria-label="Results" tabIndex={-1} ref={dlg}><div className="dialog-head"><h2>Results</h2><button className="icon-btn" onClick={onClose} aria-label="Close">×</button></div><div className="comp-body"><p className="note">Loading the results…</p></div></div></div>;
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog comp" role="dialog" aria-modal="true" aria-label="Competitions" tabIndex={-1} ref={dlg}>
        <div className="dialog-head"><h2>{h && run.length < 2 ? h.name : 'Competitions'}</h2>{h && run.length < 2 && <span className={'pill ' + (stateWord(h) === 'LIVE' ? 'open' : 'closed')}>{stateWord(h)}</span>}<button className="icon-btn" onClick={onClose} aria-label="Close">×</button></div>
        <div className="comp-body">
          {run.length > 1 && <CupTabs cups={run} now={h?.id ?? null} onPick={id => { setSel(id); setMsg(null); }} />}
          {h ? (<>
            <p className="muted">{h.players} player{h.players === 1 ? '' : 's'} · {h.day || h.st !== 'lobby' ? `market day ${Math.max(1, h.day)}${h.days ? ` of ${h.days}` : ''}` : 'not started yet'}{h.speed > 1 ? ` · ${h.speed} times real speed` : ''} · simulated {MARKETS[h.market ?? 'nifty'].name}, simulated money</p>{h.hours === 'real' && <p className="note tight">It opens and closes with the real market. {realNow(defOfCup(h), h.until)}</p>}{h.then && <p className="note tight">After this market day it opens and closes with the real market.</p>}
            {inIt ? (<>
              <section className="comp-box on"><h3>You are in as {ROLES[h.me!.role].name}</h3><p>{rolesOf(h.market, undefined, h.gen)[h.me!.role].what}</p>
                {h.me!.want && <p className="note">You asked for the role {ROLES[h.me!.want].name}. The Master decides.</p>}
                {inMarket ? <p className="note">You are in its market now. In the side panel: <b>Ranking</b> (places, news, your role){ROLES[h.me!.role].tools.length ? <> and <b>Desk</b> (the tools of your role)</> : ''}.</p> : <button className="btn primary big" onClick={() => onOpen(h.id)}>Go to the market</button>}{here && !inMarket && <p className="note tight">The competition on your screen goes on without you: your orders, targets and stops there keep working.</p>}</section>
              {h.me!.adm && me && <AdminBox key={h.id} gate={gate} h={h} me={me} onCups={onCups} />}</>
            ) : (<>
              {master && <section className="comp-box"><h3>You are the Master</h3><p>Start, pause and end it, answer requests and give roles in Master Control.</p><div className="row-gap tight"><button className="btn primary" onClick={() => onMaster(h.id)}>Open Master Control</button>{!inMarket && <button className="btn" onClick={() => onOpen(h.id)}>Watch the market</button>}</div></section>}
              {h.codeOn && <form className="comp-box" onSubmit={e => { e.preventDefault(); if (code.trim()) void act({ a: 'join', code: code.trim() }); }}>
                <h3>{h.out ? 'Come back with the code' : 'I have a code'}</h3><p>You are in at once{h.out ? ', with the account you left' : ` as a Retail trader with ${inrWords(ROLES.retail.capital)}`}.</p>
                <div className="row-gap tight"><label className="field"><span className="sr">Invitation code</span><input value={code} maxLength={20} placeholder="Code from the Master" className="up-case" autoComplete="off" spellCheck={false} onChange={e => setCode(e.target.value)} /></label><button className="btn primary" type="submit" disabled={busy || !code.trim()}>{busy ? 'Joining…' : 'Join'}</button></div></form>}
              {h.ask && !master && (h.asked
                ? <section className="comp-box on"><h3>Your request is with the Master</h3><p>You asked to join as {ROLES[h.asked].name}. This window and the sign in the top bar change as soon as it is approved.</p></section>
                : <form className="comp-box" onSubmit={e => { e.preventDefault(); void act({ a: 'join', role }); }}><h3>Ask to join</h3><p>The Master approves or turns it down. Large roles need the Master's yes.</p><RolePick value={role} onChange={setRole} market={h.market} gen={h.gen} /><button className="btn primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send the request'}</button></form>)}
              {!h.ask && !h.codeOn && !master && <p className="note">This competition takes no new players at the moment.</p>}
            </>)}
          </>) : (<section className="comp-box"><h3>No competition is running now</h3>{master ? <><p>You can start one at any time, day or night. Everybody trades in the same simulated market.</p><button className="btn primary" onClick={() => onMaster()}>Create a competition</button></> : <p>When the Master starts one, a small sign appears in the top bar.</p>}</section>)}
          {msg && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{moneyText(msg.msg ?? '')}</p>}
          <h3>Past competitions</h3>
          {!past ? <p className="note">Loading…</p> : !past.length ? <p className="note">None yet. Finished competitions stay here with their ranking and your trades.</p> : (
            <ul className="comp-past">{past.map(p => <li key={p.id}><div><b>{p.name}</b><br /><small className="muted">{p.market ? MARKETS[p.market].name + ' · ' : ''}{day(p.ended)} · {p.players} players{p.winners.length ? ` · best: ${p.winners.map(w => `${w.name} ${ret(w.ret)}`).join(', ')}` : ''}</small></div><button className="btn small" onClick={() => void openRec(p.id)}>Open</button></li>)}</ul>)}
        </div>
      </div>
    </div>);
}
export function RolePick({ value, onChange, roles = ROLE_LIST, market, gen }: { value: Role; onChange: (r: Role) => void; roles?: Role[]; market?: MarketId; gen?: Gen }) {
  const R = rolesOf(market, undefined, gen);
  return (
    <div className="role-pick" role="radiogroup" aria-label="Role">{roles.map(r => (
      <label key={r} className={value === r ? 'on' : ''}><input type="radio" name="role" checked={value === r} onChange={() => onChange(r)} /><span><b>{R[r].name}</b> <span className="muted mono">{inrWords(R[r].capital)}</span><small className="muted">{R[r].what}</small></span></label>))}</div>);
}

interface Rec { id: string; name: string; /** absent: NIFTY */ market?: MarketId; start: string; price0: number; /** the price at the end */ last?: number; created: number; ended: number; days: { date: string; open: number; close: number }[]; results: Row[]; flows: { k: string; name: string; v: number }[]; pot?: [number, number | null]; accounts: { uid: string; name: string; id: string; role: Role; cap: number; charges: number; closed: Closed[] }[] }
function Record({ rec, onBack, onClose, onReview }: { rec: Rec; onBack: () => void; onClose: () => void; onReview?: () => void }) {
  const dlg = useDialog(onClose), [who, setWho] = useState(rec.accounts[0]?.uid ?? ''), A = rec.accounts.find(a => a.uid === who), def = MARKETS[rec.market ?? 'nifty'], parts = def.money === '₹' ? 1 : Math.round(1 / def.lotStep);      // the server keeps sizes in the smallest order
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog comp" role="dialog" aria-modal="true" aria-label={'Record of ' + rec.name} tabIndex={-1} ref={dlg}>
        <div className="dialog-head"><button className="btn small" onClick={onBack}>‹ Back</button><h2>{rec.name}</h2><button className="icon-btn" onClick={onClose} aria-label="Close">×</button></div>
        <div className="comp-body">
          <p className="muted">{span(rec.created, rec.ended)} · {rec.days.length || 'less than 1'} market day{rec.days.length > 1 ? 's' : ''} · {def.name} from {inr(rec.price0).slice(1)}{rec.last ? ` to ${inr(rec.last).slice(1)}` : ''}</p>
          <Ranking rows={rec.results} /><h3>Where the money went</h3><Flows flows={rec.flows} pot={rec.pot} />
          {rec.accounts.length > 0 && <><div className="row-gap tight"><h3>Trades</h3>{onReview && <button className="btn small" onClick={onReview} title="Your own trades with your notes: entry type, rules, mistakes, R">Review mine in the Journal</button>}{rec.accounts.length > 1 && <select aria-label="Player" value={who} onChange={e => setWho(e.target.value)}>{rec.accounts.map(a => <option key={a.uid} value={a.uid}>{a.name} ({a.id})</option>)}</select>}</div>
            {!A?.closed.length ? <p className="note">No closed trades.</p> : <div className="table-box"><table className="mc-table"><thead><tr><th scope="col">Closed</th><th scope="col">Contract</th><th scope="col">Lots</th><th scope="col">Entry → exit</th><th scope="col">After {def.options ? 'charges' : 'commission'}</th></tr></thead><tbody>{A.closed.slice(0, 200).map(c => <tr key={c.id}><td className="mono">{shownStamp(c.closedAt, def.zone, Date.parse(rec.days[rec.days.length - 1]?.date ?? '') || null)}</td><th scope="row">{c.name.replace('NIFTY ', '')}</th><td className="mono">{c.dir > 0 ? '' : '−'}{lots1(c.lots / parts)}</td><td className="mono">{f2(c.entry)} → {f2(c.exit)}</td><td className={'mono ' + cls(c.gross - c.charges)}>{inr(c.gross - c.charges)}</td></tr>)}</tbody></table></div>}</>}
        </div>
      </div>
    </div>);
}

// ================================================================ side panel: Ranking
export function Ranking({ rows, me }: { rows: Row[]; me?: string }) {
  const line = (r: Row, no: number, role: boolean) => (
    <li key={r.uid} className={r.uid === me ? 'me' : ''}><span className="mono muted">{r.n ? no : '–'}</span><span className="cr-name">{r.name}{r.uid === me ? ' (you)' : ''}{r.adm && <small className="adm">admin</small>}{role && r.role && <small className="muted">{ROLES[r.role].name}</small>}{r.out && <small className="muted">{r.out}</small>}</span><span className="mono muted">{r.eq == null ? '' : inrWords(r.eq)}</span><b className={'mono ' + cls(r.ret)}>{r.n ? ret(r.ret) : 'no trade'}</b></li>);
  if (rows.some(r => !r.group)) return <div className="cup-group"><ol className="cup-rank">{rows.map((r, i) => line(r, r.place ?? i + 1, r.uid === me))}</ol><p className="note">Who has which role stays hidden until the end.</p></div>;
  const groups = (['retail', 'inst', 'control'] as Group[]).filter(g => rows.some(r => r.group === g));
  if (!groups.length) return <p className="note">No players yet.</p>;
  return (<>{groups.map(g => (
    <div key={g} className="cup-group"><h3>{GROUPS[g]}</h3>
      <ol className="cup-rank">{rows.filter(r => r.group === g).map(r => line(r, r.rank, g !== 'retail'))}</ol></div>))}</>);
}
/** Players and the exchange first, then the bots, each with bars of their own scale: the bots trade the whole market, in crores. */
export function Flows({ flows, pot }: { flows: { k: string; name: string; v: number }[]; pot?: [number, number | null] }) {
  const bots = flows.filter(f => f.k in BOT_NAMES), rest = flows.filter(f => !(f.k in BOT_NAMES)), list = (title: string, L: typeof flows, money?: number | null) => { const max = Math.max(1, ...L.map(f => Math.abs(f.v))); return (<><li className="fl-head"><span>{title}</span>{money ? <small className="muted" title="What they trade with">capital {inrWords(money)}</small> : <span />}</li>{L.map(f => <li key={f.k}><span>{f.name}</span><span className="fl-bar" aria-hidden="true"><i className={f.v >= 0 ? 'p' : 'l'} style={{ width: `${Math.abs(f.v) / max * 50}%` }} /></span><b className={'mono ' + cls(Math.round(f.v))}>{f.v > 0 ? '+' : ''}{inrWords(f.v)}</b></li>)}</>); };
  return (<ul className="flows">{list('Players and exchange', rest, pot?.[1])}{list('Bots', bots, pot?.[0])}<li className="fl-sum"><span>Together</span><span /><b className="mono">{inr(Math.abs(flows.reduce((a, f) => a + f.v, 0)))}</b></li></ul>);
}
const NEWS: Record<string, string> = { comp: 'Competition', player: 'Players', open: 'Open', close: 'Close', news: 'News', bignews: 'Big news', flash: 'Sudden move', cascade: 'Stop cascade', liq: 'Liquidity', ctl: 'Announcement', margin: 'Margin call' };
export function CupTab({ feed, onAsk }: { feed: ArenaFeed; onAsk: () => void }) {
  const me = feed.rows.find(r => r.uid === feed.uid), b = feed.bal, role = feed.hello?.me?.role, a = feed.acct, [all, setAll] = useState(false), k = stepDay(feed.src, feed.view.G), v = feed.view, lab = feed.label();
  const news = feed.feed.slice().reverse();
  return (<>
    <section className="card" aria-label="My place">
      <div className="head"><h2>{v.name}</h2><span className={'pill ' + (v.st === 'live' && v.until == null ? 'open' : 'closed')}>{v.st === 'live' && v.until != null ? 'Market closed' : stateWord({ st: v.st } as Hello)}</span></div>
      <dl className="kv">
        <dt>Market</dt><dd>{feed.symbol} · {v.st === 'live' ? (v.until != null ? opensWords(lab.text) : `day ${k + 1}, ${stepTime(feed.src, v.G)}${v.speed > 1 ? ` · ${v.speed}x speed` : ''}`) : lab.text}</dd>
        {role && <><dt>My role</dt><dd>{ROLES[role].name}</dd></>}
        {a && b && role && <><dt>Capital</dt><dd className="mono">{inrWords(a.cap)}</dd><dt>Equity now</dt><dd className="mono">{inr(b.equity)}</dd>{b.need > 0 && <><dt>Margin in use</dt><dd className="mono">{inr(b.need)}</dd></>}<dt>Free to trade</dt><dd className="mono">{inr(b.free)}</dd></>}
        {me && <><dt>Result</dt><dd className={'mono ' + cls(me.ret)}>{ret(me.ret)}{me.n > 0 ? ` · rank ${me.rank}` : ''}</dd></>}
      </dl>
      {role && <p className="note">{feed.roles[role].what} <button className="link-btn" onClick={onAsk}>{a?.want ? `Asked for ${ROLES[a.want].name}` : 'Ask for another role'}</button></p>}
    </section>
    <section className="card" aria-label="Ranking"><div className="head"><h2>Ranking</h2><span className="muted small">% on own capital</span></div><Ranking rows={feed.rows} me={feed.uid} /></section>
    <section className="card" aria-label="News"><div className="head"><h2>News</h2></div>
      {!news.length ? <p className="note">Nothing yet.</p> : <ol className="lab-events">{news.slice(0, all ? 100 : 8).map(f => <li key={f.n}><span className="mono muted">{f.step ? stepTime(feed.src, f.step, k) : ''}</span> <b>{NEWS[f.k] ?? f.k}</b><div>{feed.newsText(f)}</div></li>)}</ol>}
      {news.length > 8 && <button className="link-btn" onClick={() => setAll(x => !x)}>{all ? 'Show fewer' : `Show all ${news.length}`}</button>}</section>
    <section className="card" aria-label="Where the money went"><div className="head"><h2>Where the money went</h2></div><Flows flows={feed.flows} pot={v.pot} /><p className="note">Since the start. Nothing is created or lost: what one side wins, others have paid. Bots pay no charges.</p></section>
    <p className="note">One simulated market for everybody, run by the server. It is not real {feed.symbol} data, and results here do not prove an edge in the real market.</p>
  </>);
}

// ================================================================ side panel: Desk (tools of the roles)
/** The prices at which this player's own futures orders wait: marked in the order book (0.30.1). */
export const myPrices = (feed: ArenaFeed): number[] => { const a = feed.acct, ice = (a?.tool as OldTools | undefined)?.ice; if (!a) return []; const o = [...(a.state.orders as { inst: { type: string }; type: string; px?: number }[]).filter(x => x.inst.type === 'FUT' && x.type === 'LMT' && x.px).map(x => Math.round(x.px!)), ...(a.adv ?? []).filter(x => x.k === 'ice' && x.st === 'on').map(x => x.px!)]; return ice?.on ? [...o, Math.round(ice.px)] : o; };
/** The tools of servers before 0.37.0 (version 5 and older): one program, one iceberg. Newer ones have the panel in Advanced.tsx. */
interface OldOrder { on: boolean; side: 1 | -1; lots: number; done: number; val: number; why: string; px: number; show: number; to: number }
type OldTools = Tools & { prog?: OldOrder; ice?: OldOrder };
const OLD: Record<string, Role[]> = { program: ['big', 'hedge'], iceberg: ['hedge'] };
export function Depth({ dep, mine = [] }: { dep: { b: number[][]; a: number[][] }; mine?: number[] }) {
  const max = Math.max(1, ...dep.b.map(x => x[1]), ...dep.a.map(x => x[1]));
  return (
    <table className="depth" aria-label="Order book, lots"><thead><tr><th scope="col">Lots</th><th scope="col">Bid</th><th scope="col">Ask</th><th scope="col">Lots</th></tr></thead><tbody>
      {Array.from({ length: Math.max(dep.b.length, dep.a.length) }, (_, i) => { const b = dep.b[i], a = dep.a[i], q = (x?: number[]) => (x ? lots1(Math.round(x[1] * 10) / 10) : ''); return <tr key={i}><td className="mono"><i className="p" style={{ width: `${(b?.[1] ?? 0) / max * 100}%` }} />{q(b)}</td><td className={'mono up' + (b && mine.includes(b[0]) ? ' own' : '')} title={b && mine.includes(b[0]) ? 'Your order waits here' : undefined}>{b ? inr(b[0]).slice(1) : ''}</td><td className={'mono dn' + (a && mine.includes(a[0]) ? ' own' : '')} title={a && mine.includes(a[0]) ? 'Your order waits here' : undefined}>{a ? inr(a[0]).slice(1) : ''}</td><td className="mono"><i className="l" style={{ width: `${(a?.[1] ?? 0) / max * 100}%` }} />{q(a)}</td></tr>; })}
    </tbody></table>);
}
const Num = ({ label, value, set, min, max, hint }: { label: string; value: string; set: (v: string) => void; min: number; max: number; hint?: string }) => { const n = Number(value), bad = value !== '' && !(n >= min && n <= max); return (<label className="field">{label}<input inputMode="numeric" value={value} aria-invalid={bad || undefined} onChange={e => set(e.target.value.replace(/[^\d]/g, '').slice(0, 6))} />{(hint || bad) && <small className={bad ? 'err' : 'muted'}>{bad ? `${min.toLocaleString('en-IN')} to ${max.toLocaleString('en-IN')}` : hint}</small>}</label>); };
const Side = ({ value, set }: { value: 1 | -1; set: (v: 1 | -1) => void }) => <div className="seg buy-sell" role="group" aria-label="Side"><button type="button" className={value > 0 ? 'on buy' : ''} aria-pressed={value > 0} onClick={() => set(1)}>Buy</button><button type="button" className={value < 0 ? 'on sell' : ''} aria-pressed={value < 0} onClick={() => set(-1)}>Sell</button></div>;
const Progress = ({ done, all, children }: { done: number; all: number; children: ReactNode }) => <div className="prog"><div className="prog-bar" role="progressbar" aria-valuemin={0} aria-valuemax={all} aria-valuenow={done}><i style={{ width: `${Math.min(100, done / all * 100)}%` }} /></div><p className="note tight">{children}</p></div>;

/** only: just what belongs to this role (quotes, volatility, events, Market Lab), below the panel of advanced orders. */
export function DeskTab({ feed, only }: { feed: ArenaFeed; only?: 'role' }) {
  const role = feed.hello?.me?.role, a = feed.acct, [busy, setBusy] = useState(''), [msg, setMsg] = useState<(Reply & { k: string }) | null>(null), said = useRef<HTMLParagraphElement>(null);
  const [side, setSide] = useState<1 | -1>(1), [lots, setLots] = useState('100'), [mins, setMins] = useState('30'), [show, setShow] = useState('10'), [px, setPx] = useState('');
  const t = (a?.tool ?? {}) as OldTools, mm = t.mm, [gap, setGap] = useState(String(mm?.gap ?? 4)), [size, setSize] = useState(String(mm?.size ?? scaled(10, feed.mp.market, feed.mp.fx?.lot))), [levels, setLevels] = useState(String(mm?.levels ?? 2)), [max, setMax] = useState(String(mm?.max ?? scaled(100, feed.mp.market, feed.mp.fx?.lot))), [lean, setLean] = useState(mm?.lean ?? true);
  useEffect(() => { if (!msg) return; said.current?.scrollIntoView({ block: 'nearest' }); if (!msg.ok) return; const x = setTimeout(() => setMsg(null), 8000); return () => clearTimeout(x); }, [msg]);
  /** The answer stands right below the button that was pressed (before, at the top of the panel: out of sight on a phone). */
  const say = (k: string) => msg?.k === k && <p ref={said} className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{moneyText(msg.msg ?? '')}</p>;
  if (!role || !ROLES[role].tools.length) return only ? null : <section className="card"><p className="note">Your role has no tools of its own.</p></section>;
  const R = feed.roles[role], v = feed.view, like = (n: number) => scaled(n, feed.mp.market, feed.mp.fx?.lot), last = feed.src.tick().spot, fut = (a?.state.pos.FUT as { q: number; avg: number } | undefined), held = fut ? fut.q / feed.mp.lot : 0;
  const go = async (m: Record<string, unknown>, key: string) => { if (busy) return; setBusy(key); setMsg(null); const r = await feed.send({ a: 'tool', ...m }); setMsg({ ...r, k: key }); setBusy(''); };
  const off = !feed.open, wait = (k: string, text: string) => (busy === k ? 'Sending…' : text), least = R.pace ? Math.ceil(Number(lots || 0) / (R.pace * 60)) : 0;
  const p = t.prog, ice = t.ice, has = (x: string) => (OLD[x] ? !only && OLD[x].includes(role) : (R.tools as string[]).includes(x)), endAt = (s: number) => stepTime(feed.src, s, stepDay(feed.src, v.G));
  return (<>
    {!only && <section className="card" aria-label="My desk">
      <div className="head"><h2>{R.name}</h2><span className="pill sim multi">MULTI</span></div>
      <p className="note tight">{R.what}</p>
      <dl className="kv"><dt>{feed.W.inr ? 'Futures held' : 'I hold'}</dt><dd className="mono">{held ? `${held > 0 ? 'long' : 'short'} ${lots1(Math.abs(held))} lots at ${f2(fut!.avg)}` : 'none'}</dd>{R.maxLots && <><dt>Limit</dt><dd className="mono">{lots1(R.maxLots)} lots{feed.W.inr ? `, options ${R.maxLots * 2}` : ''}</dd></>}{feed.bal?.take != null && <><dt title="A larger order is not refused: it only fills more slowly">Fast lots now</dt><dd className="mono">{lots1(feed.bal.take)} of {lots1(R.burst!)}, +{lots1(R.pace)} a second</dd></>}</dl>
      <Depth dep={feed.dep()} mine={myPrices(feed)} />
      {off && <p className="note warn-note">{feed.closedText}</p>}{feed.bal?.lock && <p className="note warn-note">{feed.bal.lock}</p>}
    </section>}

    {has('program') && <section className="card" aria-label="Program"><div className="head"><h2>Program</h2>{p?.on && <span className="pill open">Running</span>}</div>
      {p?.on ? <><Progress done={p.done} all={p.lots}><b>{p.side > 0 ? 'Buying' : 'Selling'} {p.done} of {p.lots} lots</b>{p.done ? ` · average ${f2(p.val / p.done)}` : ''} · until {endAt(p.to)}</Progress><button className="btn danger" disabled={!!busy} onClick={() => void go({ t: 'program', stop: true }, 'prog')}>{wait('prog', 'Stop the program')}</button></>
        : <form className="desk-form" onSubmit={e => { e.preventDefault(); void go({ t: 'program', side, lots: Number(lots), mins: Number(mins) }, 'prog'); }}><p className="note tight">One large order in small pieces over time. It pays less than one big click, and others see it less.</p>
          <div className="t-grid"><Side value={side} set={setSide} /><Num label="Lots" value={lots} set={setLots} min={2} max={R.maxLots! * 2} /></div><div className="t-grid"><Num label="Over (market minutes)" value={mins} set={setMins} min={2} max={240} hint={least > 1 ? `at least ${least} for these lots` : undefined} /></div>
          <button className={'btn place ' + (side > 0 ? 'buy' : 'sell')} type="submit" disabled={off || !!busy}>{wait('prog', `${side > 0 ? 'Buy' : 'Sell'} ${lots || 0} lots over ${mins || 0} minutes`)}</button>{p?.why && <p className="note">{p.done} of {p.lots} lots done. {p.why}</p>}</form>}{say('prog')}</section>}

    {has('iceberg') && <section className="card" aria-label="Iceberg"><div className="head"><h2>Iceberg</h2>{ice?.on && <span className="pill open">Waiting</span>}</div>
      {ice?.on ? <><Progress done={ice.done} all={ice.lots}><b>{ice.side > 0 ? 'Buying' : 'Selling'} at {f2(ice.px)}: {ice.done} of {ice.lots} lots</b> · showing {ice.show}</Progress><button className="btn danger" disabled={!!busy} onClick={() => void go({ t: 'iceberg', stop: true }, 'ice')}>{wait('ice', 'Withdraw the iceberg')}</button></>
        : <form className="desk-form" onSubmit={e => { e.preventDefault(); void go({ t: 'iceberg', side, lots: Number(lots), show: Number(show), px: Number(px) }, 'ice'); }}><p className="note tight">A large order that waits at one price and shows only a few lots at a time.</p>
          <div className="t-grid"><Side value={side} set={setSide} /><Num label="Lots" value={lots} set={setLots} min={2} max={R.maxLots! * 2} /></div><div className="t-grid"><label className="field">Price<input inputMode="decimal" value={px} placeholder={String(Math.round(last - side * 10))} onChange={e => setPx(e.target.value.replace(/[^\d.]/g, ''))} /></label><Num label="Show" value={show} set={setShow} min={1} max={50} /></div>
          <button className={'btn place ' + (side > 0 ? 'buy' : 'sell')} type="submit" disabled={off || !!busy || !px}>{wait('ice', `Place ${side > 0 ? 'buy' : 'sell'} iceberg`)}</button>{ice?.why && <p className="note">{ice.done} of {ice.lots} lots done. {ice.why}</p>}</form>}{say('ice')}</section>}

    {has('quotes') && <section className="card" aria-label="Quotes"><div className="head"><h2>Quotes</h2><span className={'pill ' + (mm?.on ? 'open' : 'closed')}>{mm?.on ? 'Quoting' : 'Off'}</span></div>
      <form className="desk-form" onSubmit={e => { e.preventDefault(); void go({ t: 'quotes', gap: Number(gap), size: Number(size), levels: Number(levels), max: Number(max), lean }, 'mm'); }}>
        <p className="note tight">You buy a little below and sell a little above the price, again and again. Close to the price: many fills, little each, and the market runs over you. Far: few fills.</p>
        <div className="t-grid"><Num label="Distance (points)" value={gap} set={setGap} min={1} max={25} /><Num label="Lots at each price" value={size} set={setSize} min={1} max={like(50)} /></div><div className="t-grid"><Num label="Prices on each side" value={levels} set={setLevels} min={1} max={5} /><Num label="Most lots to hold" value={max} set={setMax} min={5} max={R.maxLots!} /></div>
        <label className="check"><input type="checkbox" checked={lean} onChange={e => setLean(e.target.checked)} /> Shift the prices against my inventory</label>
        <div className="row-gap tight"><button className="btn primary" type="submit" disabled={off || !!busy}>{wait('mm', mm?.on ? 'Change the quotes' : 'Start quoting')}</button>{mm?.on && <button type="button" className="btn danger" disabled={!!busy} onClick={() => void go({ t: 'quotes', stop: true }, 'mm')}>Withdraw</button>}</div>{mm && !mm.on && mm.why && <p className="note">{mm.why}</p>}</form>{say('mm')}</section>}

    {has('vol') && <section className="card" aria-label="Volatility"><div className="head"><h2>Background volatility</h2></div><p className="note tight">How much {feed.symbol} moves without news. One change in 15 market minutes; everybody is told 2 minutes before.</p>
      <div className="desk-row">{(Object.keys(VOL_LEVELS) as VolLevel[]).map(l => <button key={l} className={'btn' + ((t.vol?.level ?? 'normal') === l ? ' primary' : '')} disabled={off || !!busy || !!feed.bal?.lock} onClick={() => void go({ t: 'vol', level: l }, 'vol')}>{l[0].toUpperCase() + l.slice(1)}</button>)}</div>{say('vol')}</section>}

    {has('event') && <section className="card" aria-label="Events"><div className="head"><h2>Events</h2><span className="muted small">{t.ev && t.ev.day === Math.floor(v.G / (feed.src.mk.DAY * SPC)) ? t.ev.n : 0} of {EVENTS_A_DAY} today</span></div><p className="note tight">You choose what and when. Everybody is told 2 market minutes before, and nobody (you included) knows the direction.</p>
      <div className="desk-row">{([['news', 'Minor news'], ['bigNews', 'Big news'], ['flash', 'Sudden move']] as [EventKind, string][]).map(([k, n]) => <button key={k} className="btn" disabled={off || !!busy || !!feed.bal?.lock} onClick={() => void go({ t: 'event', ev: k }, 'event')}>{n}</button>)}</div>{say('event')}</section>}

    {has('lab') && <LabDesk feed={feed} off={off || !!feed.bal?.lock} busy={!!busy} go={go} say={say} />}
  </>);
}
const KNOBS: [string, string, string, number][] = [['bp', 'Big institutions', 'Large orders over an hour or more; they make trends', 0], ['hfAgg', 'Hedge funds', 'Stop hunts, traps, following large flow', 0], ['mm', 'Market makers', 'Less: thinner book, larger jumps', 0.3], ['fomo', 'Retail crowd', 'Chasing moves and breakouts', 0], ['vol', 'Background volatility', 'Small moves without news', 0.3], ['news', 'News', 'How often news comes', 0], ['events', 'Sudden moves', 'How often they come', 0]];
function LabDesk({ feed, off, busy, go, say }: { feed: ArenaFeed; off: boolean; busy: boolean; go: (m: Record<string, unknown>, k: string) => Promise<void>; say: (k: string) => ReactNode }) {
  const c = feed.acct?.ctl as unknown as Record<string, number | boolean> | undefined, now = (k: string) => (c ? (k === 'hfAgg' && c.hfOn === false ? 0 : Number(c[k])) : 1), [set, setSet] = useState<Record<string, number>>({}), changed = Object.keys(set).filter(k => Math.abs(set[k] - now(k)) > 0.001);
  return (<>
    <section className="card lab" aria-label="Market Lab"><div className="head"><h2>Market Lab</h2></div>
      {KNOBS.map(([k, n, h, min]) => { const val = set[k] ?? now(k); return (<div className="lab-row" key={k}><label htmlFor={'desk-' + k}><b>{n}</b><span className="mono">{Math.round(val * 100)}%</span></label><input id={'desk-' + k} type="range" min={min * 100} max={200} step={10} value={Math.round(val * 100)} onChange={e => setSet(s => ({ ...s, [k]: Number(e.target.value) / 100 }))} /><small className="muted">{h}</small></div>); })}
      <div className="row-gap tight"><button className="btn primary" disabled={off || busy || !changed.length} onClick={() => void go({ t: 'lab', ctl: Object.fromEntries(changed.map(k => [k, set[k]])) }, 'lab').then(() => setSet({}))}>Announce the change</button><button className="btn" disabled={off || busy} onClick={() => void go({ t: 'lab', ctl: { reset: 1 } }, 'lab').then(() => setSet({}))}>Everything normal</button></div>
      {say('lab')}<p className="note">Everybody reads it at once; it happens 2 market minutes later.</p></section>
    <section className="card" aria-label="Make it happen"><div className="head"><h2>Make it happen</h2></div><p className="note tight">You choose the direction, so you must hold no position and no order, and you can trade again 1 minute after it. The others are told that it comes, not where it goes.</p>
      <div className="lab-actions">{([['bigNews', 'Big news'], ['news', 'Minor news'], ['flash', 'Sudden move'], ['program', 'Big institution'], ['hunt', 'Stop hunt']] as [string, string][]).flatMap(([k, n]) => [1, -1].map(d => <button key={k + d} className="btn" disabled={off || busy} onClick={() => void go({ t: 'lab', ev: k, dir: d }, 'labev')}>{n} {d > 0 ? '↑' : '↓'}</button>))}</div>{say('labev')}</section>
  </>);
}

/** Ask the Master for another role while the competition runs. */
export function RoleDialog({ feed, onClose, onDone }: { feed: ArenaFeed; onClose: () => void; onDone: (text: string) => void }) {
  const dlg = useDialog<HTMLFormElement>(onClose), now = feed.hello?.me?.role ?? 'retail', list = ROLE_LIST.filter(r => r !== now), [role, setRole] = useState<Role>(list[0]), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="dialog comp" role="dialog" aria-modal="true" aria-label="Ask for another role" tabIndex={-1} ref={dlg} onSubmit={async e => { e.preventDefault(); if (busy) return; setBusy(true); const r = await feed.send({ a: 'askRole', role }); setBusy(false); if (r.ok) onDone(r.msg ?? 'Sent.'); else setMsg(r.msg); }}>
        <div className="dialog-head"><h2>Ask for another role</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close">×</button></div>
        <div className="comp-body"><p>You are {ROLES[now].name} now. If the Master agrees, your open positions are closed at market and you start with the new role's capital from zero.</p><RolePick value={role} onChange={setRole} roles={list} market={feed.mp.market} gen={feed.mp.gen} />
          {msg && <p className="note err" role="status">{msg}</p>}<div className="row-gap tight"><button className="btn primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Ask the Master'}</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div></div>
      </form>
    </div>);
}
