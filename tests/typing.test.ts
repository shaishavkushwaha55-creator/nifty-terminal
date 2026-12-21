import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

// 0.26.3: Settings and Master Control lost most of what was typed. Their windows took the focus in an effect that depended on
// onClose, which is a new function at every redraw of the terminal (several times a second while the market runs).
// The windows share useDialog (src/app/inputs.tsx) now; this keeps the old pattern from coming back anywhere.
const dir = new URL('../src/app/', import.meta.url);
const files = readdirSync(dir).filter(f => f.endsWith('.tsx') || f.endsWith('.ts')).map(f => ({ f, s: readFileSync(new URL(f, dir), 'utf8') }));
/** Every effect: its body and the list of what it depends on. */
const effects = (s: string) => [...s.matchAll(/use(?:Layout)?Effect\(\(\) => \{([\s\S]*?)\}, \[([^\]]*)\]\)/g)].map(m => ({ body: m[1], deps: m[2].split(',').map(x => x.trim()).filter(Boolean) }));

describe('typing (0.26.3)', () => {
  it('no effect that moves the focus runs again because the terminal was redrawn', () => {
    const seen: string[] = [], bad: string[] = [];
    for (const { f, s } of files) for (const e of effects(s)) if (/\.focus\??\.?\(/.test(e.body)) { seen.push(f); if (e.deps.some(d => /^on[A-Z]/.test(d) || /items|tickKey|children/.test(d))) bad.push(`${f}: [${e.deps.join(', ')}]`); }
    expect(bad).toEqual([]);
    expect(seen).toContain('inputs.tsx');                          // the check does find the shared window code
  });
  it('every window (aria-modal) takes the focus through useDialog, once', () => {
    const own = files.filter(({ s }) => /\saria-modal="true"/.test(s) && !/useDialog/.test(s)).map(x => x.f);
    expect(own).toEqual([]);
  });
  it('a number box never writes the saved number back while someone types in it', () => {
    // <input type="number" value={saved}> with a range check in onChange cannot be emptied; NumBox keeps the typed text
    const bad = files.filter(({ f }) => f !== 'inputs.tsx').flatMap(({ f, s }) => [...s.matchAll(/<input\b[\s\S]*?\/>/g)].map(m => m[0]).filter(t => /type="number"/.test(t) && /onChange=\{e => \{ const v = Number/.test(t)).map(t => f + ': ' + t.slice(0, 80)));
    expect(bad).toEqual([]);
  });
});
