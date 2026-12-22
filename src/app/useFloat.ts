// A small bar that floats over the chart (favourites, selected drawing): dragged by its grip, its place is remembered as a share
// of the free area. That area leaves out the drawing rail, the price legend, and both axes, so a bar never covers them (0.29.0).
import { useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';

export interface Place { x: number; y: number }
const ROOM = { left: 44, right: 80, top: 28, bottom: 30 };
export function useFloat(pos: Place, onPos: (p: Place) => void) {
  const ref = useRef<HTMLDivElement>(null), [live, setLive] = useState<Place | null>(null), at = live ?? pos;
  const style: CSSProperties = { left: `calc(${ROOM.left}px + (100% - ${ROOM.left + ROOM.right}px) * ${at.x})`, top: `calc(${ROOM.top}px + (100% - ${ROOM.top + ROOM.bottom}px) * ${at.y})`, transform: `translate(${-at.x * 100}%, ${-at.y * 100}%)` };
  const onGrip = (e: RPointerEvent) => {
    const bar = ref.current, host = bar?.parentElement; if (!bar || !host) return;
    e.preventDefault(); (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const h = host.getBoundingClientRect(), b = bar.getBoundingClientRect(), dx = e.clientX - b.left, dy = e.clientY - b.top, share = (v: number, room: number) => Math.max(0, Math.min(1, v / Math.max(1, room)));
    const place = (cx: number, cy: number) => ({ x: share(cx - dx - h.left - ROOM.left, h.width - ROOM.left - ROOM.right - b.width), y: share(cy - dy - h.top - ROOM.top, h.height - ROOM.top - ROOM.bottom - b.height) });
    const move = (ev: PointerEvent) => setLive(place(ev.clientX, ev.clientY));
    const up = (ev: PointerEvent) => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); setLive(null); if (ev.type === 'pointerup') onPos(place(ev.clientX, ev.clientY)); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  return { ref, style, onGrip, low: at.y > 0.5 };
}
