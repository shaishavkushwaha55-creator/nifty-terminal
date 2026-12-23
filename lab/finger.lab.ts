// The scenario of tests/optionprices.test.ts ("that began before 0.46.0 goes on trade for trade as it did") on any source: SRC=/home/claude/v3/src npx vitest run -c lab/vitest.config.ts finger
import { appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { it } from 'vitest';
import { pathToFileURL } from 'node:url';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SRC = process.env.SRC ?? new URL('../src', import.meta.url).pathname;
it('finger', async () => {
  const at = (p: string) => import(/* @vite-ignore */ pathToFileURL(SRC + p).href), { ArenaHost }: any = await at('/core/arena/host.ts'), R: any = await at('/core/arena/rules.ts'), { arenaBefore }: any = await at('/core/arena/history.ts'), ROLES_1 = R.ROLES_1 ?? R.ROLES, FUT = { type: 'FUT' };
  const c0 = { id: 'c1', name: 'Lab', seed: 991, hseed: 7, start: '2026-12-22', price0: 24000, lot: 65, caps: Object.fromEntries(R.ROLE_LIST.map((r: string) => [r, ROLES_1[r].capital])), code: 'TEST-1', codeOn: true, ask: true, breakMs: 60_000, days: 0, created: 0, by: 'boss' };
  let now = 1_000_000; const h = ArenaHost.create({ conf: c0, before: arenaBefore(7, '2026-12-22', 24000), now }), b = { uid: 'boss', name: 'Boss', lid: 'B', admin: true }; for (const [i, r] of (['retail', 'big', 'vol'] as const).entries()) h.req(b, { a: 'assign', uid: 'u' + i, name: 'P' + i, lid: 'P' + i, role: r }, now); h.req(b, { a: 'start' }, now);
  const P = [0, 1, 2].map(i => ({ uid: 'u' + i, name: 'P' + i, lid: 'P' + i, admin: false })); for (let i = 0; i < 400; i++) { now += 60_000; h.tick(now); const p = P[i % 3], o = { type: i % 2 ? 'CE' : 'PE', K: Math.round(h.E.d.last / 50) * 50, exp: h.P.expiries()[0].d }; h.req(p, i % 7 === 3 ? { a: 'exitAll' } : i % 40 === 5 ? { a: 'tool', t: 'vol', level: 'active' } : { a: 'order', o: { inst: i % 5 ? o : FUT, side: i % 4 ? 1 : -1, lots: p.uid === 'u1' ? 20 : 1, type: 'MKT' } }, now); if (h.s.clock.until != null) now = h.s.clock.until + 3000; }
  h.view(P[1], { G: -1, ver: -1, fn: 0, bn: -1 }, now); h.req(P[1], { a: 'order', o: { inst: FUT, side: 1, lots: 501, type: 'MKT' } }, now); appendFileSync('/tmp/finger.txt', `${SRC} ${h.E.d.last} ${createHash('sha256').update(JSON.stringify(h.dump())).digest('hex').slice(0, 16)}\n`);
});
