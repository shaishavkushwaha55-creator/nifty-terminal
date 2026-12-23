// How long does an order book stand still? (0.50.0) What a screen sees every 0.2 seconds in half an hour: in a competition and in the private market, at 1x and 2x, the futures and the call at the money.
//   npx vitest run -c lab/vitest.config.ts still      OUT=/tmp/still.json   MIN=30
// changed: the part of the looks at which a price or a size of the 40 is another one. still1, still2: the part of the time that lies in pauses of more than 1 and 2 seconds. rows: how many of the ten best sizes are others at a look. wait: the average size of the best price.
import { writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import { SimSource } from '../src/core/data/SimSource';
import { REAL_PRICES, REAL_SIZE, SMART_DEFAULTS } from '../src/core/sim/lab';
import { ce, cup, nas } from '../tests/arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const MIN = Number(process.env.MIN ?? 30), OUT = process.env.OUT ?? '/tmp/still.json', res: Record<string, unknown> = {};
type B = { b: number[][]; a: number[][] } | null;
class Eye { was = ''; at = 0; n = 0; ch = 0; gaps: number[] = []; rows = 0; prev: B = null; top = 0;
  see(t: number, x: B) { this.n++; const s = JSON.stringify(x); if (this.was && s !== this.was) { this.ch++; this.gaps.push(t - this.at); this.at = t; } else if (!this.was) this.at = t; this.was = s; this.top += x?.b[0]?.[1] ?? 0; if (x && this.prev) for (const k of ['b', 'a'] as const) for (let i = 0; i < 5; i++) if (x[k][i]?.[1] !== this.prev[k][i]?.[1]) this.rows++; this.prev = x; }
  get sum() { const all = this.gaps.reduce((a, b) => a + b, 0), over = (ms: number) => Math.round(this.gaps.filter(g => g > ms).reduce((a, b) => a + b, 0) / all * 100) + '%'; return `changed ${Math.round(this.ch / this.n * 100)}% · longest ${Math.max(...this.gaps) / 1000} s · still1 ${over(1000)} · still2 ${over(2000)} · rows ${(this.rows / this.n).toFixed(2)} · wait ${Math.round(this.top / this.n)}`; } }
it('still', () => {
  for (const speed of [1, 2]) {
    for (const [name, C] of [['cup', cup(5)], ['nas cup', nas(5)]] as const) { const f = new Eye(), o = new Eye(), opt = name === 'cup'; for (let t = 0; t < MIN * 60_000; t += 200) { C.beat(speed); f.see(t, C.h.E.depth(20)); if (opt) o.see(t, C.h.O.depth(ce(C), 20)); } res[`${name} ${speed}x`] = { futures: f.sum, ...(opt ? { option: o.sum } : {}) }; }
    vi.useFakeTimers(); let now = 0; const S = new SimSource(77, () => now); S.setControls({ ...SMART_DEFAULTS, ...REAL_SIZE, ...REAL_PRICES } as any); S.advance(40); S.play(speed); const f = new Eye(), o = new Eye();
    for (let t = 0; t < MIN * 60_000; t += 200) { for (let i = 0; i < 2; i++) { now += 100; vi.advanceTimersByTime(100); } const K = Math.round(S.mk.spot() / 50) * 50, e = S.expiryList()[0].d; f.see(t, S.book20({ type: 'FUT' } as any)); o.see(t, S.book20({ type: 'CE', strike: K, expiry: e } as any)); }
    vi.useRealTimers(); res[`sim ${speed}x`] = { futures: f.sum, option: o.sum };
  }
  writeFileSync(OUT, JSON.stringify(res, null, 1));
}, 600_000);
