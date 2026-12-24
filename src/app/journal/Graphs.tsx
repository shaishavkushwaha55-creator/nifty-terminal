// The graphs of the Journal (0.54.0), drawn as SVG and HTML without a library. Every number in them comes from core/bookStats.ts. Each graph can be read with the mouse, with a
// finger and with the arrow keys, and says its values in words; next to most of them stands the same as a table.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Group, Step } from '../../core/bookStats';
import { amount, brief } from '../../core/money';
import { useLook, type Look } from './looks';

export const plus = (v: number) => amount(v, { plus: true }), tone = (v: number | null | undefined) => (v == null || !Math.round(v * 100) ? '' : v > 0 ? 'up' : 'down');
/** 950 · 4.2k · 1.25L · 2.5Cr: thousands, lakhs and crores (or millions) in the room of a small cell. */
export const short = (v: number, sign = false) => brief(v, sign);
const still = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The width of an element, kept up to date. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null), [w, setW] = useState(0);
  useLayoutEffect(() => { const el = ref.current; if (!el) return; setW(el.clientWidth); const o = new ResizeObserver(() => setW(el.clientWidth)); o.observe(el); return () => o.disconnect(); }, []); return [ref, w];
}
/** Round values for an axis, about n of them, from below lo to above hi. */
export function ticks(lo: number, hi: number, n: number): number[] {
  if (!(hi > lo)) { hi = lo + 1; } const raw = (hi - lo) / Math.max(1, n), p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= raw - 1e-9)!, out: number[] = []; for (let v = Math.floor(lo / step + 1e-9) * step; v < hi + step - 1e-9; v += step) out.push(Math.round(v / step) * step || 0); return out;
}
interface P { x: number; y: number }
/** The slopes of a curve through points that never overshoots them (monotone cubic): what lies between two trades is not made up. */
function slopes(p: P[]): number[] {
  const n = p.length, d = p.slice(1).map((q, i) => (q.y - p[i].y) / (q.x - p[i].x || 1)), m = p.map((_, i) => (i === 0 ? d[0] ?? 0 : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i < n - 1; i++) { if (!d[i]) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b; if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; } } return m;
}
const r1 = (v: number) => Math.round(v * 10) / 10;
function lineOf(p: P[], m: number[]): string { return p.map((q, i) => { if (!i) return `M${r1(q.x)},${r1(q.y)}`; const a = p[i - 1], h = (q.x - a.x) / 3; return `C${r1(a.x + h)},${r1(a.y + m[i - 1] * h)} ${r1(q.x - h)},${r1(q.y - m[i] * h)} ${r1(q.x)},${r1(q.y)}`; }).join(''); }
/** The height of that curve somewhere between two of its points. */
function at(p: P[], m: number[], t: number): P { const i = Math.max(0, Math.min(p.length - 2, Math.floor(t))), f = Math.max(0, Math.min(1, t - i)), a = p[i], b = p[i + 1] ?? a, h = b.x - a.x, f2 = f * f, f3 = f2 * f; return p.length < 2 ? a : { x: a.x + h * f, y: (2 * f3 - 3 * f2 + 1) * a.y + (f3 - 2 * f2 + f) * h * m[i] + (-2 * f3 + 3 * f2) * b.y + (f3 - f2) * h * m[i + 1] }; }

/** The same points as a look draws them: joined straight, or as steps, where the account stays until the next trade. */
const pathOf = (p: P[], m: number[], how: Look['path']) => (how === 'smooth' ? lineOf(p, m) : p.map((q, i) => (!i ? `M${r1(q.x)},${r1(q.y)}` : how === 'step' ? `H${r1(q.x)}V${r1(q.y)}` : `L${r1(q.x)},${r1(q.y)}`)).join(''));
const along = (p: P[], m: number[], t: number, how: Look['path']): P => { if (how === 'smooth' || p.length < 2) return at(p, m, t); const i = Math.max(0, Math.min(p.length - 2, Math.floor(t))), f = Math.max(0, Math.min(1, t - i)), a = p[i], b = p[i + 1]; return how === 'step' ? { x: a.x + (b.x - a.x) * f, y: f > 0.999 ? b.y : a.y } : { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }; };

/** Where the finger or the mouse is, as the number of the nearest mark; and the same with the arrow keys. */
function useMarks(n: number, find: (x: number) => number, onPick?: (i: number) => void) {
  const [on, setOn] = useState<number | null>(null), box = useRef<HTMLDivElement>(null), was = useRef<number | null>(null); useEffect(() => setOn(null), [n]);
  const look = useCallback((e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(), i = find(e.clientX - r.left); setOn(i >= 0 && i < n ? i : null); return i; }, [find, n]);
  return { on, setOn, box, props: {
    onPointerMove: look, onPointerDown: (e: React.PointerEvent) => { was.current = on; look(e); }, onPointerLeave: () => setOn(null), onPointerCancel: () => setOn(null),
    onClick: (e: React.MouseEvent) => { const r = box.current!.getBoundingClientRect(), i = find(e.clientX - r.left); if (i < 0 || i >= n || !onPick) return; if ((e.nativeEvent as PointerEvent).pointerType === 'touch' && was.current !== i) return; onPick(i); },      // with a finger: the first tap shows the mark, the second one opens it
    onKeyDown: (e: React.KeyboardEvent) => { const go = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (go) { e.preventDefault(); setOn(o => Math.max(0, Math.min(n - 1, o == null ? (go > 0 ? 0 : n - 1) : o + go))); } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setOn(e.key === 'Home' ? 0 : n - 1); } else if (e.key === 'Enter' && on != null) onPick?.(on); else if (e.key === 'Escape') setOn(null); },
    onBlur: () => setOn(null), tabIndex: 0 } };
}
/** The words next to a mark: they stay inside the graph. */
function Tip({ x, y, w, children }: { x: number; y: number; w: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [s, setS] = useState({ w: 180, h: 90 }); useLayoutEffect(() => { const el = ref.current; if (el && (el.offsetWidth !== s.w || el.offsetHeight !== s.h)) setS({ w: el.offsetWidth, h: el.offsetHeight }); });
  const right = x + 34 + s.w < w, left = right ? x + 34 : Math.max(0, x - 34 - s.w), top = Math.max(-6, y - s.h / 2); return <div ref={ref} className="jg-tip" role="status" style={{ left, top }}>{children}</div>;
}

// ---------------------------------------------------------------- the path
/** The account trade by trade: a path, and a drop of glass that runs along it and shows the trade under it. Below it: how far the account was under its highest point. */
export function PathGraph({ steps, second, height, label, axis, tip, onPick }: { steps: Step[]; /** another line over the same trades, for example only the setup trades */ second?: { name: string; sums: number[] } | null; height: number; label: string; /** the trades that begin a new month, with its name; the first name of another year says the year */ axis: { i: number; text: string; year: string }[]; tip: (s: Step, i: number) => ReactNode; onPick: (s: Step) => void }) {
  const [ref, W] = useWidth<HTMLDivElement>(), look = useLook(), id = useId().replace(/:/g, ''), n = steps.length, small = W < 560, padL = 14, padR = small ? 62 : 84, out = small ? 26 : 34, top = 26, dip = small ? 34 : 44, H = height, base = H - dip - 34;
  const g = useMemo(() => {
    if (!W || !n) return null; const all = [0, ...steps.map(s => s.sum), ...(second?.sums ?? [])], lo = Math.min(...all), hi = Math.max(...all), room = Math.max(1, hi - lo) * 0.05, y0 = lo < 0 ? lo - room : 0, y1 = hi > 0 ? hi + room : 0, T = ticks(lo, hi, small ? 3 : 4).filter(v => v >= y0 && v <= y1), X = (i: number) => padL + (W - padL - padR) * (n ? i / n : 0), Y = (v: number) => base - (v - y0) / (y1 - y0) * (base - top);
    const p = [{ x: X(0), y: Y(0) }, ...steps.map((s, i) => ({ x: X(i + 1), y: Y(s.sum) }))], m = slopes(p), line = pathOf(p, m, look.path), q = second ? [{ x: X(0), y: Y(0) }, ...second.sums.map((v, i) => ({ x: X(i + 1), y: Y(v) }))] : null, dMin = Math.min(-1, ...steps.map(s => s.dd)), D = (v: number) => H - 22 - dip + v / dMin * (dip - 4);
    return { T, X, Y, p, m, line, area: `${line}L${r1(p[n].x)},${r1(Y(0))}L${r1(p[0].x)},${r1(Y(0))}Z`, two: q && pathOf(q, slopes(q), look.path), dMin, deep: steps.findIndex(s => s.dd === dMin), D, under: `M${r1(X(0))},${r1(D(0))}` + steps.map((s, i) => `L${r1(X(i + 1))},${r1(D(s.dd))}`).join('') + `L${r1(X(n))},${r1(D(0))}Z` };
  }, [W, H, steps, second, n, small, base, dip, padR, look.path]);
  const find = useCallback((x: number) => Math.max(0, Math.min(n - 1, Math.round((x - padL) / Math.max(1, W - padL - padR) * n) - 1)), [n, W, padR]);
  const M = useMarks(n, find, i => onPick(steps[i])), at1 = M.on ?? n - 1, R = small ? 21 : 27, Z = 1.75;
  // the drop slides along the path to the trade that is looked at
  const drop = useRef<SVGGElement>(null), big = useRef<SVGGElement>(null), pos = useRef(n), raf = useRef(0);
  useEffect(() => {
    if (!g) return; const to = at1 + 1, put = (t: number) => { const c = along(g.p, g.m, t, look.path); drop.current?.setAttribute('transform', `translate(${c.x.toFixed(2)},${c.y.toFixed(2)})`); big.current?.setAttribute('transform', `scale(${Z}) translate(${(-c.x).toFixed(2)},${(-c.y).toFixed(2)})`); };
    if (pos.current > n) pos.current = n; if (still() || Math.abs(to - pos.current) < 0.01) { pos.current = to; put(to); return; }
    const run = () => { const d = to - pos.current; if (Math.abs(d) < 0.02) { pos.current = to; put(to); return; } pos.current += d * 0.22; put(pos.current); raf.current = requestAnimationFrame(run); }; run(); return () => cancelAnimationFrame(raf.current);
  }, [g, at1, n, look.path]);
  const s = steps[at1], c = g ? g.p[at1 + 1] : null;
  return (
    <div ref={el => { ref.current = el; M.box.current = el; }} className="jg jg-path" style={{ height: H }} role="group" aria-label={label} {...M.props}>
      {g && <svg width={W} height={H} aria-hidden="true">
        <defs>
          <linearGradient id={id + 'a'} x1="0" x2="0" y1={top} y2={base} gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="var(--bk)" stopOpacity="0.34" /><stop offset="1" stopColor="var(--bk)" stopOpacity="0" /></linearGradient>
          {look.fill === 'hatch' && <pattern id={id + 'f'} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(38)"><path d="M0,0V7" stroke="var(--bk)" strokeWidth="1.1" strokeOpacity="0.42" /></pattern>}{look.fill === 'scan' && <pattern id={id + 'f'} width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0,0.5H4" stroke="var(--bk)" strokeWidth="1" strokeOpacity="0.34" /></pattern>}{look.fill === 'dots' && <pattern id={id + 'f'} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="2.5" cy="2.5" r="1.15" fill="var(--bk)" fillOpacity="0.55" /></pattern>}
          <clipPath id={id + 'c'}><circle r={R - 1} /></clipPath>
          <radialGradient id={id + 'g'} cx="0.34" cy="0.24" r="0.95"><stop offset="0" stopColor="#fff" stopOpacity="0.42" /><stop offset="0.34" stopColor="#fff" stopOpacity="0.07" /><stop offset="0.76" stopColor="#fff" stopOpacity="0.02" /><stop offset="1" stopColor="#fff" stopOpacity="0.26" /></radialGradient>
          <linearGradient id={id + 'r'} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.95" /><stop offset="0.4" stopColor="#fff" stopOpacity="0.18" /><stop offset="0.65" stopColor="#fff" stopOpacity="0.1" /><stop offset="1" stopColor="#fff" stopOpacity="0.6" /></linearGradient>
        </defs>
        {g.T.map(v => <g key={v}><line x1={padL} x2={W - padR + 6} y1={g.Y(v)} y2={g.Y(v)} className={v === 0 ? 'jg-zero' : 'jg-grid'} /><text x={W - padR + out} y={g.Y(v) + 4} className="jg-ax">{short(v)}</text></g>)}
        {axis.reduce<typeof axis>((l, a) => { const p = l[l.length - 1], text = p && a.year !== p.year ? `${a.text} ${a.year}` : a.text, W = (s: string) => s.length * 6.6; return p && g.X(a.i + 1) - g.X(p.i + 1) < Math.max(p.i ? 50 : 58, W(p.text) / (p.i ? 2 : 1) + W(text) / 2 + 8) ? l : [...l, { ...a, text }]; }, []).map(a => <text key={a.i} x={g.X(a.i + 1)} y={H - 4} className="jg-ax" textAnchor={a.i === 0 ? 'start' : 'middle'}>{a.text}</text>)}
        <g id={id + 'p'}>{look.fill !== 'none' && <path d={g.area} fill={look.fill === 'fade' ? `url(#${id}a)` : look.fill === 'flat' ? 'color-mix(in srgb, var(--bk) 12%, transparent)' : `url(#${id}f)`} />}<path d={g.line} className="jg-line" /></g>
        {g.two && <path d={g.two} className="jg-line two" />}
        {g.dMin < -1 && <><path d={g.under} className="jg-under" /><line x1={padL} x2={W - padR + 6} y1={g.D(0)} y2={g.D(0)} className="jg-grid" />{g.deep >= 0 && <text x={Math.max(padL + 4, Math.min(W - padR - 4, g.X(g.deep + 1)))} y={H - 22 + 1} textAnchor={g.X(g.deep + 1) < W / 2 ? 'start' : 'end'} className="jg-ax" dx={g.X(g.deep + 1) < W / 2 ? 6 : -6}>{short(g.dMin)} from the top</text>}</>}
        {M.on != null && c && <line x1={c.x} x2={c.x} y1={top - 8} y2={H - 24} className="jg-cross" />}
        <g ref={drop} className="jg-drop"><circle r={R} className="jg-drop-in" /><g className="jg-in" clipPath={`url(#${id}c)`}><g ref={big}><use href={`#${id}p`} />{g.T.includes(0) && <line x1={padL} x2={W - padR + 6} y1={g.Y(0)} y2={g.Y(0)} className="jg-zero" />}</g></g>
          <circle r={small ? 5 : 6} className={'jg-dot ' + tone(s.net)} /><circle className="jg-in" r={R - 0.5} fill={`url(#${id}g)`} /><circle className="jg-in" r={R - 0.75} fill="none" stroke={`url(#${id}r)`} strokeWidth="1.5" /><path d={`M${-R * 0.62},${-R * 0.5}A${R * 0.8},${R * 0.8} 0 0 1 ${-R * 0.08},${-R * 0.79}`} className="jg-shine" /></g>
      </svg>}
      {g && M.on != null && c && <Tip x={c.x} y={c.y} w={W}>{tip(s, M.on)}</Tip>}
    </div>);
}

// ---------------------------------------------------------------- columns
export interface Bar { key: string; label: string; value: number; n: number; tip: ReactNode; /** what stands under it, when there is room */ axis?: string; /** counts of losses (−1) or gains (1) */ sign?: number }
/** Columns up and down from zero: gains above, losses below. The best and the worst say their value. */
export function Columns({ bars, height, label, onPick, name = true, plain }: { bars: Bar[]; height: number; label: string; onPick?: (b: Bar) => void; /** names the best and the worst */ name?: boolean; /** counts, not money */ plain?: boolean }) {
  const [ref, W] = useWidth<HTMLDivElement>(), round = useLook().bar, n = bars.length, padR = plain ? 28 : 46, padB = 20, top = name ? 20 : 10, vals = bars.map(b => b.value), lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), slot = n ? (W - padR - 4) / n : 0, bw = Math.max(1.5, Math.min(22, slot * 0.64));
  const T = useMemo(() => ticks(lo, hi || 1, height < 140 ? 2 : 3), [lo, hi, height]), y0 = T[0], y1 = T[T.length - 1], under = name && lo < 0 ? 14 : 0, Y = (v: number) => height - padB - under - (v - y0) / (y1 - y0) * (height - padB - under - top), X = (i: number) => 2 + slot * (i + 0.5);
  const M = useMarks(n, useCallback((x: number) => Math.floor((x - 2) / Math.max(0.1, slot)), [slot]), onPick && (i => onPick(bars[i]))), best = vals.indexOf(hi), worst = vals.indexOf(lo), every = Math.max(1, Math.ceil(52 / Math.max(1, slot))), on = M.on != null ? bars[M.on] : null;
  const bar = (v: number, x: number) => { const h = Math.abs(Y(v) - Y(0)), r = Math.min(round, bw / 2, h), z = Y(0), e = Y(v), k = v >= 0 ? 1 : -1; return `M${r1(x - bw / 2)},${r1(z)}V${r1(e + k * r)}Q${r1(x - bw / 2)},${r1(e)} ${r1(x - bw / 2 + r)},${r1(e)}H${r1(x + bw / 2 - r)}Q${r1(x + bw / 2)},${r1(e)} ${r1(x + bw / 2)},${r1(e + k * r)}V${r1(z)}Z`; };
  return (
    <div ref={el => { ref.current = el; M.box.current = el; }} className={'jg jg-cols' + (onPick ? ' picks' : '')} style={{ height }} role="group" aria-label={label} {...M.props}>
      {W > 0 && n > 0 && <svg width={W} height={height} aria-hidden="true">
        {M.on != null && <rect x={2 + slot * M.on} y={2} width={slot} height={height - padB - 2} rx={Math.min(8, slot / 3)} className="jg-slot" />}
        {T.map(v => <g key={v}><line x1={0} x2={W - padR + 4} y1={Y(v)} y2={Y(v)} className={v === 0 ? 'jg-zero' : 'jg-grid'} /><text x={W - padR + 10} y={Y(v) + 4} className="jg-ax">{plain ? v : short(v)}</text></g>)}
        {bars.map((b, i) => b.value !== 0 && <path key={b.key} d={bar(b.value, X(i))} className={'jg-bar ' + ((b.sign ?? (plain ? 0 : b.value)) > 0 ? 'up' : (b.sign ?? (plain ? 0 : b.value)) < 0 ? 'down' : 'plain') + (M.on != null && M.on !== i ? ' dim' : '')} />)}
        {name && hi > 0 && n > 1 && <text x={Math.max(18, Math.min(W - padR - 12, X(best)))} y={Y(hi) - 6} textAnchor="middle" className="jg-val">{plain ? hi : short(hi, true)}</text>}{name && lo < 0 && n > 1 && <text x={Math.max(18, Math.min(W - padR - 12, X(worst)))} y={Y(lo) + 14} textAnchor="middle" className="jg-val">{short(lo)}</text>}
        {bars.map((b, i) => i % every === 0 && (b.axis ?? b.label) && <text key={b.key} x={X(i)} y={height - 4} textAnchor={i === 0 && slot < 40 ? 'start' : 'middle'} dx={i === 0 && slot < 40 ? -slot / 2 : 0} className="jg-ax">{b.axis ?? b.label}</text>)}
      </svg>}
      {on && W > 0 && <Tip x={X(M.on!)} y={Math.min(height - 60, Math.max(30, Y(Math.max(0, on.value)) + 10))} w={W}>{on.tip}</Tip>}
    </div>);
}

// ---------------------------------------------------------------- rows with bars: they are their own table
/** One line for each group: its name, a bar from the middle, the money, how many trades and how many of them won. */
export function BarRows({ rows, note, onPick, picked, rate = true }: { rows: Group[]; note?: (g: Group) => ReactNode; onPick?: (g: Group) => void; picked?: string; rate?: boolean }) {
  const most = Math.max(1, ...rows.map(r => Math.abs(r.net))), neg = rows.some(r => r.net < 0), pos = rows.some(r => r.net > 0), mid = neg && pos ? 50 : neg ? 100 : 0, span = neg && pos ? 50 : 100, T = onPick ? 'button' : 'div';
  return <div className="jg-rows" role="list">{rows.map(r => (
    <T key={r.key} role={onPick ? undefined : 'listitem'} className={'jg-row' + (r.n ? '' : ' none') + (picked === r.key ? ' on' : '')} {...(onPick ? { type: 'button' as const, onClick: () => onPick(r), disabled: !r.n } : {})}>
      <span className="jr-l">{r.label}{note?.(r)}</span>
      <span className="jr-b" aria-hidden="true"><i className="jr-0" style={{ left: `${mid}%` }} />{r.n > 0 && r.net !== 0 && <i className={r.net > 0 ? 'up' : 'down'} style={{ width: `${Math.max(1, Math.abs(r.net) / most * span)}%`, ...(r.net > 0 ? { left: `${mid}%` } : { right: `${100 - mid}%` }) }} />}</span>
      <span className={'jr-v ' + (r.n ? tone(r.net) : '')}>{r.n ? plus(r.net) : '–'}</span>
      <span className="jr-n">{r.n || 'no'} trade{r.n === 1 ? '' : 's'}{rate && r.winRate != null ? `, ${Math.round(r.winRate * 100)}% won` : ''}</span>
    </T>))}</div>;
}

// ---------------------------------------------------------------- small ones
/** Win rate as a scale: the filled part is the rate, the bracket the range in which the true rate lies for so many trades, the tick the rate that pays for itself. */
export function RateScale({ rate, range, even }: { rate: number; range: [number, number] | null; even: number | null }) {
  const p = (v: number) => `${Math.max(0, Math.min(100, v * 100))}%`; return <div className="jg-rate" aria-hidden="true"><i className="t" /><i className="f" style={{ width: p(rate) }} />{range && <i className="r" style={{ left: p(range[0]), width: p(range[1] - range[0]) }} />}{even != null && <i className="e" style={{ left: p(even) }} />}</div>;
}
/** Average win against average loss, one scale for both. */
export function Versus({ a, b }: { a: number; b: number }) { const m = Math.max(a, b, 1); return <div className="jg-vs" aria-hidden="true"><i className="up" style={{ width: `${a / m * 100}%` }} /><i className="down" style={{ width: `${b / m * 100}%` }} /></div>; }

/** Every trade as a dot: how long it was held (each step to the right is several times longer) and what it made. */
export function Dots({ dots, means, height, label, tip, onPick }: { dots: { ms: number; net: number }[]; /** how long winners and losers were held on average */ means?: [number | null, number | null]; height: number; label: string; tip: (i: number) => ReactNode; onPick: (i: number) => void }) {
  const [ref, W] = useWidth<HTMLDivElement>(), [on, setOn] = useState<number | null>(null), padR = 46, padB = 20, top = 10, MIN = 60_000, STEPS: [number, string][] = [[MIN, '1m'], [5 * MIN, '5m'], [15 * MIN, '15m'], [60 * MIN, '1h'], [180 * MIN, '3h'], [1440 * MIN, '1 day'], [10080 * MIN, '1 week'], [43200 * MIN, '1 month'], [525600 * MIN, '1 year']];
  const ms = dots.map(d => Math.max(30_000, d.ms)), a = Math.log(Math.min(MIN, ...ms) * 0.8), b = Math.log(Math.max(60 * MIN, ...ms) * 1.25), X = (v: number) => 6 + (Math.log(Math.max(30_000, v)) - a) / (b - a) * (W - padR - 12), T = ticks(Math.min(0, ...dots.map(d => d.net)), Math.max(1, ...dots.map(d => d.net)), 3), Y = (v: number) => height - padB - (v - T[0]) / (T[T.length - 1] - T[0]) * (height - padB - top);
  const near = (e: React.PointerEvent | React.MouseEvent) => { const r = ref.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = -1, d = 28 * 28; dots.forEach((q, i) => { const k = (X(q.ms) - x) ** 2 + (Y(q.net) - y) ** 2; if (k < d) { d = k; best = i; } }); return best; }, order = useMemo(() => dots.map((_, i) => i).sort((i, j) => dots[i].ms - dots[j].ms), [dots]);
  return (
    <div ref={ref} className="jg jg-dots picks" style={{ height }} role="group" aria-label={label} tabIndex={0} onPointerMove={e => { const i = near(e); setOn(i < 0 ? null : i); }} onPointerDown={e => { const i = near(e); setOn(i < 0 ? null : i); }} onPointerLeave={() => setOn(null)} onBlur={() => setOn(null)} onClick={e => { const i = near(e); if (i >= 0) onPick(i); }}
      onKeyDown={e => { const go = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (go) { e.preventDefault(); setOn(o => order[Math.max(0, Math.min(order.length - 1, o == null ? 0 : order.indexOf(o) + go))]); } else if (e.key === 'Enter' && on != null) onPick(on); }}>
      {W > 0 && <svg width={W} height={height} aria-hidden="true">
        {T.map(v => <g key={v}><line x1={0} x2={W - padR + 4} y1={Y(v)} y2={Y(v)} className={v === 0 ? 'jg-zero' : 'jg-grid'} /><text x={W - padR + 10} y={Y(v) + 4} className="jg-ax">{short(v)}</text></g>)}
        {STEPS.filter(([v]) => Math.log(v) > a && Math.log(v) < b).map(([v, t], i, l) => <text key={t} x={X(v)} y={height - 4} textAnchor={i === l.length - 1 && X(v) > W - padR - 20 ? 'end' : 'middle'} className="jg-ax">{t}</text>)}
        {means?.map((v, i) => v != null && <g key={i} className={'jg-mean ' + (i ? 'down' : 'up')}><line x1={X(v)} x2={X(v)} y1={top} y2={height - padB} /><path d={`M${r1(X(v) - 5)},${height - padB + 1}h10l-5,-8z`} /></g>)}
        {dots.map((d, i) => <circle key={i} cx={X(d.ms)} cy={Y(d.net)} r={on === i ? 7 : 4.5} className={'jg-pt ' + (d.net > 0 ? 'up' : 'down') + (on != null && on !== i ? ' dim' : '')} />)}
      </svg>}
      {on != null && dots[on] && W > 0 && <Tip x={X(dots[on].ms)} y={Y(dots[on].net)} w={W}>{tip(on)}</Tip>}
    </div>);
}
