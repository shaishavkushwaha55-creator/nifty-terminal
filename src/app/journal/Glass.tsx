// The glass of the Journal (0.54.0): the bar that floats over the page, the drop of light that runs to the chosen tab, and the plates that the numbers lie on.
// The bar bends what lies behind it at its rim, like a real piece of glass (an SVG displacement map in backdrop-filter: Chrome and Edge on a computer); elsewhere it only blurs.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLook } from './looks';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Browsers that can use an SVG filter behind an element. A phone gets the plain blur: scrolling stays smooth. */
const bends = () => { const n = navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }; return !!n.userAgentData?.brands.some(b => b.brand === 'Chromium') && matchMedia('(pointer: fine)').matches; };
/** Where each point at the rim takes its picture from: red to the side, green up and down, grey in the middle where nothing bends. */
function rimMap(w: number, h: number, bezel: number): string {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); if (!g) return ''; const im = g.createImageData(w, h), r = h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const cx = Math.max(r, Math.min(w - r, x + 0.5)), dx = x + 0.5 - cx, dy = y + 0.5 - r, l = Math.hypot(dx, dy) || 1, d = r - l, m = d < 0 ? 0 : Math.max(0, 1 - d / bezel) ** 2, i = (y * w + x) * 4; im.data[i] = 128 - dx / l * m * 127; im.data[i + 1] = 128 - dy / l * m * 127; im.data[i + 2] = 128; im.data[i + 3] = 255; }
  g.putImageData(im, 0, 0); return c.toDataURL();
}
/** A floating piece of glass. */
export function GlassBar({ className, label, children }: { className?: string; label: string; children: ReactNode }) {
  const glass = useLook().id === 'glass', ref = useRef<HTMLDivElement>(null), id = 'jr-rim' + useId().replace(/:/g, ''), [map, setMap] = useState<{ w: number; h: number; url: string } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el || !glass || !bends()) { setMap(null); return; } let t: ReturnType<typeof setTimeout> | null = null;
    const make = () => { const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight); if (w > 40 && h > 20 && h < 120) setMap(m => (m && m.w === w && m.h === h ? m : { w, h, url: rimMap(w, h, Math.min(20, h / 2.4)) })); }; make();
    const o = new ResizeObserver(() => { if (t) clearTimeout(t); t = setTimeout(make, 120); }); o.observe(el); return () => { o.disconnect(); if (t) clearTimeout(t); };
  }, [glass]);
  return (<div ref={ref} className={'glass ' + (className ?? '')} role="group" aria-label={label} style={map ? { backdropFilter: `url(#${id}) saturate(1.5) brightness(1.08)` } : undefined}>
    {map && <svg className="jr-defs" width="0" height="0" aria-hidden="true"><filter id={id} x="0" y="0" width={map.w} height={map.h} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB"><feGaussianBlur in="SourceGraphic" stdDeviation="4" result="b" /><feImage href={map.url} x="0" y="0" width={map.w} height={map.h} preserveAspectRatio="none" result="m" /><feDisplacementMap in="b" in2="m" scale="44" xChannelSelector="R" yChannelSelector="G" /></filter></svg>}
    {children}</div>);
}

/** Tabs with a drop of glass under the chosen one. It stretches to the next tab and gathers itself there. */
export function LensTabs<T extends string>({ items, value, onPick, label, className }: { items: { id: T; name: string; n?: number; icon?: ReactNode }[]; value: T; onPick: (id: T) => void; label: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null), lens = useRef<HTMLElement>(null), at = useRef<{ x: number; w: number } | null>(null), run = useRef<Animation | null>(null), words = items.map(x => x.name + (x.n ?? '')).join('|');
  useLayoutEffect(() => {
    const place = (move: boolean) => {
      const el = box.current?.querySelector<HTMLElement>('[aria-selected=true]'), l = lens.current; if (!el || !l) return; const to = { x: el.offsetLeft, w: el.offsetWidth }, was = at.current; if (was && was.x === to.x && was.w === to.w) return; at.current = to; l.style.transform = `translateX(${to.x}px)`; l.style.width = to.w + 'px'; run.current?.cancel();
      if (move && was && !still() && l.animate) { const a = Math.min(was.x, to.x), b = Math.max(was.x + was.w, to.x + to.w); run.current = l.animate([{ transform: `translateX(${was.x}px)`, width: was.w + 'px' }, { transform: `translateX(${a}px)`, width: b - a + 'px', offset: 0.42 }, { transform: `translateX(${to.x}px)`, width: to.w + 'px' }], { duration: 380, easing: 'cubic-bezier(.3,.7,.2,1)' }); }
    };
    place(true); const o = new ResizeObserver(() => { at.current = null; place(false); }); if (box.current) o.observe(box.current); return () => o.disconnect();
  }, [value, words]);      // not at every beat of the market behind the Journal
  const key = (e: React.KeyboardEvent) => { const go = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!go) return; e.preventDefault(); const i = items.findIndex(x => x.id === value), n = items[(i + go + items.length) % items.length]; onPick(n.id); box.current?.querySelector<HTMLElement>(`[data-id="${n.id}"]`)?.focus(); };
  return (<div ref={box} className={'lens-tabs ' + (className ?? '')} role="tablist" aria-label={label} onKeyDown={key}><i ref={lens} className="lens" aria-hidden="true" />
    {items.map(x => <button key={x.id} type="button" role="tab" data-id={x.id} aria-selected={x.id === value} tabIndex={x.id === value ? 0 : -1} onClick={() => onPick(x.id)}>{x.icon}<span>{x.name}</span>{x.n != null && <small>{x.n}</small>}</button>)}</div>);
}

/** A plate with a heading; table: the same numbers as rows, behind a small button. */
export function Plate({ title, note, table, className, action, children }: { title: string; note?: ReactNode; table?: ReactNode; className?: string; action?: ReactNode; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false); useEffect(() => { if (!table) setAsTable(false); }, [table]);
  return (<section className={'plate ' + (className ?? '')} aria-label={title}><header><h3>{title}</h3>{action}{table && <button type="button" className={'jr-tbl' + (asTable ? ' on' : '')} aria-pressed={asTable} onClick={() => setAsTable(v => !v)} title={asTable ? 'Show the graph' : 'Show the numbers as a table'}>{asTable ? 'Graph' : 'Table'}</button>}</header>{asTable && table ? <div className="jr-tablebox">{table}</div> : children}{note && <p className="jr-note">{note}</p>}</section>);
}
