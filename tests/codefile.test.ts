import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'acorn';
import { GATEWAY_URL, LIVE_URL } from '../src/core/storage/gatewayConfig';

describe('the gatekeeper file served next to the website (0.26.1)', () => {
  it('docs/Code.gs.txt is server/Code.gs (the "Copy the new Code.gs" button copies it)', () => {
    const a = readFileSync('server/Code.gs', 'utf8'), b = readFileSync('docs/Code.gs.txt', 'utf8');
    expect(b === a).toBe(true);
    expect(a.length > 50_000 && a.includes('MAARG_MP') && a.includes('function doPost')).toBe(true);     // what the window checks before copying
  });
  it('uses only syntax that Google\'s script editor accepts (ES2017: no class fields, no ?. or ??)', () => {
    expect(() => parse(readFileSync('server/Code.gs', 'utf8'), { ecmaVersion: 2017, sourceType: 'script' })).not.toThrow();
    expect(() => parse('var A = class { start; };', { ecmaVersion: 2017 })).toThrow();       // what stopped the first paste
  });
});

describe('the live server\'s file (0.49.0)', () => {
  it('cloud/worker.js is what the source gives now, holds no secret and knows this website', () => {
    const to = join(tmpdir(), `worker-${process.pid}.js`); execFileSync('node', ['scripts/build-live.mjs'], { env: { ...process.env, OUT: to } }); const now = readFileSync('cloud/worker.js', 'utf8'); expect(readFileSync(to, 'utf8') === now).toBe(true);      // else: npm run build:live
    const conf = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, '')) as { main: string; vars: Record<string, string>; no_bundle: boolean }; expect(conf.main).toBe('cloud/worker.js'); expect(conf.no_bundle).toBe(true); expect(Object.keys(conf.vars).sort()).toEqual(['GATE', 'SITES']); expect(conf.vars.SITES).toContain('https://shaishavkushwaha55-creator.github.io');
    expect(new URL(LIVE_URL).hostname.split('.')[0]).toBe((conf as unknown as { name: string }).name); expect(LIVE_URL).toBe(new URL(LIVE_URL).origin); expect(LIVE_URL).toMatch(/^https:.*\.workers\.dev$/); expect(conf.vars.GATE).toBe(GATEWAY_URL);      // the website, the live server and the gatekeeper know each other
    expect(now).toMatch(/^\/\/ MAARG live server/); for (const w of ['GATE_PEPPER', 'liveKey_', 'sk-', 'BEGIN PRIVATE']) expect(now).not.toContain(w);
  });
});
