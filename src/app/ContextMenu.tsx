import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem { label: string; hint?: string; onClick: () => void; disabled?: boolean }

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const first = ref.current?.querySelector('button'); first?.focus();
    const off = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close.current(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('mousedown', off); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('mousedown', off); window.removeEventListener('keydown', key); };
  }, []);                                                     // once: the first entry must not take the focus again at every redraw (0.26.3)
  const left = Math.min(x, window.innerWidth - 240), top = Math.min(y, window.innerHeight - items.length * 36 - 16);
  // in full screen only the full-screen element is visible, so the menu goes inside it
  return createPortal(
    <div className="ctx" role="menu" ref={ref} style={{ left, top }}>
      {items.map(it => (
        <button key={it.label} role="menuitem" disabled={it.disabled} onClick={() => { it.onClick(); onClose(); }}>
          <span>{it.label}</span>{it.hint && <span className="muted mono">{it.hint}</span>}
        </button>
      ))}
    </div>
  , document.fullscreenElement ?? document.body);
}
