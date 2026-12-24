// What a competition costs the server: 20 players with positions, targets, stops, tools and orders that fill, half an hour of market.
// Run:  SRC=/path/src npx vitest run -c lab/vitest.config.ts server
import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SRC = process.env.SRC ?? new URL('../src', import.meta.url).pathname;
it('server', async () => {
  const at = (p: string) => import(/* @vite-ignore */ pathToFileURL(SRC + p).href), H: any = await at('/core/arena/host.ts'), R: any = await at('/core/arena/rules.ts'), I: any = await at('/core/arena/history.ts');
  const caps = Object.fromEntries(R.ROLE_LIST.map((r: string) => [r, R.ROLES[r].capital])), conf = { id: 'c1', name: 'Lab', seed: 77, hseed: 7, start: '2026-12-22', price0: 24000, lot: 65, caps, code: 'TEST-1', codeOn: true, ask: true, breakMs: 60_000, days: 0, created: 0, by: 'boss' };
  let now = 1_000_000; const h = H.ArenaHost.create({ conf, before: I.arenaBefore(7, '2026-12-22', 24000), now }), boss = { uid: 'boss', name: 'Boss', lid: 'B', admin: true }, P = Array.from({ length: 20 }, (_, i) => ({ uid: 'u' + i, name: 'P' + i, lid: 'P' + i, admin: false })), roles = ['retail', 'retail', 'retail', 'retail', 'big', 'hedge', 'maker'];
  P.forEach((p, i) => h.req(boss, { a: 'assign', uid: p.uid, name: p.name, lid: p.lid, role: roles[i % roles.length] }, now)); h.req(boss, { a: 'start' }, now); now += 60_000; h.tick(now); const S = () => h.E.d.last, cpu = (f: () => void) => { const a = process.cpuUsage(); f(); const u = process.cpuUsage(a); return (u.user + u.system) / 1000; };
  P.forEach((p, i) => { const r = roles[i % roles.length], up = i % 2 ? 1 : -1, opt = { type: up > 0 ? 'CE' : 'PE', K: Math.round(S() / 50) * 50, exp: h.P.expiries()[0].d }; if (r === 'maker') h.req(p, { a: 'tool', t: 'quotes', gap: 2, size: 5, levels: 3, max: 100 }, now); else { h.req(p, { a: 'order', o: { inst: { type: 'FUT' }, side: up, lots: r === 'retail' ? 1 : 40, type: 'MKT', tgt: S() + up * 300, sl: S() - up * 300 } }, now); h.req(p, { a: 'order', o: { inst: opt, side: 1, lots: 5, type: 'MKT', ulTP: S() + up * 400, ulSL: S() - up * 400 } }, now); } });
  let tick = 0, req = 0, view = 0, load = 0, nReq = 0, kb = 0, bytes = 0, nView = 0; const cur: any = {}; let s = 5; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  let host = h; for (let i = 0; i < 2250; i++) {                                         // half an hour, a look every 0.8 seconds (20 screens at 2.5 s would be 0.125)
    now += 800; tick += cpu(() => host.tick(now)); const p = P[i % 20]; view += cpu(() => { const v = host.view(p, cur[p.uid] ?? { G: -1, ver: -1, fn: 0, bn: -1, mk: 3 }, now); bytes += JSON.stringify(v).length; nView++; if (v) cur[p.uid] = v.again ? undefined : { G: v.G, ver: v.acct?.ver ?? cur[p.uid]?.ver ?? -1, fn: v.feed?.at(-1)?.n ?? cur[p.uid]?.fn ?? 0, bn: v.bn ?? cur[p.uid]?.bn ?? -1, cid: 1, mk: 3 }; });
    if (rnd() < 0.2) { nReq++; const q = P[Math.floor(rnd() * 20)], big = roles[P.indexOf(q) % roles.length] !== 'retail'; req += cpu(() => host.req(q, { a: 'order', o: { inst: { type: 'FUT' }, side: rnd() < 0.5 ? 1 : -1, lots: big ? 1 + Math.floor(rnd() * 60) : 1, type: 'MKT' } }, now)); }
    if (i % 10 === 0) load += cpu(() => { const t = JSON.stringify(host.dump()); kb = Math.max(kb, t.length / 1024); host = new H.ArenaHost(JSON.parse(t)); });
  }
  const r = (x: number, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
  appendFileSync(process.env.OUT ?? '/tmp/server.txt', JSON.stringify({ src: SRC, marketMsPerSecond: r(tick / 1800, 4), msPerOrder: r(req / nReq, 3), msPerLook: r(view / nView, 3), msLoadAndSave: r(load / 225, 2), stateKB: r(kb, 0), KBPerLook: r(bytes / nView / 1024, 1), cpuShareWith20Screens: r((tick / 1800 + view / nView * 8 + 0.2 * req / nReq) / 1000 * 100, 2) + '% of one core', leak: r(host.leak(), 4) }, null, 1) + '\n');
});
