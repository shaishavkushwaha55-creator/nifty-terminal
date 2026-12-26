import { cityOf, shownZone } from '../core/time';
import type { MarkBook } from './TradeMarks';
import type { ArenaFeed } from '../core/arena/ArenaFeed';
import { ROLES } from '../core/arena/rules';
import { AdvancedTab } from './Advanced';
import { CupTab, DeskTab } from './Arena';
import { pro } from './Positions';
import { useEffect, useState } from 'react';
import type { OptionChain, Tick } from '../core/data/DataSource';
import { f2, leftText, speedLabel } from './format';
import { ContractsToday, Turnover, lotsShort } from './Market';
import type { SimSource } from '../core/data/SimSource';
import { SimClock } from './SimClock';
import { MarketLab } from './MarketLab';
import type { DayLimits } from '../core/calc/guard';
import { TradePanel, type TicketPreset } from './TradePanel';
import { FxPanel } from './FxPanel';
import type { AutoPatch } from './Positions';
import type { RiskPrefs } from '../core/patch';
import { ObjectTree } from './ObjectTree';
import { DataWindow } from './DataWindow';
import type { DrawingSet } from '../chart/drawings';
import type { TF } from '../chart/Chart';
import type { FxPrefs } from '../core/markets';
import { SettleNote } from './SettleNote';

/** The last "open this tab" that was done: showing the panel again later does not repeat it. */
let lastOpen = 0;
const d2 = (d?: number) => d == null ? '–' : (Math.abs(d) < 0.005 ? 0 : d).toFixed(2);
export type Q = { delta?: number; iv?: number; theta?: number; gamma?: number; vega?: number; v?: number };
/** The Greek shown next to each price (0.19.0); theta in ₹ per day (a session and the night after it, 0.19.1) for one unit, vega in ₹ per 1% IV. */
export const GREEKS: { k: 'delta' | 'iv' | 'theta' | 'gamma' | 'vega' | 'v'; label: string; hint: string; fmt: (q: Q) => string }[] = [
  { k: 'delta', label: 'Δ', hint: 'Delta: premium change for 1 point of NIFTY', fmt: q => d2(q.delta) },
  { k: 'iv', label: 'IV', hint: 'Implied volatility, % a year', fmt: q => (q.iv == null ? '–' : (q.iv * 100).toFixed(1)) },
  { k: 'theta', label: 'Θ', hint: 'Theta: ₹ lost per day, a session and the night after it (1 unit), if nothing else changes', fmt: q => (q.theta == null ? '–' : q.theta.toFixed(2)) },
  { k: 'gamma', label: 'Γ', hint: 'Gamma: change in delta for 1 point of NIFTY', fmt: q => (q.gamma == null ? '–' : q.gamma.toFixed(4)) },
  { k: 'vega', label: 'Vega', hint: 'Vega: ₹ for 1% more IV (1 unit)', fmt: q => (q.vega == null ? '–' : q.vega.toFixed(2)) },
  { k: 'v', label: 'Vol', hint: 'Volume: lots traded today', fmt: q => (q.v == null ? '–' : lotsShort(q.v)) }
];

interface Props {
  xray: boolean; tickKey: number; src: SimSource; chain: OptionChain; tick: Tick; seed: number; steps: number; speed: number; playing: boolean;
  canTrade: boolean; chargesInPnl: boolean; onCharges: (on: boolean) => void;
  /** What the order ticket stands on; a target or stop was changed in the Positions card (0.35.0). */
  onKind?: (k: 'CE' | 'PE' | 'FUT') => void; onTraded?: () => void;
  ds: DrawingSet; dsVersion: number; selDrawing: string[]; onSelDrawing: (ids: string[]) => void; tf: TF;
  onPick: (type: 'CE' | 'PE', K: number) => void;
  /** A ticket filled from a patch ("Trade this patch"). */
  ticket: TicketPreset | null;
  risk: RiskPrefs;
  /** Multiplayer (0.21.0): the shared market; no Market Lab, and trading waits for the gatekeeper (0.21.1). */
  multi?: { name: string; players: number; closedText: string } | null;
  /** A competition with a live market (0.30.0): Ranking (with news) and Desk (the tools of a role) instead of Lab and Status. */
  arena?: ArenaFeed | null; onAskRole?: () => void;
  /** The panel of a role in two columns: makes the side panel wide, or as it was (0.37.0); absent where there is no room. */
  wide?: { on: boolean; toggle: () => void } | null;
  /** Daily guardrails (0.22.0). */
  dayLimits?: DayLimits;
  /** This device only follows the market (0.27.1): the Market Lab is read only. */
  following?: boolean;
  /** Google has not said yet where this market stands (0.66.0). */
  waiting?: boolean;
  /** Bar Replay (0.27.0): where the replay stands; the panel shows its prices, account and drawings. No Market Lab there. */
  replay?: { when: string; started: string; drawings: number; /** on candles from a file (0.59.0) */ test?: boolean } | null;
  /** Quick marks for the journal next to each closed trade (0.28.0). */
  marks?: MarkBook;
  /** Open this tab now (Object tree… in a drawing's menu, 0.29.0). */
  openTab?: { tab: 'objects' | 'trade'; n: number } | null;
  /** A trade that fills gets its patch on the chart by itself (0.40.0). */
  autoPatch: AutoPatch;
  /** The Lab of a market in dollars: another rate, lot, margin or commission (0.43.0). */
  onMoney?: (v: FxPrefs) => string | null;
}

/** "09:15 to 15:30 (Kolkata)": the session on the market's day, in the player's time zone (0.39.0). */
const hours = (src: SimSource) => { const mk = src.mk, d = mk.now().d, g = d * mk.DAY; return `${mk.clock(g)} to ${mk.clock(g + mk.lenOf(d) - 1, 60)} (${cityOf(shownZone())})`; };
export function Dock({ xray, tickKey, src, chain, tick, seed, steps, speed, playing, canTrade, onKind, onTraded, chargesInPnl, onCharges, ds, dsVersion, selDrawing, onSelDrawing, tf, onPick, ticket, risk, multi, dayLimits, replay, following, waiting = false, marks, openTab, arena: feed = null, onAskRole, wide = null, autoPatch, onMoney }: Props) {
  const name = src.def.name, chainOf = src.def.options;                 // a market without options has no chain (0.43.0)
  const arena = replay ? null : feed, desk = !!arena?.hello?.me && ROLES[arena.hello.me.role].tools.length > 0;
  // 0.26.0: the tab stays when the terminal reopens the market (a following device switching to the market of the device that
  // runs it) or the page is reloaded; kept for this browser tab only
  type DockTab = 'trade' | 'chain' | 'objects' | 'lab' | 'sim' | 'cup' | 'desk';
  const [tab, setTabState] = useState<DockTab>(() => { try { const t = sessionStorage.getItem('maarg-dock-tab'); return t === 'trade' || t === 'objects' || t === 'lab' || t === 'sim' || t === 'cup' || t === 'desk' ? t : 'chain'; } catch { return 'chain'; } });
  const setTab = (t: DockTab) => { setTabState(t); try { sessionStorage.setItem('maarg-dock-tab', t); } catch { /* storage off: the tab is not remembered */ } };
  useEffect(() => { if (((multi || replay) && tab === 'lab') || (!arena && tab === 'cup') || (!desk && tab === 'desk')) setTabState(arena ? 'cup' : chainOf ? 'chain' : 'trade'); else if (arena && tab === 'sim') setTabState('cup'); else if (!chainOf && tab === 'chain') setTabState('trade'); }, [multi, replay, tab, arena, desk, chainOf]);   // Multiplayer and a replay have no Lab
  const [preset, setPreset] = useState<TicketPreset | null>(null);
  useEffect(() => { if (openTab && openTab.n > lastOpen) { lastOpen = openTab.n; setTab(openTab.tab); } }, [openTab?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [data, setData] = useState(false);                          // Objects: the tree, or the data window (0.32.0)
  const [expIdx, setExpIdx] = useState(0);
  const [greek, setGreek] = useState<(typeof GREEKS)[number]['k']>('delta');
  const expiries = src.expiryList();
  const ch = expIdx === 0 ? chain : src.getOptionChain(6, expIdx);
  const lotsKnown = ch.rows.some(r => r.ce.v != null || r.pe.v != null) || !!src.shared, gl = GREEKS.find(g => g.k === greek && (g.k !== 'v' || lotsKnown)) ?? GREEKS[0], most = Math.max(1, ...ch.rows.map(r => Math.max(r.ce.v ?? 0, r.pe.v ?? 0)));
  const vol = (q: Q, side: 'ce' | 'pe') => (gl.k === 'v' && q.v ? <i className={'vol-bar ' + side} style={{ width: `${q.v / most * 100}%` }} aria-hidden="true" /> : null), chainExp = tab === 'chain' && gl.k === 'v' ? expiries[expIdx]?.d ?? null : null;
  useEffect(() => { src.shared?.look({ ch: chainExp }); return () => src.shared?.look({ ch: null }); }, [src, chainExp]);
  const atmRow = ch.rows.find(r => r.K === ch.atm), atmIv = atmRow?.ce.iv != null ? `${(atmRow.ce.iv * 100).toFixed(1)}%` : '–';
  const tYears = atmRow?.ce.T, exp = expiries[expIdx]?.d, today = exp != null && exp === src.mk.now().d, secs = src.sessionSeconds(), mins = today ? Math.max(0, src.mk.minsLeft(exp) + (secs == null || secs % 60 === 0 ? 0 : 1)) : 0;      // on its last day an expiry has minutes left (0.62.0); in a replay the minute shown is over
  const daysLeft = today ? leftText(mins) : tYears == null ? '' : `${(tYears * 252).toFixed(tYears * 252 < 2 ? 2 : 1)} days left`;
  useEffect(() => { if (ticket) { setPreset(ticket); setTab('trade'); } }, [ticket?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (kind: 'CE' | 'PE', strike: number, exp?: number) => { setPreset({ kind, strike, nonce: Date.now(), ...(exp != null && expIdx > 0 ? { exp } : {}) }); onPick(kind, strike); setTab('trade'); };
  return (
    <aside className="dock" aria-label="Side panel">
      <div className="seg full" role="tablist" aria-label="Panels">
        <button role="tab" aria-selected={tab === 'trade'} className={tab === 'trade' ? 'on' : ''} onClick={() => setTab('trade')}>Trade</button>
        {chainOf && <button role="tab" aria-selected={tab === 'chain'} className={tab === 'chain' ? 'on' : ''} onClick={() => setTab('chain')} aria-label="Option Chain" title="Option Chain">Chain</button>}
        <button role="tab" aria-selected={tab === 'objects'} className={tab === 'objects' ? 'on' : ''} onClick={() => setTab('objects')}>Objects</button>
        {!multi && !replay && <button role="tab" aria-selected={tab === 'lab'} className={tab === 'lab' ? 'on' : ''} onClick={() => setTab('lab')} aria-label="Market Lab" title="Market Lab: market events and intensity">Lab</button>}
        {arena ? <button role="tab" aria-selected={tab === 'cup'} className={tab === 'cup' ? 'on' : ''} onClick={() => setTab('cup')} title="The competition: ranking, news, where the money went">Ranking</button>
          : <button role="tab" aria-selected={tab === 'sim'} className={tab === 'sim' ? 'on' : ''} onClick={() => setTab('sim')} title="Simulation status">Status</button>}
        {desk && <button role="tab" aria-selected={tab === 'desk'} className={tab === 'desk' ? 'on' : ''} onClick={() => setTab('desk')} title="The tools of your role">Desk</button>}
      </div>
      {tab === 'chain' && chainOf && (
        <section className="card" aria-label="Option chain">
          <div className="head"><h2>Option Chain</h2>
            <select className="ch-exp" aria-label="Expiry" value={expIdx} onChange={e => setExpIdx(Number(e.target.value))}>
              {expiries.map((x, i) => <option key={x.d} value={i}>{x.label}</option>)}
            </select></div>
          <div className="ch-bar">
            <div className="seg" role="group" aria-label="Greek shown">
              {GREEKS.filter(g => g.k !== 'v' || lotsKnown).map(g => <button key={g.k} className={greek === g.k ? 'on' : ''} aria-pressed={greek === g.k} title={g.hint} onClick={() => setGreek(g.k)}>{g.label}</button>)}
            </div>
            <span className="muted small mono" title={`At-the-money volatility, a year: how much NIFTY moved ${arena && !arena.mp.gen ? 'in the last hour' : 'in the last hours and days; a fall makes it higher'}. Then the time left to this expiry${today ? '' : ` in sessions; each night before it counts as 0.18 of one${src.endsAtAverage(exp) ? ', and its last half hour less than its length, because it is settled at the average of it' : ''}`}`}>IV {atmIv} · {daysLeft}</span>
          </div>
          <SettleNote src={src} exp={exp} />
          <div className="table-box">
            <table className="chain">
              <thead><tr><th scope="col">CE LTP</th><th scope="col">CE {gl.label}</th><th scope="col">Strike</th><th scope="col">PE {gl.label}</th><th scope="col">PE LTP</th></tr></thead>
              <tbody>
                {ch.rows.map(r => (
                  <tr key={r.K} className={r.K === ch.atm ? 'atm' : ''}>
                    <td className="mono"><button className="ltp-btn" onClick={() => pick('CE', r.K, expiries[expIdx]?.d)} aria-label={`Trade ${r.K} CE`}>{f2(r.ce.ltp)}</button></td><td className="mono muted">{vol(r.ce, 'ce')}{gl.fmt(r.ce)}</td>
                    <th scope="row" className="mono">{r.K.toLocaleString('en-IN')}</th>
                    <td className="mono muted">{vol(r.pe, 'pe')}{gl.fmt(r.pe)}</td><td className="mono"><button className="ltp-btn" onClick={() => pick('PE', r.K, expiries[expIdx]?.d)} aria-label={`Trade ${r.K} PE`}>{f2(r.pe.ltp)}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">Click a CE or PE price to open a paper order for it; a new Long (CE) or Short (PE) patch uses that strike. {replay?.test ? 'What these options cost on that day is not in a file of candles: MAARG works the prices out from how much NIFTY moved until this moment, with the expiries of that time.' : 'Prices come from the simulator\'s option model. The exchange’s own chain, with open interest, is in REAL → NIFTY 50.'}</p>
        </section>
      )}
      {tab === 'trade' && src.fx && <FxPanel src={src} ds={ds} onTraded={onTraded} tickKey={tickKey} canTrade={canTrade} chargesInPnl={chargesInPnl} onCharges={onCharges} preset={preset} risk={risk}
        lockedText={multi && !replay ? multi.closedText : waiting && !replay ? 'Google Drive is asked for the latest of this market. You can trade in a moment.' : undefined} dayLimits={dayLimits} replay={!!replay} marks={marks} arena={arena} autoPatch={autoPatch} />}
      {tab === 'trade' && !src.fx && <TradePanel src={src} ds={ds} onKind={onKind} onTraded={onTraded} tickKey={tickKey} canTrade={canTrade} chargesInPnl={chargesInPnl} onCharges={onCharges} preset={preset} risk={risk}
        lockedText={multi && !replay ? multi.closedText : waiting && !replay ? 'Google Drive is asked for the latest of this market. You can trade in a moment.' : undefined} dayLimits={dayLimits} replay={!!replay} marks={marks} arena={arena} autoPatch={autoPatch} />}
      {tab === 'cup' && arena && <><CupTab feed={arena} onAsk={() => onAskRole?.()} /><Turnover src={src} /><ContractsToday src={src} /></>}
      {tab === 'desk' && arena && desk && (pro(arena) ? <AdvancedTab key={arena.hello!.me!.role} feed={arena} trades={{ src, ds, m: src.patchMarket(), risk, can: canTrade }} charges={chargesInPnl} onChanged={() => onTraded?.()} wide={wide} autoPatch={autoPatch} /> : <DeskTab key={arena.hello!.me!.role} feed={arena} />)}
      {tab === 'objects' && <><div className="seg full sub" role="tablist" aria-label="Objects or numbers"><button role="tab" aria-selected={!data} className={data ? '' : 'on'} onClick={() => setData(false)}>Object tree</button><button role="tab" aria-selected={data} className={data ? 'on' : ''} onClick={() => setData(true)} title="Every number of the candle under the crosshair">Data window</button></div>
        {data ? <DataWindow /> : <ObjectTree ds={ds} version={dsVersion} selected={selDrawing} onSelect={onSelDrawing} currentTf={tf} />}</>}
      {tab === 'lab' && !multi && !replay && <MarketLab src={src} xray={xray} tickKey={tickKey} locked={following || waiting} onMoney={onMoney} />}
      {tab === 'sim' && replay && (
        <section className="card" aria-label="Replay status">
          <div className="head"><h2>Bar Replay</h2><span className="pill sim rp">REPLAY</span></div>
          <dl className="kv">
            <dt>Replay time</dt><dd className="mono">{replay.when}</dd>
            <dt>Started at</dt><dd className="mono">{replay.started}</dd>
            <dt>{name} then</dt><dd className="mono">{f2(tick.spot)}</dd>
            <dt>Closed trades</dt><dd className="mono">{src.closedTrades().length}</dd>
            <dt>Drawings</dt><dd className="mono">{replay.drawings}</dd>
          </dl>
          <p className="note">{replay.test ? `The candles are real, from a file. ${chainOf ? 'Option prices are worked out from them, and charges and lot size are those of today. ' : ''}Nothing` : <>{chainOf ? 'Candles, option prices and IV are' : 'Candles are'} those of the replay's moment; nothing</>} after this moment is used. Inside a minute the path is not recorded: price is taken to go from the open to the nearer extreme, then to the other one, then to the close, so that decides whether a target or a stop came first. {multi ? 'A replay never touches your competition account.' : ''}</p>
        </section>
      )}
      {tab === 'sim' && multi && !replay && (
        <section className="card" aria-label="Multiplayer status">
          <div className="head"><h2>Multiplayer</h2><span className="pill sim">SIMULATED</span></div>
          <dl className="kv">
            <dt>Competition</dt><dd>{multi.name || 'Multiplayer market'}</dd>
            <dt>Market time</dt><dd className="mono">{tick.date} · <SimClock src={src} /></dd>
            <dt>Market</dt><dd>{tick.market === 'closed' ? 'Closed' : 'Open'} · {hours(src)}, Monday to Friday ({src.def.id === 'nifty' ? 'NSE' : 'US'} holidays closed)</dd>
            <dt>{name} MULTI</dt><dd className="mono">{f2(tick.spot)}</dd>
            <dt>Players</dt><dd className="mono">{multi.players}</dd>
          </dl>
          <p className="note">One simulated market for every player, run by the organizer's gatekeeper on the real clock. Nobody, not even this screen, receives a price before it happens. Your orders are filled by the gatekeeper at the price of that moment, with the same option model as this chain; stops and targets are checked there too, even while you are away. Not real {name} data.</p>
        </section>
      )}
      {tab === 'sim' && !multi && !replay && <><Turnover src={src} /><ContractsToday src={src} /></>}
      {tab === 'sim' && !multi && !replay && (
        <section className="card" aria-label="Simulation status">
          <div className="head"><h2>Simulation</h2><span className="pill sim">SIMULATED</span></div>
          <dl className="kv">
            <dt>Sim date and time</dt><dd className="mono">{tick.date} · <SimClock src={src} /></dd>
            <dt>Market</dt><dd>{tick.market === 'closed' ? 'Closed' : 'Open'} · {hours(src)}</dd>
            <dt>{name} SIM</dt><dd className="mono">{f2(tick.spot)}</dd>
            <dt>State</dt><dd>{playing ? `Running at ${speedLabel(speed)}` : 'Paused'}</dd>
            <dt>World seed</dt><dd className="mono">{seed}</dd>
            <dt>Engine steps</dt><dd className="mono">{steps.toLocaleString('en-IN')}</dd>
          </dl>
          <p className="note">This market is simulated by bots. It is not real {name} data, and results here do not prove an edge in the real market.</p>
        </section>
      )}
    </aside>
  );
}
