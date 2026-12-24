// What this server knows of each broker (0.57.0): how its owner logs in there, and which questions may be asked. Every question is a way to read. There is none that places,
// changes or cancels an order. A screen names what it wants ("candles") and never an address: the addresses are written here. A new broker is one more entry in SERVERS, and
// one file on the side of the screen (src/core/broker). Written from the brokers' own documents and client libraries of December 2026.
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Keys = Record<string, string>;
/** An open session at a broker. */
export interface Session { /** the broker's key to the data */ t: string; /** when it ends, ms */ x: number; /** the client's number there, and his name */ u: string; n: string }
export interface Call { url: string; method: 'GET' | 'POST' | 'DELETE'; headers: Record<string, string>; body?: string }
export interface Server {
  /** What he types in, once, and how each of it must look. */
  fields: Record<string, RegExp>;
  /** The one of them that is no secret: its beginning is shown, so that he knows which one is here. */
  shown?: string;
  /** What he typed in is a session by itself: it lasts for months and needs no login. */
  lasting?(k: Keys, now: number): Session | null;
  /** Otherwise: the broker's own login page, what the answer is called that it sends back, and how that becomes a session. */
  login?: { page(k: Keys, state: string, back: string): string; code: string; trade(k: Keys, code: string, back: string, sha: (text: string) => Promise<string>): Promise<Call>; opened(a: any, now: number): Session | null; leave(k: Keys, s: Session): Call; /** what the broker's words mean for him, when they are not plain (0.57.1) */ plain?(words: string): string | null };
  /** A question without any key, only to see whether the broker answers this server at all: he should know that before he pays for anything. */
  knock: Call;
  /** A question for data. null: there is no such question, or its words are wrong. */
  ask(k: Keys, s: Session, what: string, q: Record<string, unknown>): Call | null;
  /** The live prices: the address of the stream, or (found) a question whose answer holds that address. */
  stream(k: Keys, s: Session): Call; found?(a: any): string | null;
}

const enc = encodeURIComponent, DAY = 86_400_000, IST = 330 * 60_000, AGENT = 'Mozilla/5.0 (compatible; MAARG personal terminal)';
/** The next time it is this hour in India. */
export const nextHour = (now: number, hour: number) => { const d = now + IST, day = Math.floor(d / DAY) * DAY, at = day + hour * 3_600_000; return (at > d ? at : at + DAY) - IST; };
const is = (v: unknown, r: RegExp): v is string => typeof v === 'string' && r.test(v), DATE = /^\d{4}-\d\d-\d\d$/, TIME = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/;
const names = (v: unknown, r: RegExp, most: number): string[] | null => (Array.isArray(v) && v.length > 0 && v.length <= most && v.every(x => is(x, r)) ? v as string[] : null);
/** What a token of three parts says about itself (it is not checked here: its own broker does that with every question). */
const inside = (jwt: string): any => { try { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))); } catch { return null; } };

// ---------------------------------------------------------------- Zerodha: Kite Connect 3 (kite.trade/docs/connect/v3, client library kiteconnect 5.3.0)
const KITE = 'https://api.kite.trade';
const zerodha: Server = {
  fields: { key: /^[A-Za-z0-9]{8,40}$/, secret: /^[A-Za-z0-9]{16,80}$/ }, shown: 'key',
  login: {
    page: (k, state) => `https://kite.zerodha.com/connect/login?v=3&api_key=${enc(k.key)}&redirect_params=${enc('state=' + state)}`, code: 'request_token',
    trade: async (k, code, _back, sha) => ({ url: KITE + '/session/token', method: 'POST', headers: { 'X-Kite-Version': '3', 'User-Agent': AGENT, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `api_key=${enc(k.key)}&request_token=${enc(code)}&checksum=${await sha(k.key + code + k.secret)}` }),
    opened: (a, now) => (a?.data?.access_token ? { t: String(a.data.access_token), x: nextHour(now, 6), u: String(a.data.user_id ?? ''), n: String(a.data.user_name ?? a.data.user_shortname ?? '') } : null),      // by regulation it ends at 6 in the morning
    leave: (k, s) => ({ url: `${KITE}/session/token?api_key=${enc(k.key)}&access_token=${enc(s.t)}`, method: 'DELETE', headers: { 'X-Kite-Version': '3', 'User-Agent': AGENT } }),
    plain: w => (/checksum/i.test(w) ? 'The API secret does not belong to this API key. Copy it once more from your app at Zerodha.' : /api_key/i.test(w) ? 'Zerodha does not know this API key. Copy it once more from your app there.' : null)
  },
  knock: { url: KITE + '/user/profile', method: 'GET', headers: { 'X-Kite-Version': '3', 'User-Agent': AGENT } },
  ask(k, s, what, q) {
    const get = (path: string): Call => ({ url: KITE + path, method: 'GET', headers: { 'X-Kite-Version': '3', 'User-Agent': AGENT, Authorization: `token ${k.key}:${s.t}` } });
    switch (what) {
      case 'list': return is(q.x, /^(NSE|NFO|BSE|BFO)$/) ? get('/instruments/' + q.x) : null;
      case 'candles': return is(q.k, /^\d{1,12}$/) && is(q.i, /^(minute|day|(3|5|10|15|30|60)minute)$/) && is(q.from, TIME) && is(q.to, TIME) ? get(`/instruments/historical/${q.k}/${q.i}?from=${enc(q.from)}&to=${enc(q.to)}&oi=1`) : null;
      case 'quotes': { const l = names(q.k, /^([A-Z]{2,6}:[A-Za-z0-9 &.-]{1,40}|\d{1,12})$/, 250); return l ? get('/quote?' + l.map(x => 'i=' + enc(x)).join('&')) : null; }
      case 'trades': return get('/trades'); case 'orders': return get('/orders'); case 'positions': return get('/portfolio/positions'); case 'funds': return get('/user/margins'); case 'me': return get('/user/profile');
    }
    return null;
  },
  stream: (k, s) => ({ url: `https://ws.kite.trade/?api_key=${enc(k.key)}&access_token=${enc(s.t)}`, method: 'GET', headers: { 'X-Kite-Version': '3', 'User-Agent': AGENT } })
};

// ---------------------------------------------------------------- Upstox (upstox.com/developer/api-documentation, client library upstox-js-sdk 2.33.0)
// Its "Analytics token" is made for this: it can only read, lasts a year and costs nothing. MAARG asks for that one and for no other, so there is no login here.
const UP = 'https://api.upstox.com', KEY = /^[A-Z]{2,4}_[A-Z]{2,6}\|[A-Za-z0-9 &.-]{1,40}$/;
const upstox: Server = {
  fields: { token: /^[\w.~+/=-]{40,4000}$/ },      // its page does not say what the token looks like: long, without spaces. The number of an app, 36 letters and digits, is none (0.57.1)
  lasting: (k, now) => { const a = inside(k.token), x = Number(a?.exp) * 1000 || now + 365 * DAY; return x > now ? { t: k.token, x, u: String(a?.sub ?? ''), n: '' } : null; },      // it says itself when it ends, or it lasts the year that Upstox promises
  knock: { url: UP + '/v2/user/profile', method: 'GET', headers: { Accept: 'application/json', 'User-Agent': AGENT } },
  ask(_k, s, what, q) {
    const get = (path: string): Call => ({ url: UP + path, method: 'GET', headers: { Accept: 'application/json', 'User-Agent': AGENT, Authorization: 'Bearer ' + s.t } });
    switch (what) {
      case 'contracts': return is(q.k, KEY) ? get('/v2/option/contract?instrument_key=' + enc(q.k)) : null;
      case 'find': return is(q.q, /^[A-Za-z0-9 &.-]{1,40}$/) && is(q.type, /^(FUT|CE|PE)$/) ? get(`/v2/instruments/search?query=${enc(q.q)}&exchanges=NSE&segments=FO&instrument_types=${q.type}&records=30`) : null;
      case 'candles': return is(q.k, KEY) && is(q.i, /^(minutes|days)$/) && is(q.from, DATE) && is(q.to, DATE) ? get(`/v3/historical-candle/${enc(q.k)}/${q.i}/1/${q.to}/${q.from}`) : null;
      case 'today': return is(q.k, KEY) ? get(`/v3/historical-candle/intraday/${enc(q.k)}/minutes/1`) : null;
      case 'quotes': { const l = names(q.k, KEY, 250); return l ? get('/v2/market-quote/quotes?instrument_key=' + l.map(enc).join(',')) : null; }
    }
    return null;
  },
  stream: (_k, s) => ({ url: UP + '/v3/feed/market-data-feed/authorize', method: 'GET', headers: { Accept: 'application/json', 'User-Agent': AGENT, Authorization: 'Bearer ' + s.t } }),
  found: a => { const u = String(a?.data?.authorized_redirect_uri ?? a?.data?.authorizedRedirectUri ?? ''); return /^wss:\/\/[a-z0-9.-]+\.upstox\.com\//.test(u) ? u : null; }
};

export const SERVERS: Record<string, Server> = { zerodha, upstox };
