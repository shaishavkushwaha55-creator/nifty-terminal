// Typing without surprises (0.26.3): what the terminal's windows and number boxes share.
import { useEffect, useRef, useState, type InputHTMLAttributes, type Ref, type PointerEvent as ReactPointerEvent } from 'react';

/** For a window (dialog): it takes the focus once, when it opens, and gives it back when it closes; Esc closes it.
 *  Before 0.26.3 the windows took the focus again at every redraw of the terminal (several times a second while the market
 *  runs, and after every letter in Settings), so a box lost most of what was typed. */
export function useDialog<T extends HTMLElement = HTMLDivElement>(onClose: () => void) {
  const box = useRef<T>(null), close = useRef(onClose); close.current = onClose;
  const opener = useRef<Element | null | undefined>(undefined);
  if (opener.current === undefined) opener.current = typeof document === 'undefined' ? null : document.activeElement;   // before the window exists
  useEffect(() => {
    if (!box.current?.contains(document.activeElement)) box.current?.focus();        // a box inside that wants the focus first keeps it
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      const o = opener.current as HTMLElement | null; if (o && o !== document.body && document.contains(o)) o.focus?.({ preventScroll: true });
    };
  }, []);
  return box;
}

/** A window that moves when its head is dragged (0.32.0), so the chart behind it stays in sight. Its head never leaves the screen. */
export function useMove() {
  const [at, setAt] = useState({ x: 0, y: 0 }), d = useRef<{ x: number; y: number; ax: number; ay: number; l: number; t: number; w: number } | null>(null);
  return {
    style: at.x || at.y ? { transform: `translate(${at.x}px, ${at.y}px)` } : undefined,
    head: {
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => { if (e.button !== 0 || (e.target as HTMLElement).closest('button,input,select')) return; e.currentTarget.setPointerCapture(e.pointerId); const r = e.currentTarget.getBoundingClientRect(); d.current = { x: e.clientX, y: e.clientY, ax: at.x, ay: at.y, l: r.left, t: r.top, w: r.width }; },
      onPointerMove: (e: ReactPointerEvent<HTMLElement>) => { const g = d.current; if (!g) return; const dx = Math.max(80 - g.l - g.w, Math.min(window.innerWidth - 80 - g.l, e.clientX - g.x)), dy = Math.max(-g.t, Math.min(window.innerHeight - 48 - g.t, e.clientY - g.y)); setAt({ x: g.ax + dx, y: g.ay + dy }); },
      onPointerUp: () => { d.current = null; }, onPointerCancel: () => { d.current = null; }
    }
  };
}

interface NumBoxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'min' | 'max' | 'type'> {
  value: number; min: number; max: number; onValue: (v: number) => void; ref?: Ref<HTMLInputElement>;
  /** live: every valid number counts at once. done: it counts after Enter or when the box is left. */
  when?: 'live' | 'done';
}
/** A number box that keeps what you type: it can be emptied, and a half-typed number is never replaced by the old one. When you
 *  leave it with something that is not a number in range, the last good number comes back. */
export function NumBox({ value, min, max, onValue, when = 'live', onBlur, onKeyDown, ...rest }: NumBoxProps) {
  const [text, setText] = useState<string | null>(null);           // null: nobody is typing
  const read = (s: string) => { const v = Number(s); return s.trim() !== '' && Number.isFinite(v) && v >= min && v <= max ? v : null; };
  const finish = () => { if (text == null) return; const v = read(text); if (v != null && v !== value) onValue(v); setText(null); };
  return <input type="number" {...rest} min={min} max={max} value={text ?? String(value)} aria-invalid={text != null && read(text) == null ? true : undefined}
    onChange={e => { setText(e.target.value); const v = read(e.target.value); if (when === 'live' && v != null && v !== value) onValue(v); }}
    onBlur={e => { finish(); onBlur?.(e); }} onKeyDown={e => { if (e.key === 'Enter') finish(); onKeyDown?.(e); }} />;
}

/** Next to a Save button: something typed is not saved yet, or it was saved just now. */
export function SaveNote({ changed, ok, saved }: { changed: boolean; ok: boolean; saved: boolean }) {
  return changed ? <span className="save-note" role="status">{ok ? 'Not saved yet: press Enter or the button' : 'Not saved yet'}</span> : saved ? <span className="save-note ok" role="status">Saved ✓</span> : null;
}
