// A line of live prices that stays up (0.57.0), the same for every broker: it opens again after a break, asks again for what the screen looks at, and notices when nothing
// comes any more. What the messages look like, each broker's file says.
import type { BrokerError, Pipe, Socket } from './BrokerLink';
import type { Contract, Line, LineEvents, Live } from './types';

export interface Talk {
  /** What has to be sent for these to come, and for those to stop. */ ask(more: Contract[], less: Contract[]): (string | Uint8Array)[];
  /** One message: prices, a change of his orders, or nothing. */ read(d: ArrayBuffer | string): { live?: Live[]; order?: boolean } | null;
  /** Nothing at all for so long: the line is dead, ms. */ quiet: number; /** it sends a sign of life also when nothing is traded */ beats: boolean;
}
/** A line that did not last is no reason to begin at the shortest wait again: when a broker closes the older line for a newer one, two screens would take it from each other for ever. */
const AGAIN = [500, 1_000, 2_000, 4_000, 8_000, 15_000, 30_000], OPEN_MS = 15_000, LASTED_MS = 30_000, HERE_MS = 400, /** the live server's word for "too many lines at once" (src/live/worker.ts) */ MANY = 4429;
export function keepLine(p: Pipe, talk: Talk, on: LineEvents, clock = { set: (f: () => void, ms: number): unknown => setTimeout(f, ms), clear: (t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>) }): Line {
  let ws: Socket | null = null, up = false, said = false, over = false, go = 0, heard = 0, born = 0, timer: unknown = null, watch: unknown = null, want = new Map<string, Contract>(), has = new Map<string, Contract>();
  const say = (l: (string | Uint8Array)[]) => { for (const m of l) try { ws?.send(m); } catch { /* it breaks: the next one asks again */ } };
  const fit = () => { if (!up) return; const more = [...want.values()].filter(c => !has.has(c.id)), less = [...has.values()].filter(c => !want.has(c.id)); if (more.length || less.length) say(talk.ask(more, less)); has = new Map(want); };
  /** The first message, or a moment without a "no": the line is there. A door that is closed at once was never open. */
  const here = () => { if (up && !said) { said = true; on.state(true); } };
  const down = (s: Socket | null, why?: 'login', many = false) => {
    if (s && s !== ws) return; if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch { /* gone */ } } ws = null; has.clear(); clock.clear(watch); const was = said; if (up && p.now() - born > LASTED_MS) go = 0; up = said = false; if (was || why) on.state(false, why); if (over || why) { over = true; clock.clear(timer); return; }
    if (many) go = AGAIN.length - 1; clock.clear(timer); timer = clock.set(() => void open(), AGAIN[Math.min(go++, AGAIN.length - 1)]);
  };
  const look = () => { watch = clock.set(() => { if (up && p.now() - heard > talk.quiet && (talk.beats || on.open?.())) { down(ws); return; } look(); }, 1_000); };
  async function open() {
    let s: Socket; try { s = await p.dial(); } catch (e) { down(null, (e as BrokerError).code === 'login' ? 'login' : undefined); return; } if (over) { try { s.close(); } catch { /* not open yet */ } return; } ws = s; clock.clear(timer); timer = clock.set(() => down(s), OPEN_MS);      // a connection that never opens says nothing at all
    s.onopen = () => { clock.clear(timer); up = true; heard = born = p.now(); fit(); clock.clear(watch); look(); timer = clock.set(here, HERE_MS); }; s.onclose = e => down(s, undefined, e?.code === MANY); s.onerror = () => down(s);
    s.onmessage = e => { heard = p.now(); here(); const d = e.data; if (typeof d !== 'string' && !(d instanceof ArrayBuffer)) return; const r = talk.read(d); if (r?.live?.length) on.live(r.live); if (r?.order) on.order?.(); };
  }
  void open(); return { watch: l => { want = new Map(l.map(c => [c.id, c])); fit(); }, close: () => { over = true; clock.clear(timer); down(ws); } };
}
