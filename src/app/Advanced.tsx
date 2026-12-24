// The panel of players with a role (0.37.0): price ladder, advanced orders with an estimate before they are sent, one list of all orders, and positions
// with every way out. Retail traders do not have it, and the server refuses them (host.ts, barred()). Everything here is this player's own business:
// the others see lots in the order book, without a name and without a mark.
import { inDollars, moneyText } from '../core/money';
import { fillFees, sumFees } from '../core/calc/charges';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as Pointer, type ReactNode } from 'react';
import type { ArenaFeed } from '../core/arena/ArenaFeed';
import { MOST, advName, live, rungs, type Adv, type AdvKind } from '../core/arena/advanced';
import { BASE_LOTS } from '../core/arena/engine';
import { forecast } from '../core/arena/estimate';
import type { Order } from '../core/arena/host';
import { marginOf } from '../core/arena/margin';
import { scaled } from '../core/arena/rules';
import { sizeOf } from '../core/arena/world';
import { DeskTab, stepDay, stepTime } from './Arena';
import { FillBar } from './Exits';
import { f2, inrWords, lots1, usd } from './format';
import { AutoPatchSwitch, PositionsCard, type AutoPatch } from './Positions';
import type { Trades } from './tradeLines';

type Side = 1 | -1;
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN'), lotsWord = (n: number) => `${lots1(n)} lot${n === 1 ? '' : 's'}`, digits = (s: string, most = 6) => s.replace(/\D/g, '').slice(0, most), num = (s: string) => Number(digits(s)), pts1 = (v: number) => String(Math.round(Math.abs(v) * 10) / 10);
const FUT = { type: 'FUT' as const };
/** Lots as they are typed: whole ones in NIFTY, parts of one where the market has them. */
const lotsIn = (feed: ArenaFeed, s: string, most = 6) => (feed.W.parts === 1 ? digits(s, most) : s.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 8)), like = (feed: ArenaFeed, n: number) => String(scaled(n, feed.mp.market, feed.mp.fx?.lot));
/** The order book in lots (the chart's one counts contracts). */
const bookOf = (feed: ArenaFeed) => { const b = feed.eng.book, k = feed.mp.fx?.lot ?? 1; return !b || k === 1 ? b : { lo: b.lo, q: Array.from(b.q, x => Math.round(x / k)) }; };

/** Sends requests one at a time for each button, and keeps the last answer to show it right there. */
function useDesk(feed: ArenaFeed) {
  const [busy, setBusy] = useState(''), [msg, setMsg] = useState<{ k: string; ok: boolean; text: string } | null>(null), box = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (!msg) return; box.current?.scrollIntoView({ block: 'nearest' }); if (!msg.ok) return; const x = setTimeout(() => setMsg(null), 8000); return () => clearTimeout(x); }, [msg]);
  const tell = (k: string, r: { ok: boolean; msg?: string }) => setMsg({ k, ok: r.ok, text: r.msg ?? (r.ok ? 'Done.' : 'That did not work.') });
  const act = async (k: string, m: Record<string, unknown>) => { if (busy) return false; setBusy(k); setMsg(null); const r = await feed.send(m); setBusy(''); tell(k, r); return r.ok; };
  const say = (k: string): ReactNode => msg?.k === k && <p ref={box} className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{moneyText(msg.text)}</p>;
  return { feed, busy, act, say, tell };
}
type Desk = ReturnType<typeof useDesk>;
const touch = (feed: ArenaFeed): [number, number] => { const s = Math.round(feed.src.tick().spot), t = feed.view.touch; return [t?.[0] ?? s - 1, t?.[1] ?? s + 1]; };
const heldOf = (feed: ArenaFeed) => { const p = feed.acct?.state.pos.FUT as { q: number; avg: number } | undefined; return p ? { lots: p.q / feed.mp.lot, avg: p.avg } : { lots: 0, avg: 0 }; };

export function AdvancedTab({ feed, trades, charges, onChanged, wide = null, autoPatch }: { autoPatch: AutoPatch; feed: ArenaFeed; trades: Trades; charges: boolean; onChanged: () => void; wide?: { on: boolean; toggle: () => void } | null }) {
  const d = useDesk(feed), role = feed.hello!.me!.role, R = feed.roles[role], held = heldOf(feed), [pick, setPick] = useState<{ px: number; n: number } | null>(null), off = !feed.open;
  useEffect(() => { feed.eager++; return () => { feed.eager--; }; }, [feed]);
  return (
    <div className="desk-pro">
      <section className="card desk-top" aria-label="My desk"><div className="head"><h2>{R.name}</h2>{wide && <button className="btn small" aria-pressed={wide.on} onClick={wide.toggle} title="Price ladder and orders side by side">{wide.on ? 'Narrow' : 'Wide'}</button>}</div>
        <dl className="kv"><div><dt>{feed.W.inr ? 'Futures held' : 'I hold'}</dt><dd className="mono">{held.lots ? `${held.lots > 0 ? 'long' : 'short'} ${lotsWord(Math.abs(held.lots))} at ${f2(held.avg)}` : 'none'}</dd></div><div><dt>Limit</dt><dd className="mono">{lots1(R.maxLots!)} lots{feed.W.inr ? `, options ${R.maxLots! * 2}` : ''}</dd></div>{feed.bal && <div><dt>Free margin</dt><dd className="mono">{inrWords(feed.bal.free)}</dd></div>}{feed.bal?.take != null && <div><dt title="A larger order is not refused: it only fills more slowly. Closing a position has no such limit.">Fast lots now</dt><dd className="mono">{lots1(feed.bal.take)} of {lots1(R.burst!)}, +{lots1(R.pace)} a second</dd></div>}</dl>
        {off && <p className="note warn-note">{feed.closedText}</p>}{feed.bal?.lock && <p className="note warn-note">{feed.bal.lock}</p>}</section>
      <div className="desk-col"><PriceLadder d={d} off={off} onPrice={px => setPick(p => ({ px, n: (p?.n ?? 0) + 1 }))} /><DeskTab feed={feed} only="role" /></div>
      <div className="desk-col"><OrderForm d={d} off={off} pick={pick} autoPatch={autoPatch} /><OrderList d={d} /><PositionsCard t={trades} arena={feed} charges={charges} onChanged={onChanged} /></div>
    </div>
  );
}

// ---------------------------------------------------------------- the price ladder
/** One of this player's own orders in the ladder. */
interface Own { id: number; side: Side; px: number; label: string; what: string; kind: 'order' | 'ice' | 'tp' | 'sl'; off: boolean }
export function ownOrders(feed: ArenaFeed): Own[] {
  const a = feed.acct, out: Own[] = []; if (!a) return out;
  for (const o of a.state.orders) {
    if (o.inst.type !== 'FUT' || o.hot || (o.type !== 'LMT' && o.type !== 'SL')) continue; const own = o.exit && !o.adv, px = Math.round((o.type === 'LMT' ? o.px : o.trig)!), kind = own ? (o.type === 'LMT' ? 'tp' : 'sl') : 'order';
    out.push({ id: o.id, side: o.side, px, kind, off: !!o.off, label: (kind === 'tp' ? 'TP ' : kind === 'sl' ? 'SL ' : o.type === 'SL' ? 'stop ' : '') + lots1(o.lots), what: `${kind === 'tp' ? 'Target' : kind === 'sl' ? 'Stop' : `${o.side > 0 ? 'Buy' : 'Sell'} ${o.type === 'SL' ? 'stop' : 'limit'}`}, ${lotsWord(o.lots)}` });
  }
  for (const x of a.adv ?? []) if (x.k === 'ice' && live(x)) out.push({ id: x.id, side: x.side, px: x.px!, kind: 'ice', off: x.st === 'paused', label: `${lots1(x.now ?? 0)} of ${lots1(x.lots - x.done)}`, what: `Iceberg, ${x.side > 0 ? 'buy' : 'sell'}: ${lots1(x.now ?? 0)} show, ${lots1(x.lots - x.done)} to go` });
  return out;
}
const moveTo = (o: Own, px: number) => (o.kind === 'ice' ? { a: 'adv', op: 'edit', id: o.id, px } : o.kind === 'order' ? { a: 'ord', op: 'edit', id: o.id, price: px } : { a: 'exits', key: 'FUT', [o.kind]: { v: px } }), takeOff = (o: Own) => (o.kind === 'ice' ? { a: 'adv', op: 'cancel', id: o.id } : o.kind === 'order' ? { a: 'cancel', id: o.id } : { a: 'exits', key: 'FUT', [o.kind]: null });
const KEEP = 'maarg-ladder-lots';
function PriceLadder({ d, off, onPrice }: { d: Desk; off: boolean; onPrice: (px: number) => void }) {
  const [ROW] = useState(() => (matchMedia('(pointer: coarse)').matches ? 34 : 22)), { feed } = d, book = bookOf(feed), keep = KEEP + (feed.W.inr ? '' : '-' + feed.mp.market), [bid, ask] = touch(feed), last = Math.round(feed.src.tick().spot), lo = book?.lo ?? last - 40, n = book?.q.length ?? 81, hi = lo + n - 1, box = useRef<HTMLDivElement>(null), over = useRef(false), used = useRef(0), placed = useRef(false), top = useRef(hi);
  const [lots, setLots] = useState(() => { try { return localStorage.getItem(keep) || like(feed, 5); } catch { return like(feed, 5); } }), [drag, setDrag] = useState<{ o: Own; px: number } | null>(null), [sent, setSent] = useState<{ n: number; side: Side; px: number; lots: number }[]>([]), count = useRef(0), q = Number(lots) || 0;
  const own = ownOrders(feed), at = (px: number, s: Side) => own.filter(o => o.side === s && o.px === px), avg = Math.round(heldOf(feed).avg), most = Math.max(40, ...Array.from(book?.q ?? [0]));
  const centre = () => { const b = box.current; if (b) b.scrollTop = (hi - last) * ROW - b.clientHeight / 2 + ROW / 2; };
  // the ladder stands still, so nothing moves under a pointer or a finger; it goes back to the middle when the price comes to its edge, but not while it is used
  const edge = (b: HTMLDivElement) => { const y = (hi - last) * ROW - b.scrollTop; return y < 1.5 * ROW || y > b.clientHeight - 2.5 * ROW; };
  useLayoutEffect(() => { const b = box.current; if (!b) return; b.scrollTop += (hi - top.current) * ROW; top.current = hi; if (!placed.current) { placed.current = true; centre(); } else if (!over.current && !drag && Date.now() - used.current > 3000 && edge(b)) centre(); }, [hi, last]);      // eslint-disable-line react-hooks/exhaustive-deps
  const send = async (m: Record<string, unknown>) => { const r = await feed.send(m); d.tell('dom', r); };
  const click = async (side: Side, px: number) => { if (off || !(q > 0)) return; const k = ++count.current; setSent(s => [...s, { n: k, side, px, lots: q }]); await send({ a: 'order', o: { inst: FUT, side, lots: q, type: 'LMT', px } }); setSent(s => s.filter(x => x.n !== k)); };
  const rowAt = (y: number) => { const b = box.current!, r = b.getBoundingClientRect(); return hi - Math.max(0, Math.min(n - 1, Math.floor((y - r.top + b.scrollTop) / ROW))); };
  const rowNow = useRef(rowAt), held = useRef<{ o: Own; px: number } | null>(null); rowNow.current = rowAt;
  // the order stays in its row while it is dragged; its new place is drawn there. The window follows the pointer, so nothing gets lost on the way.
  const grab = (e: Pointer<HTMLElement>, o: Own) => {
    if (off || held.current || (e.target as HTMLElement).closest('button')) return; e.preventDefault(); held.current = { o, px: o.px }; setDrag(held.current);
    const move = (x: PointerEvent) => { const g = held.current, p = rowNow.current(x.clientY); if (g && p !== g.px) { held.current = { ...g, px: p }; setDrag(held.current); } };
    const end = (x: PointerEvent | KeyboardEvent) => { if (x instanceof KeyboardEvent && x.key !== 'Escape') return; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); window.removeEventListener('keydown', end); const g = held.current; if (g && x.type === 'pointerup' && g.px !== g.o.px) void send(moveTo(g.o, g.px)).then(() => { held.current = null; setDrag(null); }); else { held.current = null; setDrag(null); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end); window.addEventListener('keydown', end);
  };
  const chips = (px: number, s: Side) => (<>
    {at(px, s).map(o => <span key={o.kind + o.id} className={`oc ${s > 0 ? 'buy' : 'sell'} ${o.kind}${o.off ? ' off' : ''}${drag?.o.id === o.id ? ' drag' : ''}`} title={`${o.what} at ${n0(o.px)}${o.off ? ', paused' : ''}. Drag it to another price.`} onPointerDown={e => grab(e, o)}>{o.label}<button className="x" aria-label={`Cancel: ${o.what} at ${n0(o.px)}`} disabled={off && o.kind !== 'order'} onClick={() => void send(takeOff(o))}>×</button></span>)}
    {drag && drag.px === px && drag.o.side === s && drag.px !== drag.o.px && <span className={`oc ghost ${s > 0 ? 'buy' : 'sell'}`}>{drag.o.label}</span>}
    {sent.filter(x => x.side === s && x.px === px).map(x => <span key={'s' + x.n} className={`oc wait ${s > 0 ? 'buy' : 'sell'}`}>{lots1(x.lots)}…</span>)}</>);
  return (
    <section className="card" aria-label="Price ladder"><div className="head"><h2>Price ladder</h2><label className="dom-lots" title="Lots that one click buys or sells">Lots <input aria-label="Lots a click" className="mono" inputMode={feed.W.inr ? 'numeric' : 'decimal'} value={lots} aria-invalid={!(q > 0) || undefined} onFocus={e => e.target.select()} onChange={e => { const v = lotsIn(feed, e.target.value, 4); setLots(v); try { if (v) localStorage.setItem(keep, v); } catch { /* only for this visit */ } }} /></label><button className="btn small" onClick={centre}>Centre</button></div>
      <div className="dom-head" aria-hidden="true"><span>Mine</span><span>Bid</span><span>Price</span><span>Ask</span><span>Mine</span></div>
      <div className="dom" ref={box} role="group" aria-label="Prices" style={{ '--row': ROW + 'px' } as CSSProperties} onPointerEnter={() => { over.current = true; }} onPointerLeave={() => { over.current = false; used.current = Date.now(); }}>
        {Array.from({ length: n }, (_, i) => { const p = hi - i, k = book?.q[p - lo] ?? 0, b = p <= bid ? k : 0, a = p >= ask ? k : 0; return (
          <div className={`dom-row${p === last ? ' last' : ''}${drag?.px === p ? ' target' : ''}`} key={p}>
            <span className="mine l">{chips(p, 1)}</span>
            <button className="bid mono" disabled={off} aria-label={`Buy ${q || 0} at ${n0(p)}`} title={`Buy ${lotsWord(q || 0)} at ${n0(p)}`} onClick={() => void click(1, p)}><i style={{ width: `${b / most * 100}%` }} />{b ? n0(b) : ''}</button>
            <button className={`px mono${p === avg ? ' avg' : ''}`} title={p === avg ? 'Your average price. A click puts the price into the order form.' : 'Puts this price into the order form'} onClick={() => onPrice(p)}>{n0(p)}</button>
            <button className="ask mono" disabled={off} aria-label={`Sell ${q || 0} at ${n0(p)}`} title={`Sell ${lotsWord(q || 0)} at ${n0(p)}`} onClick={() => void click(-1, p)}><i style={{ width: `${a / most * 100}%` }} />{a ? n0(a) : ''}</button>
            <span className="mine r">{chips(p, -1)}</span>
          </div>); })}
      </div>
      <p className="note tight">Left of the price: buy there. Right: sell there. Drag your own order to move it, × cancels it.</p>{d.say('dom')}
    </section>);
}

// ---------------------------------------------------------------- a new order
type Kind = 'MKT' | 'LMT' | 'SL' | AdvKind;
const KINDS: [Kind, string, string][] = [['MKT', 'Market', 'Fills now; what the market cannot give at once follows until it is done.'], ['LMT', 'Limit', 'Waits in the book at its price.'], ['SL', 'Stop', 'Becomes a market order when the price gets there.'], ['ice', 'Iceberg', 'Waits at one price and shows only a part. When that is filled, the next part comes.'], ['lad', 'Ladder', 'Several limit orders from one price to another, with one press.'], ['twap', 'TWAP', 'Spreads a large order evenly over a time.'], ['vwap', 'VWAP', 'Spreads it over a time in line with the market\'s volume: more when much is traded.']];
const Field = ({ label, value, set, hint, holder, most = 6, lots }: { label: string; value: string; set: (v: string) => void; hint?: string; holder?: string; most?: number; /** a number of lots in this competition */ lots?: ArenaFeed }) => <label className="field"><span>{label}{hint && <small> · {hint}</small>}</span><input aria-label={label} inputMode="numeric" value={value} placeholder={holder} onFocus={e => e.target.select()} onChange={e => set(lots ? lotsIn(lots, e.target.value, most) : digits(e.target.value, most))} /></label>;

function OrderForm({ d, off, pick, autoPatch }: { autoPatch: AutoPatch; d: Desk; off: boolean; pick: { px: number; n: number } | null }) {
  const { feed } = d, R = feed.roles[feed.hello!.me!.role], fx = feed.src.fx, sym = feed.symbol, showMost = scaled(MOST.show, feed.mp.market, feed.mp.fx?.lot), [bid, ask] = touch(feed), mid = (bid + ask) / 2, held = heldOf(feed).lots;
  const [kind, setKind] = useState<Kind>('MKT'), [side, setSide] = useState<Side>(1), [lots, setLots] = useState(() => like(feed, 50)), [close, setClose] = useState(false), [px, setPx] = useState(''), [show, setShow] = useState(() => like(feed, 10)), [vary, setVary] = useState(false), [p1, setP1] = useState(''), [p2, setP2] = useState(''), [n, setN] = useState('10'), [mins, setMins] = useState('20'), [worst, setWorst] = useState('');
  useEffect(() => { if (!pick) return; if (kind === 'lad') { if (!p1 || p2) { setP1(String(pick.px)); setP2(''); } else setP2(String(pick.px)); } else if (kind === 'MKT' || kind === 'twap' || kind === 'vwap') setWorst(String(pick.px)); else setPx(String(pick.px)); }, [pick]);      // eslint-disable-line react-hooks/exhaustive-deps
  const best = side > 0 ? bid : ask, q = Number(lots) || 0, first = p1 ? num(p1) : best - side, end = p2 ? num(p2) : first - side * 19, price = px ? num(px) : kind === 'SL' ? (side > 0 ? ask + 10 : bid - 10) : kind === 'ice' ? best - side * 2 : best, orders = num(n), time = num(mins), far = worst ? num(worst) : null;
  const canClose = held !== 0 && Math.sign(held) === -side && kind !== 'LMT' && kind !== 'SL', only = close && canClose, over = kind === 'twap' || kind === 'vwap', steps = kind === 'lad' ? rungs(first, end, orders, Math.floor(q)) : null;
  const F = forecast({ kind, side, lots: q, mid, book: bookOf(feed), size: !feed.view.tv ? null : feed.W.inr ? feed.view.tv[4] * 1e7 / (mid * feed.mp.lot) / BASE_LOTS : sizeOf(feed.view.tv[1], feed.W) / feed.W.parts, burst: only ? null : R.burst, pace: R.pace, px: price, p1: first, p2: end, n: orders, mins: time }), more = only ? 0 : Math.max(0, Math.abs(held + side * q) - Math.abs(held)), margin = more * (fx ? mid * fx.value * fx.margin : marginOf(null, mid) * feed.mp.lot), free = feed.bal?.free ?? 0;
  const body = kind === 'MKT' && only ? { a: 'exit', key: 'FUT', lots: q } : kind === 'MKT' || kind === 'LMT' || kind === 'SL' ? { a: 'order', o: { inst: FUT, side, lots: q, type: kind, ...(kind === 'LMT' ? { px: price } : kind === 'SL' ? { trig: price } : far ? { worst: far } : {}) } }
    : { a: 'adv', k: kind, side, lots: q, ...(only ? { exit: true } : {}), ...(kind === 'ice' ? { px: price, show: Number(show), vary } : kind === 'lad' ? { p1: first, p2: end, n: orders } : { mins: time, ...(far ? { worst: far } : {}) }) };
  const what = kind === 'MKT' ? 'at market' : kind === 'LMT' ? `at ${n0(price)}` : kind === 'SL' ? `when ${sym} reaches ${n0(price)}` : kind === 'ice' ? `at ${n0(price)}, showing ${show || 0}` : kind === 'lad' ? `in ${orders} orders, ${n0(first)} to ${n0(end)}` : `over ${time} minutes`, bad = !(q > 0) || (kind === 'ice' && !(Number(show) > 0)) || (kind === 'lad' && !steps) || (over && !(time >= 2)), about = KINDS.find(k => k[0] === kind)!;
  return (
    <section className="card" aria-label="New order"><div className="head"><h2>New order</h2><span className="muted small">{sym}{feed.W.inr ? ' futures' : ''}</span></div>
      <div className="seg full wrap" role="group" aria-label="Order type">{KINDS.map(([k, t, h]) => <button key={k} type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} title={h} onClick={() => setKind(k)}>{t}</button>)}</div>
      <form className="desk-form" onSubmit={e => { e.preventDefault(); if (!bad && !off) void d.act('new', body); }}>
        <p className="note tight">{about[2]}</p>
        <div className="t-grid"><div className="seg buy-sell" role="group" aria-label="Side"><button type="button" className={side > 0 ? 'on buy' : ''} aria-pressed={side > 0} onClick={() => setSide(1)}>Buy</button><button type="button" className={side < 0 ? 'on sell' : ''} aria-pressed={side < 0} onClick={() => setSide(-1)}>Sell</button></div><Field label="Lots" value={lots} set={setLots} most={4} lots={feed} /></div>
        {(kind === 'LMT' || kind === 'SL' || kind === 'ice') && <div className="t-grid"><Field label={kind === 'SL' ? `${sym} reaches` : 'Price'} value={px} set={setPx} holder={String(price)} />{kind === 'ice' && <Field label="Show" value={show} set={setShow} most={3} lots={feed} hint={`${feed.W.inr ? 1 : feed.src.fx!.min} to ${lots1(showMost)}`} />}</div>}
        {kind === 'ice' && <label className="check"><input type="checkbox" checked={vary} onChange={e => setVary(e.target.checked)} /> Vary the size of the parts, so it is harder to spot</label>}
        {kind === 'lad' && <><div className="t-grid"><Field label="First price" value={p1} set={setP1} holder={String(first)} /><Field label="Last price" value={p2} set={setP2} holder={String(end)} /></div><div className="t-grid"><Field label="Orders" value={n} set={setN} most={2} hint={`2 to ${MOST.rungs}`} /><p className="note tight self-end">{steps ? `${orders} × about ${n0(q / orders)} lots, ${pts1((end - first) / Math.max(1, orders - 1))} points apart` : 'Too many orders for these prices or lots'}</p></div></>}
        {(over || kind === 'MKT') && <div className="t-grid">{over && <Field label="Minutes" value={mins} set={setMins} most={3} hint="2 to 240" />}<Field label="Worst price" value={worst} set={setWorst} holder="none" hint="waits beyond it" /></div>}
        {canClose && <label className="check"><input type="checkbox" checked={close} onChange={e => setClose(e.target.checked)} /> Only close my position (never beyond zero)</label>}
        <AutoPatchSwitch a={autoPatch} />
        {F && <dl className="kv est" aria-label="Estimate"><dt>Average price</dt><dd className="mono">{kind === 'LMT' || kind === 'ice' ? `${n0(price)} or better` : `about ${n0(F.avg)}`}{Math.abs(F.cost) >= 0.5 && kind !== 'SL' ? ` · ${pts1(F.cost)} points ${F.cost > 0 ? 'worse' : 'better'} than now` : ''}</dd>
          <dt title="Measured average of normal markets. News or a trend can move the price much more.">Effect on {sym}</dt><dd className="mono">{Math.abs(F.move) < 0.5 ? 'hardly any' : `about ${pts1(F.move)} points ${F.move > 0 ? 'up' : 'down'}`}{kind === 'MKT' && F.secs >= 1 ? ` · done in about ${n0(F.secs)} s` : ''}</dd>
          <dt title="Of this order alone. Brokerage counts once, however many parts it takes.">Charges</dt><dd className="mono">{fx ? (fx.fee ? inDollars() ? usd(fx.fee * q) : `${usd(fx.fee * q)} · ${inrWords(fx.fee * q * fx.rate)}` : 'none here') : feed.src.rates.off ? 'none here' : `about ${inrWords(sumFees(fillFees('FUT', side, q * feed.mp.lot * F.avg, 0, feed.src.rates)))}`}</dd>
          <dt>Margin needed</dt><dd className={'mono' + (margin > free ? ' down' : '')}>{margin ? `about ${inrWords(margin)} · free ${inrWords(free)}` : 'none: it closes'}</dd></dl>}
        <button className={'btn place ' + (side > 0 ? 'buy' : 'sell')} type="submit" disabled={off || !!d.busy || bad}>{d.busy === 'new' ? 'Sending…' : `${side > 0 ? 'Buy' : 'Sell'} ${lotsWord(q || 0)} ${what}`}</button>
      </form>{d.say('new')}
    </section>);
}

// ---------------------------------------------------------------- all orders in one list
interface Line { key: string; id: number; adv?: Adv; order?: Order; side: Side; name: string; price: string; all: number; done: number; avg: number | null; status: string; paused: boolean; kids?: Order[] }
function OrderList({ d }: { d: Desk }) {
  const { feed } = d, a = feed.acct, [open, setOpen] = useState(''), [edit, setEdit] = useState(''), [old, setOld] = useState(false); if (!a) return null;
  const names = new Map(feed.src.openOrders().map(o => [o.id, o.name])), [bid, ask] = touch(feed), day = stepDay(feed.src, feed.view.G), O = a.state.orders;
  const plain = (o: Order): Line => { const fut = o.inst.type === 'FUT', far = fut && o.worst != null && (o.side > 0 ? ask > o.worst : bid < o.worst), taking = o.type === 'MKT' || !!o.hot, fp = (v: number) => (fut ? n0(v) : f2(v)); return { key: 'o' + o.id, id: o.id, order: o, side: o.side, name: (o.exit ? 'Exit' : o.type === 'MKT' ? 'Market' : o.type === 'LMT' ? 'Limit' : 'Stop') + (fut ? '' : ` ${names.get(o.id) ?? ''}`), price: o.type === 'LMT' ? fp(o.px!) : o.type === 'SL' ? fp(o.trig!) : o.worst != null ? `up to ${fp(o.worst)}` : 'market', all: o.all ?? o.lots + (o.done ?? 0), done: o.done ?? 0, avg: o.done ? o.val! / o.done : null, paused: !!o.off, status: o.off ? 'Paused' : far ? 'Waits for the price' : taking ? 'Filling' : o.done ? 'Partly filled' : 'Waiting' }; };
  const advanced = (x: Adv): Line => { const kids = x.k === 'lad' ? O.filter(o => o.adv === x.id) : undefined; return { key: 'a' + x.id, id: x.id, adv: x, side: x.side, name: advName(x) + (x.exit ? ' (closes)' : ''), price: x.k === 'ice' ? n0(x.px!) : x.k === 'lad' ? `${n0(x.p1!)} to ${n0(x.p2!)}` : x.worst != null ? `up to ${n0(x.worst)}` : 'market', all: x.lots, done: x.done, avg: x.done ? x.val / x.done : null, paused: x.st === 'paused', kids, status: x.st === 'paused' ? 'Paused' : x.st === 'done' ? 'Done' : x.st === 'off' ? x.why || 'Stopped' : x.why || (x.k === 'ice' ? `Showing ${lots1(x.now ?? 0)}` : x.k === 'lad' ? `${kids!.length} waiting` : `Until ${stepTime(feed.src, x.to!, day)}`) }; };
  const lines = [...O.filter(o => !o.adv && (!o.exit || o.type === 'MKT' || o.hot)).map(plain), ...(a.adv ?? []).filter(live).map(advanced)].sort((x, y) => y.id - x.id), over = (a.adv ?? []).filter(x => !live(x)).map(advanced), run = !!d.busy;
  const row = (l: Line, done = false) => (<Fragment key={l.key}>
    <tr className={(l.paused ? 'off ' : '') + (done ? 'over' : '')}><th scope="row"><b className={l.side > 0 ? 'up' : 'down'}>{l.side > 0 ? 'Buy' : 'Sell'}</b> {l.name}{l.kids && !done && <button className="link-btn" aria-expanded={open === l.key} aria-label={`Orders of the ladder ${l.price}`} onClick={() => setOpen(open === l.key ? '' : l.key)}>{open === l.key ? '▴' : '▾'}</button>}</th>
      <td className="mono" data-l="Price">{l.price}</td><td className="mono" data-l="Filled">{lots1(l.done)}<small className="muted"> of {lots1(l.all)}</small><FillBar done={l.done} all={l.all} /></td><td className="mono" data-l="Left">{lots1(l.all - l.done)}</td><td className="mono" data-l="Average">{l.avg == null ? '–' : f2(l.avg)}</td><td data-l="Status">{l.status}</td>
      <td className="acts">{!done && <><button className="icon-btn" aria-label={`Change ${l.name}`} title="Change" aria-expanded={edit === l.key} disabled={run} onClick={() => setEdit(edit === l.key ? '' : l.key)}>✎</button><button className="icon-btn" aria-label={`${l.paused ? 'Resume' : 'Pause'} ${l.name}`} title={l.paused ? 'Go on' : 'Pause'} disabled={run} onClick={() => void d.act('list', { a: l.adv ? 'adv' : 'ord', op: l.paused ? 'resume' : 'pause', id: l.id })}>{l.paused ? '▶' : '❚❚'}</button><button className="icon-btn" aria-label={`Cancel ${l.name}`} title={l.done ? 'Cancel the rest' : 'Cancel'} disabled={run} onClick={() => void d.act('list', l.adv ? { a: 'adv', op: 'cancel', id: l.id } : { a: 'cancel', id: l.id })}>×</button></>}</td></tr>
    {edit === l.key && !done && <tr className="edit"><td colSpan={7}><EditOrder l={l} d={d} onClose={() => setEdit('')} /></td></tr>}
    {open === l.key && l.kids?.map(k => row({ ...plain(k), name: 'Order' }))}
  </Fragment>);
  const head = <thead><tr><th scope="col">Order</th><th scope="col">Price</th><th scope="col">Filled</th><th scope="col">Left</th><th scope="col">Average</th><th scope="col">Status</th><th scope="col"><span className="sr">Actions</span></th></tr></thead>;
  return (
    <section className="card" aria-label="My orders"><div className="head"><h2>My orders</h2><span className="muted">{lines.length || ''}</span></div>
      {!lines.length ? <p className="note">No order is waiting.</p> : (<><table className="ord-list">{head}<tbody>{lines.map(l => row(l))}</tbody></table>
        <div className="row-gap tight"><button className="btn small" disabled={run || !lines.some(l => l.side > 0)} onClick={() => void d.act('list', { a: 'cancelAll', side: 1 })}>Cancel all buys</button><button className="btn small" disabled={run || !lines.some(l => l.side < 0)} onClick={() => void d.act('list', { a: 'cancelAll', side: -1 })}>Cancel all sells</button><button className="btn small danger" disabled={run} onClick={() => void d.act('list', { a: 'cancelAll' })} title="Targets and stops of open positions stay">Cancel everything</button></div></>)}
      {d.say('list')}
      {over.length > 0 && <><button className="link-btn" aria-expanded={old} onClick={() => setOld(!old)}>{old ? 'Hide' : 'Show'} the last {over.length} finished</button>{old && <table className="ord-list">{head}<tbody>{over.map(l => row(l, true))}</tbody></table>}</>}
    </section>);
}
function EditOrder({ l, d, onClose }: { l: Line; d: Desk; onClose: () => void }) {
  const x = l.adv, o = l.order, over = x?.k === 'twap' || x?.k === 'vwap', price0 = o ? (o.type === 'LMT' ? o.px : o.type === 'SL' ? o.trig : null) : x!.k === 'ice' ? x!.px : null;
  const [lots, setLots] = useState(String(l.all)), [px, setPx] = useState(price0 == null ? '' : String(price0)), [show, setShow] = useState(String(x?.show ?? '')), [p1, setP1] = useState(String(x?.p1 ?? '')), [p2, setP2] = useState(String(x?.p2 ?? '')), [n, setN] = useState(String(x?.n ?? '')), [mins, setMins] = useState(''), [worst, setWorst] = useState(String((o ? o.worst : x!.worst) ?? '')), dec = o != null && o.inst.type !== 'FUT';
  const m: Record<string, unknown> = { a: x ? 'adv' : 'ord', op: 'edit', id: l.id }; if (Number(lots) !== l.all) m.lots = Number(lots);
  if (o) { if (price0 != null && Number(px) !== price0) m.price = Number(px); if (o.type === 'MKT' && worst !== String(o.worst ?? '')) m.worst = worst ? Number(worst) : null; }
  else if (x!.k === 'ice') { if (num(px) !== x!.px) m.px = num(px); if (Number(show) !== x!.show) m.show = Number(show); } else if (x!.k === 'lad') { if (num(p1) !== x!.p1) m.p1 = num(p1); if (num(p2) !== x!.p2) m.p2 = num(p2); if (num(n) !== x!.n) m.n = num(n); } else { if (mins) m.mins = num(mins); if (worst !== String(x!.worst ?? '')) m.worst = worst ? num(worst) : null; }
  const none = Object.keys(m).length === 3;
  return (<form className="desk-form" onSubmit={e => { e.preventDefault(); if (none) { onClose(); return; } void d.act('list', m).then(ok => { if (ok) onClose(); }); }}>
    <div className="t-grid"><Field label="Lots in all" value={lots} set={setLots} most={4} lots={d.feed} hint={l.done ? `${lots1(l.done)} are done` : undefined} />{price0 != null && <label className="field">Price<input inputMode="decimal" value={px} onChange={e => setPx(dec ? e.target.value.replace(/[^\d.]/g, '') : digits(e.target.value))} /></label>}{x?.k === 'ice' && <Field label="Show" value={show} set={setShow} most={3} lots={d.feed} />}{x?.k === 'lad' && <Field label="Orders" value={n} set={setN} most={2} />}{over && <Field label="Minutes from now" value={mins} set={setMins} most={3} holder="as planned" />}{(over || o?.type === 'MKT') && <Field label="Worst price" value={worst} set={setWorst} holder="none" />}</div>
    {x?.k === 'lad' && <div className="t-grid"><Field label="First price" value={p1} set={setP1} /><Field label="Last price" value={p2} set={setP2} /></div>}
    <div className="row-gap tight"><button className="btn small primary" type="submit" disabled={!!d.busy}>{d.busy === 'list' ? 'Sending…' : 'Save'}</button><button className="btn small" type="button" onClick={onClose}>Close</button></div></form>);
}
