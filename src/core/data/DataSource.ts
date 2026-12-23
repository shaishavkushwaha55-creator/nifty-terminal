// DataSource plug: terminal ka UI sirf is interface se baat karta hai.
// Teen plug banenge: SimSource (Phase 1, ab), FileSource (saved history), KiteSource (Phase 7).
// UI ko pata nahi hona chahiye ki data sim se aa raha hai ya Kite se.

export type Env = 'SIM' | 'REAL';
export type { TF as Timeframe } from '../../chart/timeframes';
import type { TF as Timeframe } from '../../chart/timeframes';

export interface Bar { g: number; d: number; m: number; o: number; h: number; l: number; c: number; v: number; hist?: boolean }
export type MarketState = 'open' | 'closed';
export interface Tick {
  spot: number; time: string; date: string; live: boolean;
  clock?: string;          // HH:MM:SS
  market?: MarketState;    // 'closed' after 15:30 until the next session starts
}
export interface OptionRow { K: number; ce: OptionQuote; pe: OptionQuote }
export interface OptionQuote { ltp: number; bid: number; ask: number; iv?: number; delta?: number; gamma?: number; theta?: number; vega?: number; /** time to expiry in years (0.19.0) */ T?: number; /** lots traded today (0.42.0) */ v?: number }
export interface OptionChain { spot: number; atm: number; expiry: string; rows: OptionRow[] }
export interface OrderRequest {
  instrument: { type: 'FUT' } | { type: 'CE' | 'PE'; strike: number; expiry: number };
  side: 1 | -1; lots: number; type: 'MKT' | 'LMT' | 'SL';
  price?: number; trigger?: number; source?: string;
  /** Exit orders placed when the entry fills: premium levels, or NIFTY levels (spot). */
  bracket?: { target?: number; stop?: number; niftyTarget?: number; niftyStop?: number };
  /** A market order whose target and stop were given in points or money: the price they were counted from. In a competition the price may move before the order
   *  arrives; they keep their distance from the real fill (0.44.0). */
  from?: number;
}
export interface OrderResult { ok: boolean; message: string | null }
export interface Position { key: string; name: string; qty: number; avg: number; realised: number }
export interface Balance { available: number; asOf: string; source: 'paper' | 'kite' }

export interface DataSource {
  readonly kind: 'sim' | 'file' | 'kite';
  readonly env: Env;
  getHistory(tf: Timeframe): Bar[];
  subscribe(onTick: (t: Tick) => void): () => void;   // wapas deta hai: band karne ka function
  getOptionChain(width?: number): OptionChain;
  placeOrder(o: OrderRequest): OrderResult;
  getPositions(): Position[];
  getBalance(): Balance | null;                         // Kite na juda ho to null
}
