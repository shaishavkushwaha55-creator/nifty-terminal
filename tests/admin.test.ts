// An admin of a competition (0.56.0): the Master hands single controls to a player. What he may do, what stays with the Master, and what each one sees.
import { describe, expect, it } from 'vitest';
import { ArenaHost } from '../src/core/arena/host';
import { CONTROL_LIST } from '../src/core/arena/rules';
import { FUT, R, boss, buy, ce, cup, nas, who } from './arenaCup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const CUR = { G: -2, ver: -1, fn: 0, bn: -1, F: 0, mk: 4 as const }, make = (c: ReturnType<typeof cup>, n: number, can: string[]) => c.ask(boss, { a: 'admin', uid: 'u' + n, can }), view = (c: ReturnType<typeof cup>, w = who(1)) => c.h.view(w, CUR, c.now) as any, news = (c: ReturnType<typeof cup>) => c.h.s.feed[c.h.s.feed.length - 1];
const pair = (can: string[]) => { const c = cup(); c.join(1); c.join(2); expect(make(c, 1, can)).toMatchObject({ ok: true }); return c; };
describe('who may do what', () => {
  it('nobody but the Master does the work of the Master, and only he makes an admin', () => {
    const c = cup(); c.join(1); c.join(2); for (const a of ['speed', 'pause', 'end', 'assign', 'approve', 'remove', 'conf', 'admin']) expect(c.ask(who(1), { a, x: 2, uid: 'u1', role: 'big', can: CONTROL_LIST })).toEqual({ ok: false, msg: 'Only the Master can do that.' });
    make(c, 1, CONTROL_LIST); for (const a of ['end', 'conf', 'admin']) expect(c.ask(who(1), { a, name: 'My Cup', uid: 'u2', can: CONTROL_LIST })).toEqual({ ok: false, msg: 'Only the Master can do that.' }); expect(c.A(2).adm).toBeUndefined(); expect(c.h.s.conf.name).toBe('Test Cup');
  });
  it('an admin has what was handed to him and nothing else', () => {
    const c = pair(['speed']); expect(c.ask(who(1), { a: 'speed', x: 5 })).toEqual({ ok: true, msg: 'Speed 5x.' }); expect(c.h.s.clock.speed).toBe(5); expect(news(c).text).toBe('Player 1 set the speed to 5x: one market day takes 1 h 15 min.');
    expect(c.ask(who(1), { a: 'pause' })).toEqual({ ok: false, msg: 'The Master did not give you this control: open and close the market.' }); expect(c.ask(who(1), { a: 'assign', uid: 'u1', role: 'big' })).toEqual({ ok: false, msg: 'The Master did not give you this control: own role.' }); expect(c.ask(who(2), { a: 'speed', x: 2 }).ok).toBe(false);
    make(c, 1, ['open', 'nonsense']); expect(c.A(1).adm).toEqual(['open']); expect(c.ask(who(1), { a: 'speed', x: 1 }).ok).toBe(false);
    expect(c.ask(who(1), { a: 'pause' }).ok).toBe(true); expect(news(c).text).toBe('Player 1 closed the market.'); expect(c.ask(who(2), buy(FUT, 1))).toEqual({ ok: false, msg: 'The market is closed. Orders are possible again when it opens.' }); expect(c.ask(who(1), { a: 'resume' }).ok).toBe(true); expect(news(c).text).toBe('Player 1 opened the market again.');
  });
  it('the Master reads as before', () => { const c = cup(); c.join(1); c.ask(boss, { a: 'pause' }); expect(news(c).text).toBe('The Master paused the competition.'); c.ask(boss, { a: 'resume' }); expect(news(c).text).toBe('The competition goes on.'); c.ask(boss, { a: 'speed', x: 2 }); expect(news(c).text).toBe('Speed is 2x now: one market day takes 3 h 8 min.'); c.ask(boss, { a: 'remove', uid: 'u1' }); expect(news(c).text).toBe('Player 1 was removed by the Master.'); });
  it('taken back, or gone from the competition: no admin any more, also when he comes back', () => {
    const c = pair(['speed', 'open']); expect(make(c, 1, [])).toEqual({ ok: true, msg: 'Player 1 is not an admin any more.' }); expect(c.ask(who(1), { a: 'speed', x: 2 }).ok).toBe(false); make(c, 1, ['speed']); c.ask(who(1), { a: 'leave' }); expect(c.ask(who(1), { a: 'speed', x: 2 }).ok).toBe(false); c.join(1); expect(c.A(1).out).toBeUndefined(); expect(c.A(1).adm).toBeUndefined(); expect(c.ask(who(1), { a: 'speed', x: 2 }).ok).toBe(false);
    expect(make(c, 9, ['speed'])).toEqual({ ok: false, msg: 'That player is not in the competition.' });
  });
  it('a competition that follows the real market has no speed and no switch, for him neither', () => { const c = nas(1, { hours: 'real' }); c.join(1); make(c, 1, ['speed', 'open']); expect(c.ask(who(1), { a: 'pause' })).toEqual({ ok: false, msg: 'This competition follows the real market: it opens and closes by itself.' }); expect(c.ask(who(1), { a: 'speed', x: 2 }).ok).toBe(false); });
});
describe('his own role', () => {
  it('any role with its usual capital; positions are closed at market, the result starts again, and no money appears', () => {
    const c = pair(['role']); expect(c.ask(who(1), buy(ce(c), 2)).ok).toBe(true); c.go(40); expect(Object.keys(c.A(1).pos)).toHaveLength(1);
    expect(c.ask(who(1), { a: 'assign', uid: 'u1', role: 'big', cap: 9e9, name: 'X' })).toMatchObject({ ok: true, msg: expect.stringMatching(/^You are a Big Player with ₹/) }); const A = c.A(1); expect([A.role, A.cap, Object.keys(A.pos).length, A.name, A.adm]).toEqual(['big', R.big.capital, 0, 'Player 1', ['role']]); c.go(20); expect(Math.abs(c.h.leak())).toBeLessThan(1);
    const f = c.h.s.feed.filter(x => /Big Player/.test(x.full ?? x.text)).pop()!; expect([f.text, f.full]).toEqual(['', 'Player 1 is now a Big Player, by own choice as an admin.']);      // the others do not read it
    expect(c.ask(who(1), { a: 'assign', uid: 'u1', role: 'big' })).toEqual({ ok: false, msg: 'You already are a Big Player.' }); expect(c.ask(who(1), { a: 'assign', uid: 'u2', role: 'big' })).toEqual({ ok: false, msg: 'You can change your own role only.' }); expect(c.ask(who(1), { a: 'assign', uid: 'u1', role: 'king' }).ok).toBe(false);
  });
  it('back to Retail with open positions: they are closed as well', () => { const c = pair(['role']); c.ask(who(1), { a: 'assign', uid: 'u1', role: 'big' }); c.ask(who(1), buy(FUT, 5)); c.go(20); expect(c.A(1).pos.FUT?.q).toBeGreaterThan(0); expect(c.ask(who(1), { a: 'assign', uid: 'u1', role: 'retail' }).ok).toBe(true); expect([c.A(1).role, c.A(1).wind, Object.keys(c.A(1).pos).length]).toEqual(['retail', undefined, 0]); c.go(20); expect(Math.abs(c.h.leak())).toBeLessThan(1); });
  it('while the market is closed positions cannot be closed, so the role waits', () => { const c = pair(['role', 'open']); c.ask(who(1), buy(FUT, 1)); c.go(5); c.ask(who(1), { a: 'pause' }); expect(c.ask(who(1), { a: 'assign', uid: 'u1', role: 'big' })).toEqual({ ok: false, msg: 'Your positions can only be closed while the market is open. Change your role then.' }); c.ask(who(1), { a: 'resume' }); c.go(1); expect(c.ask(who(1), { a: 'assign', uid: 'u1', role: 'big' }).ok).toBe(true); });
  it('a role that the Master took back is not taken again while positions are open', () => { const c = cup(); c.join(1, 'big'); make(c, 1, ['role']); c.ask(who(1), buy(FUT, 5)); c.go(20); c.ask(boss, { a: 'assign', uid: 'u1', role: 'retail' }); expect(c.A(1).wind).toBeTruthy(); expect(c.ask(who(1), { a: 'assign', uid: 'u1', role: 'hedge' })).toMatchObject({ ok: false, msg: expect.stringMatching(/The Master took your role back/) }); });
});
describe('requests and players', () => {
  it('lets in with the role that was asked for, or as Retail; never with another role or capital', () => {
    const c = pair(['let']); c.ask(who(3), { a: 'join', role: 'big' }); c.ask(who(4), { a: 'join', role: 'retail' }); expect(view(c).asks).toEqual([{ uid: 'u3', name: 'Player 3', lid: 'ABCD0003', role: 'big' }, { uid: 'u4', name: 'Player 4', lid: 'ABCD0004', role: 'retail' }]); expect((c.h.hello(who(1)) as any).asks).toBe(2); expect((c.h.hello(who(2)) as any).asks).toBeUndefined();
    expect(c.ask(who(1), { a: 'approve', uid: 'u4', role: 'big' }).ok).toBe(false); expect(c.ask(who(1), { a: 'approve', uid: 'u4', role: 'retail', cap: 5e9 }).ok).toBe(true); expect(c.A(4).cap).toBe(R.retail.capital); expect(news(c)).toMatchObject({ text: 'Player 4 joined.', full: 'Player 4 joined as a Retail trader, let in by Player 1.' });
    expect(c.ask(who(1), { a: 'approve', uid: 'u3', role: 'retail' }).ok).toBe(true); expect(c.A(3).role).toBe('retail'); expect(c.ask(who(1), { a: 'approve', uid: 'u9', role: 'retail' })).toEqual({ ok: false, msg: 'That request no longer exists.' });
  });
  it('a request for another role: that role or none, and not his own', () => {
    const c = pair(['let']); c.ask(who(2), { a: 'askRole', role: 'maker' }); c.ask(who(1), { a: 'askRole', role: 'big' }); expect(view(c).asks).toEqual([{ uid: 'u2', name: 'Player 2', lid: 'ABCD0002', role: 'maker', inside: true }]); expect(c.ask(who(1), { a: 'approve', uid: 'u1', role: 'big' })).toEqual({ ok: false, msg: 'Your own request is for the Master to answer.' });
    expect(c.ask(who(1), { a: 'reject', uid: 'u2' }).ok).toBe(true); expect(c.A(2).note?.text).toBe('Player 1 turned down your request for another role.'); c.ask(who(2), { a: 'askRole', role: 'maker' }); expect(c.ask(who(1), { a: 'approve', uid: 'u2', role: 'big' }).ok).toBe(false); expect(c.ask(who(1), { a: 'approve', uid: 'u2', role: 'maker' }).ok).toBe(true); expect(c.A(2).role).toBe('maker'); expect(Math.abs(c.h.leak())).toBeLessThan(1);
  });
  it('removes a player, but no other admin and not himself', () => { const c = pair(['remove']); c.join(3); make(c, 3, ['speed']); expect(c.ask(who(1), { a: 'remove', uid: 'u3' })).toEqual({ ok: false, msg: 'Another admin can only be removed by the Master.' }); expect(c.ask(who(1), { a: 'remove', uid: 'u1' }).ok).toBe(false); expect(c.ask(who(1), { a: 'remove', uid: 'u2' })).toEqual({ ok: true, msg: 'Player 2 was removed.' }); expect(news(c).text).toBe('Player 2 was removed by Player 1.'); });
});
describe('what each one sees', () => {
  it('an admin gets no more of the others than before: no roles, no capital, no code', () => { const c = pair(CONTROL_LIST); c.join(3, 'big'); const v = view(c), t = JSON.stringify(v); expect(v.master).toBeUndefined(); expect(t).not.toContain('TEST-1'); expect(v.board.find((r: any) => r.uid === 'u3')).toMatchObject({ role: null, cap: null, eq: null }); expect(v.caps.big).toBe(R.big.capital); expect(view(c, who(2)).caps).toBeUndefined(); expect(view(c, who(2)).asks).toBeUndefined(); });
  it('everybody sees who is an admin, the Master also with what', () => {
    const c = pair(['speed', 'role']); expect(view(c, who(2)).board.map((r: any) => [r.uid, r.adm])).toEqual(expect.arrayContaining([['u1', true], ['u2', undefined]])); expect(c.h.s.feed.some(f => f.text === 'Player 1 is an admin of this competition now.')).toBe(true); expect(c.A(1).note).toMatchObject({ text: 'The Master made you an admin: speed, own role.', bad: false }); expect(view(c, boss).master.players.find((p: any) => p.uid === 'u1').adm).toEqual(['speed', 'role']); expect(view(c, boss).master.admins).toBe(true);
    expect(view(c).acct.adm).toEqual(['speed', 'role']); expect((c.h.hello(who(1)) as any).me.adm).toEqual(['speed', 'role']); expect(make(c, 1, ['open'])).toEqual({ ok: true, msg: 'Player 1 is an admin: open and close the market.' }); expect(c.A(1).note?.text).toBe('The Master changed your controls: open and close the market.');
  });
  it('is saved with the competition and is over with it', () => { const c = pair(['speed']), h = new ArenaHost(JSON.parse(JSON.stringify(c.h.dump()))); expect(h.s.accts.u1.adm).toEqual(['speed']); expect(h.req(who(1), { a: 'speed', x: 2 }, c.now).ok).toBe(true); c.ask(boss, { a: 'end' }); expect(c.h.s.results!.some(r => r.adm)).toBe(false); expect(c.ask(who(1), { a: 'speed', x: 2 }).ok).toBe(false); });
});
