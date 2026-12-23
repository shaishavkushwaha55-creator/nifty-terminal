// Is an option worth its price? Every way of holding a straddle (the call and the put at the money), bought at every hour of many recorded market days
// (optdump.lab.ts), with the option prices before 0.46.0 and since.   WHAT=cup|sim|hist MODEL=old|new|rec K=1.09 npx vitest run -c lab/vitest.config.ts optmodel
import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { it } from 'vitest';
import { DAY, EVEN, VOL, bsFull, modelOf, ivAtMinute, ivAtmAt, newVol, skewIv, volNow, volStep, type Vol, type VolBase } from '../src/core/sim/pricing';

const WHAT = process.env.WHAT ?? 'cup', NEW = (process.env.MODEL ?? 'new') !== 'old', num = (k: string, d: number) => Number(process.env[k] ?? d);
/** rec: the volatility the market itself had in every minute (recorded with GEN=2), which must give the same as working it out here (new). */
const REC = process.env.MODEL === 'rec';
interface Day { e: number; o: number; c: number[]; iv: number[] }
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length), sd = (a: number[]) => { const m = avg(a); return Math.sqrt(avg(a.map(x => (x - m) ** 2))); };
it('optmodel', () => {
  Object.assign(VOL, { fall: num('FALL', VOL.fall), part: num('PART', VOL.part) });
  if (process.env.HF) VOL.fast = 1 - 2 ** (-1 / num('HF', 60)); if (process.env.HS) VOL.slow = 1 - 2 ** (-1 / num('HS', 1500)); const B: VolBase = { k: num('K', 1.09), one: (num('ONE', 0.55) / 100) ** 2 / DAY, late: num('LATE', 0.2) }, MO = NEW ? modelOf(B, num('LEVEL', 1)) : EVEN, g: Record<string, number[]> = {}, put = (k: string, v: number) => { (g[k] ??= []).push(v); }, day: number[] = [], rng: number[] = [], dd: number[] = [], half: number[] = [], ret: number[] = [], ivs: number[] = [], pts: Record<string, number[]> = {}, tod: number[][] = Array.from({ length: 15 }, () => []);
  for (const f of readdirSync('/tmp/optlab').filter(x => x.startsWith(WHAT + '-') && x.endsWith('.json'))) {
    const D = JSON.parse(readFileSync('/tmp/optlab/' + f, 'utf8')) as Day[], C: number[] = [], DN: number[] = []; D.forEach((x, i) => x.c.forEach(c => { C.push(c); DN.push(i); }));
    const iv = new Float64Array(C.length); let v: Vol = newVol(D[0].o, B); const memo = new Map<number, number>(), at = (j: number) => { let x = memo.get(j); if (x === undefined) memo.set(j, x = ivAtMinute(j, q => C[q], q => DN[q])); return x; };
    for (let i = 0; i < C.length; i++) { const p = i && DN[i] === DN[i - 1] ? C[i - 1] : null, m = i % DAY; if (REC) iv[i] = D[DN[i]].iv[m]; else if (NEW) { v = volStep(v, C[i], p, m); iv[i] = volNow(v, B, C[i], C[i], m); } else iv[i] = ivAtmAt(i, at); }
    if (process.env.NEAR) MO.near = num('NEAR', 0.03); const time = MO.time, days = D.length, start = WHAT === 'hist' ? 10 : 3;
    // expiries: `e` says how many sessions after this one the nearest expiry is; then every five sessions
    const val = (i: number, K: number, exp: number) => { const d = DN[i], m = i % DAY, S = C[i]; if (exp < d || (exp === d && m >= DAY - 1)) return Math.abs(S - K); return bsFull(S, K, time(exp, d, m), skewIv(iv[i], K, S, exp, d, m, MO), 'CE').p + bsFull(S, K, time(exp, d, m), skewIv(iv[i], K, S, exp, d, m, MO), 'PE').p; };
    for (let d = start; d < days; d++) {
      const a = d * DAY, x = Array.from(iv.slice(a, a + DAY)); day.push(avg(x)); rng.push((Math.max(...x) - Math.min(...x)) / avg(x)); if (d > start) { dd.push(Math.log(iv[a + DAY - 1] / iv[a - 1])); ret.push(Math.log(C[a + DAY - 1] / C[a - 1])); } for (let m = 30; m < DAY; m += 30) half.push(Math.log(iv[a + m] / iv[a + m - 30])); for (let j = 0; j < 15; j++) tod[j].push(x[j * 25]); ivs.push(...x);
      const near = d + D[d].e;
      for (const [w, exp] of [['this', near], ['next', near + 5]] as const) {
        const left = exp - d; if (exp >= days) continue;
        for (let m = 5; m < DAY; m += 15) {
          const i = a + m, K = Math.round(C[i] / 50) * 50, p = val(i, K, exp), tag = left > 4 ? '5+' : String(left); if (p < 5) continue; if (m === 5) (pts[`${left} open`] ??= []).push(p / C[i] * 25500); if (m === 365) (pts[`${left} close`] ??= []).push(p / C[i] * 25500);
          for (const [n, k] of [['30m', 30], ['2h', 120]] as const) if (m + k < DAY) { const y = (val(i + k, K, exp) - p) / p * 100; put(`${n}|${tag}`, y); put(`${n}|all`, y); if (n === '30m') put(`30m at ${m < 60 ? 'the first hour' : m < 285 ? 'midday' : 'the last 90 min'}|${left ? '1+' : '0'}`, y); }
          if (left >= 1 && i + DAY < C.length) { const y = (val(i + DAY, K, exp) - p) / p * 100; put(`day|${tag}`, y); put('day|all', y); }
          if (left >= 1) { const c = a + DAY - 1, j = c + 1, Kc = Math.round(C[c] / 50) * 50; if (m === 5 && j + 4 < C.length) { const q = val(c, Kc, exp); put(`night|${tag}`, (val(j, Kc, exp) - q) / q * 100); put('night|all', (val(j, Kc, exp) - q) / q * 100); } }
          const E = Math.min(C.length - 1, exp * DAY + DAY - 1); if (m === 5 || m === 185) { const y = (Math.abs(C[E] - K) - p) / p * 100; put(`to expiry|${tag}`, y); put('to expiry|all', y); }
        }
      }
    }
  }
  const say = (k: string) => { const a = g[k]; return a ? `${avg(a) >= 0 ? '+' : ''}${avg(a).toFixed(2)} (±${(2 * sd(a) / Math.sqrt(a.length)).toFixed(2)})` : '-'; }, T = ['0', '1', '2', '3', '4', '5+', 'all'], c = (() => { const mr = avg(ret), md = avg(dd), n = dd.length; let s = 0; for (let i = 0; i < n; i++) s += (dd[i] - md) * (ret[i] - mr); return s / n / sd(dd) / sd(ret); })();
  let out = `\n=== ${WHAT} ${REC ? 'recorded ' : ''}${NEW ? `new k=${B.k} one=${num('ONE', 0.55)} fall=${VOL.fall} part=${VOL.part} hf=${process.env.HF ?? 60} hs=${process.env.HS ?? 1500} late=${B.late} near=${MO.near}` : 'old'} · ${day.length} days\nvolatility: mean ${(100 * avg(day)).toFixed(2)}%, days ${(100 * sd(day)).toFixed(2)} apart, range in a day ${(100 * avg(rng)).toFixed(1)}% of its level, 30 min ${(100 * sd(half)).toFixed(1)}%, close to close ${(100 * sd(dd)).toFixed(1)}%, with the price ${c.toFixed(2)}\n   by time: ${tod.map(x => (100 * avg(x)).toFixed(1)).join(' ')}\n   result of a straddle in % of its price, by sessions left:   ${T.join('  |  ')}\n`;
  for (const n of ['30m', '2h', 'night', 'day', 'to expiry']) out += `   ${n.padEnd(10)} ${T.map(t => say(`${n}|${t}`)).join('  |  ')}\n`;
  for (const n of ['the first hour', 'midday', 'the last 90 min']) out += `   30 minutes in ${n}: expiry day ${say(`30m at ${n}|0`)} · other days ${say(`30m at ${n}|1+`)}\n`;
  out += '   points at NIFTY 25,500: ' + Object.entries(pts).sort((a, b) => parseInt(a[0]) - parseInt(b[0]) || (a[0] < b[0] ? 1 : -1)).map(([k, a]) => `${k} ${avg(a).toFixed(0)}`).join(' · ') + '\n';
  console.log(out); appendFileSync('/tmp/optlab/model.txt', out);
}, 3_600_000);
