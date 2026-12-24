// What the search bar finds (0.53.0): the real charts that TradingView's free widget shows, and an option of NIFTY written in words ("24100 pe", "atm ce", "24500 call 30 dec").
// Every name in the list was opened in the widget on 24 Dec 2026 and showed its prices (Fact). NSE does not let that widget show its prices: NIFTY, BANKNIFTY, NSE shares and
// MCX commodities are not in it. They stand in the list so that whoever looks for them reads why, and what can be done.
export type Fresh = 'live' | 'late' | 'day' | 'none';
export type Group = 'Indices' | 'Commodities' | 'Forex' | 'Crypto' | 'US shares' | 'Indian shares';
export interface Instrument { /** as TradingView calls it */ id: string; name: string; full: string; group: Group; fresh: Fresh; /** other words it is looked for with */ also: string }
/** How old its prices are, in words. */
export const FRESH: Record<Fresh, string> = { live: 'live', late: '15 min late', day: 'day candles, end of day', none: 'needs a broker' };

const list = (group: Group, fresh: Fresh, l: [id: string, name: string, full: string, also?: string][]): Instrument[] => l.map(([id, name, full, also]) => ({ id, name, full, group, fresh, also: also ?? '' }));
export const INSTRUMENTS: Instrument[] = [
  ...list('Indices', 'live', [['OANDA:NAS100USD', 'NAS100', 'Nasdaq 100', 'us100 ustec nasdaq nq nas'], ['OANDA:SPX500USD', 'S&P 500', 'US 500', 'spx us500 sp500 es snp'], ['OANDA:US30USD', 'US30', 'Dow Jones, Wall Street 30', 'dow djia dji ym'], ['OANDA:US2000USD', 'US2000', 'Russell 2000', 'rut rty'], ['OANDA:DE30EUR', 'GER30', 'DAX, Germany', 'dax ger40 de40 de30'], ['OANDA:UK100GBP', 'UK100', 'FTSE 100', 'ftse'], ['OANDA:JP225USD', 'JP225', 'Nikkei 225, Japan', 'nikkei jpn225'], ['OANDA:HK33HKD', 'HK33', 'Hong Kong', 'hang seng hsi hk50']]),
  ...list('Indices', 'day', [['BSE:SENSEX', 'SENSEX', 'BSE Sensex', 'bse sensex 30']]),
  ...list('Indices', 'none', [['NSE:NIFTY', 'NIFTY 50', 'NSE, real prices', 'nifty nifty50 real nifty nse'], ['NSE:BANKNIFTY', 'BANKNIFTY', 'Nifty Bank, NSE', 'bank nifty niftybank'], ['NSE:CNXFINANCE', 'FINNIFTY', 'Nifty Financial Services, NSE', 'fin nifty cnxfinance'], ['NSE:INDIAVIX', 'INDIA VIX', 'NSE', 'vix volatility']]),
  ...list('Commodities', 'live', [['OANDA:XAUUSD', 'Gold', 'XAUUSD, one ounce in $', 'xau xauusd sona goldspot'], ['OANDA:XAGUSD', 'Silver', 'XAGUSD, one ounce in $', 'xag xagusd chandi'], ['OANDA:WTICOUSD', 'Crude oil', 'WTI, one barrel in $', 'wti usoil crudeoil cl oil'], ['OANDA:BCOUSD', 'Brent oil', 'Brent, one barrel in $', 'ukoil brent crude'], ['OANDA:NATGASUSD', 'Natural gas', 'in $', 'natgas ng naturalgas'], ['OANDA:XCUUSD', 'Copper', 'one pound in $', 'xcu xcuusd hg tamba']]),
  ...list('Commodities', 'none', [['MCX:CRUDEOIL1!', 'MCX crude oil', 'MCX, in ₹', 'mcx crudeoil'], ['MCX:GOLD1!', 'MCX gold', 'MCX, in ₹', 'mcx goldm sona']]),
  ...list('Forex', 'live', [['OANDA:EURUSD', 'EURUSD', 'Euro in $', 'eu fiber'], ['OANDA:GBPUSD', 'GBPUSD', 'British pound in $', 'gu cable'], ['OANDA:USDJPY', 'USDJPY', 'US dollar in yen', 'uj'], ['OANDA:GBPJPY', 'GBPJPY', 'British pound in yen', 'gj'], ['OANDA:EURJPY', 'EURJPY', 'Euro in yen', 'ej'], ['OANDA:AUDUSD', 'AUDUSD', 'Australian dollar in $', 'au aussie'], ['OANDA:USDCAD', 'USDCAD', 'US dollar in Canadian dollars', 'uc loonie'], ['OANDA:USDCHF', 'USDCHF', 'US dollar in Swiss francs', 'swissy'], ['FX_IDC:USDINR', 'USDINR', 'US dollar in ₹', 'dollar rupee rupya'], ['FX_IDC:EURINR', 'EURINR', 'Euro in ₹', 'euro rupee'], ['FX_IDC:GBPINR', 'GBPINR', 'British pound in ₹', 'pound rupee']]),
  ...list('Crypto', 'live', [['BITSTAMP:BTCUSD', 'BTCUSD', 'Bitcoin', 'btc bitcoin xbt btcusdt'], ['BITSTAMP:ETHUSD', 'ETHUSD', 'Ethereum', 'eth ether ethusdt'], ['COINBASE:SOLUSD', 'SOLUSD', 'Solana', 'sol solusdt'], ['BITSTAMP:XRPUSD', 'XRPUSD', 'XRP', 'ripple xrpusdt'], ['BINANCE:BNBUSDT', 'BNBUSDT', 'BNB', 'binance coin'], ['BINANCE:DOGEUSDT', 'DOGEUSDT', 'Dogecoin', 'doge']]),
  ...list('US shares', 'late', [['NASDAQ:AAPL', 'AAPL', 'Apple'], ['NASDAQ:NVDA', 'NVDA', 'Nvidia'], ['NASDAQ:MSFT', 'MSFT', 'Microsoft'], ['NASDAQ:AMZN', 'AMZN', 'Amazon'], ['NASDAQ:GOOGL', 'GOOGL', 'Alphabet, Google', 'goog'], ['NASDAQ:META', 'META', 'Meta, Facebook', 'fb'], ['NASDAQ:TSLA', 'TSLA', 'Tesla'], ['NASDAQ:AMD', 'AMD', 'Advanced Micro Devices'], ['NASDAQ:NFLX', 'NFLX', 'Netflix'], ['NASDAQ:QQQ', 'QQQ', 'Nasdaq 100 fund'], ['AMEX:SPY', 'SPY', 'S&P 500 fund']]),
  ...list('Indian shares', 'day', [['BSE:RELIANCE', 'RELIANCE', 'Reliance Industries', 'ril'], ['BSE:HDFCBANK', 'HDFCBANK', 'HDFC Bank'], ['BSE:ICICIBANK', 'ICICIBANK', 'ICICI Bank'], ['BSE:SBIN', 'SBIN', 'State Bank of India', 'sbi'], ['BSE:AXISBANK', 'AXISBANK', 'Axis Bank'], ['BSE:KOTAKBANK', 'KOTAKBANK', 'Kotak Mahindra Bank'], ['BSE:TCS', 'TCS', 'Tata Consultancy Services'], ['BSE:INFY', 'INFY', 'Infosys'], ['BSE:HCLTECH', 'HCLTECH', 'HCL Technologies'], ['BSE:WIPRO', 'WIPRO', 'Wipro'], ['BSE:TECHM', 'TECHM', 'Tech Mahindra'], ['BSE:ITC', 'ITC', 'ITC'], ['BSE:HINDUNILVR', 'HINDUNILVR', 'Hindustan Unilever', 'hul'], ['BSE:LT', 'LT', 'Larsen & Toubro', 'l&t'], ['BSE:BHARTIARTL', 'BHARTIARTL', 'Bharti Airtel', 'airtel'],
    ['BSE:MARUTI', 'MARUTI', 'Maruti Suzuki'], ['BSE:M_M', 'M&M', 'Mahindra & Mahindra'], ['BSE:BAJAJ_AUTO', 'BAJAJ-AUTO', 'Bajaj Auto'], ['BSE:TMPV', 'TMPV', 'Tata Motors Passenger Vehicles', 'tatamotors'], ['BSE:TATASTEEL', 'TATASTEEL', 'Tata Steel'], ['BSE:JSWSTEEL', 'JSWSTEEL', 'JSW Steel'], ['BSE:SUNPHARMA', 'SUNPHARMA', 'Sun Pharma'], ['BSE:DRREDDY', 'DRREDDY', 'Dr Reddy’s'], ['BSE:CIPLA', 'CIPLA', 'Cipla'], ['BSE:BAJFINANCE', 'BAJFINANCE', 'Bajaj Finance'], ['BSE:BAJAJFINSV', 'BAJAJFINSV', 'Bajaj Finserv'], ['BSE:ADANIENT', 'ADANIENT', 'Adani Enterprises'], ['BSE:ADANIPORTS', 'ADANIPORTS', 'Adani Ports'], ['BSE:NTPC', 'NTPC', 'NTPC'], ['BSE:POWERGRID', 'POWERGRID', 'Power Grid'], ['BSE:ONGC', 'ONGC', 'Oil & Natural Gas Corp.'], ['BSE:COALINDIA', 'COALINDIA', 'Coal India'],
    ['BSE:ASIANPAINT', 'ASIANPAINT', 'Asian Paints'], ['BSE:TITAN', 'TITAN', 'Titan'], ['BSE:ULTRACEMCO', 'ULTRACEMCO', 'UltraTech Cement'], ['BSE:NESTLEIND', 'NESTLEIND', 'Nestle India'], ['BSE:ETERNAL', 'ETERNAL', 'Eternal, Zomato', 'zomato']])
];
export const instrument = (id: string | null | undefined) => INSTRUMENTS.find(x => x.id === id) ?? null;
/** What stands in the search before anything is typed, beside his own favourites. */
export const POPULAR = ['OANDA:NAS100USD', 'OANDA:XAUUSD', 'BITSTAMP:BTCUSD', 'OANDA:EURUSD', 'FX_IDC:USDINR', 'NSE:NIFTY'];

const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9&]+/g, ''), wordsOf = (s: string) => s.toLowerCase().split(/[^a-z0-9&]+/).filter(Boolean);
/** How well a text fits what was typed: 0 not at all, 100 its very name. Every typed word has to be found. */
export function fits(q: string, name: string, more = ''): number {
  const f = flat(q); if (!f) return 1; const n = flat(name), W = [...wordsOf(name), ...wordsOf(more)]; if (n === f) return 100; if (W.includes(f)) return 90; if (n.startsWith(f)) return 80;
  const one = (w: string) => (W.includes(w) || n === w ? 70 : W.some(x => x.startsWith(w)) ? 60 : w.length >= 3 && (n.includes(w) || W.some(x => x.includes(w))) ? 40 : 0), all = wordsOf(q).map(one); return all.length && all.every(x => x) ? Math.min(...all) : f.length >= 3 && flat(more).includes(f) ? 30 : 0;
}
/** The instruments that fit, the best first; among equals those with fresher prices. */
export function findInstruments(q: string, most = 8): Instrument[] {
  const age: Record<Fresh, number> = { live: 0, late: 1, day: 2, none: 3 }; return INSTRUMENTS.map((x, i) => ({ x, i, s: fits(q, x.name, `${x.full} ${x.also} ${x.id.split(':')[1]}`) })).filter(a => a.s > 0).sort((a, b) => b.s - a.s || age[a.x.fresh] - age[b.x.fresh] || a.i - b.i).slice(0, most).map(a => a.x);
}
/** Something typed that looks like a symbol of TradingView and is not in the list: "ADAUSD", "COINBASE:ADAUSD", "NASDAQ:PLTR". */
export const asSymbol = (q: string) => { const s = q.trim().toUpperCase(); return /^([A-Z0-9_]{2,15}:)?[A-Z0-9][A-Z0-9_.&!-]{1,19}$/.test(s) && /[A-Z]/.test(s) ? s : null; };

// ---------------------------------------------------------------- an option in words
export interface OptionAsk { /** null: at the money */ K: number | null; types: ('CE' | 'PE')[]; /** what was typed about the expiry, in small letters: "30 dec", "dec" */ exp: string }
/** "24100 pe" · "nifty 24100pe" · "24500 call 30 dec" · "atm ce" · "24100". null: it does not name an option. */
export function readOption(q: string): OptionAsk | null {
  let s = ' ' + q.toLowerCase().replace(/[,₹]/g, '').replace(/(\d)(ce|pe|call|put)\b/g, '$1 $2').replace(/\bnifty(50)?\b/g, ' ').replace(/\s+/g, ' ') + ' '; const take = (r: RegExp) => { const m = r.exec(s); if (m) s = s.replace(r, ' '); return m; };
  const ce = take(/ (ce|call|calls) /), pe = take(/ (pe|put|puts) /), atm = take(/ (atm|at the money) /), k = take(/ (\d{4,6}) /); if (!k && !atm && !ce && !pe) return null; const rest = s.replace(/\b(option|options|opt|strike|exp|expiry|sim)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (rest && !/^(\d{1,2}( ?[a-z]{3,9})?|[a-z]{3,9}( \d{1,2})?|weekly|monthly)$/.test(rest)) return null; if (/^[a-z]/.test(rest) && !/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|weekly|monthly)/.test(rest)) return null;
  return { K: k ? Number(k[1]) : null, types: ce && !pe ? ['CE'] : pe && !ce ? ['PE'] : ['CE', 'PE'], exp: rest.replace(/(\d)([a-z])/, '$1 $2') };
}
/** Whether an expiry ("30 Dec (W)") is the one that was typed: "30 dec", "30", "dec", "weekly". */
export function expiryFits(label: string, typed: string): boolean {
  if (!typed) return true; const l = label.toLowerCase(), m = /(\d{1,2}) ([a-z]{3})/.exec(l); if (typed === 'monthly') return /\(m\)/.test(l); if (typed === 'weekly') return /\(w\)/.test(l); if (!m) return false;
  const d = /\d{1,2}/.exec(typed)?.[0], mo = /[a-z]{3}/.exec(typed)?.[0]; return (!d || Number(d) === Number(m[1])) && (!mo || mo === m[2]);
}
