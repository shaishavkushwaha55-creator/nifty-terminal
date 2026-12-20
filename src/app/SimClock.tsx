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
export function RunState({ src, playing, closed }: { src: SimSource; playing: boolean; closed: boolean }) {
  const state = closed ? 'closed' : playing ? 'live' : 'paused';
  const label = closed ? 'CLOSED' : playing ? 'LIVE' : 'PAUSED';
  return (
    <span className={'run-state ' + state} role="status" aria-label={`Simulation ${label.toLowerCase()}`}>
      <i aria-hidden="true" />{label} <SimClock src={src} />
    </span>
  );
}
