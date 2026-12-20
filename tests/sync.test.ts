import { describe, it, expect } from 'vitest';
import { MemoryStore } from '../src/core/storage/Store';
import { SheetStore, type McpLike } from '../src/core/storage/SheetStore';
import { SyncStore } from '../src/core/storage/SyncStore';
import { loadDoc, saveDoc } from '../src/core/storage/docs';
import { PATHS, SETTINGS } from '../src/core/storage/schemas';

/** A fake Google Sheets connector: a grid in memory, answering like the real tools. */
function fakeSheets() {
  const grid: string[][] = [];
  let calls = 0;
  const colIdx = (c: string) => c.charCodeAt(0) - 64;
  const mcp: McpLike = {
    async callTool(server, tool, input) {
      calls++;
      expect(server).toBe('Google Sheets');
      const { range, values } = input as { range: string; values?: unknown[][] };
      const m = /^([A-Z])(\d+):([A-Z])(\d+)$/.exec(range)!;
      const [c1, r1, , r2] = [colIdx(m[1]), +m[2], colIdx(m[3]), +m[4]];
      if (tool === 'get_values') {
        const out = grid.slice(r1 - 1, r2).map(r => (r || []).slice(c1 - 1));
        while (out.length && !out[out.length - 1].some(Boolean)) out.pop();
        return { payload: { range, values: out } };
      }
      values!.forEach((row, i) => { const r = (grid[r1 - 1 + i] ||= []); row.forEach((v, j) => { r[c1 - 1 + j] = String(v); }); });
      return { payload: { content: { status: 'success' } } };
    }
  };
  return { mcp, grid, calls: () => calls };
}
const T = (s: number) => () => new Date(Date.UTC(2026, 11, 20, 12, 0, s)).toISOString();

describe('Google Drive sync (Sheets connector)', () => {
  it('saves a document as a row and reads it back on another device', async () => {
    const g = fakeSheets();
    const a = new SheetStore(g.mcp, 'sheet1'); await a.load();
    await a.put('settings/main', { schema: 'settings', version: 2, savedAt: '2026-12-20T12:00:00Z', app: 't', data: { theme: 'paper' } });
    expect(g.grid[0]).toEqual(['path', 'savedAt', 'json']);
    const b = new SheetStore(g.mcp, 'sheet1'); await b.load();
    expect((await b.get<{ theme: string }>('settings/main'))!.data.theme).toBe('paper');
  });
  it('splits a large document over several cells and joins it again', async () => {
    const g = fakeSheets();
    const a = new SheetStore(g.mcp, 's'); await a.load();
    const big = { list: Array.from({ length: 9000 }, (_, i) => ({ step: i * 20, kind: 'ctl', data: { bp: 1.5 } })) };
    await a.put('sim/worlds/default', { schema: 'sim-world', version: 2, savedAt: 'x', app: 't', data: big });
    expect(g.grid[1].length).toBeGreaterThan(4);
    const b = new SheetStore(g.mcp, 's'); await b.load();
    expect((await b.get<typeof big>('sim/worlds/default'))!.data).toEqual(big);
  });
  it('two devices: the newer copy wins, and nothing is lost', async () => {
    const g = fakeSheets();
    const pcLocal = new MemoryStore(), phoneLocal = new MemoryStore();
    const pc = new SyncStore(pcLocal, new SheetStore(g.mcp, 's')); await pc.remote.load();
    await saveDoc(pc, SETTINGS, PATHS.settings, { ...SETTINGS.defaults(), theme: 'midnight' }, T(1));
    await pc.flush();
    const phone = new SyncStore(phoneLocal, new SheetStore(g.mcp, 's')); await phone.remote.load();
    expect((await loadDoc(phone, SETTINGS, PATHS.settings)).data.theme).toBe('midnight');
    await saveDoc(phone, SETTINGS, PATHS.settings, { ...SETTINGS.defaults(), theme: 'paper' }, T(5));
    await phone.flush();
    await pc.remote.load();
    expect((await loadDoc(pc, SETTINGS, PATHS.settings)).data.theme).toBe('paper');      // PC picks up the phone's newer change
  });
  it('one device at a time: the lock names the device that runs the market', async () => {
    const g = fakeSheets();
    const pc = new SyncStore(new MemoryStore(), new SheetStore(g.mcp, 's')); await pc.remote.load();
    await pc.claim({ deviceId: 'pc', label: 'Windows · Chrome', at: '2026-12-20T12:00:00Z' });
    const phone = new SyncStore(new MemoryStore(), new SheetStore(g.mcp, 's'));
    expect((await phone.readLock())!.deviceId).toBe('pc');
    await phone.claim({ deviceId: 'phone', label: 'Android · Chrome', at: '2026-12-20T12:05:00Z' });
    expect((await pc.readLock())!.deviceId).toBe('phone');
  });
  it('reports a missing connection in plain words', async () => {
    const mcp: McpLike = { async callTool() { throw { code: 'server_not_connected' }; } };
    const s = new SyncStore(new MemoryStore(), new SheetStore(mcp, 's'));
    const states: string[] = []; s.onState = st => states.push(st.kind === 'error' ? st.message : st.kind);
    await s.put('settings/main', { schema: 'settings', version: 2, savedAt: 'x', app: 't', data: {} });
    await s.flush();
    expect(states.pop()).toMatch(/not connected/);
  });

  it('a failed save is kept and sent on the next try', async () => {
    const g = fakeSheets(); let fail = false;
    const flaky: McpLike = { async callTool(server, tool, input) { if (tool === 'update_values' && fail) throw { code: 'rate_limited' }; return g.mcp.callTool(server, tool, input); } };
    const s = new SyncStore(new MemoryStore(), new SheetStore(flaky, 's')); await s.remote.load();
    fail = true;
    await s.put('sim/worlds/default', { schema: 'sim-world', version: 2, savedAt: 'x', app: 't', data: { steps: 7000 } });
    await s.flush();
    expect(s.pending).toBe(1);
    fail = false; await s.flush();
    expect(s.pending).toBe(0);
    const other = new SheetStore(g.mcp, 's'); await other.load();
    expect((await other.get<{ steps: number }>('sim/worlds/default'))!.data.steps).toBe(7000);
  });
});
