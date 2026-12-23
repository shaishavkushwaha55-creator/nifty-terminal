// Which market SIM shows (0.43.0): NIFTY or NAS100, at the price in the top bar and in the Markets window. Each has its own account, drawings and journal.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MARKETS, type MarketDef, type MarketId } from '../core/markets';
import { cityOf, clockText, shownZone, utcOf, wallOf } from '../core/time';

/** "19:00 to 01:30" in the player's time zone, on the market's day of this moment: New York's summer time moves it. */
export function sessionText(d: MarketDef, at: number): string { const w = wallOf(d.zone, at), o = utcOf(d.zone, w.y, w.mo, w.d, d.open); return `${clockText(o)} to ${clockText(o + d.minutes * 60_000)}`; }
const list = Object.values(MARKETS), money = (d: MarketDef) => (d.money === '₹' ? 'options and futures, in ₹' : 'in $ and ₹');

export function MarketList({ now, at, onPick, role = 'menuitemradio' }: { now: MarketId; /** the market's moment now, UTC */ at: number; onPick: (m: MarketId) => void; role?: 'menuitemradio' | 'radio' }) {
  return (<>{list.map(d => <button key={d.id} type="button" role={role} aria-checked={d.id === now} className={'mk-item' + (d.id === now ? ' on' : '')} onClick={() => onPick(d.id)}>
    <b>{d.name}</b><span>{d.full} · {money(d)}</span><small className="mono">{sessionText(d, at)} ({cityOf(shownZone())})</small></button>)}</>);
}

export function MarketMenu({ now, at, onPick }: { now: MarketId; at: number; onPick: (m: MarketId) => void }) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null), btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return; box.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setPos(null); }, k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPos(null); btn.current?.focus(); } if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const l = [...box.current!.querySelectorAll('button')], i = l.indexOf(document.activeElement as HTMLButtonElement); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length]?.focus(); e.preventDefault(); } };
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k, true); return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k, true); };
  }, [pos]);
  return (<>
    <button ref={btn} type="button" className="sym-btn" aria-haspopup="menu" aria-expanded={!!pos} aria-label={`Symbol: ${MARKETS[now].name}`} title={`${MARKETS[now].full}. Click to open another market.`}
      onClick={() => { const r = btn.current!.getBoundingClientRect(); setPos(pos ? null : { left: Math.max(8, Math.min(r.left, window.innerWidth - 348)), top: r.bottom + 6 }); }}>{MARKETS[now].name} <span aria-hidden="true">▾</span></button>
    {pos && createPortal(<div ref={box} className="mk-menu" role="menu" aria-label="Symbols" style={pos}>
      <MarketList now={now} at={at} onPick={m => { setPos(null); btn.current?.focus(); if (m !== now) onPick(m); }} />
      <p>Each market has its own account, drawings and journal. The one you leave waits where it is.</p>
    </div>, document.body)}
  </>);
}
