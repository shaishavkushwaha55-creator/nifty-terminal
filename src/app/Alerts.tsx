// Alert pop-ups on the screen and the alert log behind the bell in the top bar (0.15.0).
import { SaveNote } from './inputs';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ALERT_KINDS, type AlertEvent, type AlertPrefs, type AlertTone } from '../core/alerts';
import { askDesktopPermission, desktopPermission, playTone } from './sound';

export interface AlertItem extends AlertEvent { when: string; seq: number; born: number }
/** TP, SL and warnings stay until closed; the others go after 10 seconds. */
export const sticky = (a: AlertItem) => a.tone !== 'info';

const BELL = (off = false) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />{off && <path d="M3 3l18 18" />}
  </svg>
);
export const BellIcon = BELL;

/** live: a Bar Replay is open, so say that these belong to the live market (0.27.0). */
export function AlertToasts({ items, onDismiss, onPick, live, at }: { items: AlertItem[]; onDismiss: (key: string) => void; onPick: (a: AlertItem) => void; live?: boolean; /** where: over the older candles on the left of the chart (0.30.0), never over the order ticket; without it at the top right */ at?: CSSProperties }) {
  useEffect(() => {
    const t = items.filter(a => !sticky(a)).map(a => setTimeout(() => onDismiss(a.key), Math.max(0, 10_000 - (Date.now() - a.born))));
    return () => t.forEach(clearTimeout);
  }, [items, onDismiss]);
  if (!items.length) return null;
  return createPortal(
    <div className="alert-toasts" aria-live="polite" aria-label="Alerts" style={at}>
      {items.map(a => (
        <div key={a.key} className={'alert-toast ' + a.tone} role="status">
          <button className="at-body" onClick={() => onPick(a)} title={live ? 'Leave the replay and open this patch' : 'Open this patch'}>
            <b>{live ? 'Live market · ' : ''}{a.title}</b><span>{a.text}</span><small className="mono">{a.when}</small>
          </button>
          <button className="pp-x" aria-label={`Dismiss the alert ${a.title}`} onClick={() => onDismiss(a.key)}>×</button>
        </div>
      ))}
      {items.length > 1 && <button className="at-clear" onClick={() => items.forEach(a => onDismiss(a.key))}>Dismiss all</button>}
    </div>, document.fullscreenElement ?? document.body);
}

export function AlertBell({ log, unread, onOpen, onClear, onPick, on }: {
  log: AlertItem[]; unread: number; onOpen: () => void; onClear: () => void; onPick: (a: AlertItem) => void; on: boolean;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k);
    return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k); };
  }, [open]);
  const r = btn.current?.getBoundingClientRect();
  return (
    <>
      <button ref={btn} className={'icon-btn bell' + (unread ? ' has' : '')} aria-label={`Alerts${unread ? `, ${unread} new` : ''}`} aria-expanded={open}
        title={on ? 'Alerts: what rang today' : 'Alerts are off (Settings → Alerts)'} onClick={() => { setOpen(o => !o); onOpen(); }}>
        {BELL(!on)}{unread > 0 && <span className="bell-n mono">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div ref={box} className="alert-log" role="dialog" aria-label="Alert log" style={r ? { top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) } : undefined}>
          <div className="al-head"><b>Alerts</b><span className="muted small">{log.length ? `${log.length} this session` : ''}</span>
            <button className="sbt" disabled={!log.length} onClick={onClear}>Clear</button></div>
          {!log.length
            ? <p className="muted small al-empty">Nothing yet. Every patch rings at its entry, Gann 0.5, halfway to SL, TP, SL and when its time is up. Choose which in Settings → Alerts; the bell on a patch turns its alerts off.</p>
            : <ul>{log.map(a => (
                <li key={a.key + a.seq} className={a.tone}><button onClick={() => { onPick(a); setOpen(false); }}>
                  <small className="mono">{a.when}</small><b>{a.title}</b><span>{a.text}</span></button></li>))}</ul>}
        </div>
      )}
    </>
  );
}

/** Settings → Alerts. */
export function AlertsTab({ prefs, onChange }: { prefs: AlertPrefs; onChange: (p: AlertPrefs) => void }) {
  const [perm, setPerm] = useState(desktopPermission());
  const [pct, setPct] = useState(String(prefs.nearTpPct));
  const pctN = Number(pct), pctOk = Number.isFinite(pctN) && pctN >= 10 && pctN <= 99;
  const set = (p: Partial<AlertPrefs>) => onChange({ ...prefs, ...p });
  const [tested, setTested] = useState<string | null>(null);
  const test = (t: AlertTone) => setTested(playTone(t, prefs.volume) ? null : 'The browser blocked the sound. Click anywhere on the page once, then try again.');
  return (<>
    <h3>Patch alerts</h3>
    <label className="check"><input type="checkbox" checked={prefs.on} onChange={e => set({ on: e.target.checked })} /> Alerts on</label>
    <p className="muted small">Every patch is watched from its start to its end, on every device (a device that follows the market rings too). The bell on a patch turns only that patch off. A level rings again only after NIFTY has moved away from it by a quarter of the entry-to-SL distance (at least 5 points) and come back.</p>
    <h3>Which alerts</h3>
    <div className="al-kinds">
      {ALERT_KINDS.map(k => (
        <label key={k.kind} className="check" title={k.hint}>
          <input type="checkbox" disabled={!prefs.on} checked={prefs.kinds[k.kind]} onChange={e => set({ kinds: { ...prefs.kinds, [k.kind]: e.target.checked } })} />
          <span><b>{k.kind === 'near-tp' ? `Near TP (${prefs.nearTpPct}%)` : k.name}</b> <span className="muted small">{k.hint}</span></span>
        </label>
      ))}
    </div>
    <form className="row-fields" onSubmit={e => { e.preventDefault(); if (pctOk && pctN !== prefs.nearTpPct) set({ nearTpPct: pctN }); }}>
      <label className="field">Near TP at (% of the way from entry to TP)<input inputMode="numeric" value={pct} onChange={e => setPct(e.target.value.replace(/\D/g, ''))} aria-invalid={!pctOk} /></label>
      <button className="btn" type="submit" disabled={!pctOk || pctN === prefs.nearTpPct}>Save %</button>
      <SaveNote changed={pctN !== prefs.nearTpPct} ok={pctOk} saved={false} />
    </form>
    <h3>Sound</h3>
    <label className="check"><input type="checkbox" checked={prefs.sound} onChange={e => set({ sound: e.target.checked })} /> Play a sound (TP rises, SL falls twice, others ping)</label>
    <label className="field">Volume<input type="range" min={0} max={100} step={5} value={Math.round(prefs.volume * 100)} disabled={!prefs.sound} onChange={e => set({ volume: Number(e.target.value) / 100 })} aria-label="Alert volume" /></label>
    <div className="row-btns">
      <button className="btn" disabled={!prefs.sound} onClick={() => test('tp')}>Test TP sound</button>
      <button className="btn" disabled={!prefs.sound} onClick={() => test('sl')}>Test SL sound</button>
      <button className="btn" disabled={!prefs.sound} onClick={() => test('info')}>Test level sound</button>
    </div>
    {tested && <p className="small warn-t" role="alert">{tested}</p>}
    <h3>Desktop notifications</h3>
    <p className="muted small">{perm === 'unsupported' ? 'This browser has no desktop notifications (most phones). The sound and the pop-up still work while the terminal is open.'
      : perm === 'denied' ? 'Blocked in this browser. Allow notifications for this site in the browser’s site settings, then come back here.'
      : 'Shown only while the terminal is in the background (another tab or window).'}</p>
    {perm === 'default' && <button className="btn" onClick={async () => { const r = await askDesktopPermission(); setPerm(r); if (r === 'granted') set({ desktop: true }); }}>Allow desktop notifications</button>}
    {perm === 'granted' && <label className="check"><input type="checkbox" checked={prefs.desktop} onChange={e => set({ desktop: e.target.checked })} /> Desktop notifications on this computer</label>}
    <h3>Pause the market on an alert</h3>
    <p className="muted small">Only the device that runs the market can pause it. Off by default: the market keeps running unless you pause it.</p>
    <div role="radiogroup" aria-label="Pause the market on an alert">
      {([['off', 'Off'], ['tpsl', 'On TP or SL'], ['all', 'On every alert']] as [AlertPrefs['pause'], string][]).map(([v, l]) => (
        <label key={v} className="check"><input type="radio" name="al-pause" checked={prefs.pause === v} onChange={() => set({ pause: v })} /> {l}</label>
      ))}
    </div>
  </>);
}
