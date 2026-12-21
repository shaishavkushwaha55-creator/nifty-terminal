// What the gatekeeper (server/Code.gs) uses from the Multiplayer code. Bundled into Code.gs as the global MAARG_MP by
// scripts/build-server.mjs, so the gatekeeper makes exactly the market the terminal shows.
export { DAY, DAY_STEPS, SPC, makeDayTape, mpClock, decodeSteps, encodeSteps, barsOf, dateOfDay, dayIndex, tradingOnOrAfter, isTradingDay, nextTradingDay, tradingBefore, istNow } from './tape';
export const MP_VERSION = 1;
