import { useRef } from 'react';

interface Props {
  /** 'vertical' = a bar between left and right (drag sideways); 'horizontal' = a bar between top and bottom. */
  orientation: 'vertical' | 'horizontal';
  value: number; min: number; max: number;
  /** +1: dragging right/down makes the value bigger; -1: dragging right/down makes it smaller. */
  dir: 1 | -1;
  label: string;
  onChange: (v: number) => void;   // while dragging
  onCommit: (v: number) => void;   // drag finished, key pressed or reset
  onReset: () => void;
}

/** Drag bar for resizing panels. Mouse, touch and keyboard (arrow keys, Home/End). */
export function Splitter({ orientation, value, min, max, dir, label, onChange, onCommit, onReset }: Props) {
  const drag = useRef<{ start: number; v0: number; v: number } | null>(null);
  const clamp = (v: number) => Math.round(Math.max(min, Math.min(max, v)));
  const pos = (e: React.PointerEvent) => (orientation === 'vertical' ? e.clientX : e.clientY);
  return (
    <div
      className={'splitter ' + orientation}
      role="separator" aria-orientation={orientation} aria-label={label}
      aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      title={label + ' (drag; double-click to reset)'}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { start: pos(e), v0: value, v: value }; document.body.classList.add('resizing'); }}
      onPointerMove={e => { const d = drag.current; if (!d) return; d.v = clamp(d.v0 + dir * (pos(e) - d.start)); onChange(d.v); }}
      onPointerUp={() => { const d = drag.current; drag.current = null; document.body.classList.remove('resizing'); if (d && d.v !== d.v0) onCommit(d.v); }}
      onPointerCancel={() => { drag.current = null; document.body.classList.remove('resizing'); }}
      onDoubleClick={onReset}
      onKeyDown={e => {
        const step = e.shiftKey ? 60 : 20;
        const grow = orientation === 'vertical' ? (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) : (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
        if (grow) { e.preventDefault(); const v = clamp(value + grow * dir * step); onChange(v); onCommit(v); }
        else if (e.key === 'Home') { e.preventDefault(); onChange(min); onCommit(min); }
        else if (e.key === 'End') { e.preventDefault(); onChange(max); onCommit(max); }
      }}
    ><span aria-hidden="true" /></div>
  );
}
