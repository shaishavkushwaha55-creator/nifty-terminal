// A line of live prices that stays up (0.57.0), the same for every broker: it opens again after a break, asks again for what the screen looks at, and notices when nothing
// comes any more. What the messages look like, each broker's file says.
import type { BrokerError, Pipe, Socket } from './BrokerLink';
import type { Contract, Line, LineEvents, Live } from './types';

export interface Talk {
  /** What has to be sent for these to come, and for those to stop. */ ask(more: Contract[], less: Contract[]): (string | Uint8Array)[];
  /** One message: prices, a change of his orders, or nothing. */ read(d: ArrayBuffer | string): { live?: Live[]; order?: boolean } | null;
  /** Nothing at all for so long: the line is dead, ms. */ quiet: number; /** it sends a sign of life also when nothing is traded */ beats: boolean;
}
const AGAIN = [500, 1_000, 2_000, 4_000, 8_000, 15_000, 30_000], OPEN_MS = 15_000;
export function keepLine(p: Pipe, talk: Talk, on: LineEvents, clock = { set: (f: () => void, ms: number): unknown => setTimeout(f, ms), clear: (t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>) }): Line {
  let ws: Socket | null = null, up = false, over = false, go = 0, heard = 0, timer: unknown = null, watch: unknown = null, want = new Map<string, Contract>(), has = new Map<string, Contract>();
  const say = (l: (string | Uint8Array)[]) => { for (const m of l) try { ws?.send(m); } catch { /* it breaks: the next one asks again */ } };
  const fit = () => { if (!up) return; const more = [...want.values()].filter(c => !has.has(c.id)), less = [...has.values()].filter(c => !want.has(c.id)); if (more.length || less.length) say(talk.ask(more, less)); has = new Map(want); };
  const down = (s: Socket | null, why?: 'login') => {
    if (s && s !== ws) return; if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch { /* gone */ } } ws = null; has.clear(); clock.clear(watch); const was = up; up = false; if (was || why) on.state(false, why); if (over || why) { over = true; return; }
    clock.clear(timer); timer = clock.set(() => void open(), AGAIN[Math.min(go++, AGAIN.length - 1)]);
  };
  const look = () => { watch = clock.set(() => { if (up && p.now() - heard > talk.quiet && (talk.beats || on.open?.())) { down(ws); return; } look(); }, 1_000); };
  async function open() {
    let s: Socket; try { s = await p.dial(); } catch (e) { down(null, (e as BrokerError).code === 'login' ? 'login' : undefined); return; } if (over) { try { s.close(); } catch { /* not open yet */ } return; } ws = s; clock.clear(timer); timer = clock.set(() => down(s), OPEN_MS);      // a connection that never opens says nothing at all
    s.onopen = () => { clock.clear(timer); up = true; go = 0; heard = p.now(); on.state(true); fit(); clock.clear(watch); look(); }; s.onclose = () => down(s); s.onerror = () => down(s);
    s.onmessage = e => { heard = p.now(); const d = e.data; if (typeof d !== 'string' && !(d instanceof ArrayBuffer)) return; const r = talk.read(d); if (r?.live?.length) on.live(r.live); if (r?.order) on.order?.(); };
  }
  void open(); return { watch: l => { want = new Map(l.map(c => [c.id, c])); fit(); }, close: () => { over = true; clock.clear(timer); down(ws); } };
}
