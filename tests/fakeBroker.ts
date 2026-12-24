// A pretend exchange with a pretend Zerodha and a pretend Upstox (0.57.0), for tests only. Its prices are invented (SIM), the same ones for the same seed, and they fit together: the
// minute candles, the live prices and the option premiums all come from one price curve. The form of every answer follows the brokers' own documents.
import { bsFull } from '../src/core/sim/pricing';
import { IST, dateIn, istText, istTime, type Contract } from '../src/core/broker/types';
import { INDEX_DAY, foMinutes, tradesOn } from '../src/core/real/market';

const DAY = 86_400_000, OPEN = 555, MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const next = (d: string, n = 1) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10), wd = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
export interface FakeTrade { id: string; name: string; side: 1 | -1; qty: number; px: number; at: number }
export class FakeExchange {
  /** Trading days since 2014, and the price each of them began at. */
  readonly days: string[] = []; private at = new Map<string, number>(); private level: number[] = []; readonly contracts: Contract[] = [];
  constructor(readonly now: () => number, readonly seed = 7, readonly to = 24_100) {
    const today = dateIn(now()); for (let d = '2014-01-01'; d <= next(today, 60); d = next(d)) if (tradesOn(d)) { this.at.set(d, this.days.length); this.days.push(d); }
    const n = this.at.get(this.last())!; this.level = this.days.map((_, i) => 0 + i); let x = to; for (let i = n; i >= 0; i--) { this.level[i] = x; x /= 1 + 0.00035 + (this.rnd(i, 1) - 0.5) * 0.017; } x = to; for (let i = n + 1; i < this.days.length; i++) this.level[i] = x;
    // weekly expiries on Tuesdays, or the trading day before; the last one of a month is the monthly one
    const T: string[] = []; for (let d = today; d <= next(today, 58); d = next(d)) if (wd(d) === 2) { let e = d; while (!tradesOn(e)) e = next(e, -1); if (e >= today) T.push(e); } let id = 1000; const add = (kind: Contract['kind'], exp: string | null, K: number, name: string) => this.contracts.push({ id: String((++id << 8) + (kind === 'IDX' ? 9 : 2)), name, kind, exp, K, lot: 65 }); this.contracts.push({ id: '256265', name: 'NIFTY 50', kind: 'IDX', exp: null, K: 0, lot: 1 });
    const monthly = (e: string) => !T.some(x => x > e && x.slice(0, 7) === e.slice(0, 7)) && dateIn(istTime(e + ' 00:00:00') + 8 * DAY).slice(0, 7) !== e.slice(0, 7), mm = (e: string) => MON[Number(e.slice(5, 7)) - 1], yy = (e: string) => e.slice(2, 4);
    for (const e of T.filter(monthly)) add('FUT', e, 0, `NIFTY${yy(e)}${mm(e)}FUT`); for (const e of T) { const c = Math.round(to / 50) * 50; for (let K = c - 2000; K <= c + 2000; K += 50) for (const t of ['CE', 'PE'] as const) add(t, e, K, monthly(e) ? `NIFTY${yy(e)}${mm(e)}${K}${t}` : `NIFTY${yy(e)}${'123456789OND'[Number(e.slice(5, 7)) - 1]}${e.slice(8)}${K}${t}`); }
  }
  /** The trading day of now, or the last one before it. */
  last(): string { let d = dateIn(this.now()); while (!this.at.has(d) || (d === dateIn(this.now()) && this.now() < istTime(d + ' 09:15:00'))) d = next(d, -1); return d; }
  private rnd(a: number, b: number) { let t = (a * 374_761_393 + b * 668_265_263 + this.seed * 974_711) | 0; t = Math.imul(t ^ (t >>> 13), 1_274_126_177); return ((t ^ (t >>> 16)) >>> 0) / 4_294_967_296; }
  private wave(day: number, m: number, step: number, k: number) { const i = Math.floor(m / step), f = m / step - i, s = f * f * (3 - 2 * f), a = this.rnd(day * 1000 + i, k), b = this.rnd(day * 1000 + i + 1, k); return a + (b - a) * s - 0.5; }
  /** A test moves the market: from this moment on it stands so many points higher (0.58.0). */
  readonly pushes: [number, number][] = []; private pushed(day: string, m: number) { if (!this.pushes.length) return 0; const t = istTime(day + ' 09:15:00') + m * 60_000; let s = 0; for (const [at, by] of this.pushes) if (t >= at) s += by; return s; }
  /** The index m minutes (and parts of them) after the opening of a day. */
  price(day: string, m: number): number { const d = this.at.get(day)!, L = this.level[d] + this.pushed(day, m), z = (x: number) => this.wave(d, x, 120, 2) * 130 + this.wave(d, x, 31, 3) * 60 + this.wave(d, x, 7, 4) * 22 + this.wave(d, x, 1.3, 5) * 8 + this.wave(d, x, 0.21, 6) * 3; return Math.round((L + z(m) - z(0) + (this.rnd(d, 9) - 0.5) * L * 0.004) * 20) / 20; }
  /** The minute a moment is in: the day and how far it is into it. Outside of a session: the end of the last one. */
  place(ms: number): [string, number] { let d = dateIn(ms), m = ((ms + IST) % DAY) / 60_000 - OPEN; if (!this.at.has(d) || m < 0) { do d = next(d, -1); while (!this.at.has(d)); m = 1e9; } return [d, Math.min(m, INDEX_DAY - 1 / 60)]; }
  spot(ms = this.now()) { return this.price(...this.place(ms)); }
  private done = new Map<number, [number, number, number, number]>();
  /** Open, highest, lowest and last price of a minute; a finished one is worked out once. Every second of the last sessions, every tenth of the older ones. */
  minute(day: string, m: number, upTo = 60): [number, number, number, number] {
    const d = this.at.get(day)!, key = d * 1000 + m, had = upTo >= 60 ? this.done.get(key) : undefined; if (had) return had; const step = d < this.at.get(this.last())! - 3 ? 10 : 1, o = this.price(day, m); let h = o, l = o, c = o; for (let s = step; s <= upTo && s < 60; s += step) { c = this.price(day, m + s / 60); h = Math.max(h, c); l = Math.min(l, c); } const r: [number, number, number, number] = [o, h, l, c]; if (upTo >= 60) this.done.set(key, r); return r;
  }
  private years(exp: string, ms: number) { return Math.max(1e-6, (istTime(exp + ' 15:30:00') - ms) / 31_536e6); }
  of = (id: string) => this.contracts.find(c => c.id === id) ?? null;
  /** What it costs now: the futures 0.35% a month above the index, the options as one volatility with a skew makes them. */
  px(c: Contract, ms = this.now()): number { return this.pxAt(c, this.spot(ms), ms); }
  /** … with the index at S. */
  pxAt(c: Contract, S: number, ms: number): number { if (c.kind === 'IDX') return S; const t = this.years(c.exp!, ms), F = S * (1 + 0.042 * t); if (c.kind === 'FUT') return Math.round(F * 10) / 10; return Math.max(0.05, Math.round(bsFull(F, c.K, t, Math.max(0.06, 0.115 - 0.9 * Math.log(c.K / F) + 6 * Math.log(c.K / F) ** 2), c.kind as 'CE').p * 20) / 20); }
  gap = (c: Contract) => (c.kind === 'FUT' ? 0.5 : Math.max(0.05, Math.round(this.px(c) * 0.002 * 20) / 20));
  /** Units traded today. */
  vol(c: Contract, ms = this.now()): number { if (c.kind === 'IDX') return 0; const [, m] = this.place(ms), far = c.kind === 'FUT' ? 1 : Math.exp(-(((c.K - this.to) / 400) ** 2)); return 65 * Math.round((m + 1) * (c.kind === 'FUT' ? 120 : 900 * far + 1)); }
  oi = (c: Contract) => (c.kind === 'IDX' ? 0 : 65 * Math.round(40_000 + 60_000 * this.rnd(Number(c.id) >> 8, 11)));
  /** Minutes of one contract from one moment to another. */
  minutes(c: Contract, from: number, to: number): [number, number, number, number, number, number][] {
    const out: [number, number, number, number, number, number][] = [], end = Math.min(to, this.now()); for (let d = dateIn(from); istTime(d + ' 00:00:00') <= end; d = next(d)) if (this.at.has(d)) { const o = istTime(d + ' 09:15:00'), L = c.kind === 'IDX' ? INDEX_DAY : foMinutes(d); for (let m = Math.max(0, Math.ceil((from - o) / 60_000)); m < L; m++) { const t = o + m * 60_000; if (t > end) break; const [a, b, x, y] = this.minute(d, Math.min(m, INDEX_DAY - 1), Math.floor((this.now() - t) / 1000)), opt = c.kind === 'CE' || c.kind === 'PE', at = (S: number) => (opt ? this.pxAt(c, S, t) : c.kind === 'IDX' ? S : S * 1.003), put = c.kind === 'PE'; out.push([t, at(a), at(put ? x : b), at(put ? b : x), at(y), c.kind === 'IDX' ? 0 : 65 * Math.round(60 + 120 * this.rnd(m, this.at.get(d)!))]); } } return out;
  }
  daily(from: string, to: string): [number, number, number, number, number][] { return this.days.filter(d => d >= from && d <= to && istTime(d + ' 09:15:00') <= this.now()).map(d => { const today = d === dateIn(this.now()), end = today ? Math.min(INDEX_DAY - 1, (this.now() - istTime(d + ' 09:15:00')) / 60_000) : INDEX_DAY - 1; let h = -1e9, l = 1e9; for (let m = 0; m <= end; m += 5) { const p = this.price(d, m); h = Math.max(h, p); l = Math.min(l, p); } const o = this.price(d, 0), c = this.price(d, end); return [istTime(d + ' 00:00:00'), o, Math.max(h, o, c), Math.min(l, o, c), c]; }); }
  /** India VIX of a day (invented). */
  vix(day: string): number { return Math.round((11 + 4 * this.rnd(this.at.get(day)!, 21)) * 100) / 100; }
  vixDays(from: string, to: string): [number, number, number, number, number][] { return this.days.filter(d => d >= from && d <= to && istTime(d + ' 09:15:00') <= this.now()).map(d => { const v = this.vix(d); return [istTime(d + ' 00:00:00'), v, v + 0.6, v - 0.5, v + 0.1]; }); }
  /** The day so far of the index, and yesterday's close. */
  ohlc() { const d = this.last(), l = this.daily(next(d, -12), d), t = l[l.length - 1], y = l[l.length - 2]; return { o: t[1], h: t[2], l: t[3], prev: y[4] }; }
}

// ---------------------------------------------------------------- Zerodha
const iso = (ms: number) => istText(ms).replace(' ', 'T') + '+0530', good = (data: unknown) => ({ status: 200, text: JSON.stringify({ status: 'success', data }) });
export interface Said { status: number; text: string; type?: string }
export class FakeKite {
  /** the session that is valid now; what he traded today; the money he has */ token = 'none'; trades: FakeTrade[] = []; money = 184_250.75; plan: 'connect' | 'personal' = 'connect'; asked: string[] = [];
  constructor(readonly X: FakeExchange, readonly key = 'kitekey123456789', readonly secret = 'kitesecret0123456789abcdefghijkl') {}
  private live(c: Contract) { const X = this.X, o = X.ohlc(), px = X.px(c), g = X.gap(c), b = Math.round((px - g / 2) * 20) / 20, a = Math.round((b + g) * 20) / 20, y = c.kind === 'IDX' ? o.prev : px * 0.97; return { px, bid: b, ask: a, o: c.kind === 'IDX' ? o.o : px * 0.98, h: c.kind === 'IDX' ? o.h : px * 1.1, l: c.kind === 'IDX' ? o.l : px * 0.9, y: Math.round(y * 20) / 20, v: X.vol(c), oi: X.oi(c) }; }
  /** One question to api.kite.trade. */
  rest(path: string, q: URLSearchParams, auth: string): Said {
    this.asked.push(path); const no = (status: number, error_type: string, message: string): Said => ({ status, text: JSON.stringify({ status: 'error', message, error_type }) }); if (path.startsWith('/instruments/N') || path.startsWith('/instruments/B')) return { status: 200, type: 'text/csv', text: ['instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange', ...this.X.contracts.filter(c => c.kind !== 'IDX').map(c => `${c.id},${Number(c.id) >> 8},${c.name},"NIFTY",0,${c.exp},${c.K},0.05,${c.lot},${c.kind},${c.kind === 'FUT' ? 'NFO-FUT' : 'NFO-OPT'},NFO`), '999,3,BANKNIFTY26DECFUT,"BANKNIFTY",0,2026-12-29,0,0.05,30,FUT,NFO-FUT,NFO'].join('\n') };
    if (auth !== `token ${this.key}:${this.token}`) return no(403, 'TokenException', 'Incorrect `api_key` or `access_token`.'); const h = /^\/instruments\/historical\/(\d+)\/(\w+)$/.exec(path); if ((h || path === '/quote') && this.plan === 'personal') return no(403, 'PermissionException', 'Insufficient permission for that call.');
    if (h && h[1] === '264969') return good({ candles: this.X.vixDays(q.get('from')!.slice(0, 10), q.get('to')!.slice(0, 10)).map(r => [iso(r[0]), ...r.slice(1), 0]) });
    if (h) { const c = this.X.of(h[1]); if (!c) return no(400, 'InputException', 'invalid token'); const from = istTime(q.get('from')!), to = istTime(q.get('to')!); if (h[2] === 'minute' && to - from > 60 * DAY) return no(400, 'InputException', 'interval exceeds max limit: 60 days'); if (h[2] === 'day' && to - from > 2000 * DAY) return no(400, 'InputException', 'interval exceeds max limit: 2000 days'); return good({ candles: h[2] === 'day' ? this.X.daily(dateIn(from), dateIn(to)).map(r => [iso(r[0]), ...r.slice(1), 0, 0]) : this.X.minutes(c, from, to).map(r => [iso(r[0]), ...r.slice(1), 0]) }); }
    if (path === '/quote') { const out: Record<string, unknown> = {}; for (const n of q.getAll('i')) { if (n === 'NSE:INDIA VIX') { out[n] = { instrument_token: 264969, last_price: this.X.vix(this.X.last()) }; continue; } const c = this.X.contracts.find(x => (x.kind === 'IDX' ? 'NSE:' : 'NFO:') + x.name === n); if (!c) continue; const l = this.live(c), i = c.kind === 'IDX'; out[n] = { instrument_token: Number(c.id), timestamp: istText(this.stamp()), last_price: l.px, volume: l.v, oi: l.oi, ohlc: { open: l.o, high: l.h, low: l.l, close: l.y }, depth: i ? { buy: [], sell: [] } : { buy: [0, 1, 2, 3, 4].map(k => ({ price: l.bid - k * 0.05, quantity: 65 * (k + 2), orders: k + 1 })), sell: [0, 1, 2, 3, 4].map(k => ({ price: l.ask + k * 0.05, quantity: 65 * (k + 3), orders: k + 1 })) } }; } return good(out); }
    if (path === '/trades') return good(this.trades.map(t => ({ trade_id: t.id, order_id: 'o' + t.id, exchange: 'NFO', tradingsymbol: t.name, average_price: t.px, quantity: t.qty, transaction_type: t.side > 0 ? 'BUY' : 'SELL', fill_timestamp: istText(t.at), order_timestamp: istText(t.at).slice(11), product: 'NRML' })));
    if (path === '/portfolio/positions') { const by = new Map<string, { q: number; buy: number; bq: number; sell: number }>(); for (const t of this.trades) { const p = by.get(t.name) ?? { q: 0, buy: 0, bq: 0, sell: 0 }; p.q += t.side * t.qty; if (t.side > 0) { p.buy += t.qty * t.px; p.bq += t.qty; } else p.sell += t.qty * t.px; by.set(t.name, p); } return good({ net: [...by].map(([n, p]) => { const c = this.X.contracts.find(x => x.name === n), ltp = c ? this.X.px(c) : 0; return { tradingsymbol: n, exchange: 'NFO', product: 'NRML', quantity: p.q, average_price: p.bq ? p.buy / p.bq : 0, last_price: ltp, pnl: p.sell - p.buy + p.q * ltp }; }), day: [] }); }
    if (path === '/user/margins') return good({ equity: { enabled: true, net: this.money }, commodity: { net: 0 } }); if (path === '/user/profile') return good({ user_id: 'AB1234', user_name: 'Test Trader' }); return no(404, 'GeneralException', 'Route not found');
  }
  /** The exchange's time of the last price: it stands still outside of a session. */
  stamp() { const [d, m] = this.X.place(this.X.now()); return istTime(d + ' 09:15:00') + Math.floor(m * 60) * 1000; }
  /** One message of the stream for these tokens. */
  packets(tokens: number[]): ArrayBuffer {
    const C = tokens.map(t => this.X.of(String(t))).filter((c): c is Contract => !!c), b = new ArrayBuffer(2 + C.reduce((a, c) => a + 2 + (c.kind === 'IDX' ? 32 : 184), 0)), v = new DataView(b), at = Math.floor(this.stamp() / 1000); let p = 0; const s = (x: number) => { v.setInt16(p, x); p += 2; }, i = (x: number) => { v.setInt32(p, Math.round(x)); p += 4; }; s(C.length);
    for (const c of C) { const l = this.live(c); if (c.kind === 'IDX') { s(32); for (const x of [Number(c.id), l.px * 100, l.h * 100, l.l * 100, l.o * 100, l.y * 100, (l.px - l.y) * 100, at]) i(x); continue; } s(184); for (const x of [Number(c.id), l.px * 100, 65, l.px * 100, l.v, 1e6, 1e6, l.o * 100, l.h * 100, l.l * 100, l.y * 100, at, l.oi, l.oi, l.oi, at]) i(x); for (let k = 0; k < 10; k++) { i(65 * (k + 2)); i((k < 5 ? l.bid - k * 0.05 : l.ask + (k - 5) * 0.05) * 100); s(k + 1); s(0); } } return b;
  }
}

// ---------------------------------------------------------------- Upstox
const int = (x: number) => { const o: number[] = []; do { const c = x % 128; x = Math.floor(x / 128); o.push(x ? c + 128 : c); } while (x); return o; }, f64 = (n: number, x: number) => [...int(n * 8 + 1), ...new Uint8Array(new Float64Array([x]).buffer)], i64 = (n: number, x: number) => [...int(n * 8), ...int(x)], msg = (n: number, b: number[]) => [...int(n * 8 + 2), ...int(b.length), ...b], str = (n: number, t: string) => msg(n, [...new TextEncoder().encode(t)]);
/** Prices of an option go in steps of five paise. */
const step = (x: number) => Math.round(x * 20) / 20;
export class FakeUpstox {
  asked: string[] = []; constructor(readonly X: FakeExchange, readonly token: string) {}
  private id = (c: Contract) => (c.kind === 'IDX' ? 'NSE_INDEX|Nifty 50' : 'NSE_FO|' + (Number(c.id) >> 8)); private of = (k: string) => this.X.contracts.find(c => this.id(c) === k) ?? null; private name = (c: Contract) => `NIFTY ${c.kind === 'FUT' ? 'FUT' : c.K + ' ' + c.kind} ${c.exp!.slice(8)} ${MON[Number(c.exp!.slice(5, 7)) - 1]} ${c.exp!.slice(2, 4)}`;
  private row = (r: number[]) => [istText(r[0]).replace(' ', 'T') + '+05:30', ...r.slice(1), 0];
  rest(path: string, q: URLSearchParams, auth: string): Said {
    this.asked.push(path); const no = (status: number, errorCode: string, message: string): Said => ({ status, text: JSON.stringify({ status: 'error', errors: [{ errorCode, message }] }) }); if (auth !== 'Bearer ' + this.token) return no(401, 'UDAPI100050', 'Invalid token used to access API');
    const inst = (c: Contract) => ({ name: 'NIFTY', segment: 'NSE_FO', exchange: 'NSE', expiry: c.exp, instrument_key: this.id(c), trading_symbol: this.name(c), lot_size: 65, instrument_type: c.kind, underlying_symbol: 'NIFTY', strike_price: c.K, weekly: true }), P = path.split('/').map(decodeURIComponent);
    if (path === '/v2/option/contract') return good(this.X.contracts.filter(c => c.kind === 'CE' || c.kind === 'PE').map(inst)); if (path === '/v2/instruments/search') return good(this.X.contracts.filter(c => c.kind === q.get('instrument_types')).map(inst)); if (path === '/v3/feed/market-data-feed/authorize') return good({ authorized_redirect_uri: 'wss://wsfeeder-api.upstox.com/market-data-feeder/v3/upstox-developer-api/feeds?requestId=1&code=abc' });
    if (P[2] === 'historical-candle' && P[3] === 'NSE_INDEX|India VIX') return good({ candles: this.X.vixDays(P[7], P[6]).map(r => this.row([...r, 0])).reverse() });
    if (P[2] === 'historical-candle') { const today = dateIn(this.X.now()), intra = P[3] === 'intraday', c = this.of(P[intra ? 4 : 3]); if (!c) return no(400, 'UDAPI100011', 'Invalid Instrument key'); if (intra) return good({ candles: this.X.minutes(c, istTime(today + ' 00:00:00'), this.X.now()).map(this.row).reverse() }); const [, , , , unit, , to, from] = P, until = to < today ? to : next(today, -1); if (unit === 'minutes' && Date.parse(to) - Date.parse(from) > 31 * DAY) return no(400, 'UDAPI1148', 'Invalid date range'); return good({ candles: (unit === 'days' ? this.X.daily(from, until).map(r => this.row([...r, 0])) : this.X.minutes(c, istTime(from + ' 00:00:00'), istTime(until + ' 23:59:59')).map(this.row)).reverse() }); }
    if (path === '/v2/market-quote/quotes') { const out: Record<string, unknown> = {}, o = this.X.ohlc(); for (const k of (q.get('instrument_key') ?? '').split(',')) { const c = this.of(k); if (!c) continue; const px = this.X.px(c), g = this.X.gap(c), i = c.kind === 'IDX'; out[k.replace('|', ':')] = { ohlc: i ? { open: o.o, high: o.h, low: o.l, close: px } : { open: px, high: px, low: px, close: px }, depth: { buy: i ? [] : [{ quantity: 130, price: step(px - g / 2), orders: 2 }], sell: i ? [] : [{ quantity: 195, price: step(px - g / 2) + g, orders: 3 }] }, instrument_token: k, last_price: px, volume: this.X.vol(c), oi: this.X.oi(c), net_change: i ? px - o.prev : px * 0.03, last_trade_time: String(this.at()) }; } return good(out); }
    return no(404, 'UDAPI100060', 'Resource not Found.');
  }
  private at() { const [d, m] = this.X.place(this.X.now()); return istTime(d + ' 09:15:00') + Math.floor(m * 60) * 1000; }
  feed(keys: string[]): Uint8Array {
    const o = this.X.ohlc(), out: number[] = [...i64(1, 1)]; for (const k of keys) { const c = this.of(k); if (!c) continue; const px = this.X.px(c), g = this.X.gap(c), l = (cp: number) => [...f64(1, px), ...i64(2, this.at()), ...i64(3, 65), ...f64(4, cp)], day = (a: number, h: number, w: number) => msg(1, [...str(1, '1d'), ...f64(2, a), ...f64(3, h), ...f64(4, w), ...f64(5, px)]);
      out.push(...msg(2, [...str(1, k), ...msg(2, msg(2, c.kind === 'IDX' ? msg(2, [...msg(1, l(o.prev)), ...msg(2, day(o.o, o.h, o.l))]) : msg(1, [...msg(1, l(px * 0.97)), ...msg(2, msg(1, [...i64(1, 130), ...f64(2, step(px - g / 2)), ...i64(3, 195), ...f64(4, step(px - g / 2) + g)])), ...msg(4, day(px, px, px)), ...i64(6, this.X.vol(c)), ...f64(7, this.X.oi(c))])))])); } out.push(...i64(3, this.X.now())); return new Uint8Array(out);
  }
}
