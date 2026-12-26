// The same document was changed in two places at once (0.66.0). The first screen of the terminal comes from this device while Google is still asked: when he changes a setting in that
// moment, and another device had changed a different one since this device was used last, both changes stay. Whoever changed the same thing later has the last word.
const plain = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
/** The same content; the order of the names does not count. */
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true; if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => equal(x, b[i])); if (!plain(a) || !plain(b)) return false;
  const k = Object.keys(a), l = Object.keys(b); return k.length === l.length && k.every(x => x in b && equal(a[x], b[x]));
}
/** Things with a name of their own, such as templates or folders. */
const named = (x: unknown): x is { id: string }[] => Array.isArray(x) && x.every(y => plain(y) && typeof y.id === 'string');

/** base: what both began with. What only one of them changed is taken from him; what both changed, from `mine`. */
export function merge3<T>(base: T, mine: T, theirs: T): T {
  if (equal(mine, base) || equal(mine, theirs)) return theirs; if (equal(theirs, base)) return mine;
  if (named(base) && named(mine) && named(theirs)) {
    const by = (l: { id: string }[]) => Object.fromEntries(l.map(x => [x.id, x])), m = merge3<Record<string, unknown>>(by(base), by(mine), by(theirs)), order = [...theirs, ...mine].map(x => x.id); return [...new Set(order)].filter(id => id in m).map(id => m[id]) as T;
  }
  if (!plain(base) || !plain(mine) || !plain(theirs)) return mine;
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const m = k in mine, t = k in theirs; if (m && t) out[k] = merge3(base[k], mine[k], theirs[k]);
    else if (k in base) { if (!equal(m ? mine[k] : theirs[k], base[k])) out[k] = m ? mine[k] : theirs[k]; }      // one took it away: gone, unless the other changed it
    else out[k] = m ? mine[k] : theirs[k];
  }
  return out as T;
}
