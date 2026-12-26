// When something is heard (0.38.0): this player's own orders and trades, competitions, and clicks. The bots' trades are never heard: only what stands in
// the player's own account is looked at.
import { useEffect, useRef } from 'react';
import type { ArenaFeed, Hello } from '../core/arena/ArenaFeed';
import type { SimSource } from '../core/data/SimSource';
import { hush, screenSound, sound } from './sound';

/* eslint-disable @typescript-eslint/no-explicit-any */
const MARGIN_LOW = 0.7, MARGIN_FINE = 0.85;
const QUIET = 2500;      // a market that was just opened gets its account in this time: what is in it then is not news
interface Seen { src: object; since: number; list: string[]; n: number; orders: Set<number>; open: Map<number, number> }
/** One line of the trade list. The fills of one order share its number; a device that follows gets the same line as a new object each time. */
const keyOf = (t: any): string => (t.oid != null ? 'o' + t.oid : `${t.t}|${t.name}|${t.side}|${t.qty}|${t.px}|${t.why}`);
const KEEP = 12;
/** How many lines are new at the top of the list; was: its first lines before, n: how long it was. Two trades can look the same, so the length counts
 *  (until the list is full), and the lines below have to fit. No fit: another account. */
export function fresh(now: string[], was: string[], n: number): number {
  if (!was.length) return now.length; const fits = (k: number) => { const m = Math.min(was.length, now.length - k); for (let i = 0; i < m; i++) if (now[k + i] !== was[i]) return false; return m > 0; };
  if (now.length > n && fits(now.length - n)) return now.length - n; for (let k = 0; k < now.length; k++) if (fits(k)) return k; return 0;
}

/** Looks at the account of the market on the screen after every change. The first look only remembers what is there. */
export class TradeEar {
  private was: Seen | null = null;
  look(src: Pick<SimSource, 'mk' | 'remote'>, say: (id: 'placed' | 'filled' | 'tp' | 'sl' | 'square') => void, now = performance.now()) {
    const A = src.mk.A as any, trades = (A.trades as any[]).filter(t => t.why !== 'Quotes'), orders = A.orders as any[], adv = src.remote?.adv?.list() ?? [], lot = A.lot as number, W = this.was;      // a market maker's quotes trade all the time: never heard
    const ids = new Set<number>([...orders.map(o => o.id as number), ...adv.map(x => x.id)]), live = (id: number) => orders.some(o => o.id === id) || adv.some(x => x.id === id && (x.st === 'on' || x.st === 'paused'));
    const keys = trades.map(keyOf), list = keys.slice(0, KEEP); if (!W || W.src !== src || now - W.since < QUIET) { this.was = { src, since: W?.src === src ? W.since : now, list, n: keys.length, orders: ids, open: new Map() }; return; }
    for (const t of trades.slice(0, fresh(keys, W.list, W.n))) {
      const why = String(t.why ?? '');
      if (/target/i.test(why)) say('tp'); else if (/stop-loss|stop level/i.test(why)) say('sl'); else if (/margin call/i.test(why)) say('square');
      else if (t.oid != null && live(t.oid)) { const o = orders.find(x => x.id === t.oid), x = adv.find(y => y.id === t.oid); W.open.set(t.oid, o ? o.all ?? o.lots + (o.done ?? 0) : x!.lots); } else say('filled');
    }
    // an order that filled part by part is heard once, when its last lot is there; not when the rest was cancelled
    for (const [id, all] of W.open) if (!live(id)) { W.open.delete(id); const t = trades.find(x => x.oid === id), x = adv.find(y => y.id === id); if (x ? x.st === 'done' : t && t.qty / lot >= all) say('filled'); }
    for (const o of orders) if (!W.orders.has(o.id) && !o.exit && o.type !== 'MKT' && !o.hot && !(o.done > 0)) say('placed'); for (const x of adv) if (!W.orders.has(x.id) && x.st === 'on' && x.k !== 'lad') say('placed');
    W.list = list; W.n = keys.length; W.orders = ids;
  }
}
export function useTradeSounds(src: SimSource | null, tickKey: string) {
  const ear = useRef(new TradeEar()); useEffect(() => { if (src) ear.current.look(src, sound); }, [src, tickKey]);
  useEffect(() => { if (!src) return; src.onRefused = () => sound('rejected'); return () => { src.onRefused = null; }; }, [src]);
}

/** Is the margin low? It becomes low below 70% of what the positions need, and stays so until it is above 85% again. */
export function marginLow(was: boolean, b: { need: number; equity: number } | null | undefined): boolean { if (!b || !(b.need > 0)) return false; const part = b.equity / b.need; return part < MARGIN_LOW || (was && part < MARGIN_FINE); }
/** The margin of an account that has one: a competition's, or a private market's or replay's: with a fixed margin (NAS100, 0.44.1), or NIFTY with futures or sold options (0.65.0), when it can be closed for it. */
export function marginOf(arena: ArenaFeed | null, src: (Pick<SimSource, 'marginAccount'> & Partial<Pick<SimSource, 'marginUse'>>) | null | undefined): { need: number; equity: number } | null { if (arena) return arena.bal ?? null; const a = src?.marginAccount(); if (a) return { need: a.used, equity: a.equity }; const b = src?.marginUse?.(); return b && b.need > 0 && !b.spared ? { need: b.need, equity: b.equity } : null; }
/** Margin: a word and a sound when it becomes low, once until it is fine again. over: it is fine, or nothing is open any more: the word goes. */
export function useMarginWarning(arena: ArenaFeed | null, src: SimSource | null | undefined, key: string | number, say: (text: string) => void, over: () => void) {
  const low = useRef(false); useEffect(() => {
    const b = marginOf(arena, src), now = marginLow(low.current, b); if (now && !low.current) { sound('margin'); say(`Margin low: your equity covers ${Math.max(0, Math.round(b!.equity / b!.need * 100))}% of the margin. Below 50% the exchange closes your positions.`); } else if (!now && low.current) over(); low.current = now;
  }, [arena, src, key]);      // eslint-disable-line react-hooks/exhaustive-deps
}

/** What happens around a competition: requests, roles, opening, countdown, end. */
export function useCupSounds(hello: Hello | null | undefined, arena: ArenaFeed | null) {
  const was = useRef<{ id: string; st: string; role: string | null; asks: number } | null>(null);
  useEffect(() => {
    if (!hello) return; const now = { id: hello.id, st: hello.st, role: hello.me?.role ?? null, asks: hello.asks ?? 0 }, W = was.current; was.current = now; if (!W || W.id !== now.id) return;
    if (W.st !== now.st) { if (now.st === 'live') sound(W.st === 'lobby' ? 'start' : 'live'); else if (now.st === 'ended') sound('end'); }
    if (!W.role && now.role) sound('approved'); else if (W.role && now.role && W.role !== now.role) sound('role'); if (now.asks > W.asks) sound('join');
  }, [hello]);
  useEffect(() => {
    if (!arena) return; let last = -1; const t = setInterval(() => { const ms = arena.toOpen(), s = ms == null ? -1 : Math.ceil(ms / 1000); if (s !== last && s >= 1 && s <= 5) sound('count'); if (last > 0 && (s === 0 || s === -1) && last <= 5) sound('live'); last = s; }, 200); return () => clearInterval(t);
  }, [arena]);
}

const OPEN = '.overlay, [role=dialog], [role=menu], [role=alertdialog]';
/** Clicks on the terminal's own controls (not on the chart): quiet. Any click or key ends a repeated alert. */
export function useScreenSounds() {
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.('button, [role=tab], [role=switch], input[type=checkbox], input[type=radio], summary') as HTMLElement | null; if (!el || (el as HTMLButtonElement).disabled || el.closest('[data-quiet]')) return;
      if (el.getAttribute('role') === 'tab' || el.closest('.seg')) { screenSound('tab'); return; } const before = document.querySelectorAll(OPEN).length, sw = el.matches('input, [role=switch], [aria-pressed]');
      requestAnimationFrame(() => { const now = document.querySelectorAll(OPEN).length; if (now !== before) screenSound('panel', now > before); else if (sw) screenSound('toggle', el instanceof HTMLInputElement ? el.checked : (el.getAttribute('aria-pressed') ?? el.getAttribute('aria-checked')) === 'true'); else screenSound('click'); });
    };
    document.addEventListener('click', click, true); document.addEventListener('pointerdown', hush, true); document.addEventListener('keydown', hush, true);
    return () => { document.removeEventListener('click', click, true); document.removeEventListener('pointerdown', hush, true); document.removeEventListener('keydown', hush, true); };
  }, []);
}
