// Master Control (0.20.0): the organizer's own screen. Players, the activity log and invite codes.
// Only the owner's device pass can use these requests; the gatekeeper refuses everyone else (and the button is not shown).
import { useEffect, useRef, useState } from 'react';
import type { Account } from './App';
import type { MpPublic } from '../core/mp/MultiFeed';
import type { MpClock } from '../core/mp/tape';
import { inr } from './format';

interface User { uid: string; id: string; name: string; role: 'admin' | 'player'; created: number; disabled: boolean; devices: number; lastSeen: number; mustChange: boolean }
interface Act { t: number; uid: string; id: string; name: string; event: string; detail: string; session: string }
interface Invite { code: string; max: number; used: number; until: number; note: string; created: number; live: boolean }
type Tab = 'players' | 'activity' | 'invites' | 'multi';
type Ask = { text: string; yes: string; run: () => Promise<void> } | null;

const when = (ms: number) => (ms ? new Date(ms).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');
const dayOf = (ms: number) => (ms ? new Date(ms).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' }) : '–');

export function MasterControl({ account, onClose, start = 'players' }: { account: Account; onClose: () => void; start?: Tab }) {
  const [tab, setTab] = useState<Tab>(start);
  const [users, setUsers] = useState<User[] | null>(null);
  const [acts, setActs] = useState<Act[] | null>(null);
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [who, setWho] = useState('');                      // activity of one user ('' = everyone)
  const [msg, setMsg] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [temp, setTemp] = useState<{ name: string; password: string } | null>(null);
  const [renaming, setRenaming] = useState<{ uid: string; name: string } | null>(null);
  const [made, setMade] = useState<Invite | null>(null);
  const [uses, setUses] = useState('1'), [days, setDays] = useState('7'), [note, setNote] = useState('');
  const [mp, setMp] = useState<{ mp: MpPublic | null; clock: MpClock | null; made: number; standings?: { uid: string; name: string; equity: number; trades: number }[] } | null>(null);
  const [mpName, setMpName] = useState(''), [mpStart, setMpStart] = useState(''), [mpPrice, setMpPrice] = useState('24000');
  const dlg = useRef<HTMLDivElement>(null);
  const gate = account.gate;

  const fail = (e: unknown) => setMsg((e as Error).message || String(e));
  const loadUsers = () => gate.call<{ users: User[] }>('adminUsers').then(r => setUsers(r.users)).catch(fail);
  const loadActs = (uid = who) => gate.call<{ items: Act[] }>('adminActivity', { uid: uid || undefined, limit: 200 }).then(r => setActs(r.items)).catch(fail);
  const loadInvites = () => gate.call<{ invites: Invite[] }>('adminInvites').then(r => setInvites(r.invites)).catch(fail);
  const loadMp = () => gate.call<{ mp: MpPublic | null; clock: MpClock | null; made: number; standings?: { uid: string; name: string; equity: number; trades: number }[] }>('adminMp').then(r => {
    setMp(r);
    if (!mpStart) { const t = new Date(); setMpStart(new Date(t.getTime() - t.getTimezoneOffset() * 60_000 + (t.getHours() * 60 + t.getMinutes() >= 555 ? 86_400_000 : 0)).toISOString().slice(0, 10)); }
  }).catch(e => { if ((e as { code?: string }).code === 'bad_request') setMsg('Multiplayer needs the new gatekeeper (server/Code.gs, Darbaan 3 with Multiplayer).'); else fail(e); });
  const startMp = async (replace: boolean) => {
    setMsg(null);
    try { await gate.call('adminMpStart', { name: mpName, start: mpStart, price: Number(mpPrice.replace(/[,\s]/g, '')) || 24000, replace }); setMsg('The Multiplayer market is set. Players switch to MULTI in the top bar.'); await loadMp(); }
    catch (e) { fail(e); }
  };
  useEffect(() => { void loadUsers(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (tab === 'activity') void loadActs(); if (tab === 'invites' && !invites) void loadInvites(); if (tab === 'multi') void loadMp(); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { dlg.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);

  const act = async (op: string, body: Record<string, unknown>, done: string) => {
    setMsg(null);
    try { const r = await gate.call<Record<string, unknown>>(op, body); setMsg(done); await loadUsers(); return r; } catch (e) { fail(e); return null; }
  };
  const players = (users || []).filter(u => u.role === 'player');
  const site = typeof location !== 'undefined' ? location.origin + location.pathname : '';
  const shareText = (c: string) => `Join my MAARG trading terminal (simulated money): ${site} · Invite code: ${c}`;
  const copy = async (text: string, done: string) => { try { await navigator.clipboard.writeText(text); setMsg(done); } catch { setMsg('Could not copy here. Select the text and copy it.'); } };

  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog wide" role="dialog" aria-modal="true" aria-label="Master Control" tabIndex={-1} ref={dlg}>
        <div className="dialog-head"><h2>Master Control</h2><span className="muted small mc-sub">Only you see this. {players.length} player{players.length === 1 ? '' : 's'}.</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close Master Control">×</button></div>
        <div className="dialog-body">
          <nav className="side-tabs" role="tablist" aria-label="Master Control sections">
            {([['players', 'Players'], ['activity', 'Activity'], ['invites', 'Invite codes'], ['multi', 'Multiplayer']] as [Tab, string][]).map(([id, label]) =>
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { setTab(id); setMsg(null); setAsk(null); }}>{label}</button>)}
          </nav>
          <div className="tab-body">
            {ask && (
              <div className="mc-ask" role="alertdialog" aria-label="Confirm">
                <span>{ask.text}</span>
                <button className="btn danger" onClick={() => { const a = ask; setAsk(null); void a.run(); }}>{ask.yes}</button>
                <button className="btn" onClick={() => setAsk(null)}>Cancel</button>
              </div>)}
            {temp && (
              <div className="mc-temp" role="status">
                <span>New temporary password for <b>{temp.name}</b>: <code className="mono">{temp.password}</code></span>
                <button className="btn small" onClick={() => void copy(temp.password, 'Password copied.')}>Copy</button>
                <button className="btn small" onClick={() => setTemp(null)}>Done</button>
                <p className="note tight">Give it to {temp.name} privately. All their devices were signed out; they choose a new password after signing in. It is shown only now.</p>
              </div>)}

            {tab === 'players' && (<>
              {!users ? <p className="note">Loading…</p> : !players.length
                ? <p className="note">No players yet. Make an invite code (Invite codes) and send it with the website link.</p>
                : (
                  <div className="table-box">
                    <table className="mc-table">
                      <thead><tr><th scope="col">Name</th><th scope="col">User ID</th><th scope="col">Joined</th><th scope="col">Last used</th><th scope="col">Devices</th><th scope="col">Status</th><th scope="col"><span className="sr">Actions</span></th></tr></thead>
                      <tbody>{players.map(u => (
                        <tr key={u.uid} className={u.disabled ? 'off' : ''}>
                          <th scope="row">{renaming?.uid === u.uid
                            ? <form className="mc-rename" onSubmit={e => { e.preventDefault(); const r = renaming; setRenaming(null); void act('adminRename', { uid: u.uid, name: r.name }, `${u.name} is now ${r.name.trim()}.`); }}>
                                <input aria-label={`New name for ${u.name}`} value={renaming.name} maxLength={24} autoFocus onChange={e => setRenaming({ uid: u.uid, name: e.target.value })} />
                                <button className="btn small primary" type="submit">Save</button><button className="btn small" type="button" onClick={() => setRenaming(null)}>Cancel</button>
                              </form>
                            : u.name}</th>
                          <td className="mono">{u.id}</td><td>{dayOf(u.created)}</td><td>{when(u.lastSeen)}</td><td className="mono">{u.devices}</td>
                          <td>{u.disabled ? <span className="tag dn">Disabled</span> : u.mustChange ? <span className="tag warn">New password given</span> : u.devices ? <span className="tag up">Signed in</span> : <span className="tag">Signed out</span>}</td>
                          <td className="mc-actions">
                            <button className="btn small" disabled={!u.devices} onClick={() => setAsk({ text: `Sign ${u.name} out of all ${u.devices} device${u.devices === 1 ? '' : 's'}?`, yes: 'Yes, sign out', run: async () => { await act('adminSignOut', { uid: u.uid }, `${u.name} was signed out.`); } })}>Sign out</button>
                            <button className="btn small" onClick={() => u.disabled
                              ? void act('adminDisable', { uid: u.uid, disabled: false }, `${u.name} can sign in again.`)
                              : setAsk({ text: `Disable ${u.name}? They are signed out and cannot sign in until you enable them. Their data stays.`, yes: 'Yes, disable', run: async () => { await act('adminDisable', { uid: u.uid, disabled: true }, `${u.name} is disabled.`); } })}>{u.disabled ? 'Enable' : 'Disable'}</button>
                            <button className="btn small" onClick={() => setAsk({ text: `Reset ${u.name}'s password? A new temporary password is shown once, and all their devices are signed out.`, yes: 'Yes, reset', run: async () => { const r = await act('adminResetPassword', { uid: u.uid }, `${u.name}'s password was reset.`); if (r && typeof r.password === 'string') setTemp({ name: u.name, password: r.password }); } })}>Reset password</button>
                            <button className="btn small" onClick={() => setRenaming({ uid: u.uid, name: u.name })}>Rename</button>
                            <button className="btn small" onClick={() => { setWho(u.uid); setTab('activity'); void loadActs(u.uid); }}>Activity</button>
                          </td>
                        </tr>))}
                      </tbody>
                    </table>
                  </div>)}
              <p className="note">You are the organizer ({account.profile.name}). Nobody can sign you out, disable you or change your password from here; wrong passwords at your user ID lock only your sign-in page for 15 minutes, never a device that is already signed in.</p>
            </>)}

            {tab === 'activity' && (<>
              <div className="row-gap tight">
                <label className="mc-filter">Show
                  <select value={who} onChange={e => { setWho(e.target.value); void loadActs(e.target.value); }}>
                    <option value="">Everyone</option>
                    {(users || []).map(u => <option key={u.uid} value={u.uid}>{u.name}{u.role === 'admin' ? ' (you)' : ''}</option>)}
                  </select>
                </label>
                <button className="btn small" onClick={() => void loadActs()}>Refresh</button>
              </div>
              {!acts ? <p className="note">Loading…</p> : !acts.length ? <p className="note">Nothing yet.</p> : (
                <ol className="mc-log">
                  {acts.map((a, i) => (
                    <li key={a.t + ':' + i}><span className="mono muted">{when(a.t)}</span><b>{a.name || a.id}</b><span>{a.event}</span>{a.detail && <span className="muted">{a.detail}</span>}</li>))}
                </ol>)}
              <p className="note">Kept: the last 5,000 events. Sign-ins, sign-outs, devices, name and password changes, wrong-password lock-outs and your Master Control actions. Opening the terminal is noted at most every 10 minutes per device.</p>
            </>)}

            {tab === 'invites' && (<>
              <h3>New invite code</h3>
              <div className="row-gap tight mc-new">
                <label className="field">Who is it for (note)<input value={note} maxLength={40} onChange={e => setNote(e.target.value)} placeholder="e.g. Rahul" /></label>
                <label className="field narrow">Uses<input inputMode="numeric" value={uses} onChange={e => setUses(e.target.value.replace(/\D/g, '').slice(0, 2))} /></label>
                <label className="field narrow">Valid for (days)<input inputMode="numeric" value={days} onChange={e => setDays(e.target.value.replace(/\D/g, '').slice(0, 2))} /></label>
                <button className="btn primary" onClick={async () => {
                  setMsg(null); setMade(null);
                  try { const r = await gate.call<{ invite: Invite }>('adminInviteCreate', { max: Number(uses) || 1, days: Number(days) || 7, note }); setMade(r.invite); setNote(''); await loadInvites(); }
                  catch (e) { fail(e); }
                }}>Create code</button>
              </div>
              {made && (
                <div className="mc-temp" role="status">
                  <span>Invite code <code className="mono big">{made.code}</code> · {made.max} use{made.max === 1 ? '' : 's'} · until {dayOf(made.until)}</span>
                  <button className="btn small" onClick={() => void copy(shareText(made.code), 'Message with link and code copied.')}>Copy message</button>
                  <p className="note tight">Send them the message: the website link and this code. They choose their own user ID, display name and password.</p>
                </div>)}
              <h3>Codes</h3>
              {!invites ? <p className="note">Loading…</p> : !invites.length ? <p className="note">No codes yet.</p> : (
                <div className="table-box">
                  <table className="mc-table">
                    <thead><tr><th scope="col">Code</th><th scope="col">For</th><th scope="col">Used</th><th scope="col">Valid until</th><th scope="col">Status</th><th scope="col"><span className="sr">Actions</span></th></tr></thead>
                    <tbody>{invites.map(v => (
                      <tr key={v.code} className={v.live ? '' : 'off'}>
                        <th scope="row" className="mono">{v.code}</th><td>{v.note || '–'}</td><td className="mono">{v.used}/{v.max}</td><td>{dayOf(v.until)}</td>
                        <td>{v.live ? <span className="tag up">Open</span> : <span className="tag">{v.used >= v.max ? 'Used up' : 'Expired'}</span>}</td>
                        <td className="mc-actions">
                          {v.live && <button className="btn small" onClick={() => void copy(shareText(v.code), 'Message with link and code copied.')}>Copy message</button>}
                          <button className="btn small" onClick={async () => { try { await gate.call('adminInviteRevoke', { code: v.code }); setMsg(`${v.code} removed.`); await loadInvites(); } catch (e) { fail(e); } }}>Remove</button>
                        </td>
                      </tr>))}
                    </tbody>
                  </table>
                </div>)}
              <p className="note">Sign-up needs an open code. 5 wrong codes lock sign-up for 15 minutes. Up to 100 players.</p>
            </>)}
            {tab === 'multi' && (<>
              <h3>Multiplayer market</h3>
              {!mp ? <p className="note">Loading…</p> : mp.mp ? (
                <dl className="kv mc-kv">
                  <dt>Competition</dt><dd>{mp.mp.name || '(no name)'} <span className={'tag ' + (mp.mp.on ? 'up' : '')}>{mp.mp.on ? 'Running' : 'Stopped'}</span></dd>
                  <dt>First day</dt><dd className="mono">{mp.mp.start}</dd>
                  <dt>Start price</dt><dd className="mono">{mp.mp.price0.toLocaleString('en-IN')}</dd>
                  <dt>Capital each</dt><dd className="mono">{inr(mp.mp.capital)}</dd>
                  <dt>Market now</dt><dd>{mp.clock ? ({ not_started: 'Not started yet', pre: 'Before 09:15', open: 'Open', closed: 'Closed for today', holiday: 'Closed (holiday or weekend)' }[mp.clock.status]) : '–'}{mp.clock?.next ? ` · next session ${mp.clock.next}` : ''}</dd>
                  <dt>Days made</dt><dd className="mono">{mp.made}</dd>
                </dl>) : <p className="note">No Multiplayer market yet.</p>}
              {mp?.mp && mp.standings && mp.standings.length > 0 && (<>
                <h3>Standings</h3>
                <div className="table-box">
                  <table className="mc-table">
                    <thead><tr><th scope="col">#</th><th scope="col">Name</th><th scope="col">Equity (after charges)</th><th scope="col">P&amp;L</th><th scope="col">Orders</th><th scope="col"><span className="sr">Activity</span></th></tr></thead>
                    <tbody>{mp.standings.map((x, i) => (
                      <tr key={x.uid}><td className="mono">{i + 1}</td><th scope="row">{x.name}</th><td className="mono">{inr(x.equity)}</td>
                        <td className={'mono ' + (x.equity >= mp.mp!.capital ? 'up' : 'dn')}>{(x.equity >= mp.mp!.capital ? '+' : '−') + inr(Math.abs(x.equity - mp.mp!.capital))}</td>
                        <td className="mono">{x.trades}</td>
                        <td><button className="btn small" onClick={() => { setWho(x.uid); setTab('activity'); void loadActs(x.uid); }}>Activity</button></td></tr>))}
                    </tbody>
                  </table>
                </div>
                <div className="row-gap tight"><button className="btn small" onClick={() => void loadMp()}>Refresh</button></div>
              </>)}
              {mp?.mp?.on && <div className="row-gap"><button className="btn danger" onClick={() => setAsk({ text: 'Stop the Multiplayer market? Players can no longer open it. A new one can be started later.', yes: 'Yes, stop', run: async () => { try { await gate.call('adminMpStop'); setMsg('Stopped.'); await loadMp(); } catch (e) { fail(e); } } })}>Stop</button></div>}
              <h3>{mp?.mp?.on ? 'Start a new one instead' : 'Start'}</h3>
              <div className="row-gap tight mc-new">
                <label className="field">Name<input value={mpName} maxLength={40} onChange={e => setMpName(e.target.value)} placeholder="e.g. December Cup" /></label>
                <label className="field narrow">First day<input type="date" value={mpStart} onChange={e => setMpStart(e.target.value)} /></label>
                <label className="field narrow">Start price<input inputMode="numeric" value={mpPrice} onChange={e => setMpPrice(e.target.value)} /></label>
                <button className="btn primary" onClick={() => mp?.mp?.on
                  ? setAsk({ text: 'Replace the running market? Its days stay in the spreadsheet, but players move to the new market.', yes: 'Yes, start the new one', run: () => startMp(true) })
                  : void startMp(false)}>Start</button>
              </div>
              <p className="note">Real Indian clock: Mon–Fri 09:15–15:30 IST, closed on NSE holidays, at real speed. Every player gets {inr(500000)} and the same market; the gatekeeper makes each day from a secret number and sends only what has already happened, so nobody (you included) sees a price before it comes. If the first day is today, the market opens at 09:15 (or at once, when it is already later).</p>
            </>)}
            <p className="note" role="status" aria-live="polite">{msg}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
