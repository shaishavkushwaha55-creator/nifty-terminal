import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem {
  label: string; hint?: string; onClick?: () => void; disabled?: boolean;
  /** 0.29.0: a name on top, a line above this entry, a choice that is on, a red entry, entries behind this one. */
  head?: boolean; sep?: boolean; checked?: boolean; danger?: boolean; sub?: MenuItem[];
}

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose); close.current = onClose;
  const [sub, setSub] = useState<string | null>(null);              // the entry whose own list is open: it takes the place of the menu (also works on a phone)
  const [at, setAt] = useState({ left: x, top: y });
  const parent = sub ? items.find(i => i.label === sub) : null, list = parent?.sub ?? items;
  useEffect(() => {
    const off = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close.current(); };
    const key = (e: KeyboardEvent) => {
      const b = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])], i = b.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Escape') { e.preventDefault(); close.current(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); b[(i + 1) % b.length]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); b[(i - 1 + b.length) % b.length]?.focus(); }
      else if (e.key === 'ArrowRight' && b[i]?.dataset.sub) { e.preventDefault(); setSub(b[i].dataset.sub!); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setSub(null); }
      else if (e.key === 'Tab') close.current();
    };
    window.addEventListener('mousedown', off); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('mousedown', off); window.removeEventListener('keydown', key); };
  }, []);                                                     // once: the first entry must not take the focus again at every redraw (0.26.3)
  useLayoutEffect(() => {                                       // whole on the screen, whatever its size
    const r = ref.current!.getBoundingClientRect();
    setAt({ left: Math.max(6, Math.min(x, window.innerWidth - r.width - 6)), top: Math.max(6, Math.min(y, window.innerHeight - r.height - 6)) });
    ref.current!.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [x, y, sub]);
  // in full screen only the full-screen element is visible, so the menu goes inside it
  return createPortal(
    <div className="ctx" role="menu" ref={ref} style={at}>
      {parent && <button className="ctx-back" onClick={() => setSub(null)}><span>‹ {parent.label}</span></button>}
      {list.map(it => it.head ? <div key={it.label} className="ctx-head">{it.label}</div> : (
        <button key={it.label} role={it.checked == null ? 'menuitem' : 'menuitemcheckbox'} aria-checked={it.checked} aria-haspopup={it.sub ? 'menu' : undefined} data-sub={it.sub ? it.label : undefined} disabled={it.disabled}
          className={(it.sep ? 'sep ' : '') + (it.danger ? 'danger' : '')} onClick={() => { if (it.sub) { setSub(it.label); return; } it.onClick?.(); onClose(); }}>
          <span>{it.checked != null && <i className="ctx-tick" aria-hidden="true">{it.checked ? '✓' : ''}</i>}{it.label}</span>
          {it.sub ? <span className="muted" aria-hidden="true">›</span> : it.hint && <span className="muted mono">{it.hint}</span>}
        </button>
      ))}
    </div>
  , document.fullscreenElement ?? document.body);
}
