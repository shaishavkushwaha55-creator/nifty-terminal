// Connecting a broker (0.57.0): what each one gives and costs, the keys that he types in once, and the login on the broker's own page. The keys go to his live server on Cloudflare
// and are locked there; this page forgets them when they are sent. MAARG never sees his password at the broker: he types that on the broker's page only.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BROKERS } from '../../core/broker/brokers';
import type { BrokerError, Shown } from '../../core/broker/BrokerLink';
import type { BrokerId } from '../../core/broker/types';
import { ASK_MS, type RealHub } from '../../core/real/RealHub';
import { WD, clockText, dateText, shownZone, wallOf } from '../../core/time';

/** Read on their own pages on 24 December 2026. */
const ABOUT: Record<BrokerId, { gives: ReactNode; steps: (back: string | null, copy: (t: string) => void) => ReactNode }> = {
  zerodha: {
    gives: <>Two kinds of app. <b>Connect</b>, ₹500 a month: live NIFTY, candles since 2015, the option chain, your trades and positions. <b>Personal</b>, free: your trades and positions, no prices.</>,
    steps: (back, copy) => <ol className="bk-steps">
      <li>Open <a href="https://developers.kite.trade/" target="_blank" rel="noopener noreferrer">developers.kite.trade</a>, sign up there and press <b>Create new app</b>.</li>
      <li>Choose the kind (Connect or Personal), any name, and your Zerodha client ID. As <b>Redirect URL</b> write:{back ? <span className="bk-copy"><code>{back}</code><button type="button" className="btn small" onClick={() => copy(back)}>Copy</button></span> : ' (it stands here as soon as the live server has answered)'}</li>
      <li>Open the app you made: its <b>API key</b> and <b>API secret</b> belong into the two fields here. If the page speaks of a static IP, leave it out: that is for sending orders, and MAARG sends none.</li>
      <li>After that, log in to Zerodha with the button here, once on every trading day. Zerodha ends each session at six in the morning.</li></ol>
  },
  upstox: {
    gives: <>Its <b>Analytics token</b> is free, can only read, and lasts a year: live NIFTY, candles since 2022 and the option chain. No daily login. Your trades at Upstox are not read.</>,
    steps: () => <ol className="bk-steps">
      <li>You need an account at Upstox. Open <a href="https://account.upstox.com/developer/apps" target="_blank" rel="noopener noreferrer">account.upstox.com, Developer Apps</a>.</li>
      <li>Choose <b>Analytics</b>, press <b>Generate Token</b> and then <b>Confirm</b>.</li>
      <li>Copy it with the copy sign beside it, because the page shows only its beginning, and put it into the field here. In a year you make a new one.</li></ol>
  }
};
/** "until Fri 06:00", "until 24 Dec 2027" */
const until = (ms: number, now: number) => { const w = wallOf(shownZone(), ms); return ms - now < 7 * 86_400_000 ? `until ${WD[w.wd]} ${clockText(ms)}` : `until ${dateText(ms, true)}`; };
const WRONG: Record<string, string> = { key: 'This does not look like an API key: letters and digits, 8 or more.', secret: 'This does not look like an API secret: letters and digits, 16 or more.', token: 'This does not look like the Analytics token: that is much longer, and has no spaces.' };

/** Why the prices come by asking, and what he can do about it. A browser is not told more than that the line did not open. */
export function slowText(hub: RealHub): string { const i = hub.who ? BROKERS[hub.who] : null; return i ? `The live line to ${i.name} is not open, so MAARG asks every ${ASK_MS / 1000} seconds. ${i.name} opens ${i.lines} lines at the same time: MAARG on your other screens may have them.` : ''; }

export function Brokers({ hub, onNote }: { hub: RealHub; onNote: (text: string) => void }) {
  const [open, setOpen] = useState<BrokerId | null>(null), [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState<{ b: string; text: string } | null>(null), [wait, setWait] = useState<BrokerId | null>(null), [sure, setSure] = useState<string | null>(null), live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const run = async (b: string, f: () => Promise<unknown>): Promise<boolean> => { if (busy) return false; setBusy(b); setErr(null); try { await f(); return true; } catch (e) { const x = e as BrokerError; if (live.current) setErr({ b, text: x.code === 'field' ? WRONG[x.message] ?? 'Check what you typed.' : x.message || 'That did not work. Try again.' }); return false; } finally { if (live.current) setBusy(null); } };
  const copy = (t: string) => { navigator.clipboard?.writeText(t).then(() => onNote('Copied.'), () => onNote('It could not be copied: mark it and press Ctrl+C.')); };
  // the login happens on the broker's page, in a tab of its own; this one asks until it is done
  const login = (b: BrokerId) => { const tab = window.open('', '_blank'); void run(b, async () => { try { const url = await hub.login(b, location.origin + location.pathname); if (tab) { tab.location.href = url; setWait(b); } else location.href = url; } catch (e) { tab?.close(); throw e; } }); };
  useEffect(() => {
    if (!wait) return; let on = true, asking = false; const t0 = Date.now(), ask = async () => { if (asking || !on) return; if (Date.now() - t0 > 6 * 60_000) { setWait(null); return; } asking = true; try { if (await hub.finish(wait) && on) { setWait(null); setErr(null); } } catch (e) { if (on) { setErr({ b: wait, text: (e as Error).message }); setWait(null); } } finally { asking = false; } };
    const t = setInterval(() => void ask(), 2_500), said = (e: MessageEvent) => { if ((e.data as { maarg?: string } | null)?.maarg === 'broker') void ask(); }, back = () => void ask(); window.addEventListener('message', said); window.addEventListener('focus', back); return () => { on = false; clearInterval(t); window.removeEventListener('message', said); window.removeEventListener('focus', back); };
  }, [wait, hub]);
  const now = hub.link.now(), ready = hub.brokers.filter(x => (x.until ?? 0) > now && BROKERS[x.id as BrokerId]?.prices);
  return (<div className="bk">{(Object.keys(BROKERS) as BrokerId[]).map(b => {
    const i = BROKERS[b], s: Shown = hub.brokers.find(x => x.id === b) ?? { id: b }, has = !!s.at && !s.locked, on = (s.until ?? 0) > now, form = open === b || (!!s.locked && open == null);
    return (<section key={b} className={'bk-one' + (on ? ' on' : '')} aria-label={i.name}>
      <header><h3>{i.name}</h3>{on ? <span className="pill open">Connected {until(s.until!, now)}</span> : has ? <span className="pill closed">{i.daily ? 'Not logged in today' : 'Not connected'}</span> : null}{on && hub.who === b && hub.src && <span className="pill rv">Prices from here</span>}{on && i.trades && (hub.phase === 'trades' || (hub.who && hub.who !== b)) && <span className="pill rv">Trades from here</span>}{on && (s.name || s.user) && <span className="muted small">{s.name || s.user}</span>}</header>
      {!has && <p>{ABOUT[b].gives}</p>}
      {on && hub.who === b && hub.slow && hub.src?.awake && <p className="note" role="status">{slowText(hub)}</p>}
      {s.locked && <p className="note">Its keys are on the live server, but the key to their lock is no longer in your Google Drive. Type them in once more.</p>}
      {!form && <div className="row-gap tight">
        {has && !on && i.daily && <button type="button" className="btn primary" disabled={!!busy || wait === b} onClick={() => login(b)}>{wait === b ? `Waiting for ${i.name}…` : `Log in to ${i.name}`}</button>}
        {wait === b && <button type="button" className="btn" onClick={() => setWait(null)}>Cancel</button>}
        {on && ready.length > 1 && hub.who !== b && <button type="button" className="btn small" onClick={() => void run(b, () => hub.prefer(b))}>Take prices from here</button>}
        {!has && <button type="button" className={'btn' + (ready.length ? '' : ' primary')} onClick={() => { setOpen(b); setErr(null); }}>Connect {i.name}</button>}
        {on && i.daily && <button type="button" className="btn small" disabled={!!busy} onClick={() => void run(b, () => hub.logout(b))}>Log out</button>}
        {has && <button type="button" className={'btn' + (!on && !i.daily ? ' primary' : ' small')} disabled={!!busy} onClick={() => { setOpen(b); setErr(null); }}>{i.fields.length > 1 ? 'Change the keys' : 'Another token'}</button>}
        {has && (sure === b ? <><span className="small">Take {i.name} out of MAARG?</span><button type="button" className="btn small danger" disabled={!!busy} onClick={() => { setSure(null); void run(b, () => hub.forget(b)).then(ok => { if (ok) onNote(`${i.name} is disconnected. Its keys are deleted from your live server.`); }); }}>Yes, delete the keys</button><button type="button" className="btn small" onClick={() => setSure(null)}>No</button></> : <button type="button" className="btn small" disabled={!!busy} onClick={() => setSure(b)}>Disconnect…</button>)}
        {has && s.hint && <span className="muted small mono">key {s.hint}…</span>}</div>}
      {wait === b && <p className="note" role="status">{i.name}'s page is open in another tab. Log in there; this page goes on by itself.</p>}
      {form && <KeyForm b={b} knock={() => hub.knock(b)} busy={busy === b} steps={ABOUT[b].steps(hub.link.back(b), copy)} onCancel={s.locked ? undefined : () => setOpen(null)} onSave={f => run(b, () => hub.save(b, f)).then(ok => { if (ok) { setOpen(null); if (i.daily) onNote(`${i.name}: the keys are saved. Now log in.`); else if ((hub.brokers.find(x => x.id === b)?.until ?? 0) > hub.link.now()) onNote(`${i.name}: connected.`); } return ok; })} />}
      {err?.b === b && <p className="note err" role="alert">{err.text}</p>}
    </section>); })}</div>);
}
/** What he types in, once. It is sent over the encrypted line to his own server and then forgotten here. */
function KeyForm({ b, busy, steps, knock, onSave, onCancel }: { b: BrokerId; busy: boolean; /** does the broker answer the live server? */ knock: () => Promise<{ here: boolean; status: number }>; steps: ReactNode; onSave: (f: Record<string, string>) => Promise<boolean>; onCancel?: () => void }) {
  const i = BROKERS[b], [v, setV] = useState<Record<string, string>>({}), full = i.fields.every(f => v[f.id]?.trim()), [here, setHere] = useState<{ here: boolean; status: number } | null | 'asked'>('asked');
  useEffect(() => { let on = true; knock().then(a => { if (on) setHere(a); }, () => { if (on) setHere(null); }); return () => { on = false; }; }, [b]); // eslint-disable-line react-hooks/exhaustive-deps
  return (<form className="bk-form" autoComplete="off" onSubmit={e => { e.preventDefault(); if (full && !busy) void onSave(v).then(ok => { if (ok) setV({}); }); }}>
    {here && <p className={'bk-here' + (here === 'asked' ? '' : here.here ? ' ok' : ' bad')} role="status">{here === 'asked' ? `Asking whether ${i.name} answers your live server…` : here.here ? `${i.name} answers your live server.` : `${i.name} does not let your live server in${here.status ? ` (${here.status})` : ''}. Pay for nothing there yet.`}</p>}
    {steps}
    <div className="bk-fields">{i.fields.map(f => <label key={f.id} className="field">{f.label}<input type={f.secret ? 'password' : 'text'} className="mono" value={v[f.id] ?? ''} autoComplete="new-password" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-1p-ignore data-lpignore="true" onChange={e => setV({ ...v, [f.id]: e.target.value })} /><small className="muted">{f.hint}</small></label>)}</div>
    <div className="row-gap tight"><button type="submit" className="btn primary" disabled={!full || busy}>{busy ? 'Saving…' : 'Save'}</button>{onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}</div>
    <p className="note">It goes to your own live server on Cloudflare and is locked there; the key to that lock is in your Google Drive. It is never in this website, on GitHub or in a chat. Never type your {i.name} password here.</p></form>);
}
