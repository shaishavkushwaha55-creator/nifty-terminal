// On the last afternoon of an expiry that is settled at an average (0.62.0): that average as it grows. From 15:00 on a premium follows it and no longer NIFTY alone, so whoever trades it sees what it follows.
import type { SimSource } from '../core/data/SimSource';
import { f2 } from './format';

export function SettleNote({ src, exp }: { src: SimSource; exp: number | null | undefined }) {
  const x = exp == null ? null : src.settling(exp); if (!x) return null;
  return <p className="note tight settle-note">Settled at the average of {src.def.name} from {x.from} to {x.to}. So far <b className="mono">{f2(x.avg)}</b></p>;
}
