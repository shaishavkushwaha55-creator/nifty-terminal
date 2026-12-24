// The library on the live server (0.59.0): who may read, who may write, and that a set counts only when it is whole.
import { describe, expect, it } from 'vitest';
import { makeSet, type PastSet } from '../src/core/past/sets';
import { madeCols } from './pastData';
import { rig } from './pastRig';

/* eslint-disable @typescript-eslint/no-explicit-any */
const made = (rev = 'rev-1', to = '2024-08-20') => makeSet('nifty', madeCols('nifty', '2024-05-01', to), { now: 1, rev, step: 1, shared: true });
const enter = async (r: ReturnType<typeof rig>, who: any) => (await r.lib.enter(who) as any).pass as string;
const put = async (r: ReturnType<typeof rig>, pass: string, m: { set: PastSet; parts: Map<string, Uint8Array> }) => { const a = await r.lib.serve(pass, { op: 'begin', set: m.set }) as any; for (const p of a.need) expect(await r.lib.take(pass, 'nifty', p.r, p.k, m.parts.get(p.k)!)).toEqual({ ok: true }); return { need: a.need.length, done: await r.lib.serve(pass, { op: 'done', id: 'nifty', rev: m.set.rev }) as any }; };

describe('who gets in', () => {
  it('whoever has a ticket, for twelve hours', async () => {
    const r = rig(); expect(await r.lib.enter(null)).toMatchObject({ ok: false, code: 'ticket' }); const a = await r.lib.enter({ uid: 'p1' }) as any; expect(a).toMatchObject({ ok: true, master: false }); expect(await r.lib.serve(a.pass, { op: 'list' })).toEqual({ ok: true, sets: [] });
    for (const bad of ['', 'x', '0'.repeat(48)]) { expect(await r.lib.serve(bad, { op: 'list' })).toMatchObject({ code: 'pass' }); expect(await r.lib.part(bad, 'nifty', 'rev-1', '2024Q2')).toMatchObject({ code: 'pass' }); expect(await r.lib.take(bad, 'nifty', 'rev-1', '2024Q2', new Uint8Array(3))).toMatchObject({ code: 'pass' }); }
    expect([...r.store.keys(), ...r.store.values()].join(' ')).not.toContain(a.pass); r.S.t += 12 * 3600_000 + 1; expect(await r.lib.serve(a.pass, { op: 'list' })).toMatchObject({ code: 'pass' });
  });
});
describe('what a player may do', () => {
  it('reads what is shared, and changes nothing', async () => {
    const r = rig(), boss = await enter(r, { uid: 'admin', admin: true }), p = await enter(r, { uid: 'p1', admin: false }), m = await made(); for (const op of ['begin', 'done', 'share', 'drop', 'nonsense']) expect(await r.lib.serve(p, { op, set: m.set, id: 'nifty', on: true })).toMatchObject({ code: 'master' }); expect(await r.lib.take(p, 'nifty', 'rev-1', '2024Q2', m.parts.get('2024Q2')!)).toMatchObject({ code: 'master' }); expect(r.shelves.size).toBe(0);
    await put(r, boss, m); const l = await r.lib.serve(p, { op: 'list' }) as any; expect(l.sets).toEqual([m.set]); expect(await r.lib.part(p, 'nifty', 'rev-1', '2024Q2')).toEqual(m.parts.get('2024Q2'));
    expect(await r.lib.part(p, 'nifty', 'rev-1', '2019Q2')).toMatchObject({ code: 'part' }); expect(await r.lib.part(p, 'nas100', 'rev-1', '2024Q2')).toMatchObject({ code: 'part' }); expect(await r.lib.part(p, '../nifty', 'rev-1', '2024Q2')).toMatchObject({ code: 'part' });
    // no longer shared: gone for him at once, not for the Master
    await r.lib.serve(boss, { op: 'share', id: 'nifty', on: false }); expect(await r.lib.serve(p, { op: 'list' })).toEqual({ ok: true, sets: [] }); expect(await r.lib.part(p, 'nifty', 'rev-1', '2024Q2')).toMatchObject({ code: 'part' }); expect((await r.lib.serve(boss, { op: 'list' }) as any).sets).toHaveLength(1); expect(await r.lib.part(boss, 'nifty', 'rev-1', '2024Q2')).toBeInstanceOf(Uint8Array);
    await r.lib.serve(boss, { op: 'share', id: 'nifty', on: true }); expect((await r.lib.serve(p, { op: 'list' }) as any).sets[0].shared).toBe(true);
  });
});
describe('the Master puts a set there', () => {
  it('it counts when every part has arrived; until then the one before it stays', async () => {
    const r = rig(), boss = await enter(r, { uid: 'admin', admin: true }), a = await made(); expect((await put(r, boss, a)).need).toBe(3);
    const b = await made('rev-2', '2024-11-20'), first = await r.lib.serve(boss, { op: 'begin', set: b.set }) as any; expect(first.need).toHaveLength(4); await r.lib.take(boss, 'nifty', 'rev-2', '2024Q2', b.parts.get('2024Q2')!); expect(await r.lib.serve(boss, { op: 'done', id: 'nifty', rev: 'rev-2' })).toMatchObject({ code: 'part' });
    expect((await r.lib.serve(boss, { op: 'list' }) as any).sets[0].rev).toBe('rev-1'); expect(await r.lib.part(boss, 'nifty', 'rev-1', '2024Q2')).toBeInstanceOf(Uint8Array);
    // the line broke; it goes on with what is missing, and the old parts leave
    const again = await r.lib.serve(boss, { op: 'begin', set: b.set }) as any; expect(again.need.map((p: any) => p.k)).toEqual(['2024Q3', '2024Q4', 'days-nifty']); await put(r, boss, b); expect((await r.lib.serve(boss, { op: 'list' }) as any).sets.map((s: any) => s.rev)).toEqual(['rev-2']); expect([...r.shelves.keys()].every(k => k.includes('/rev-2/'))).toBe(true); expect(r.shelves.size).toBe(4);
    await r.lib.serve(boss, { op: 'drop', id: 'nifty' }); expect(r.shelves.size).toBe(0); expect([...r.store.keys()].filter(k => !k.startsWith('pass/'))).toEqual([]);
  });
  it('only what was announced is taken, in its size', async () => {
    const r = rig(), boss = await enter(r, { uid: 'admin', admin: true }), m = await made(), b = m.parts.get('2024Q2')!; expect(await r.lib.take(boss, 'nifty', 'rev-1', '2024Q2', b)).toMatchObject({ code: 'part' }); await r.lib.serve(boss, { op: 'begin', set: m.set });
    expect(await r.lib.take(boss, 'nifty', 'rev-1', '2024Q2', b.slice(1))).toMatchObject({ code: 'part' }); expect(await r.lib.take(boss, 'nifty', 'rev-1', '2020Q1', b)).toMatchObject({ code: 'part' }); expect(await r.lib.take(boss, 'nifty', 'rev-9', '2024Q2', b)).toMatchObject({ code: 'part' }); expect(await r.lib.take(boss, 'nifty', 'x', '../../a', b)).toMatchObject({ code: 'part' });
    expect(await r.lib.serve(boss, { op: 'begin', set: { ...m.set, id: 'gold' } })).toMatchObject({ code: 'set' }); expect(await r.lib.serve(boss, { op: 'begin', set: { ...m.set, parts: m.set.parts.map(p => ({ ...p, b: 3_000_000 })) } })).toMatchObject({ code: 'size' }); expect(await r.lib.serve(boss, { op: 'begin', set: { ...m.set, parts: Array.from({ length: 399 }, (_, i) => ({ ...m.set.parts[0], k: `${1900 + (i >> 2)}Q${i % 4 + 1}`, b: 1_900_000 })) } })).toMatchObject({ code: 'full' });
    expect(await r.lib.serve(boss, { op: 'done', id: 'nifty', rev: 'rev-9' })).toMatchObject({ code: 'set' });
  });
});
