// The gap between an option's bid and ask (0.52.0): how wide it is in a competition and in the private market, by strike, expiry and time of day, and what a trade costs. Before: 0.4% of the premium.
//   DAYS=6 npx vitest run -c lab/vitest.config.ts gap      OUT=/tmp/gap.json
// near36: the average over 36 options near the money, the number to hold against what was published (₹12 a lot of 65 for half of the gap: 37 paise). lot: what buying and selling one lot
// at once costs because of the gap, now and before 0.52.0.
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { SimSource } from '../src/core/data/SimSource';
import { REAL_PRICES, REAL_SIZE, REAL_SPREAD, SMART_DEFAULTS } from '../src/core/sim/lab';
import { cup } from '../tests/arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const DAYS = Number(process.env.DAYS ?? 6), OUT = process.env.OUT ?? '/tmp/gap.json', res: Record<string, unknown> = {}, r2 = (x: number) => Math.round(x * 100) / 100;
type Q = { mid: number; bid: number; ask: number };
const show = (a: number[]) => { const s = a.slice().sort((x, y) => x - y); return `half up to ${r2(s[s.length >> 1])}, 90% up to ${r2(s[Math.floor(s.length * 0.9)])}, average ${r2(a.reduce((x, y) => x + y, 0) / a.length)}`; };
function run(name: string, days: number, step: () => { m: number; S: number; exps: number[]; q: (type: 'CE' | 'PE', K: number, exp: number) => Q } | null) {
  const g: Record<string, number[]> = {}, put = (k: string, v: number) => { (g[k] ??= []).push(v); }, prem: Record<string, number[]> = {}, was: Record<string, number[]> = {}, avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length; let n = 0;
  while (n < days * 375) { const x = step(); if (!x) continue; n++; const { m, S, exps, q } = x, A = Math.round(S / 50) * 50, gap = (t: 'CE' | 'PE', K: number, e: number) => { const y = q(t, K, e); return y.ask - y.bid; }, old = (t: 'CE' | 'PE', K: number, e: number) => Math.max(0.05, Math.round(q(t, K, e).mid * 0.004 * 20) / 20);
    const when = m < 5 ? 'first 5 minutes' : m < 15 ? 'minutes 5 to 15' : 'after 9:30', add = (k: string, t: 'CE' | 'PE', K: number, e: number) => { if (when === 'after 9:30') put(k, gap(t, K, e)); (prem[k] ??= []).push(q(t, K, e).mid); (was[k] ??= []).push(old(t, K, e)); };
    for (const t of ['CE', 'PE'] as const) { const s = t === 'CE' ? 1 : -1; add('at the money, this expiry', t, A, exps[0]); add('200 outside', t, A + 200 * s, exps[0]); add('200 inside', t, A - 200 * s, exps[0]); add('500 inside', t, A - 500 * s, exps[0]); add('at the money, next expiry', t, A, exps[1]); add('at the money, last expiry listed', t, A, exps[exps.length - 1]); put('at the money: ' + when, gap(t, A, exps[0])); (prem['at the money: ' + when] ??= []).push(q(t, A, exps[0]).mid); (was['at the money: ' + when] ??= []).push(old(t, A, exps[0])); }
    if (n % 5 === 0) { let a = 0, b = 0; for (const t of ['CE', 'PE'] as const) { for (let i = -9; i < 9; i++) a += gap(t, A + i * 50 + 25 - 25, exps[0]); for (const e of exps.slice(0, 2)) for (let i = -4; i <= 4; i++) b += gap(t, A + i * 50, e); } put('near36 (18 strikes, this expiry)', a / 36); put('near36 (9 strikes, two expiries)', b / 36); }
  }
  res[name] = Object.fromEntries(Object.entries(g).map(([k, a]) => [k, show(a) + (prem[k] ? ` · premium ₹${Math.round(avg(prem[k]))} · lot ₹${(avg(a) * 65).toFixed(0)}, before ₹${(avg(was[k]) * 65).toFixed(0)}` : '')]));
}
it('gap', () => {
  const c = cup(31, { breakMs: 0 }); run('competition', DAYS, () => { c.go(20); const P = c.h.P; return { m: P.m, S: P.last, exps: P.expiries().map(e => e.d), q: (type, K, exp) => P.option({ type, K, exp }) }; });
  const s = new SimSource(31); s.setControls({ ...SMART_DEFAULTS, ...REAL_SIZE, ...REAL_PRICES, ...REAL_SPREAD } as any); run('SIM', DAYS, () => { s.advance(20); return { m: s.mk.now().m, S: s.mk.spot(), exps: s.expiryList().map(e => e.d), q: (type, K, exp) => s.mk.quote({ type, K, exp } as any) }; });
  writeFileSync(OUT, JSON.stringify(res, null, 1));
}, 1_200_000);
