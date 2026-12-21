import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'acorn';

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
