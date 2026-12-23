// The Web app link of the user's gatekeeper (Google Apps Script, see server/Code.gs).
// Not a secret: the gatekeeper returns nothing without the user's ID and password.
// Deployed 20 Dec 2026 from the account that owns NIFTY_Terminal_Data ("Gatekeeper v1").
export const GATEWAY_URL = 'https://script.google.com/macros/s/AKfycbzJ2-3swmQPcTwt1rWrQARGuk9wsLyBIhY41-OLnVYpa1_6vHQ9x9KFUALIxcV61epa/exec';
/** The live server for competitions (src/live), online at Cloudflare since 24 Dec 2026: the address that Master Control → Live server has ready for Connect. Not a secret: nobody gets in without a ticket from the gatekeeper. */
export const LIVE_URL = 'https://maarg-live.shaishavkushwaha55.workers.dev';
