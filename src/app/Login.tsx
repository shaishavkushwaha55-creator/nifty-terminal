// Sign-in page for the terminal website. The terminal's data is in Google Drive; this device keeps its sign-in, and a change until Drive has it.
import { useEffect, useRef, useState } from 'react';
import { Gateway, GatewayError, validLink, type SavedLogin } from '../core/storage/Gateway';
import { GATEWAY_URL } from '../core/storage/gatewayConfig';
import { inviteFrom } from './Invites';

type Stage = 'link' | 'checking' | 'login' | 'setup' | 'signup';

interface Props { link: string; message: string | null; label: string;
  /** code: only after a registration, the competition code typed there ('' when none). */
  onDone: (l: SavedLogin, code?: string) => void }
const NEW_ID = /^[A-Za-z]{4}[0-9]{4}$/, EMAIL = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

export function Login({ link, message, label, onDone }: Props) {
  const [url, setUrl] = useState(link);
  const [stage, setStage] = useState<Stage>(link ? 'checking' : 'link');
  const [err, setErr] = useState<string | null>(message);
  const [busy, setBusy] = useState(false);
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [code, setCode] = useState('');
  const invited = useRef(inviteFrom(location.hash)).current;                // 0.33.0: a link from the organizer brings the code along and opens the registration
  const [invite, setInvite] = useState(invited);
  const [name, setName] = useState('');
  const [email, setEmail] = useState(''), [cup, setCup] = useState(invited);
  const [gate, setGate] = useState<{ version: number; signup: boolean; /** gatekeeper 4: anybody may register */ open: boolean }>({ version: 1, signup: false, open: false });
  const first = useRef<HTMLInputElement>(null);

  const check = async (u: string) => {
    setStage('checking'); setErr(message);
    try {
      const r = await new Gateway(u).call<{ ready: boolean; version?: number; signup?: boolean; open?: boolean }>('status');
      setGate({ version: Number(r.version) || 1, signup: !!r.signup, open: !!r.open });
      setStage(!r.ready ? 'setup' : invited && r.signup ? 'signup' : 'login');
    } catch (e) { setErr((e as Error).message); setStage(GATEWAY_URL ? 'login' : 'link'); }
  };
  useEffect(() => { if (link) void check(link); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { first.current?.focus(); }, [stage]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (stage === 'link') {
      if (!validLink(url)) { setErr('Paste the Web app link from Google Apps Script. It starts with https://script.google.com/macros/s/ and ends with /exec.'); return; }
      void check(url.trim()); return;
    }
    if (stage === 'signup') {
      const codeLen = invite.replace(/[^A-Za-z0-9]/g, '').length;
      if (!gate.open && (gate.version >= 4 ? codeLen < 4 : codeLen !== 8)) { setErr(gate.version >= 4 ? 'Enter the code you were given.' : 'Enter the 8-character invite code you were given.'); return; }
      if (gate.version >= 4 ? !NEW_ID.test(id) : !/^[A-Za-z0-9._-]{3,32}$/.test(id)) { setErr(gate.version >= 4 ? 'User ID: exactly 4 letters and then 4 numbers, for example ABCD1234.' : 'User ID must be 3 to 32 characters: letters, numbers, dot, dash or underscore.'); return; }
      const n = name.replace(/\s+/g, ' ').trim();
      if (n.length < 2 || n.length > 24 || /^[=+\-@']/.test(n)) { setErr('Display name: 2 to 24 characters, not starting with = + - @ or an apostrophe.'); return; }
      if (gate.version >= 4 && !EMAIL.test(email.trim())) { setErr('Enter a complete email address, for example name@example.com.'); return; }
      if (pw.length < 8) { setErr('Password must be at least 8 characters.'); return; }
      if (pw !== pw2) { setErr('The two passwords are not the same.'); return; }
    } else if (stage === 'setup') {
      if (!/^\d{6}$/.test(code.trim())) { setErr('Enter the 6-digit setup code from the Apps Script Execution log.'); return; }
      if (!/^[A-Za-z0-9._-]{3,32}$/.test(id)) { setErr('User ID must be 3 to 32 characters: letters, numbers, dot, dash or underscore.'); return; }
      if (pw.length < 8) { setErr('Password must be at least 8 characters.'); return; }
      if (pw !== pw2) { setErr('The two passwords are not the same.'); return; }
    } else if (!id.trim() || !pw) { setErr('Enter your user ID and password.'); return; }
    setBusy(true); setErr(null);
    try {
      const g = new Gateway(url.trim());
      const body = stage === 'setup' ? { code: code.trim(), id, password: pw, label }
        : stage === 'signup' ? { ...(!gate.open && invite.trim() ? { invite: invite.trim().toUpperCase() } : {}), id: id.trim(), name: name.replace(/\s+/g, ' ').trim(), ...(gate.version >= 4 ? { email: email.trim() } : {}), password: pw, label }
        : { id: id.trim(), password: pw, label };
      const r = await g.call<{ token: string; session: string; /** the code was that of the competition */ cup?: boolean }>(stage, body);
      setPw(''); setPw2('');
      onDone({ url: url.trim(), token: r.token, id: stage === 'signup' && gate.version >= 4 ? id.trim().toUpperCase() : id.trim(), session: r.session }, stage === 'signup' ? (r.cup ? invite : cup).trim().toUpperCase() : undefined);
    } catch (e2) {
      const ge = e2 as GatewayError;
      setErr(ge.message);
      if (ge.code === 'not_ready') setStage('setup');
    } finally { setBusy(false); }
  };

  return (
    <div className="login-wrap">
      <form className="login" onSubmit={submit} noValidate>
        <h1 className="brand-name">MAARG</h1>
        <p className="brand-tag" title="The seeker will find the path.">Khoji ko maarg mil jayega.</p>
        <p className="muted">{stage === 'setup' ? 'First-time setup' : stage === 'signup' ? 'Create your account' : stage === 'link' ? 'Connect your gatekeeper' : 'Sign in'}</p>

        {stage === 'checking' && <p className="muted">Contacting your gatekeeper…</p>}

        {stage === 'link' && (<>
          <label className="field">Gatekeeper link
            <input ref={first} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec" autoComplete="off" spellCheck={false} />
          </label>
          <p className="note">The Web app link you copied after deploying the gatekeeper in Google Apps Script. This device remembers it.</p>
          <button className="btn primary" type="submit">Continue</button>
        </>)}

        {stage === 'setup' && (<>
          <label className="field">Setup code
            <input ref={first} inputMode="numeric" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="one-time-code" />
          </label>
          <label className="field">Choose a user ID
            <input value={id} onChange={e => setId(e.target.value)} autoComplete="username" spellCheck={false} />
          </label>
          <label className="field">Choose a password (8 characters or more)
            <input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" />
          </label>
          <label className="field">Type the password again
            <input type="password" value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" />
          </label>
          <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create sign-in'}</button>
          <p className="note">The setup code is shown in your Apps Script editor after you run <b>setup</b>. A new setup code also resets a forgotten password and signs every device out.</p>
          <button type="button" className="link-btn" onClick={() => { setErr(null); setStage('login'); }}>I already have a sign-in</button>
        </>)}

        {stage === 'signup' && (<>
          {!gate.open && <label className="field">{gate.version >= 4 ? 'Code from the organizer (invite or competition)' : 'Invite code'}
            <input ref={first} className="up-case" value={invite} maxLength={20} onChange={e => { setInvite(e.target.value); setErr(null); }} placeholder={gate.version >= 4 ? undefined : 'ABCD-EFGH'} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
          </label>}
          {gate.version >= 4
            ? <label className="field">Choose a user ID (4 letters, then 4 numbers)
                <input ref={gate.open ? first : undefined} className="up-case mono" value={id} maxLength={8} placeholder="ABCD1234" onChange={e => { setId(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase()); setErr(null); }} autoComplete="username" autoCapitalize="characters" spellCheck={false} aria-invalid={id.length > 0 && !/^[A-Z]{0,4}$|^[A-Z]{4}[0-9]{0,4}$/.test(id) || undefined} />
                <small className={NEW_ID.test(id) ? 'up' : 'muted'}>{NEW_ID.test(id) ? 'Good. You sign in with this ID.' : `You sign in with this ID. ${id.length} of 8 characters.`}</small></label>
            : <label className="field">Choose a user ID (for signing in)
                <input value={id} onChange={e => setId(e.target.value)} autoComplete="username" spellCheck={false} />
              </label>}
          <label className="field">Display name (other players see it)
            <input value={name} maxLength={24} onChange={e => setName(e.target.value)} autoComplete="nickname" />
          </label>
          {gate.version >= 4 && <label className="field">Email address (only the organizer sees it)
            <input type="email" value={email} maxLength={100} onChange={e => { setEmail(e.target.value); setErr(null); }} autoComplete="email" spellCheck={false} />
          </label>}
          <label className="field">Choose a password (8 characters or more)
            <input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" />
          </label>
          <label className="field">Type the password again
            <input type="password" value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" />
          </label>
          {gate.version >= 4 && gate.open && <label className="field">Competition code (if you have one)
            <input className="up-case" value={cup} maxLength={20} onChange={e => setCup(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
          </label>}
          <p className="note disclose">Your account and your terminal data are kept in the organizer's Google Drive. The organizer can see your activity (sign-ins and devices; in Multiplayer, your trades), can sign you out and can reset your password. Simulated money only.</p>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
          <button type="button" className="link-btn" onClick={() => { setErr(null); setStage('login'); }}>I already have an account</button>
        </>)}

        {stage === 'login' && (<>
          <label className="field">User ID
            <input ref={first} value={id} onChange={e => setId(e.target.value)} autoComplete="username" spellCheck={false} />
          </label>
          <label className="field">Password
            <input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="current-password" />
          </label>
          <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          {gate.signup && <button type="button" className={gate.open ? 'btn wide-btn' : 'link-btn'} onClick={() => { setErr(null); setId(''); setPw(''); setStage('signup'); }}>{gate.open ? 'New here? Create an account' : gate.version >= 4 ? 'Have a code? Create an account' : 'Have an invite code? Create an account'}</button>}
          {gate.version >= 3 && <p className="note">Forgot your password? Ask the organizer to reset it.</p>}
          <button type="button" className="link-btn" onClick={() => { setErr(null); setStage('setup'); }}>{gate.version >= 3 ? 'Owner: first-time setup or forgotten password' : 'Forgot password or first time here?'}</button>
        </>)}

        {err && stage !== 'signup' && <p className="err" role="alert">{err}</p>}
        {stage !== 'link' && !GATEWAY_URL && <button type="button" className="link-btn" onClick={() => { setErr(null); setStage('link'); }}>Change gatekeeper link</button>}
        <p className="note">Your market, settings and history are in Google Drive. This device keeps your sign-in, a copy of your screen so that it opens at once, and a change until Google Drive has it. Signing out removes all of that.</p>
      </form>
    </div>
  );
}
