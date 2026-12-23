// What the gatekeeper (server/Code.gs) uses from the Multiplayer code. Bundled into Code.gs as the global MAARG_MP by
// scripts/build-server.mjs, so the gatekeeper makes exactly the market the terminal shows and fills exactly as it prices.
export { DAY, DAY_STEPS, SPC, makeDayTape, mpClock, decodeSteps, encodeSteps, barsOf, dateOfDay, dayIndex, tradingOnOrAfter, isTradingDay, nextTradingDay, tradingBefore, istNow } from './tape';
export { MpMarket, advance, equity, accountOf, newMpAccount, kOf, sOf, available, ikey } from './fills';
export { historyTail } from './history';
export { place, cancelOrder, closePos, stateOf } from '../sim/paper';
/** Competitions with a live market (0.30.0, gatekeeper 4). */
export { Keeper } from '../arena/keeper';
/** Where the clock changes of a market's time zone come from: the gatekeeper gives Google's time zone database (0.44.0). */
export { zoneSource } from '../markets';
export const MP_VERSION = 3;
