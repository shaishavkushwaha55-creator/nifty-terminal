// The files of the brokers (0.57.0): what Zerodha and Upstox send, in MAARG's words. The messages here are built from their documents; e2e/fakebroker holds them against Zerodha's own client library.
import { describe, expect, it } from 'vitest';
import { BrokerLink, Pace, type Pipe, type Socket } from '../src/core/broker/BrokerLink';
import { keepLine } from '../src/core/broker/line';
import { NIFTY50, addDays, dateIn, istTime, pieces, startOf, type Contract, type Live } from '../src/core/broker/types';
import { readFeed, upstox, upstoxData } from '../src/core/broker/upstox';
import { kiteData, readList, readPackets, zerodha } from '../src/core/broker/zerodha';

/* eslint-disable @typescript-eslint/no-explicit-any */
const ok = (data: unknown) => ({ status: 200, text: JSON.stringify({ status: 'success', data }) }), AT = Date.UTC(2026, 11, 28, 5, 0, 30);      // 10:30:30 in India
/** A question to a broker, answered from here. */
const pipe = (f: (w: string, q: any) => { status: number; text: string }): Pipe & { asked: [string, any][] } => { const asked: [string, any][] = []; return { asked, now: () => AT, ask: async (w, q = {}) => { asked.push([w, q]); return f(w, q); }, dial: () => Promise.reject(new Error('no line')) }; };

describe('dates in India', () => {
  it('a day begins at midnight there', () => { expect(istTime('2026-12-24T09:15:00+0530')).toBe(Date.UTC(2026, 11, 24, 3, 45)); expect(istTime('2026-12-24 15:29:59')).toBe(Date.UTC(2026, 11, 24, 9, 59, 59)); expect(dateIn(Date.UTC(2026, 11, 24, 18, 29))).toBe('2026-12-24'); expect(dateIn(Date.UTC(2026, 11, 24, 18, 30))).toBe('2026-12-25'); expect(startOf('2026-12-24')).toBe(Date.UTC(2026, 11, 23, 18, 30)); });
  it('a long time is asked for in pieces that meet and do not overlap', () => {
    const P = pieces('2026-01-01', '2026-12-24', 59); expect(P[0][1]).toBe('2026-12-24'); expect(P[P.length - 1][0]).toBe('2026-01-01'); for (let i = 1; i < P.length; i++) expect(addDays(P[i][1], 1)).toBe(P[i - 1][0]); for (const [a, b] of P) expect((Date.parse(b) - Date.parse(a)) / 864e5).toBeLessThan(59); expect(pieces('2026-12-24', '2026-12-24', 59)).toEqual([['2026-12-24', '2026-12-24']]);
  });
});

describe('Zerodha', () => {
  const CSV = ['instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange', '15150594,59182,NIFTY26DECFUT,"NIFTY",0,2026-12-29,0,0.1,65,FUT,NFO-FUT,NFO', '12000001,46875,NIFTY26DEC24500CE,"NIFTY",0,2026-12-29,24500,0.05,65,CE,NFO-OPT,NFO', '12000002,46876,NIFTY26DEC24500PE,NIFTY,0,2026-12-29,24500,0.05,65,PE,NFO-OPT,NFO', '12000003,46877,BANKNIFTY26DEC52000CE,"BANKNIFTY",0,2026-12-29,52000,0.05,30,CE,NFO-OPT,NFO', '12000004,46878,NIFTYNXT5026DECFUT,"NIFTYNXT50",0,2026-12-29,0,0.05,25,FUT,NFO-FUT,NFO', ''].join('\r\n');
  it('finds the futures and options of one index in the list of the day', () => { expect(readList(CSV, 'NIFTY')).toEqual([{ id: '15150594', name: 'NIFTY26DECFUT', kind: 'FUT', exp: '2026-12-29', K: 0, lot: 65 }, { id: '12000001', name: 'NIFTY26DEC24500CE', kind: 'CE', exp: '2026-12-29', K: 24500, lot: 65 }, { id: '12000002', name: 'NIFTY26DEC24500PE', kind: 'PE', exp: '2026-12-29', K: 24500, lot: 65 }]); expect(readList('<html>', 'NIFTY')).toEqual([]); });
  it('reads the list also when the column with the name is empty, as in Zerodha’s own example', () => { const L = readList(CSV.replace(/,"?(NIFTY|BANKNIFTY|NIFTYNXT50)"?,/g, ',,'), 'NIFTY'); expect(L.map(c => c.name)).toEqual(['NIFTY26DECFUT', 'NIFTY26DEC24500CE', 'NIFTY26DEC24500PE']); });
  it('reads the stream: index, future and heartbeat', () => {
    const b = new ArrayBuffer(2 + 2 + 32 + 2 + 184 + 2 + 8), v = new DataView(b); let p = 0; const s = (x: number) => { v.setInt16(p, x); p += 2; }, i = (x: number) => { v.setInt32(p, x); p += 4; };
    s(3); s(32); for (const x of [256265, 2_412_035, 2_418_000, 2_401_005, 2_405_000, 2_400_000, 12_035, AT / 1000]) i(x);
    s(184); for (const x of [15150594, 2_419_010, 65, 2_415_055, 4_200_000, 900_000, 850_000, 2_410_000, 2_425_000, 2_409_000, 2_407_500, AT / 1000 - 1, 13_000_000, 13_100_000, 12_900_000, AT / 1000]) i(x);
    for (let k = 0; k < 10; k++) { i(65 * (k + 1)); i(k < 5 ? 2_419_000 - k * 10 : 2_419_050 + (k - 5) * 10); s(k + 1); s(0); } s(8); i(12000001); i(12_345);
    expect(p).toBe(b.byteLength); const [x, f, o] = readPackets(b); expect(x).toEqual({ id: '256265', px: 24120.35, h: 24180, l: 24010.05, o: 24050, prev: 24000, at: AT }); expect(o).toEqual({ id: '12000001', px: 123.45 });
    expect(f).toMatchObject({ id: '15150594', px: 24190.1, v: 4_200_000, o: 24100, h: 24250, l: 24090, prev: 24075, oi: 13_000_000, at: AT, bid: 24190, bidQ: 65, ask: 24190.5, askQ: 390 }); expect(f.b!.length).toBe(5); expect(f.a![4]).toEqual([24190.9, 650]);
    expect(readPackets(new ArrayBuffer(1))).toEqual([]); expect(readPackets(b.slice(0, 40))).toHaveLength(1);
  });
  it('asks for history in pieces of 59 days, oldest first', async () => {
    const p = pipe((_w, q) => ok({ candles: [[q.from.replace(' ', 'T').replace('00:00:00', '09:15:00') + '+0530', 1, 2, 0.5, 1.5, 10, 3]] })), l = await zerodha(p).candles({ id: '256265', name: 'NIFTY 50', kind: 'IDX', exp: null, K: 0, lot: 1 }, 'minute', '2026-10-01', '2026-12-28');
    expect(p.asked.map(x => [x[1].from, x[1].to])).toEqual([['2026-10-31 00:00:00', '2026-12-28 23:59:59'], ['2026-10-01 00:00:00', '2026-10-30 23:59:59']]); expect(l.map(c => dateIn(c.t))).toEqual(['2026-10-01', '2026-10-31']); expect(l[0]).toEqual({ t: istTime('2026-10-01 09:15:00'), o: 1, h: 2, l: 0.5, c: 1.5, v: 10 });
  });
  it('knows the index by its name, and the money, trades and positions of its owner', async () => {
    const Q = { instrument_token: 256265, timestamp: '2026-12-28 10:30:30', last_price: 24120.35, volume: 0, oi: 0, ohlc: { open: 24050, high: 24180, low: 24010, close: 24000 }, depth: { buy: [], sell: [] } };
    const p = pipe(w => (w === 'quotes' ? ok({ 'NSE:NIFTY 50': Q }) : w === 'list' ? { status: 200, text: CSV } : w === 'trades' ? ok([{ trade_id: '10', order_id: '20', exchange: 'NFO', tradingsymbol: 'NIFTY26DEC24500CE', average_price: 120.5, quantity: 65, transaction_type: 'BUY', fill_timestamp: '2026-12-28 09:31:02', order_timestamp: '09:31:02', product: 'NRML' }]) : w === 'positions' ? ok({ net: [{ tradingsymbol: 'NIFTY26DEC24500CE', exchange: 'NFO', product: 'NRML', quantity: 65, average_price: 120.5, last_price: 131, pnl: 682.5 }], day: [] }) : ok({ equity: { net: 84321.5 } })));
    const z = zerodha(p); expect((await z.contracts(NIFTY50)).map(c => c.id)).toEqual(['256265', '15150594', '12000001', '12000002']); expect(await z.own!.fills()).toEqual([{ id: '10', order: '20', name: 'NIFTY26DEC24500CE', ex: 'NFO', side: 1, qty: 65, px: 120.5, at: istTime('2026-12-28 09:31:02'), product: 'NRML' }]); expect((await z.own!.positions())[0]).toMatchObject({ qty: 65, avg: 120.5, pnl: 682.5 }); expect(await z.own!.free()).toBe(84321.5);
  });
  it('says what is wrong in words', () => {
    const no = (status: number, o: unknown) => { try { kiteData({ status, text: typeof o === 'string' ? o : JSON.stringify(o) }); return null; } catch (e) { return [(e as any).code, (e as Error).message]; } };
    expect(no(403, { status: 'error', error_type: 'TokenException', message: 'Incorrect `api_key` or `access_token`.' })![0]).toBe('login'); expect(no(403, { status: 'error', error_type: 'PermissionException', message: 'Insufficient permission for that call.' })![0]).toBe('plan'); expect(no(403, { status: 'error', error_type: 'GeneralException', message: 'Insufficient permission for that call.' })![0]).toBe('plan'); expect(no(429, { status: 'error', error_type: 'NetworkException', message: 'Too many requests' })![0]).toBe('busy'); expect(no(403, '<html>Attention Required! | Cloudflare</html>')![0]).toBe('blocked'); expect(no(400, { status: 'error', error_type: 'InputException', message: 'invalid token' })).toEqual(['broker', 'Zerodha says: invalid token']);
  });
});

describe('Upstox', () => {
  /** The smallest writer of protocol buffers that these tests need. */
  const int = (x: number) => { const o: number[] = []; do { const c = x % 128; x = Math.floor(x / 128); o.push(x ? c + 128 : c); } while (x); return o; }, f64 = (n: number, x: number) => [...int(n * 8 + 1), ...new Uint8Array(new Float64Array([x]).buffer)], i64 = (n: number, x: number) => [...int(n * 8), ...int(x)], msg = (n: number, b: number[]) => [...int(n * 8 + 2), ...int(b.length), ...b], str = (n: number, t: string) => msg(n, [...new TextEncoder().encode(t)]);
  const ltpc = (px: number, at: number, cp: number) => [...f64(1, px), ...i64(2, at), ...i64(3, 65), ...f64(4, cp)], ohlc = (k: string, o: number, h: number, l: number) => [...str(1, k), ...f64(2, o), ...f64(3, h), ...f64(4, l), ...f64(5, l), ...i64(6, 77), ...i64(7, AT)], feed = (id: string, full: number[]) => msg(2, [...str(1, id), ...msg(2, [...msg(2, full), ...i64(4, 1)])]);
  it('reads its stream: index and option', () => {
    const idx = feed('NSE_INDEX|Nifty 50', msg(2, [...msg(1, ltpc(24120.35, AT, 24000)), ...msg(2, [...msg(1, ohlc('1d', 24050, 24180, 24010.05)), ...msg(1, ohlc('I1', 1, 2, 0.5))])]));
    const opt = feed('NSE_FO|46875', msg(1, [...msg(1, ltpc(123.45, AT - 1000, 110)), ...msg(2, [...msg(1, [...i64(1, 650), ...f64(2, 123.4), ...i64(3, 325), ...f64(4, 123.5)]), ...msg(1, [...i64(1, 130), ...f64(2, 123.3)])]), ...msg(4, msg(1, ohlc('1d', 100, 140, 95))), ...i64(6, 5_000_000_000), ...f64(7, 7_000_000), ...f64(8, 0.12)]));
    const [a, b] = readFeed(new Uint8Array([...i64(1, 1), ...idx, ...opt, ...i64(3, AT)]).buffer); expect(a).toEqual({ id: 'NSE_INDEX|Nifty 50', px: 24120.35, at: AT, prev: 24000, o: 24050, h: 24180, l: 24010.05 });
    expect(b).toEqual({ id: 'NSE_FO|46875', px: 123.45, at: AT - 1000, prev: 110, v: 5_000_000_000, oi: 7_000_000, b: [[123.4, 650], [123.3, 130]], a: [[123.5, 325]], bid: 123.4, bidQ: 650, ask: 123.5, askQ: 325, o: 100, h: 140, l: 95 }); expect(readFeed(new Uint8Array([...i64(1, 2), ...msg(4, str(1, 'x'))]).buffer)).toEqual([]);
  });
  it('puts today to the history, which ends yesterday, and turns the order round', async () => {
    const R = (t: string) => [t + '+05:30', 1, 2, 0.5, 1.5, 9, 0], p = pipe((w, q) => (w === 'today' ? ok({ candles: [R('2026-12-28T09:16:00'), R('2026-12-28T09:15:00')] }) : ok({ candles: q.to === '2026-12-28' ? [R('2026-12-24T15:29:00'), R('2026-12-24T15:28:00')] : [] }))), c: Contract = { id: 'NSE_INDEX|Nifty 50', name: 'NIFTY 50', kind: 'IDX', exp: null, K: 0, lot: 1 };
    expect((await upstox(p).candles(c, 'minute', '2026-12-20', '2026-12-28')).map(x => x.t)).toEqual(['2026-12-24 15:28:00', '2026-12-24 15:29:00', '2026-12-28 09:15:00', '2026-12-28 09:16:00'].map(istTime)); expect(p.asked.map(x => x[0])).toEqual(['candles', 'today']);
  });
  it('works without the futures, and says what is wrong', async () => {
    const p = pipe(w => (w === 'contracts' ? ok([{ instrument_key: 'NSE_FO|46875', trading_symbol: 'NIFTY 24500 CE 29 DEC 26', instrument_type: 'CE', expiry: '2026-12-29', strike_price: 24500, lot_size: 65 }]) : { status: 400, text: '{"status":"error","errors":[{"errorCode":"X1","message":"no"}]}' })); expect((await upstox(p).contracts(NIFTY50)).map(c => c.kind)).toEqual(['IDX', 'CE']);
    const no = (status: number, o: unknown) => { try { upstoxData({ status, text: JSON.stringify(o) }); return null; } catch (e) { return (e as any).code; } }; expect(no(401, { status: 'error', errors: [{ errorCode: 'UDAPI100050', message: 'Invalid token used to access API' }] })).toBe('login'); expect(no(429, {})).toBe('busy'); expect(no(400, { status: 'error', errors: [{ errorCode: 'UDAPI1021', message: 'x' }] })).toBe('broker');
  }, 20_000);
});

describe('a line of live prices', () => {
  const C = (id: string): Contract => ({ id, name: id, kind: 'CE', exp: null, K: 0, lot: 1 });
  function rig(dial?: () => Promise<Socket>) {
    const T: { f: () => void; at: number }[] = [], S = { t: 0, sent: [] as string[], socks: [] as Socket[], log: [] as string[], got: [] as Live[], dials: 0, open: true };
    const mk = (): Socket => { const s: Socket = { binaryType: '', readyState: 0, send: d => void S.sent.push(String(d)), close: () => { s.readyState = 3; }, onopen: null, onmessage: null, onclose: null, onerror: null }; S.socks.push(s); return s; };
    const p: Pipe = { now: () => S.t, ask: () => Promise.reject(new Error('x')), dial: async () => { S.dials++; return dial ? dial() : mk(); } };
    const l = keepLine(p, { quiet: 5_000, beats: false, ask: (a, b) => [...(b.length ? ['-' + b.map(c => c.id).join()] : []), ...(a.length ? ['+' + a.map(c => c.id).join()] : [])], read: d => (typeof d === 'string' ? { order: d === 'order' } : { live: readPackets(d) }) }, { live: x => S.got.push(...x), state: (on, why) => void S.log.push(on ? 'on' : 'off' + (why ?? '')), order: () => void S.log.push('order'), open: () => S.open }, { set: (f, ms) => { const x = { f, at: S.t + ms }; T.push(x); return x; }, clear: x => { const i = T.indexOf(x as any); if (i >= 0) T.splice(i, 1); } });
    const go = async (ms: number) => { const end = S.t + ms; await new Promise(f => setImmediate(f)); for (;;) { T.sort((a, b) => a.at - b.at); if (!T.length || T[0].at > end) break; const x = T.shift()!; S.t = x.at; x.f(); await new Promise(f => setImmediate(f)); } S.t = end; };
    return { S, l, go, up: () => { const s = S.socks[S.socks.length - 1]; s.readyState = 1; s.onopen?.(); return s; } };
  }
  it('asks for what is looked at, only for the difference, and for all of it again after a break', async () => {
    const r = rig(); r.l.watch([C('1'), C('2')]); await r.go(0); expect(r.S.sent).toEqual([]); const a = r.up(); expect(r.S.sent).toEqual(['+1,2']); r.l.watch([C('2'), C('3')]); expect(r.S.sent.slice(1)).toEqual(['-1', '+3']); r.l.watch([C('2'), C('3')]); expect(r.S.sent.length).toBe(3);
    a.onmessage?.({ data: 'order' }); a.onclose?.(); expect(r.S.log).toEqual(['on', 'order', 'off']); await r.go(600); expect(r.S.dials).toBe(2); r.up(); expect(r.S.sent[3]).toBe('+2,3'); await r.go(450); expect(r.S.log).toEqual(['on', 'order', 'off', 'on']);
  });
  it('a door that is closed at once was never open; when there are too many lines it waits half a minute', async () => {
    const r = rig(); await r.go(0); r.up().onclose?.({ code: 4403 }); await r.go(400); expect(r.S.log).toEqual([]); expect(r.S.dials).toBe(1); await r.go(200); expect(r.S.dials).toBe(2); r.up().onclose?.({ code: 4429 }); await r.go(29_000); expect(r.S.dials).toBe(2); await r.go(1_100); expect(r.S.dials).toBe(3); r.up(); await r.go(450); expect(r.S.log).toEqual(['on']);
  });
  it('two screens do not take a line from each other for ever: only a line that lasted begins with the shortest wait again', async () => {
    const r = rig(), at: number[] = []; await r.go(0); for (let n = 0; n < 8; n++) { r.up().onmessage?.({ data: 'x' }); const had = r.S.dials; r.S.socks[r.S.socks.length - 1].onclose?.({ code: 1000 }); const t = r.S.t; while (r.S.dials === had) await r.go(100); at.push(r.S.t - t); }
    expect(at).toEqual([500, 1_000, 2_000, 4_000, 8_000, 15_000, 30_000, 30_000]); r.S.open = false; const a = r.up(); await r.go(31_000); a.onclose?.(); const had = r.S.dials; await r.go(550); expect(r.S.dials).toBe(had + 1);
  });
  it('notices silence while the market is open, and leaves it alone when it is closed', async () => { const r = rig(); await r.go(0); r.up(); r.S.open = false; await r.go(60_000); expect(r.S.dials).toBe(1); r.S.open = true; await r.go(1_600); expect(r.S.log).toEqual(['on', 'off']); expect(r.S.dials).toBe(2); });
  it('stops when the broker wants a login, and when it is closed', async () => {
    const r = rig(async () => { throw Object.assign(new Error('x'), { code: 'login' }); }); await r.go(120_000); expect(r.S.dials).toBe(1); expect(r.S.log).toEqual(['offlogin']); const q = rig(); await q.go(0); q.up(); q.l.close(); await q.go(120_000); expect(q.S.dials).toBe(1); const w = rig(async () => { throw new Error('away'); }); await w.go(120_000); expect(w.S.dials).toBeGreaterThan(5); expect(w.S.dials).toBeLessThan(12); expect(w.S.log).toEqual([]);
  });
});

describe('the way to the server', () => {
  const answer = (o: unknown, head: Record<string, string> = { 'X-Maarg': 'own' }, status = 200) => ({ status, headers: { get: (n: string) => head[n] ?? null }, text: async () => (typeof o === 'string' ? o : JSON.stringify(o)) });
  it('shows a ticket once, sends pass and key along, and shows a new ticket when the pass has ended', async () => {
    let tickets = 0, old = false; const seen: any[] = [], L = new BrokerLink({ call: async () => ({ live: { url: 'https://live.example/', on: true, ticket: 't' + ++tickets } }) as any }, async () => 'K', async (u, i) => { const b = JSON.parse(i.body!); seen.push([u, b.op, i.headers.Authorization, i.headers['X-Maarg-Key']]); if (b.op === 'enter') return answer({ ok: true, pass: 'P' + tickets }); if (old) { old = false; return answer({ ok: false, code: 'pass', msg: 'x' }); } return b.op === 'data' ? answer('{"status":"error"}', { 'X-Maarg': 'broker' }, 403) : answer({ ok: true, brokers: [] }); });
    expect(await L.say('look')).toEqual({ ok: true, brokers: [] }); expect(await L.data('zerodha', 'me')).toEqual({ status: 403, text: '{"status":"error"}' }); old = true; await L.say('look');
    expect(seen).toEqual([['https://live.example/broker', 'enter', undefined, undefined], ['https://live.example/broker', 'look', 'Bearer P1', 'K'], ['https://live.example/broker', 'data', 'Bearer P1', 'K'], ['https://live.example/broker', 'look', 'Bearer P1', 'K'], ['https://live.example/broker', 'enter', undefined, undefined], ['https://live.example/broker', 'look', 'Bearer P2', 'K']]);
  });
  it('says so when there is no live server, or an old one', async () => {
    const none = new BrokerLink({ call: async () => ({ live: null }) as any }, async () => 'K'); await expect(none.say('look')).rejects.toMatchObject({ code: 'none' }); const old = new BrokerLink({ call: async () => ({ live: { url: 'https://x', on: true, ticket: 't' } }) as any }, async () => 'K', async () => answer('MAARG live server', {}, 404)); await expect(old.say('look')).rejects.toMatchObject({ code: 'old' });
    const gone = new BrokerLink({ call: async () => ({ live: { url: 'https://x', on: true, ticket: 't' } }) as any }, async () => 'K', async () => { throw new Error('net'); }); await expect(gone.say('look')).rejects.toMatchObject({ code: 'offline' });
    // a server from before 0.57.0 turns the question away unread (the browser says only that it failed), but it tells its version
    const v = (version: number) => new BrokerLink({ call: async () => ({ live: { url: 'https://x', on: true, ticket: 't' } }) as any }, async () => 'K', async (u, i) => { if (i.method === 'POST') throw new TypeError('Failed to fetch'); expect(u).toBe('https://x/status'); return answer({ ok: true, version }); }); await expect(v(5).say('look')).rejects.toMatchObject({ code: 'old' }); await expect(v(6).say('look')).rejects.toMatchObject({ code: 'offline' });
  });
  it('keeps the pace that a broker asks for', async () => { let t = 0; const w: number[] = [], P = new Pace(350, () => t, async ms => { t += ms; }); await Promise.all([1, 2, 3, 4].map(async () => { await P.turn(); w.push(t); })); expect(w).toEqual([0, 350, 700, 1050]); t = 5_000; await P.turn(); await P.turn(); expect(t).toBe(5_350); });
});
