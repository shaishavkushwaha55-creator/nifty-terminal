import { useEffect, useState } from 'react';
import type { SimSource } from '../core/data/SimSource';

/** Sim time to the second. Re-renders only itself, four times a second. */
export function SimClock({ src }: { src: SimSource }) {
  const [t, setT] = useState(() => src.fineClock());
  useEffect(() => {
    const id = setInterval(() => setT(src.fineClock()), 250);
    return () => clearInterval(id);
  }, [src]);
  return <span className="mono">{t}</span>;
}

/** LIVE / PAUSED / CLOSED badge with the running sim clock. */
/** starting: this device shows where it knows the market; Google is asked whether another one brought it further, then it goes on (0.66.0). */
export function RunState({ src, playing, closed, starting = false }: { src: SimSource; playing: boolean; closed: boolean; starting?: boolean }) {
  const state = starting ? 'closed' : closed ? 'closed' : playing ? 'live' : 'paused';
  const label = starting ? 'STARTING…' : closed ? 'CLOSED' : playing ? 'LIVE' : 'PAUSED';
  return (
    <span className={'run-state ' + state} role="status" aria-label={`Simulation ${label.toLowerCase()}`}>
      <i aria-hidden="true" />{label} <SimClock src={src} />
    </span>
  );
}

/** What a following device knows of the device that runs the market (0.27.1): its speed (0 = paused there, null = not said yet)
 *  and when it was last heard (Date.now()). */
export interface Following { speed: number | null; heard: React.RefObject<number> }
/** Longer than this without news while the market should be running: say so instead of "LIVE". Live positions come every 2 s, read every 2.5 s. */
export const SILENT_MS = 15_000;
export function followLabel(speed: number | null, silentMs: number, closed: boolean): { text: 'CLOSED' | 'FOLLOWING' | 'PAUSED' | 'WAITING' | 'LIVE'; title: string } {
  if (closed) return { text: 'CLOSED', title: 'The market is closed for the day on the device that runs it' };
  if (speed == null) return { text: 'FOLLOWING', title: 'Following the device that runs the market' };
  if (speed === 0) return { text: 'PAUSED', title: 'Paused on the device that runs the market' };
  if (silentMs > SILENT_MS) return { text: 'WAITING', title: 'No news from the device that runs the market. It may be asleep, closed or offline.' };
  return { text: 'LIVE', title: 'Running on another device; this screen follows it' };
}
/** Before 0.27.1 a following device said PAUSED while its chart was moving. */
export function FollowState({ src, follow, closed }: { src: SimSource; follow: Following; closed: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const l = followLabel(follow.speed, now - (follow.heard.current ?? now), closed);
  const cls = l.text === 'LIVE' ? 'live' : l.text === 'PAUSED' ? 'paused' : 'closed';
  return (
    <span className={'run-state ' + cls} role="status" aria-label={`Market on the other device: ${l.text.toLowerCase()}`} title={l.title}>
      <i aria-hidden="true" />{l.text} <SimClock src={src} />
    </span>
  );
}
