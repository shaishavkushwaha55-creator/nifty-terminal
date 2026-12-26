// The market code runs on the player's device, in the gatekeeper on Google and on the live server. What only a device needs stands in it between the lines
// "// [device" and "// device]" (0.66.0): it is left out of the files of the servers. So a change of such a part does not change them, and nothing has to be deployed there.
import { readFileSync } from 'node:fs';

export const forServers = text => text.replace(/^[ \t]*\/\/ \[device\b[^\n]*\n[\s\S]*?^[ \t]*\/\/ device\][^\n]*\n/gm, '');
/** For rolldown: reads the sources without those parts. */
export const deviceParts = { name: 'device-parts', load(id) { if (!/\/src\/.*\.ts$/.test(id)) return null; const text = readFileSync(id, 'utf8'); return text.includes('// [device') ? { code: forServers(text), moduleType: 'ts' } : null; } };
/** The file as it is now when its code did not change: its build number says when the code changed, and Cloudflare puts a file online again whenever it is another one. */
export const sameCode = (was, now) => { const bare = t => t.replace(/^\/\/ build .*$/m, ''); return bare(was) === bare(now) ? was : now; };
