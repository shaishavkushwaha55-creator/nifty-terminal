// Sign-in page for the terminal website. Only the sign-in is kept on this device; all terminal data stays in Google Drive.
import { useEffect, useRef, useState } from 'react';
import { Gateway, GatewayError, validLink, type SavedLogin } from '../core/storage/Gateway';
import { GATEWAY_URL } from '../core/storage/gatewayConfig';

type Stage = 'link' | 'checking' | 'login' | 'setup' | 'signup';

interface Props { link: string; message: string | null; label: string; onDone: (l: SavedLogin) => void }

export function Login({ link, message, label, onDone }: Props) {
  const [url, setUrl] = useState(link);
  const [stage, setStage] = useState<Stage>(link ? 'checking' : 'link');
  const [err, setErr] = useState<string | null>(message);
  const [busy, setBusy] = useState(false);
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState('');
  const [name, setName] = useState('');
  const [gate, setGate] = useState<{ version: number; signup: boolean }>({ version: 1, signup: false });
  const first = useRef<HTMLInputElement>(null);

  const check = async (u: string) => {
    setStage('checking'); setErr(message);
    try {
      const r = await new Gateway(u).call<{ ready: boolean; version?: number; signup?: boolean }>('status');
      setGate({ version: Number(r.version) || 1, signup: !!r.signup });
      setStage(r.ready ? 'login' : 'setup');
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
      if (invite.replace(/[^A-Za-z0-9]/g, '').length !== 8) { setErr('Enter the 8-character invite code you were given.'); return; }
      if (!/^[A-Za-z0-9._-]{3,32}$/.test(id)) { setErr('User ID must be 3 to 32 characters: letters, numbers, dot, dash or underscore.'); return; }
      const n = name.replace(/\s+/g, ' ').trim();
      if (n.length < 2 || n.length > 24 || /^[=+\-@']/.test(n)) { setErr('Display name: 2 to 24 characters, not starting with = + - @ or an apostrophe.'); return; }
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
        : stage === 'signup' ? { invite: invite.trim().toUpperCase(), id: id.trim(), name: name.replace(/\s+/g, ' ').trim(), password: pw, label }
        : { id: id.trim(), password: pw, label };
      const r = await g.call<{ token: string; session: string }>(stage, body);
      setPw(''); setPw2('');
      onDone({ url: url.trim(), token: r.token, id: id.trim(), session: r.session });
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
          <label className="field">Invite code
            <input ref={first} className="up-case" value={invite} maxLength={12} onChange={e => { setInvite(e.target.value); setErr(null); }} placeholder="ABCD-EFGH" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
          </label>
          <label className="field">Choose a user ID (for signing in)
            <input value={id} onChange={e => setId(e.target.value)} autoComplete="username" spellCheck={false} />
          </label>
          <label className="field">Display name (other players see it)
            <input value={name} maxLength={24} onChange={e => setName(e.target.value)} autoComplete="nickname" />
          </label>
          <label className="field">Choose a password (8 characters or more)
            <input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" />
          </label>
          <label className="field">Type the password again
            <input type="password" value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" />
          </label>
          <p className="note disclose">Your account and your terminal data are kept in the organizer's Google Drive. The organizer can see your activity (sign-ins and devices; in Multiplayer, your trades), can sign you out and can reset your password. Simulated money only.</p>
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
          {gate.signup && <button type="button" className="link-btn" onClick={() => { setErr(null); setStage('signup'); }}>Have an invite code? Create an account</button>}
          {gate.version >= 3 && <p className="note">Forgot your password? Ask the organizer to reset it.</p>}
          <button type="button" className="link-btn" onClick={() => { setErr(null); setStage('setup'); }}>{gate.version >= 3 ? 'Owner: first-time setup or forgotten password' : 'Forgot password or first time here?'}</button>
        </>)}

        {err && <p className="err" role="alert">{err}</p>}
        {stage !== 'link' && !GATEWAY_URL && <button type="button" className="link-btn" onClick={() => { setErr(null); setStage('link'); }}>Change gatekeeper link</button>}
        <p className="note">Only your sign-in is kept on this device. Your market, settings and history stay in Google Drive.</p>
      </form>
    </div>
  );
}
