// Settings → Sounds (0.38.0): three groups with a switch and a volume, one mute for all, the sets, and every sound to try out.
import { useState, type CSSProperties } from 'react';
import { CREDITS, SCREEN_NAMES, SET_NAMES, SOUNDS, type EventSet, type ScreenSet, type SoundGroup, type SoundId, type SoundPrefs } from '../core/sounds';
import { tryOut } from './sound';

const GROUPS: [SoundGroup, string, string][] = [['trade', 'Trades', 'Your own orders and positions, never the bots\''], ['alert', 'Alerts and competitions', 'Price alerts, requests, start and end'], ['screen', 'Buttons and windows', 'Very quiet']];
export function SoundsTab({ prefs, onChange }: { prefs: SoundPrefs; onChange: (p: SoundPrefs) => void }) {
  const [msg, setMsg] = useState(''), set = (p: Partial<SoundPrefs>) => onChange({ ...prefs, ...p }), test = (id: SoundId) => setMsg(tryOut(id, prefs) ? '' : 'The browser blocked the sound. Click anywhere on the page once, then try again.');
  const pick = <T extends string>(label: string, names: Record<T, string>, now: T, go: (x: T) => void) => <div className="snd-set"><span>{label}</span><div className="seg" role="group" aria-label={label}>{(Object.keys(names) as T[]).map(k => <button key={k} type="button" className={now === k ? 'on' : ''} aria-pressed={now === k} onClick={() => go(k)}>{names[k]}</button>)}</div></div>;
  return (<div data-quiet>
    <h3>Sounds</h3>
    <label className="check"><input type="checkbox" checked={prefs.mute} onChange={e => set({ mute: e.target.checked })} /> <b>Mute everything</b></label>
    {pick<EventSet>('Trades and alerts', SET_NAMES, prefs.set, x => { set({ set: x }); setMsg(tryOut('filled', { ...prefs, set: x }) ? '' : msg); })}
    {pick<ScreenSet>('Buttons', SCREEN_NAMES, prefs.screenSet, x => { set({ screenSet: x }); setMsg(tryOut('click', { ...prefs, screenSet: x }) ? '' : msg); })}
    {msg && <p className="small warn-t" role="alert">{msg}</p>}
    {GROUPS.map(([g, name, about]) => { const p = prefs[g]; return (<section key={g} className={'snd-group' + (prefs.mute || !p.on ? ' off' : '')} aria-label={name}>
      <div className="snd-head"><label className="check"><input type="checkbox" checked={p.on} onChange={e => set({ [g]: { ...p, on: e.target.checked } })} /> <span><b>{name}</b> <span className="muted small">{about}</span></span></label><input type="range" min={0} max={100} step={5} value={Math.round(p.v * 100)} aria-label={`Volume: ${name}`} style={{ '--fill': Math.round(p.v * 100) + '%' } as CSSProperties} onChange={e => set({ [g]: { ...p, v: Number(e.target.value) / 100 } })} /><span className="mono small">{Math.round(p.v * 100)}%</span></div>
      <div className="snd-list">{SOUNDS.filter(s => s.group === g).map(s => <button key={s.id} type="button" className="btn small" title={s.when || undefined} onClick={() => test(s.id)}>▶ {s.name}</button>)}</div>
      {g === 'alert' && <label className="snd-rep">A price alert is heard <select value={prefs.repeat} onChange={e => set({ repeat: Number(e.target.value) as 1 | 2 | 3 })}><option value={1}>once</option><option value={2}>twice</option><option value={3}>three times</option></select>, until you click anywhere</label>}
    </section>); })}
    <p className="note">When several things happen in the same moment, only the most important one is heard: a square-off before a stop, a stop before a target, a target before a fill. Browsers allow sound after your first click on the page.</p>
    <p className="note">Sources: {CREDITS.map(([n, u, w], i) => <span key={n}>{i ? ', ' : ''}<a href={u} target="_blank" rel="noopener noreferrer">{n}</a> ({w})</span>)}. Shortened and matched in loudness.</p>
  </div>);
}
