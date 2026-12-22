// Settings › Account (website version): signed-in devices, sign out, change password.
import { useEffect, useState } from 'react';
import type { Account } from './App';
import { SaveNote } from './inputs';
import { dayYear } from './format';

interface Device { session: string; label: string; created: number; seen: number; current: boolean }
const day = dayYear;

export function AccountTab({ account }: { account: Account }) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [sureAll, setSureAll] = useState(false);
  // 0.33.0: what this device has not sent yet goes to Google Drive first; signing out takes it off this device
  const [left, setLeft] = useState<{ n: number; all: boolean } | null>(null), [leaving, setLeaving] = useState(false);
  const leave = async (all: boolean, anyway = false) => {
    setLeft(null); setLeaving(true); setMsg(null);
    try { const n = anyway ? 0 : await account.settle(); if (n) { setLeft({ n, all }); return; }
      await account.gate.call(all ? 'logoutAll' : 'logout'); account.signOut(all ? 'All devices were signed out.' : 'You signed out of this device.'); }
    catch (e) { setMsg((e as Error).message); } finally { setLeaving(false); }
  };
  const [oldPw, setOldPw] = useState(''), [pw, setPw] = useState(''), [pw2, setPw2] = useState('');
  const prof = account.profile, v3 = prof.version >= 3, organizer = prof.role === 'admin';
  const [name, setName] = useState(prof.name);
  const [mail, setMail] = useState(prof.email ?? ''), mailOk = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(mail.trim()) && mail.trim().toLowerCase() !== (prof.email ?? '');
  const nameN = name.replace(/\s+/g, ' ').trim();
  const nameOk = nameN.length >= 2 && nameN.length <= 24 && !/^[=+\-@']/.test(nameN) && nameN !== prof.name;
  const load = () => account.gate.call<{ devices: Device[] }>('devices').then(r => setDevices(r.devices)).catch(e => setMsg((e as Error).message));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (op: string, body: Record<string, unknown>, done: string, after?: () => void) => {
    setMsg(null);
    try { await account.gate.call(op, body); setMsg(done); after?.(); } catch (e) { setMsg((e as Error).message); }
  };
  const pwOk = pw.length >= 8 && pw === pw2 && oldPw.length > 0;

  return (<>
    <div className="mc-top">{msg && <p className="note" role="status">{msg}</p>}</div>
    <h3>Signed in</h3>
    <p className="note">User ID <b>{account.id}</b>{v3 ? <> · {organizer ? 'organizer (Master Control is the shield button in the top bar)' : 'player'}</> : null}. This device keeps its sign-in, and a change only until Google Drive has it; your market and settings are in {organizer ? 'your' : "the organizer's"} Google Drive.</p>
    {v3 && (<>
      <h3>Display name</h3>
      <p className="note tight">Other players see this name (Multiplayer leaderboard). 2 to 24 characters, unique.</p>
      <form className="row-gap tight" onSubmit={e => { e.preventDefault(); if (nameOk) void act('profile', { name: nameN }, 'Name saved.', () => account.setProfile({ ...prof, name: nameN })); }}>
        <label className="field"><span className="sr">Display name</span><input value={name} maxLength={24} onChange={e => setName(e.target.value)} aria-label="Display name" /></label>
        <button className="btn primary" type="submit" disabled={!nameOk}>Save name</button>
        <SaveNote changed={nameN !== prof.name} ok={nameOk} saved={msg === 'Name saved.'} />
      </form>
      {prof.version >= 4 && <><h3>Email address</h3>
        <p className="note tight">{organizer ? 'For your own records.' : 'Only the organizer sees it, to know who is who.'}{!prof.email && ' You have not given one yet.'}</p>
        <form className="row-gap tight" onSubmit={e => { e.preventDefault(); if (mailOk) void act('email', { email: mail.trim() }, 'Email saved.', () => account.setProfile({ ...prof, email: mail.trim().toLowerCase() })); }}>
          <label className="field"><span className="sr">Email address</span><input type="email" value={mail} maxLength={100} onChange={e => setMail(e.target.value)} autoComplete="email" aria-label="Email address" /></label>
          <button className="btn primary" type="submit" disabled={!mailOk}>Save email</button>
          <SaveNote changed={mail.trim().toLowerCase() !== (prof.email ?? '')} ok={mailOk} saved={msg === 'Email saved.'} />
        </form></>}
    </>)}
    <div className="row-gap">
      <button className="btn" disabled={leaving} onClick={() => void leave(false)}>{leaving ? 'Saving to Google Drive…' : 'Sign out of this device'}</button>
      {!sureAll
        ? <button className="btn danger" onClick={() => setSureAll(true)}>Sign out all devices…</button>
        : <><button className="btn danger" disabled={leaving} onClick={() => void leave(true)}>Yes, sign out every device</button>
            <button className="btn" onClick={() => setSureAll(false)}>Cancel</button></>}
    </div>
    {left && <div className="confirm" role="alert"><p>{left.n === 1 ? '1 change has' : `${left.n} changes have`} not reached Google Drive (no internet, or Google is not answering). Signing out removes {left.n === 1 ? 'it' : 'them'} from this device for good.</p>
      <div className="row-gap"><button className="btn danger" onClick={() => void leave(left.all, true)}>Sign out and lose {left.n === 1 ? 'it' : 'them'}</button><button className="btn" onClick={() => setLeft(null)}>Stay signed in</button></div></div>}

    <h3>Devices with access</h3>
    {!devices ? <p className="note">Loading…</p> : devices.map(d => (
      <div className="device-row" key={d.session}>
        <span>{d.label}{d.current ? ' (this device)' : ''}<br /><small className="muted">Signed in {day(d.created)} · last used {day(d.seen)}</small></span>
        {!d.current && <button className="btn" onClick={() => void act('revoke', { session: d.session }, `${d.label} was signed out.`, () => void load())}>Sign out</button>}
      </div>
    ))}

    <h3>Change password</h3>
    {prof.mustChange && <p className="note warn-note">The organizer reset your password. Type the temporary password as the current one and choose your own.</p>}
    <form onSubmit={e => { e.preventDefault(); if (pwOk) void act('password', { old: oldPw, password: pw }, 'Password changed. Other devices must sign in again.', () => { setOldPw(''); setPw(''); setPw2(''); if (prof.mustChange) account.setProfile({ ...prof, mustChange: false }); void load(); }); }}>
    <label className="field">Current password<input type="password" value={oldPw} onChange={e => setOldPw(e.target.value)} autoComplete="current-password" /></label>
    <label className="field">New password (8 characters or more)<input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" /></label>
    <label className="field">Type the new password again<input type="password" value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" aria-invalid={pw2.length > 0 && pw !== pw2} /></label>
    <button className="btn primary" type="submit" disabled={!pwOk}>Change password</button>
    </form>
    <p className="note">{organizer
      ? <>Forgot it? In your Google Apps Script editor run <b>setup</b>, then use the new setup code on the sign-in page (Owner: first-time setup or forgotten password).</>
      : <>Forgot it? Ask the organizer: they can give you a temporary password.</>}</p>
  </>);
}
