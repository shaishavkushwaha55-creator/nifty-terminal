// Is a competition on NIFTY still exactly the same market after a change to the engine or the host? Two market days with players of every role, waiting orders, targets,
// stops, advanced orders, tools and a restart in between; prints a fingerprint of the whole saved state after each part. Same numbers = same market, trade for trade.
// Run it on both sources:  SRC=/path/src OUT=/tmp/same.txt npx vitest run -c lab/vitest.config.ts same
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SRC = process.env.SRC ?? new URL('../src', import.meta.url).pathname;
it('same', async () => {
  const at = (p: string) => import(/* @vite-ignore */ pathToFileURL(SRC + p).href), H: any = await at('/core/arena/host.ts'), R: any = await at('/core/arena/rules.ts'), I: any = await at('/core/arena/history.ts');
  const caps = Object.fromEntries(R.ROLE_LIST.map((r: string) => [r, (R.ROLES_1 ?? R.ROLES)[r].capital])), conf = { id: 'c1', name: 'Lab', seed: 991, hseed: 7, start: '2026-12-22', price0: 24000, lot: 65, caps, code: 'TEST-1', codeOn: true, ask: true, breakMs: 60_000, days: 0, created: 0, by: 'boss' };
  let now = 1_000_000, h = H.ArenaHost.create({ conf, before: I.arenaBefore(7, '2026-12-22', 24000), now }); const boss = { uid: 'boss', name: 'Boss', lid: 'B', admin: true }, roles = R.ROLE_LIST as string[], P = Array.from({ length: 9 }, (_, i) => ({ uid: 'u' + i, name: 'P' + i, lid: 'P' + i, admin: false }));
  P.forEach((p, i) => h.req(boss, { a: 'assign', uid: p.uid, name: p.name, lid: p.lid, role: roles[i % roles.length] }, now)); h.req(boss, { a: 'start' }, now); const lines: string[] = [], mark = (w: string) => lines.push(w + ' ' + createHash('sha256').update(JSON.stringify(h.dump()) + JSON.stringify([boss, ...P].map(p => h.view(p, { G: -1, ver: -1, fn: 0, bn: -1, F: 0, mk: 3 }, now)), (k, v) => (k === 'can' ? undefined : v))).digest('hex').slice(0, 16) + ' last ' + h.E.d.last);
  let s = 5; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }, S = () => h.E.d.last, FUT = { type: 'FUT' };
  now += 30_000; h.tick(now); mark('start');
  for (let i = 0; i < 1500; i++) {
    now += 30_000; h.tick(now); if (h.s.clock.until != null) { now = h.s.clock.until + 3000; h.tick(now); }
    const p = P[Math.floor(rnd() * P.length)], big = roles[P.indexOf(p) % roles.length] !== 'retail', side = rnd() < 0.5 ? 1 : -1, n = big ? 1 + Math.floor(rnd() * 60) : 1, u = rnd(), opt = { type: rnd() < 0.5 ? 'CE' : 'PE', K: Math.round(S() / 50) * 50 + 50 * Math.floor(rnd() * 5 - 2), exp: h.P.expiries()[0].d };
    if (u < 0.3) h.req(p, { a: 'order', o: { inst: FUT, side, lots: n, type: 'MKT', tgt: S() + side * 60, sl: S() - side * 40 } }, now); else if (u < 0.45) h.req(p, { a: 'order', o: { inst: opt, side, lots: n, type: 'MKT' } }, now);
    else if (u < 0.6) h.req(p, { a: 'order', o: { inst: FUT, side, lots: n, type: 'LMT', px: S() - side * (1 + Math.floor(rnd() * 12)) } }, now); else if (u < 0.75) h.req(p, { a: 'exitAll' }, now);
    else if (u < 0.82 && big) h.req(p, { a: 'adv', k: ['twap', 'vwap', 'ice', 'lad'][Math.floor(rnd() * 4)], side, lots: 40, mins: 12, px: S() - side * 6, show: 8, vary: 1, p1: S() - side * 3, p2: S() - side * 18, n: 6 }, now);
    else if (u < 0.86) h.req(p, { a: 'tool', t: 'quotes', gap: 2, size: 5, levels: 3, max: 80 }, now); else if (u < 0.89) h.req(p, { a: 'tool', t: 'vol', level: ['calm', 'normal', 'active'][i % 3] }, now); else if (u < 0.92) h.req(p, { a: 'tool', t: 'event', ev: ['news', 'bigNews', 'flash'][i % 3] }, now);
    else if (u < 0.94) h.req(p, { a: 'tool', t: 'lab', ctl: { fomo: 1.4, news: 1.5 } }, now); else if (u < 0.97) h.req(p, { a: 'reverse' }, now); else h.req(p, { a: 'trail', key: 'FUT', dist: 25 }, now);
    if (i % 300 === 299) { mark('minute ' + (i + 1) / 2); h = new H.ArenaHost(JSON.parse(JSON.stringify(h.dump()))); }
  }
  h.req(boss, { a: 'end' }, now); mark('end'); appendFileSync(process.env.OUT ?? '/tmp/same.txt', `${SRC}\n${lines.join('\n')}\n`);
});
