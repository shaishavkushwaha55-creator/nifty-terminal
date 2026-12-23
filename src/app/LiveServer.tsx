// Master Control → Live server (0.49.0): connects the terminal's gatekeeper with the live server on Cloudflare, and says where new competitions run.
import { useEffect, useState } from 'react';
import type { Gateway } from '../core/storage/Gateway';
import { askArena } from '../core/arena/ArenaFeed';
import { LiveLink, pairLive } from '../core/live/LiveLink';
import { LIVE_URL } from '../core/storage/gatewayConfig';

interface State { url: string; on: boolean; at: number }
export const LIVE_IS = 'An order is filled at once, and prices come five times a second.', GOOGLE_IS = 'An order takes about two seconds, and prices come every two to three.';
export function LiveServer({ gate, version, onChange }: { gate: Gateway; version: number; onChange: () => void }) {
  const [st, setSt] = useState<State | null | undefined>(undefined), [url, setUrl] = useState(LIVE_URL), [busy, setBusy] = useState(''), [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null), [sure, setSure] = useState(false), [, again] = useState(0), L = gate.live;
  const load = () => gate.call<{ live: State | null }>('adminLive', {}, 30_000).then(r => setSt(r.live)).catch(e => { setSt(null); setMsg({ ok: false, t: (e as Error).message }); });
  /** The line as it is now: a new one after pairing, none after parting. */
  const line = async () => { gate.live?.close(); gate.live = null; gate.cups = []; await askArena(gate, {}, 30_000); await (gate.live as LiveLink | null)?.open(); onChange(); };
  const act = async (what: string, f: () => Promise<string>) => { if (busy) return; setBusy(what); setMsg(null); setSure(false); try { const t = await f(); await load(); setMsg({ ok: true, t }); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(''); } };
  useEffect(() => { if (version >= 13) void load(); const t = setInterval(() => again(n => n + 1), 1_000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (st && L && L.state === 'off') void L.open().catch(() => undefined); }, [st, L]);
  if (version < 13) return <p className="note">The live server comes with version 13 of the gatekeeper on Google. Yours is version {version}.</p>;
  const word = !L ? 'Not reached yet' : L.state === 'on' ? `Connected${L.rtt == null ? '' : ` · ${L.rtt} ms there and back`}` : L.state === 'off' ? 'Resting' : 'Connecting…';
  return (<section className="ls">
    <h3>Live server</h3>
    <p className="note">Competitions can run on a server that stays awake. {LIVE_IS} Sign-in, accounts, results and your data stay with Google. A competition that is running stays where it is.</p>
    {msg && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{msg.t}</p>}
    {st === undefined ? <p className="note">Loading…</p> : !st ? (
      <form className="ls-join" onSubmit={e => { e.preventDefault(); void act('join', async () => { await pairLive(gate, url.trim()); await line(); return 'Connected. New competitions still start on Google until you choose the live server here.'; }); }}>
        <label className="field">Address of the live server<input className="mono" type="url" value={url} placeholder="https://maarg-live.name.workers.dev" onChange={e => setUrl(e.target.value)} spellCheck={false} autoComplete="off" /></label>
        <button className="btn primary" disabled={!!busy || !url.trim()}>{busy === 'join' ? 'Connecting…' : 'Connect'}</button></form>
    ) : (<>
      <div className="ac-line"><span className={'pill ' + (L?.state === 'on' ? 'open' : 'closed')}>{word}</span><span className="mono muted small">{st.url.replace(/^https?:\/\//, '')}</span></div>
      <div className="ac-pick" role="radiogroup" aria-label="Where new competitions run">
        {([[true, 'Live server', LIVE_IS], [false, 'Google', GOOGLE_IS]] as const).map(([on, t, d]) => <label key={t} className={st.on === on ? 'on' : ''}><input type="radio" name="ls-on" checked={st.on === on} disabled={!!busy} onChange={() => void act('on', async () => { await gate.call('adminLive', { on }, 30_000); if (gate.live) gate.live.spot.on = on; return `New competitions run on ${on ? 'the live server' : 'Google'}.`; })} /><span><b>{t}</b><small className="muted">{d}</small></span></label>)}</div>
      <p className="note tight">This is what the form for a new competition starts with; you can choose there each time.</p>
      {sure ? <div className="mc-ask" role="alertdialog" aria-label="Confirm"><span>Disconnect the live server? What runs there goes on, but nobody can open it until you connect it again.</span><button className="btn danger" onClick={() => void act('off', async () => { await gate.call('adminLive', { off: true }, 30_000); await line(); return 'Disconnected.'; })}>Yes, disconnect</button><button className="btn" onClick={() => setSure(false)}>Cancel</button></div>
        : <button className="btn small" disabled={!!busy} onClick={() => setSure(true)}>Disconnect…</button>}</>)}
  </section>);
}
