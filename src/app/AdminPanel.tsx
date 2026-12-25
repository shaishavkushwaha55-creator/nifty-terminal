// What an admin of a competition has of the Master's work (0.56.0): the button "Admin" in the line over the chart, and the same in the window of the competition. It shows only
// the controls that the Master handed to him; the server checks every one of them again.
import { useEffect, useState } from 'react';
import { moneyText } from '../core/money';
import { askArena, sendArena, type ArenaFeed, type Hello, type View, type Waiting } from '../core/arena/ArenaFeed';
import { daysTake, type Reply, type Row, type Status } from '../core/arena/host';
import { SCREEN } from '../core/arena/world';
import { CONTROLS, CONTROL_LIST, ROLES, ROLE_LIST, SPEEDS, type Control, type Role } from '../core/arena/rules';
import { defOfCup } from '../core/markets';
import type { Gateway } from '../core/storage/Gateway';
import { inrWords, sgn } from './format';
import { Drop } from './MarketMenu';

interface Desk { adm: Control[]; st: Status; speed: number; real: boolean; /** minutes of a market day */ day: number; players: number; role: Role; /** his own uid */ me: string; rows: Row[]; asks: Waiting[]; caps?: Record<Role, number>; send: (m: Record<string, unknown>) => Promise<Reply> }
interface Question { at: Control; text: string; yes: string; m: Record<string, unknown> }
const an = (r: Role) => (/^[AEIOU]/.test(ROLES[r].name) ? 'an ' : 'a ') + ROLES[r].name;

export function AdminPanel({ d }: { d: Desk }) {
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<Reply | null>(null), [sure, setSure] = useState<Question | null>(null), [role, setRole] = useState<Role | ''>(''), [out, setOut] = useState(''), has = (c: Control) => d.adm.includes(c), over = d.st === 'ended';
  const act = async (m: Record<string, unknown>) => { if (busy) return; setBusy(true); setMsg(null); setSure(null); const r = await d.send(m); setBusy(false); setMsg(r); if (r.ok) { setRole(''); setOut(''); } };
  const question = () => (sure ? <div className="ad-sure" role="alertdialog" aria-label="Confirm"><span>{sure.text}</span><button type="button" className="btn small danger" disabled={busy} onClick={() => void act(sure.m)}>{sure.yes}</button><button type="button" className="btn small" onClick={() => setSure(null)}>Cancel</button></div> : null);
  useEffect(() => { if (!msg?.ok) return; const t = setTimeout(() => setMsg(null), 7000); return () => clearTimeout(t); }, [msg]);
  const cap = (r: Role) => (d.caps ? ` with ${inrWords(d.caps[r])}` : ''), list = d.rows.filter(r => !r.out && !r.adm && r.uid !== d.me), who = list.find(r => r.uid === out), n = d.players;
  if (over) return <p className="note">This competition is over.</p>;
  return (<div className="ad">
    {has('speed') && <section><h3>Speed</h3>{d.real ? <p className="note tight">It follows the real market, always at real speed.</p> : <><div className="seg" role="group" aria-label="Speed for all players">{SPEEDS.map(x => <button key={x} type="button" className={d.speed === x ? 'on' : ''} aria-pressed={d.speed === x} disabled={busy} onClick={() => void act({ a: 'speed', x })}>{x}x</button>)}</div><small className="muted">One market day takes {daysTake(d.speed, d.day)}, for all players.</small></>}</section>}
    {has('open') && <section><h3>Market</h3>{d.real && d.st !== 'lobby' ? <p className="note tight">It opens and closes by itself, with the real market.</p> : sure?.at === 'open' ? question() : <>{d.st === 'live' ? <button type="button" className="btn small" disabled={busy} onClick={() => setSure({ at: 'open', text: `Close the market for ${n === 1 ? 'everybody' : `all ${n} players`}? Positions, orders and the clock wait.`, yes: 'Yes, close', m: { a: 'pause' } })}>Close market</button> : <button type="button" className="btn small primary" disabled={busy} onClick={() => void act({ a: d.st === 'lobby' ? 'start' : 'resume' })}>Open market</button>}<small className="muted">{d.st === 'live' ? 'It is open.' : d.st === 'lobby' ? 'It has not opened yet.' : 'It is closed for everybody.'}</small></>}</section>}
    {has('role') && <section><h3>Your role</h3>{sure?.at === 'role' ? question() : <><select aria-label="Your new role" value={role} disabled={busy} onChange={e => setRole(e.target.value as Role)}><option value="" disabled>{ROLES[d.role].name} now. Change to…</option>{ROLE_LIST.filter(r => r !== d.role).map(r => <option key={r} value={r}>{ROLES[r].name}{d.caps ? `, ${inrWords(d.caps[r])}` : ''}</option>)}</select>
      {role ? <><button type="button" className="btn small primary" disabled={busy} onClick={() => setSure({ at: 'role', text: `You become ${an(role)}${cap(role)}. Your open positions are closed at market and your result starts again from zero.`, yes: 'Yes, change it', m: { a: 'assign', uid: d.me, role } })}>Change</button><small className="muted">{ROLES[role].what}</small></> : <small className="muted">The other players do not see which role you have.</small>}</>}</section>}
    {has('let') && <section><h3>Requests{d.asks.length > 0 && <> <span className="cp-n">{d.asks.length}</span></>}</h3>{!d.asks.length ? <p className="note tight">None waiting.</p> : <ul className="ac-list">{d.asks.map(a => <li key={a.uid}><div><b>{a.name}</b> <span className="mono muted">{a.lid}</span><br /><small className="muted">{a.inside ? `asks for the role ${ROLES[a.role].name}` : `wants to join as ${an(a.role)}`}{a.was != null ? `, was in before: ${sgn(a.was)}%` : ''}</small></div>
      <div className="row-gap tight"><button type="button" className="btn small primary" disabled={busy} title={`${ROLES[a.role].name}${cap(a.role)}`} onClick={() => void act({ a: 'approve', uid: a.uid, role: a.role })}>{a.inside ? 'Give it' : a.role === 'retail' ? 'Let in' : `As ${ROLES[a.role].name}`}</button>{!a.inside && a.role !== 'retail' && <button type="button" className="btn small" disabled={busy} onClick={() => void act({ a: 'approve', uid: a.uid, role: 'retail' })}>As Retail trader</button>}<button type="button" className="btn small" disabled={busy} onClick={() => void act({ a: 'reject', uid: a.uid })}>Turn down</button></div></li>)}</ul>}</section>}
    {has('remove') && <section><h3>Remove a player</h3>{sure?.at === 'remove' ? question() : list.length ? <><select aria-label="Player to remove" value={out} disabled={busy} onChange={e => setOut(e.target.value)}><option value="" disabled>Choose a player</option>{list.map(r => <option key={r.uid} value={r.uid}>{r.name}</option>)}</select>{who && <button type="button" className="btn small danger" disabled={busy} onClick={() => setSure({ at: 'remove', text: `Remove ${who.name}? The positions are closed at market. ${who.name} can only come back when the request to join is approved.`, yes: 'Yes, remove', m: { a: 'remove', uid: who.uid } })}>Remove…</button>}</> : <p className="note tight">Nobody you could remove.</p>}</section>}
    {(busy || msg?.msg) && <p className={'note tight ' + (busy ? '' : msg!.ok ? 'ok-note' : 'err')} role="status">{busy ? 'Saving…' : moneyText(msg!.msg!)}</p>}
  </div>);
}
/** In the line over the chart. */
export function AdminButton({ feed }: { feed: ArenaFeed }) {
  const adm = feed.adm, v = feed.view, n = adm.includes('let') ? v.asks?.length ?? 0 : 0; if (!adm.length) return null;
  return (<Drop kind="dialog" className="btn small ad-btn" name={n ? `Admin (${n})` : 'Admin'} label={n ? `Admin, ${n} request${n === 1 ? '' : 's'} waiting` : 'Admin'} title="The controls that the Master gave you" menu="Your admin controls">{() => <>
    <h2>You are an admin of {v.name}</h2><AdminPanel d={{ adm, st: v.st, speed: v.speed, real: feed.real, day: feed.W.DAY, players: v.players, role: feed.acct?.role ?? 'retail', me: feed.uid, rows: feed.rows, asks: v.asks ?? [], caps: v.caps, send: m => feed.send(m) as Promise<Reply> }} /></>}</Drop>);
}
/** In the window of the competition, also while another market is on the screen. */
export function AdminBox({ gate, h, me, onCups }: { gate: Gateway; h: Hello; me: string; onCups: (l: Hello[]) => void }) {
  const [v, setV] = useState<View | null>(null), cur = { G: -2, ver: -2, fn: 1e9, bn: -1, mk: SCREEN }, adm = h.me?.adm ?? [], take = (r: { cups: Hello[]; view?: View | null }) => { onCups(r.cups); if (r.view) setV(o => ({ ...o, ...r.view!, board: r.view!.board ?? o?.board })); };
  useEffect(() => { let on = true, t: ReturnType<typeof setTimeout>; setV(null); const loop = async () => { try { const r = await askArena(gate, { cur, c: h.id }, 15_000); if (on) take(r); } catch { /* the next try */ } if (on) t = setTimeout(loop, 4000); }; void loop(); return () => { on = false; clearTimeout(t); }; }, [gate, h.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (<section className="comp-box ad-box"><h3>You are an admin here</h3>{!v ? <p className="note">Loading…</p> : <AdminPanel d={{ adm, st: v.st, speed: v.speed, real: h.hours === 'real', day: defOfCup(h).minutes, players: v.players, role: h.me!.role, me, rows: v.board ?? [], asks: v.asks ?? [], caps: v.caps, send: async m => { try { const r = await sendArena(gate, m, { cur, c: h.id }); take(r); return r.r ?? { ok: false, msg: 'No answer. Try again.' }; } catch (e) { return { ok: false, msg: (e as Error).message }; } } }} />}</section>);
}

/** Master Control: which controls this player gets. */
export function AdminForm({ name, adm, busy, onSave }: { name: string; adm: Control[]; busy: boolean; onSave: (can: Control[]) => void }) {
  const [can, setCan] = useState<Control[]>(adm.length ? adm : ['speed', 'role']), same = can.join() === adm.join(), put = (c: Control, on: boolean) => setCan(CONTROL_LIST.filter(x => (x === c ? on : can.includes(x))));
  return (<form className="ad-form" onSubmit={e => { e.preventDefault(); if (!same) onSave(can); }}><p>{adm.length ? `${name} is an admin of this competition with these controls:` : `Make ${name} an admin of this competition. Which controls?`}</p>
    {CONTROL_LIST.map(c => <label key={c} className="check"><input type="checkbox" checked={can.includes(c)} disabled={busy} onChange={e => put(c, e.target.checked)} /> <span><b>{CONTROLS[c].name}</b><small className="muted">{CONTROLS[c].what}</small></span></label>)}
    <p className="note tight">Capital, charges, the code and the end stay with you. All players read in the news who is an admin.</p>
    <div className="row-gap tight"><button type="submit" className="btn small primary" disabled={busy || same || (!can.length && !adm.length)}>{!adm.length ? 'Make admin' : can.length ? 'Save' : 'Take all back'}</button>{adm.length > 0 && can.length > 0 && <button type="button" className="btn small" disabled={busy} onClick={() => onSave([])}>Not an admin any more</button>}</div></form>);
}
