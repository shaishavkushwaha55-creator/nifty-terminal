// This device keeps the days of a competition that are over (0.68.0): the next opening asks only for what is new. It has to be the same market as one that is loaded whole.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadGatekeeper } from './gasMock';
import { ArenaFeed } from '../src/core/arena/ArenaFeed';
import { Device, MemoryBox } from '../src/core/storage/Device';
import { GatewayError, type Gateway } from '../src/core/storage/Gateway';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => { (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
const LOOK = { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 5 };
async function world(make: Record<string, unknown> = {}) {
  const g = loadGatekeeper(), admin = g.post({ op: 'setup', code: g.gs.setup(), id: 'OWNR0001', password: 'owner-pass-123', label: 'PC' }).token as string, asks: { G: number; kb: number; days: number }[] = [], S = { old: false };
  const gate = { call: async (op: string, body: any = {}) => { if (S.old && body.cur) { body = { ...body, cur: { ...body.cur } }; delete body.cur.join; } const r = g.post({ op, token: admin, ...body }); if (!r.ok) throw new GatewayError(r.code, r.code); if (op === 'ar' && body.cur) asks.push({ G: body.cur.G, kb: Math.round(JSON.stringify(r).length / 1024), days: r.view?.days?.length ?? 0 }); return r; }, cups: [] } as unknown as Gateway;
  const ar = (m?: any, cur?: any) => g.post({ op: 'ar', token: admin, ...(m ? { m } : {}), ...(cur !== undefined ? { cur } : {}) }), made = ar({ a: 'create', name: 'Cup', speed: 10, go: true, myRole: 'retail', ...make }); expect(made.r).toMatchObject({ ok: true }); const id = made.hello.id as string;
  const go = (minutes: number) => { for (let left = minutes * 6; left > 0; left -= 60) { g.clock.t += Math.min(60, left) * 1000; ar(null, LOOK); } };      // market minutes at 10x: six seconds each
  const open = async (shelf: Device | null = null) => { const f = (await ArenaFeed.open(gate, 'dev', 'admin', id, undefined, undefined, false, shelf))!; f.onRebuild = vi.fn(); return f; };
  return { g, S, asks, ar, id, go, open };
}
/** Everything that a screen shows of the market and of the account. */
const seen = (f: ArenaFeed) => { const mk = f.src.mk, i = mk.M.length - 1, bare = (l: any[]) => l.map(x => [x.g, x.o, x.h, x.l, x.c, x.v]); return { steps: f.src.steps, one: bare(mk.M.filter((x: any) => x.g >= mk.LIVE0 * mk.DAY)), n: mk.M.length, bars: ([5, 15, 60, 'D', 'W'] as const).map(t => { const b = mk.bars(t); return bare(b.bars.slice(0, b.n).slice(-500)); }), vwap: [0, 1, 40, 300].map(k => (i - k > 0 ? mk.vwapAt(i - k) : null)), prev: mk.prevClose(), spot: f.src.tick(), exp: f.src.expiryList(), chain: f.src.getOptionChain(5), money: f.src.getBalance(), pos: f.src.positionsDetailed().map(p => [p.key, p.qty, p.avg]), closed: f.src.closedTrades(), mp: f.mp, label: f.label() }; };
const FUT = { a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' } };

describe('the finished days of a competition on this device', () => {
  for (const [name, make] of [['NIFTY without a break', { timer: false }], ['NIFTY with a minute between two days', {}], ['NAS100', { market: 'nas100', timer: false }]] as [string, Record<string, unknown>][]) it(name + ': only what is new is asked for, and it is the same market', async () => {
    const w = await world(make), box = new MemoryBox(), d = new Device(box, 'me'); w.go(60); if (!make.market) w.ar(FUT); w.go(1000); await w.open(d); expect(w.asks.at(-1)).toMatchObject({ G: -1 }); const kept = (await d.cup(w.id))!; expect(kept.days.map(x => x.k)).toEqual([0, 1]); expect(kept.mp.id).toBe(w.id);
    for (const more of [5, 100, 180, 700, 3, 45, 390]) {      // in the same day, in the next one early and late, over two ends
      w.go(more); w.asks.length = 0; const D = (await d.cup(w.id))!.days.length, a = await w.open(d), n = w.asks.length, first = w.asks[0], b = await w.open(); expect(n).toBe(1); expect(first.G).toBe(D * 7800); expect(first.days).toBeLessThanOrEqual(3); expect(first.kb).toBeLessThan(w.asks[1].kb); expect(seen(a)).toEqual(seen(b)); expect(a.behind).toBe(false);
      const now = (await d.cup(w.id))!; expect(now.days.length).toBe(Math.floor(a.src.steps / 7800)); w.g.clock.t += 2500; await a.poll(); await b.poll(); expect(seen(a)).toEqual(seen(b)); expect(a.onRebuild).not.toHaveBeenCalled();
    }
  }, 240_000);
  it('a day that ends while somebody looks is kept at once; what lies here of other competitions goes', async () => {
    const w = await world({ timer: false }), box = new MemoryBox(), d = new Device(box, 'me'); await d.keepCup('other', { id: 'other' } as any, [{ k: 0, date: '', prev: 1, open: 1, close: 1, bars: '' }]); w.go(385); const f = await w.open(d); expect(await d.cup(w.id)).toBeNull(); for (let i = 0; i < 20; i++) { w.g.clock.t += 3700; await f.poll(); } expect((await d.cup(w.id))!.days.map(x => x.k)).toEqual([0]);      // its end lay between two looks
    expect(await d.cup('other')).not.toBeNull(); await d.onlyCups([w.id]); expect(await d.cup('other')).toBeNull(); expect(await d.cup(w.id)).not.toBeNull(); await d.clear(); expect(box.items.size).toBe(0);
  }, 60_000);
  it('what does not fit is not used: another close, a gap, a server that knows no single days, one that went back; no room on the device', async () => {
    const w = await world({ timer: false }), box = new MemoryBox(), d = new Device(box, 'me'); w.go(1300); await w.open(d); const good = (await d.cup(w.id))!; expect(good.days).toHaveLength(3); w.go(420); const fresh = seen(await w.open()); const again = async (how: string) => { w.asks.length = 0; const f = await w.open(d); expect(w.asks.at(-1)!.G, how).toBe(-1); expect(seen(f), how).toEqual(fresh); return w.asks.length; };
    await d.keepCup(w.id, good.mp, [{ ...good.days[2], close: good.days[2].close + 1 }]); expect(await again('another close')).toBe(2);
    for (const k of [...box.items.keys()]) if (/d\/0*1$/.test(k)) box.items.delete(k); expect(await d.cup(w.id)).toBeNull(); expect(await again('a gap')).toBe(1); expect((await d.cup(w.id))!.days.length).toBeGreaterThanOrEqual(3);
    w.S.old = true; expect(await again('a server from before')).toBe(2); w.S.old = false; const ahead = { ...good.days[2], k: good.days.length + 1 }; await d.keepCup(w.id, good.mp, [{ ...ahead, k: 3 }, { ...ahead, k: 4 }, { ...ahead, k: 5 }]); expect(await again('the server is behind it')).toBe(2);
    await d.onlyCups([]); box.full = true; w.asks.length = 0; const f = await w.open(d); expect(seen(f)).toEqual(fresh); expect(w.asks).toHaveLength(1);
  }, 120_000);
  it('it is over: the results are there; it is gone: nothing is opened', async () => {
    const w = await world({ timer: false }), d = new Device(new MemoryBox(), 'me'); w.go(900); await w.open(d); expect(w.ar({ a: 'end' }).r.ok).toBe(true); const f = await w.open(d), b = await w.open(); expect(f.view.st).toBe('ended'); expect(seen(f)).toEqual(seen(b)); expect(f.label().text).toBe('COMPETITION OVER');
    await d.keepCup('nowhere', (await d.cup(w.id))!.mp, (await d.cup(w.id))!.days); expect(await ArenaFeed.open({ call: async (op: string, body: any) => w.g.post({ op, token: 'x', ...body }), cups: [] } as unknown as Gateway, 'dev', 'admin', 'nowhere', undefined, undefined, false, d).catch(() => null)).toBeNull();
  }, 60_000);
});
