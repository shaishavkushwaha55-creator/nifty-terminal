// Roles stay hidden (0.36.0): everything that a competition's server sends to another player, from the first look to the last, searched for
// anything that tells who has a role, what he owns, or that an order was an iceberg. The Master sees it all, and at the end everybody does.
import { describe, expect, it } from 'vitest';
import { boss, buy, cup, FUT, R, who } from './arenaCup';
import { ROLES, type Role } from '../src/core/arena/rules';

/* eslint-disable @typescript-eslint/no-explicit-any */
const big: Role[] = ['big', 'hedge', 'maker', 'vol', 'event', 'lab'];
const told = [...big.map(r => ROLES[r].name), ...big.map(r => `"${r}"`), '"group":"inst"', '"k":"inst"', '"group":"control"', '"k":"control"', 'Institutions', 'Market controls', 'iceberg', 'Iceberg', 'TWAP', 'VWAP', 'Ladder', '"adv"', '"ice"', '"lad"', ...big.map(r => `:${R[r].capital},`)];
const look = (c: ReturnType<typeof cup>, w: any, F: number | undefined = -1) => c.h.view(w, { G: -2, ver: -1, fn: 0, bn: -1, mk: 2, ...(F === undefined ? {} : { F }) } as any, c.now) as any;

describe('hidden roles', () => {
  for (const old of [false, true]) it(`nothing that another player receives gives a role away until the end${old ? ' (a screen from before 0.36.0)' : ''}`, () => {
    const c = cup(old ? 32 : 31, { seed: 918_273_645 }); c.join(1); big.forEach((r, i) => { c.join(i + 2, r); }); c.go(60); const F = old ? undefined : -1, seen: string[] = [], keep = () => { seen.push(JSON.stringify(look(c, who(1), F)), JSON.stringify(c.h.hello(who(1)))); };
    const L = () => c.h.E.d.last, ok = (r: any) => expect(r.ok, r.msg).toBe(true);
    ok(c.ask(who(2), { a: 'adv', k: 'vwap', side: 1, lots: 60, mins: 10 })); ok(c.ask(who(2), { a: 'adv', k: 'lad', side: 1, lots: 40, p1: L() - 5, p2: L() - 30, n: 8 })); ok(c.ask(who(3), { a: 'adv', k: 'ice', side: 1, lots: 90, show: 15, px: L() - 2 })); ok(c.ask(who(4), { a: 'tool', t: 'quotes', gap: 2, size: 8, levels: 2, max: 60 })); keep();
    ok(c.ask(who(3), buy(FUT, 220))); c.beat(3); keep(); ok(c.ask(who(5), buy(FUT, 1))); ok(c.ask(who(5), { a: 'tool', t: 'vol', level: 'active' })); ok(c.ask(who(6), { a: 'tool', t: 'event', ev: 'news' })); ok(c.ask(who(7), { a: 'tool', t: 'lab', ctl: { fomo: 1.4 } })); keep(); ok(c.ask(who(1), buy(FUT, 1)));
    for (let i = 0; i < 12; i++) { c.go(25); keep(); } ok(c.ask(who(3), { a: 'exitAll', cancel: true })); c.go(20); ok(c.ask(boss, { a: 'assign', uid: 'u2', role: 'retail' })); c.go(20); keep();
    const all = seen.join('\n'); for (const t of told) expect(all.includes(t), `another player can read ${t}: …${all.slice(Math.max(0, all.indexOf(t) - 90), all.indexOf(t) + 60)}…`).toBe(false);
    expect(all.includes(String(c.h.s.conf.seed))).toBe(false); expect(JSON.parse(seen.at(-2)!).flows.map((f: any) => f.k)).toContain('players'); expect(Math.abs(JSON.parse(seen.at(-2)!).flows.reduce((n: number, f: any) => n + f.v, 0))).toBeLessThan(1);
    // the Master reads who has which role, and everybody his own
    const M = JSON.stringify(look(c, boss, F)); for (const t of ['"hedge"', '"lab"', 'Institutions']) expect(M.includes(t), t).toBe(true); expect(look(c, who(3), F).board.find((r: any) => r.uid === 'u3').role).toBe('hedge');
    ok(c.ask(boss, { a: 'end' })); const E = look(c, who(1), F); expect(E.board.find((r: any) => r.uid === 'u3').role).toBe('hedge'); expect(E.flows.map((f: any) => f.k)).toContain('inst');
  });
});
