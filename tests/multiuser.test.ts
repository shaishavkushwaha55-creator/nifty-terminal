import { describe, it, expect } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { loadGatekeeper } from './gasMock';
import { Gateway, GatewayStore, whoAmI } from '../src/core/storage/Gateway';
import { MemoryStore } from '../src/core/storage/Store';
import { SyncStore } from '../src/core/storage/SyncStore';
import { LiveSync } from '../src/core/storage/LiveSync';

// Darbaan 3 (app 0.20.0): several users on one gatekeeper. The owner is the admin; players sign up with an invite code,
// or since Darbaan 4 (0.30.0) without one while registration is open: a user ID of 4 letters and 4 numbers, and an email address.
const OWNER = 'OWNR0001', OPW = 'owner-pass-123';
const envOf = (data: unknown, at = '2026-12-21T10:00:00.000Z') => JSON.stringify({ schema: 'x', version: 1, savedAt: at, app: 'test', data });

function world() {
  const g = loadGatekeeper();
  const code = g.gs.setup();
  const r = g.post({ op: 'setup', code, id: OWNER, password: OPW, label: 'Windows · Chrome' });
  expect(r.ok).toBe(true);
  const admin = r.token as string;
  const invite = (max = 1, note = '') => g.post({ op: 'adminInviteCreate', token: admin, max, days: 7, note }).invite.code as string;
  const signup = (id: string, name: string, code: string, password = 'player-pass-1', label = 'Android · Chrome', email = id.toLowerCase() + '@example.com') =>
    g.post({ op: 'signup', invite: code, id, name, password, label, email });
  const join = (id: string, name: string) => { const r2 = signup(id, name, invite()); expect(r2.ok).toBe(true); return r2.token as string; };
  const put = (token: string, path: string, data: unknown, device = 'pc') => g.post({ op: 'put', token, device, docs: [{ path, savedAt: 'x', json: envOf(data) }] });
  const activity = () => g.post({ op: 'adminActivity', token: admin, limit: 500 }).items as { event: string; name: string; uid: string; detail: string }[];
  return { ...g, admin, invite, signup, join, put, activity };
}

describe('sign-up with an invite code (0.20.0)', () => {
  it('needs a live invite code when registration is by code only; the code counts its uses', () => {
    const w = world();
    expect(w.post({ op: 'adminReg', token: w.admin, open: false })).toMatchObject({ ok: true, open: false });
    expect(w.post({ op: 'status' })).toMatchObject({ ok: true, version: 17, ready: true, signup: false });
    const code = w.invite(1, 'for Rahul');
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(w.post({ op: 'status' }).signup).toBe(true);
    expect(w.signup('RAHU0001', 'Rahul', 'AAAA-BBBB')).toMatchObject({ ok: false, code: 'bad_invite', left: 4 });
    const r = w.signup('RAHU0001', 'Rahul', code.toLowerCase().replace('-', ' '));          // any case, any separator
    expect(r.ok).toBe(true);
    expect(w.post({ op: 'whoami', token: r.token })).toMatchObject({ ok: true, id: 'RAHU0001', name: 'Rahul', role: 'player', version: 17 });
    expect(w.signup('RAHU0002', 'Rahul Two', code)).toMatchObject({ ok: false, code: 'bad_invite' });   // used up
    expect(w.post({ op: 'status' }).signup).toBe(false);
    const list = w.post({ op: 'adminInvites', token: w.admin }).invites;
    expect(list[0]).toMatchObject({ code, used: 1, max: 1, note: 'for Rahul', live: false });
  });
  it('checks the user ID, the display name (required, unique) and the password', () => {
    const w = world();
    const code = w.invite(10);
    expect(w.signup('x', 'Name', code).code).toBe('bad_new_id');
    expect(w.signup('ownr0001', 'Someone', code).code).toBe('id_taken');                   // the owner's ID, any case
    expect(w.signup('AMIT0001', '', code).code).toBe('bad_name');                              // a name is required
    expect(w.signup('AMIT0001', 'A', code).code).toBe('bad_name');
    expect(w.signup('AMIT0001', '=HYPERLINK("x")', code).code).toBe('bad_name');               // never a formula
    expect(w.signup('AMIT0001', 'x'.repeat(25), code).code).toBe('bad_name');
    expect(w.signup('AMIT0001', OWNER.toLowerCase(), code).code).toBe('name_taken');          // the owner's name, any case
    expect(w.signup('AMIT0001', 'Amit', code, 'short').code).toBe('bad_password');
    expect(w.signup('AMIT0001', '  Amit   Shah ', code).ok).toBe(true);
    expect(w.signup('amit0001', 'Another', code).code).toBe('id_taken');
    expect(w.signup('AMIT0002', 'amit shah', code).code).toBe('name_taken');
  });
  it('5 wrong invite codes lock sign-up for 15 minutes, and nobody else', () => {
    const w = world();
    const code = w.invite();
    for (let i = 0; i < 4; i++) expect(w.signup('NEHA0001', 'Neha', 'ZZZZ-ZZZZ').code).toBe('bad_invite');
    expect(w.signup('NEHA0001', 'Neha', 'ZZZZ-ZZZZ').code).toBe('locked');
    expect(w.signup('NEHA0001', 'Neha', code).code).toBe('locked');                            // even a good code waits
    expect(w.post({ op: 'login', id: OWNER, password: OPW }).ok).toBe(true);               // sign-in is not affected
    w.clock.t += 15 * 60_000 + 1;
    expect(w.signup('NEHA0001', 'Neha', code).ok).toBe(true);
  });
});

describe('each user sees only their own data (0.20.0)', () => {
  it('a player gets an own tab; the owner\'s rows are untouched', () => {
    const w = world();
    expect(w.put(w.admin, 'settings/main', { theme: 'midnight' }).ok).toBe(true);
    const p = w.join('RAHU0001', 'Rahul');
    const uid = w.post({ op: 'whoami', token: p }).uid as string;
    expect(uid).toMatch(/^p[0-9a-f]{8}$/);
    expect(w.post({ op: 'load', token: p }).docs).toEqual([]);                             // a new player starts empty
    expect(w.put(p, 'settings/main', { theme: 'paper' }).ok).toBe(true);
    expect(w.put(p, 'drawings/sim/w/d1', { id: 'd1' }).ok).toBe(true);
    const mine = w.post({ op: 'load', token: p }).docs.map((d: { path: string; json: string }) => [d.path, JSON.parse(d.json).data]);
    expect(mine).toEqual([['settings/main', { theme: 'paper' }], ['drawings/sim/w/d1', { id: 'd1' }]]);
    const owner = w.post({ op: 'load', token: w.admin }).docs.map((d: { path: string; json: string }) => [d.path, JSON.parse(d.json).data]);
    expect(owner).toEqual([['settings/main', { theme: 'midnight' }]]);
    expect(w.grid.length).toBe(2);                                                         // header + the owner's settings
    expect(w.sheet('u_' + uid)!.grid.length).toBe(3);
    expect(w.sheets.map(s => s.getName())).toEqual(['Sheet1', '_activity', 'u_' + uid]);
  });
  it('two players: separate markets, separate live sync, and no way to name another user\'s data', () => {
    const w = world();
    const a = w.join('RAHU0001', 'Rahul'), b = w.join('NEHA0001', 'Neha');
    const ta = w.post({ op: 'changes', token: a, since: -1 }).now, tb = w.post({ op: 'changes', token: b, since: -1 }).now;
    const t0 = w.post({ op: 'changes', token: w.admin, since: -1 }).now;
    w.clock.t += 1000;
    w.put(a, 'sync/lock', { deviceId: 'pc', label: 'pc', at: new Date(w.clock.t).toISOString() });
    w.put(a, 'sim/worlds/default', { seed: 1, steps: 10 });
    w.put(b, 'sim/worlds/default', { seed: 2, steps: 99 }, 'phone');                       // Rahul's lock does not stop Neha
    expect(w.post({ op: 'changes', token: a, since: ta }).items.map((i: { path: string }) => i.path)).toEqual(['sync/lock', 'sim/worlds/default']);
    expect(w.post({ op: 'changes', token: b, since: tb }).items.map((i: { path: string }) => i.path)).toEqual(['sim/worlds/default']);
    expect(w.post({ op: 'changes', token: w.admin, since: t0 }).items).toEqual([]);
    const wa = JSON.parse(w.post({ op: 'load', token: a }).docs.find((d: { path: string }) => d.path === 'sim/worlds/default').json).data;
    expect(wa).toEqual({ seed: 1, steps: 10 });
    // extra fields in a request change nothing: the gatekeeper uses only the device pass
    const uidB = w.post({ op: 'whoami', token: b }).uid;
    const sneaky = w.post({ op: 'load', token: a, uid: uidB, tab: 'u_' + uidB }).docs.map((d: { path: string }) => d.path);
    expect(sneaky).toEqual(['sync/lock', 'sim/worlds/default']);
    expect(w.post({ op: 'put', token: a, device: 'pc', docs: [{ path: '_activity', savedAt: 'x', json: '{}' }] }).code).toBe('bad_request');
  });
  it('the 2-second market position stays in the cache, not in the sheet', () => {
    const w = world();
    const p = w.join('RAHU0001', 'Rahul');
    const uid = w.post({ op: 'whoami', token: p }).uid as string;
    const t0 = w.post({ op: 'changes', token: p, since: -1 }).now;
    w.clock.t += 1000;
    expect(w.put(p, 'sim/live', { steps: 500, playing: true })).toMatchObject({ ok: true });
    expect(w.sheet('u_' + uid)!.grid.flat().join(' ')).not.toContain('sim/live');
    const c = w.post({ op: 'changes', token: p, since: t0 });
    expect(c.items.map((i: { path: string; json: string }) => [i.path, JSON.parse(i.json).data])).toEqual([['sim/live', { steps: 500, playing: true }]]);
    expect(w.post({ op: 'load', token: p }).docs.map((d: { path: string }) => d.path)).toEqual(['sim/live']);
    w.cache.delete('live:' + uid);                                                         // Google emptied the cache
    expect(w.post({ op: 'changes', token: p, since: t0 }).items).toEqual([]);              // the next copy comes 2 s later
    expect(w.post({ op: 'load', token: p }).docs).toEqual([]);
  });
  it('a removed document\'s row is used again, and a tab grows past its 1,000 rows', () => {
    const w = world();
    w.put(w.admin, 'drawings/sim/w/a', { id: 'a' });
    w.put(w.admin, 'drawings/sim/w/b', { id: 'b' });
    w.post({ op: 'remove', token: w.admin, path: 'drawings/sim/w/a' });
    w.put(w.admin, 'drawings/sim/w/c', { id: 'c' });
    expect(w.grid.map(r => r[0])).toEqual(['path', 'drawings/sim/w/c', 'drawings/sim/w/b']);
    const docs = Array.from({ length: 1100 }, (_, i) => ({ path: 'drawings/sim/w/n' + i, savedAt: 'x', json: envOf({ i }) }));
    expect(w.post({ op: 'put', token: w.admin, device: 'pc', docs }).ok).toBe(true);
    expect(w.sheets[0].getMaxRows()).toBeGreaterThanOrEqual(1103);
    expect(w.post({ op: 'load', token: w.admin }).docs.length).toBe(1102);
  });
});

describe('Master Control: only the owner, and nobody can sign the owner out (0.20.0)', () => {
  it('players cannot use Master Control or touch the owner\'s devices', () => {
    const w = world();
    const p = w.join('RAHU0001', 'Rahul');
    for (const op of ['adminUsers', 'adminActivity', 'adminSignOut', 'adminDisable', 'adminResetPassword', 'adminRename', 'adminInvites', 'adminInviteCreate', 'adminInviteRevoke'])
      expect(w.post({ op, token: p, uid: 'admin' }).code).toBe('forbidden');
    const adminSid = w.post({ op: 'devices', token: w.admin }).devices[0].session;
    expect(w.post({ op: 'revoke', token: p, session: adminSid }).ok).toBe(true);          // refused quietly: not their device
    expect(w.post({ op: 'logoutAll', token: p }).ok).toBe(true);
    expect(w.post({ op: 'load', token: w.admin }).ok).toBe(true);                          // the owner is still signed in
    expect(w.post({ op: 'load', token: p }).code).toBe('signed_out');                      // only the player's own devices
    for (const op of ['adminSignOut', 'adminDisable', 'adminResetPassword']) expect(w.post({ op, token: w.admin, uid: 'admin', disabled: true }).code).toBe('not_owner_target');
    expect(w.post({ op: 'adminRename', token: w.admin, uid: 'admin', name: 'X Y' }).code).toBe('not_owner_target');
    expect(w.post({ op: 'load', token: w.admin }).ok).toBe(true);
  });
  it('wrong passwords lock only that account: a player cannot lock the owner out of sign-in for others', () => {
    const w = world();
    w.join('RAHU0001', 'Rahul');
    for (let i = 0; i < 5; i++) w.post({ op: 'login', id: 'RAHU0001', password: 'nope-nope' });
    expect(w.post({ op: 'login', id: 'RAHU0001', password: 'player-pass-1' }).code).toBe('locked');
    expect(w.post({ op: 'login', id: OWNER, password: OPW }).ok).toBe(true);               // the owner is not affected
    for (let i = 0; i < 5; i++) w.post({ op: 'login', id: OWNER, password: 'nope-nope' });
    expect(w.post({ op: 'login', id: OWNER, password: OPW }).code).toBe('locked');         // someone guessing at the owner's ID…
    expect(w.post({ op: 'load', token: w.admin }).ok).toBe(true);                          // …cannot sign out a device already in
    const ev = w.activity().map(a => a.event);
    expect(ev).toContain('5 wrong passwords: sign-in locked for 15 minutes');
  });
  it('lists users; signs a player out; disables, enables, renames; resets a password', () => {
    const w = world();
    const p1 = w.join('RAHU0001', 'Rahul');
    const p2 = w.post({ op: 'login', id: 'RAHU0001', password: 'player-pass-1', label: 'iPhone/iPad · Safari' }).token;
    w.join('NEHA0001', 'Neha');
    const users = w.post({ op: 'adminUsers', token: w.admin }).users as { uid: string; id: string; name: string; role: string; devices: number }[];
    expect(users.map(u => [u.id, u.name, u.role, u.devices])).toEqual([[OWNER, OWNER, 'admin', 1], ['RAHU0001', 'Rahul', 'player', 2], ['NEHA0001', 'Neha', 'player', 1]]);
    const rahul = users[1].uid;
    expect(w.post({ op: 'adminSignOut', token: w.admin, uid: rahul })).toMatchObject({ ok: true, devices: 2 });
    expect(w.post({ op: 'load', token: p1 }).code).toBe('signed_out');
    expect(w.post({ op: 'load', token: p2 }).code).toBe('signed_out');
    expect(w.post({ op: 'adminDisable', token: w.admin, uid: rahul, disabled: true }).ok).toBe(true);
    expect(w.post({ op: 'login', id: 'RAHU0001', password: 'player-pass-1' }).code).toBe('disabled');
    expect(w.post({ op: 'adminDisable', token: w.admin, uid: rahul, disabled: false }).ok).toBe(true);
    const back = w.post({ op: 'login', id: 'RAHU0001', password: 'player-pass-1' }).token;
    expect(w.post({ op: 'adminRename', token: w.admin, uid: rahul, name: 'neha' }).code).toBe('name_taken');
    expect(w.post({ op: 'adminRename', token: w.admin, uid: rahul, name: 'Rahul K' }).ok).toBe(true);
    expect(w.post({ op: 'whoami', token: back }).name).toBe('Rahul K');
    const reset = w.post({ op: 'adminResetPassword', token: w.admin, uid: rahul });
    expect(reset.password).toMatch(/^[a-z2-9]{10}$/);
    expect(w.post({ op: 'load', token: back }).code).toBe('signed_out');
    expect(w.post({ op: 'login', id: 'RAHU0001', password: 'player-pass-1' }).code).toBe('wrong');
    const t = w.post({ op: 'login', id: 'RAHU0001', password: reset.password }).token;
    expect(w.post({ op: 'whoami', token: t }).mustChange).toBe(true);
    expect(w.post({ op: 'password', token: t, old: reset.password, password: 'my-new-pass-2' }).ok).toBe(true);
    expect(w.post({ op: 'whoami', token: t }).mustChange).toBe(false);
    expect(w.post({ op: 'adminSignOut', token: w.admin, uid: 'pnothere1' }).code).toBe('not_found');
  });
  it('a player\'s password change signs out only that player\'s other devices', () => {
    const w = world();
    const a = w.join('RAHU0001', 'Rahul');
    const a2 = w.post({ op: 'login', id: 'RAHU0001', password: 'player-pass-1', label: 'Phone' }).token;
    const b = w.join('NEHA0001', 'Neha');
    expect(w.post({ op: 'password', token: a, old: 'player-pass-1', password: 'brand-new-99' }).ok).toBe(true);
    expect(w.post({ op: 'load', token: a2 }).code).toBe('signed_out');
    expect(w.post({ op: 'load', token: a }).ok).toBe(true);
    expect(w.post({ op: 'load', token: b }).ok).toBe(true);
    expect(w.post({ op: 'load', token: w.admin }).ok).toBe(true);
  });
  it('a player keeps at most 5 devices: the 6th sign-in signs out the oldest', () => {
    const w = world();
    const first = w.join('RAHU0001', 'Rahul');
    const more: string[] = [];
    for (let i = 0; i < 5; i++) { w.clock.t += 1000; more.push(w.post({ op: 'login', id: 'RAHU0001', password: 'player-pass-1', label: 'D' + i }).token); }
    expect(w.post({ op: 'load', token: first }).code).toBe('signed_out');
    expect(more.every(t => w.post({ op: 'load', token: t }).ok)).toBe(true);
  });
  it('display name: required, editable, unique', () => {
    const w = world();
    const a = w.join('RAHU0001', 'Rahul');
    w.join('NEHA0001', 'Neha');
    expect(w.post({ op: 'profile', token: a, name: 'NEHA' }).code).toBe('name_taken');
    expect(w.post({ op: 'profile', token: a, name: ' ' }).code).toBe('bad_name');
    expect(w.post({ op: 'profile', token: a, name: 'Rahul the Bull' })).toMatchObject({ ok: true, name: 'Rahul the Bull' });
    expect(w.post({ op: 'whoami', token: a }).name).toBe('Rahul the Bull');
    expect(w.post({ op: 'profile', token: w.admin, name: 'Shaishav' }).ok).toBe(true);     // the owner can have a name too
    expect(w.post({ op: 'whoami', token: w.admin })).toMatchObject({ id: OWNER, name: 'Shaishav', role: 'admin' });
  });
});

describe('the terminal and Darbaan 3 (0.20.0)', () => {
  const URL = 'https://script.google.com/macros/s/AKfycbTESTtestTESTtestTESTtest/exec';
  it('a player\'s device signed out by the organizer finds out within one live-sync round', async () => {
    const w = world();
    const p = w.join('RAHU0001', 'Rahul');
    const gate = new Gateway(URL, p, w.fetchLike), remote = new GatewayStore(gate, 'phone'); await remote.load();
    const live = new LiveSync(gate, remote, new SyncStore(new MemoryStore(), remote));
    let out = 0; live.onSignedOut = () => { out++; };
    await live.poll(); expect(live.status).toBe('on');
    w.post({ op: 'adminSignOut', token: w.admin, uid: w.post({ op: 'whoami', token: p }).uid });
    await live.poll();
    expect(out).toBe(1);
  });
  it('the profile: name and role from Darbaan 3; an older gatekeeper means one user, the owner', async () => {
    const w = world();
    const p = w.join('RAHU0001', 'Rahul');
    expect(await whoAmI(new Gateway(URL, p, w.fetchLike), 'RAHU0001')).toMatchObject({ id: 'RAHU0001', name: 'Rahul', role: 'player', version: 17, mustChange: false });
    expect(await whoAmI(new Gateway(URL, w.admin, w.fetchLike), OWNER)).toMatchObject({ id: OWNER, role: 'admin', version: 17 });
    const v2 = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok: true, id: 'trader01', session: 'abc' }) });
    expect(await whoAmI(new Gateway(URL, 'x'.repeat(72), v2), 'trader01')).toEqual({ id: 'trader01', uid: 'admin', name: 'trader01', role: 'admin', version: 2, mustChange: false, email: '' });       // email: since 0.30.0
  });
});

describe('activity log (0.20.0)', () => {
  it('records sign-ups, sign-ins, name changes and Master Control actions, newest first, and can filter by user', () => {
    const w = world();
    const code = w.invite(1, 'Rahul');
    const t = w.signup('RAHU0001', 'Rahul', code).token;
    w.post({ op: 'profile', token: t, name: 'Rahul K' });
    const uid = w.post({ op: 'whoami', token: t }).uid;
    w.post({ op: 'adminSignOut', token: w.admin, uid });
    const all = w.activity();
    expect(all.map(a => a.event)).toEqual([
      'Signed out by the organizer', 'Master Control: signed out Rahul K', 'Changed name', 'Signed up',
      'Master Control: created an invite code', 'First setup']);
    expect(all.find(a => a.event === 'Changed name')!.detail).toBe('Rahul → Rahul K');
    expect(all.find(a => a.event === 'Signed up')!.detail).toContain(`invite ${code} (Rahul)`);
    const only = w.post({ op: 'adminActivity', token: w.admin, uid, limit: 50 }).items.map((a: { event: string }) => a.event);
    expect(only).toEqual(['Signed out by the organizer', 'Changed name', 'Signed up']);
  });
  it('opening the terminal is noted at most every 10 minutes per device', () => {
    const w = world();
    w.post({ op: 'load', token: w.admin }); w.post({ op: 'load', token: w.admin });
    expect(w.activity().filter(a => a.event === 'Opened the terminal').length).toBe(1);
    w.cache.delete([...w.cache.keys()].find(k => k.startsWith('open:'))!);
    w.post({ op: 'load', token: w.admin });
    expect(w.activity().filter(a => a.event === 'Opened the terminal').length).toBe(2);
  });
  it('text from a device can never become a formula in the activity tab', () => {
    const w = world();
    w.join('RAHU0001', 'Rahul');
    w.post({ op: 'login', id: 'RAHU0001', password: 'player-pass-1', label: '=IMPORTXML("http://x","//a")' });
    const cells = w.sheet('_activity')!.grid.flat().map(String);
    expect(cells.some(c => c.startsWith('#FORMULA'))).toBe(false);
    expect(w.activity()[0].detail).toBe('=IMPORTXML("http://x","//a")');
  });
});

describe('upgrade from Darbaan 2 and Google\'s daily limits (0.20.0)', () => {
  it('a device signed in under Darbaan 2 stays signed in after the update', () => {
    const g = loadGatekeeper();
    const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('base64');
    const salt: string = randomUUID(); let h: string = salt; for (let i = 0; i < 400; i++) h = sha(h + '|' + OPW);
    const token = randomUUID() + randomUUID(), key = sha(token);
    g.props.set('auth', JSON.stringify({ id: OWNER, salt, rounds: 400, hash: h, at: 1 }));
    g.props.set('sessions', JSON.stringify({ [key]: { sid: 'abc123', label: 'Windows · Chrome', created: g.clock.t, seen: g.clock.t } }));
    g.cache.set('s:' + key, 'abc123');                                                    // Darbaan 2 cached just the device id
    expect(g.post({ op: 'whoami', token })).toMatchObject({ ok: true, id: OWNER, role: 'admin', name: OWNER });
    expect(g.props.has('sessions')).toBe(false);
    expect(g.props.has('S:' + key)).toBe(true);
    expect(g.post({ op: 'login', id: OWNER, password: OPW }).ok).toBe(true);
    expect(g.post({ op: 'devices', token }).devices.length).toBe(2);
  });
  it('a device that polls and saves uses no Properties reads (Google allows 50,000 a day)', () => {
    const w = world();
    const p = w.join('RAHU0001', 'Rahul');
    w.put(p, 'sync/lock', { deviceId: 'pc', label: 'pc', at: new Date(w.clock.t).toISOString() });
    const t0 = w.post({ op: 'changes', token: p, since: -1 }).now;
    w.stats.propReads = 0; w.stats.propWrites = 0;
    for (let i = 0; i < 20; i++) {
      w.clock.t += 2000;
      w.put(p, 'sim/live', { steps: i });
      w.put(p, 'sim/worlds/default', { steps: i });
      w.post({ op: 'changes', token: p, since: t0 });
    }
    expect([w.stats.propReads, w.stats.propWrites]).toEqual([0, 0]);
  });
});
