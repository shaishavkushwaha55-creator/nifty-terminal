import type { PastMarket } from '../src/core/past/market';
/** India VIX as the candles suggest it, at the end of a day of a file. */
export const vixLike = (mk: PastMarket, d: number) => mk.vixLike(d) * 100;
