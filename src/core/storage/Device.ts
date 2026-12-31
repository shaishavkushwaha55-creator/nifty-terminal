// What this device keeps so that the terminal is there at once (0.66.0):
//  - the private SIM market as it was at the close of a day (sim/kept.ts), so that it does not have to be worked out from its first step again. Google Drive has all that is needed to work it
//    out anew; when nothing is kept here, or it does not fit, that is what happens;
//  - the finished days of the competitions (0.68.0): they never change, and with every market day there is more of them to load;
//  - what the first screen shows: the settings, where SIM stands, and drawings, templates and replays. The screen begins with them while Google is asked, and takes over what is different there.
// Never here: his real trades and the journal, what he drew or replayed on real prices, anything about his broker. Whoever looks at those waits for Google.
//
// Only for the person who is signed in, and nothing after signing out: whoever can open this browser's terminal can read it, nobody else. A device that was signed out from elsewhere hears it
// with Google's first answer, two to three seconds after its first screen, and forgets everything.
import type { CupBase } from '../arena/ArenaFeed';
import type { WorldAction } from '../sim/lab';
import { fits, type KeptDay, type KeptState } from '../sim/kept';
import type { Profile } from './Gateway';
import type { Envelope } from './Store';

/** A document, or the beginning of a name, that this device keeps. */
export const isHeld = (path: string) => path === 'settings/main' || path === 'drawings/presets' || /^(sim\/|(drawings\/sim|replay)\/(?!real-)[^/]+)/.test(path);
/** So long the first screen may come from this device: after that it would look like another terminal. */
const FRESH_DAYS = 14;

/** Things by name, in the order of their names. */
export interface DeviceBox {
  get(name: string): Promise<unknown>;
  all(prefix: string): Promise<[string, unknown][]>; names(prefix: string): Promise<string[]>;
  /** Everything of one call, or nothing of it. gone: names, or beginnings of names that end with "*". */
  write(put: [string, unknown][], gone?: string[]): Promise<void>;
}
const END = '\uffff', under = (k: string, l: string[]) => l.some(x => (x.endsWith('*') ? k.startsWith(x.slice(0, -1)) : k === x));
/** For tests, and to show what a box must do. */
export class MemoryBox implements DeviceBox {
  items = new Map<string, unknown>(); writes = 0; full = false;
  async get(name: string) { return structuredClone(this.items.get(name)) ?? null; }
  async all(prefix: string) { return [...this.items].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)).map(x => structuredClone(x)); }
  async names(prefix: string) { return [...this.items.keys()].filter(k => k.startsWith(prefix)).sort(); }
  async write(put: [string, unknown][], gone: string[] = []) { if (this.full) throw new Error('full'); this.writes++; for (const k of [...this.items.keys()]) if (under(k, gone)) this.items.delete(k); for (const [k, v] of put) this.items.set(k, structuredClone(v)); }
}
const DB = 'maarg-device', TABLE = 'x';
class BrowserBox implements DeviceBox {
  constructor(private db: IDBDatabase) {}
  static open(limit = 3_000): Promise<BrowserBox | null> {
    return new Promise(resolve => {
      try {
        const r = indexedDB.open(DB, 1), give = setTimeout(() => resolve(null), limit);      // a browser that never answers must not keep the terminal closed
        r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(TABLE)) r.result.createObjectStore(TABLE); }; r.onsuccess = () => { clearTimeout(give); r.result.onversionchange = () => r.result.close(); resolve(new BrowserBox(r.result)); }; r.onerror = r.onblocked = () => { clearTimeout(give); resolve(null); };
      } catch { resolve(null); }
    });
  }
  private read<T>(f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> { return new Promise((ok, no) => { const r = f(this.db.transaction(TABLE, 'readonly').objectStore(TABLE)); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); }
  async get(name: string) { return (await this.read(s => s.get(name))) ?? null; }
  async all(prefix: string) { const R = IDBKeyRange.bound(prefix, prefix + END), [k, v] = await Promise.all([this.read(s => s.getAllKeys(R)), this.read(s => s.getAll(R))]); return k.map((x, i) => [String(x), v[i]] as [string, unknown]); }
  async names(prefix: string) { return (await this.read(s => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + END)))).map(String); }
  write(put: [string, unknown][], gone: string[] = []) {
    return new Promise<void>((ok, no) => {
      // whatever is in here can be made again: it may stay in the computer's own write buffer for a moment
      const t = this.db.transaction(TABLE, 'readwrite', { durability: 'relaxed' }), s = t.objectStore(TABLE); t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error ?? new Error('not kept on this device'));
      for (const k of gone) s.delete(k.endsWith('*') ? IDBKeyRange.bound(k.slice(0, -1), k.slice(0, -1) + END) : k); for (const [k, v] of put) s.put(v, k);
    });
  }
}

const no = (n: number, wide: number) => String(n).padStart(wide, '0');
/** So many closes of a market are kept: after a power cut the newest one can be later than what Google Drive knows of the market. */
const CLOSES = 4;

export class Device {
  private over = false;
  constructor(private box: DeviceBox, private who: string) {}
  /** null: this browser keeps nothing (a private window, storage switched off). What another person left here goes. */
  static async open(who: string): Promise<Device | null> { const box = await BrowserBox.open(), me = who.toLowerCase(); if (!box) return null; const d = new Device(box, me); void d.others().catch(() => undefined); return d; }
  /** Only the person who is signed in has something here. */
  async others() { const was = (await this.box.get('who')) as string | null; if (was !== this.who) await this.box.write([['who', this.who]], was ? [`${was}\n*`] : []); }
  private name(x: string) { return this.who + '\n' + x; }

  // ---------------------------------------------------------------- the private SIM markets
  /** The latest close of this market that is not after `steps` and has the same changes, with its days. */
  async market(key: string, steps: number, actions: WorldAction[]): Promise<{ k: KeptState; days: KeptDay[] } | null> {
    const at = this.name(`market/${key}/`), k = ((await this.box.all(at + 's/')).map(x => x[1]) as KeptState[]).filter(x => fits(x, steps, actions)).sort((a, b) => b.step - a.step)[0]; if (!k) return null;
    const days = (await this.box.all(at + 'd/')).map(x => x[1] as KeptDay).slice(0, k.days); return days.length === k.days ? { k, days } : null;
  }
  /** A close, and the days that changed since the one before. Closes that are later belong to a market that went another way. */
  async keepMarket(key: string, k: KeptState, days: KeptDay[]) {
    if (this.over) return; const at = this.name(`market/${key}/`), S = at + 's/', me = S + no(k.step, 10), was = await this.box.names(S), before = was.filter(x => x < me); if (this.over) return;
    await this.box.write([[me, k], ...days.map(d => [at + 'd/' + no(d.day, 6), d] as [string, unknown])], [...was.filter(x => x > me), ...before.slice(0, Math.max(0, before.length - CLOSES + 1))]);
  }
  async forgetMarket(key: string) { await this.box.write([], [this.name(`market/${key}/*`)]); }
  /** A new market was started in the place of another one, here or on another device: only these are still opened. */
  async onlyMarkets(keys: string[]) { const at = this.name('market/'), have = new Set((await this.box.names(at)).map(x => x.slice(at.length).split('/').slice(0, -2).join('/'))); const gone = [...have].filter(k => !keys.includes(k)); if (gone.length && !this.over) await this.box.write([], gone.map(k => `${at}${k}/*`)); }

  // ---------------------------------------------------------------- competitions (0.68.0)
  /** What stands still in a competition: its beginning and the days that are over. They never change, and every one is about 4 KB. */
  async cup(id: string): Promise<CupBase | null> { const at = this.name(`cup/${id}/`), mp = (await this.box.get(at + 'mp')) as CupBase['mp'] | null; if (!mp) return null; const days = (await this.box.all(at + 'd/')).map(x => x[1]) as CupBase['days']; return days.length && days.every((d, i) => d.k === i) ? { mp, days } : null; }
  async keepCup(id: string, mp: CupBase['mp'], days: CupBase['days']) { if (this.over || !days.length) return; const at = this.name(`cup/${id}/`); await this.box.write([[at + 'mp', mp], ...days.map(d => [at + 'd/' + no(d.k, 6), d] as [string, unknown])]); }
  /** Only these are still there: what is kept of others goes. */
  async onlyCups(ids: string[]) { const at = this.name('cup/'), gone = [...new Set((await this.box.names(at)).map(x => x.slice(at.length).split('/')[0]))].filter(id => !ids.includes(id)); if (gone.length && !this.over) await this.box.write([], gone.map(id => `${at}${id}/*`)); }

  // ---------------------------------------------------------------- the first screen
  private whole = false;
  /** Who was signed in here the last time, and the documents of the first screen; null: Google has to be waited for. app: another version may read them in another way. */
  async first(app: string, now = Date.now()): Promise<{ profile: Profile; docs: Map<string, Envelope> } | null> {
    const me = (await this.box.get(this.name('me'))) as { app: string; at: number; profile: Profile } | null; if (!me || me.app !== app || me.profile.mustChange || now - me.at > FRESH_DAYS * 86_400_000) return null;
    const at = this.name('doc/'); this.whole = true; return { profile: me.profile, docs: new Map((await this.box.all(at)).map(([k, v]) => [k.slice(at.length), v as Envelope])) };
  }
  /** All of them, as Google has them now. */
  async keepAll(app: string, profile: Profile, docs: Map<string, Envelope>, now = Date.now()) {
    if (this.over) return; const { email: _, ...who } = profile; void _; await this.box.write([[this.name('me'), { app, at: now, profile: who }], ...[...docs].filter(([p]) => isHeld(p)).map(([p, e]) => [this.name('doc/' + p), e] as [string, unknown])], [this.name('doc/*')]); this.whole = true;
  }
  /** Some of them are new there, or gone. */
  async keepDocs(list: { path: string; env: Envelope | null }[]) {
    const l = this.whole && !this.over ? list.filter(x => isHeld(x.path)) : []; if (l.length) await this.box.write(l.filter(x => x.env).map(x => [this.name('doc/' + x.path), x.env]), l.filter(x => !x.env).map(x => this.name('doc/' + x.path))).catch(() => { this.whole = false; });      // no room: the next screen waits for Google
  }

  /** Signed out: nothing stays, and nothing is written any more. */
  async clear() { this.over = true; await this.box.write([], [this.name('*'), 'who']); }
}
