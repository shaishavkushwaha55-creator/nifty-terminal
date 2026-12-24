// The same contract, as different brokers write it (0.57.0): his trades can come from one broker and the prices from another. Zerodha writes "NIFTY26D2924150CE" for a week and
// "NIFTY26DEC24150CE" for a month, which names no day; Upstox writes "NIFTY 24150 CE 29 DEC 26".
import type { Contract } from './types';

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], two = (n: number) => String(n).padStart(2, '0');
interface Said { root: string; kind: 'FUT' | 'CE' | 'PE'; K: number; /** yyyy-mm-dd, or only yyyy-mm: the last expiry of that month */ exp: string }
export function contractName(name: string): Said | null {
  const s = name.trim().toUpperCase().replace(/^(NFO|NSE)[:|]/, ''), mo = (m: string) => two(MON.indexOf(m) + 1); let x: RegExpExecArray | null;
  if ((x = /^([A-Z]+)(\d\d)([1-9OND])(\d\d)(\d+(?:\.\d+)?)(CE|PE)$/.exec(s))) return { root: x[1], kind: x[6] as 'CE', K: Number(x[5]), exp: `20${x[2]}-${two('OND'.includes(x[3]) ? 10 + 'OND'.indexOf(x[3]) : Number(x[3]))}-${x[4]}` };
  if ((x = /^([A-Z]+)(\d\d)([A-Z]{3})(?:FUT|(\d+(?:\.\d+)?)(CE|PE))$/.exec(s)) && MON.includes(x[3])) return { root: x[1], kind: (x[5] ?? 'FUT') as 'CE', K: Number(x[4] ?? 0), exp: `20${x[2]}-${mo(x[3])}` };
  if ((x = /^([A-Z]+) (?:FUT|(\d+(?:\.\d+)?) (CE|PE)) (\d\d?) ([A-Z]{3}) (\d\d)$/.exec(s)) && MON.includes(x[5])) return { root: x[1], kind: (x[3] ?? 'FUT') as 'CE', K: Number(x[2] ?? 0), exp: `20${x[6]}-${mo(x[5])}-${two(Number(x[4]))}` };
  return null;
}
/** The contract of this list that a name means. root: what the options of this index are called. */
export function findContract(name: string, l: Contract[], root: string): Contract | null {
  const same = l.find(c => c.name === name); if (same) return same; const n = contractName(name); if (!n || n.root !== root) return null; const those = l.filter(c => c.kind === n.kind && c.K === n.K && !!c.exp?.startsWith(n.exp)); if (n.exp.length === 10) return those[0] ?? null;
  // a month: its last expiry, counted over all strikes, so that a week is never taken for it
  const last = l.reduce((a, c) => (c.kind !== 'IDX' && c.exp?.startsWith(n.exp) && c.exp > a ? c.exp : a), ''); return those.find(c => c.exp === last) ?? null;
}
