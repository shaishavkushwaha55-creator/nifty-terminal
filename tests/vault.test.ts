// The broker's part of the live server (0.57.0): who gets in, how keys are kept, the login, and that nothing there can send an order.
import { createHash, randomBytes, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SERVERS, nextHour, type Call, type Keys, type Session } from '../src/live/brokers';
import { LOCK, Vault, wordsOf, type Ground, type Shown } from '../src/live/vault';

/* eslint-disable @typescript-eslint/no-explicit-any */
const E = new TextEncoder(), sha = (t: string) => createHash('sha256').update(t).digest('hex'), newLock = () => randomBytes(32).toString('base64url'), T0 = Date.UTC(2026, 11, 28, 3, 40);      // Monday, 09:10 in India
const OWNER = { uid: 'admin', name: 'Owner', lid: 'SHAI0412', admin: true }, KEYS = { key: 'abcd1234efgh5678', secret: 'zyxwvuts9876543210qponmlkjihgfed' };
function rig() {
  const store = new Map<string, string>(), calls: Call[] = [], S = { t: T0, reply: (_c: Call): { status: number; text: string } => ({ status: 200, text: '{}' }), up: true };
  const aes = (k: string, use: 'encrypt' | 'decrypt') => webcrypto.subtle.importKey('raw', Buffer.from(k, 'base64url'), 'AES-GCM', false, [use]);
  const g: Ground = {
    now: () => S.t, hex: n => randomBytes(Math.ceil(n / 2)).toString('hex').slice(0, n), sha: async t => sha(t),
    store: { get: k => store.get(k) ?? null, put: (k, v) => void store.set(k, v), del: k => void store.delete(k), keys: p => [...store.keys()].filter(k => k.startsWith(p)).sort() },
    seal: async (k, name, text) => { const iv = randomBytes(12), c = Buffer.from(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: E.encode(name) }, await aes(k, 'encrypt'), E.encode(text))); return Buffer.concat([iv, c]).toString('base64url'); },
    unseal: async (k, name, box) => { try { const b = Buffer.from(box, 'base64url'); return new TextDecoder().decode(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: E.encode(name) }, await aes(k, 'decrypt'), b.subarray(12))); } catch { return null; } },
    call: async c => { calls.push(c); if (!S.up) throw new Error('no answer'); return S.reply(c); }
  };
  return { S, store, calls, g, v: new Vault(g) };
}
const inside = async (r: ReturnType<typeof rig>) => { const a = await r.v.enter(OWNER) as any; expect(a.ok).toBe(true); return a.pass as string; };
const one = (a: any, b = 'zerodha'): Shown => { expect(a.ok).toBe(true); return (a.brokers as Shown[]).find(x => x.id === b)!; };
const jwt = (o: unknown) => ['{"typ":"JWT"}', JSON.stringify(o)].map(x => Buffer.from(x).toString('base64url')).join('.') + '.' + 'c2lnbmF0dXJl';

describe('who gets in', () => {
  it('only the owner, with a pass for twelve hours', async () => {
    const r = rig(), k = newLock(); expect(k).toMatch(LOCK);
    expect(await r.v.enter(null)).toMatchObject({ ok: false, code: 'ticket' }); expect(await r.v.enter({ uid: 'p1', admin: false })).toMatchObject({ ok: false, code: 'owner' }); expect(await r.v.enter({ uid: 'p1' })).toMatchObject({ ok: false, code: 'owner' });
    const pass = await inside(r); expect(one(await r.v.serve(pass, k, { op: 'look' }))).toEqual({ id: 'zerodha' });
    for (const bad of ['', 'x', '0'.repeat(48), pass.slice(1) + '0']) expect(await r.v.serve(bad, k, { op: 'look' })).toMatchObject({ ok: false, code: 'pass' });
    expect([...r.store.keys(), ...r.store.values()].join(' ')).not.toContain(pass);      // only its fingerprint is kept
    r.S.t += 12 * 3600_000 - 1; expect((await r.v.serve(pass, k, { op: 'look' })).ok).toBe(true); r.S.t += 2; expect(await r.v.serve(pass, k, { op: 'look' })).toMatchObject({ ok: false, code: 'pass' });
  });
  it('asks for the key from Google Drive', async () => { const r = rig(), pass = await inside(r); for (const k of ['', 'short', 'ä'.repeat(43)]) expect(await r.v.serve(pass, k, { op: 'look' })).toMatchObject({ ok: false, code: 'key' }); });
});

describe('keys', () => {
  it('are locked: nothing of them can be read from what lies on the server', async () => {
    const r = rig(), k = newLock(), pass = await inside(r); expect(await r.v.serve(pass, k, { op: 'keys', b: 'zerodha', f: { key: KEYS.key, secret: 'too short' } })).toMatchObject({ ok: false, code: 'field', msg: 'secret' });
    expect(await r.v.serve(pass, k, { op: 'keys', b: 'nobody', f: KEYS })).toMatchObject({ ok: false, code: 'broker' }); expect(await r.v.serve(pass, k, { op: 'keys', b: 'constructor', f: KEYS })).toMatchObject({ ok: false, code: 'broker' });
    expect(one(await r.v.serve(pass, k, { op: 'keys', b: 'zerodha', f: { key: ` ${KEYS.key} `, secret: KEYS.secret } }))).toEqual({ id: 'zerodha', at: T0, hint: 'abcd' });
    const all = [...r.store.entries()].flat().join(' '); expect(all).not.toContain(KEYS.secret); expect(all).not.toContain(KEYS.key); expect(all).not.toContain(k);
  });
  it('open with the right key only, and can be typed in again', async () => {
    const r = rig(), k = newLock(), k2 = newLock(), pass = await inside(r); await r.v.serve(pass, k, { op: 'keys', b: 'zerodha', f: KEYS });
    expect(one(await r.v.serve(pass, k2, { op: 'look' }))).toEqual({ id: 'zerodha', at: T0, hint: 'abcd', locked: true }); expect(await r.v.serve(pass, k2, { op: 'login', b: 'zerodha' })).toMatchObject({ ok: false, code: 'locked' });
    expect(one(await r.v.serve(pass, k2, { op: 'keys', b: 'zerodha', f: KEYS })).locked).toBeUndefined(); expect(one(await r.v.serve(pass, k, { op: 'look' })).locked).toBe(true);
    expect(one(await r.v.serve(pass, k, { op: 'forget', b: 'zerodha' }))).toEqual({ id: 'zerodha' }); expect([...r.store.keys()].filter(x => !x.startsWith('pass/'))).toEqual([]);
  });
  it('a box cannot stand in the place of another', async () => {
    const r = rig(), k = newLock(), pass = await inside(r); await r.v.serve(pass, k, { op: 'keys', b: 'zerodha', f: KEYS }); r.store.set('sess/zerodha', JSON.stringify({ ...JSON.parse(r.store.get('keys/zerodha')!), x: T0 + 1e7 })); expect(await r.v.give(pass, k, 'zerodha')).toMatchObject({ ok: false, code: 'login' });
  });
});

describe('the login at Zerodha', () => {
  const login = async (r: ReturnType<typeof rig>, k: string, pass: string) => { await r.v.serve(pass, k, { op: 'keys', b: 'zerodha', f: KEYS }); const a = await r.v.serve(pass, k, { op: 'login', b: 'zerodha', site: 'https://site.example/app/' }) as any, u = new URL(a.url); return { u, state: new URLSearchParams(u.searchParams.get('redirect_params')!).get('state')! }; };
  const good = { status: 200, text: JSON.stringify({ status: 'success', data: { user_id: 'AB1234', user_name: 'Shaishav K', access_token: 'tokentokentokentoken' } }) };
  it('goes over its own page and ends at six in the morning', async () => {
    const r = rig(), k = newLock(), pass = await inside(r), { u, state } = await login(r, k, pass); expect(u.origin + u.pathname).toBe('https://kite.zerodha.com/connect/login'); expect(u.searchParams.get('api_key')).toBe(KEYS.key); expect(u.href).not.toContain(KEYS.secret);
    expect(await r.v.serve(pass, k, { op: 'finish', b: 'zerodha' })).toEqual({ ok: true, waiting: true });
    expect(await r.v.back('zerodha', { state, request_token: 'reqtoken123456', action: 'login', status: 'success' })).toEqual({ ok: true, site: 'https://site.example/app/' }); expect(one(await r.v.serve(pass, k, { op: 'look' })).back).toBe(true);
    r.S.reply = () => good; const got = one(await r.v.serve(pass, k, { op: 'finish', b: 'zerodha' })); expect(got).toMatchObject({ user: 'AB1234', name: 'Shaishav K', until: Date.UTC(2026, 11, 29, 0, 30) }); expect(got.back).toBeUndefined();
    const c = r.calls[0], f = new URLSearchParams(c.body); expect(c.url).toBe('https://api.kite.trade/session/token'); expect(f.get('checksum')).toBe(sha(KEYS.key + 'reqtoken123456' + KEYS.secret)); expect(c.body).not.toContain(KEYS.secret);
    expect([...r.store.values()].join(' ')).not.toContain('tokentokentokentoken'); expect(await r.v.give(pass, k, 'zerodha')).toMatchObject({ ok: true, k: KEYS, s: { t: 'tokentokentokentoken' } });
    expect(await r.v.give('0'.repeat(48), k, 'zerodha')).toMatchObject({ ok: false, code: 'pass' }); expect(await r.v.give(pass, newLock(), 'zerodha')).toMatchObject({ ok: false, code: 'login' });
    r.S.t = Date.UTC(2026, 11, 29, 0, 30); const p2 = await inside(r); expect(await r.v.give(p2, k, 'zerodha')).toMatchObject({ ok: false, code: 'login' }); expect(one(await r.v.serve(p2, k, { op: 'look' }))).toEqual({ id: 'zerodha', at: T0, hint: 'abcd' });
  });
  it('takes nobody back who does not bring its own word, or brings it twice or too late', async () => {
    const r = rig(), k = newLock(), pass = await inside(r), { state } = await login(r, k, pass), q = { request_token: 'reqtoken123456' };
    expect((await r.v.back('zerodha', { ...q, state: 'f'.repeat(32) })).ok).toBe(false); expect((await r.v.back('zerodha', q)).ok).toBe(false); expect((await r.v.back('nobody', { ...q, state })).ok).toBe(false);      // the last one used the word up
    expect((await r.v.back('zerodha', { ...q, state })).ok).toBe(false); const b = await r.v.serve(pass, k, { op: 'login', b: 'zerodha' }) as any, s2 = new URLSearchParams(new URL(b.url).searchParams.get('redirect_params')!).get('state')!;
    r.S.t += 15 * 60_000 + 1; expect((await r.v.back('zerodha', { ...q, state: s2 })).ok).toBe(false); expect(await r.v.serve(pass, k, { op: 'finish', b: 'zerodha' })).toEqual({ ok: true, waiting: true }); expect(r.calls.length).toBe(0);
  });
  it('says what the broker says when it refuses, and what to do when it is away', async () => {
    const r = rig(), k = newLock(), pass = await inside(r), a = await login(r, k, pass); await r.v.back('zerodha', { state: a.state, request_token: 'reqtoken123456' }); r.S.reply = () => ({ status: 403, text: '{"status":"error","message":"Invalid `checksum`.","error_type":"TokenException"}' });
    expect(await r.v.serve(pass, k, { op: 'finish', b: 'zerodha' })).toEqual({ ok: false, code: 'refused', msg: 'The API secret does not belong to this API key. Copy it once more from your app at Zerodha.' }); expect(await r.v.serve(pass, k, { op: 'finish', b: 'zerodha' })).toEqual({ ok: true, waiting: true });
    const b = await login(r, k, pass); await r.v.back('zerodha', { state: b.state, request_token: 'reqtoken654321' }); r.S.up = false; expect(await r.v.serve(pass, k, { op: 'finish', b: 'zerodha' })).toMatchObject({ ok: false, code: 'offline' });
    r.S.up = true; r.S.reply = () => ({ status: 403, text: '{"status":"error","message":"Token is invalid or has expired.","error_type":"TokenException"}' }); const c = await login(r, k, pass); await r.v.back('zerodha', { state: c.state, request_token: 'reqtoken777777' }); expect(await r.v.serve(pass, k, { op: 'finish', b: 'zerodha' })).toEqual({ ok: false, code: 'refused', msg: 'Token is invalid or has expired.' }); expect(wordsOf('<html>')).toBe('');
  });
  it('a stream has a door that opens once, for half a minute; logging out closes everything, there too', async () => {
    const r = rig(), k = newLock(), pass = await inside(r), a = await login(r, k, pass); await r.v.back('zerodha', { state: a.state, request_token: 'reqtoken123456' }); expect(await r.v.serve(pass, k, { op: 'wire', b: 'zerodha' })).toMatchObject({ ok: false, code: 'login' }); r.S.reply = () => good; await r.v.serve(pass, k, { op: 'finish', b: 'zerodha' });
    const w = async () => (await r.v.serve(pass, k, { op: 'wire', b: 'zerodha' }) as any).code as string, c1 = await w(); expect(r.v.take(c1)).toMatchObject({ b: 'zerodha', s: { t: 'tokentokentokentoken' } }); expect(r.v.take(c1)).toBeNull(); expect(r.v.take('x')).toBeNull();
    const c2 = await w(); r.S.t += 30_001; expect(r.v.take(c2)).toBeNull(); const c3 = await w(), n = r.calls.length; expect(one(await r.v.serve(pass, k, { op: 'logout', b: 'zerodha' })).until).toBeUndefined(); expect(r.calls[n].method).toBe('DELETE'); expect(r.v.take(c3)).toBeNull();
    expect(one(await r.v.serve(pass, k, { op: 'look' })).at).toBeDefined();      // the keys stay for the next day
  });
  it('knows no word that would hand out a session', async () => { const r = rig(), k = newLock(), pass = await inside(r), a = await login(r, k, pass); await r.v.back('zerodha', { state: a.state, request_token: 'reqtoken123456' }); r.S.reply = () => good; await r.v.serve(pass, k, { op: 'finish', b: 'zerodha' });
    for (const op of ['session', 'give', 'take', 'open', 'keys?', '', '__proto__']) { const x = await r.v.serve(pass, k, { op, b: 'zerodha' }); expect(JSON.stringify(x)).not.toMatch(/tokentoken|zyxwvuts/); expect(x.ok).toBe(false); } });
});

describe('Upstox', () => {
  it('needs no login: its token reads for a year', async () => {
    const r = rig(), k = newLock(), pass = await inside(r), exp = Date.UTC(2027, 11, 20) / 1000, t = jwt({ sub: '7PB3XX', exp }); expect(await r.v.serve(pass, k, { op: 'keys', b: 'upstox', f: { token: 'abc' } })).toMatchObject({ ok: false, code: 'field', msg: 'token' });
    expect(await r.v.serve(pass, k, { op: 'keys', b: 'upstox', f: { token: jwt({ sub: 'x', exp: T0 / 1000 - 5 }) } })).toMatchObject({ ok: false, code: 'ended' }); expect(one(await r.v.serve(pass, k, { op: 'keys', b: 'upstox', f: { token: t } }), 'upstox')).toEqual({ id: 'upstox', at: T0, until: exp * 1000, user: '7PB3XX' });
    for (const f of ['a'.repeat(36), '0f9a1b2c-3d4e-5f60-7182-93a4b5c6d7e8', 'two words of a token that is long enough to be one']) expect(await r.v.serve(pass, k, { op: 'keys', b: 'upstox', f: { token: f } })).toMatchObject({ ok: false, code: 'field', msg: 'token' }); expect(one(await r.v.serve(pass, k, { op: 'look' }), 'upstox').until).toBe(exp * 1000);
    const plain = 'Zk3'.repeat(20); expect(one(await r.v.serve(pass, k, { op: 'keys', b: 'upstox', f: { token: plain } }), 'upstox')).toEqual({ id: 'upstox', at: T0, until: T0 + 365 * 864e5 }); await r.v.serve(pass, k, { op: 'keys', b: 'upstox', f: { token: t } });      // whatever it looks like: its page does not say
    expect(await r.v.serve(pass, k, { op: 'login', b: 'upstox' })).toMatchObject({ ok: false, code: 'login' }); expect(await r.v.give(pass, k, 'upstox')).toMatchObject({ ok: true, s: { t } }); expect([...r.store.values()].join(' ')).not.toContain(t);
  });
});

describe('does the broker answer at all', () => {
  it('is asked without a key and before there is one; a wall in front of it is not taken for the broker', async () => {
    const r = rig(), k = newLock(), pass = await inside(r); r.S.reply = () => ({ status: 403, text: '{"status":"error","message":"Incorrect `api_key` or `access_token`.","data":null,"error_type":"TokenException"}' }); expect(await r.v.serve(pass, k, { op: 'knock', b: 'zerodha' })).toEqual({ ok: true, here: true, status: 403 });
    expect(r.calls).toHaveLength(1); expect(r.calls[0].method).toBe('GET'); expect(r.calls[0].url).toBe('https://api.kite.trade/user/profile'); expect(JSON.stringify(r.calls[0].headers)).not.toMatch(/authorization/i);
    r.S.reply = () => ({ status: 401, text: '{"status":"error","errors":[{"errorCode":"UDAPI100050"}]}' }); expect(await r.v.serve(pass, k, { op: 'knock', b: 'upstox' })).toMatchObject({ here: true, status: 401 }); r.S.reply = () => ({ status: 403, text: '<html>Attention Required! | Cloudflare</html>' }); expect(await r.v.serve(pass, k, { op: 'knock', b: 'zerodha' })).toMatchObject({ here: false, status: 403 });
    r.S.up = false; expect(await r.v.serve(pass, k, { op: 'knock', b: 'zerodha' })).toEqual({ ok: true, here: false, status: 0 }); expect(await r.v.serve('0'.repeat(48), k, { op: 'knock', b: 'zerodha' })).toMatchObject({ ok: false, code: 'pass' });
  });
});

describe('what may be asked', () => {
  const s: Session = { t: 'TOKEN', x: 9e15, u: '', n: '' }, k: Keys = { ...KEYS, token: 'a.b.c' }, D = '2026-12-24 09:15:00';
  const good: Record<string, [string, Record<string, unknown>][]> = {
    zerodha: [['list', { x: 'NFO' }], ['candles', { k: '256265', i: 'minute', from: D, to: D }], ['quotes', { k: ['NSE:NIFTY 50', 'NFO:NIFTY26DEC24500CE', '256265'] }], ['trades', {}], ['orders', {}], ['positions', {}], ['funds', {}], ['me', {}]],
    upstox: [['contracts', { k: 'NSE_INDEX|Nifty 50' }], ['find', { q: 'NIFTY', type: 'FUT' }], ['candles', { k: 'NSE_INDEX|Nifty 50', i: 'minutes', from: '2026-12-01', to: '2026-12-24' }], ['today', { k: 'NSE_FO|37590' }], ['quotes', { k: ['NSE_INDEX|Nifty 50', 'NSE_FO|37590'] }]]
  };
  const host: Record<string, RegExp> = { zerodha: /^https:\/\/(api|ws)\.kite\.trade\//, upstox: /^https:\/\/api\.upstox\.com\// };
  it('every question reads, and goes to the broker alone', () => {
    for (const b in SERVERS) { for (const [w, q] of good[b]) { const c = SERVERS[b].ask(k, s, w, q)!; expect(c, `${b} ${w}`).not.toBeNull(); expect(c.method).toBe('GET'); expect(c.body).toBeUndefined(); expect(c.url).toMatch(host[b]); expect(c.url).not.toContain('TOKEN'); expect(c.url).not.toContain('|'); expect(c.headers.Authorization).toContain('TOKEN'); } expect(SERVERS[b].stream(k, s).url).toMatch(host[b]); expect(SERVERS[b].stream(k, s).method).toBe('GET'); }
  });
  it('wrong words get no address', () => {
    const Z = SERVERS.zerodha, U = SERVERS.upstox;
    for (const [w, q] of [['list', { x: 'NSE/../../orders' }], ['list', {}], ['candles', { k: '1/../..', i: 'minute', from: D, to: D }], ['candles', { k: '256265', i: 'second', from: D, to: D }], ['candles', { k: '256265', i: 'minute', from: D + '&x=1', to: D }], ['candles', { k: 256265, i: 'minute', from: D, to: D }], ['quotes', { k: [] }], ['quotes', { k: Array(251).fill('NSE:X') }], ['quotes', { k: ['NSE:X&y=1'] }], ['quotes', { k: 'NSE:X' }], ['order', {}], ['constructor', {}]] as [string, any][]) expect(Z.ask(k, s, w, q), w + JSON.stringify(q)).toBeNull();
    for (const [w, q] of [['contracts', { k: 'NSE_INDEX/Nifty' }], ['find', { q: 'NIFTY', type: 'EQ' }], ['find', { q: 'a&b=c', type: 'CE' }], ['candles', { k: 'NSE_INDEX|Nifty 50', i: 'minutes', from: '2026-12-1', to: '2026-12-24' }], ['today', { k: '../../x' }], ['order', {}]] as [string, any][]) expect(U.ask(k, s, w, q), w + JSON.stringify(q)).toBeNull();
    expect(U.found!({ data: { authorized_redirect_uri: 'wss://evil.example/x' } })).toBeNull(); expect(U.found!({ data: { authorized_redirect_uri: 'wss://wsfeeder-api.upstox.com/market-data-feeder/v3/x?code=1' } })).toMatch(/^wss:/); expect(U.found!(null)).toBeNull();
  });
  it('there is no way to send an order in the server that goes online', () => {
    for (const f of ['src/live/brokers.ts', 'cloud/worker.js']) { const t = readFileSync(new URL('../' + f, import.meta.url), 'utf8'); for (const bad of ['/orders/regular', '/orders/amo', '/orders/co', '/order/place', '/order/modify', '/order/cancel', '/gtt/triggers', "'PUT'", '"PUT"']) expect(t.includes(bad), `${f}: ${bad}`).toBe(false); }
  });
  it('the next six o’clock in India', () => { expect(nextHour(Date.UTC(2026, 11, 28, 0, 29, 59), 6)).toBe(Date.UTC(2026, 11, 28, 0, 30)); expect(nextHour(Date.UTC(2026, 11, 28, 0, 30), 6)).toBe(Date.UTC(2026, 11, 29, 0, 30)); expect(nextHour(Date.UTC(2026, 11, 28, 20, 0), 6)).toBe(Date.UTC(2026, 11, 29, 0, 30)); });
});
