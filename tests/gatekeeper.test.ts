import { describe, it, expect } from 'vitest';
import { loadGatekeeper } from './gasMock';
import { Gateway, GatewayStore, validLink } from '../src/core/storage/Gateway';
import { MemoryStore } from '../src/core/storage/Store';
import { SyncStore, LOCK_PATH, type Lock } from '../src/core/storage/SyncStore';
import { loadDoc, saveDoc } from '../src/core/storage/docs';
import { PATHS, SETTINGS, SIM_WORLD } from '../src/core/storage/schemas';

const URL = 'https://script.google.com/macros/s/AKfycbTESTtestTESTtestTESTtest/exec';
const ID = 'trader01', PW = 'nifty-strong-9';

function ready() {
  const g = loadGatekeeper();
  const code = g.gs.setup();
  const r = g.post({ op: 'setup', code, id: ID, password: PW, label: 'Windows · Chrome' });
  expect(r.ok).toBe(true);
  return { ...g, token: r.token as string };
}

describe('gatekeeper: first setup', () => {
  it('needs the setup code that only the owner can see', () => {
    const g = loadGatekeeper();
    expect(g.post({ op: 'status' })).toMatchObject({ ok: true, ready: false });
    expect(g.post({ op: 'setup', code: '123456', id: ID, password: PW }).code).toBe('no_setup_code');
    const code = g.gs.setup();
    expect(code).toMatch(/^\d{6}$/);
    expect(g.log.join('\n')).toContain(code);
    const wrong = code === '111111' ? '222222' : '111111';
    expect(g.post({ op: 'setup', code: wrong, id: ID, password: PW })).toMatchObject({ ok: false, code: 'wrong', left: 4 });
    expect(g.post({ op: 'setup', code, id: 'x', password: PW }).code).toBe('bad_id');
    expect(g.post({ op: 'setup', code, id: ID, password: 'short' }).code).toBe('bad_password');
    const r = g.post({ op: 'setup', code, id: ID, password: PW, label: 'PC' });
    expect(r.ok).toBe(true);
    expect(r.token.length).toBeGreaterThan(60);
    expect(g.post({ op: 'status' }).ready).toBe(true);
    expect(g.post({ op: 'setup', code, id: ID, password: PW }).code).toBe('no_setup_code');   // the code works once
  });
  it('never stores the password itself', () => {
    const g = ready();
    const all = [...g.props.values()].join(' ');
    expect(all).not.toContain(PW);
    expect(all).not.toContain(g.token);                       // device passes are stored only as fingerprints
  });
  it('a setup code expires after 30 minutes', () => {
    const g = loadGatekeeper();
    const code = g.gs.setup();
    g.clock.t += 31 * 60_000;
    expect(g.post({ op: 'setup', code, id: ID, password: PW }).code).toBe('no_setup_code');
  });
});

describe('gatekeeper: sign-in', () => {
  it('accepts the right ID (any letter case) and password', () => {
    const g = ready();
    const r = g.post({ op: 'login', id: 'TRADER01', password: PW, label: 'Android · Chrome' });
    expect(r.ok).toBe(true);
    expect(g.post({ op: 'whoami', token: r.token })).toMatchObject({ ok: true, id: ID });
  });
  it('locks sign-in for 15 minutes after 5 wrong tries', () => {
    const g = ready();
    for (let i = 4; i >= 1; i--) expect(g.post({ op: 'login', id: ID, password: 'nope-nope' })).toMatchObject({ code: 'wrong', left: i });
    expect(g.post({ op: 'login', id: ID, password: 'nope-nope' }).code).toBe('locked');
    expect(g.post({ op: 'login', id: ID, password: PW }).code).toBe('locked');      // even the right password waits
    expect(g.post({ op: 'load', token: g.token }).ok).toBe(true);                   // devices already signed in keep working
    g.clock.t += 15 * 60_000 + 1;
    expect(g.post({ op: 'login', id: ID, password: PW }).ok).toBe(true);
  });
  it('a wrong user ID counts as a wrong try', () => {
    const g = ready();
    expect(g.post({ op: 'login', id: 'someone', password: PW })).toMatchObject({ ok: false, code: 'wrong' });
  });
  it('nothing is readable without a device pass', () => {
    const g = ready();
    expect(g.post({ op: 'load' }).code).toBe('signed_out');
    expect(g.post({ op: 'load', token: 'x'.repeat(72) }).code).toBe('signed_out');
    expect(g.post({ op: 'put', docs: [] }).code).toBe('signed_out');
  });
  it('sign out one device, all devices, and password change', () => {
    const g = ready();
    const phone = g.post({ op: 'login', id: ID, password: PW, label: 'Phone' }).token;
    const tab = g.post({ op: 'login', id: ID, password: PW, label: 'Tablet' }).token;
    const list = g.post({ op: 'devices', token: g.token }).devices;
    expect(list.map((d: { label: string }) => d.label).sort()).toEqual(['Phone', 'Tablet', 'Windows · Chrome']);
    const tabSid = list.find((d: { label: string }) => d.label === 'Tablet').session;
    expect(g.post({ op: 'revoke', token: g.token, session: tabSid }).ok).toBe(true);
    expect(g.post({ op: 'load', token: tab }).code).toBe('signed_out');
    expect(g.post({ op: 'password', token: g.token, old: 'wrong-pass', password: 'another-pass-1' }).code).toBe('wrong');
    expect(g.post({ op: 'password', token: g.token, old: PW, password: 'another-pass-1' }).ok).toBe(true);
    expect(g.post({ op: 'load', token: phone }).code).toBe('signed_out');              // other devices must sign in again
    expect(g.post({ op: 'load', token: g.token }).ok).toBe(true);                     // this one stays signed in
    expect(g.post({ op: 'login', id: ID, password: PW }).code).toBe('wrong');
    const again = g.post({ op: 'login', id: ID, password: 'another-pass-1' }).token;
    expect(g.post({ op: 'logoutAll', token: again }).ok).toBe(true);
    expect(g.post({ op: 'load', token: g.token }).code).toBe('signed_out');
    expect(g.post({ op: 'load', token: again }).code).toBe('signed_out');
  });
  it('a device unused for 180 days is signed out', () => {
    const g = ready();
    g.cache.clear();
    g.clock.t += 181 * 24 * 3600_000;
    expect(g.post({ op: 'load', token: g.token }).code).toBe('signed_out');
  });
  it('a forgotten password is reset with a new setup code, which signs every device out', () => {
    const g = ready();
    const code = g.gs.setup();
    expect(g.post({ op: 'setup', code, id: ID, password: 'brand-new-pass', label: 'PC' }).ok).toBe(true);
    expect(g.post({ op: 'load', token: g.token }).code).toBe('signed_out');
    expect(g.post({ op: 'login', id: ID, password: 'brand-new-pass' }).ok).toBe(true);
  });
});

describe('gatekeeper: the spreadsheet', () => {
  it('reads the rows the terminal already saved inside Claude (no data has to move)', () => {
    const env = { schema: 'settings', version: 2, savedAt: '2026-12-20T12:56:36.000Z', app: '0.5.1', data: { theme: 'paper' } };
    const g = loadGatekeeper([['path', 'savedAt', 'json'], ['_test/connection', 'x', 'ok'], ['settings/main', env.savedAt, JSON.stringify(env)]]);
    const code = g.gs.setup();
    const token = g.post({ op: 'setup', code, id: ID, password: PW }).token;
    const docs = g.post({ op: 'load', token }).docs;
    expect(docs).toEqual([{ path: 'settings/main', json: JSON.stringify(env) }]);
  });
  it('splits big documents into pieces that a spreadsheet cannot misread', () => {
    const g = loadGatekeeper();
    const json = JSON.stringify({ list: Array.from({ length: 20_000 }, (_, i) => [i * 20, -1.25e-3 * i, '=SUM(A1)', '+91', true]) });
    const parts = g.gs.pieces_(json);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.join('')).toBe(json);
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(45_000);
      expect(p.charAt(0)).toMatch(/[{}\[\]",:A-Za-z]/);
    }
  });
  it('only the device running the market may change the market', () => {
    const g = ready();
    const put = (device: string, path: string, data: unknown) =>
      g.post({ op: 'put', token: g.token, device, docs: [{ path, savedAt: new Date(g.clock.t).toISOString(), json: JSON.stringify({ schema: 'x', version: 1, savedAt: '', app: '', data }) }] });
    const lock = (deviceId: string): Lock => ({ deviceId, label: deviceId, at: new Date(g.clock.t).toISOString() });
    expect(put('pc', LOCK_PATH, lock('pc')).ok).toBe(true);
    expect(put('pc', 'sim/worlds/default', { steps: 10 }).ok).toBe(true);
    expect(put('phone', 'sim/worlds/default', { steps: 3 })).toMatchObject({ ok: false, code: 'not_holder', lock: { deviceId: 'pc' } });
    expect(put('phone', 'settings/main', { theme: 'paper' }).ok).toBe(true);       // settings are not the market
    expect(put('phone', LOCK_PATH, lock('phone')).ok).toBe(true);                   // "Use the market here"
    expect(put('phone', 'sim/worlds/default', { steps: 11 }).ok).toBe(true);
    expect(put('pc', 'sim/worlds/default', { steps: 12 }).code).toBe('not_holder');
    g.clock.t += 3 * 60_000 + 1;                                                     // the phone went quiet: the lock is stale
    expect(put('pc', 'sim/worlds/default', { steps: 12 }).ok).toBe(true);
  });
});

describe('terminal ↔ gatekeeper', () => {
  it('the link check accepts only an Apps Script Web app link', () => {
    expect(validLink(URL)).toBe(true);
    expect(validLink('https://script.google.com/macros/s/AKfycb/dev')).toBe(false);
    expect(validLink('https://evil.example.com/macros/s/AKfycbTESTtestTESTtestTESTtest/exec')).toBe(false);
  });
  it('wrong password shows a plain message; no pass means no data', async () => {
    const g = ready();
    const gate = new Gateway(URL, null, g.fetchLike);
    await expect(gate.call('login', { id: ID, password: 'nope-nope' })).rejects.toThrow(/Wrong user ID, password or code\. 4 tries left/);
    await expect(gate.call('load')).rejects.toMatchObject({ code: 'signed_out' });
  });
  it('a page that is not the gatekeeper gives a clear message', async () => {
    const html = new Gateway(URL, null, async () => ({ ok: true, status: 200, text: async () => '<html>Sign in - Google Accounts</html>' }));
    await expect(html.call('status')).rejects.toMatchObject({ code: 'bad_answer' });
    const down = new Gateway(URL, null, async () => { throw new TypeError('Failed to fetch'); });
    await expect(down.call('status')).rejects.toMatchObject({ code: 'offline' });
  });
  it('three devices open the same market; only one runs it; take-over moves it', async () => {
    const g = ready();
    const device = async (name: string) => {
      const token = (await new Gateway(URL, null, g.fetchLike).call<{ token: string }>('login', { id: ID, password: PW, label: name })).token;
      const remote = new GatewayStore(new Gateway(URL, token, g.fetchLike), name);
      await remote.load();
      return new SyncStore(new MemoryStore(), remote);             // nothing kept on the device itself
    };
    const T = (s: number) => () => new Date(Date.UTC(2026, 11, 20, 13, 0, s)).toISOString();

    const pc = await device('pc');
    await pc.claim({ deviceId: 'pc', label: 'Windows · Chrome', at: T(0)() });
    await saveDoc(pc, SETTINGS, PATHS.settings, { ...SETTINGS.defaults(), theme: 'midnight' }, T(1));
    await saveDoc(pc, SIM_WORLD, PATHS.world, { ...SIM_WORLD.defaults(), seed: 20261220, steps: 4321 }, T(2));
    await pc.flush();

    for (const name of ['phone', 'tablet']) {
      const d = await device(name);
      expect((await loadDoc(d, SETTINGS, PATHS.settings)).data.theme).toBe('midnight');
      const w = (await loadDoc(d, SIM_WORLD, PATHS.world)).data;
      expect([w.seed, w.steps]).toEqual([20261220, 4321]);
      expect((await d.readLock(true))!.deviceId).toBe('pc');
    }

    const phone = await device('phone');
    await phone.claim({ deviceId: 'phone', label: 'Android · Chrome', at: new Date(g.clock.t).toISOString() });
    await saveDoc(phone, SIM_WORLD, PATHS.world, { ...SIM_WORLD.defaults(), seed: 20261220, steps: 4400 }, T(9));
    await phone.flush();

    let lost: Lock | null | undefined;
    pc.onLost = l => { lost = l; };
    await saveDoc(pc, SIM_WORLD, PATHS.world, { ...SIM_WORLD.defaults(), seed: 20261220, steps: 4350 }, T(10));
    await pc.flush();
    expect(lost?.deviceId).toBe('phone');                          // the PC stops instead of overwriting the phone
    expect(pc.pending).toBe(0);

    const tablet = await device('tablet');
    expect((await loadDoc(tablet, SIM_WORLD, PATHS.world)).data.steps).toBe(4400);
  });
  it('a signed-out device is told so on its next save', async () => {
    const g = ready();
    const remote = new GatewayStore(new Gateway(URL, g.token, g.fetchLike), 'pc');
    await remote.load();
    const s = new SyncStore(new MemoryStore(), remote);
    let out = false; s.onSignedOut = () => { out = true; };
    g.post({ op: 'logoutAll', token: g.token });
    await saveDoc(s, SETTINGS, PATHS.settings, SETTINGS.defaults());
    await s.flush();
    expect(out).toBe(true);
  });
});
