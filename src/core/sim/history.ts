// Realistic synthetic 1-minute history for the simulator (Release 3 groundwork, 20 Dec 2026).
// It is a statistical model, not the bot engine: fast enough to build 5 years for any seed in under a second.
// What it adds over the v2 random walk:
//   - market regimes lasting days to weeks: trend up, trend down, range, volatile
//   - day types: trend, range, reversal, news (sudden move), normal
//   - opening gaps (small every day, large sometimes), some of which fill during the day
//   - sudden moves with volume spikes
//   - U-shaped intraday volume, busier trend and news days
//   - expiry days: more movement and volume in the last 90 minutes, more on monthly expiry
// Every number below is a model choice, not measured NIFTY data. Synthetic data is always shown as SIM.

/** Lots on an average day of the five years below, as they are made (measured over 40 seeds). */
export const HISTORY_LOTS = 44_000;
export type Regime = 'up' | 'down' | 'range' | 'volatile';
export type DayType = 'trend' | 'range' | 'reversal' | 'news' | 'normal';
export interface MinuteBar { d: number; m: number; o: number; h: number; l: number; c: number; v: number }
export interface DayInfo { d: number; regime: Regime; type: DayType; gap: number; expiry: 'weekly' | 'monthly' | null }

// mu: drift per day in units of daily sigma; vol: sigma multiplier; days: how long the regime lasts; vf: volume factor
const REG: Record<Regime, { mu: number; vol: number; days: [number, number]; vf: number }> = {
  up: { mu: 0.22, vol: 0.9, days: [8, 30], vf: 1.0 },
  down: { mu: -0.25, vol: 1.05, days: [6, 22], vf: 1.1 },
  range: { mu: 0, vol: 0.8, days: [5, 25], vf: 0.85 },
  volatile: { mu: 0, vol: 1.55, days: [3, 10], vf: 1.35 }
};
const NEXT: [Regime, number][] = [['up', 0.32], ['down', 0.24], ['range', 0.3], ['volatile', 0.14]];
const TYPES: Record<Regime, [DayType, number][]> = {
  up: [['trend', 0.45], ['normal', 0.3], ['range', 0.15], ['reversal', 0.1]],
  down: [['trend', 0.45], ['normal', 0.3], ['range', 0.15], ['reversal', 0.1]],
  range: [['range', 0.5], ['normal', 0.3], ['reversal', 0.12], ['trend', 0.08]],
  volatile: [['reversal', 0.28], ['trend', 0.28], ['normal', 0.24], ['news', 0.2]]
};

/** NIFTY weekly expiry rule: Thursday up to 31 Aug 2025, Tuesday from 1 Sep 2025; a holiday moves it to the
 *  previous trading day. Monthly = the last expiry of the month. */
export function expiryOf(date: Date, isTD: (d: Date) => boolean): 'weekly' | 'monthly' | null {
  const wdExp = date < new Date(2025, 8, 1) ? 4 : 2;
  const expiryInWeek = (ref: Date): Date | null => {
    const off = wdExp - ref.getDay();
    const e = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + off);
    for (let k = 0; k < 7; k++) { if (isTD(e)) return e; e.setDate(e.getDate() - 1); }
    return null;
  };
  if (!isTD(date)) return null;
  const e = expiryInWeek(date);
  if (!e || e.getTime() !== new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) return null;
  const nextWeek = expiryInWeek(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7));
  return nextWeek && nextWeek.getMonth() !== date.getMonth() ? 'monthly' : 'weekly';
}

export interface GenInput {
  rnd: () => number; randn: () => number;
  days: Date[]; d0: number; n: number;            // generate days[d0] … days[d0 + n - 1]
  DAY: number; tod: (m: number) => number; todN: number;      // DAY: until the index closes; `len` can be longer
  lp: number; vr: number;                          // log price at the previous close, GARCH variance
  isTD: (d: Date) => boolean;
  /** Another market than NIFTY (0.40.0): minutes of a day's session, volatility against NIFTY's, no expiry days, and its volume through the day. */
  len?: (d: number) => number; vol?: number; expiries?: boolean; busy?: (m: number, n: number) => number;
}

export function genRealisticIntraday(I: GenInput): { rawMin: MinuteBar[]; info: DayInfo[]; lp: number; vr: number } {
  const { rnd, randn, DAY, tod, todN } = I;
  const pick = <T,>(list: [T, number][]): T => { let u = rnd(), acc = 0; for (const [k, p] of list) { acc += p; if (u < acc) return k; } return list[list.length - 1][0]; };
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const sgn = () => (rnd() < 0.5 ? -1 : 1);
  const rawMin: MinuteBar[] = new Array(I.n * DAY);
  const info: DayInfo[] = [];
  let lp = I.lp, vr = I.vr, k = 0;
  let regime: Regime = pick(NEXT), left = ri(...REG[regime].days), anchor = lp;
  // long-run growth of 3–12 % a year with a slow pull back to it, so 5 years look like an index (corrections
  // of 10–25 % happen, but the level does not wander off to a fraction or a multiple of itself)
  const lp0 = lp, growth = (0.03 + 0.09 * rnd()) / 250;

  for (let day = 0; day < I.n; day++) {
    const d = I.d0 + day, date = I.days[d];
    if (left <= 0) {
      // the next regime leans against a stretched market: far above its long-run path, falls and ranges become
      // likelier; far below, rallies do. The same regime twice in a row is half as likely.
      const dev = lp - (lp0 + growth * day);
      const w = NEXT.map(([k, p]) => [k, p
        * (k === 'up' ? (dev > 0.1 ? 0.3 : dev < -0.1 ? 1.7 : 1) : k === 'down' ? (dev < -0.1 ? 0.3 : dev > 0.1 ? 1.8 : 1) : 1)
        * (k === regime ? 0.5 : 1)] as [Regime, number]);
      const tot = w.reduce((a, x) => a + x[1], 0);
      regime = pick(w.map(([k, p]) => [k, p / tot] as [Regime, number])); left = ri(...REG[regime].days); anchor = lp;
    }
    left--;
    const R = REG[regime], N = I.len ? I.len(d) : DAY, sd = Math.sqrt(vr) * R.vol * (I.vol ?? 1), sm = sd / Math.sqrt(DAY);
    const expiry = I.expiries === false ? null : expiryOf(date, I.isTD);
    let type = pick(TYPES[regime]);
    const regDir = regime === 'up' ? 1 : regime === 'down' ? -1 : 0;
    const dir = type === 'trend' && regDir !== 0 && rnd() < 0.85 ? regDir : sgn();

    // opening gap
    const bigGapP = regime === 'volatile' ? 0.12 : 0.05;
    let gap = randn() * sd * 0.35;
    if (rnd() < bigGapP) gap += (regDir !== 0 && rnd() < 0.6 ? regDir : sgn()) * (0.6 + 1.2 * rnd()) * sd;
    const prevClose = lp, open = lp + gap;
    const fillGap = Math.abs(gap) > 0.35 * sd && rnd() < 0.45, fillUntil = ri(60, 150);

    // planned drift for the day (per minute) and its shape
    const longPull = -0.008 * (lp - (lp0 + growth * day));
    const base = (R.mu * sd + growth + longPull + (regime === 'range' ? -0.3 * (lp - anchor) : 0)) / DAY;
    let legA = 0, legB = 0, turn = DAY;
    if (type === 'trend') legA = dir * (0.5 + 0.7 * rnd()) * sd;
    if (type === 'reversal') { turn = ri(90, 240); legA = dir * (0.5 + 0.5 * rnd()) * sd; legB = -legA * (1.1 + 0.6 * rnd()); }
    const rangeK = type === 'range' ? 0.015 : 0;
    const volScale = type === 'range' ? 0.75 : type === 'trend' ? 1.05 : 1;
    const dayVF = R.vf * (0.8 + 0.4 * rnd()) * (type === 'trend' || type === 'news' ? 1.2 : type === 'range' ? 0.85 : 1) * (expiry ? (expiry === 'monthly' ? 1.35 : 1.2) : 1);

    // sudden move
    const shockP = type === 'news' ? 1 : regime === 'volatile' ? 0.12 : 0.04;
    let shockAt = -1, shockLen = 0, shockSize = 0;
    if (rnd() < shockP) { shockAt = ri(15, N - 30); shockLen = ri(3, 8); shockSize = sgn() * (0.5 + 0.9 * rnd()) * sd; if (type !== 'news' && type !== 'reversal') type = 'news'; }

    let x = open;
    for (let m = 0; m < N; m++) {
      const f = tod(m) / todN, on = m < DAY;      // before the index closes: a day can go on after it (NIFTY's futures and options, 0.60.0)
      const late = expiry && on && m >= DAY - 90 ? (expiry === 'monthly' ? 1.6 : 1.45) : 1;
      let drift = base;
      if (legA && on) drift += m < turn ? legA / Math.min(turn, DAY - 15) * (m < 15 ? 0.5 : 1) : 0;
      if (legB && on && m >= turn) drift += legB / (DAY - turn);
      let pull = 0;
      if (rangeK) pull -= rangeK * (x - open);
      if (fillGap && m < fillUntil) pull -= 0.02 * (x - prevClose) * (m < 10 ? 0.3 : 1);
      let shock = 0, vm = 1;
      if (shockAt >= 0) {
        if (m >= shockAt && m < shockAt + shockLen) { shock = shockSize / shockLen; vm = 3 + 3 * rnd(); }
        else if (m >= shockAt + shockLen && m < shockAt + shockLen + 12) vm = 1.5;
      }
      const z = randn() * (rnd() < 0.01 ? 2.5 : 1);
      const s = sm * f * volScale * late;
      const r = drift + pull + shock + s * z;
      const o = x, c = x + r;
      const h = Math.max(o, c) + Math.abs(randn()) * s * 0.55, l = Math.min(o, c) - Math.abs(randn()) * s * 0.55;
      const lateV = expiry && on && m >= DAY - 90 ? (expiry === 'monthly' ? 1.6 : 1.4) : 1;
      rawMin[k++] = { d, m, o, h, l, c, v: Math.max(1, Math.round((I.busy ? 1000 * I.busy(m, N) : 90 * tod(m)) * dayVF * (0.7 + 0.6 * rnd()) * (1 + Math.abs(z) * 0.4) * vm * lateV)) };
      x = c;
    }
    info.push({ d, regime, type, gap, expiry });
    // GARCH on the surprise part of the day only (planned trend legs and the regime's volatility multiplier
    // taken out), kept between 0.45 % and 1.6 % daily, so volatility clusters but cannot run away
    const surprise = (x - lp - legA - legB - shockSize - base * DAY) / R.vol / (I.vol ?? 1);
    vr = Math.min(0.016 ** 2, Math.max(0.0045 ** 2, 0.0000028 + 0.09 * surprise * surprise + 0.86 * vr)); lp = x;
  }
  rawMin.length = k;      // days that close early have fewer minutes
  return { rawMin, info, lp, vr };
}
