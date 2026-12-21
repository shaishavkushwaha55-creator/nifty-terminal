// Builds server/Code.gs, the one file to paste into Google Apps Script: the gatekeeper (server/gatekeeper.gs) and,
// after it, the Multiplayer market code from src/core/mp bundled as the global MAARG_MP.
// Run: npm run build:server   (the tests check that Code.gs is up to date)
import { rolldown } from 'rolldown';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const root = resolve(new URL('..', import.meta.url).pathname);
const bundle = await rolldown({ input: resolve(root, 'src/core/mp/server.ts'), platform: 'neutral', logLevel: 'warn' });
const { output } = await bundle.generate({ format: 'iife', name: 'MAARG_MP' });
const chunk = output[0];
const inputs = ['server/gatekeeper.gs', ...chunk.moduleIds.map(id => relative(root, id)).filter(p => !p.startsWith('\0'))].sort();
const hash = createHash('sha256');
for (const p of inputs) hash.update(p + '\n' + readFileSync(resolve(root, p), 'utf8') + '\n');
const stamp = hash.digest('hex').slice(0, 16);
const gate = readFileSync(resolve(root, 'server/gatekeeper.gs'), 'utf8');
const out = gate.trimEnd() + '\n\n'
  + '// ======================================================================================================\n'
  + '// Multiplayer market code (generated from src/core/mp by scripts/build-server.mjs; do not edit here).\n'
  + `// build ${stamp} from: ${inputs.join(', ')}\n`
  + '// ======================================================================================================\n'
  + chunk.code.trimEnd() + '\n';
writeFileSync(resolve(root, 'server/Code.gs'), out);
console.log(`server/Code.gs: ${out.length} characters, build ${stamp}`);
