// Margin of one futures lot-unit or one sold option on its own (0.30.0), for the order ticket. The account's real margin counts all
// positions together (host.ts, money()), with the same rule: after NIFTY moves 10% either way, 2% of the position's value must be left.
import { EXPOSURE, SCAN } from './rules';

/** ₹ for one unit. opt null: futures. value: the option's price at another NIFTY level. */
export function marginOf(opt: { K: number; type: 'CE' | 'PE'; prem: number; value: (spot: number) => number } | null, spot: number): number {
  if (!opt) return spot * (Math.max(...SCAN) + EXPOSURE);
  let worst = 0; for (const m of SCAN) worst = Math.max(worst, opt.value(spot * (1 + m))); return Math.max(0, worst - opt.prem) + spot * EXPOSURE;
}
