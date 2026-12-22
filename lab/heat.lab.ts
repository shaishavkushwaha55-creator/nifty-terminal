// How many lots wait at a price (22 Dec 2026): what is ordinary and what is a wall, for the heatmap's colours. Both engines, two days each.
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { ArenaEngine } from '../src/core/arena/engine';
import { makeMarket } from '../src/core/sim/market';
import { HEAT_REACH } from '../src/core/arena/flow';
/* eslint-disable @typescript-eslint/no-explicit-any */
const CR = 1e7, CAPS = { mm: 50 * CR, hf: 25 * CR, bp: 100 * CR, rt: 50 * CR, nz: 50 * CR, om: 50 * CR };
const bands: [number, number][] = [[1, 5], [6, 10], [11, 16], [17, 25], [26, 40]];
const q = (a: number[], f: number) => { if (!a.length) return 0; const b = a.slice().sort((x, y) => x - y); return Math.round(b[Math.min(b.length - 1, Math.floor(b.length * f))] * 10) / 10; };
const show = (name: string, minutes: { mid: number; lo: number; q: ArrayLike<number> }[]) => {
  const all: number[] = [], per = bands.map(() => [] as number[]); let life = 0, walls = 0; const prev = new Map<number, number>();
  for (const m of minutes) for (let i = 0; i < m.q.length; i++) { const v = m.q[i], d = Math.abs(m.lo + i - m.mid), b = bands.findIndex(x => d >= x[0] && d <= x[1]); if (b >= 0) per[b].push(v); if (v > 0) all.push(v); }
  for (const m of minutes) { const now = new Map<number, number>(); for (let i = 0; i < m.q.length; i++) if (m.q[i] >= 50) { const p = m.lo + i; now.set(p, (prev.get(p) ?? 0) + 1); } for (const [p, n] of prev) if (!now.has(p)) { walls++; life += n; } prev.clear(); for (const [p, n] of now) prev.set(p, n); }
  appendFileSync('/tmp/heat.txt', `${name}: ${minutes.length} minutes; where something waits: 50% ${q(all, .5)}, 80% ${q(all, .8)}, 90% ${q(all, .9)}, 95% ${q(all, .95)}, 98% ${q(all, .98)}, 99% ${q(all, .99)}, 99.7% ${q(all, .997)}, most ${q(all, 1)}\n` + bands.map((b, i) => `   ${b[0]}–${b[1]} points away: empty ${Math.round(per[i].filter(v => !v).length / per[i].length * 100)}%, 50% ${q(per[i], .5)}, 90% ${q(per[i], .9)}, 99% ${q(per[i], .99)}`).join('\n') + `\n   levels with 50 lots or more: ${walls}, they stay ${Math.round(life / Math.max(1, walls) * 10) / 10} minutes\n`);
};
it('heat', () => {
  { const E = new ArenaEngine({ seed: 5, price: 24000, caps: CAPS, lot: 65 }) as any, out: any[] = []; for (let m = 0; m < 750; m++) { const n = 2 * HEAT_REACH + 1, h = { lo: E.d.last - HEAT_REACH, q: new Array(n).fill(0), mid: E.d.last }; for (let s = 0; s < 20; s++) { for (let b = 0; b < 15; b++) E.beat(); if (s % 5 === 4) { const x = E.bookAt(h.lo, n); for (let i = 0; i < n; i++) h.q[i] += x[i] / 4; } } out.push(h); } show('competition engine', out); }
  { const mk = makeMarket(26) as any, S = mk.eng, out: any[] = []; for (let i = 0; i < 750 * 20; i++) S.fn.step(); for (const c of mk.M as any[]) if (c.ht) out.push({ lo: c.ht.lo, mid: c.c, q: Array.from(c.ht.q as number[], (x: number) => x / c.ht.n) }); show('SIM engine', out); }
});
