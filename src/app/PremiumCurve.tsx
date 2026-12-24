// Premium over time (0.19.0): how the patch contract's premium moves from the patch start to its end (or the expiry,
// if sooner) if NIFTY sits at TP, at entry or at SL. The gap between the lines is the NIFTY move; the slope of each
// line is time decay (theta). Same option model as the chain and the patch numbers.
import type { PatchContract, PatchGeo, PatchMarket } from '../core/patch';
import { whenText } from '../core/patch';

/** An option trades until 15:30 on its last day, however many places a day has on this chart (real NIFTY: 390, 0.58.0; a file: 480, 0.59.0). */
const lastMin = (m: PatchMarket, d: number) => (m.dayLen?.(d) ?? 375) - 1;
const W = 300, H = 112, PAD = { l: 38, r: 8, t: 8, b: 18 };
export function PremiumCurve({ m, c, geo }: { m: PatchMarket; c: PatchContract; geo: PatchGeo }) {
  const g0 = geo.g0, end = Math.min(geo.g1, c.exp * m.day + lastMin(m, c.exp));
  if (!(end > g0)) return <p className="muted small">The patch starts after this expiry.</p>;
  const N = 36, xs = Array.from({ length: N + 1 }, (_, i) => g0 + (end - g0) * i / N);
  const lines = [
    { key: 'tp', name: 'At TP', level: geo.tp },
    { key: 'en', name: 'At entry', level: geo.en },
    { key: 'sl', name: 'At SL', level: geo.sl }
  ].map(l => ({ ...l, ys: xs.map(g => m.prem(c, l.level, Math.round(g))) }));
  const all = lines.flatMap(l => l.ys), lo = Math.min(...all), hi = Math.max(...all), span = Math.max(1, hi - lo);
  const X = (g: number) => PAD.l + (g - g0) / (end - g0) * (W - PAD.l - PAD.r);
  const Y = (p: number) => PAD.t + (hi - p) / span * (H - PAD.t - PAD.b);
  const path = (ys: number[]) => ys.map((p, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(p).toFixed(1)}`).join(' ');
  const now = m.now, showNow = now > g0 && now < end;
  const lostAtEntry = lines[1].ys[0] - lines[1].ys[lines[1].ys.length - 1];
  return (
    <figure className="pc-fig">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Premium of ${c.K} ${c.type} if NIFTY stays at TP, entry or SL until ${whenText(m, end, g0)}`}>
        {[hi, (hi + lo) / 2, lo].map((p, i) => <g key={i}><line x1={PAD.l} x2={W - PAD.r} y1={Y(p)} y2={Y(p)} className="pc-grid" /><text x={PAD.l - 4} y={Y(p) + 3} className="pc-ax" textAnchor="end">{p.toFixed(0)}</text></g>)}
        {showNow && <line x1={X(now)} x2={X(now)} y1={PAD.t} y2={H - PAD.b} className="pc-now" />}
        {lines.map(l => <path key={l.key} d={path(l.ys)} className={'pc-line ' + l.key} />)}
        <text x={PAD.l} y={H - 4} className="pc-ax">{whenText(m, g0, g0)}</text>
        <text x={W - PAD.r} y={H - 4} className="pc-ax" textAnchor="end">{whenText(m, end, g0)}</text>
      </svg>
      <figcaption className="pc-legend small">
        {lines.map(l => <span key={l.key} className={'pc-key ' + l.key}><i />{l.name} ₹{l.ys[0].toFixed(1)} → ₹{l.ys[l.ys.length - 1].toFixed(1)}</span>)}
        <span className="muted">Time decay if NIFTY stays at entry: ₹{lostAtEntry.toFixed(1)} a unit{showNow ? '; the line is now' : ''}.</span>
      </figcaption>
    </figure>
  );
}
