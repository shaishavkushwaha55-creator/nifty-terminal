import { describe, it, expect } from 'vitest';
import { makeSim } from '../src/core/sim/engine';
import { SMART_DEFAULTS } from '../src/core/sim/lab';
import { SimSource } from '../src/core/data/SimSource';
import { MemoryStore } from '../src/core/storage/Store';
import { loadDoc } from '../src/core/storage/docs';
import { PATHS, SIM_WORLD } from '../src/core/storage/schemas';

const DAY = 7500;
function run(ctl: object, days: number, seed = 11) {
  const S: any = makeSim(seed, { start: 24000 }); Object.assign(S.ctl, ctl);
  for (let i = 0; i < DAY * days; i++) S.fn.step();
  const ev: Record<string, number> = {};
  S.candles.forEach((c: any) => c.ev.forEach((k: string) => { ev[k] = (ev[k] || 0) + 1; }));
  return { S, ev };
}

describe('Market Lab: smart bots and events (Release 3)', () => {
  const { S, ev } = run(SMART_DEFAULTS, 10);
  it('runs 10 days without broken numbers', () => {
    expect(S.candles.length).toBe(3750);
    expect(S.candles.every((c: any) => Number.isFinite(c.c) && Number.isFinite(c.v))).toBe(true);
    expect(Math.abs(S.last / 24000 - 1)).toBeLessThan(0.25);
  });
  it('the Big Player works programs about 1–3 times a day', () => {
    expect(ev.bp).toBeGreaterThanOrEqual(8); expect(ev.bp).toBeLessThanOrEqual(35);
    const share = S.candles.reduce((a: number, c: any) => a + (c.agg.bp || 0) + (c.pas.bp || 0), 0) / S.candles.reduce((a: number, c: any) => a + c.v, 0);
    expect(share).toBeGreaterThan(0.02);
  });
  it('news comes at a real-like pace (far less than the old ~6 a day)', () => {
    const news = (ev.news || 0) + (ev.bignews || 0);
    expect(news).toBeGreaterThanOrEqual(5); expect(news).toBeLessThanOrEqual(40);
  });
  it('Off really switches things off', () => {
    const off = run({ ...SMART_DEFAULTS, news: 0, events: 0, bp: 0 }, 5).ev;
    expect([off.news || 0, off.bignews || 0, off.flash || 0, off.bp || 0]).toEqual([0, 0, 0, 0]);
  });
  it('a saved market with Market Lab changes replays exactly', () => {
    const a = new SimSource(5);
    a.setControls({ ...SMART_DEFAULTS }); a.advance(3000);
    a.setControls({ bp: 2, fomo: 1.5 }); a.advance(2000);
    expect(a.command('bigNews', 1)).toBe(null);
    expect(a.command('bpProgram', -1)).toBe(null);
    a.advance(4000);
    const b = new SimSource(5); b.replay(a.steps, a.actions);
    expect(b.steps).toBe(a.steps);
    expect(b.tick().spot).toBe(a.tick().spot);
    const closes = (s: SimSource) => s.mk.M.slice(-200).map((c: any) => c.c).join(',');
    expect(closes(b)).toBe(closes(a));
    expect(b.controls()).toEqual(a.controls());
  });
  it('a busy bot says why it cannot start', () => {
    const s = new SimSource(6); s.setControls({ ...SMART_DEFAULTS });
    expect(s.command('bpProgram', 1)).toBe(null);
    expect(s.command('bpProgram', 1)).toMatch(/already/);
  });
  it('an old saved market (v1) keeps its past and turns smart bots on from where it stopped', async () => {
    const st = new MemoryStore();
    await st.put(PATHS.world, { schema: 'sim-world', version: 1, savedAt: '2026-12-20T10:00:00Z', app: '0.3.1', data: { seed: 20261220, steps: 7000, createdAt: 'x', engine: 'v2-port@1' } });
    const r = await loadDoc(st, SIM_WORLD, PATHS.world, () => '2026-12-20T11:00:00Z');
    expect(r.status).toBe('migrated');
    expect(r.data.steps).toBe(7000);
    expect(r.data.actions).toEqual([{ step: 7000, kind: 'ctl', data: SMART_DEFAULTS }]);
    expect((await st.list('backups/')).length).toBe(1);
  });
});
