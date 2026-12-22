// The terminal's sounds as five files beside the page (public/s/*.pack): one for each set, so that a player loads only what he hears.
//   node scripts/sounds.mjs pack <folder with the MP3s>     makes the packs (the set is the first part of a file's name)
//   node scripts/sounds.mjs unpack <empty folder>           writes the MP3s back
// A pack: 4 bytes with the length of the list (little endian), the list as JSON { name: [start, length] }, then the MP3s one after the other.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [, , what, dir] = process.argv, OUT = new URL('../public/s/', import.meta.url).pathname;
if (!dir || (what !== 'pack' && what !== 'unpack')) { console.error('pack <folder> or unpack <folder>'); process.exit(1); }
if (what === 'pack') {
  const sets = new Map(); for (const f of readdirSync(dir).filter(x => x.endsWith('.mp3')).sort()) { const s = f.split('-')[0]; sets.set(s, [...(sets.get(s) ?? []), f]); }
  mkdirSync(OUT, { recursive: true });
  for (const [set, files] of sets) {
    const list = {}, parts = []; let at = 0; for (const f of files) { const b = readFileSync(join(dir, f)); list[f.slice(set.length + 1, -4)] = [at, b.length]; parts.push(b); at += b.length; }
    const head = Buffer.from(JSON.stringify(list)), size = Buffer.alloc(4); size.writeUInt32LE(head.length); writeFileSync(join(OUT, set + '.pack'), Buffer.concat([size, head, ...parts])); console.log(set, files.length, 'sounds,', 4 + head.length + at, 'bytes');
  }
} else {
  mkdirSync(dir, { recursive: true });
  for (const p of readdirSync(OUT).filter(x => x.endsWith('.pack'))) { const b = readFileSync(join(OUT, p)), n = b.readUInt32LE(0), list = JSON.parse(b.subarray(4, 4 + n).toString()); for (const [k, [at, len]] of Object.entries(list)) writeFileSync(join(dir, `${p.slice(0, -5)}-${k}.mp3`), b.subarray(4 + n + at, 4 + n + at + len)); }
}
