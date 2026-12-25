// What somebody drops into the window "Add market data" (0.60.1): files, or a whole folder with files in it. A browser hands a folder over as a file that cannot be read, so its content is
// fetched here, with the folders inside it. Those inside come first: where two files have the same minute the later one counts, and what lies outside is usually the finished work.
interface Item { kind: string; getAsFile(): File | null; webkitGetAsEntry?(): Node | null }
interface Node { isFile: boolean; isDirectory: boolean; name: string; file?(ok: (f: File) => void, no: (e: unknown) => void): void; createReader?(): { readEntries(ok: (l: Node[]) => void, no: (e: unknown) => void): void } }
/** What can have candles in it. A folder has other things too: pictures, notes, programs. */
const WANTED = /\.(csv|txt|tsv|dat|prn|zip|gz)$/i, /** files and folders in all */ MOST = 2_000, DEEP = 5;

/** Must be called while the drop is going on: the browser forgets what was dropped as soon as anything is waited for. */
export function dropped(items: ArrayLike<Item> | null | undefined, files: ArrayLike<File> | null | undefined): Promise<File[]> {
  const l = Array.from(items ?? []).filter(x => x.kind === 'file').map(x => ({ node: x.webkitGetAsEntry?.() ?? null, file: x.getAsFile() })); if (!l.some(x => x.node?.isDirectory)) return Promise.resolve(Array.from(files ?? []));
  return (async () => { const out: File[] = [], left = { n: MOST }; for (const { node, file } of l) if (node?.isDirectory) await walk(node, out, left, 1); else if (file) out.push(file); return out; })();
}
async function walk(folder: Node, out: File[], left: { n: number }, deep: number): Promise<void> {
  const reader = folder.createReader?.(); if (!reader) return; const all: Node[] = [];
  for (;;) { const some = await new Promise<Node[]>((ok, no) => reader.readEntries(ok, no)).catch(() => [] as Node[]); if (!some.length || all.length > MOST) break; all.push(...some); }      // it gives them in heaps of a hundred
  for (const e of all.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || (a.name < b.name ? -1 : 1))) {
    if (--left.n < 0) return; if (e.name.startsWith('.') || e.name === '__MACOSX') continue; if (e.isDirectory) { if (deep < DEEP) await walk(e, out, left, deep + 1); continue; }
    if (WANTED.test(e.name)) { const f = await new Promise<File>((ok, no) => (e.file ? e.file(ok, no) : no(null))).catch(() => null); if (f) out.push(f); }
  }
}
