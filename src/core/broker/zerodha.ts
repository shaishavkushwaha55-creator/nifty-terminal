// Zerodha's Kite Connect 3 in MAARG's words (0.57.0). Written from kite.trade/docs/connect/v3 and checked against Zerodha's own client library (kiteconnect 5.3.0).
import { BrokerError, Pace, type Pipe } from './BrokerLink';
import { keepLine } from './line';
import { dateIn, istText, istTime, pieces, type Broker, type BrokerInfo, type Candle, type Contract, type Fill, type Live, type RealPosition, type Under } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The answer of Kite, or what it says went wrong. */
export function kiteData(r: { status: number; text: string }): any {
  let a: any; try { a = JSON.parse(r.text); } catch { a = null; } if (r.status === 200 && a?.status === 'success') return a.data; const t = String(a?.error_type ?? ''), m = String(a?.message ?? '');
  if (t === 'TokenException') throw new BrokerError('login', 'Zerodha wants a new login: it ends every session at six in the morning.');
  if (t === 'PermissionException' || /permission/i.test(m)) throw new BrokerError('plan', 'This Kite Connect app may not read prices. The free Personal plan has none; the Connect plan has them.');
  if (r.status === 429) throw new BrokerError('busy', 'Zerodha says: too many questions at once.'); if (!a) throw new BrokerError(r.status === 403 ? 'blocked' : 'broker', r.status === 403 ? 'Zerodha did not let the live server in.' : `Zerodha did not answer (${r.status}).`);
  throw new BrokerError('broker', m ? 'Zerodha says: ' + m : `Zerodha did not answer (${r.status}).`);
}
/** The futures and options of one index from Zerodha's list of the day, which has all of the exchange. */
export function readList(csv: string, root: string): Contract[] {
  const L = csv.split('\n'), H = L[0].trim().split(','), at = (n: string) => H.indexOf(n), [id, name, of, exp, K, lot, type] = ['instrument_token', 'tradingsymbol', 'name', 'expiry', 'strike', 'lot_size', 'instrument_type'].map(at), out: Contract[] = [], own = new RegExp(`^${root}\\d`); if (id < 0 || type < 0) return out;
  for (let i = 1; i < L.length; i++) { if (!L[i].includes(root)) continue; const f = L[i].trim().split(',').map(x => x.replace(/^"|"$/g, '')); if (f[of] ? f[of] !== root : !own.test(f[name])) continue; const k = f[type];      // Zerodha's own example leaves the name out: then the symbol says it
    if (k !== 'CE' && k !== 'PE' && k !== 'FUT') continue; out.push({ id: f[id], name: f[name], kind: k, exp: f[exp].slice(0, 10), K: Number(f[K]) || 0, lot: Number(f[lot]) || 1 }); }
  return out;
}
/** One message of the stream: a number of packets, each with its length before it (big endian, prices in paise). */
export function readPackets(b: ArrayBuffer): Live[] {
  const v = new DataView(b), out: Live[] = []; if (b.byteLength < 4) return out;      // one byte: "still here"
  for (let n = v.getInt16(0), p = 2; n > 0 && p + 2 <= b.byteLength; n--) {
    const len = v.getInt16(p), q = p + 2; p = q + len; if (len < 8 || p > b.byteLength) break; const i = (o: number) => v.getInt32(q + o), r = (o: number) => i(o) / 100, x: Live = { id: String(v.getUint32(q)), px: r(4) };
    if (len === 28 || len === 32) { x.h = r(8); x.l = r(12); x.o = r(16); x.prev = r(20); if (len === 32 && i(28)) x.at = i(28) * 1000; }      // an index
    else if (len >= 44) {
      x.v = v.getUint32(q + 16); x.o = r(28); x.h = r(32); x.l = r(36); x.prev = r(40);
      if (len >= 184) { x.oi = v.getUint32(q + 48); if (i(60)) x.at = i(60) * 1000; const side = (from: number) => { const l: number[][] = []; for (let k = 0; k < 5; k++) { const o = from + k * 12; if (i(o)) l.push([r(o + 4), i(o)]); } return l; }; x.b = side(64); x.a = side(124); if (x.b[0]) [x.bid, x.bidQ] = x.b[0]; if (x.a[0]) [x.ask, x.askQ] = x.a[0]; }
    }
    out.push(x);
  }
  return out;
}
const candle = (r: any[]): Candle => ({ t: istTime(r[0]), o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] ?? 0 }), symbol = (c: Contract) => (c.kind === 'IDX' ? 'NSE:' : 'NFO:') + c.name;
const live = (q: any): Live => { const s = (l: any[]) => (l ?? []).filter(x => x.quantity).map(x => [x.price, x.quantity]), b = s(q.depth?.buy), a = s(q.depth?.sell); return { id: String(q.instrument_token), px: q.last_price, ...(q.timestamp ? { at: istTime(q.timestamp) } : {}), v: q.volume, oi: q.oi, o: q.ohlc?.open, h: q.ohlc?.high, l: q.ohlc?.low, prev: q.ohlc?.close, b, a, ...(b[0] ? { bid: b[0][0], bidQ: b[0][1] } : {}), ...(a[0] ? { ask: a[0][0], askQ: a[0][1] } : {}) }; };

export function zerodha(p: Pipe): Broker {
  const hist = new Pace(350), quote = new Pace(1_050), other = new Pace(120);      // Kite answers three questions a second about history, one about quotes and ten about the rest
  const ask = async (pace: Pace, w: string, q: Record<string, unknown> = {}): Promise<any> => { for (let go = 0; ; go++) { await pace.turn(); try { return kiteData(await p.ask(w, q)); } catch (e) { const c = (e as BrokerError).code; if (go >= 3 || (c !== 'busy' && !(c === 'broker' && go < 1))) throw e; await new Promise(f => setTimeout(f, 1_200)); } } };
  const quotes = (names: string[]) => ask(quote, 'quotes', { k: names });
  return {
    id: 'zerodha',
    async contracts(u: Under) {
      const x = (await quotes(['NSE:' + u.id]))?.['NSE:' + u.id]; if (!x) throw new BrokerError('broker', `Zerodha does not know ${u.name}.`);      // first of all: an app without prices is turned away here, before a list of several MB comes
      await other.turn(); const r = await p.ask('list', { x: 'NFO' }, 60_000); if (r.status !== 200 || !r.text.startsWith('instrument_token')) { kiteData(r); throw new BrokerError('broker', 'Zerodha sent no list of contracts.'); } const l = readList(r.text, u.root);
      return [{ id: String(x.instrument_token), name: u.id, kind: 'IDX', exp: null, K: 0, lot: 1 }, ...l];
    },
    async candles(c, every, from, to) { const all = await Promise.all(pieces(from, to, every === 'day' ? 1_900 : 59).map(([a, b]) => ask(hist, 'candles', { k: c.id, i: every, from: a + ' 00:00:00', to: b + ' 23:59:59' }))); return all.reverse().flatMap(d => (d.candles as any[][]).map(candle)); },
    async fresh(c, since) { const d = await ask(hist, 'candles', { k: c.id, i: 'minute', from: istText(since), to: dateIn(p.now()) + ' 23:59:59' }); return (d.candles as any[][]).map(candle); },
    async vix(from, to) { const k = 'NSE:INDIA VIX', x = (await quotes([k]))?.[k]; if (!x) return []; const all = await Promise.all(pieces(from, to, 1_900).map(([a, b]) => ask(hist, 'candles', { k: String(x.instrument_token), i: 'day', from: a + ' 00:00:00', to: b + ' 23:59:59' }))); return all.reverse().flatMap(d => (d.candles as any[][]).map(candle)); },
    async look(l) { const d = await quotes(l.slice(0, 250).map(symbol)); return Object.values(d as Record<string, any>).map(live); },
    line: on => keepLine(p, {
      quiet: 8_000, beats: true, ask: (more, less) => { const t = (l: Contract[]) => l.map(c => Number(c.id)); return [...(less.length ? [JSON.stringify({ a: 'unsubscribe', v: t(less) })] : []), ...(more.length ? [JSON.stringify({ a: 'subscribe', v: t(more) }), JSON.stringify({ a: 'mode', v: ['full', t(more)] })] : [])]; },
      read: d => { if (typeof d !== 'string') return { live: readPackets(d) }; try { return { order: (JSON.parse(d) as any).type === 'order' }; } catch { return null; } }
    }, on),
    own: {
      async fills() { return ((await ask(other, 'trades')) as any[]).map((t): Fill => ({ id: String(t.trade_id), order: String(t.order_id), name: t.tradingsymbol, ex: t.exchange, side: t.transaction_type === 'SELL' ? -1 : 1, qty: t.quantity, px: t.average_price, at: istTime(t.fill_timestamp ?? t.exchange_timestamp), product: t.product })); },
      async positions() { return ((await ask(other, 'positions')).net as any[]).map((x): RealPosition => ({ name: x.tradingsymbol, ex: x.exchange, product: x.product, qty: x.quantity, avg: x.average_price, ltp: x.last_price, pnl: x.pnl })); },
      async free() { const d = await ask(other, 'funds'), n = Number(d?.equity?.net); return Number.isFinite(n) ? n : null; }
    }
  };
}
export const ZERODHA: BrokerInfo = { id: 'zerodha', name: 'Zerodha', daily: true, prices: true, trades: true, lines: 3, paper: false, make: zerodha, fields: [{ id: 'key', label: 'API key', secret: false, hint: 'from your app on developers.kite.trade' }, { id: 'secret', label: 'API secret', secret: true, hint: 'from the same page, "Show API secret"' }] };
