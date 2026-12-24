// Upstox in MAARG's words (0.57.0), for prices only, with its Analytics token: it can only read, lasts a year and costs nothing. Written from upstox.com/developer/api-documentation
// and the file MarketDataFeedV3.proto in Upstox's own client library (upstox-js-sdk 2.33.0).
import { BrokerError, Pace, type Pipe } from './BrokerLink';
import { keepLine } from './line';
import { dateIn, istTime, pieces, type Broker, type BrokerInfo, type Candle, type Contract, type Live, type Under } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
export function upstoxData(r: { status: number; text: string }): any {
  let a: any; try { a = JSON.parse(r.text); } catch { a = null; } if (r.status === 200 && a?.status === 'success') return a.data; const e = a?.errors?.[0], code = String(e?.errorCode ?? e?.error_code ?? ''), m = String(e?.message ?? '');
  if (r.status === 401 || /UDAPI1000(16|50)$/.test(code)) throw new BrokerError('login', 'Upstox does not take this token any more. Make a new Analytics token there and type it in.');
  if (r.status === 429) throw new BrokerError('busy', 'Upstox says: too many questions at once.'); if (!a && r.status === 403) throw new BrokerError('blocked', 'Upstox did not let the live server in.');
  throw new BrokerError('broker', m ? 'Upstox says: ' + m : `Upstox did not answer (${r.status}).`);
}

// ---------------------------------------------------------------- the stream: protocol buffers, only as much of them as this feed uses
/** Every field of a message: its number, and a number or the bytes of what is inside it. */
function* parts(b: Uint8Array): Generator<[number, number | Uint8Array]> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let p = 0; const int = () => { let x = 0, m = 1; for (;;) { const c = b[p++]; x += (c & 127) * m; if (c < 128 || p >= b.length) return x; m *= 128; } };
  while (p < b.length) { const t = int(), n = Math.floor(t / 8); switch (t & 7) { case 0: yield [n, int()]; break; case 1: yield [n, v.getFloat64(p, true)]; p += 8; break; case 2: { const l = int(); yield [n, b.subarray(p, p + l)]; p += l; break; } case 5: yield [n, v.getFloat32(p, true)]; p += 4; break; default: return; } }
}
const text = (b: Uint8Array) => new TextDecoder().decode(b), all = (b: number | Uint8Array | undefined): Record<number, number | Uint8Array> => (b instanceof Uint8Array ? Object.fromEntries(parts(b)) : {}), num = (x: number | Uint8Array | undefined) => (typeof x === 'number' ? x : undefined);
function price(id: string, ltpc: number | Uint8Array | undefined): Live | null { const l = all(ltpc), px = num(l[1]); if (!px) return null; const at = num(l[2]); return { id, px, ...(at ? { at } : {}), ...(num(l[4]) ? { prev: num(l[4]) } : {}) }; }
function levels(b: Uint8Array, x: Live) { x.b = []; x.a = []; for (const [n, q] of parts(b)) if (n === 1) { const d = all(q); if (num(d[1])) x.b.push([num(d[2]) ?? 0, num(d[1])!]); if (num(d[3])) x.a.push([num(d[4]) ?? 0, num(d[3])!]); } if (x.b[0]) [x.bid, x.bidQ] = x.b[0]; if (x.a[0]) [x.ask, x.askQ] = x.a[0]; }
/** The day so far stands beside the minute in progress. */
function day(b: Uint8Array, x: Live) { for (const [n, q] of parts(b)) if (n === 1) { const o = all(q); if (o[1] instanceof Uint8Array && text(o[1]) === '1d') { x.o = num(o[2]); x.h = num(o[3]); x.l = num(o[4]); } } }
export function readFeed(b: ArrayBuffer): Live[] {
  const out: Live[] = [];
  for (const [n, f] of parts(new Uint8Array(b))) if (n === 2 && f instanceof Uint8Array) {
    const e = all(f), feed = all(e[2]); if (!(e[1] instanceof Uint8Array)) continue; const id = text(e[1]); let x: Live | null = null;
    if (feed[2]) { const full = all(feed[2]), m = all(full[1]), i = all(full[2]); if (full[1]) { x = price(id, m[1]); if (x) { x.v = num(m[6]) ?? 0; x.oi = num(m[7]) ?? 0; if (m[2] instanceof Uint8Array) levels(m[2], x); if (m[4] instanceof Uint8Array) day(m[4], x); } } else { x = price(id, i[1]); if (x && i[2] instanceof Uint8Array) day(i[2], x); } }
    else if (feed[1]) x = price(id, feed[1]); if (x) out.push(x);
  }
  return out;
}

const candle = (r: any[]): Candle => ({ t: istTime(r[0]), o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] ?? 0 }), up = (l: Candle[]) => l.sort((a, b) => a.t - b.t), INDEX: Record<string, string> = { 'NIFTY 50': 'NSE_INDEX|Nifty 50' };
const contract = (x: any): Contract => ({ id: x.instrument_key, name: x.trading_symbol, kind: x.instrument_type, exp: String(x.expiry).slice(0, 10), K: Number(x.strike_price) || 0, lot: Number(x.lot_size) || 1 });
const live = (q: any): Live => { const s = (l: any[]) => (l ?? []).filter(x => x.quantity).map(x => [x.price, x.quantity]), b = s(q.depth?.buy), a = s(q.depth?.sell), at = Number(q.last_trade_time); return { id: q.instrument_token, px: q.last_price, ...(at > 0 ? { at } : {}), v: q.volume ?? 0, oi: q.oi ?? 0, o: q.ohlc?.open, h: q.ohlc?.high, l: q.ohlc?.low, ...(q.net_change != null ? { prev: Math.round((q.last_price - q.net_change) * 100) / 100 } : {}), b, a, ...(b[0] ? { bid: b[0][0], bidQ: b[0][1] } : {}), ...(a[0] ? { ask: a[0][0], askQ: a[0][1] } : {}) }; };

export function upstox(p: Pipe): Broker {
  const pace = new Pace(130), E = new TextEncoder();      // 500 questions a minute
  const ask = async (w: string, q: Record<string, unknown> = {}): Promise<any> => { for (let go = 0; ; go++) { await pace.turn(); try { return upstoxData(await p.ask(w, q)); } catch (e) { const c = (e as BrokerError).code; if (go >= 3 || (c !== 'busy' && !(c === 'broker' && go < 1))) throw e; await new Promise(f => setTimeout(f, 1_200)); } } };
  return {
    id: 'upstox',
    async contracts(u: Under) {
      const k = INDEX[u.id]; if (!k) throw new BrokerError('broker', `MAARG does not know ${u.name} at Upstox.`); const [o, f] = await Promise.all([ask('contracts', { k }), ask('find', { q: u.root, type: 'FUT' }).catch(() => [])]);      // without the futures there is no volume below the chart, everything else works
      return [{ id: k, name: u.id, kind: 'IDX', exp: null, K: 0, lot: 1 }, ...(Array.isArray(f) ? f : []).filter((x: any) => x.instrument_type === 'FUT' && (x.underlying_symbol ?? x.name) === u.root).map(contract), ...(o as any[]).filter(x => x.instrument_type === 'CE' || x.instrument_type === 'PE').map(contract)];
    },
    async candles(c, every, from, to) {
      const today = dateIn(p.now()), old = await Promise.all(pieces(from, to, every === 'day' ? 3_600 : 28).map(([a, b]) => ask('candles', { k: c.id, i: every === 'day' ? 'days' : 'minutes', from: a, to: b }))), out = old.flatMap(d => (d.candles as any[][]).map(candle));
      if (every === 'minute' && to >= today) { const have = new Set(out.map(x => x.t)); for (const r of (await ask('today', { k: c.id })).candles as any[][]) { const x = candle(r); if (!have.has(x.t)) out.push(x); } } return up(out);      // the history ends yesterday: today is another question
    },
    async fresh(c, since) { return up(((await ask('today', { k: c.id })).candles as any[][]).map(candle).filter(x => x.t >= since)); },
    async vix(from, to) { const d = await ask('candles', { k: 'NSE_INDEX|India VIX', i: 'days', from, to }); return up((d.candles as any[][]).map(candle)); },
    async look(l) { return Object.values(await ask('quotes', { k: l.slice(0, 250).map(c => c.id) }) as Record<string, any>).map(live); },
    line: on => keepLine(p, {
      quiet: 20_000, beats: false, ask: (more, less) => { const m = (method: string, l: Contract[]) => E.encode(JSON.stringify({ guid: Math.random().toString(36).slice(2), method, data: { ...(method === 'sub' ? { mode: 'full' } : {}), instrumentKeys: l.map(c => c.id) } })); return [...(less.length ? [m('unsub', less)] : []), ...(more.length ? [m('sub', more)] : [])]; },
      read: d => (typeof d === 'string' ? null : { live: readFeed(d) })
    }, on)
  };
}
export const UPSTOX: BrokerInfo = { id: 'upstox', name: 'Upstox', daily: false, prices: true, trades: false, lines: 2, paper: true, make: upstox, fields: [{ id: 'token', label: 'Analytics token', secret: true, hint: 'account.upstox.com, Developer Apps, Analytics, "Generate Token"' }] };
