// The time zone of every time on this player's screen (0.39.0): at the right end of the bar under the chart; where that bar is not shown (a phone, Bar Replay,
// the bar switched off) in the corner below the prices, with the offset alone. Only labels change: candles, prices and volume stay as they are.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ZONES, cityOf, offsetAt, offsetText, shownZone, zoneLabel } from '../core/time';

export function ZoneMenu({ at, onPick, corner = false }: { /** the market's moment now: a zone's offset depends on it */ at: number; onPick: (zone: string) => void; corner?: boolean }) {
  const [pos, setPos] = useState<{ right: number; bottom: number } | null>(null), btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null), now = shownZone();
  useEffect(() => {
    if (!pos) return; box.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setPos(null); }, k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPos(null); btn.current?.focus(); } if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const l = [...box.current!.querySelectorAll('button')], i = l.indexOf(document.activeElement as HTMLButtonElement); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length]?.focus(); e.preventDefault(); } };
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k, true); return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k, true); };
  }, [pos]);
  return (<>
    <button ref={btn} className={corner ? 'zone-corner mono' : 'rb-zone'} aria-haspopup="menu" aria-expanded={!!pos} aria-label={`Time zone: ${zoneLabel(now, at)}`} title={`${zoneLabel(now, at)}. Every time on your screen is in this time zone.`}
      onClick={() => { const r = btn.current!.getBoundingClientRect(); setPos(pos ? null : { right: Math.max(8, window.innerWidth - r.right), bottom: window.innerHeight - r.top + 6 }); }}>{corner ? offsetText(offsetAt(now, at)) : <><span className="rb-utc">({offsetText(offsetAt(now, at))})</span> {cityOf(now)} <span aria-hidden="true">▾</span></>}</button>
    {pos && createPortal(<div ref={box} className="zone-menu" role="menu" aria-label="Time zone" style={pos}>
      {ZONES.map(z => <button key={z.id} role="menuitemradio" aria-checked={z.id === now} className={z.id === now ? 'on' : ''} onClick={() => { onPick(z.id); setPos(null); btn.current?.focus(); }}>{zoneLabel(z.id, at)}</button>)}
      <p>Changes only how times are written, on your screen.</p>
    </div>, document.fullscreenElement ?? document.body)}
  </>);
}
