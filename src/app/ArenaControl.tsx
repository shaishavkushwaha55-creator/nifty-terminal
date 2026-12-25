// Master Control › Competition (0.30.0): create a competition, start, pause, resume and end it, set its speed, answer requests, give
// roles and capital, and see every player. The server checks every request again: only the owner's sign-in can use them.
// 0.44.0: the Master picks the market (NIFTY, NAS100) and whether it runs whenever he wants or opens and closes with the real one.
// 0.47.0: several competitions at the same time; the buttons on top say which one the rest is about.
import { RatesEditor } from './Charges';
import { SizeEditor } from './Market';
import { useCallback, useEffect, useRef, useState, useId } from 'react';
import { moneyText } from '../core/money';
import { askArena, resting, sendArena, type Answer, type Hello, type MasterView } from '../core/arena/ArenaFeed';
import type { Reply, Row } from '../core/arena/host';
import { daysTake } from '../core/arena/host';
import { SCREEN } from '../core/arena/world';
import { CONTROLS, MOST_CUPS, ROLES, ROLE_LIST, SPEEDS, TURNOVER_1, rolesOf, type Role } from '../core/arena/rules';
import { MARKETS, defOf, defOfCup, fxLimits, fxPrefsOf, sessionAt, type FxPrefs, type MarketDef, type MarketId } from '../core/markets';
import { WD, cityOf, clockText, dateText, shownZone, wallOf } from '../core/time';
import type { Gateway } from '../core/storage/Gateway';
import { AdminForm } from './AdminPanel';
import { CupTabs, Flows, Ranking } from './Arena';
import { inviteLink } from './Invites';
import { inr, inrWords, sgn, usd } from './format';
import { TimeChoice, tooOld } from './TimeChoice';
import { GOOGLE_IS, LIVE_IS } from './LiveServer';

interface Person { uid: string; id: string; name: string; role: string; disabled: boolean }
interface Props { gate: Gateway; /** of the server; 9 knows other markets than NIFTY, and real hours */ version: number; /** what a competition in a market in dollars starts with (tab Markets) */ fx: Partial<Record<MarketId, Partial<FxPrefs>>>; onMarkets: () => void; users: Person[]; me: { uid: string; name: string }; onCups: (l: Hello[]) => void; /** the competition it shows first */ cup: string | null; /** instead of one: the form for a new one on this market */ make?: MarketId | null; onOpen: (id: string) => void; onCopy: (text: string, done: string) => void }
type Ask = { text: string; yes: string; run: () => void } | null;
/** Not a competition: the form for a new one is open. */
const NEW = 'new';
const num = (s: string) => Number(s.replace(/[,\s₹]/g, '')), STATE = { lobby: 'Not open yet', live: 'Running', paused: 'Market closed', ended: 'Over' } as const;

/** "Wed 23 Dec, 20:00 (Kolkata time)": a moment as this person reads it. */
const moment = (ms: number) => { const w = wallOf(shownZone(), ms); return `${WD[w.wd]} ${dateText(ms)}, ${clockText(ms)} (${cityOf(shownZone())} time)`; };
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** What a competition that follows the real market does at this moment. until: it waits for that opening, also when the real market is open now (Real time was chosen during its session). */
export const realNow = (d: MarketDef, until?: number | null, now = Date.now()) => { const s = sessionAt(d, now); return until != null && until > now ? `It is closed now. It opens ${moment(until)}.` : s.open <= now ? `The real ${d.name} market is open now, until ${clockText(s.close)} (${cityOf(shownZone())} time).` : `The real ${d.name} market is closed now. It opens ${moment(s.open)}.`; };

export function ArenaControl({ gate, version, fx, onMarkets, users, me, onCups, cup, make = null, onOpen, onCopy }: Props) {
  type Seen = { id: string; m?: MasterView; rows: Row[]; flows: { k: string; name: string; v: number }[]; pot?: [number, number | null]; /** the server gives this page no picture of it */ blind?: boolean };
  const [cups, setCups] = useState<Hello[] | undefined>(undefined), [sel, setSel] = useState<string | null>(make && version >= 11 ? NEW : cup), [seen, setSeen] = useState<Seen | null>(null);
  const [msg, setMsg] = useState<Reply | null>(null), [busy, setBusy] = useState(false), [ask, setAsk] = useState<Ask>(null), [limit, setLimit] = useState<number | null | undefined>(undefined), alive = useRef(true);
  const many = version >= 11, run = cups?.filter(x => x.st !== 'ended') ?? [], h = sel === NEW ? null : run.find(x => x.id === sel) ?? run[0] ?? null, over = !run.length ? cups?.find(x => x.st === 'ended') ?? null : null, id = (h ?? over)?.id;      // the competition this window is about; none runs: the last one, for its ranking
  const L = gate.live, there = run.filter(x => x.live).length, noRoom = { live: there >= MOST_CUPS, google: run.length - there >= MOST_CUPS }, full = noRoom.google && (!L || noRoom.live);      // so many on each of the two servers (0.49.0)
  const take = useCallback((r: Answer) => {
    if (!alive.current) return; setCups(r.cups); onCups(r.cups); const v = r.view as { id: string; master?: MasterView; board?: Row[]; flows?: Seen['flows']; pot?: Seen['pot'] } | null | undefined;
    if (v) setSeen(s => { const o: Seen = s?.id === v.id ? s : { id: v.id, rows: [], flows: [] }; return { id: v.id, m: v.master ?? o.m, rows: v.board ?? o.rows, flows: v.flows ?? o.flows, pot: v.flows ? v.pot : o.pot }; }); else if (v === null && r.hello) setSeen({ id: r.hello.id, rows: [], flows: [], blind: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const CUR = { G: -2, ver: -2, fn: 1e9, bn: -1, mk: SCREEN };
  useEffect(() => { alive.current = true; let t: ReturnType<typeof setTimeout> | null = null, on = true; const loop = async () => { try { const r = await askArena(gate, { cur: CUR, ...(id ? { c: id } : {}) }, 15_000); if (on) take(r); } catch (e) { if (on) { setMsg({ ok: false, msg: (e as Error).message }); setCups(x => x ?? []); } } if (on) t = setTimeout(loop, 4000); }; void loop(); return () => { on = false; alive.current = false; if (t) clearTimeout(t); }; }, [gate, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (body: Record<string, unknown>): Promise<boolean> => { if (busy) return false; setBusy(true); setMsg(null); try { const r = await sendArena(gate, body, { cur: CUR, ...(id && body.a !== 'create' ? { c: id } : {}) }); take(r); if (body.a === 'create' && r.r?.ok && r.hello) setSel(r.hello.id); setMsg(r.r ?? null); return !!r.r?.ok; } catch (e) { setMsg({ ok: false, msg: (e as Error).message }); return false; } finally { setBusy(false); } };

  useEffect(() => { if (!msg?.ok) return; const x = setTimeout(() => setMsg(null), 8000); return () => clearTimeout(x); }, [msg]);
  useEffect(() => { setLimit(undefined); setAsk(null); }, [id]);
  if (cups === undefined) return <p className="note">Loading…</p>;
  const now = seen?.id === id ? seen : null, m = h ? now?.m : undefined, rows = now?.rows ?? [], flows = now?.flows ?? [], pot = now?.pot, def = defOfCup(h ?? {}), real = h?.hours === 'real', shut = !!h && resting(h);
  const share = m && h ? `Join "${h.name}" on MAARG, a trading competition with simulated money: ${inviteLink(m.code)}\nThe link brings the code ${m.code} along. New here: create your account. Have one already: sign in, press the competition's name at the top and enter the code.` : '';
  const known = new Set(m?.players.filter(p => !p.out).map(p => p.uid) ?? []);
  return (
    <>
    <div className="mc-top">
      {ask && <div className="mc-ask" role="alertdialog" aria-label="Confirm"><span>{ask.text}</span><button className="btn danger" onClick={() => { const a = ask; setAsk(null); a.run(); }}>{ask.yes}</button><button className="btn" onClick={() => setAsk(null)}>Cancel</button></div>}
      {msg && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{moneyText(msg.msg ?? '')}</p>}
    </div>
    <div className="ac">
      {many && run.length > 0 && <CupTabs cups={run} now={h?.id ?? null} onPick={x => { setSel(x); setMsg(null); }} more={<button type="button" role="tab" aria-selected={sel === NEW} className={'new' + (sel === NEW ? ' on' : '')} disabled={full} title={full ? `${L ? 2 * MOST_CUPS : MOST_CUPS} at the same time at most. End one of them first.` : 'NIFTY or NAS100, next to the ones that run'} onClick={() => { setSel(NEW); setMsg(null); }}><b>+ New competition</b><small>{full ? `${L ? 2 * MOST_CUPS : MOST_CUPS} at most` : 'next to the others'}</small></button>} />}
      {!h ? <Create key={sel} first={make} servers={L ? { first: L.spot.on ? 'live' : 'google', noRoom } : null} names={run.map(x => x.name)} busy={busy} version={version} fx={fx} onMarkets={onMarkets} onCreate={async b => { await act({ a: 'create', ...b }); }} /> : !m && !now?.blind ? <p className="note">Loading…</p> : !m ? <p className="note" role="status">{h.name} is running, but this page is older than the server. Refresh it (Ctrl + F5).</p> : (<>
        <section className="ac-now">
          <div className="ac-line"><h3>{h.name}</h3><span className={'pill ' + (h.st === 'live' && !shut ? 'open' : 'closed')}>{shut ? 'Market closed' : STATE[h.st]}</span><span className="muted small"><b>{def.name}</b>{L ? (h.live ? ' · live server' : ' · Google') : ''} · {h.players} player{h.players === 1 ? '' : 's'} · {h.st === 'lobby' ? `day 1 begins at ${hm(def.open)}${def.zone === shownZone() ? '' : ` ${cityOf(def.zone)} time`} when you open it` : `market day ${h.day || 1}${h.days ? ' of ' + h.days : ''}`}</span></div>
          <div className="row-gap tight ac-buttons">
            {h.st === 'lobby' && <button className="btn primary big" disabled={busy} onClick={() => void act({ a: 'start' })}>Open market</button>}
            {h.st === 'live' && !real && <button className="btn" disabled={busy} onClick={() => void act({ a: 'pause' })}>Close market</button>}
            {h.st === 'paused' && <button className="btn primary" disabled={busy} onClick={() => void act({ a: 'resume' })}>Open market</button>}
            <button className="btn" onClick={() => onOpen(h.id)}>Go to the market</button>
            <button className="btn danger" disabled={busy} onClick={() => setAsk({ text: `End "${h.name}" for everybody? Open positions are closed at the last price and the ranking becomes final. This cannot be undone.`, yes: 'Yes, end it', run: () => void act({ a: 'end' }) })}>End…</button>
          </div>
          {!many && <p className="note tight">One competition runs at a time. For a new one, on {Object.values(MARKETS).map(d => d.name).join(' or ')}, end this one first. Its ranking and all trades stay in Past competitions and in everybody's Journal.</p>}
          <TimeChoice now={m.hours ?? (real ? 'real' : 'own')} timer={m.timer} alone={m.alone} def={def} off={version < 12 && !h.live ? tooOld(version) : undefined} busy={busy} opens={shut && h.until != null ? moment(h.until) : undefined} onSet={x => void act({ a: 'conf', ...x })} />
          {real ? <p className="note tight">It opens and closes by itself, at real speed, and does not wait when nobody is connected.{shut ? '' : ' ' + realNow(def)}</p> : <>
          <div className="ac-speed"><span>Speed</span><div className="seg" role="group" aria-label="Speed">{SPEEDS.map(x => <button key={x} className={h.speed === x ? 'on' : ''} aria-pressed={h.speed === x} disabled={busy} onClick={() => void act({ a: 'speed', x })}>{x}x</button>)}</div><small className="muted">one market day takes {daysTake(h.speed, def.minutes)}{h.speed >= 5 ? '; prices move between a click and its fill' : ''}</small></div>
          <p className="note tight">Open and Close work for all players in the same moment. While it is closed, positions, orders and the clock wait.</p></>}
          <div className="ac-limit"><EndRule key={h.id + h.days} start={h.days} onChange={setLimit} />{limit !== undefined && limit !== h.days && <button className="btn small primary" disabled={busy || limit == null} onClick={() => void act({ a: 'conf', days: limit }).then(ok => { if (ok) setLimit(undefined); })}>Save the end</button>}{limit === null && <small className="err">1 to 250 market days.</small>}</div>
          {m.range != null && <OrderRange key={m.range} start={m.range} busy={busy} onSave={range => void act({ a: 'conf', range })} />}
        </section>
        <section><h3>How players get in</h3>
          <div className="ac-code"><span>Code <code className="mono big">{m.code}</code></span><button className="btn small" onClick={() => onCopy(share, 'Message with the link and the code copied.')}>Copy message</button></div>
          <label className="check"><input type="checkbox" checked={m.codeOn} disabled={busy} onChange={e => void act({ a: 'conf', codeOn: e.target.checked })} /> Whoever has the code joins at once as a Retail trader</label>
          <label className="check"><input type="checkbox" checked={m.ask} disabled={busy} onChange={e => void act({ a: 'conf', ask: e.target.checked })} /> Players without the code may ask; you approve each one</label>
        </section>
        {m.vol && <section><h3>Size of the market</h3><SizeEditor value={m.vol} std={h.gen ? undefined : TURNOVER_1} busy={busy} live="All players are told. It counts from this moment on." onSave={vol => void act({ a: 'conf', vol })} /></section>}
        {m.fx && <section><h3>{def.name}: money and size</h3><CupMoney key={`${m.fx.fee}|${m.fx.volume}`} def={def} fx={m.fx} busy={busy} onSave={v => void act({ a: 'conf', fx: v })} /></section>}
        {m.rates && <section><h3>Charges</h3><RatesEditor rates={m.rates} busy={busy} onSave={rates => void act({ a: 'conf', rates })} /></section>}
        <Requests m={m} busy={busy} act={act} />
        <Players m={m} busy={busy} act={act} setAsk={setAsk} lots={!def.options} noAdmin={m.admins ? undefined : h.live ? 'The live server does not know admins yet.' : `Admins come with server version 16. The server on Google is version ${version}.`} />
        <AddPlayer users={users.filter(u => !u.disabled && !known.has(u.uid))} me={me} caps={m.caps} busy={busy} act={act} />
        <section><h3>Ranking</h3><Ranking rows={rows} /></section>
        <section><h3>Where the money went</h3><Flows flows={flows} pot={pot} /></section>
      </>)}
      {over && rows.length > 0 && <section><h3>Last ranking: {over.name}</h3><Ranking rows={rows} /></section>}
    </div>
    </>);
}

/** The money of a competition in another currency while it runs: what is fixed, and what can still be changed. */
function CupMoney({ def, fx, busy, onSave }: { def: MarketDef; fx: FxPrefs; busy: boolean; onSave: (v: { fee: number; volume: number }) => void }) {
  const [fee, setFee] = useState(String(fx.fee)), [vol, setVol] = useState(String(fx.volume)), L = fxLimits(def), f = Number(fee), v = num(vol), badF = !(fee !== '' && f >= L.fee[0] && f <= L.fee[1]), badV = !(v >= L.volume[0] && v <= L.volume[1]), same = f === fx.fee && v === fx.volume;
  return (<form className="fx-form" onSubmit={e => { e.preventDefault(); if (!badF && !badV) onSave({ fee: f, volume: v }); }}>
    <p className="note tight">$1 = ₹{fx.rate.toLocaleString('en-IN')} · 1 lot = {fx.lot.toLocaleString('en-IN')} contract{fx.lot === 1 ? '' : 's'} · margin {fx.margin}%. These three stay as they are until the end, so every trade of the competition counts the same.</p>
    <label className="fx-row"><span>Commission per lot, each way</span><span className="fx-in"><i aria-hidden="true">$</i><input className="mono" inputMode="decimal" value={fee} disabled={busy} aria-label="Commission per lot, each way" aria-invalid={badF || undefined} onChange={e => setFee(e.target.value.replace(/[^\d.]/g, '').slice(0, 6))} /></span><small className={badF ? 'err' : 'muted'}>{badF ? `${L.fee[0]} to ${L.fee[1]}` : f ? 'both ways: ' + usd(2 * f) : 'no commission'}</small></label>
    <label className="fx-row"><span>Contracts on an average day</span><span className="fx-in"><i aria-hidden="true" /><input className="mono" inputMode="numeric" value={vol} disabled={busy} aria-label="Contracts on an average day" aria-invalid={badV || undefined} onChange={e => setVol(e.target.value.replace(/\D/g, '').slice(0, 9))} /></span><small className={badV ? 'err' : 'muted'}>{badV ? `${L.volume[0].toLocaleString('en-IN')} to ${L.volume[1].toLocaleString('en-IN')}` : 'the bots trade so much; more makes their orders larger'}</small></label>
    {!same && <button className="btn small primary" type="submit" disabled={busy || badF || badV}>Save for this competition</button>}
  </form>);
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
function Players({ m, busy, act, setAsk, lots, noAdmin }: { m: MasterView; busy: boolean; act: Act; setAsk: (a: Ask) => void; /** a market with one future and no options: its lots say it all */ lots: boolean; /** why nobody can be made an admin here (0.56.0) */ noAdmin?: string }) {
  const [open, setOpen] = useState(''), list = m.players.slice().sort((a, b) => Number(!!a.out) - Number(!!b.out) || a.name.localeCompare(b.name));
  return (<section><h3>Players</h3>{!list.length ? <p className="note">Nobody is in yet. Send the message with the code, or add somebody below.</p> : (
    <div className="table-box"><table className="mc-table"><thead><tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Capital</th><th scope="col">Equity</th><th scope="col">Holds</th><th scope="col">Trades</th><th scope="col"><span className="sr">Actions</span></th></tr></thead><tbody>
      {list.map(p => <PlayerRow key={p.uid} p={p} m={m} lots={lots} open={open === p.uid ? 'role' : open === '+' + p.uid ? 'admin' : null} noAdmin={noAdmin} busy={busy} act={act} setAsk={setAsk} setOpen={setOpen} />)}
    </tbody></table></div>)}</section>);
}
function PlayerRow({ p, m, lots, open, noAdmin, busy, act, setAsk, setOpen }: { p: MasterView['players'][number]; m: MasterView; lots: boolean; open: 'role' | 'admin' | null; noAdmin?: string; busy: boolean; act: Act; setAsk: (a: Ask) => void; setOpen: (u: string) => void }) {
  const h = p.held, holds = [h.fut ? `${h.fut > 0 ? '+' : '−'}${Math.abs(h.fut).toLocaleString('en-IN')} ${lots ? 'lots' : 'fut'}` : '', h.opt ? `${h.opt} opt` : ''].filter(Boolean).join(', ') || '–';
  return (<>
    <tr className={p.out ? 'off' : ''}><th scope="row"><i className={'on-dot' + (p.on ? ' on' : '')} title={p.on ? 'Connected now' : 'Not connected'} /> {p.name}{p.adm && <span className="adm-tag" title={p.adm.map(c => CONTROLS[c].name).join(', ')}>Admin</span>}<br /><small className="mono muted">{p.lid}</small></th><td>{ROLES[p.role].name}{p.wind && <><br /><small className="muted">taken back, closing</small></>}{p.out && <><br /><small className="muted">{p.out}</small></>}</td><td className="mono">{inrWords(p.cap)}</td><td className={'mono ' + (p.eq > p.cap ? 'up' : p.eq < p.cap ? 'dn' : '')}>{inr(p.eq)}</td><td className="mono">{holds}</td><td className="mono">{p.n}</td>
      <td className="mc-actions">{!p.out && <><button className="btn small" aria-expanded={open === 'role'} onClick={() => setOpen(open === 'role' ? '' : p.uid)}>Role…</button><button className="btn small" aria-expanded={open === 'admin'} disabled={!!noAdmin} title={noAdmin ?? 'Give this player single controls: speed, the market, the own role, requests'} onClick={() => setOpen(open === 'admin' ? '' : '+' + p.uid)}>Admin…</button><button className="btn small" disabled={busy} onClick={() => setAsk({ text: `Remove ${p.name}? The positions are closed at market. ${p.name} can only come back if you approve it.`, yes: 'Yes, remove', run: () => void act({ a: 'remove', uid: p.uid }) })}>Remove</button></>}</td></tr>
    {open === 'admin' && !p.out && <tr><td colSpan={7}><AdminForm key={(p.adm ?? []).join()} name={p.name} adm={p.adm ?? []} busy={busy} onSave={can => { void act({ a: 'admin', uid: p.uid, can }).then(ok => { if (ok) setOpen(''); }); }} /></td></tr>}
    {open === 'role' && !p.out && <tr><td colSpan={7}><Give start={p.want ?? p.role} caps={m.caps} busy={busy} label="Give this role" onGive={(role, cap) => setAsk({ text: role === 'retail' && p.role !== 'retail' && (h.fut || h.opt) ? `Take the role ${ROLES[p.role].name} from ${p.name}? The panel and its open orders go. Open positions stay and can only be closed; then the Retail account starts with ${inrWords(cap ?? m.caps[role])}.` : `${p.name} becomes ${ROLES[role].name} with ${inrWords(cap ?? m.caps[role])}. Open positions are closed at market and the result starts again from zero.`, yes: role === 'retail' && p.role !== 'retail' ? 'Yes, take it back' : 'Yes, change it', run: () => { setOpen(''); void act({ a: 'assign', uid: p.uid, role, name: p.name, lid: p.lid, ...(cap != null ? { cap } : {}) }); } })} /></td></tr>}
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

function Create({ first, names, busy, version, fx, servers, onMarkets, onCreate }: { /** where it can run, when there is a live server (0.49.0) */ servers: { first: 'live' | 'google'; noRoom: { live: boolean; google: boolean } } | null; /** the market it starts with */ first: MarketId | null; /** of those that run: a name is used once */ names: string[]; busy: boolean; version: number; fx: Props['fx']; onMarkets: () => void; onCreate: (b: Record<string, unknown>) => Promise<void> }) {
  const [market, setMarket] = useState<MarketId>(first && (first === 'nifty' || version >= 9) ? first : 'nifty'), [real, setReal] = useState(false), [pause, setPause] = useState(false), [alone, setAlone] = useState(false), newer = version >= 9;
  const [at, setAt] = useState<'live' | 'google' | null>(null), on = servers ? at ?? (servers.noRoom[servers.first] ? (servers.first === 'live' ? 'google' : 'live') : servers.first) : null;
  const def = defOf(market, on === 'live' || version >= 17, on === 'live' || version >= 18);      // NIFTY's futures and options until 15:45: the live server, and the one on Google from version 17 (0.60.0); the settlement at the average: from version 18 (0.62.0)
  const money = def.money === '₹' ? null : fxPrefsOf(fx[market], def), R = rolesOf(market, money?.lot, version >= 10 ? 2 : undefined);
  const free = (n: string) => { let x = n; for (let i = 2; names.some(y => y.toLowerCase() === x.toLowerCase()); i++) x = `${n} ${i}`; return x; };
  const [name, setName] = useState(() => (first ? free(`${MARKETS[first].name} Cup`) : '')), [price, setPrice] = useState(String(def.history.to)), [speed, setSpeed] = useState(1), [days, setDays] = useState<number | null>(0), [mine, setMine] = useState<Role | 'none'>('retail'), [more, setMore] = useState(false), [caps, setCaps] = useState<Partial<Record<Role, string>>>({}), [codeOn, setCodeOn] = useState(true), [askOn, setAskOn] = useState(true);
  const p = num(price), bad = name.trim().length < 2 ? 'Give it a name.' : !(p >= 1000 && p <= 200000) ? 'Start price: 1,000 to 2,00,000.' : days == null ? 'Day limit: 1 to 250 market days.' : null, send = (go: boolean) => void onCreate({ ...(on ? { on } : {}), name: name.trim(), price: p, speed: real ? 1 : speed, days: days ?? 0, myRole: mine, codeOn, ask: askOn, go: go || real, caps: Object.fromEntries(Object.entries(caps).filter(([, v]) => v).map(([k, v]) => [k, num(v!)])), timer: pause, ...(alone && !real ? { alone: true } : {}), ...(market !== 'nifty' ? { market, fx: money } : {}), ...(real ? { hours: 'real' } : {}) });
  const pick = (m: MarketId) => { if (m === market) return; if (first && name === free(`${def.name} Cup`)) setName(free(`${MARKETS[m].name} Cup`)); setMarket(m); setPrice(String(MARKETS[m].history.to)); setCaps({}); };
  return (
    <form className="ac-new" onSubmit={e => { e.preventDefault(); if (!bad) send(real); }}>
      <h3>New competition</h3>
      <div className="ac-pick" role="radiogroup" aria-label="Market">{Object.values(MARKETS).map(d => <label key={d.id} className={(market === d.id ? 'on' : '') + (d.id !== 'nifty' && !newer ? ' off' : '')}><input type="radio" name="cup-market" checked={market === d.id} disabled={d.id !== 'nifty' && !newer} onChange={() => pick(d.id)} /><span><b>{d.name}</b><small className="muted">{d.options ? 'options and futures, in ₹' : 'from 0.1 lots, in $ and ₹'}</small></span></label>)}</div>
      {servers && <div className="ac-pick" role="radiogroup" aria-label="Server">{([['live', 'Live server', LIVE_IS], ['google', 'Google', GOOGLE_IS]] as const).map(([k, t, d]) => <label key={k} className={(on === k ? 'on' : '') + (servers.noRoom[k] ? ' off' : '')}><input type="radio" name="cup-server" checked={on === k} disabled={servers.noRoom[k]} onChange={() => setAt(k)} /><span><b>{t}</b><small className="muted">{servers.noRoom[k] ? `${MOST_CUPS} competitions run there already.` : d}</small></span></label>)}</div>}
      <TimeChoice fresh now={real ? 'real' : 'own'} timer={pause} alone={version >= 12 ? alone : undefined} def={def} off={newer ? undefined : `NAS100 and Real time come with server version 9. The server on Google is version ${version}.`} busy={busy} onSet={x => { if (x.hours) setReal(x.hours === 'real'); if (x.timer != null) setPause(x.timer); if (x.alone != null) setAlone(x.alone); }} />
      {newer && version < 10 && market === 'nifty' && <p className="note tight">Option prices like the real ones and the larger limits of the roles come with server version 10. The server on Google is version {version}.</p>}
      {real && <p className="note tight">{realNow(def)} It runs from the moment you create it, always at real speed, and does not wait for anybody. The prices are simulated.</p>}
      {def.index != null && <p className="note tight">Futures and options trade until 15:45 Indian time, as in the real market since 7 December 2026. What expires on a day ends at 15:30{def.mean ? ' and is settled at the average of NIFTY from 15:00 to 15:30' : ''}.</p>}
      <div className="t-grid"><label className="field">Name<input value={name} maxLength={40} placeholder="e.g. December Cup" onChange={e => setName(e.target.value)} /></label><label className="field">{def.name} starts at<input className="mono" inputMode="numeric" value={price} onChange={e => setPrice(e.target.value.replace(/[^\d,]/g, ''))} /></label></div>
      {money && <p className="note tight ac-money">$1 = ₹{money.rate.toLocaleString('en-IN')} · 1 lot = {money.lot.toLocaleString('en-IN')} contract{money.lot === 1 ? '' : 's'} · margin {money.margin}% · {money.fee ? `commission ${usd(money.fee)} a lot, each way` : 'no commission'} · {money.volume.toLocaleString('en-IN')} contracts a day. <button type="button" className="link-btn" onClick={onMarkets}>Change</button></p>}
      {!real && <div className="ac-speed"><span>Speed</span><div className="seg" role="group" aria-label="Speed">{SPEEDS.map(x => <button type="button" key={x} className={speed === x ? 'on' : ''} aria-pressed={speed === x} onClick={() => setSpeed(x)}>{x}x</button>)}</div><small className="muted">one market day takes {daysTake(speed, def.minutes)}{speed >= 5 ? '; prices move between a click and its fill' : ''}</small></div>}
      <div className="t-grid"><div><EndRule start={0} onChange={setDays} /></div><label className="field">My own role<select value={mine} onChange={e => setMine(e.target.value as Role)}><option value="none">Only manage, do not trade</option>{ROLE_LIST.map(r => <option key={r} value={r}>{R[r].name}</option>)}</select></label></div>
      <label className="check"><input type="checkbox" checked={codeOn} onChange={e => setCodeOn(e.target.checked)} /> Whoever has the code joins at once as a Retail trader</label>
      <label className="check"><input type="checkbox" checked={askOn} onChange={e => setAskOn(e.target.checked)} /> Players without the code may ask; you approve each one</label>
      <button type="button" className="link-btn" aria-expanded={more} onClick={() => setMore(x => !x)}>{more ? 'Hide the capital of the roles' : 'Change the capital of the roles'}</button>
      {more && <>{market !== 'nifty' && <p className="note tight">Large roles have more capital than in NIFTY, so each of them can move this market as much as it can move NIFTY. The Retail trader has the same.</p>}<div className="ac-caps">{ROLE_LIST.map(r => { const v = caps[r] ? num(caps[r]!) : R[r].capital; return <label key={r} className="field">{R[r].name}<input className="mono" inputMode="numeric" value={caps[r] ?? ''} placeholder={R[r].capital.toLocaleString('en-IN')} onChange={e => setCaps(c => ({ ...c, [r]: e.target.value.replace(/[^\d,]/g, '') }))} /><small className="muted">{Number.isFinite(v) ? inrWords(v) : ''}</small></label>; })}</div></>}
      <div className="row-gap tight">{real ? <button type="submit" className="btn primary big" disabled={busy || !!bad}>{busy ? 'Creating…' : 'Create'}</button> : <><button type="button" className="btn primary big" disabled={busy || !!bad} onClick={() => send(true)}>{busy ? 'Creating…' : 'Create and open market'}</button><button type="submit" className="btn" disabled={busy || !!bad}>Create, open later</button></>}</div>
      <p className="note">{bad ?? (busy ? 'Preparing five years of chart history. This takes a few seconds.' : 'Every player sees the same five years of chart and the same live market. Late players can join while it runs. Trades move the price; money only changes hands.')}</p>
    </form>);
}
