// The patch and TP/SL are two separate choices (0.40.0, document 5, sections 1 and 2): a patch is a drawing, only a switched-on side has an order.
import { beforeAll, describe, expect, it } from 'vitest';
import { SimSource } from '../src/core/data/SimSource';
import { ReplaySource } from '../src/core/data/ReplaySource';
import { DrawingSet, type Drawing } from '../src/chart/drawings';
import { geoOf, patchProgress, sinceFill, syncTradePatches, type OpenOption, type PatchItem } from '../src/core/patch';
import { AlertEngine, DEFAULT_ALERTS, type AlertPatch } from '../src/core/alerts';
import { liveSides, onItsWay, patchOf, showPatch, switchExit, tradeAct, tradeMarks, type Trades } from '../src/app/tradeLines';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => { (globalThis as any).document = { visibilityState: 'visible', addEventListener() { /* */ }, removeEventListener() { /* */ } }; });
const live = () => { const s = new SimSource(777); s.setCapital(5_000_000); s.advance(20 * 375 + 20 * 60); return s; }, RISK = { minLoss: 2000, maxLoss: 30000, rr: 2, charges: true };
const trades = (src: SimSource, ds: DrawingSet): Trades => ({ src, ds, m: src.patchMarket(), risk: RISK, can: true, tf: 5 }), pos = (s: SimSource) => s.positionsDetailed()[0], ex = (s: SimSource) => ({ tp: pos(s)?.tp?.v ?? null, sl: pos(s)?.sl?.v ?? null });
const buy = (s: SimSource, side: 1 | -1 = 1) => expect(s.placeOrder({ instrument: { type: 'FUT' }, side, lots: 1, type: 'MKT' }).ok).toBe(true);
const move = (ds: DrawingSet, id: string, tp: number, sl: number) => { const d = ds.items[id]; ds.update(id, { pts: [d.pts[0], { g: d.pts[1].g, p: tp }, { g: d.pts[2].g, p: sl }] }, false); };
/** What usePatchSync does, without a browser. */
const sync = (s: SimSource, ds: DrawingSet, auto = true) => {
  const items: PatchItem[] = ds.every().filter(d => d.patch).map(d => ({ id: d.id, kind: d.kind, patch: d.patch, pts: d.pts })), opens: OpenOption[] = s.positionsDetailed().map(x => ({ key: x.key, n: x.n, type: x.type, K: x.K, exp: x.exp, qty: x.qty, g0: x.g0, spotIn: x.spotIn, tp: x.tp?.v ?? null, sl: x.sl?.v ?? null, niftyExits: [x.tp?.v, x.sl?.v].filter((v): v is number => v != null) }));
  let n = 0; for (const a of syncTradePatches(items, opens, 2, 375, undefined, undefined, auto)) { n++; if (a.op === 'remove') ds.drop(a.id); else if (a.op === 'update') ds.update(a.id, a.pts ? { patch: a.patch, pts: a.pts } : { patch: a.patch }, false); else ds.add({ id: 'auto' + ds.every().length, kind: a.side, pts: a.pts, patch: a.patch, style: {}, folder: null, hidden: false, locked: false, tfs: null, tf0: 5, created: new Date(ds.every().length).toISOString(), updated: '' } as any, false); } return n;
};
const go = (s: SimSource, n: number) => { if (s instanceof ReplaySource) for (let i = 0; i < Math.max(1, Math.round(n / 20)); i++) s.step('minute'); else s.advance(n); };
const say = () => { const l: string[] = []; return { l, f: (t: string) => { if (t) l.push(t); } }; }, noop = () => undefined;

for (const [name, make] of [['SIM', live], ['a bar replay', () => { const s = live(), r = new ReplaySource(s, 5_000_000); r.rm.seek(s.mk.M.findIndex((c: any) => c.d === s.mk.INTRA0 + 800 && c.m === 60)); return r; }]] as [string, () => SimSource][]) describe('a patch in ' + name, () => {
  it('a new trade has a patch, but no order; the sides stay where the player puts them, whatever the account does', () => {
    const s = make(), ds = new DrawingSet(); buy(s); expect(sync(s, ds)).toBe(1); const d = ds.list()[0], S = s.tick().spot; expect(d.kind).toBe('long'); expect(d.pts[0].p).toBe(pos(s).spotIn); expect(ex(s)).toEqual({ tp: null, sl: null }); expect(s.openOrders()).toHaveLength(0);
    move(ds, d.id, S + 77, S - 13); expect(sync(s, ds)).toBe(0); go(s, 120); sync(s, ds); expect(ds.items[d.id].pts.map(q => q.p)).toEqual([pos(s).spotIn, S + 77, S - 13]); expect(ex(s)).toEqual({ tp: null, sl: null });
  });
  it('a side is switched on: a real order at its level; switched off: the order goes, the drawing stays', async () => {
    const s = make(), ds = new DrawingSet(), m = say(); buy(s); sync(s, ds); const id = ds.list()[0].id, S = s.tick().spot; move(ds, id, S + 80, S - 40);
    await switchExit(trades(s, ds), pos(s), 'sl', true, m.f, noop); expect(ex(s)).toEqual({ tp: null, sl: S - 40 }); expect(liveSides(pos(s))).toMatchObject({ tp: false, sl: true }); sync(s, ds); expect(ds.items[id].pts[2].p).toBe(S - 40);
    await switchExit(trades(s, ds), pos(s), 'tp', true, m.f, noop); expect(ex(s)).toEqual({ tp: S + 80, sl: S - 40 });
    await switchExit(trades(s, ds), pos(s), 'sl', false, m.f, noop); expect(ex(s)).toEqual({ tp: S + 80, sl: null }); sync(s, ds); expect(ds.items[id].pts.map(q => q.p).slice(1)).toEqual([S + 80, S - 40]); expect(m.l).toEqual([]);
  });
  it('a level the price has passed gets no order: the player is asked to move it', async () => {
    const s = make(), ds = new DrawingSet(), m = say(); buy(s); sync(s, ds); const id = ds.list()[0].id, S = s.tick().spot; move(ds, id, S - 5, S + 5);
    await switchExit(trades(s, ds), pos(s), 'tp', true, m.f, noop); await switchExit(trades(s, ds), pos(s), 'sl', true, m.f, noop); expect(ex(s)).toEqual({ tp: null, sl: null }); expect(m.l[0]).toMatch(/already crossed .*Move the TP side of the patch first/); expect(m.l[1]).toMatch(/Move the SL side/); expect(ds.items[id].pts.map(q => q.p).slice(1)).toEqual([S - 5, S + 5]);
    m.l.length = 0; await tradeAct(trades(s, ds), { op: 'tp', key: 'FUT' }, m.f, noop); expect(ex(s).tp).toBeNull(); expect(m.l[0]).toMatch(/already crossed/);      // the button on the entry line takes the patch's level, and asks the same
  });
  it('the price goes through both sides of a drawing: the trade stays open; with only SL live it closes there', async () => {
    const s = make(), ds = new DrawingSet(), m = say(); buy(s); sync(s, ds); const id = ds.list()[0].id, E = s.tick().spot; move(ds, id, E + 3, E - 3); let hi = 0, lo = 1e9, k = 0; const spot = () => s.tick().spot;
    while (!(hi > E + 3 && lo < E - 3) && k++ < 4000) { go(s, 4); hi = Math.max(hi, spot()); lo = Math.min(lo, spot()); sync(s, ds); } expect(hi > E + 3 && lo < E - 3).toBe(true); expect(s.positionsDetailed()).toHaveLength(1); expect(s.closedTrades()).toHaveLength(0);
    const S = spot(); move(ds, id, S + 400, S - 12); await switchExit(trades(s, ds), pos(s), 'sl', true, m.f, noop); expect(ex(s)).toEqual({ tp: null, sl: S - 12 }); k = 0; while (s.positionsDetailed().length && k++ < 40_000) go(s, 4); const c = s.closedTrades()[0]; expect(c.exitWhy).toMatch(/stop/i); expect(c.exit).toBeLessThanOrEqual(S - 11.5); expect(c.exit).toBeGreaterThan(S - 40);      // at the level, or behind it after a jump
    sync(s, ds); expect(ds.items[id].patch!.closed).toBe(true);
  });
  it('taken off the chart: trade and orders stay, no new patch is made, and it comes back at the orders', async () => {
    const s = make(), ds = new DrawingSet(), m = say(); buy(s); sync(s, ds); const id = ds.list()[0].id, S = s.tick().spot; move(ds, id, S + 60, S - 30); await switchExit(trades(s, ds), pos(s), 'sl', true, m.f, noop);
    ds.remove([id]); expect(ds.list()).toHaveLength(0); expect(patchOf(ds, pos(s))).toBeUndefined(); expect(ex(s).sl).toBe(S - 30); expect(tradeMarks(trades(s, ds))[0]).toMatchObject({ bare: true, sl: { level: S - 30 } }); go(s, 40); sync(s, ds); expect(ds.list()).toHaveLength(0); expect(ds.every()).toHaveLength(1);
    await s.setExits('FUT', { sl: { v: S - 35 } }); sync(s, ds); expect(showPatch(trades(s, ds), pos(s), true)).toBe(id); sync(s, ds); expect(patchOf(ds, pos(s))!.pts[2].p).toBe(S - 35); expect(patchOf(ds, pos(s))!.pts[1].p).toBe(S + 60);
    ds.undo(); ds.undo(); expect(ds.list()).toHaveLength(1); expect(ds.restored).toBeGreaterThan(0);
  });
});

describe('Auto patch off', () => {
  it('no patch on the chart, no order; it can be put there by hand; it is gone when the trade is over', () => {
    const s = live(), ds = new DrawingSet(); buy(s); sync(s, ds, false); expect(ds.list()).toHaveLength(0); expect(ds.every()[0].patch).toMatchObject({ off: true, inTrade: true }); expect(ex(s)).toEqual({ tp: null, sl: null });
    showPatch(trades(s, ds), pos(s), true); expect(ds.list()).toHaveLength(1); showPatch(trades(s, ds), pos(s), false); expect(ds.list()).toHaveLength(0); s.exitPosition('FUT'); sync(s, ds, false); expect(ds.every()).toHaveLength(0);
  });
  it('a stop that was set is kept for the journal, without a patch on the chart', async () => {
    const s = live(), ds = new DrawingSet(), m = say(); buy(s); sync(s, ds, false); const S = s.tick().spot; await tradeAct(trades(s, ds), { op: 'sl', key: 'FUT', level: S - 25 }, m.f, noop); sync(s, ds, false); expect(ex(s).sl).toBe(S - 25); s.exitPosition('FUT'); sync(s, ds, false); expect(ds.list()).toHaveLength(0); expect(ds.every()[0].patch!.pos!.sl).toBe(S - 25);
  });
  it('a patch for a trade that has none yet', () => { const s = live(), ds = new DrawingSet(); buy(s, -1); const id = showPatch(trades(s, ds), pos(s), true)!; expect(ds.items[id]).toMatchObject({ kind: 'short', tf0: 5 }); expect(ds.items[id].pts[0].p).toBe(pos(s).spotIn); expect(sync(s, ds)).toBe(0); expect(ds.every()).toHaveLength(1); });
});

describe('what is on its way to the server', () => {
  it('the side stays where it was let go until the server answers; refused: it goes back to the order', async () => {
    const s = live(), ds = new DrawingSet(), m = say(); buy(s); sync(s, ds); const id = ds.list()[0].id, S = s.tick().spot; await s.setExits('FUT', { sl: { v: S - 40 } }); sync(s, ds);
    Object.defineProperty(s, 'multi', { value: true }); let answer: (r: { ok: boolean; message: string | null }) => void = noop; (s as any).remote = { exits: () => new Promise(r => { answer = r; }) };
    move(ds, id, S + 60, S - 20); const go = tradeAct(trades(s, ds), { op: 'sl', key: 'FUT', level: S - 20 }, m.f, noop); expect(onItsWay('FUT', 'sl')).toBe(true); expect(liveSides(pos(s))).toMatchObject({ sl: true, busySl: true, busyTp: false }); expect(tradeMarks(trades(s, ds))[0].sl!.level).toBe(S - 20);
    answer({ ok: false, message: 'Refused.' }); await go; expect(onItsWay('FUT', 'sl')).toBe(false); expect(m.l).toEqual(['Refused.']); sync(s, ds); expect(ds.items[id].pts[2].p).toBe(S - 40); expect(ds.items[id].pts[1].p).toBe(S + 60);
  });
  it('a server that cannot do it: nothing is sent, and it says why', async () => { const s = live(), ds = new DrawingSet(), m = say(); buy(s); sync(s, ds); Object.defineProperty(s, 'multi', { value: true }); (s as any).remote = {}; await switchExit(trades(s, ds), pos(s), 'sl', true, m.f, noop); expect(ex(s).sl).toBeNull(); expect(m.l[0]).toMatch(/server cannot change/); });
});

describe('what counts for the patch of a trade', () => {
  const pts = [{ g: 40, p: 100 }, { g: 300, p: 120 }, { g: 300, p: 90 }], bars = Array.from({ length: 200 }, (_, i) => ({ g: i, h: i < 50 ? 130 : 101, l: i < 50 ? 80 : 99, c: 100 })), trade = { pid: 'P1', contract: null, lots: null, inTrade: true, pos: { key: 'FUT', g0: 60, in: 100, n: 1 } };
  it('only since its fill, wherever the drawing was slid to', () => { const g = sinceFill(geoOf('long', pts), trade); expect(g.g0).toBe(60); const p = patchProgress(g, bars.filter(b => b.g >= g.g0), true, 100, true); expect([p.favPct < 0.1, p.advPct < 0.2, p.decided]).toEqual([true, true, null]); expect(sinceFill(geoOf('long', pts), undefined).g0).toBe(40); });
  it('no "SL hit" from a side that was only drawn, also after the trade was closed by hand; the order that closed it still rings', () => {
    const at = (o: Partial<AlertPatch>): AlertPatch => ({ id: 'a', pid: 'P1', geo: sinceFill(geoOf('long', pts), trade), linked: true, inTrade: true, muted: false, trade: true, from: 60, label: 'FUT', live: { tp: false, sl: false }, ...o }), all = Array.from({ length: 160 }, (_, i) => ({ g: i, h: 101, l: i === 80 ? 85 : 99, c: 100 }));
    const ring = (last: Partial<AlertPatch>) => { const e = new AlertEngine(60), out = e.check([at({})], all, 70, 69, 100, DEFAULT_ALERTS).concat(e.check([at({})], all, 90, 89, 100, DEFAULT_ALERTS), e.check([at({ live: undefined, closed: true, ...last })], all, 95, 94, 100, DEFAULT_ALERTS)); return out.map(x => x.kind).filter(k => k === 'tp' || k === 'sl' || k === 'near-tp' || k === 'half-sl'); };
    expect(ring({})).toEqual([]); expect(ring({ closedBy: 'sl' })).toEqual(['sl']);
  });
});

describe('the list of drawings', () => {
  const mk = (o: Partial<Drawing>): Drawing => ({ id: 'x', kind: 'long', pts: [{ g: 1, p: 1 }, { g: 2, p: 2 }, { g: 2, p: 0 }], style: {} as any, folder: null, hidden: false, locked: false, tfs: null, tf0: 5, created: '1', updated: '1', ...o });
  it('removing the patch of an open trade keeps it in the store; a plan and a closed trade really go', () => {
    const ds = new DrawingSet(), saved: string[] = [], gone: string[] = []; const P = { pid: 'P1', contract: null, lots: null, inTrade: true, pos: { key: 'FUT', g0: 1 } }; ds.add(mk({ id: 'open', patch: P })); ds.add(mk({ id: 'over', patch: { ...P, closed: true, inTrade: false } })); ds.add(mk({ id: 'plan', patch: { pid: 'P2', contract: null, lots: null, inTrade: false } })); ds.onChange = (a, b) => { saved.push(...a); gone.push(...b); };
    ds.remove(['open', 'over', 'plan']); expect(saved).toEqual(['open']); expect(gone).toEqual(['over', 'plan']); expect(ds.list()).toHaveLength(0); expect(ds.every().map(d => [d.id, d.patch!.off])).toEqual([['open', true]]); ds.undo(); expect(ds.list().map(d => d.id).sort()).toEqual(['open', 'over', 'plan']);
  });
});
