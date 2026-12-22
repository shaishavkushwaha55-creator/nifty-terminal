// Master Control › Competition (0.30.0): create a competition, start, pause, resume and end it, set its speed, answer requests, give
// roles and capital, and see every player. The server checks every request again: only the owner's sign-in can use them.
import { RatesEditor } from './Charges';
import { SizeEditor } from './Market';
import { useCallback, useEffect, useRef, useState, useId } from 'react';
import { askArena, sendArena, type Hello, type MasterView } from '../core/arena/ArenaFeed';
import type { Reply, Row } from '../core/arena/host';
import { daysTake } from '../core/arena/host';
import { ROLES, ROLE_LIST, SPEEDS, type Role } from '../core/arena/rules';
import type { Gateway } from '../core/storage/Gateway';
import { Flows, Ranking } from './Arena';
import { inviteLink } from './Invites';
import { inr, inrWords, sgn } from './format';

interface Person { uid: string; id: string; name: string; role: string; disabled: boolean }
interface Props { gate: Gateway; users: Person[]; me: { uid: string; name: string }; onHello: (h: Hello | null) => void; onOpen: () => void; onCopy: (text: string, done: string) => void }
type Ask = { text: string; yes: string; run: () => void } | null;
const num = (s: string) => Number(s.replace(/[,\s₹]/g, '')), STATE = { lobby: 'Not open yet', live: 'Running', paused: 'Market closed', ended: 'Over' } as const;

export function ArenaControl({ gate, users, me, onHello, onOpen, onCopy }: Props) {
  const [hello, setHello] = useState<Hello | null | undefined>(undefined), [m, setM] = useState<MasterView | null>(null), [rows, setRows] = useState<Row[]>([]), [flows, setFlows] = useState<{ k: string; name: string; v: number }[]>([]), [pot, setPot] = useState<[number, number | null]>();
  const [msg, setMsg] = useState<Reply | null>(null), [busy, setBusy] = useState(false), [ask, setAsk] = useState<Ask>(null), [make, setMake] = useState(false), [limit, setLimit] = useState<number | null | undefined>(undefined), alive = useRef(true);
  const take = useCallback((r: { hello: Hello | null; view?: { master?: MasterView; board?: Row[]; flows?: { k: string; name: string; v: number }[]; pot?: [number, number | null] } | null }) => {
    if (!alive.current) return; setHello(r.hello); onHello(r.hello); if (r.view?.master) setM(r.view.master); if (r.view?.board) setRows(r.view.board); if (r.view?.flows) { setFlows(r.view.flows); setPot(r.view.pot); } if (!r.hello) setM(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const CUR = { G: -2, ver: -2, fn: 1e9, bn: -1 };
  useEffect(() => { alive.current = true; let t: ReturnType<typeof setTimeout> | null = null; const loop = async () => { try { take(await askArena(gate, { cur: CUR }) as never); } catch (e) { setMsg({ ok: false, msg: (e as Error).message }); setHello(h => h ?? null); } if (alive.current) t = setTimeout(loop, 4000); }; void loop(); return () => { alive.current = false; if (t) clearTimeout(t); }; }, [gate]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (body: Record<string, unknown>): Promise<boolean> => { if (busy) return false; setBusy(true); setMsg(null); try { const r = await sendArena(gate, body, { cur: CUR }); take(r as never); setMsg(r.r ?? null); return !!r.r?.ok; } catch (e) { setMsg({ ok: false, msg: (e as Error).message }); return false; } finally { setBusy(false); } };

  useEffect(() => { if (!msg?.ok) return; const x = setTimeout(() => setMsg(null), 8000); return () => clearTimeout(x); }, [msg]);
  if (hello === undefined) return <p className="note">Loading…</p>;
  const h = hello, on = !!h && h.st !== 'ended';
  const share = m && h ? `Join "${h.name}" on MAARG, a trading competition with simulated money: ${inviteLink(m.code)}\nThe link brings the code ${m.code} along. New here: create your account. Have one already: sign in, press the competition's name at the top and enter the code.` : '';
  const known = new Set(m?.players.filter(p => !p.out).map(p => p.uid) ?? []);
  return (
    <>
    <div className="mc-top">
      {ask && <div className="mc-ask" role="alertdialog" aria-label="Confirm"><span>{ask.text}</span><button className="btn danger" onClick={() => { const a = ask; setAsk(null); a.run(); }}>{ask.yes}</button><button className="btn" onClick={() => setAsk(null)}>Cancel</button></div>}
      {msg && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{msg.msg}</p>}
    </div>
    <div className="ac">
      {(!on || make) ? <Create busy={busy} onCreate={async b => { const ok = await act({ a: 'create', ...b }); if (ok) setMake(false); }} /> : h && m && (<>
        <section className="ac-now">
          <div className="ac-line"><h3>{h.name}</h3><span className={'pill ' + (h.st === 'live' ? 'open' : 'closed')}>{STATE[h.st]}</span><span className="muted small">{h.players} player{h.players === 1 ? '' : 's'} · {h.st === 'lobby' ? 'day 1 begins at 09:15 when you open it' : `market day ${h.day || 1}${h.days ? ' of ' + h.days : ''}`}</span></div>
          <div className="row-gap tight ac-buttons">
            {h.st === 'lobby' && <button className="btn primary big" disabled={busy} onClick={() => void act({ a: 'start' })}>Open market</button>}
            {h.st === 'live' && <button className="btn" disabled={busy} onClick={() => void act({ a: 'pause' })}>Close market</button>}
            {h.st === 'paused' && <button className="btn primary" disabled={busy} onClick={() => void act({ a: 'resume' })}>Open market</button>}
            <button className="btn" onClick={onOpen}>Go to the market</button>
            <button className="btn danger" disabled={busy} onClick={() => setAsk({ text: `End "${h.name}" for everybody? Open positions are closed at the last price and the ranking becomes final. This cannot be undone.`, yes: 'Yes, end it', run: () => void act({ a: 'end' }) })}>End…</button>
          </div>
          <div className="ac-speed"><span>Speed</span><div className="seg" role="group" aria-label="Speed">{SPEEDS.map(x => <button key={x} className={h.speed === x ? 'on' : ''} aria-pressed={h.speed === x} disabled={busy} onClick={() => void act({ a: 'speed', x })}>{x}x</button>)}</div><small className="muted">one market day takes {daysTake(h.speed)}{h.speed >= 5 ? '; prices move between a click and its fill' : ''}</small></div>
          <p className="note tight">Open and Close work for all players in the same moment. While it is closed, positions, orders and the clock wait.</p>
          <div className="ac-limit"><EndRule key={h.id + h.days} start={h.days} onChange={setLimit} />{limit !== undefined && limit !== h.days && <button className="btn small primary" disabled={busy || limit == null} onClick={() => void act({ a: 'conf', days: limit }).then(ok => { if (ok) setLimit(undefined); })}>Save the end</button>}{limit === null && <small className="err">1 to 250 market days.</small>}</div>
          {m.timer != null && <label className="check"><input type="checkbox" checked={m.timer} disabled={busy} onChange={e => void act({ a: 'conf', timer: e.target.checked })} /> Timer between market days: closed for one minute after 15:30. Without it the next day opens at once</label>}
          {m.range != null && <OrderRange key={m.range} start={m.range} busy={busy} onSave={range => void act({ a: 'conf', range })} />}
        </section>
        <section><h3>How players get in</h3>
          <div className="ac-code"><span>Code <code className="mono big">{m.code}</code></span><button className="btn small" onClick={() => onCopy(share, 'Message with the link and the code copied.')}>Copy message</button></div>
          <label className="check"><input type="checkbox" checked={m.codeOn} disabled={busy} onChange={e => void act({ a: 'conf', codeOn: e.target.checked })} /> Whoever has the code joins at once as a Retail trader</label>
          <label className="check"><input type="checkbox" checked={m.ask} disabled={busy} onChange={e => void act({ a: 'conf', ask: e.target.checked })} /> Players without the code may ask; you approve each one</label>
        </section>
        {m.vol && <section><h3>Size of the market</h3><SizeEditor value={m.vol} busy={busy} live="All players are told. It counts from this moment on." onSave={vol => void act({ a: 'conf', vol })} /></section>}
        {m.rates && <section><h3>Charges</h3><RatesEditor rates={m.rates} busy={busy} onSave={rates => void act({ a: 'conf', rates })} /></section>}
        <Requests m={m} busy={busy} act={act} />
        <Players m={m} busy={busy} act={act} setAsk={setAsk} />
        <AddPlayer users={users.filter(u => !u.disabled && !known.has(u.uid))} me={me} caps={m.caps} busy={busy} act={act} />
        <section><h3>Ranking</h3><Ranking rows={rows} /></section>
        <section><h3>Where the money went</h3><Flows flows={flows} pot={pot} /></section>
      </>)}
      {!on && h && rows.length > 0 && <section><h3>Last ranking: {h.name}</h3><Ranking rows={rows} /></section>}
    </div>
    </>);
}

function RoleSelect({ value, onChange, label }: { value: Role; onChange: (r: Role) => void; label: string }) { return <select aria-label={label} value={value} onChange={e => onChange(e.target.value as Role)}>{ROLE_LIST.map(r => <option key={r} value={r}>{ROLES[r].name}</option>)}</select>; }
/** Role and capital, with the capital in words, for one person. */
function Give({ start, caps, busy, label, onGive, extra }: { start: Role; caps: Record<Role, number>; busy: boolean; label: string; onGive: (role: Role, cap: number | null) => void; extra?: React.ReactNode }) {
  const [role, setRole] = useState<Role>(start), [cap, setCap] = useState(''); const c = cap ? num(cap) : caps[role];
  return (<form className="ac-give" onSubmit={e => { e.preventDefault(); onGive(role, cap ? c : null); }}><RoleSelect label="Role" value={role} onChange={r => { setRole(r); setCap(''); }} /><label><span className="sr">Capital</span><input className="mono" inputMode="numeric" value={cap} placeholder={caps[role].toLocaleString('en-IN')} onChange={e => setCap(e.target.value.replace(/[^\d,]/g, ''))} /></label><small className="muted">{Number.isFinite(c) ? inrWords(c) : ''}</small><button className="btn small primary" type="submit" disabled={busy}>{label}</button>{extra}</form>);
}
type Act = (b: Record<string, unknown>) => Promise<boolean>;
function Requests({ m, busy, act }: { m: MasterView; busy: boolean; act: Act }) {
  const want = m.players.filter(p => !p.out && p.want); if (!m.asks.length && !want.length) return <section><h3>Requests</h3><p className="note">None waiting.</p></section>;
  return (<section><h3>Requests <span className="cp-n">{m.asks.length + want.length}</span></h3><ul className="ac-list">
    {m.asks.map(a => <li key={a.uid}><div><b>{a.name}</b> <span className="mono muted">{a.lid}</span><br /><small className="muted">wants to join as {ROLES[a.role].name}{a.was != null ? `, was in before: ${sgn(a.was)}%` : ''}</small></div><Give start={a.role} caps={m.caps} busy={busy} label="Approve" onGive={(role, cap) => void act({ a: 'approve', uid: a.uid, role, ...(cap != null ? { cap } : {}) })} extra={<button type="button" className="btn small" disabled={busy} onClick={() => void act({ a: 'reject', uid: a.uid })}>Turn down</button>} /></li>)}
    {want.map(p => <li key={'w' + p.uid}><div><b>{p.name}</b> <span className="mono muted">{p.lid}</span><br /><small className="muted">is {ROLES[p.role].name}, asks for {ROLES[p.want!].name}</small></div><Give start={p.want!} caps={m.caps} busy={busy} label="Approve" onGive={(role, cap) => void act({ a: 'approve', uid: p.uid, role, ...(cap != null ? { cap } : {}) })} extra={<button type="button" className="btn small" disabled={busy} onClick={() => void act({ a: 'reject', uid: p.uid })}>Turn down</button>} /></li>)}
  </ul></section>);
}
function Players({ m, busy, act, setAsk }: { m: MasterView; busy: boolean; act: Act; setAsk: (a: Ask) => void }) {
  const [open, setOpen] = useState(''), list = m.players.slice().sort((a, b) => Number(!!a.out) - Number(!!b.out) || a.name.localeCompare(b.name));
  return (<section><h3>Players</h3>{!list.length ? <p className="note">Nobody is in yet. Send the message with the code, or add somebody below.</p> : (
    <div className="table-box"><table className="mc-table"><thead><tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Capital</th><th scope="col">Equity</th><th scope="col">Holds</th><th scope="col">Trades</th><th scope="col"><span className="sr">Actions</span></th></tr></thead><tbody>
      {list.map(p => <PlayerRow key={p.uid} p={p} m={m} open={open === p.uid} busy={busy} act={act} setAsk={setAsk} setOpen={setOpen} />)}
    </tbody></table></div>)}</section>);
}
function PlayerRow({ p, m, open, busy, act, setAsk, setOpen }: { p: MasterView['players'][number]; m: MasterView; open: boolean; busy: boolean; act: Act; setAsk: (a: Ask) => void; setOpen: (u: string) => void }) {
  const h = p.held, holds = [h.fut ? `${h.fut > 0 ? '+' : '−'}${Math.abs(h.fut)} fut` : '', h.opt ? `${h.opt} opt` : ''].filter(Boolean).join(', ') || '–';
  return (<>
    <tr className={p.out ? 'off' : ''}><th scope="row"><i className={'on-dot' + (p.on ? ' on' : '')} title={p.on ? 'Connected now' : 'Not connected'} /> {p.name}<br /><small className="mono muted">{p.lid}</small></th><td>{ROLES[p.role].name}{p.wind && <><br /><small className="muted">taken back, closing</small></>}{p.out && <><br /><small className="muted">{p.out}</small></>}</td><td className="mono">{inrWords(p.cap)}</td><td className={'mono ' + (p.eq > p.cap ? 'up' : p.eq < p.cap ? 'dn' : '')}>{inr(p.eq)}</td><td className="mono">{holds}</td><td className="mono">{p.n}</td>
      <td className="mc-actions">{!p.out && <><button className="btn small" aria-expanded={open} onClick={() => setOpen(open ? '' : p.uid)}>Role…</button><button className="btn small" disabled={busy} onClick={() => setAsk({ text: `Remove ${p.name}? The positions are closed at market. ${p.name} can only come back if you approve it.`, yes: 'Yes, remove', run: () => void act({ a: 'remove', uid: p.uid }) })}>Remove</button></>}</td></tr>
    {open && !p.out && <tr><td colSpan={7}><Give start={p.want ?? p.role} caps={m.caps} busy={busy} label="Give this role" onGive={(role, cap) => setAsk({ text: role === 'retail' && p.role !== 'retail' && (h.fut || h.opt) ? `Take the role ${ROLES[p.role].name} from ${p.name}? The panel and its open orders go. Open positions stay and can only be closed; then the Retail account starts with ${inrWords(cap ?? m.caps[role])}.` : `${p.name} becomes ${ROLES[role].name} with ${inrWords(cap ?? m.caps[role])}. Open positions are closed at market and the result starts again from zero.`, yes: role === 'retail' && p.role !== 'retail' ? 'Yes, take it back' : 'Yes, change it', run: () => { setOpen(''); void act({ a: 'assign', uid: p.uid, role, name: p.name, lid: p.lid, ...(cap != null ? { cap } : {}) }); } })} /></td></tr>}
  </>);
}
function AddPlayer({ users, me, caps, busy, act }: { users: Person[]; me: { uid: string; name: string }; caps: Record<Role, number>; busy: boolean; act: Act }) {
  const [uid, setUid] = useState(''), pick = users.find(u => u.uid === (uid || users[0]?.uid)); if (!users.length) return null;
  return (<section><h3>Add somebody directly</h3><div className="ac-add"><select aria-label="Person" value={pick?.uid ?? ''} onChange={e => setUid(e.target.value)}>{users.map(u => <option key={u.uid} value={u.uid}>{u.uid === me.uid ? `Me (${u.name})` : `${u.name} (${u.id})`}</option>)}</select>
    {pick && <Give key={pick.uid} start="retail" caps={caps} busy={busy} label="Add" onGive={(role, cap) => void act({ a: 'assign', uid: pick.uid, name: pick.name, lid: pick.id, role, ...(cap != null ? { cap } : {}) })} />}</div></section>);
}

/** When it ends (0.33.1): after so many market days, or never by itself. Gives null while the number is not possible. */
/** How deep a market order reaches into the book at once (0.36.0). It never stops an order: the rest follows a moment later. */
function OrderRange({ start, busy, onSave }: { start: number; busy: boolean; onSave: (n: number) => void }) {
  const [v, setV] = useState(String(start)), n = Number(v), ok = v !== '' && n >= 1 && n <= 100;
  return (<form className="ac-range" onSubmit={e => { e.preventDefault(); if (ok) onSave(n); }}><label>A market order takes the best <input className="mono" inputMode="numeric" value={v} aria-label="Prices a market order takes at once" onChange={e => setV(e.target.value.replace(/\D/g, '').slice(0, 3))} /> price{n === 1 ? '' : 's'} at once, the rest a moment later</label>{ok && n !== start && <button className="btn small primary" type="submit" disabled={busy}>Save</button>}{!ok && <small className="err">1 to 100.</small>}</form>);
}
function EndRule({ start, onChange }: { start: number; onChange: (days: number | null) => void }) {
  const [limit, setLimit] = useState(start > 0), [text, setText] = useState(String(start || 5)), name = useId();
  const n = Number(text), ok = Number.isInteger(n) && n >= 1 && n <= 250, say = (l: boolean, t: string) => { const x = Number(t); onChange(!l ? 0 : Number.isInteger(x) && x >= 1 && x <= 250 ? x : null); };
  return (<fieldset className="end-rule"><legend>Ends</legend>
    <label className="check"><input type="radio" name={name} checked={!limit} onChange={() => { setLimit(false); say(false, text); }} /> No end: I end it myself</label>
    <label className="check"><input type="radio" name={name} checked={limit} onChange={() => { setLimit(true); say(true, text); }} /> After <input className="mono" inputMode="numeric" aria-label="Market days" value={text} aria-invalid={limit && !ok} onFocus={() => { if (!limit) { setLimit(true); say(true, text); } }} onChange={e => { const t = e.target.value.replace(/\D/g, '').slice(0, 3); setText(t); setLimit(true); say(true, t); }} /> market day{n === 1 ? '' : 's'}</label>
  </fieldset>);
}

function Create({ busy, onCreate }: { busy: boolean; onCreate: (b: Record<string, unknown>) => Promise<void> }) {
  const [name, setName] = useState(''), [price, setPrice] = useState('24000'), [speed, setSpeed] = useState(1), [days, setDays] = useState<number | null>(0), [mine, setMine] = useState<Role | 'none'>('retail'), [more, setMore] = useState(false), [caps, setCaps] = useState<Partial<Record<Role, string>>>({}), [codeOn, setCodeOn] = useState(true), [askOn, setAskOn] = useState(true);
  const p = num(price), bad = name.trim().length < 2 ? 'Give it a name.' : !(p >= 1000 && p <= 200000) ? 'Start price: 1,000 to 2,00,000.' : days == null ? 'Day limit: 1 to 250 market days.' : null, send = (go: boolean) => void onCreate({ name: name.trim(), price: p, speed, days: days ?? 0, myRole: mine, codeOn, ask: askOn, go, caps: Object.fromEntries(Object.entries(caps).filter(([, v]) => v).map(([k, v]) => [k, num(v!)])) });
  return (
    <form className="ac-new" onSubmit={e => { e.preventDefault(); if (!bad) send(false); }}>
      <h3>New competition</h3><p className="note tight">It runs on its own clock, so it can start at any time, also at night or on a holiday. Late players can join while it runs.</p>
      <div className="t-grid"><label className="field">Name<input value={name} maxLength={40} placeholder="e.g. December Cup" onChange={e => setName(e.target.value)} /></label><label className="field">NIFTY starts at<input className="mono" inputMode="numeric" value={price} onChange={e => setPrice(e.target.value.replace(/[^\d,]/g, ''))} /></label></div>
      <div className="ac-speed"><span>Speed</span><div className="seg" role="group" aria-label="Speed">{SPEEDS.map(x => <button type="button" key={x} className={speed === x ? 'on' : ''} aria-pressed={speed === x} onClick={() => setSpeed(x)}>{x}x</button>)}</div><small className="muted">one market day takes {daysTake(speed)}{speed >= 5 ? '; prices move between a click and its fill' : ''}</small></div>
      <div className="t-grid"><div><EndRule start={0} onChange={setDays} /></div><label className="field">My own role<select value={mine} onChange={e => setMine(e.target.value as Role)}><option value="none">Only manage, do not trade</option>{ROLE_LIST.map(r => <option key={r} value={r}>{ROLES[r].name}</option>)}</select></label></div>
      <label className="check"><input type="checkbox" checked={codeOn} onChange={e => setCodeOn(e.target.checked)} /> Whoever has the code joins at once as a Retail trader</label>
      <label className="check"><input type="checkbox" checked={askOn} onChange={e => setAskOn(e.target.checked)} /> Players without the code may ask; you approve each one</label>
      <button type="button" className="link-btn" aria-expanded={more} onClick={() => setMore(x => !x)}>{more ? 'Hide the capital of the roles' : 'Change the capital of the roles'}</button>
      {more && <div className="ac-caps">{ROLE_LIST.map(r => { const v = caps[r] ? num(caps[r]!) : ROLES[r].capital; return <label key={r} className="field">{ROLES[r].name}<input className="mono" inputMode="numeric" value={caps[r] ?? ''} placeholder={ROLES[r].capital.toLocaleString('en-IN')} onChange={e => setCaps(c => ({ ...c, [r]: e.target.value.replace(/[^\d,]/g, '') }))} /><small className="muted">{Number.isFinite(v) ? inrWords(v) : ''}</small></label>; })}</div>}
      <div className="row-gap tight"><button type="button" className="btn primary big" disabled={busy || !!bad} onClick={() => send(true)}>{busy ? 'Creating…' : 'Create and open market'}</button><button type="submit" className="btn" disabled={busy || !!bad}>Create, open later</button></div>
      <p className="note">{bad ?? (busy ? 'Preparing five years of chart history. This takes a few seconds.' : 'Every player sees the same five years of chart and the same live market. Trades move the price; money only changes hands.')}</p>
    </form>);
}
