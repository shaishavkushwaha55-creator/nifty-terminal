// Builds cloud/worker.js, the live server for Cloudflare (src/live/worker.ts with the market code of the terminal). Cloudflare takes this file as it is (wrangler.jsonc: no_bundle).
// Run: npm run build:live   (the tests check that the file is up to date)
import { rolldown } from 'rolldown';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { deviceParts, sameCode } from './device.mjs';

const root = resolve(new URL('..', import.meta.url).pathname), bundle = await rolldown({ input: resolve(root, 'src/live/worker.ts'), platform: 'neutral', external: ['cloudflare:workers'], plugins: [deviceParts], logLevel: 'warn' }), { output } = await bundle.generate({ format: 'esm', comments: false }), chunk = output[0];
const inputs = ['scripts/build-live.mjs', ...chunk.moduleIds.map(id => relative(root, id)).filter(p => !p.startsWith('\0'))].sort(), hash = createHash('sha256'); for (const p of inputs) hash.update(p + '\n' + readFileSync(resolve(root, p), 'utf8') + '\n');
const stamp = hash.digest('hex').slice(0, 16), file = resolve(root, 'cloud/worker.js'), out = sameCode(existsSync(file) ? readFileSync(file, 'utf8') : '', `// MAARG live server for Cloudflare. Generated from src/live and src/core by scripts/build-live.mjs; do not edit here.\n// build ${stamp}\n${chunk.code.trimEnd()}\n`);
const to = resolve(root, process.env.OUT ?? 'cloud/worker.js'); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, out); console.log(`cloud/worker.js: ${out.length} characters, build ${/^\/\/ build (\S+)/m.exec(out)[1]}`);
