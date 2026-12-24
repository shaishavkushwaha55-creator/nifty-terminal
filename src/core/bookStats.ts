// The numbers of the Journal (0.54.0), worked out from rows (core/book.ts): one place, so a tile, a graph and a table can never disagree. Everything here is arithmetic on trades
// that were closed. "What stands out" says only what the trades show, with how many there are; it gives no advice and proves no edge.
import { net, setupOf, isSetup, dayOf, dayWords, type Row } from './book';
import { ENTRY_CL, FEW_TRADES, LOSS_CATEGORIES, PSYCHOLOGY, winRange } from './journal';
import { MON, WD, two, wallOf } from './time';

const sumOf = (a: number[]) => a.reduce((x, y) => x + y, 0), avgOf = (a: number[]) => (a.length ? sumOf(a) / a.length : null), r2 = (v: number) => Math.round(v * 100) / 100 || 0;
/** In the order in which they were closed: that is how money came and went. */
export const inOrder = (rows: Row[]) => [...rows].sort((a, b) => a.at1 - b.at1 || a.at0 - b.at0 || a.id - b.id);

export interface Day { day: string; net: number; n: number; wins: number }
/** Every day with a closed trade, the oldest first. */
export function byDay(rows: Row[], charges: boolean, zone: string): Day[] {
  const m = new Map<string, Day>(); for (const x of rows) { const k = dayOf(x.at1, zone), v = net(x, charges), d = m.get(k) ?? { day: k, net: 0, n: 0, wins: 0 }; d.net = r2(d.net + v); d.n++; if (v > 0) d.wins++; m.set(k, d); }
  return [...m.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}
export interface Step { x: Row; at: number; net: number; sum: number; /** how far below its highest point (0 or less) */ dd: number }
/** The account trade by trade, from 0. */
export function curve(rows: Row[], charges: boolean): Step[] {
  let sum = 0, top = 0; return inOrder(rows).map(x => { const v = net(x, charges); sum = r2(sum + v); top = Math.max(top, sum); return { x, at: x.at1, net: v, sum, dd: r2(sum - top) }; });
}

export interface Sum {
  n: number; wins: number; losses: number; winRate: number | null; /** where the true win rate lies (95%) for so many trades */ range: [number, number] | null;
  net: number; fees: number; gross: number; avgWin: number | null; avgLoss: number | null; /** average win ÷ average loss */ payoff: number | null; pf: number | null; perTrade: number | null;
  best: Row | null; worst: Row | null; winStreak: number; lossStreak: number; /** losses in a row up to now */ nowLoss: number; /** the days of the longest losing streak */ streakDays: [string, string] | null;
  hold: number | null; holdWin: number | null; holdLoss: number | null; /** the deepest fall from a high point (0 or less), and when it began and ended */ dd: number; ddDays: [string, string] | null; top: number;
  rN: number; rSum: number | null; rAvg: number | null; days: number; greenDays: number; bestDay: Day | null; worstDay: Day | null; reviewed: number;
}
export function summary(rows: Row[], charges: boolean, zone: string): Sum {
  const steps = curve(rows, charges), W = steps.filter(s => s.net > 0), L = steps.filter(s => s.net <= 0), sw = sumOf(W.map(s => s.net)), sl = sumOf(L.map(s => s.net)), days = byDay(rows, charges, zone), n = steps.length, hold = (l: Step[]) => avgOf(l.filter(s => s.x.timed).map(s => s.x.at1 - s.x.at0));
  let win = 0, loss = 0, winStreak = 0, lossStreak = 0, from = 0, streakDays: Sum['streakDays'] = null, dd = 0, ddDays: Sum['ddDays'] = null, top = 0, topAt = 0;
  steps.forEach((s, i) => {
    if (s.net > 0) { win++; loss = 0; winStreak = Math.max(winStreak, win); } else { if (!loss) from = i; loss++; win = 0; if (loss > lossStreak) { lossStreak = loss; streakDays = [dayOf(steps[from].at, zone), dayOf(s.at, zone)]; } }
    if (s.sum >= top) { top = s.sum; topAt = s.at; } if (s.dd < dd) { dd = s.dd; ddDays = [dayOf(topAt || steps[0].at, zone), dayOf(s.at, zone)]; }
  });
  const rs = rows.map(x => x.r).filter((r): r is number => r != null), pick = (l: Step[], f: (a: number, b: number) => boolean) => l.reduce<Step | null>((a, s) => (!a || f(s.net, a.net) ? s : a), null)?.x ?? null, most = (f: (a: number, b: number) => boolean) => days.reduce<Day | null>((a, d) => (!a || f(d.net, a.net) ? d : a), null);
  const avgWin = avgOf(W.map(s => s.net)), avgLoss = avgOf(L.map(s => s.net)), total = r2(sw + sl);
  return { n, wins: W.length, losses: L.length, winRate: n ? W.length / n : null, range: winRange(W.length, n), net: total, fees: r2(sumOf(rows.map(x => x.fees))), gross: r2(sumOf(rows.map(x => x.gross))), avgWin, avgLoss, payoff: avgWin != null && avgLoss ? avgWin / -avgLoss : null, pf: sl < 0 ? sw / -sl : null, perTrade: n ? total / n : null,
    best: pick(steps, (a, b) => a > b), worst: pick(steps, (a, b) => a < b), winStreak, lossStreak, nowLoss: loss, streakDays, hold: hold(steps), holdWin: hold(W), holdLoss: hold(L), dd, ddDays, top,
    rN: rs.length, rSum: rs.length ? r2(sumOf(rs)) : null, rAvg: rs.length ? r2(sumOf(rs) / rs.length) : null, days: days.length, greenDays: days.filter(d => d.net > 0).length, bestDay: most((a, b) => a > b), worstDay: most((a, b) => a < b), reviewed: rows.filter(x => !!x.e?.reviewedAt).length };
}

// ---------------------------------------------------------------- groups
export interface Group { key: string; label: string; n: number; wins: number; winRate: number | null; range: [number, number] | null; net: number; perTrade: number | null; pf: number | null; rAvg: number | null; rN: number; /** the losing trades together (0 or less) */ lost: number }
export function groupOf(key: string, label: string, rows: Row[], charges: boolean): Group {
  const v = rows.map(x => net(x, charges)), w = v.filter(x => x > 0), sw = sumOf(w), sl = sumOf(v.filter(x => x <= 0)), rs = rows.map(x => x.r).filter((r): r is number => r != null), n = v.length;
  return { key, label, n, wins: w.length, winRate: n ? w.length / n : null, range: winRange(w.length, n), net: r2(sw + sl), perTrade: n ? (sw + sl) / n : null, pf: sl < 0 ? sw / -sl : null, rAvg: rs.length ? r2(sumOf(rs) / rs.length) : null, rN: rs.length, lost: r2(sl) };
}
/** Rows by a name each of them gives itself; null: it belongs to no group. */
export function groups(rows: Row[], charges: boolean, name: (x: Row) => string | null, order?: string[]): Group[] {
  const m = new Map<string, Row[]>(); for (const x of rows) { const k = name(x); if (k == null) continue; const l = m.get(k); if (l) l.push(x); else m.set(k, [x]); }
  const at = (k: string) => { const i = order?.indexOf(k) ?? -1; return i < 0 ? 1e9 : i; }; return [...m].map(([k, l]) => groupOf(k, k, l, charges)).sort((a, b) => at(a.key) - at(b.key) || (order ? 0 : b.net - a.net) || (a.label < b.label ? -1 : 1));
}
export const NO_SETUP = 'No setup';
/** By setup: CL1, CL2, CL3 and the user's own, and at the end the trades without one. */
export const bySetup = (rows: Row[], charges: boolean) => { const at = (k: string) => { const i = ENTRY_CL.findIndex(x => x[1] === k); return k === NO_SETUP ? 99 : i < 0 ? 50 : i; }; return groups(rows, charges, x => setupOf(x.e) || NO_SETUP).sort((a, b) => at(a.key) - at(b.key) || (a.key < b.key ? -1 : 1)); };
export const byRules = (rows: Row[], charges: boolean) => groups(rows, charges, x => (x.e?.rulesFollowed == null ? 'Not marked' : x.e.rulesFollowed ? 'Rules followed' : 'Rules broken'), ['Rules followed', 'Rules broken', 'Not marked']);
/** Each kind of mistake that was marked, the most costly first. One trade can carry several. */
export function byMistake(rows: Row[], charges: boolean): Group[] {
  const all: Group[] = []; for (const c of LOSS_CATEGORIES) if (c !== 'Valid Loss') { const l = rows.filter(x => x.e?.category === c); if (l.length) all.push(groupOf('c:' + c, c, l, charges)); }
  for (const p of PSYCHOLOGY) { const l = rows.filter(x => x.e?.psychology?.includes(p)); if (l.length) all.push(groupOf('p:' + p, p, l, charges)); } return all.sort((a, b) => a.lost - b.lost || b.n - a.n);
}

// ---------------------------------------------------------------- time
const DAYS = [...WD.slice(1), WD[0]];
/** Monday to Friday always, the weekend when something was traded then. By the day a trade was opened. */
export function byWeekday(rows: Row[], charges: boolean, zone: string): Group[] {
  const m = groups(rows, charges, x => WD[wallOf(zone, x.at0).wd]); return DAYS.filter((d, i) => i < 5 || m.some(g => g.key === d)).map(d => m.find(g => g.key === d) ?? groupOf(d, d, [], charges));
}
export interface Slots { names: string[]; of: (ms: number) => number; /** "09:15 to 09:45" */ words: string[] }
/** The hours that matter: half hours from 09:15 for a market that trades like NIFTY, two hours each for one that trades day and night. */
export function slotsOf(rows: Row[], zone: string): Slots {
  const min = (ms: number) => { const w = wallOf(zone, ms); return w.h * 60 + w.mi; }, t = (m: number) => `${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`, T = rows.filter(x => x.timed), day = T.length > 0 && T.every(x => { const m = min(x.at0); return m >= 540 && m <= 940; });
  const from = day ? 555 : 0, size = day ? 30 : 120, n = day ? 13 : 12, at = Array.from({ length: n }, (_, i) => from + i * size); return { names: at.map(t), words: at.map((m, i) => `${t(m)} to ${t(day && i === n - 1 ? 930 : m + size)}`), of: ms => Math.max(0, Math.min(n - 1, Math.floor((min(ms) - from) / size))) };
}
export const bySlot = (rows: Row[], charges: boolean, s: Slots): Group[] => s.names.map((k, i) => ({ ...groupOf(k, s.words[i], rows.filter(x => x.timed && s.of(x.at0) === i), charges) }));
/** Weekday by time of entry: rows Monday to Friday (and the weekend when it is needed). */
export function heat(rows: Row[], charges: boolean, zone: string, s: Slots): { day: string; cells: Group[] }[] {
  return byWeekday(rows, charges, zone).map(d => { const mine = rows.filter(x => x.timed && WD[wallOf(zone, x.at0).wd] === d.key); return { day: d.key, cells: s.names.map((k, i) => groupOf(`${d.key} ${k}`, `${d.key}, ${s.words[i]}`, mine.filter(x => s.of(x.at0) === i), charges)) }; });
}
/** Where the money of the world is awake: New York from 08:00 there, London from 08:00 there until then, else Asia. For markets that trade day and night. */
export const SESSIONS = ['Asia', 'London', 'New York'] as const;
export const sessionAt = (ms: number): (typeof SESSIONS)[number] => { const at = (z: string) => { const w = wallOf(z, ms); return w.h >= 8 && w.h < 17; }; return at('America/New_York') ? 'New York' : at('Europe/London') ? 'London' : 'Asia'; };
export const bySession = (rows: Row[], charges: boolean) => { const g = groups(rows, charges, x => (x.timed ? sessionAt(x.at0) : null)); return SESSIONS.map(k => g.find(x => x.key === k) ?? groupOf(k, k, [], charges)); };
export const HOLDS = ['Under 5 min', '5 to 15 min', '15 to 60 min', '1 to 3 hours', 'Rest of the day', 'Overnight'] as const;
export const holdOf = (x: Row, zone: string): (typeof HOLDS)[number] => { const m = (x.at1 - x.at0) / 60_000; return dayOf(x.at0, zone) !== dayOf(x.at1, zone) ? HOLDS[5] : m < 5 ? HOLDS[0] : m < 15 ? HOLDS[1] : m < 60 ? HOLDS[2] : m < 180 ? HOLDS[3] : HOLDS[4]; };
export const byHold = (rows: Row[], charges: boolean, zone: string) => { const g = groups(rows, charges, x => (x.timed || dayOf(x.at0, zone) !== dayOf(x.at1, zone) ? holdOf(x, zone) : null)); return HOLDS.map(h => g.find(x => x.key === h) ?? groupOf(h, h, [], charges)); };
/** Days to expiry when an option was bought. */
export const DTES = ['Expiry day', '1 day', '2 to 3 days', '4 to 7 days', 'More than a week'] as const;
export const dteOf = (x: Row) => (x.dte == null ? null : x.dte <= 0 ? DTES[0] : x.dte === 1 ? DTES[1] : x.dte <= 3 ? DTES[2] : x.dte <= 7 ? DTES[3] : DTES[4]);
export const RS = ['Below −1.5R', '−1.5 to −0.5R', '−0.5R to 0', '0 to 1R', '1 to 2R', '2 to 3R', 'Over 3R'] as const;
export const rBin = (r: number) => RS[r < -1.5 ? 0 : r < -0.5 ? 1 : r <= 0 ? 2 : r < 1 ? 3 : r < 2 ? 4 : r <= 3 ? 5 : 6];
/** How often each result in R came. */
export const byR = (rows: Row[], charges: boolean) => { const g = groups(rows, charges, x => (x.r == null ? null : rBin(x.r))); return RS.map(k => g.find(x => x.key === k) ?? groupOf(k, k, [], charges)); };

/** "3d 4h", "14h 12m", "2h", "8m", "40s" */
export function holdWords(ms: number | null): string {
  if (ms == null) return '–'; const s = Math.round(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60; return d ? `${d}d${h ? ` ${h}h` : ''}` : h ? `${h}h${m ? ` ${m}m` : ''}` : s >= 60 ? `${m}m` : `${s}s`;
}

// ---------------------------------------------------------------- columns of days, weeks or months, whatever fits
export interface Column extends Day { label: string; /** yyyy-mm-dd of its first and last day with a trade */ from: string; to: string }
const mondayOf = (iso: string) => { const [y, m, d] = iso.split('-').map(Number), t = Date.UTC(y, m - 1, d), wd = (new Date(t).getUTCDay() + 6) % 7, x = new Date(t - wd * 86_400_000); return `${x.getUTCFullYear()}-${two(x.getUTCMonth() + 1)}-${two(x.getUTCDate())}`; };
/** Days with trades; when there are more than fit, weeks; then months. */
export function columns(days: Day[], most: number): { by: 'day' | 'week' | 'month'; list: Column[] } {
  const fold = (key: (d: string) => string, label: (k: string) => string): Column[] => { const m = new Map<string, Column>(); for (const d of days) { const k = key(d.day), c = m.get(k); if (c) { c.net = r2(c.net + d.net); c.n += d.n; c.wins += d.wins; c.to = d.day; } else m.set(k, { ...d, day: k, label: label(k), from: d.day, to: d.day }); } return [...m.values()]; };
  const many = days.length > 0 && days[0].day.slice(0, 4) !== days[days.length - 1].day.slice(0, 4);      // of several years: each day says its year (0.59.0)
  if (days.length <= most) return { by: 'day', list: days.map(d => ({ ...d, label: dayWords(d.day, many), from: d.day, to: d.day })) };
  const weeks = fold(mondayOf, k => 'Week of ' + dayWords(k, many)); if (weeks.length <= most) return { by: 'week', list: weeks }; return { by: 'month', list: fold(d => d.slice(0, 7), k => `${MON[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`) };
}

// ---------------------------------------------------------------- calendar
export interface Cell { day: string; d: number; inMonth: boolean; net: number; n: number; wins: number }
export interface Week { cells: Cell[]; sum: Sum | null }
/** One month as weeks from Monday to Sunday, each with its own numbers (its days inside the month only). */
export function monthOf(rows: Row[], y: number, mo: number, charges: boolean, zone: string): Week[] {
  const days = new Map(byDay(rows, charges, zone).map(d => [d.day, d])), first = Date.UTC(y, mo - 1, 1), lead = (new Date(first).getUTCDay() + 6) % 7, len = new Date(Date.UTC(y, mo, 0)).getUTCDate(), out: Week[] = [];
  for (let w = 0; w * 7 < lead + len; w++) {
    const cells = Array.from({ length: 7 }, (_, i): Cell => { const x = new Date(first + (w * 7 + i - lead) * 86_400_000), day = `${x.getUTCFullYear()}-${two(x.getUTCMonth() + 1)}-${two(x.getUTCDate())}`, inMonth = x.getUTCMonth() === mo - 1, h = inMonth ? days.get(day) : undefined; return { day, d: x.getUTCDate(), inMonth, net: h?.net ?? 0, n: h?.n ?? 0, wins: h?.wins ?? 0 }; });
    const have = new Set(cells.filter(c => c.n).map(c => c.day)); out.push({ cells, sum: have.size ? summary(rows.filter(x => have.has(dayOf(x.at1, zone))), charges, zone) : null });
  }
  return out;
}

// ---------------------------------------------------------------- what stands out
export interface Finding { id: string; /** good: money was made; bad: money was lost, or a rule was broken */ tone: 'good' | 'bad' | 'plain'; text: string; /** how many trades it speaks of */ n: number; /** ₹ it is about: the larger ones first */ weight: number }
const trades = (n: number) => `${n} trade${n === 1 ? '' : 's'}`;
/** Facts about these trades that are worth a look, at most `most` of them. money: how an amount is written. */
export function findings(rows: Row[], charges: boolean, zone: string, money: (v: number) => string, most = 5): Finding[] {
  if (rows.length < 5) return []; const s = summary(rows, charges, zone), years = new Set(rows.map(x => dayOf(x.at1, zone).slice(0, 4))).size > 1, out: Finding[] = [], add = (id: string, tone: Finding['tone'], n: number, weight: number, text: string) => { out.push({ id, tone, n, weight: Math.abs(weight), text }); }, made = (v: number) => (v >= 0 ? `made ${money(v)}` : `lost ${money(-v)}`);
  const set = rows.filter(isSetup), rest = rows.filter(x => !isSetup(x)); if (set.length >= 3 && rest.length >= 3) { const a = groupOf('', '', set, charges), b = groupOf('', '', rest, charges); add('setup', b.net < 0 ? 'bad' : 'plain', rows.length, a.net - b.net, `${set.length} setup trades ${made(a.net)}. The other ${rest.length} ${made(b.net)}.`); }
  const broke = rows.filter(x => x.e?.rulesFollowed === false); if (broke.length) { const g = groupOf('', '', broke, charges); add('rules', 'bad', broke.length, Math.max(Math.abs(g.net), Math.abs(s.net) / 2), `${trades(broke.length)} broke your rules. Together ${broke.length === 1 ? 'it' : 'they'} ${made(g.net)}.`); }
  const days = byWeekday(rows, charges, zone).filter(g => g.n >= 3), low = [...days].sort((a, b) => a.net - b.net)[0], full: Record<string, string> = { Mon: 'Mondays', Tue: 'Tuesdays', Wed: 'Wednesdays', Thu: 'Thursdays', Fri: 'Fridays', Sat: 'Saturdays', Sun: 'Sundays' };
  if (low && low.net < 0) add('weekday', 'bad', low.n, low.net, `${full[low.key]} lost ${money(-low.net)} in ${trades(low.n)}. Without them the total would be ${money(s.net - low.net)}.`);
  const S = slotsOf(rows, zone), times = bySlot(rows, charges, S).filter(g => g.n >= 3), bad = [...times].sort((a, b) => a.net - b.net)[0], top = [...times].sort((a, b) => b.net - a.net)[0];
  if (bad && bad.net < 0) add('time', 'bad', bad.n, bad.net, `Entries from ${bad.label} lost ${money(-bad.net)} in ${trades(bad.n)}.`); if (top && top.net > 0 && times.length > 1) add('besttime', 'good', top.n, top.net * 0.6, `Entries from ${top.label} made ${money(top.net)} in ${trades(top.n)}, the most of any time.`);
  const night = rows.filter(x => holdOf(x, zone) === HOLDS[5]), same = rows.filter(x => holdOf(x, zone) !== HOLDS[5]); if (night.length >= 3 && same.length >= 3) { const a = groupOf('', '', night, charges), b = groupOf('', '', same, charges); if (Math.abs(a.winRate! - b.winRate!) >= 0.15) add('night', 'plain', rows.length, a.net - b.net, `Trades held overnight won ${Math.round(a.winRate! * 100)}% (${a.wins} of ${a.n}) and ${made(a.net)}. Trades closed the same day won ${Math.round(b.winRate! * 100)}% (${b.wins} of ${b.n}) and ${made(b.net)}.`); }
  if (s.holdWin != null && s.holdLoss != null && s.wins >= 3 && s.losses >= 3 && s.holdLoss > s.holdWin * 1.25) add('hold', 'bad', s.n, Math.abs(s.net) / 2 + 1, `You hold losers longer than winners: ${holdWords(s.holdLoss)} against ${holdWords(s.holdWin)}.`);
  if (s.best && s.net > 0 && s.n >= 10) { const v = net(s.best, charges); if (v > s.net * 0.35) add('one', 'plain', 1, v * 0.8, `One trade, ${s.best.name} on ${dayWords(dayOf(s.best.at1, zone), years)}, made ${money(v)}: ${Math.round(v / s.net * 100)}% of the total. Without it: ${money(s.net - v)}.`); }
  if (s.lossStreak > 3 && s.streakDays) { const [a, b] = s.streakDays; add('streak', 'bad', s.lossStreak, Math.abs(s.net) / 2 + 2, `${s.lossStreak} losses in a row ${a === b ? 'on ' + dayWords(a, years) : `from ${dayWords(a, years)} to ${dayWords(b, years)}`}. Your limit is 3.`); }
  const o = [...rows].sort((a, b) => a.at0 - b.at0), soon = o.filter(x => x.timed && o.some(y => y !== x && y.timed && y.from === x.from && net(y, charges) < 0 && x.at0 >= y.at1 && x.at0 - y.at1 <= 15 * 60_000 && dayOf(x.at0, zone) === dayOf(y.at1, zone))); if (soon.length >= 3) { const g = groupOf('', '', soon, charges); add('soon', g.net < 0 ? 'bad' : 'plain', soon.length, g.net, `${trades(soon.length)} ${soon.length === 1 ? 'was' : 'were'} opened within 15 minutes after a loss. ${g.wins} won; together they ${made(g.net)}.`); }
  if (s.fees > 0 && s.gross > 0 && s.fees / s.gross >= 0.05) add('fees', s.fees / s.gross >= 0.2 ? 'bad' : 'plain', s.n, s.fees, `Charges took ${money(s.fees)}, ${Math.round(s.fees / s.gross * 100)}% of what the trades made.`);
  return out.sort((a, b) => b.weight - a.weight).slice(0, most);
}
/** Fewer trades than this say little; the Journal says so under its groups. */
export { FEW_TRADES };
