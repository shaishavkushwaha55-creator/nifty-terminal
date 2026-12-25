// Which market SIM shows (0.43.0): NIFTY or NAS100, at the price in the top bar and in the Markets window; in a competition which of them (0.47.0). Each has its own account, drawings and journal.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MARKETS, defOf, type MarketDef, type MarketId } from '../core/markets';
import { cityOf, clockText, shownZone, utcOf, wallOf } from '../core/time';
import { resting, type Hello } from '../core/arena/ArenaFeed';
import { MOST_CUPS, ROLES } from '../core/arena/rules';

/** What a competition is doing now, in a word or two. */
export const stateWord = (h: Hello) => (resting(h) ? 'Market closed' : ({ lobby: 'Starts soon', live: 'LIVE', paused: 'Market closed', ended: 'Over' })[h.st]);
/** "19:00 to 01:30" in the player's time zone, on the market's day of this moment: New York's summer time moves it. */
export function sessionText(d: MarketDef, at: number): string { const w = wallOf(d.zone, at), o = utcOf(d.zone, w.y, w.mo, w.d, d.open); return `${clockText(o)} to ${clockText(o + d.minutes * 60_000)}`; }
/** The hours of his own NIFTY market, as this device saw it last: one that began before 0.60.0 closes at 15:30. */
const LATE = 'maarg-nifty-late', nifty = () => { try { return defOf('nifty', localStorage.getItem(LATE) === '1'); } catch { return MARKETS.nifty; } };
export const sawNifty = (late: boolean) => { try { if (late) localStorage.setItem(LATE, '1'); else localStorage.removeItem(LATE); } catch { /* the usual hours are shown */ } };
const list = () => (Object.keys(MARKETS) as MarketId[]).map(m => (m === 'nifty' ? nifty() : MARKETS[m])), money = (d: MarketDef) => (d.money === '₹' ? 'options and futures, in ₹' : 'in $ and ₹');

export function MarketList({ now, at, onPick, role = 'menuitemradio' }: { now: MarketId; /** the market's moment now, UTC */ at: number; onPick: (m: MarketId) => void; role?: 'menuitemradio' | 'radio' }) {
  return (<>{list().map(d => <button key={d.id} type="button" role={role} aria-checked={d.id === now} className={'mk-item' + (d.id === now ? ' on' : '')} onClick={() => onPick(d.id)}>
    <b>{d.name}</b><span>{d.full} · {money(d)}</span><small className="mono">{sessionText(d, at)} ({cityOf(shownZone())})</small></button>)}</>);
}

/** A button with a list below it (or, kind 'dialog', a few settings): Esc, a click outside, arrow keys. */
export function Drop({ label, name, title, menu, kind = 'menu', className = 'sym-btn', children }: { label: string; name: string; title: string; menu: string; kind?: 'menu' | 'dialog'; className?: string; children: (close: () => void) => ReactNode }) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null), btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return; box.current?.querySelector<HTMLElement>('[aria-checked=true], input:checked')?.focus();
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setPos(null); }, k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPos(null); btn.current?.focus(); } if (kind === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { const l = [...box.current!.querySelectorAll('button')], i = l.indexOf(document.activeElement as HTMLButtonElement); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length]?.focus(); e.preventDefault(); } };
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k, true); return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k, true); };
  }, [pos, kind]);
  return (<>
    <button ref={btn} type="button" className={className} aria-haspopup={kind} aria-expanded={!!pos} aria-label={label} title={title}
      onClick={() => { const r = btn.current!.getBoundingClientRect(); setPos(pos ? null : { left: Math.max(8, Math.min(r.left, window.innerWidth - (kind === 'menu' ? 348 : 408))), top: r.bottom + 6 }); }}>{name} <span aria-hidden="true">▾</span></button>
    {pos && createPortal(<div ref={box} className={'mk-menu' + (kind === 'menu' ? '' : ' mk-set')} role={kind} aria-label={menu} style={pos}>{children(() => { setPos(null); btn.current?.focus(); })}</div>, document.body)}
  </>);
}
export function MarketMenu({ now, at, onPick }: { now: MarketId; at: number; onPick: (m: MarketId) => void }) {
  return (<Drop label={`Symbol: ${MARKETS[now].name}`} name={MARKETS[now].name} title={`${MARKETS[now].full}. Click to open another market.`} menu="Symbols">{close => <>
    <MarketList now={now} at={at} onPick={m => { close(); if (m !== now) onPick(m); }} />
    <p>Each market has its own account, drawings and journal. The one you leave waits where it is.</p></>}</Drop>);
}
/** The same place in Multiplayer (0.47.0): another competition, and with it perhaps another market. may: its market can be opened; else the window to join it comes up. onStart: the Master
 *  makes a new one from here, on a market that has none now, or on any (0.47.1: before, whoever looked for NAS100 where SIM has it found nothing). */
export function CupMenu({ cups, now, name, may, most = MOST_CUPS, onPick, onStart }: { cups: Hello[]; /** so many can run at the same time */ most?: number; now: string; name: string; may: (h: Hello) => boolean; onPick: (h: Hello) => void; onStart?: (m: MarketId | null) => void }) {
  const at = cups.find(h => h.id === now), run = cups.filter(h => h.st !== 'ended'), none = list().filter(d => !run.some(h => (h.market ?? 'nifty') === d.id)), full = run.length >= most;
  return (<Drop label={`Competition: ${at?.name ?? 'older market'}, ${name}`} name={name} title={`${at?.name ?? 'This market'} on ${name}. Click for the other competitions and markets.`} menu="Competitions">{close => <>
    {cups.map(h => <button key={h.id} type="button" role="menuitemradio" aria-checked={h.id === now} className={'mk-item cup' + (h.id === now ? ' on' : '')} onClick={() => { close(); if (h.id !== now) onPick(h); }}>
      <b>{h.name}</b><small className={stateWord(h) === 'LIVE' ? 'live' : ''}>{stateWord(h)}</small><span>{MARKETS[h.market ?? 'nifty'].name} · {h.players} player{h.players === 1 ? '' : 's'} · {h.me ? ROLES[h.me.role].name : may(h) ? (h.out ? 'you left it' : 'you manage it') : h.asked ? 'you asked to join' : 'not joined yet'}{h.live ? ' · live server' : ''}</span></button>)}
    {onStart && !full && none.map(d => <button key={d.id} type="button" role="menuitem" className="mk-item cup new" onClick={() => { close(); onStart(d.id); }}><b>{d.name}</b><small>Start one</small><span>No {d.name} competition now. {d.options ? 'Options and futures, in ₹' : 'From 0.1 lots, in $ and ₹'}</span></button>)}
    {onStart && !full && !none.length && <button type="button" role="menuitem" className="mk-item cup new" onClick={() => { close(); onStart(null); }}><b>+ New competition</b><span>Next to the others, on {list().map(d => d.name).join(' or ')}</span></button>}
    {!onStart && none.length > 0 && <p>{none.map(d => d.name).join(', ')}: no competition now. The Master can start one.</p>}
    {run.length > 1 && <p>Each competition has its own account, drawings, alerts and journal. In the one you leave, your orders, targets and stops keep working. Alerts ring only for the one on your screen.</p>}</>}</Drop>);
}
