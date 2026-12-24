// The real time, at the right end of the bar at the bottom (0.55.0; the simulated market has a time of its own at the left end). Beside it the cities the player chose, each with a
// dot while its exchange is open. A press opens the world clock: one day of his own, with the hours of every exchange in it. Whatever moment he points at, each city says its time then.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CITIES, CLOCKS, cityAt, gapShort, gapText, readTime, spans, stateAt, wait, type City, type ClockPrefs } from '../core/clocks';
import { MON, WD, offsetAt, shownZone, two, utcOf, wallOf } from '../core/time';

const DAY = 86_400_000, FINGER = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches, hm = (zone: string, ms: number) => { const w = wallOf(zone, ms); return `${two(w.h)}:${two(w.mi)}`; };
/** Now, renewed at every full second (every quarter minute while nobody looks). Only what uses it is drawn again. */
function useNow(): number {
  const [now, setNow] = useState(Date.now); useEffect(() => { let t: ReturnType<typeof setTimeout>; const go = () => { setNow(Date.now()); t = setTimeout(go, document.hidden ? 15_000 : 1000 - (Date.now() % 1000) + 5); }; t = setTimeout(go, 1000 - (Date.now() % 1000) + 5); const seen = () => { if (!document.hidden) { clearTimeout(t); go(); } }; document.addEventListener('visibilitychange', seen); return () => { clearTimeout(t); document.removeEventListener('visibilitychange', seen); }; }, []); return now;
}
export function Clocks({ prefs, onChange }: { prefs: ClockPrefs | undefined; onChange: (p: ClockPrefs) => void }) {
  const now = useNow(), here = shownZone(), home = cityAt(here), list = (prefs ?? CLOCKS).list.filter(x => x.zone !== here), [pos, setPos] = useState<{ right: number; bottom: number } | null>(null), btn = useRef<HTMLButtonElement>(null), w = wallOf(here, now);
  const close = () => { setPos(null); btn.current?.focus({ preventScroll: true }); };
  return (<>
    <button ref={btn} type="button" className="ck-bar" aria-haspopup="dialog" aria-expanded={!!pos} title="The real time. Press for other cities, exchanges, and what time it is there" onClick={() => { const r = btn.current!.getBoundingClientRect(); setPos(pos ? null : { right: Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - 780)), bottom: Math.max(8, Math.min(window.innerHeight - r.top + 8, window.innerHeight - 200)) }); }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
      <span className="ck-home"><b className="mono">{two(w.h)}:{two(w.mi)}<i>:{two(w.s)}</i></b> {home.city}</span>
      {list.filter(x => x.pin).map(x => { const c = cityAt(x.zone), s = stateAt(c, now); return <span key={x.zone} className="ck-pin"><i className={'dot' + (s?.open ? ' ok' : ' off')} aria-hidden="true" /><b className="mono">{hm(x.zone, now)}</b> {c.city}</span>; })}</button>
    {pos && createPortal(<Panel now={now} home={home} list={list} style={pos} btn={btn} onChange={l => onChange({ ...(prefs ?? CLOCKS), list: l })} onClose={close} />, document.fullscreenElement ?? document.body)}
  </>);
}

function Panel({ now, home, list, style, btn, onChange, onClose }: { now: number; home: City; list: ClockPrefs['list']; style: { right: number; bottom: number }; btn: React.RefObject<HTMLButtonElement | null>; onChange: (l: ClockPrefs['list']) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), done = useRef(onClose); done.current = onClose; const [at, setAt] = useState<number | null>(null), [over, setOver] = useState<number | null>(null), [typed, setTyped] = useState<string | null>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true }); const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) done.current(); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); done.current(); } };
    window.addEventListener('pointerdown', out); window.addEventListener('keydown', key, true); return () => { window.removeEventListener('pointerdown', out); window.removeEventListener('keydown', key, true); };
  }, [btn]);
  // one day of his own: from midnight to midnight here
  const W = wallOf(home.zone, now), t0 = utcOf(home.zone, W.y, W.mo, W.d, 0), look = over ?? at ?? null, t = look ?? now, x = (ms: number) => (ms - t0) / DAY * 100, set = (min: number) => utcOf(home.zone, W.y, W.mo, W.d, min), pick = (e: React.PointerEvent<HTMLElement>) => { const r = e.currentTarget.getBoundingClientRect(); return set(Math.max(0, Math.min(1435, Math.round((e.clientX - r.left) / r.width * 288) * 5))); };
  const rows = [home, ...list.map(l => cityAt(l.zone))], free = CITIES.filter(c => c.zone !== home.zone && !list.some(l => l.zone === c.zone)), mine = wallOf(home.zone, t), minute = mine.h * 60 + mine.mi;
  return (<div ref={box} className="ck-panel" role="dialog" aria-label="World clock" tabIndex={-1} style={style}>
    <header><h2>World clock</h2><p>{WD[W.wd]} {W.d} {MON[W.mo - 1]} {W.y}</p><button type="button" className="icon-btn" onClick={onClose} aria-label="Close the world clock">×</button></header>
    <div className="ck-ask"><label>When it is <input type={FINGER ? 'time' : 'text'} className="ck-when" autoComplete="off" spellCheck={false} value={typed ?? `${two(mine.h)}:${two(mine.mi)}`} onFocus={e => { if (!FINGER) e.currentTarget.select(); }} onBlur={() => setTyped(null)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} onChange={e => { if (!FINGER) setTyped(e.target.value); const m = readTime(e.target.value); if (m != null) setAt(set(m)); }} /> in {home.city}</label>{look != null ? <button type="button" className="btn small" onClick={() => { setAt(null); setOver(null); }}>Back to now</button> : <span className="muted">This is now. Type another time, or point at the day below.</span>}</div>
    <div className="ck-rows">
      {rows.map((c, i) => <Row key={c.zone} c={c} t={t} t0={t0} now={now} looking={look != null} here={home.zone} line={x(t)} onPoint={e => { if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId); if (e.buttons) setAt(pick(e)); }} pin={i ? !!list[i - 1].pin : null} onPin={() => onChange(list.map(l => (l.zone === c.zone ? { ...l, pin: !l.pin } : l)))} onDrop={() => onChange(list.filter(l => l.zone !== c.zone))} />)}
      <div className="ck-axis" aria-hidden="true"><span />{<div>{[0, 3, 6, 9, 12, 15, 18, 21, 24].map(k => <i key={k} style={{ left: `${k / 24 * 100}%` }}>{two(k % 24)}</i>)}</div>}</div>
      <div className="ck-field"><span /><div className="ck-lines"><u className="now" style={{ left: `${x(now)}%` }} />{look != null && <u className="look" style={{ left: `${x(t)}%` }}><b>{hm(home.zone, t)}</b></u>}
        <input type="range" min={0} max={1435} step={5} value={Math.round(minute / 5) * 5} aria-label={`Time in ${home.city}`} aria-valuetext={hm(home.zone, t)} onChange={e => setAt(set(Number(e.target.value)))} onPointerMove={e => { if (e.pointerType === 'mouse' && !e.buttons) setOver(pick(e)); }} onPointerLeave={() => setOver(null)} onPointerDown={e => { setOver(null); setAt(pick(e)); }} /></div></div>
    </div>
    <footer>{free.length > 0 && list.length < 12 && <select aria-label="Add a city" value="" onChange={e => onChange([...list, { zone: e.target.value, ...(list.filter(l => l.pin).length < 3 ? { pin: true } : {}) }])}><option value="" disabled>+ Add a city</option>{free.map(c => <option key={c.zone} value={c.zone}>{c.city}{c.ex ? `, ${c.ex.name.replace(/^.*\((.*)\)$/, '$1')}` : ''}</option>)}</select>}
      <p><i className="k open" /> open <i className="k late" /> futures and options only <i className="k night" /> night there. Regular hours; holidays are known for NSE and New York.</p></footer>
  </div>);
}
/** One city: its time, its day as a band in his time, and what its exchange does. */
function Row({ c, t, t0, now, looking, here, line, onPoint, pin, onPin, onDrop }: { c: City; t: number; t0: number; now: number; looking: boolean; here: string; /** on a phone every city has the line in its own day, and the day answers the finger */ line: number; onPoint: (e: React.PointerEvent<HTMLDivElement>) => void; /** null: his own place */ pin: boolean | null; onPin: () => void; onDrop: () => void }) {
  const open = useMemo(() => spans(c, t0, t0 + DAY), [c, t0]), nights = useMemo(() => { const out: [number, number][] = []; for (let k = -1; k <= 2; k++) { const w = wallOf(c.zone, t0 + k * DAY), m = utcOf(c.zone, w.y, w.mo, w.d, 0); out.push([m - 2 * 3_600_000, m + 6 * 3_600_000]); } return out; }, [c, t0]), mids = nights.map(n => n[0] + 2 * 3_600_000).filter(m => m > t0 + 60_000 && m < t0 + DAY - 60_000);
  const w = wallOf(c.zone, t), S = stateAt(c, t), pc = (v: number) => Math.max(0, Math.min(100, (v - t0) / DAY * 100)), day = wallOf(here, t), other = w.d !== day.d, gap = offsetAt(c.zone, t) - offsetAt(here, t);
  const says = !c.ex ? gapText(gap) : !S ? 'closed' : looking ? (S.open ? (S.late ? `only ${c.ex.late!.name} open then` : 'open then') : 'closed then') : S.open ? `${S.late ? `${c.ex.late!.name} open` : 'open'}, closes ${hm(here, S.at)}` : S.at - t < DAY ? `opens ${hm(here, S.at)}, in ${wait(S.at - now)}` : `opens ${WD[wallOf(here, S.at).wd]} ${hm(here, S.at)}`;
  return (<div className={'ck-row' + (pin == null ? ' home' : '')}>
    <div className="ck-name"><b>{c.city}</b><small title={c.ex ? `${c.ex.name}. ${gapText(gap)}` : undefined}>{c.ex && <i className={'dot' + (S?.open ? ' ok' : ' off')} aria-hidden="true" />}{says}</small></div>
    <div className="ck-day" role="img" onPointerDown={onPoint} onPointerMove={onPoint} aria-label={c.ex ? `${c.ex.name}: ${open.filter(s => !s.late).map(s => `${hm(here, s.a)} to ${hm(here, s.b)}`).join(', ') || 'closed'} in your time` : `${c.city}, no exchange`}>
      {nights.map(([a, b]) => pc(b) > pc(a) && <i key={a} className="night" style={{ left: `${pc(a)}%`, width: `${pc(b) - pc(a)}%` }} />)}{open.map(s => <i key={s.a} className={s.late ? 'late' : 'open'} style={{ left: `${pc(s.a)}%`, width: `${pc(s.b) - pc(s.a)}%` }} />)}{mids.map(m => <s key={m} style={{ left: `${pc(m)}%` }}><em>{WD[wallOf(c.zone, m + 60_000).wd]}</em></s>)}<u className={looking ? 'look' : 'now'} style={{ left: `${line}%` }} /></div>
    <div className="ck-time"><b className="mono">{two(w.h)}:{two(w.mi)}</b><small title={c.zone === here ? undefined : gapText(gap)}>{c.zone === here ? 'here' : `${other ? WD[w.wd] + ' ' : ''}${gapShort(gap)}`}</small></div>
    {pin == null ? <span className="ck-acts" /> : <span className="ck-acts"><button type="button" className={'ck-pinb' + (pin ? ' on' : '')} aria-pressed={pin} onClick={onPin} title={pin ? 'Take it out of the bar at the bottom' : 'Show it in the bar at the bottom'} aria-label={`${c.city} in the bar`}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7" /></svg></button><button type="button" className="ck-pinb" onClick={onDrop} aria-label={`Remove ${c.city}`} title="Remove">×</button></span>}
  </div>);
}
