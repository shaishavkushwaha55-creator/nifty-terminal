// The question of 22 Dec 2026, 16:36: "players are not getting proper entries". Three players with the real client and the real gatekeeper code
// in one competition with bots; the network takes as long as it does from the owner's computer to Google (12 requests measured: 1.5 to 2.7 s).
// Every order is logged: the price on the screen at the click, when it was sent and filled, the price and lots it got, or why not.
// Run: npx vitest run -c lab/vitest.config.ts entries      (NET=fast: a server that answers in 90 to 210 ms)
import { describe, it, vi } from 'vitest';
import { appendFileSync, writeFileSync } from 'node:fs';
import { loadGatekeeper } from '../tests/gasMock';
import { ArenaFeed } from '../src/core/arena/ArenaFeed';
import { GatewayError, type Gateway } from '../src/core/storage/Gateway';

/* eslint-disable @typescript-eslint/no-explicit-any */
const NET = (process.env.NET ?? 'google') as 'google' | 'fast', ORDERS = Number(process.env.N ?? 100), OUT = process.env.OUT ?? '/tmp/entries.json';
const rtt = () => (NET === 'google' ? 1500 + Math.random() ** 1.4 * 1200 : 90 + Math.random() * 120);
interface Row { who: string; kind: string; phase: string; side: number; shown: number; at: number; ms: number; ok: boolean; px: number | null; worse: number | null; lots: number; got: number; why: string }
describe('entries', () => {
  it('100 retail orders of three players', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 5, 0), toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
    (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } };
    const g = loadGatekeeper(); g.clock.t = Date.now(); const post = (b: any) => { g.clock.t = Date.now(); return g.post(b); };
    const admin = post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string; post({ op: 'adminReg', token: admin, open: true });
    const ar = (t: string, m?: any, cur?: any) => post({ op: 'ar', token: t, ...(m ? { m } : {}), ...(cur ? { cur } : {}) }), LOOK = { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 3 };
    let calls = 0; const gate = (token: string) => ({ call: (op: string, body: any = {}) => new Promise((res, rej) => { calls++; const all = rtt(); setTimeout(() => { const r = post({ op, token, ...body }); setTimeout(() => (r.ok ? res(r) : rej(new GatewayError(r.code ?? 'x', r.error ?? 'x'))), all * 0.5); }, all * 0.5); }) }) as unknown as Gateway;
    ar(admin, { a: 'create', name: 'Lab Cup', speed: 1, myRole: 'none', go: true }); const code = ar(admin, null, LOOK).view.master.code as string;
    const P: { name: string; f: ArenaFeed; token: string }[] = [];
    for (const [id, name] of [['RAHU1234', 'Rahul'], ['NEHA5678', 'Neha'], ['OMKA9012', 'Omkar']]) { const token = post({ op: 'signup', id, name, password: 'player-pass-1', email: id.toLowerCase() + '@example.com', label: 'x' }).token as string; ar(token, { a: 'join', code }); const uid = post({ op: 'whoami', token }).uid as string, p = ArenaFeed.open(gate(token), 'dev-' + id, uid); await vi.advanceTimersByTimeAsync(3000); const f = (await p)!; f.start(); P.push({ name, f, token }); }
    const rows: Row[] = [];
    const order = async (p: (typeof P)[number], phase: string) => {
      const s = p.f.src, q = s.quote({ type: 'FUT' }), held = s.positionsDetailed()[0], side = held ? (held.qty > 0 ? -1 : 1) : Math.random() < 0.5 ? 1 : -1, shown = side > 0 ? q.ask : q.bid, at = Date.now(), r = s.placeRemote({ instrument: { type: 'FUT' }, side: side as 1 | -1, lots: 1, type: 'MKT' });
      const x = await r, px = /at ([\d,]+(?:\.\d+)?)/.exec(x.message ?? '')?.[1], n = px ? Number(px.replace(/,/g, '')) : null; rows.push({ who: p.name, kind: 'MKT', phase, side, shown, at, ms: Date.now() - at, ok: x.ok, px: n, worse: n == null ? null : (n - shown) * side, lots: 1, got: x.ok ? 1 : 0, why: x.ok ? '' : x.message ?? '' });
    };
    const run = async (ms: number, each?: () => void) => { for (let t = 0; t < ms; t += 50) { await vi.advanceTimersByTimeAsync(50); each?.(); } };
    await run(8000); const half = ORDERS / 2;
    for (const phase of ['busy (09:15–)', 'quiet (12:00–)']) {
      if (phase.startsWith('quiet')) { for (let i = 0; i < 170; i++) { await vi.advanceTimersByTimeAsync(60_000); } await run(10_000); }
      const next = P.map(() => Date.now() + 2000 + Math.random() * 6000), busy = P.map(() => false), goal = rows.length + half;
      while (rows.length < goal) await run(200, () => P.forEach((p, i) => { if (!busy[i] && Date.now() >= next[i] && p.f.open) { busy[i] = true; void order(p, phase).finally(() => { busy[i] = false; next[i] = Date.now() + 4000 + Math.random() * 14_000; }); } }));
    }
    // the screen: how old is the price, and how far is the market already?
    const lag: number[] = [], off: number[] = []; for (let i = 0; i < 400; i++) { await run(250); g.clock.t = Date.now(); const v = ar(P[0].token, null, LOOK).view, f = P[0].f; lag.push((v.G - f.src.steps) * 3); off.push(Math.abs((v.touch[1] ?? 0) - f.src.quote({ type: 'FUT' }).ask)); }
    P.forEach(p => p.f.stop()); const med = (a: number[]) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : NaN; }, pc = (a: number[], q: number) => { const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * q))]; };
    const sum = (R: Row[]) => { const d = R.filter(r => r.worse != null).map(r => r.worse!), ms = R.map(r => r.ms); return { orders: R.length, msMedian: med(ms), ms90: pc(ms, 0.9), within2: `${d.filter(x => Math.abs(x) <= 2).length}/${R.length}`, worseMedianAbs: med(d.map(Math.abs)), worse90Abs: pc(d.map(Math.abs), 0.9), worstAbs: Math.max(...d.map(Math.abs)), meanWorse: Math.round(d.reduce((a, b) => a + b, 0) / d.length * 100) / 100, rejected: R.filter(r => !r.ok).length, reasons: [...new Set(R.filter(r => !r.ok).map(r => r.why))] }; };
    const out = { net: NET, calls, all: sum(rows), busy: sum(rows.filter(r => r.phase.startsWith('busy'))), quiet: sum(rows.filter(r => r.phase.startsWith('quiet'))), screen: { behindMedianSec: med(lag), behind90Sec: pc(lag, 0.9), askOffMedian: med(off), askOff90: pc(off, 0.9) } };
    writeFileSync(OUT, JSON.stringify({ ...out, rows }, null, 1)); appendFileSync('/tmp/entries.txt', JSON.stringify(out, null, 1) + '\n');
  }, 900_000);
});
