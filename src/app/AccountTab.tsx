// Settings › Account (website version): signed-in devices, sign out, change password.
import { useEffect, useState } from 'react';
import type { Account } from './App';

interface Device { session: string; label: string; created: number; seen: number; current: boolean }
const day = (ms: number) => new Date(ms).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' });

export function AccountTab({ account }: { account: Account }) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [sureAll, setSureAll] = useState(false);
  const [oldPw, setOldPw] = useState(''), [pw, setPw] = useState(''), [pw2, setPw2] = useState('');
  const load = () => account.gate.call<{ devices: Device[] }>('devices').then(r => setDevices(r.devices)).catch(e => setMsg((e as Error).message));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (op: string, body: Record<string, unknown>, done: string, after?: () => void) => {
    setMsg(null);
    try { await account.gate.call(op, body); setMsg(done); after?.(); } catch (e) { setMsg((e as Error).message); }
  };
  const pwOk = pw.length >= 8 && pw === pw2 && oldPw.length > 0;

  return (<>
    <h3>Signed in</h3>
    <p className="note">User ID <b>{account.id}</b>. This device keeps only its sign-in; your market and settings are in your Google Drive.</p>
    <div className="row-gap">
      <button className="btn" onClick={() => void act('logout', {}, 'Signed out.', () => account.signOut('You signed out of this device.'))}>Sign out of this device</button>
      {!sureAll
        ? <button className="btn danger" onClick={() => setSureAll(true)}>Sign out all devices…</button>
        : <><button className="btn danger" onClick={() => void act('logoutAll', {}, 'All devices signed out.', () => account.signOut('All devices were signed out.'))}>Yes, sign out every device</button>
            <button className="btn" onClick={() => setSureAll(false)}>Cancel</button></>}
    </div>

    <h3>Devices with access</h3>
    {!devices ? <p className="note">Loading…</p> : devices.map(d => (
      <div className="device-row" key={d.session}>
        <span>{d.label}{d.current ? ' (this device)' : ''}<br /><small className="muted">Signed in {day(d.created)} · last used {day(d.seen)}</small></span>
        {!d.current && <button className="btn" onClick={() => void act('revoke', { session: d.session }, `${d.label} was signed out.`, () => void load())}>Sign out</button>}
      </div>
    ))}

    <h3>Change password</h3>
    <label className="field">Current password<input type="password" value={oldPw} onChange={e => setOldPw(e.target.value)} autoComplete="current-password" /></label>
    <label className="field">New password (8 characters or more)<input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" /></label>
    <label className="field">Type the new password again<input type="password" value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" aria-invalid={pw2.length > 0 && pw !== pw2} /></label>
    <button className="btn primary" disabled={!pwOk} onClick={() => void act('password', { old: oldPw, password: pw }, 'Password changed. Other devices must sign in again.', () => { setOldPw(''); setPw(''); setPw2(''); void load(); })}>Change password</button>
    <p className="note">Forgot it? In your Google Apps Script editor run <b>setup</b>, then use the new setup code on the sign-in page.</p>
    {msg && <p className="note" role="status">{msg}</p>}
  </>);
}
