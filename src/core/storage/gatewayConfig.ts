// The Web app link of the user's gatekeeper (Google Apps Script, see server/Code.gs).
// Not a secret: the gatekeeper returns nothing without the user's ID and password.
// Empty until the gatekeeper is deployed; until then the sign-in page asks for the link once per device.
export const GATEWAY_URL = '';
