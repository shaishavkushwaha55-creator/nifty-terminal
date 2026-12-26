// What the chart, the patch and the Positions card know about open trades and waiting orders (0.35.0). One truth: the account. A level
// that was just let go is shown at once and marked "…" until the server of a competition has answered.
import { lots1 } from './format';
import type { SimSource } from '../core/data/SimSource';
import { DEFAULT_STYLE, newId, type Drawing, type DrawingSet } from '../chart/drawings';
import type { TF, TradeAction } from '../chart/Chart';
import type { ExitMark, TradeMark } from '../chart/tradeLines';
import { crossed, wrongSide, type ExitAt, type ExitChange, type ExitKind } from '../core/exits';
import { openPnl } from '../core/calc/pnl';
import { DEFAULT_SL_POINTS, autoPatchPoints, futuresContract, geoOf, levelForPremium, nextPid, planPatch, pnlAt, pts, signedMoney, signedRupees, type PatchContract, type PatchMarket, type RiskPrefs } from '../core/patch';

type Pos = ReturnType<SimSource['positionsDetailed']>[number]; type Ord = ReturnType<SimSource['openOrders']>[number];
export interface Trades { src: SimSource; ds: DrawingSet; m: PatchMarket; risk: RiskPrefs; can: boolean; /** the chart's timeframe, for a patch that is made here */ tf?: TF }
const lotsWord = (n: number) => `${lots1(n)} lot${n === 1 ? '' : 's'}`, sgn = (v: number) => (v >= 0 ? '+' : '−') + pts(Math.abs(v)), f = (x: number) => pts(x);
const isFut = (x: { type: string }) => x.type === 'FUT', contract = (x: Pos): PatchContract => ({ type: x.type as 'CE' | 'PE', K: x.K ?? 0, exp: x.exp ?? 0, side: x.qty > 0 ? 'buy' : 'sell' });

/** Changes on their way to the server: this screen shows them already. */
const asked = new Map<string, { n: number; tp?: number | null; sl?: number | null; price?: number }>(); let count = 0;
/** A patch must be put back where the account says (a change was refused). usePatchSync looks at it. */
export const again = { n: 0 };
const patchesOf = (l: Drawing[], x: { key: string; n: number | null }) => l.find(d => d.patch?.pos?.key === x.key && !d.patch.closed && (!x.n || !d.patch.pos.n || d.patch.pos.n === x.n));
/** What he holds at his broker (real prices, 0.58.0): only to look at. */
export const heldOf = (src: SimSource): Pos[] => ('held' in src ? (src as unknown as { held(): Pos[] }).held() : []);
/** Every open trade that this chart shows: those of the account, then those at his broker. */
export const allOf = (src: SimSource): Pos[] => [...src.positionsDetailed(), ...heldOf(src)];
/** The patch of a trade that is on the chart. */
export const patchOf = (ds: DrawingSet, x: { key: string; n: number | null }) => patchesOf(ds.list(), x);
/** A change of this side is on its way to the server: the patch stays where the player left it (0.40.0). */
export const onItsWay = (key: string, kind: ExitKind) => asked.get(key)?.[kind] !== undefined;
/** Which sides of an open trade have a real order: as the account says, or as was just asked for. */
export const liveSides = (x: Pos) => { const q = asked.get(x.key), on = (k: ExitKind) => (q?.[k] !== undefined ? q[k] != null : !!x[k]); return { tp: on('tp'), sl: on('sl'), busyTp: q?.tp !== undefined, busySl: q?.sl !== undefined }; };
/** Why the target and stop of an open trade cannot be changed here (empty: they can). */
export const whyNot = (t: Trades) => (!t.can ? 'Another device runs this market, or it is closed. TP and SL can be changed where it runs.' : !t.src.canSetExits ? 'This competition\u2019s server cannot change the TP and SL of an open trade yet. It can after the next server update; until then set them in the order ticket.' : '');
/** Puts the patch of an open trade on the chart or takes it off. The trade, its target and its stop are not touched (0.40.0). */
export function showPatch(t: Trades, x: Pos, on: boolean): string | null {
  const d = patchesOf(t.ds.every(), x); if (d) { const { off: _, ...rest } = d.patch!; void _; t.ds.update(d.id, { patch: on ? rest : { ...rest, off: true }, ...(on ? { hidden: false } : {}) }); return d.id; }
  if (!on || x.g0 == null || x.spotIn == null) return null; const now = new Date().toISOString(), id = newId(), side = x.up ? 'long' as const : 'short' as const, c: PatchContract = isFut(x) ? futuresContract(side) : contract(x), pts = autoPatchPoints(side, x.g0, x.spotIn, [levelOf(t, x, x.tp), levelOf(t, x, x.sl)].filter((v): v is number => v != null), t.risk.rr, t.m.day, t.m.stop, t.m.dayLen);
  t.ds.add({ id, kind: side, pts, style: { ...DEFAULT_STYLE }, patch: { pid: nextPid(t.ds.every().map(q => q.patch?.pid)), contract: c, lots: null, inTrade: true, pos: { key: x.key, g0: x.g0, in: x.spotIn, ...(x.n ? { n: x.n } : {}) } }, folder: null, hidden: false, locked: false, tfs: null, tf0: t.tf ?? 5, created: now, updated: now }); return id;
}
/** A side of a patch is switched on (a real target or stop at the level where the side stands) or off (the order goes, the drawing stays). */
export async function switchExit(t: Trades, x: Pos, kind: ExitKind, on: boolean, say: (text: string, bad: boolean) => void, redraw: () => void): Promise<void> {
  const no = whyNot(t); if (no) { say(no, true); return; }
  if (!on) { await send(t, x.key, { [kind]: null } as ExitChange, { [kind]: null }, ++count, say, redraw); return; }
  const d = patchesOf(t.ds.every(), x); if (!d) return; const level = Math.round(Math.round(d.pts[kind === 'tp' ? 1 : 2].p / t.src.priceStep) * t.src.priceStep * 100) / 100, bad = crossed(kind, level, nowOf(t, x), x.up, f);
  if (bad) { say(`${bad} Move the ${kind.toUpperCase()} side of the patch first.`, true); return; } await send(t, x.key, { [kind]: { v: level } } as ExitChange, { [kind]: level }, ++count, say, redraw);
}
/** The chart's price that decides for a trade: futures their own price, options NIFTY. */
const nowOf = (t: Trades, x: { type: string }) => (isFut(x) ? t.src.quote({ type: 'FUT' }).ltp : t.src.tick().spot);
/** Where a target or stop stands on the chart (a premium: the level where the option is worth that). */
export const levelOf = (t: Trades, x: Pos, e: ExitAt | null): number | null => (!e ? null : !e.prem ? e.v : x.spotIn == null ? null : levelForPremium(t.m, contract(x), e.v, x.spotIn, x.g0 ?? t.m.now));
/** ₹ that a point of one unit is worth: 1 in NIFTY. */
const worth = (t: Trades) => t.m.fx?.value ?? 1;
/** ₹ of the whole position at this chart level: futures by points × quantity, options as their patch works it out. */
function rupeesAt(t: Trades, x: Pos, kind: ExitKind, level: number): number {
  if (isFut(x)) return (level - x.avg) * x.qty * worth(t); const d = patchOf(t.ds, x); if (!d) return pnlAt({ c: contract(x), pe: x.avg, q: Math.abs(x.qty) }, t.m.prem(contract(x), level, t.m.now), t.risk.charges, t.m.rates);
  const g = geoOf(d.kind as 'long' | 'short', d.pts), r = planPatch({ ...g, [kind]: level }, d.patch, t.m, t.risk); return kind === 'tp' ? r.tpNet : r.slNet;
}
const mark = (t: Trades, kind: ExitKind, level: number, points: number, rs: number, own?: string): ExitMark => { const K = kind.toUpperCase(); return { level, up: rs >= 0, text: `${K} ${own ?? f(level)} · ${sgn(points)} pts · ${signedMoney(rs, t.m)}`, short: `${K} ${signedRupees(rs)}` }; };
export function exitMark(t: Trades, x: Pos, kind: ExitKind, level: number, own?: string): ExitMark { return mark(t, kind, level, (level - (x.spotIn ?? level)) * (x.up ? 1 : -1), rupeesAt(t, x, kind, level), own); }
/** A level for the button TP or SL pressed without a drag: where the patch suggests it, else the market's usual stop distance away. */
function suggest(t: Trades, kind: ExitKind, x: Pos): number {
  const now = nowOf(t, x), d = patchOf(t.ds, x); if (d) return d.pts[kind === 'tp' ? 1 : 2].p;      // when the price has passed it, the player is asked to move it first
  const far = t.m.stop ?? DEFAULT_SL_POINTS; return now + (x.up ? 1 : -1) * (kind === 'tp' ? far * t.risk.rr : -far);
}

export function tradeMarks(t: Trades): TradeMark[] {
  const { src } = t, step = src.priceStep, out: TradeMark[] = [], can = t.can && src.canSetExits, held = heldOf(src), where = held.length ? (src as unknown as { ownAt: string }).ownAt : '', tag = 'paper' in src ? 'PAPER ' : '';      // real prices: what is only on paper says so
  for (const x of [...src.positionsDetailed(), ...held]) {
    if (!x.qty || x.spotIn == null) continue; const only = held.includes(x), q = asked.get(x.key), fut = isFut(x), now = nowOf(t, x), move = (now - x.spotIn) * (x.up ? 1 : -1), rs = fut ? x.pnl : openPnl(x, t.risk.charges), n = Math.abs(x.lots), more = x.coming ? x.coming.all - x.coming.done : 0, N = lots1(n), of = more ? ` of ${lots1(n + more)}` : '', out2 = x.leaving ? ` · exiting ${lots1(x.leaving.done)} of ${lots1(x.leaving.all)}` : '', name = fut ? '' : `${(x.K as number).toLocaleString('en-IN')} ${x.type}`;
    const show = (kind: ExitKind) => { const mine = x[kind], level = q && q[kind] !== undefined ? q[kind]! : levelOf(t, x, mine); return level == null ? null : exitMark(t, x, kind, level, mine?.prem && q?.[kind] === undefined ? `₹${mine.v.toFixed(2)}` : kind === 'sl' && x.trail != null ? `${f(level)} (follows ${x.trail})` : undefined); };
    out.push({
      key: x.key, kind: 'pos', dir: x.up ? 1 : -1, level: x.spotIn, g0: x.g0, step, can: can && !only, ...(q ? { busy: true } : {}), ...(patchOf(t.ds, x) ? {} : { bare: true }), ...(only ? { fixed: true } : {}), tp: show('tp'), sl: show('sl'), up: rs > 0 ? true : rs < 0 ? false : null,
      title: only ? `${where.toUpperCase()} ${x.qty > 0 ? '' : 'SOLD '}${name || 'FUTURES'} ×${N} @${x.avg.toFixed(2)}` : fut ? `${x.qty > 0 ? 'LONG' : 'SHORT'} ${more ? `${N}${of} lots` : lotsWord(n)}${out2}` : `${tag}${x.qty > 0 ? 'BUY' : 'SELL'} ${name} ×${N}${of} @${x.avg.toFixed(2)}${out2}`, short: fut ? `${x.qty > 0 ? 'LONG' : 'SHORT'} ${N}${of}` : `${name} ×${N}${of}`,
      pnl: `${fut ? '' : 'NIFTY '}${sgn(move)}${fut ? ' pts' : ''} · ${signedMoney(rs, t.m)}`, pnlShort: signedRupees(rs),
      at: (kind, level) => ({ ...exitMark(t, x, kind, level), bad: crossed(kind, level, now, x.up, f) })
    });
  }
  for (const o of src.openOrders()) {
    if ((o.exit && !o.adv) || o.working || o.inst !== 'FUT') continue;  /* an order that is filling shows on the position it makes */ const key = 'o' + o.id, q = asked.get(key), price = q?.price ?? o.price ?? o.trigger ?? 0, dir = o.side > 0 ? 1 : -1, at = (kind: ExitKind, level: number) => mark(t, kind, level, (level - price) * dir, (level - price) * dir * o.qty * worth(t));
    const show = (kind: ExitKind) => { const v = q && q[kind] !== undefined ? q[kind]! : kind === 'tp' ? o.tgt : o.stop; return v == null ? null : at(kind, v); };
    out.push({ key, kind: 'order', dir, level: price, g0: null, step, can, ...(q ? { busy: true } : {}), tp: show('tp'), sl: show('sl'), up: null, pnl: '', pnlShort: '', ...(o.adv ? { plain: true, small: true } : {}), title: `${o.adv ? 'LADDER ' : ''}${o.side > 0 ? 'BUY' : 'SELL'} ${o.type === 'SL' ? 'STOP' : o.adv ? '' : 'LIMIT '}${o.type === 'SL' ? ' ' : ''}${lotsWord(o.qty / src.lotSize)} @ ${f(price)}${o.off ? ' · paused' : ''}`, short: o.adv ? String(o.qty / src.lotSize) : `${o.side > 0 ? 'BUY' : 'SELL'} ${o.qty / src.lotSize} @ ${f(price)}`, at: (kind, level) => ({ ...at(kind, level), bad: wrongSide(kind, level, price, dir > 0, f) }) });
  }
  for (const x of src.advanced()) if (x.k === 'ice') {                        // an iceberg is one line, whatever shows of it (0.37.0)
    const key = 'a' + x.id, q = asked.get(key), level = q?.price ?? x.px!, dir = x.side, left = x.lots - x.done, none = () => ({ level, text: '', short: '', up: true, bad: 'An iceberg has no target or stop. Set them on the position.' });
    out.push({ key, kind: 'order', dir, level, g0: null, step, can, plain: true, ...(q ? { busy: true } : {}), tp: null, sl: null, up: null, pnl: '', pnlShort: '', title: `ICEBERG ${x.side > 0 ? 'BUY' : 'SELL'} ${lots1(left)} of ${lots1(x.lots)} lots @ ${f(level)}${x.st === 'paused' ? ' · paused' : ''}`, short: `ICE ${lots1(left)}`, at: none });
  }
  return out;
}

/** Does what the player did with a line, a button or a box. say: a refusal or a confirmation for the player; redraw: the picture has changed. */
export async function tradeAct(t: Trades, a: TradeAction, say: (text: string, bad: boolean) => void, redraw: () => void): Promise<void> {
  if (a.op === 'patch') { const x = allOf(t.src).find(p => p.key === a.key); if (x && !showPatch(t, x, a.on) && a.on) say('This trade has no entry on the chart, so it cannot have a patch.', true); redraw(); return; }      // only a drawing: the trade does not change
  if (a.op === 'live') { const x = t.src.positionsDetailed().find(p => p.key === a.key); if (x) await switchExit(t, x, a.kind, a.on, say, redraw); return; }
  const { src } = t, order = /^o\d+$/.test(a.key), adv = /^a\d+$/.test(a.key) ? Number(a.key.slice(1)) : 0; if (!t.can) { again.n++; say('Another device runs this market. Trade there, or take the market over here.', true); return; }
  if (adv) {
    if (a.op !== 'close' && a.op !== 'price') return; const n = ++count; if (a.op === 'price') { asked.set(a.key, { n, price: a.level! }); redraw(); }
    const r = await src.remote!.adv!.send(a.op === 'close' ? { a: 'adv', op: 'cancel', id: adv } : { a: 'adv', op: 'edit', id: adv, px: Math.round(a.level!) }); if (asked.get(a.key)?.n === n) asked.delete(a.key); if (!r.ok || a.op === 'close') say(r.message || 'That did not work.', !r.ok); redraw(); return;
  }
  if (a.op === 'close') {
    if (order) { const o = src.openOrders().find(x => 'o' + x.id === a.key); if (!o) return; if (src.multi) { const r = await src.cancelRemote(o.id); if (!r.ok) say(r.message || 'Not cancelled.', true); } else src.cancelOrder(o.id); redraw(); return; }
    if (src.multi) { const r = await src.exitRemote(a.key); say(r.message || (r.ok ? 'Closed at market.' : 'Not closed.'), !r.ok); } else { const bad = src.exitHurts(a.key) ?? src.exitPosition(a.key); say(bad ?? 'Closed at market.', !!bad); } redraw(); return;
  }
  const n = ++count, x = order ? null : src.positionsDetailed().find(p => p.key === a.key), o = order ? src.openOrders().find(p => 'o' + p.id === a.key) : null; if (!x && !o) return;
  let e: ExitChange & { price?: number } = {}; const show: { tp?: number | null; sl?: number | null; price?: number } = {}, put = (kind: ExitKind, level: number | null | undefined) => { if (level === undefined) return; e = { ...e, [kind]: level == null ? null : { v: level } }; show[kind] = level; };
  if (a.op === 'price') { e.price = a.level; show.price = a.level; put('tp', a.tp); put('sl', a.sl); }
  else { const level = a.level !== undefined ? a.level : x ? suggest(t, a.op, x) : (o!.price ?? o!.trigger ?? 0) + (o!.side > 0 ? 1 : -1) * (a.op === 'tp' ? (t.m.stop ?? DEFAULT_SL_POINTS) * t.risk.rr : -(t.m.stop ?? DEFAULT_SL_POINTS)); put(a.op, level == null ? null : Math.round(Math.round(level / src.priceStep) * src.priceStep * 100) / 100); }
  // a target or stop that the price has already passed is not sent; its line, and the side of its patch, stay where the order is (0.40.0)
  if (x && a.op !== 'price') { const v = show[a.op], bad = v == null ? null : crossed(a.op, v, nowOf(t, x), x.up, f); if (bad) { again.n++; say(bad, true); redraw(); return; } }
  await send(t, a.key, e, show, n, say, redraw);
}
async function send(t: Trades, key: string, e: ExitChange & { price?: number }, show: { tp?: number | null; sl?: number | null; price?: number }, n: number, say: (text: string, bad: boolean) => void, redraw: () => void) {
  if (t.src.multi) { asked.set(key, { ...asked.get(key), ...show, n }); redraw(); }
  const r = /^o\d+$/.test(key) ? await t.src.moveOrder(Number(key.slice(1)), e) : await t.src.setExits(key, e);
  if (asked.get(key)?.n === n) asked.delete(key); if (!r.ok) { again.n++; say(r.message || 'That did not work.', true); } redraw();
}
/** The boxes of the Positions card and the patch panel: a level or a premium typed in, null to take it away. */
export async function typeExit(t: Trades, x: Pos, kind: ExitKind, e: ExitAt | null, say: (text: string, bad: boolean) => void, redraw: () => void) { await send(t, x.key, { [kind]: e } as ExitChange, { [kind]: e ? levelOf(t, x, e) : null }, ++count, say, redraw); }
export type { Pos, Ord };
