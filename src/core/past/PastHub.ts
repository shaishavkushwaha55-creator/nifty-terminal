// The library of market data for the screens (0.59.0): which sets there are, on this device and on the live server, and the one that is open. Of an open set the day candles of all years
// are here, and the minutes of some months around the place that is looked at. A replay never notices: the next months come long before it needs them.
import type { FxPrefs, MarketId } from '../markets';
import type { SimSource } from '../data/SimSource';
import { makePast, type PastMarket } from './market';
import { unpacked, type Cols } from './pack';
import { PLANS, type PlanId } from './plan';
import { DeviceShelf, ServerShelf, ShelfError, deviceBox } from './shelf';
import { LAG_DAYS, dayPart, makeSet, setBytes, type PastPart, type PastSet } from './sets';
import { PastReplay, PastSource, type Months } from './source';
import type { Report } from './load';

interface Google { call<T>(op: string, body?: Record<string, unknown>, limit?: number): Promise<T> }
/** server: it lies on the live server, for him alone or for everybody. device: only here. */
export interface Entry { set: PastSet; at: 'server' | 'device' }
/** off: nobody has asked yet. on: a set is open. load: one is being opened. stop: something is in the way (text). idle: sets are known, none is open. */
export type PastPhase = 'off' | 'idle' | 'load' | 'on' | 'stop';
/** What the live server says: old: it is from before 0.59.0; none: there is none; away: it does not answer. */
export type ServerState = 'ask' | 'on' | 'old' | 'none' | 'away';
/** Candles of one minute: how many there are in the memory at most, how many before the place that is looked at, and how many a replay with an open trade may go through at once. */
export interface Room { most: number; back: number; leap: number }
const ROOM: Room = { most: 450_000, back: 300_000, leap: 900_000 }, /** on a phone */ SMALL: Room = { most: 225_000, back: 150_000, leap: 450_000 };
export interface PastOptions { small?: boolean; room?: Room }

export class PastHub implements Months {
  phase: PastPhase = 'off'; text = ''; server: ServerState = 'ask'; /** he may put data on the server */ master = false; entries: Entry[] = [];
  now: { entry: Entry; plan: PlanId } | null = null; src: PastSource | null = null; /** something is being sent or kept: what, and how far (0 to 1) */ job: { what: string; part: number } | null = null;
  /** the money of NAS100, as he set it for SIM */ fx: () => FxPrefs | undefined = () => undefined; /** something is different */ onChange: () => void = () => undefined; /** where the open replay stands; null: there is none */ where: () => number | null = () => null;
  private room: Room; private mk: PastMarket | null = null; private i0 = 0; private i1 = -1; private run = 0; private turn = 0; private line: Promise<unknown> = Promise.resolve(); private coming: Promise<boolean> | null = null; private asked: Promise<void> | null = null;
  constructor(google: Google | null, private device: DeviceShelf = new DeviceShelf(), private far: Pick<ServerShelf, 'list' | 'part' | 'put' | 'share' | 'drop' | 'master'> | null = google && new ServerShelf(google), o: PastOptions = {}) { this.room = o.room ?? (o.small ? SMALL : ROOM); }
  static of(google: Google | null, name: string, o?: PastOptions) { return new PastHub(google, new DeviceShelf(deviceBox('maarg-past-' + name.toLowerCase())), undefined, o); }
  private set(phase: PastPhase, text = '') { this.phase = phase; this.text = text; this.onChange(); }

  // ---------------------------------------------------------------- which sets there are
  /** At once what this device knows, then what the server says. */
  look(): Promise<void> {
    return (this.asked ??= (async () => {
      await this.known(await this.device.far()); if (this.phase === 'off') this.set('idle'); if (!this.far) { this.server = 'none'; this.onChange(); return; }
      try { const l = await this.far.list(); this.master = this.far.master; this.server = 'on'; await this.device.setFar(l); await this.known(l); } catch (e) { const c = (e as ShelfError).code; this.server = c === 'old' ? 'old' : c === 'none' ? 'none' : 'away'; } this.onChange();
    })().finally(() => { this.asked = null; }));
  }
  private async known(far: PastSet[]) { const own = await this.device.own(); this.entries = [...far.map(set => ({ set, at: 'server' as const })), ...own.map(set => ({ set, at: 'device' as const }))].sort((a, b) => (a.set.id < b.set.id ? 1 : a.set.id > b.set.id ? -1 : 0)); }
  /** The set of a market that opens: his own on this device, when he has one; else the one for everybody. */
  pick(id: MarketId, at?: Entry['at']): Entry | null { const l = this.entries.filter(e => e.set.id === id); return l.find(e => e.at === at) ?? l.find(e => e.at === 'device') ?? l[0] ?? null; }

  // ---------------------------------------------------------------- opening one
  /** at: the moment to open it at, ms; without one it opens at its end. */
  async open(plan: PlanId, at?: number | null, from?: Entry['at']): Promise<void> {
    const run = ++this.run, entry = this.pick(PLANS[plan].market, from); this.turn++; if (!entry) { this.set('stop', 'There is no data for this market yet.'); return; } this.set('load', `Opening ${entry.set.id === 'nifty' ? 'NIFTY 50' : 'NAS100'}…`);
    try {
      const { set } = entry, days = await unpacked(await this.bring(entry, dayPart(plan), set.rev)); if (run !== this.run) return; const mk = makePast({ plan: PLANS[plan], days, per: set.per, odd: set.odd, fx: PLANS[plan].market === 'nas100' ? this.fx() : undefined });
      this.mk = mk; this.now = { entry, plan }; this.i0 = 0; this.i1 = -1; this.coming = null; this.src = null; const L = set.parts.length - 1, q = at == null ? L : this.partOf(mk.gAt(at)); await this.inLine(() => this.span(run, this.turn, Math.max(0, q - 1), Math.min(L, q + 1))); if (run !== this.run) return;
      if (!mk.M.length) throw new ShelfError('part', 'This data has no minutes in its trading hours.'); const src = new PastSource(mk); src.onEdge = s => this.edge(s); this.src = src; this.set('on'); void this.fill(run);
    } catch (e) { if (run !== this.run) return; this.now = null; this.mk = null; this.src = null; this.set('stop', (e as Error).message || 'This data could not be opened.'); if ((e as ShelfError).code === 'part') void this.look(); }
  }
  shut() { this.run++; this.turn++; this.mk = null; this.now = null; this.src = null; if (this.phase !== 'off') this.set('idle'); }
  /** Signed out: what came from the server is not kept here. */
  end() { this.shut(); this.onChange = () => undefined; this.where = () => null; this.entries = []; this.phase = 'off'; void this.device.setFar([]).catch(() => undefined); }
  /** Bytes of a part: from this device, or from the server and then on this device. */
  private async bring(e: Entry, k: string, r: string): Promise<Uint8Array> {
    const had = await this.device.part(e.set.id, r, k).catch(() => null); if (had) return had; if (e.at === 'device' || !this.far) throw new ShelfError('part', 'A part of this data is missing on this device. Add the file again.');
    const b = await this.far.part(e.set.id, r, k); void this.device.keep(e.set.id, r, k, b).catch(() => undefined); return b;
  }

  private lives = new Map<string, Promise<{ t: Int32Array; c: Float64Array }>>();
  /** The closing price of every day of a set, for a small picture of all its years. */
  years(e: Entry, plan: PlanId): Promise<{ t: Int32Array; c: Float64Array }> {
    const k = `${e.at}/${e.set.id}/${e.set.rev}/${plan}`; let p = this.lives.get(k); if (!p) { p = this.bring(e, dayPart(plan), e.set.rev).then(unpacked).then(x => ({ t: x.t, c: Float64Array.from(x.c, v => v / e.set.per) })); p.catch(() => this.lives.delete(k)); this.lives.set(k, p); } return p;
  }

  // ---------------------------------------------------------------- the months that are here: parts i0 to i1
  private get parts(): PastPart[] { return this.now?.entry.set.parts ?? []; }
  private inLine<T>(f: () => Promise<T>): Promise<T> { const p = this.line.then(f, f); this.line = p.catch(() => undefined); return p; }
  /** The part in which a minute of the chart lies. */
  private partOf(g: number): number { const P = this.parts, mk = this.mk!, d = mk.dayNo(Math.max(0, Math.floor(g / mk.DAY))); for (let i = 0; i < P.length; i++) if (d <= P[i].z) return i; return P.length - 1; }
  private size(a: number, b: number) { let n = 0; for (let i = a; i <= b; i++) n += this.parts[i]?.n ?? 0; return n; }
  private days(a: number, b: number): [number, number] { return [this.mk!.dayFrom(this.parts[a].a), this.mk!.dayFrom(this.parts[b].z)]; }
  private async read(run: number, turn: number, l: number[]): Promise<Cols[] | null> { const e = this.now!.entry, got = await Promise.all(l.map(async i => unpacked(await this.bring(e, this.parts[i].k, this.parts[i].r)))); return run === this.run && turn === this.turn ? got : null; }
  /** Parts a to b are here. What was here before stays when it joins them. */
  private async span(run: number, turn: number, a: number, b: number): Promise<boolean> {
    if (run !== this.run || turn !== this.turn) return false; const joins = this.i1 >= this.i0 && a <= this.i1 + 1 && b >= this.i0 - 1, miss: number[] = []; for (let i = a; i <= b; i++) if (!joins || i < this.i0 || i > this.i1) miss.push(i); if (!miss.length) return true; const got = await this.read(run, turn, miss); if (!got) return false;
    let from = joins ? Math.min(a, this.i0) : a, to = joins ? Math.max(b, this.i1) : b; while (this.size(from, to) > this.room.most && (from < a || to > b)) { if (from < a) from++; else to--; }
    this.i0 = from; this.i1 = to; this.mk!.put(got, ...this.days(from, to)); this.src?.say(); return true;
  }
  /** The months around a minute of the chart are here. hold: a replay with an open trade stands there, so everything between the two has to come as well: 'far' when that is too much. */
  async aim(g: number, hold: number | null = null): Promise<'ok' | 'far' | 'no'> {
    if (!this.mk) return 'no'; const run = this.run, L = this.parts.length - 1, q = this.partOf(g); let a = Math.max(0, q - 1), b = Math.min(L, q + 1); if (hold != null) { const h = this.partOf(hold); a = Math.min(a, h); b = Math.max(b, h); if (this.size(a, b) > this.room.leap) return 'far'; }
    if (a >= this.i0 && b <= this.i1) return 'ok'; const turn = ++this.turn; this.coming = null; try { const ok = await this.inLine(() => this.span(run, turn, a, b)); if (ok) void this.fill(run); return ok ? 'ok' : 'no'; } catch (e) { this.lost(e); return 'no'; }
  }
  /** A minute is here, with some days around it. */
  has(g: number) { return !!this.mk && this.partOf(g) >= this.i0 && this.partOf(g) <= this.i1; }
  /** Older months in front, until there is enough to look back on. */
  private async fill(run: number) { const turn = this.turn; while (run === this.run && turn === this.turn && this.i0 > 0 && this.size(this.i0, this.i1) < this.room.back) if (!(await this.older().catch(() => false))) return; }
  /** One part more in front: he scrolls back. */
  older(): Promise<boolean> {
    const run = this.run, turn = this.turn; return this.inLine(async () => {
      if (run !== this.run || turn !== this.turn || this.i0 <= 0) return false; const stands = this.where(); if (stands != null && this.size(this.i0 - 1, this.i1) > this.room.most * 1.5) return false; const got = await this.read(run, turn, [this.i0 - 1]); if (!got) return false; this.i0--;
      if (stands == null) while (this.i1 - this.i0 > 2 && this.size(this.i0, this.i1) > this.room.most) this.i1--; this.mk!.put(got, ...this.days(this.i0, this.i1)); this.src?.say(); return true;
    });
  }
  more() { return !!this.mk && this.i1 < this.parts.length - 1; }
  /** One part more at the end. */
  next(): Promise<boolean> {
    const run = this.run, turn = this.turn; return (this.coming ??= this.inLine(async () => {
      if (run !== this.run || turn !== this.turn || !this.more()) return false; const got = await this.read(run, turn, [this.i1 + 1]); if (!got) return false; this.i1++; const g = this.where(), stay = g == null ? this.i1 - 2 : this.partOf(g) - 1; while (this.i0 < stay && this.size(this.i0, this.i1) > this.room.most) this.i0++;
      this.mk!.put(got, ...this.days(this.i0, this.i1)); this.src?.say(); return true;
    }).catch(e => { this.lost(e); return false; }).finally(() => { this.coming = null; }));
  }
  at(g: number) { if (!this.coming && this.more() && this.partOf(g) >= this.i1) void this.next(); }
  /** The chart shows its first or its last candle, and no replay is open. */
  edge(side: 'old' | 'new') { if (side === 'old') { if (this.i0 > 0 && !this.reading) { this.reading = true; void this.older().catch(e => this.lost(e)).finally(() => { this.reading = false; }); } } else if (this.more() && !this.coming) void this.next(); }
  private reading = false;
  /** A part did not come. When the set was changed on the server meanwhile, the new one is there after this. */
  private lost(e: unknown) { this.text = (e as Error).message || 'The data did not come.'; if ((e as ShelfError).code === 'part') void this.look(); this.onChange(); }
  /** The data on the server is newer than what is open. */
  get stale() { const n = this.now, e = n && this.entries.find(x => x.set.id === n.entry.set.id && x.at === n.entry.at); return !!e && e.set.rev !== n!.entry.set.rev; }
  replayOf(src: SimSource, capital: number) { return new PastReplay(src as PastSource, capital, this); }

  // ---------------------------------------------------------------- adding, sharing, taking away
  /** Keeps what was read from files: on this device, and for the Master on the live server too. Gives what he should know, or null. */
  async add(r: Report, o: { by?: string; note?: string; /** everybody may use it */ share?: boolean; /** onto the live server: for all his devices */ send?: boolean; now?: number }): Promise<string | null> {
    if (this.job) throw new ShelfError('busy', 'One moment: other data is still being kept.'); const id = r.market, now = o.now ?? Date.now(), send = !!o.send && !!this.far && this.master, until = send && o.share && id === 'nifty' ? Math.floor((now + 330 * 60_000) / 86_400_000) - LAG_DAYS : undefined, say = (what: string, part: number) => { this.job = { what, part }; this.onChange(); };
    try {
      say('Preparing', 0); const old = send ? this.entries.find(e => e.set.id === id && e.at === 'server') : this.entries.find(e => e.set.id === id && e.at === 'device'), rev = now.toString(36) + Math.random().toString(36).slice(2, 6), made = await makeSet(id, r.cols, { now, rev, step: r.step, by: o.by, note: o.note, shared: send ? !!o.share : undefined, until, old: old ? { set: old.set, part: async k => unpacked(await this.bring(old, k, k.startsWith('days-') ? old.set.rev : old.set.parts.find(p => p.k === k)!.r)) } : null, told: x => say('Preparing', x) });
      if (send) { for (const [k, b] of made.parts) await this.device.keep(id, rev, k, b).catch(() => undefined); say('Sending', 0); const l = await this.far!.put(made.set, made.parts, x => say('Sending', x)); await this.device.setFar(l); await this.device.drop(id).catch(() => undefined); await this.known(l); }
      else { say('Keeping', 0.5); await this.device.put(made.set, made.parts); await this.known((await this.device.far())); }
      return until !== undefined && r.to > until ? `The last ${LAG_DAYS} days were left out: prices of Indian exchanges may be shared for learning only when they are ${LAG_DAYS} days old.` : null;
    } finally { this.job = null; this.onChange(); }
  }
  /** What lies only on this device goes to the live server. */
  async send(id: MarketId, share: boolean): Promise<void> {
    const e = this.entries.find(x => x.set.id === id && x.at === 'device'); if (!e || !this.far || this.job) return; const say = (part: number) => { this.job = { what: 'Sending', part }; this.onChange(); };
    try { say(0); if (share) this.may(e.set); const parts = new Map<string, Uint8Array>(); for (const p of e.set.parts) parts.set(p.k, await this.bring(e, p.k, p.r)); for (const k of Object.keys(e.set.days)) parts.set(dayPart(k as PlanId), await this.bring(e, dayPart(k as PlanId), e.set.rev)); const { shared: _, ...rest } = e.set; void _; const l = await this.far.put(share ? { ...rest, shared: true } : rest, parts, say); await this.device.setFar(l); await this.device.drop(id); await this.known(l); } finally { this.job = null; this.onChange(); }
  }
  private may(s: PastSet, now = Date.now()) { if (s.id === 'nifty' && s.z > Math.floor((now + 330 * 60_000) / 86_400_000) - LAG_DAYS) throw new ShelfError('lag', `This data has days of the last ${LAG_DAYS} days. Prices of Indian exchanges may be shared only when they are ${LAG_DAYS} days old: add the file again with “Everybody”, then these days are left out.`); }
  async share(id: MarketId, on: boolean) { const e = this.entries.find(x => x.set.id === id && x.at === 'server'); if (!e || !this.far) return; if (on) this.may(e.set); const l = await this.far.share(id, on); await this.device.setFar(l); await this.known(l); this.onChange(); }
  async drop(e: Entry) { if (this.now && this.now.entry.at === e.at && this.now.entry.set.id === e.set.id) this.shut(); if (e.at === 'device') { await this.device.drop(e.set.id); await this.known(await this.device.far()); } else if (this.far) { const l = await this.far.drop(e.set.id); await this.device.setFar(l); await this.known(l); } this.onChange(); }
}
export { setBytes };
