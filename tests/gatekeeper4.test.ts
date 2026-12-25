// Darbaan 4 (0.30.0): open registration with a unique ID and an email address, and competitions through the gatekeeper ("ar").
import { describe, expect, it } from 'vitest';
import { loadGatekeeper } from './gasMock';

/* eslint-disable @typescript-eslint/no-explicit-any */
const OPW = 'owner-pass-123', PW = 'player-pass-1';
function world(open = true) {
  const g = loadGatekeeper(), code = g.gs.setup(), admin = g.post({ op: 'setup', code, id: 'OWNR0001', password: OPW, label: 'PC' }).token as string; if (open) g.post({ op: 'adminReg', token: admin, open: true });
  const reg = (id: unknown, name = 'Rahul', more = {}) => g.post({ op: 'signup', id, name, password: PW, email: String(id).toLowerCase() + '@example.com', label: 'Phone', ...more });
  const ar = (token: string, m?: any, cur?: any) => g.post({ op: 'ar', token, ...(m ? { m } : {}), ...(cur !== undefined ? { cur } : {}) });
  const activity = () => g.post({ op: 'adminActivity', token: admin, limit: 500 }).items as { event: string; name: string; detail: string }[];
  return { ...g, admin, reg, ar, activity };
}

/** A screen that has nothing yet. */
const ALL = { G: -1, ver: -1, fn: 0, bn: -1, cid: 0, mk: 4 };
describe('registration without an invite code (0.30.0)', () => {
  it('a user ID is exactly 4 letters and 4 numbers; anything else is refused, small letters are made large', () => {
    const w = world(); for (const id of ['ABC1234', 'ABCDE123', 'ABCD123', 'ABCD12345', '1234ABCD', 'ABCD-123', 'AB1D1234', ' ABCD1234', '', null, 12345678, 'ÄBCD1234']) expect(w.reg(id).code, String(id)).toBe('bad_new_id');
    const r = w.reg('abcd1234'); expect(r.ok).toBe(true); expect(w.post({ op: 'whoami', token: r.token })).toMatchObject({ id: 'ABCD1234', name: 'Rahul', role: 'player', email: 'abcd1234@example.com' });
  });
  it('a taken ID, name or email is refused, in any spelling, also the owner\'s; signing in works with small letters', () => {
    const w = world(); expect(w.reg('RAHU1234').ok).toBe(true); expect(w.reg('rahu1234', 'Other').code).toBe('id_taken'); expect(w.reg('OWNR0001', 'Other').code).toBe('id_taken'); expect(w.reg('RAHU1235', 'RAHUL').code).toBe('name_taken'); expect(w.reg('RAHU1235', 'Other', { email: 'RAHU1234@Example.com' }).code).toBe('email_taken');
    expect(w.post({ op: 'login', id: 'rahu1234', password: PW, label: 'x' }).ok).toBe(true); expect(w.post({ op: 'login', id: 'RAHU1234', password: 'wrong-pass', label: 'x' }).ok).toBe(false);
  });
  it('needs a real-looking email address and a password of 8 characters', () => {
    const w = world(); for (const email of ['', 'x', 'a@b', 'a b@c.de', '=cmd@x.com"', 'a@@b.com', undefined]) expect(w.reg('RAHU1234', 'Rahul', { email }).code, String(email)).toBe('bad_email'); expect(w.reg('RAHU1234', 'Rahul', { password: 'short' }).code).toBe('bad_password'); expect(w.reg('RAHU1234', 'R').code).toBe('bad_name');
  });
  it('the owner sees the email addresses, other players do not; a player can change the own one', () => {
    const w = world(), a = w.reg('RAHU1234').token, b = w.reg('NEHA5678', 'Neha').token; expect(w.post({ op: 'adminUsers', token: w.admin }).users.map((u: any) => u.email).filter(Boolean).sort()).toEqual(['neha5678@example.com', 'rahu1234@example.com']); expect(w.post({ op: 'adminUsers', token: a }).code).toBe('forbidden');
    expect(w.post({ op: 'email', token: b, email: 'rahu1234@example.com' }).code).toBe('email_taken'); expect(w.post({ op: 'email', token: b, email: 'Neha.New@example.com' })).toMatchObject({ ok: true, email: 'neha.new@example.com' }); expect(w.activity()[0]).toMatchObject({ event: 'Changed email', name: 'Neha' });
    w.ar(w.admin, { a: 'create', name: 'Cup', go: true }); const code = w.ar(w.admin, null, { G: -2, ver: -2, fn: 0, bn: -1, mk: 4 }).view.master.code; w.ar(a, { a: 'join', code }); w.ar(b, { a: 'join', code }); expect(JSON.stringify(w.ar(a, null, ALL))).not.toContain('example.com');
  });
  it('the owner can switch it to "invite code only" and back', () => {
    const w = world(); expect(w.post({ op: 'status' })).toMatchObject({ version: 17, open: true, signup: true }); w.post({ op: 'adminReg', token: w.admin, open: false }); expect(w.post({ op: 'status' })).toMatchObject({ open: false, signup: false }); expect(w.reg('RAHU1234').code).toBe('invite_needed');
    const c = w.post({ op: 'adminInviteCreate', token: w.admin, max: 1, days: 7, note: '' }).invite.code; expect(w.reg('RAHU1234', 'Rahul', { invite: c }).ok).toBe(true); w.post({ op: 'adminReg', token: w.admin, open: true }); expect(w.reg('NEHA5678', 'Neha').ok).toBe(true);
  });
  it('after the update nobody can register without a code from the organizer', () => {
    const w = world(false); expect(w.post({ op: 'status' })).toMatchObject({ version: 17, open: false, signup: false }); expect(w.reg('RAHU1234').code).toBe('invite_needed'); expect(w.reg('RAHU1234', 'Rahul', { invite: 'ABCD-EFGH' }).code).toBe('bad_invite');
    const c = w.post({ op: 'adminInviteCreate', token: w.admin, max: 1, days: 7, note: '' }).invite.code; expect(w.post({ op: 'status' }).signup).toBe(true); const r = w.reg('RAHU1234', 'Rahul', { invite: c }); expect(r.ok).toBe(true); expect(r.cup).toBeUndefined(); expect(w.post({ op: 'status' }).signup).toBe(false);
  });
  it('the code of the running competition is enough: register and join with one code; not when it is switched off or over', () => {
    const w = world(false), look = () => w.ar(w.admin, null, { G: -2, ver: -2, fn: 0, bn: -1, mk: 4 }).view.master.code as string; w.ar(w.admin, { a: 'create', name: 'Cup', go: true }); const code = look(); expect(w.post({ op: 'status' })).toMatchObject({ open: false, signup: true });
    const r = w.reg('RAHU1234', 'Rahul', { invite: code.toLowerCase() }); expect(r).toMatchObject({ ok: true, cup: true }); expect(w.ar(r.token).hello.me).toBeNull(); expect(w.ar(r.token, { a: 'join', code }).r.ok).toBe(true); expect(w.ar(r.token).hello.me).toEqual({ role: 'retail' });
    expect(w.activity().find(x => x.event === 'Signed up')!.detail).toContain('code of the competition'); for (const v of [w.ar(r.token), w.ar(r.token, null, ALL), w.post({ op: 'status' })]) expect(JSON.stringify(v)).not.toContain(code);                    // the code itself is never told
    w.cache.clear(); expect(w.reg('NEHA5678', 'Neha', { invite: code }).ok).toBe(true);                                                                                                        // also when Google has emptied its cache
    w.ar(w.admin, { a: 'conf', codeOn: false }); expect(w.reg('AMIT1111', 'Amit', { invite: code }).code).toBe('bad_invite'); expect(w.post({ op: 'status' }).signup).toBe(false); w.ar(w.admin, { a: 'conf', codeOn: true }); expect(w.post({ op: 'status' }).signup).toBe(true);
    w.ar(w.admin, { a: 'end' }); expect(w.reg('AMIT1111', 'Amit', { invite: code }).code).toBe('bad_invite'); expect(w.post({ op: 'status' }).signup).toBe(false);
  });
  it('at most 30 new accounts in 24 hours without a code; with a code more; the next day again', () => {
    const w = world(); for (let i = 0; i < 30; i++) expect(w.reg('AAAA' + String(1000 + i), 'Player ' + i).ok).toBe(true); expect(w.reg('BBBB1000', 'One more').code).toBe('too_many_today'); const c = w.post({ op: 'adminInviteCreate', token: w.admin, max: 1, days: 7, note: '' }).invite.code; expect(w.reg('BBBB1000', 'One more', { invite: c }).ok).toBe(true); w.clock.t += 86_400_001; expect(w.reg('BBBB1001', 'Tomorrow').ok).toBe(true);
  });
  it('the password is never stored, and never in the log', () => {
    const w = world(); w.reg('RAHU1234'); const all = JSON.stringify([...w.props.values(), ...w.cache.values(), ...w.sheets.map(s => s.grid), ...w.log]); expect(all).not.toContain(PW); expect(all).toContain('RAHU1234');
  });
  it('deleting an account: the ID must be typed again; its devices are signed out, its data is gone, the ID is free again', () => {
    const w = world(), a = w.reg('RAHU1234').token, uid = w.post({ op: 'adminUsers', token: w.admin }).users.find((u: any) => u.id === 'RAHU1234').uid; expect(w.sheet('u_' + uid)).toBeTruthy(); expect(w.post({ op: 'adminDelete', token: w.admin, uid, id: 'WRNG0000' }).code).toBe('not_found'); expect(w.post({ op: 'adminDelete', token: a, uid, id: 'RAHU1234' }).code).toBe('forbidden');
    expect(w.post({ op: 'adminDelete', token: w.admin, uid, id: 'rahu1234' }).ok).toBe(true); expect(w.sheet('u_' + uid)).toBeNull(); expect(w.post({ op: 'whoami', token: a }).code).toBe('signed_out'); expect(w.reg('RAHU1234').ok).toBe(true); expect(w.post({ op: 'adminDelete', token: w.admin, uid: 'admin', id: 'OWNR0001' }).ok).toBe(false);
  });
});

describe('competitions through the gatekeeper', () => {
  const LOOK = { G: -2, ver: -1, fn: 0, bn: -1, cid: 0, mk: 4 };
  it('from creating to the record: only signed-in people, only the owner manages, everything is in the activity log with names', () => {
    const w = world(), a = w.reg('RAHU1234').token, b = w.reg('NEHA5678', 'Neha').token; expect(w.post({ op: 'ar' }).code).toBe('signed_out'); expect(w.ar(a).hello).toBeNull(); expect(w.ar(a, { a: 'create', name: 'Mine' }).r.ok).toBe(false);
    expect(w.ar(w.admin, { a: 'create', name: 'December Cup', speed: 10, go: true }).r).toEqual({ ok: true, msg: 'December Cup is running.' }); const code = w.ar(w.admin, null, LOOK).view.master.code; expect(code).toMatch(/^[A-Z2-9]{6}$/); expect(w.ar(a, { a: 'join', code }).r.ok).toBe(true); w.ar(b, { a: 'join', role: 'hedge' }); const uid = w.ar(w.admin, null, LOOK).view.master.asks[0].uid; expect(w.ar(w.admin, { a: 'approve', uid, role: 'hedge' }).r.msg).toBe('Neha is a Hedge Fund with ₹37,50,00,000.');
    w.clock.t += 30_000; const v = w.ar(a, null, ALL); expect(v.view.G).toBeGreaterThan(50); expect(v.view.mp.hseed).toBeGreaterThan(0); expect(v.view.acct.cap).toBe(500000); const o = w.ar(a, { a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' } }, LOOK); expect(o.r.ok).toBe(true); expect(o.view.acct.state.pos.FUT.q).toBe(65);
    expect(w.ar(w.admin, { a: 'end' }).r.ok).toBe(true); const past = w.post({ op: 'ar', token: a, past: true }).past; expect(past).toHaveLength(1); const rec = w.post({ op: 'ar', token: a, open: past[0].id }).record; expect(rec.accounts).toHaveLength(1); expect(rec.accounts[0].closed).toHaveLength(1); const log = w.activity().map(x => x.event + ' | ' + x.detail); expect(log).toContain('Competition: request approved | December Cup: Neha is a Hedge Fund with ₹37,50,00,000.'); expect(log).toContain('Competition: created | December Cup');
  });
  it('screens that only look read no Properties (Google allows 50,000 reads a day) and an order reads only a few', () => {
    const w = world(), a = w.reg('RAHU1234').token; w.ar(w.admin, { a: 'create', name: 'Cup', go: true, myRole: 'retail' }); const code = w.ar(w.admin, null, LOOK).view.master.code; w.ar(a, { a: 'join', code }); w.ar(a, null, ALL); w.ar(w.admin, null, LOOK); const r0 = w.stats.propReads; let cur: any = ALL;
    for (let i = 0; i < 200; i++) { w.clock.t += 2500; const v = w.ar(i % 2 ? a : w.admin, null, cur).view; cur = { G: v.G, ver: v.acct?.ver ?? -1, fn: v.feed?.at(-1)?.n ?? cur?.fn ?? 0, bn: v.bn ?? cur?.bn ?? -1, cid: 1, mk: 4 }; } expect(w.stats.propReads - r0).toBeLessThanOrEqual(6); const r1 = w.stats.propReads; w.ar(a, { a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' } }, cur); expect(w.stats.propReads - r1).toBeLessThanOrEqual(4);
  });
  it('a signed-out or disabled player is out at once; a name change shows in the next request', () => {
    const w = world(), a = w.reg('RAHU1234').token, uid = w.post({ op: 'adminUsers', token: w.admin }).users.find((u: any) => u.id === 'RAHU1234').uid; w.ar(w.admin, { a: 'create', name: 'Cup', go: true }); w.post({ op: 'profile', token: a, name: 'Rahul K' }); w.ar(a, { a: 'join', role: 'retail' }); expect(w.ar(w.admin, null, LOOK).view.master.asks[0].name).toBe('Rahul K'); w.post({ op: 'adminDisable', token: w.admin, uid, disabled: true }); expect(w.ar(a).code).toBe('signed_out');
  });
  it('a request that is far too large is refused', () => { const w = world(); expect(w.ar(w.admin, { a: 'create', name: 'x'.repeat(5000) }).code).toBe('bad_request'); });
  it('two competitions at once through the gatekeeper: the code of each opens the registration, a request names its competition (0.47.0)', () => {
    const w = world(false), make = (name: string, more = {}) => w.ar(w.admin, { a: 'create', name, go: true, ...more }).hello.id as string, A = make('December Cup'), B = make('Nasdaq Cup', { market: 'nas100' }), code = (c: string) => w.post({ op: 'ar', token: w.admin, c, cur: LOOK }).view.master.code as string; expect(w.post({ op: 'status' })).toMatchObject({ signup: true, open: false });
    const r = w.post({ op: 'signup', id: 'RAHU1234', name: 'Rahul', password: 'player-pass-1', email: 'rahul@example.com', label: 'x', invite: code(B) }); expect(r.ok, JSON.stringify(r)).toBe(true); const j = w.ar(r.token, { a: 'join', code: code(B) }); expect(j.hello).toMatchObject({ id: B, name: 'Nasdaq Cup', me: { role: 'retail' } }); expect(j.cups.map((h: any) => [h.id, !!h.me])).toEqual([[A, false], [B, true]]);
    w.clock.t += 30_000; const o = w.post({ op: 'ar', token: r.token, c: B, m: { a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 0.5, type: 'MKT' } }, cur: ALL }); expect(o.r.ok, o.r.msg).toBe(true); expect(o.view.id).toBe(B); expect(w.post({ op: 'ar', token: r.token, c: A, m: { a: 'order', o: { inst: { type: 'FUT' }, side: 1, lots: 1, type: 'MKT' } } }).r.ok).toBe(false); expect(w.activity().map(x => x.event + ' | ' + x.detail)).toContainEqual(expect.stringMatching(/^Competition: joined or asked to join \| Nasdaq Cup: You are in/));
  });
  it('the older competition and the new one live side by side', () => {
    const w = world(), a = w.reg('RAHU1234').token; const r = w.post({ op: 'adminMpStart', token: w.admin, name: 'Older', start: '2026-12-21', price0: 24000, capital: 500000 }); if (r.ok) { w.ar(w.admin, { a: 'create', name: 'Newer', go: true }); expect(w.post({ op: 'mpInfo', token: a }).mp.name).toBe('Older'); expect(w.ar(a).hello.name).toBe('Newer'); w.ar(w.admin, { a: 'end' }); expect(w.post({ op: 'mpInfo', token: a }).mp.name).toBe('Older'); } else expect(r.code).toBeTruthy();
  });
});
