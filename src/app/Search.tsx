// The search bar (0.53.0): one place for everything that can be opened. NIFTY and NAS100 to trade, an option in words ("24100 pe"), the competitions, and real charts to look at.
// Ctrl+K, the button in the top bar, and on a phone also in the Markets window. Arrow keys choose, Enter opens.
import { useEffect, useMemo, useRef, useState } from 'react';
import { MARKETS, type MarketId } from '../core/markets';
import type { Hello } from '../core/arena/ArenaFeed';
import { FRESH, POPULAR, asSymbol, findInstruments, fits, instrument, readOption, type Instrument, type OptionAsk } from '../core/instruments';
import { keyText } from './keys';
import { useDialog } from './inputs';
import { stateWord } from './MarketMenu';

/** Something that can be opened. */
interface Hit { key: string; name: string; full: string; tag: 'SIM' | 'MULTI' | 'REAL' | 'REPLAY' | 'TEST'; /** a word about it now */ state?: string; tone?: 'ok' | 'wait'; run: () => void }
export interface OptionHit { key: string; name: string; full: string; price: string; run: () => void }
interface Props {
  /** The SIM market or the competition that is on the screen now. */ market: MarketId | null; cup: string | null; tag: 'SIM' | 'MULTI' | 'REPLAY' | 'REAL'; /** what real NIFTY says of itself, when a broker is connected (0.57.0) */ nifty?: { state: string; ok: boolean } | null;
  cups: Hello[]; may: (h: Hello) => boolean;
  /** Options that fit, with their price now; null: the market on the screen has none. */ options: (ask: OptionAsk) => OptionHit[] | null;
  /** The real charts he keeps at hand. */ favs: string[];
  /** What BACKTEST has (0.59.0). */ tests: { key: string; name: string; full: string; here?: boolean; run: () => void }[];
  onMarket: (m: MarketId) => void; onCup: (h: Hello) => void; onReal: (id: string) => void; onClose: () => void;
}
const about: Record<MarketId, string> = { nifty: 'options and futures, your own market', nas100: 'from 0.1 lots, your own market' }, also: Record<MarketId, string> = { nifty: 'nifty50 index sim', nas100: 'nasdaq us100 ustec index sim' };

export function Search({ market, cup, tag, nifty, cups, may, options, favs, tests, onMarket, onCup, onReal, onClose }: Props) {
  const dlg = useDialog(onClose), [q, setQ] = useState(''), [on, setOn] = useState(0), box = useRef<HTMLDivElement>(null), replay = tag === 'REPLAY';
  const parts = useMemo((): { head: string; hits: Hit[]; note?: string }[] => {
    const open = (f: () => void) => () => { onClose(); f(); }, t = q.trim(), real = (x: Instrument): Hit => ({ key: x.id, name: x.name, full: x.full, tag: 'REAL', ...(x.id === 'NSE:NIFTY' && nifty ? { state: nifty.state, tone: nifty.ok ? 'ok' as const : undefined } : { state: FRESH[x.fresh], tone: x.fresh === 'live' ? 'ok' as const : undefined }), run: open(() => onReal(x.id)) });
    const sims = (Object.keys(MARKETS) as MarketId[]).map((m): Hit & { s: number } => ({ s: fits(t, MARKETS[m].name, also[m]), key: 'sim:' + m, name: MARKETS[m].name, full: about[m], tag: 'SIM', state: m === market ? 'you are here' : undefined, run: open(() => onMarket(m)) })).filter(h => h.s > 0);
    const multi = cups.filter(h => h.st !== 'ended').map((h): Hit & { s: number } => ({ s: fits(t, h.name, MARKETS[h.market ?? 'nifty'].name + ' multiplayer competition cup'), key: 'cup:' + h.id, name: h.name, full: `${MARKETS[h.market ?? 'nifty'].name}, ${h.players} player${h.players === 1 ? '' : 's'}`, tag: 'MULTI', state: h.id === cup ? 'you are here' : may(h) ? stateWord(h) : 'not joined yet', tone: stateWord(h) === 'LIVE' ? 'ok' : undefined, run: open(() => onCup(h)) })).filter(h => h.s > 0);
    const past = (t ? tests : tests.slice(0, 1)).map((x): Hit & { s: number } => ({ s: fits(t, x.name, 'backtest bar replay past history candles file ' + x.full) * 0.9, key: 'test:' + x.key, name: x.name, full: x.full, tag: 'TEST', state: x.here ? 'you are here' : undefined, run: open(x.run) })).filter(h => h.s > 0);
    const ask = readOption(t), opt = ask && options(ask), out: { head: string; hits: Hit[]; note?: string }[] = [];
    if (ask) out.push(opt ? { head: 'NIFTY options', hits: opt.map(o => ({ key: o.key, name: o.name, full: o.full, tag, state: o.price, run: open(o.run) })), note: opt.length ? undefined : 'No such strike or expiry in the option chain now.' } : { head: 'NIFTY options', hits: [{ key: 'sim:options', name: 'NIFTY', full: 'its options are in the NIFTY market', tag: 'SIM', run: open(() => onMarket('nifty')) }] });
    if (sims.length || multi.length || past.length) out.push({ head: 'Trade', hits: [...sims, ...multi, ...past].sort((a, b) => b.s - a.s) });
    if (!t) out.push({ head: favs.length ? 'Your real charts' : 'Real charts, to look at', hits: [...new Set(favs.length ? favs : POPULAR)].map(id => { const x = instrument(id); return x ? real(x) : { key: id, name: id.split(':').pop()!, full: id, tag: 'REAL' as const, run: open(() => onReal(id)) }; }) });
    else {
      const found = findInstruments(t, 9), s = asSymbol(t); if (found.length) out.push({ head: 'Real charts, to look at', hits: found.map(real) });
      if (s && !found.some(x => x.id === s || x.name === s)) out.push({ head: 'Something else', hits: [{ key: 'any', name: s, full: 'look for it on TradingView’s chart', tag: 'REAL', run: open(() => onReal(s)) }] });
    }
    return out;
  }, [q, market, cup, tag, nifty?.state, cups, may, options, favs, tests, onMarket, onCup, onReal, onClose]);
  const all = parts.flatMap(p => p.hits), at = Math.min(on, all.length - 1); useEffect(() => setOn(0), [q]);
  useEffect(() => { box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [at, q]);
  const key = (e: React.KeyboardEvent) => { const go = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (go && all.length) { e.preventDefault(); setOn((at + go + all.length) % all.length); } else if (e.key === 'Enter' && all[at]) { e.preventDefault(); all[at].run(); } };
  let n = -1;
  return (
    <div className="overlay find" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog find-dlg" role="dialog" aria-modal="true" aria-label="Search" tabIndex={-1} ref={dlg} onKeyDown={key}>
        <div className="find-top"><Glass /><input autoFocus type="text" role="combobox" aria-expanded="true" aria-controls="find-list" aria-activedescendant={all[at] ? 'find-' + at : undefined} aria-label="Search markets, options and charts" placeholder="NIFTY, NAS100, 24100 PE, gold, Reliance…" value={q} onChange={e => setQ(e.target.value)} autoComplete="off" autoCorrect="off" spellCheck={false} />
          {q && <button type="button" className="find-x" onClick={() => { setQ(''); dlg.current?.querySelector('input')?.focus(); }} aria-label="Clear">×</button>}<button type="button" className="btn small" onClick={onClose}>Close</button></div>
        <div className="find-list" id="find-list" role="listbox" aria-label="What was found" ref={box}>
          {parts.map(p => <div key={p.head} role="group" aria-label={p.head}><h3>{p.head}</h3>
            {p.note && <p className="note tight">{p.note}</p>}
            {p.hits.map(h => { const i = ++n; return <button key={h.key} id={'find-' + i} type="button" role="option" aria-selected={i === at} className={'find-hit' + (i === at ? ' on' : '')} onPointerMove={() => { if (i !== at) setOn(i); }} onClick={h.run}>
              <span className="fh-n"><b>{h.name}</b><span>{h.full}</span></span>{h.state && <span className={'fh-s' + (h.tone ? ' ' + h.tone : '')}>{h.state}</span>}<span className={'pill fh-t ' + h.tag.toLowerCase()}>{h.tag}</span></button>; })}</div>)}
          {!all.length && <p className="note">Nothing found for “{q.trim()}”. Try the name of an index, a currency pair, a share, or a strike like 24100 PE.</p>}
          {replay && <p className="note">Bar Replay is open: opening another market closes it. It stays saved.</p>}
        </div>
      </div>
    </div>);
}
export const Glass = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>;
/** The bar itself, in the top bar and in the Markets window. */
export function FindButton({ onClick, wide }: { onClick: () => void; wide?: boolean }) {
  const k = keyText('search'), b = <button type="button" className={'find-btn' + (wide ? ' wide' : '')} onClick={onClick} aria-label="Search markets, options and charts" title={`Search: NIFTY, NAS100, an option like 24100 PE, gold, forex, shares${k ? ` (${k})` : ''}`}><Glass /><span>{wide ? 'Search NIFTY, NAS100, 24100 PE, gold…' : 'Search'}</span>{k && <kbd>{k.replace('+', ' ')}</kbd>}</button>; return wide ? b : <span className="find-box">{b}</span>;
}
