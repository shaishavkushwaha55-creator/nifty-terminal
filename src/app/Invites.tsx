// Invite codes and who can register (0.20.0). One part for both places (0.33.0): Settings › Invite friends, and Master Control › Registration.
// Only the owner sees it, and the gatekeeper refuses everybody else.
import { useEffect, useState } from 'react';
import type { Gateway } from '../core/storage/Gateway';
import { dayYear } from './format';

interface Invite { code: string; max: number; used: number; until: number; note: string; created: number; live: boolean }

/** The website with a code in it: whoever opens this link finds the code already filled in. It stands after the "#", the part of an address that a
 *  browser does not send to the web server. */
export const inviteLink = (code: string) => (typeof location === 'undefined' ? '' : location.origin + location.pathname) + '#invite=' + code;
export const inviteFrom = (hash: string) => (/[#&]invite=([A-Za-z0-9-]{4,20})(?:$|&)/.exec(hash)?.[1] ?? '').toUpperCase();
export const inviteText = (code: string) => `Join me on MAARG, my trading terminal with simulated money: ${inviteLink(code)}\nThe link opens the registration with the code ${code}. Choose your own user ID and password.`;

/** say: where the parent shows a short message. */
export function Invites({ gate, v4, say }: { gate: Gateway; v4: boolean; say: (text: string | null) => void }) {
  const [codes, setCodes] = useState<Invite[] | null>(null), [open, setOpen] = useState<boolean | null>(null), [made, setMade] = useState<Invite | null>(null), [busy, setBusy] = useState(false);
  const [uses, setUses] = useState('1'), [days, setDays] = useState('7'), [note, setNote] = useState('');
  const fail = (e: unknown) => say((e as Error).message || String(e));
  const load = () => gate.call<{ invites: Invite[]; open?: boolean }>('adminInvites').then(r => { setCodes(r.invites); if (r.open != null) setOpen(r.open); }).catch(fail);
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const n = Number(uses), d = Number(days), ok = n >= 1 && n <= 50 && d >= 1 && d <= 30;
  const create = async () => {
    if (busy || !ok) return; setBusy(true); say(null); setMade(null);
    try { const r = await gate.call<{ invite: Invite }>('adminInviteCreate', { max: n, days: d, note }); setMade(r.invite); setNote(''); setCodes(c => [r.invite, ...(c ?? []).filter(x => x.code !== r.invite.code)]); }
    catch (e) { fail(e); } finally { setBusy(false); }
  };
  const copy = async (text: string, done: string) => { try { await navigator.clipboard.writeText(text); say(done); } catch { say('Could not copy here. Select the text and copy it.'); } };
  const send = (code: string) => { void navigator.share({ text: inviteText(code) }).catch(() => undefined); };                // closing the share window is not an error
  const remove = async (code: string) => { try { await gate.call('adminInviteRevoke', { code }); setMade(m => (m?.code === code ? null : m)); setCodes(c => (c ?? []).filter(x => x.code !== code)); say(`${code} removed.`); } catch (e) { fail(e); } };
  const reg = (to: boolean) => { setOpen(to); say('Saving…'); void gate.call('adminReg', { open: to }).then(() => say(to ? 'Everybody can register on the website now.' : 'New accounts need a code now.')).catch(e => { setOpen(!to); fail(e); }); };
  const shares = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  return (<>
    <h3>New invite code</h3>
    <form className="row-gap tight mc-new" onSubmit={e => { e.preventDefault(); void create(); }}>
      <label className="field">Who is it for (note)<input value={note} maxLength={40} onChange={e => setNote(e.target.value)} placeholder="e.g. Rahul" /></label>
      <label className="field narrow">Uses<input inputMode="numeric" value={uses} onChange={e => setUses(e.target.value.replace(/\D/g, '').slice(0, 2))} aria-invalid={!(n >= 1 && n <= 50)} /></label>
      <label className="field narrow">Valid for (days)<input inputMode="numeric" value={days} onChange={e => setDays(e.target.value.replace(/\D/g, '').slice(0, 2))} aria-invalid={!(d >= 1 && d <= 30)} /></label>
      <button className="btn primary" type="submit" disabled={busy || !ok}>{busy ? 'Creating…' : 'Create code'}</button>
    </form>
    <p className={ok ? 'note tight' : 'err'}>{ok ? 'Uses: how many people can make an account with it (1 to 50).' : 'Uses: 1 to 50 people. Valid for: 1 to 30 days.'}</p>
    {made && (
      <div className="mc-temp" role="status">
        <span>Invite code <code className="mono big">{made.code}</code> · {made.max} use{made.max === 1 ? '' : 's'} · until {dayYear(made.until)}</span>
        <button className="btn small primary" onClick={() => void copy(inviteText(made.code), 'Message with link and code copied.')}>Copy message</button>
        {shares && <button className="btn small" onClick={() => send(made.code)}>Share…</button>}
        <p className="note tight">Send it to your friend. The link opens the registration with the code filled in; they choose their own user ID, name and password.</p>
      </div>)}
    <h3>Codes</h3>
    {!codes ? <p className="note">Loading…</p> : !codes.length ? <p className="note">No codes yet.</p> : (
      <ul className="inv-list">{codes.map(v => (
        <li key={v.code} className={v.live ? '' : 'off'}>
          <code className="mono">{v.code}</code>
          <span className="inv-what">{v.note || 'No note'}<small className="muted">{v.used} of {v.max} used · until {dayYear(v.until)}</small></span>
          <span className={'tag' + (v.live ? ' up' : '')}>{v.live ? 'Open' : v.used >= v.max ? 'Used up' : 'Expired'}</span>
          <span className="inv-act">
            {v.live && <button className="btn small" onClick={() => void copy(inviteText(v.code), 'Message with link and code copied.')} aria-label={`Copy the message with ${v.code}`}>Copy message</button>}
            {v.live && shares && <button className="btn small" onClick={() => send(v.code)} aria-label={`Share ${v.code}`}>Share…</button>}
            <button className="btn small" onClick={() => void remove(v.code)} aria-label={`Remove ${v.code}`}>Remove</button></span>
        </li>))}
      </ul>)}
    {v4 && open != null && (<>
      <h3>Who can register</h3>
      <label className="check"><input type="radio" name="reg" checked={!open} onChange={() => reg(false)} /> Only people with a code from you: an invite code, or the code of the competition</label>
      <label className="check"><input type="radio" name="reg" checked={open} onChange={() => reg(true)} /> Everybody who finds the website, with a user ID, password and email address (at most 30 new accounts in 24 hours; their data takes space in your Google Drive)</label>
      <p className="note">A new account sees only its own private simulator. It enters a competition with the code of that competition or after you approve its request.</p></>)}
    <p className="note">{open ? 'Nobody needs a code at the moment. A code also works when 30 people have registered in 24 hours.' : '5 wrong codes lock the registration for 15 minutes.'} Up to 100 accounts.</p>
  </>);
}
