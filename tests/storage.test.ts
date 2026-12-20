import { describe, it, expect } from 'vitest';
import { MemoryStore } from '../src/core/storage/Store';
import { loadDoc, saveDoc, exportAll, importAll, type DocDef } from '../src/core/storage/docs';
import { SETTINGS, PATHS } from '../src/core/storage/schemas';

const clock = () => '2026-12-20T10:00:00.000Z';

describe('storage: versioned documents', () => {
  it('new store gives defaults (paper capital ₹5,00,000)', async () => {
    const s = new MemoryStore();
    const r = await loadDoc(s, SETTINGS, PATHS.settings);
    expect(r.status).toBe('new');
    expect(r.data.paper.capital).toBe(500000);
  });

  it('saves and loads; missing new fields get defaults', async () => {
    const s = new MemoryStore();
    await s.put(PATHS.settings, { schema: 'settings', version: 2, savedAt: clock(), app: '0.2.1', data: { theme: 'paper', paper: { capital: 750000 } } });
    const r = await loadDoc(s, SETTINGS, PATHS.settings);
    expect([r.status, r.data.theme, r.data.paper.capital, r.data.chart.tf]).toEqual(['ok', 'paper', 750000, 5]);
    await saveDoc(s, SETTINGS, PATHS.settings, { ...r.data, theme: 'midnight' }, clock);
    expect((await loadDoc(s, SETTINGS, PATHS.settings)).data.theme).toBe('midnight');
  });

  it('upgrade: old version is backed up, then migrated step by step', async () => {
    type V3 = { name: string; lots: number; note: string };
    const def: DocDef<V3> = {
      schema: 'demo', version: 3, defaults: () => ({ name: '', lots: 1, note: '' }),
      migrations: { 1: (d: any) => ({ name: d.title, lots: d.lots }), 2: (d: any) => ({ ...d, note: 'migrated' }) }
    };
    const s = new MemoryStore();
    await s.put('demo/a', { schema: 'demo', version: 1, savedAt: clock(), app: '0.1.0', data: { title: 'P1', lots: 41 } });
    const r = await loadDoc(s, def, 'demo/a', clock);
    expect(r.status).toBe('migrated');
    expect(r.data).toEqual({ name: 'P1', lots: 41, note: 'migrated' });
    const backups = await s.list('backups/demo/a@v1@');
    expect(backups.length).toBe(1);
    expect((await s.get(backups[0]))!.data).toEqual({ title: 'P1', lots: 41 });
    expect((await s.get('demo/a'))!.version).toBe(3);
  });

  it('real settings v1 (R1 test data) upgrade to v2: speed dropped, everything else kept, backup made', async () => {
    const s = new MemoryStore();
    const v1 = { theme: 'paper', customColors: null, chart: { tf: 15, type: 'flow', volume: true, vwap: false, xray: true, magnet: false }, paper: { capital: 750000 }, sim: { speed: 300 }, risk: { minLoss: 20000, maxLoss: 30000, rr: 2, chargesInPnl: true } };
    await s.put(PATHS.settings, { schema: 'settings', version: 1, savedAt: clock(), app: '0.2.0', data: v1 });
    const r = await loadDoc(s, SETTINGS, PATHS.settings, clock);
    expect(r.status).toBe('migrated');
    expect(r.data.sim).toEqual({ breakSec: 10 });
    expect([r.data.theme, r.data.paper.capital, r.data.chart.tf, r.data.chart.type, r.data.chart.xray]).toEqual(['paper', 750000, 15, 'flow', true]);
    const backups = (await s.list('backups/')).filter(k => k.startsWith('backups/settings/main@v1@'));
    expect(backups.length).toBe(1);
    expect((await s.get(backups[0]))!.data).toEqual(v1);
  });

  it('settings saved before the layout feature get the default layout (new field, no version bump)', async () => {
    const s = new MemoryStore();
    await s.put(PATHS.settings, { schema: 'settings', version: 2, savedAt: clock(), app: '0.2.2', data: { theme: 'paper', paper: { capital: 750000 }, sim: { breakSec: 5 } } });
    const r = await loadDoc(s, SETTINGS, PATHS.settings);
    expect(r.status).toBe('ok');
    expect(r.data.layout).toEqual({ dockWidth: 340, dockOpen: true, chartHeight: 520 });
    expect([r.data.paper.capital, r.data.sim.breakSec]).toEqual([750000, 5]);
  });

  it('a document from a newer app version is never overwritten', async () => {
    const s = new MemoryStore();
    await s.put(PATHS.settings, { schema: 'settings', version: 9, savedAt: clock(), app: '9.0.0', data: { theme: 'paper' } });
    const r = await loadDoc(s, SETTINGS, PATHS.settings);
    expect(r.status).toBe('newer');
    await expect(saveDoc(s, SETTINGS, PATHS.settings, r.data)).rejects.toThrow();
  });

  it('export and import a full backup (old copies kept)', async () => {
    const a = new MemoryStore();
    await saveDoc(a, SETTINGS, PATHS.settings, { ...SETTINGS.defaults(), paper: { capital: 600000 } }, clock);
    const file = await exportAll(a);
    const b = new MemoryStore();
    await saveDoc(b, SETTINGS, PATHS.settings, SETTINGS.defaults(), clock);
    expect(await importAll(b, file)).toBe(1);
    expect((await loadDoc(b, SETTINGS, PATHS.settings)).data.paper.capital).toBe(600000);
    expect((await b.list('backups/settings/main@before-import')).length).toBe(1);
  });
});
