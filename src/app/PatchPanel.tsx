// Long/Short patch panel (R5, app 0.12.0): everything about one patch, as in the approved design
// "Patch ki poori jaankari" (Phase 0 wireframes, page "Real: risk aur monitor"). Opens when a patch is clicked.
import { BellIcon } from './Alerts';
import { PremiumCurve } from './PremiumCurve';
import { useEffect, useMemo, useRef, useState } from 'react';
import { NumBox } from './inputs';
import { TemplateMenu, type TemplateMenuProps } from './TemplateMenu';
import { isLocked, type Drawing, type DrawingSet } from '../chart/drawings';
import { ExitBoxes } from './ExitBoxes';
import { Filling } from './Exits';
import { liveSides, switchExit, whyNot, type Pos, type Trades } from './tradeLines';
import { futuresCharges } from '../core/calc/charges';
import { contractText, futuresContract, geoOf, minutesText, planPatch, pts, rupees, signedDollars, signedRupees, toClose, tradableNow, whenText, RR_CHOICES, type PatchProgress, type PatchContract, type PatchData, type PatchMarket, type RiskPrefs } from '../core/patch';
import { bare, inDollars, sign } from '../core/money';

interface Props {
  d: Drawing; ds: DrawingSet; m: PatchMarket; risk: RiskPrefs; onRisk: (r: Partial<RiskPrefs>) => void;
  strikes: (exp: number) => number[]; expiries: { d: number; label: string }[];
  onClose: () => void; onDelete: () => void;
  /** Copy the patch a little to the right, as a new planned patch (0.23.0). */
  onClone?: () => void;
  /** Which side of the chart the panel sits on (away from the patch). */
  side: 'left' | 'right';
  /** Width (px) and minimized, kept in settings so the panel opens the same way next time. */
  prefs: { w?: number; min?: boolean }; onPrefs: (p: { w?: number; min?: boolean }) => void;
  /** Real prices with a paper account (0.58.0): whose money the lots count with. */ onPurse?: (k: 'paper' | 'own') => void;
  /** Fill the paper order ticket from this patch (contract, lots, NIFTY target and stop). */
  onTrade: (with_: { tp: boolean; sl: boolean }) => void;
  /** Where the market has got to inside the patch (null before its start). */
  progress: PatchProgress | null;
  /** The open trade this patch belongs to (0.35.0): its target and stop are set here too. */
  trade?: { t: Trades; x: Pos; onSay: (text: string, bad: boolean) => void; onChanged: () => void } | null;
  /** Its two colours and its templates (0.48.1); onCols: this patch only. */
  look: Omit<TemplateMenuProps, 'd'> & { cols: { tp: string; sl: string }; onCols: (c: { tp: string; sl: string }) => void };
}

export function PatchPanel({ d, ds, m, risk, onRisk, strikes, expiries, onClose, onDelete, onClone, side, prefs, onPrefs, onTrade, progress, trade, look, onPurse }: Props) {
  const kind = d.kind as 'long' | 'short', geo = geoOf(kind, d.pts), data = d.patch as PatchData;
  const r = useMemo(() => planPatch(geo, data, m, risk), [d, m, risk]); // eslint-disable-line react-hooks/exhaustive-deps
  const locked = isLocked(d, ds.folders), short = kind === 'short';
  const setData = (p: Partial<PatchData>) => ds.update(d.id, { patch: { ...data, ...p } });
  const setContract = (c: Partial<PatchContract>) => setData({ contract: { ...r.c, ...c } });
  const when = (g: number) => whenText(m, g, geo.g0), L = (v: number) => Math.round(v).toLocaleString('en-IN');
  const linked = r.mode === 'POSITION', inTrade = data.inTrade || linked, fut = r.c.type === 'FUT', x = trade?.x ?? null, dir = short ? -1 : 1, name = m.name ?? 'NIFTY', fx = m.fx, one = fx?.step ?? 1, few = fx?.min ?? 1, by = (n: number) => Math.round(n * 1e4) / 1e4, $ = (v: number) => (fx && !inDollars() ? <small className={'mono ' + (v >= 0 ? 'up' : 'dn')}>{signedDollars(v / fx.rate)}</small> : null);
  const nowPts = (m.spot - r.pe) * dir, nowRs = nowPts * r.q * r.w, fee = fx ? 2 * fx.fee * r.q * fx.rate : fut ? futuresCharges(short ? m.spot : r.pe, short ? r.pe : m.spot, r.q, m.rates).total : 0, far = (v: number) => `${v >= 0 ? '+' : '−'}${pts(Math.abs(v))} pts`;
  const whose = m.positionIn?.(r.c, data.closed ? undefined : data.pos?.key) ?? 'your paper position';
  const muted = data.alerts === false, L2 = x ? liveSides(x) : null, no = trade ? whyNot(trade.t) : '', state = (k: 'tp' | 'sl') => (!L2 ? '' : L2[k] ? ' · LIVE' : ' · ONLY DRAWN');
  const [copied, setCopied] = useState(false); useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 1_600); return () => clearTimeout(t); }, [copied]);
  const [goTp, setGoTp] = useState(false), [goSl, setGoSl] = useState(false);      // "Trade this patch": which sides go into the ticket; none unless the player says so (0.40.0)
  const bell = <button className={'pp-bell' + (muted ? ' off' : '')} aria-pressed={!muted} aria-label={muted ? `Alerts off for ${data.pid}` : `Alerts on for ${data.pid}`}
    title={muted ? 'Alerts are off for this patch. Click to turn them on.' : 'Alerts on: entry, Gann 0.5, halfway to SL, TP, SL, time up (Settings → Alerts). Click to turn them off for this patch.'}
    onClick={() => setData({ alerts: muted ? undefined : false })}>{BellIcon(muted)}</button>;
  const box = useRef<HTMLElement>(null), lookBox = useRef<HTMLSpanElement>(null), [lookOn, setLookOn] = useState(false);
  useEffect(() => {
    if (!lookOn) return; const off = (e: PointerEvent) => { if (!lookBox.current?.contains(e.target as Node)) setLookOn(false); }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); setLookOn(false); } };
    window.addEventListener('pointerdown', off, true); window.addEventListener('keydown', esc, true); return () => { window.removeEventListener('pointerdown', off, true); window.removeEventListener('keydown', esc, true); };
  }, [lookOn]);
  const shut = <A extends unknown[]>(f: (...a: A) => void) => (...a: A) => { f(...a); setLookOn(false); };
  const [customOn, setCustomOn] = useState(false), rrBox = useRef<HTMLInputElement>(null);   // the Custom RR box is open, even while it says 2 or 3
  // drag the inner edge to resize; the width is saved
  const startResize = (e: React.PointerEvent) => {
    const el = box.current; if (!el) return; e.preventDefault();
    const x0 = e.clientX, w0 = el.getBoundingClientRect().width, max = Math.max(320, (el.parentElement?.getBoundingClientRect().width ?? 900) - 60);
    let w = w0;
    const move = (ev: PointerEvent) => { w = Math.round(Math.min(max, Math.max(300, side === 'right' ? w0 - (ev.clientX - x0) : w0 + (ev.clientX - x0)))); el.style.width = w + 'px'; };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); onPrefs({ ...prefs, w }); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const strikeList = useMemo(() => { if (r.c.type === 'FUT') return []; const s = strikes(r.c.exp); return s.includes(r.c.K) ? s : [...s, r.c.K].sort((a, b) => a - b); }, [r.c.exp, r.c.K]); // eslint-disable-line react-hooks/exhaustive-deps
  const scale = risk.maxLoss * 1.25, pc = (v: number) => `${Math.max(0, Math.min(100, v / scale * 100)).toFixed(1)}%`;
  const day0 = toClose(m, geo.g0), span = Math.max(day0, r.dur), tl = (min: number) => `${Math.max(0, Math.min(100, min / span * 100)).toFixed(1)}%`;
  const at = (late: boolean, t: number) => (late ? when(geo.g1) : when(geo.g0 + t));
  const avgClock = (t: number) => when(geo.g0 + t);
  const style = prefs.w ? { width: prefs.w } : undefined;
  if (prefs.min) return (
    <section ref={box} className={'patch-panel min ' + side} role="dialog" aria-label={`Patch ${data.pid}, minimized`}>
      <div className="pp-head">
        <span className="pp-id">{data.pid}</span>
        <span className={'pp-side ' + (short ? 'dn' : 'up')}>{short ? 'SHORT ↓' : 'LONG ↑'}</span>
        <span className="mono small">{contractText(r.c, name)} ×{r.lots}</span>
        <span className="mono small up">TP {signedRupees(r.tpNet)}</span>
        <span className="mono small dn">SL {signedRupees(r.slNet)}</span>
        <span className={'mono small' + (r.rrOk ? '' : ' warn-t')}>RR {Number.isFinite(r.rr) ? r.rr.toFixed(2) : '∞'}{r.rrOk ? '' : ' ⚠'}</span>
        {inTrade && <span className="pp-mode position">IN</span>}
        {bell}
        <button className="pp-x pp-right" aria-label="Expand the patch details" title="Expand" onClick={() => onPrefs({ ...prefs, min: false })}>▢</button>
        <button className="pp-x" aria-label="Close the patch details" onClick={onClose}>×</button>
      </div>
    </section>
  );
  const custom = customOn || !RR_CHOICES.includes(risk.rr);
  return (
    <section ref={box} className={'patch-panel ' + side} style={style} role="dialog" aria-label={`Patch ${data.pid}`}>
      <div className={'pp-resize ' + side} onPointerDown={startResize} title="Drag to resize" aria-hidden="true" />
      <div className="pp-head">
        <span className="pp-id">{data.pid}</span>
        <span className={'pp-side ' + (short ? 'dn' : 'up')}>{short ? 'SHORT ↓' : 'LONG ↑'}</span>
        <span className="mono pp-contract">{contractText(r.c, name)}</span>
        <button className={'pp-in' + (inTrade ? ' on' : '')} aria-pressed={inTrade} disabled={locked || linked} onClick={() => setData({ inTrade: !data.inTrade })}
          title={linked ? `IN while ${whose} in this contract is open` : 'IN trade: you have taken this trade (here or in the Zerodha app). Idea: only a plan.'}>IN trade<span className="pp-knob"><i /></span></button>
        {bell}
        <span className="pp-look" ref={lookBox}><button className="sbt" aria-haspopup="true" aria-expanded={lookOn} title="Template: the colours of this patch, saved looks, and the look new patches start with" onClick={() => setLookOn(!lookOn)}>Template ▾</button>
          {lookOn && <div className="sb-pop tpm-pop" role="group" aria-label="Look of this patch">
            <div className="ds-row">{([['tp', 'Target zone'], ['sl', 'Stop zone']] as const).map(([k, t]) => <label key={k}>{t} <input type="color" value={look.cols[k]} disabled={locked} onChange={e => look.onCols({ ...look.cols, [k]: e.target.value })} /></label>)}</div>
            <TemplateMenu {...look} d={{ ...d, opt: look.cols }} locked={locked} onApply={shut(look.onApply)} onDefault={shut(look.onDefault)} onUseDefault={shut(look.onUseDefault)} /></div>}</span>
        <button className="sbt" aria-pressed={d.hidden} onClick={() => ds.update(d.id, { hidden: !d.hidden })} title="Hide only the drawing; the trade, its numbers and monitoring stay">{d.hidden ? 'Show' : 'Hide'}</button>
        <button className="sbt" aria-pressed={d.locked} onClick={() => ds.update(d.id, { locked: !d.locked })}>{d.locked ? 'Locked' : 'Lock'}</button>
        {onClone && <button className="sbt" title="A new planned patch a little to the right (Ctrl+C, Ctrl+V)" onClick={onClone}>Clone</button>}
        <button className="sbt danger" disabled={locked} title={x ? 'Takes only the patch off the chart: the trade stays, and so does a live TP or SL. "Patch" in Positions brings it back.' : undefined} onClick={onDelete}>{x ? 'Remove' : 'Delete'}</button>
        <button className="pp-x" aria-label="Minimize the patch details" title="Minimize" onClick={() => onPrefs({ ...prefs, min: true })}>–</button>
        <button className="pp-x" aria-label="Close the patch details" onClick={onClose}>×</button>
      </div>
      <div className="pp-sub">{data.note ? `${data.note} · ` : ''}patch {when(geo.g0)} → {when(geo.g1)}{fx ? ` · in $${inDollars() ? '' : ` and ${sign()}`}, $1 = ₹${fx.rate}` : fut ? ' · futures: the price is the chart’s price' : <> · expiry {m.expiryLabel(r.c.exp)} · P&amp;L {risk.charges ? 'after charges' : 'before charges'}</>}{r.isDefault ? ' · default contract' : ''}{m.note && !fut ? ` · ${m.note}` : ''}{linked ? ` · ${whose}` : data.closed ? ' · position closed' : ''}{d.hidden ? ' · hidden on the chart' : ''}</div>
      {progress && (
        <div className={'pp-progress ' + (progress.decided === 'tp' ? 'tp' : progress.decided === 'sl' ? 'sl' : progress.decided ? 'both' : '')}>
          {!progress.started ? <span>Entry pending: {name} {pts(m.spot)} is {pts(Math.abs(m.spot - geo.en))} pts from the entry.</span> : (<>
            <span className="pp-bar" aria-hidden="true"><i className="sl" style={{ width: `${(progress.advPct * 50).toFixed(1)}%` }} /><i className="tp" style={{ width: `${(progress.favPct * 50).toFixed(1)}%` }} />{progress.nowPct != null && <s style={{ left: `${(50 + progress.nowPct * 50).toFixed(1)}%` }} />}</span>
            <span className="small">{progress.decided === 'tp' ? `TP hit ${when(progress.gHit as number)}` : progress.decided === 'sl' ? `SL hit ${when(progress.gHit as number)}` : progress.decided ? `TP and SL in the same minute (${when(progress.gHit as number)})` : progress.nowPct != null ? `Now ${Math.round(Math.abs(progress.nowPct) * 100)}% of the way to ${progress.nowPct >= 0 ? 'TP' : 'SL'}` : 'Patch over'}
              <span className="muted"> · furthest: {Math.round(progress.favPct * 100)}% to TP, {Math.round(progress.advPct * 100)}% to SL{progress.gEntry != null && !linked ? ` · entry traded ${when(progress.gEntry)}` : ''}</span></span>
          </>)}
        </div>
      )}
      {m.place && !data.closed && !linked && (() => { const code = m.place(r.c), units = r.lots * m.lotSize; return (
        <div className="pp-row"><button type="button" className={'btn small' + (m.paper?.now === 'paper' ? '' : ' primary')} disabled={!code} title="Copies the name of the contract as your broker writes it: paste it into the search there" onClick={() => { if (code) void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => undefined); }}>{copied ? 'Copied' : 'Copy the contract'}</button>
          <span className="tiny muted">{code ? <>MAARG sends no order. At your broker: {r.c.side === 'sell' ? 'sell' : 'buy'} {units.toLocaleString('en-IN')} ({r.lots} lot{r.lots === 1 ? '' : 's'}) of <b className="mono">{code}</b>.</> : 'This contract is not on the list of the exchange any more.'}</span></div>); })()}
      {(!m.place || m.paper) && !m.still && !linked && !data.closed && (() => { const why = m.paper && fut ? 'Futures are only planned here: they stand some points above this chart, the index.' : tradableNow(geo, m.spot, name), far = Math.abs(m.spot - geo.en); return (
        <div className="pp-row"><button className="btn small primary" disabled={locked || !!why} title={why ?? 'Fills the paper order ticket with this contract and these lots. You check it and place it.'} onClick={() => onTrade({ tp: goTp, sl: goSl })}>{m.paper ? 'Trade it on paper' : 'Trade this patch'}</button>
          <label className="check small" title="The order gets this target: a real order"><input type="checkbox" checked={goTp} onChange={e => setGoTp(e.target.checked)} /> with TP</label><label className="check small" title="The order gets this stop: a real order"><input type="checkbox" checked={goSl} onChange={e => setGoSl(e.target.checked)} /> with SL</label>
          <span className="tiny muted">{why ?? `Market order now: ${r.lots} lots of ${contractText(r.c, name)}, ${goTp || goSl ? `${[goTp && `target ${pts(geo.tp)}`, goSl && `stop ${pts(geo.sl)}`].filter(Boolean).join(', ')}.` : 'no target or stop: the patch alone places none.'}${far >= 1 ? ` ${name} is ${pts(m.spot)} now, ${pts(far)} pts from your entry; the patch moves its entry to the fill.` : ''}`}</span></div>
      ); })()}

      {trade && (trade.x.coming || trade.x.leaving) && <div className="pp-exits"><Filling t={trade.t} x={trade.x} onSay={trade.onSay} onChanged={trade.onChanged} /></div>}
      {trade && L2 && <div className="pp-sides">{(['tp', 'sl'] as const).map(k => { const on = L2[k], busy = k === 'tp' ? L2.busyTp : L2.busySl; return (
        <button key={k} type="button" role="switch" aria-checked={on} aria-label={`${k.toUpperCase()} live`} disabled={!!no || busy} className={'sw-row ' + k + (on ? ' on' : '')} title={no || (on ? 'Off: the order goes, the drawing stays.' : `On: a real order at ${pts(k === 'tp' ? geo.tp : geo.sl)}, where this side stands now.`)} onClick={() => void switchExit(trade.t, trade.x, k, !on, trade.onSay, trade.onChanged)}>
          <b>{k.toUpperCase()}</b><small>{busy ? 'sending…' : on ? 'LIVE' : 'only drawn'}</small><span className="sw" aria-hidden="true"><i /></span></button>); })}{no && <p className="tiny muted">{no}</p>}</div>}
      {trade && <div className="pp-exits"><ExitBoxes key={trade.x.key + (trade.x.n ?? '')} t={trade.t} x={trade.x} onSay={trade.onSay} onChanged={trade.onChanged} /></div>}
      <div className="pp-grid">
        <div className="pp-col">
          {fut ? (<>
            <div className="pp-3">
              <div className="pp-card"><b>ENTRY</b><span className="mono big">{pts(r.pe)}</span><small>{linked ? 'your average' : 'planned'}</small></div>
              <div className="pp-card"><b>NOW</b><span className="mono big">{pts(m.spot)}</span><small className="mono">{far(nowPts)}</small></div>
              <div className={'pp-card ' + (nowRs >= 0 ? 'tp' : 'sl')}><b>P&amp;L NOW</b><span className={'mono big ' + (nowRs >= 0 ? 'up' : 'dn')}>{signedRupees(nowRs)}</span>{$(nowRs)}<small className="mono" title={fx ? 'net: after the commission of both ways' : "net: after Zerodha's charges for buying and selling at this price"}>{linked ? (fx && !fee ? '' : `net ${signedRupees(nowRs - fee)}`) : 'if at plan'}</small></div>
            </div>
            <div className="pp-3">
              <div className="pp-card tp"><b>TP{state('tp')}</b><span className="mono big">{pts(geo.tp)}</span><small className="mono">{far((geo.tp - r.pe) * dir)}</small><small className={'mono ' + (r.tpNet >= 0 ? 'up' : 'dn')}>{signedRupees(r.tpNet)}</small>{$(r.tpNet)}</div>
              <div className="pp-card sl"><b>SL{r.slNet > 0 && L2?.sl ? ' · PROFIT LOCKED' : state('sl')}</b><span className="mono big">{pts(geo.sl)}</span><small className="mono">{far((geo.sl - r.pe) * dir)}</small><small className={'mono ' + (r.slNet >= 0 ? 'up' : 'dn')}>{signedRupees(r.slNet)}</small>{$(r.slNet)}</div>
              <div className={'pp-card' + (r.rrOk ? '' : ' warn')}><b>{r.rrOk ? 'RISK : REWARD ✓' : '⚠ RISK : REWARD'}</b><span className="mono big">{r.slNet < 0 ? `1 : ${r.rr.toFixed(2)}` : 'no risk'}</span><small>chosen 1:{risk.rr}</small></div>
            </div>
          </>) : <div className="pp-3">
            <div className="pp-card"><b>ENTRY</b><span className="mono big">{pts(geo.en)}</span><small className="mono" title={r.peFromPosition ? `Your average fill. Model at this level: ₹${r.peModel.toFixed(2)}` : 'Model premium at this NIFTY level and time'}>prem ₹{r.pe.toFixed(2)}{r.peFromPosition ? ' avg' : ''}</small></div>
            <div className="pp-card tp"><b>TP{state('tp')}</b><span className="mono big">{pts(geo.tp)}</span><small className="mono">{pts(r.a)} pts</small></div>
            <div className="pp-card sl"><b>SL{state('sl')}</b><span className="mono big">{pts(geo.sl)}</span><small className="mono">{pts(r.b)} pts</small></div>
          </div>}

          <div className="pp-box">
            <div className="pp-row">
              <b>Lots</b>
              {r.mode !== 'POSITION'
                ? <span className="pp-step"><button aria-label={fx ? 'Fewer lots' : 'One lot less'} disabled={locked || r.lots <= few} onClick={() => setData({ lots: Math.max(few, by(r.lots - one)) })}>−</button><span className="mono">{r.lots}</span><button aria-label={fx ? 'More lots' : 'One lot more'} disabled={locked} onClick={() => setData({ lots: by(r.lots + one) })}>+</button></span>
                : <span className="mono big">{r.lots}</span>}
              <span className={'pp-mode ' + r.mode.toLowerCase()} title={r.mode === 'POSITION' ? 'Locked to your open paper position' : r.mode === 'AUTO' ? 'The smaller of the risk limit and the balance limit' : 'Set by you'}>{r.mode}</span>
              {r.mode === 'MANUAL' && <button className="sbt" onClick={() => setData({ lots: null })}>Auto</button>}
              <span className="mono muted pp-right">{fx ? `1 point = ${signedDollars(r.q * fx.value / fx.rate).slice(1)}` : `qty ${L(r.q)}`}</span>
            </div>
            {r.mode !== 'POSITION' && m.paper && m.paper.own != null && onPurse && <div className="pp-row small"><span className="muted">Counts with</span><span className="seg small full" role="group" aria-label="Whose money the lots count with">{(['paper', 'own'] as const).map(k => <button key={k} type="button" className={m.paper!.now === k ? 'on' : ''} aria-pressed={m.paper!.now === k} onClick={() => onPurse(k)}>{k === 'paper' ? 'Paper' : m.paper!.at} {rupees(k === 'paper' ? m.paper!.free : m.paper!.own!)}</button>)}</span></div>}
            {r.mode !== 'POSITION' && (
              <div className="pp-2 small">
                <div className={'pp-lim' + (r.lot.bind === 'risk' ? ' on' : '')}>Risk limit <b className="mono">{r.lot.nRisk}</b> {r.lot.nRisk === 1 ? 'lot' : 'lots'}</div>
                <div className={'pp-lim' + (r.lot.bind === 'paise' ? ' on' : '')}>{r.margin ? 'Margin' : 'Balance'} limit <b className="mono">{r.lot.nFund ?? '–'}</b> {r.lot.nFund === 1 ? 'lot' : 'lots'}</div>
              </div>
            )}
            {r.margin && <div className="pp-row small"><span className="muted">Margin {linked ? 'used' : 'needed'}</span><b className="mono pp-right">{rupees(r.need)}</b></div>}
            <div className="pp-row small"><span className="muted">{fut ? 'Loss at SL (no charges)' : `Loss at SL by ${when(geo.g1)} (no charges)`}</span><b className="mono dn pp-right">{fut && r.slNet >= 0 ? rupees(0) : `−${rupees(r.grossRisk)}`}</b></div>
            <div className="pp-band" aria-hidden="true"><i style={{ left: pc(risk.minLoss), width: `calc(${pc(risk.maxLoss)} - ${pc(risk.minLoss)})` }} /><s style={{ left: pc(r.grossRisk) }} className={r.grossRisk >= risk.minLoss && r.grossRisk <= risk.maxLoss ? 'ok' : 'warn'} /></div>
            <div className="pp-row tiny muted"><span>{rupees(0)}</span><span>{rupees(risk.minLoss)}–{bare(risk.maxLoss)} {r.grossRisk >= risk.minLoss && r.grossRisk <= risk.maxLoss ? '✓' : r.grossRisk < risk.minLoss ? 'below the range' : 'above the range'}</span><span>{rupees(scale)}</span></div>
            {r.mode === 'AUTO' && !r.lot.inRange && (
              <p className="pp-warn">{r.lot.below && r.lot.bind === 'paise'
                ? `The balance ${rupees(m.balance ?? 0)} ${r.margin ? 'is margin for' : 'buys'} ${r.lot.nFund} lot${r.lot.nFund === 1 ? '' : 's'} only, so the risk is ${rupees(risk.minLoss - r.grossRisk)} below the range.`
                : r.lot.nRisk === 0 ? `One lot already risks ${rupees(r.lot.riskPerLot)}, more than the maximum loss.` : `The risk is outside your range.`}</p>
            )}
            {!r.afford && <p className="pp-warn dn">Needs {rupees(r.need)}, the balance is {rupees(m.balance ?? 0)}.</p>}
            <p className="tiny muted">1 lot = <b className="mono">{rupees(Math.abs(r.lot.riskPerLot))}</b> risk · needs <b className="mono">{rupees(r.need)}</b>{r.margin ? ' margin' : ''}{m.balance != null && (r.margin || r.c.side === 'buy') ? ` of ${rupees(m.balance)}` : ''} · {r.orders > 1 ? `${r.orders} orders (${r.split}, freeze ${L(m.freezeQty)} qty)` : '1 order'}{risk.charges && r.slNet < 0 && (!fx || fx.fee > 0) ? ` · with ${fx ? 'commission' : 'charges'} the SL is −${rupees(r.riskNet)}` : ''}{!fut && r.c.side === 'sell' && !r.margin ? ' · what your broker asks as margin is not known here' : ''}</p>
          </div>

          {!fut && <>
          <div className="pp-3">
            <div className="pp-card tp"><b>At TP, {at(r.tpLate, r.tpT)}</b><span className={'mono big ' + (r.tpNet >= 0 ? 'up' : 'dn')}>{signedRupees(r.tpNet)}</span><small className="mono">prem ₹{r.tpPrem.toFixed(2)}</small><small className="mono muted">theta {signedRupees(r.tpTheta)}</small></div>
            <div className="pp-card sl"><b>At SL, {at(r.slLate, r.slT)}</b><span className={'mono big ' + (r.slNet >= 0 ? 'up' : 'dn')}>{signedRupees(r.slNet)}</span><small className="mono">prem ₹{r.slPrem.toFixed(2)}</small><small className="mono muted">theta {signedRupees(r.slTheta)}</small></div>
            <div className={'pp-card' + (r.rrOk ? '' : ' warn')}><b>{r.rrOk ? `${sign().trim()} RR ✓` : `⚠ ${sign().trim()} RR LOW`}</b><span className="mono big">RR {Number.isFinite(r.rr) ? r.rr.toFixed(2) : '∞'}</span><small>chosen 1:{risk.rr}</small><small className="mono muted">NIFTY pts {r.ptsRR.toFixed(2)}</small></div>
          </div>

          <div className="pp-box">
            <div className="tiny muted strong">GREEKS AT ENTRY (1 UNIT)</div>
            <div className="pp-greeks mono">
              <div><small>Delta</small>{r.greeks.delta.toFixed(3)}</div>
              <div><small>Gamma</small>{r.greeks.gamma.toFixed(5)}</div>
              <div><small>Theta/day</small>{signedRupees(r.greeks.thetaDay).replace('+', '')}</div>
              <div><small>Vega/1%</small>₹{r.greeks.vega.toFixed(2)}</div>
              <div><small>IV</small>{r.greeks.iv.toFixed(1)}%</div>
            </div>
          </div>

          <div className="pp-box">
            <div className="tiny muted strong">PREMIUM OVER TIME (1 UNIT)</div>
            <PremiumCurve m={m} c={r.c} geo={geo} />
          </div>
          </>}

          <div className="pp-box">
            <div className="pp-row"><b>Contract</b>{fut ? <><span className="pp-mode def">{fx ? name : 'FUTURES'}</span>{!fx && !linked && !data.closed && <button className="sbt" disabled={locked} onClick={() => setData({ contract: null })} title="Plan the same trade with an option: Long → CE buy, Short → PE buy">Use an option instead</button>}</> : r.isDefault ? <span className="pp-mode def">DEFAULT</span> : <button className="sbt" disabled={locked} onClick={() => setData({ contract: null })} title="Current expiry ATM: Long → CE buy, Short → PE buy">Use default (ATM)</button>}</div>
            {!fut && <div className="pp-contract-edit">
              <select aria-label="Strike" disabled={locked} value={r.c.K} onChange={e => setContract({ K: Number(e.target.value) })}>{strikeList.map(k => <option key={k} value={k}>{L(k)}</option>)}</select>
              <span className="seg small">{(['CE', 'PE'] as const).map(t => <button key={t} className={r.c.type === t ? 'on' : ''} aria-pressed={r.c.type === t} disabled={locked} onClick={() => setContract({ type: t })}>{t}</button>)}{!linked && !data.closed && <button disabled={locked} title="Plan this trade with NIFTY futures" onClick={() => setData({ contract: futuresContract(kind) })}>FUT</button>}</span>
              <span className="seg small">{(['buy', 'sell'] as const).map(t => <button key={t} className={r.c.side === t ? 'on' : ''} aria-pressed={r.c.side === t} disabled={locked} onClick={() => setContract({ side: t })}>{t === 'buy' ? 'Buy' : 'Sell'}</button>)}</span>
              <select aria-label="Expiry" disabled={locked} value={r.c.exp} onChange={e => setContract({ exp: Number(e.target.value) })}>{(expiries.some(e => e.d === r.c.exp) ? expiries : [{ d: r.c.exp, label: m.expiryLabel(r.c.exp) }, ...expiries]).map(e => <option key={e.d} value={e.d}>{e.label}</option>)}</select>
            </div>}
            <label className="pp-note">Note<input value={data.note ?? ''} maxLength={80} disabled={locked} placeholder="e.g. Short after the opening high" onChange={e => setData({ note: e.target.value })} /></label>
          </div>
        </div>

        <div className="pp-col">
          <div className="pp-box">
            <div className="pp-row"><b>How long to wait</b><span className="muted pp-right">patch {minutesText(r.dur)}</span></div>
            <div className="pp-time" aria-hidden="true">
              <i style={{ width: tl(r.dur) }} />
              <s className="tp" style={{ left: tl(r.h.tTP) }} />
              <s className="sl" style={{ left: tl(r.h.tSL) }} />
            </div>
            <div className="pp-row tiny muted"><span>{when(geo.g0)}</span><span>{when(geo.g1)} patch end</span>{r.dur < day0 && <span>{m.clock(geo.g0 + day0 - 1, 60)}</span>}</div>
            <div className="pp-2 small">
              <div><span className="muted">TP average time</span><div className="mono up">{minutesText(r.h.tTP)} → {avgClock(r.h.tTP)}</div></div>
              <div><span className="muted">SL average time</span><div className="mono dn">{minutesText(r.h.tSL)} → {avgClock(r.h.tSL)}</div></div>
            </div>
            <p className={'pp-warn ' + (r.tpLate ? '' : 'ok')}>{r.tpLate
              ? `The average time to TP is ${minutesText(r.h.tTP - r.dur)} longer than the patch. TP may well not come by the patch end, ${fut ? 'plan for a longer wait.' : `so the TP ₹ is counted at the patch end (${when(geo.g1)}).`}`
              : 'Both average times are inside the patch.'}</p>
            {r.breakEven != null && <p className="small">Break-even win rate at these ₹: <b className="mono">{Math.round(r.breakEven * 100)}%</b> <span className="muted">({fut ? 'before charges' : `after theta${risk.charges ? ' and charges' : ''}`}). Your setup has to win more often than this.</span></p>}
            <p className="tiny muted">Random-walk baseline, not a forecast (no edge): TP first {Math.round(r.pTP * 100)}% · TP or SL inside the patch {Math.round(r.pIn * 100)}%. The times assume {name} moves without direction at σ {m.sigma.toFixed(1)} pts a minute; real days trend, reverse and are faster near the open and close.</p>
          </div>

          {!fut && <div className="pp-box">
            <div className="pp-row"><b>Premium over time</b><span className="muted pp-right">every 10 min <b className="mono">{signedRupees(r.theta10)}</b></span></div>
            <table className="pp-table">
              <thead><tr><th scope="col">Time</th><th scope="col">NIFTY {pts(geo.en)}</th><th scope="col">TP {pts(geo.tp)}</th><th scope="col">SL {pts(geo.sl)}</th></tr></thead>
              <tbody>{r.rows.map(w => (
                <tr key={w.tag} className={w.isEnd ? 'end' : ''}>
                  <th scope="row"><span className="mono">{w.clock}</span><small>{w.tag}</small></th>
                  {[w.flat, w.tp, w.sl].map((c, i) => <td key={i}><span className="mono">₹{c.prem.toFixed(2)}</span><small className={'mono ' + (c.pnl >= 0 ? 'up' : 'dn')}>{signedRupees(c.pnl)}</small></td>)}
                </tr>
              ))}</tbody>
            </table>
            <p className="small">If NIFTY stays at the entry, time alone by the patch end: <b className="mono">{signedRupees(r.flatEnd)}</b></p>
          </div>}

          <div className="pp-box">
            <div className="pp-row"><b>My risk</b><span className="muted pp-right">{rupees(risk.minLoss)}–{bare(risk.maxLoss)} · change in Settings</span></div>
            <div className="pp-row small">
              <span className="muted">RR</span>
              <span className="seg small">{RR_CHOICES.map(v => <button key={v} className={!custom && risk.rr === v ? 'on' : ''} aria-pressed={!custom && risk.rr === v} onClick={() => { setCustomOn(false); onRisk({ rr: v }); }}>1:{v}</button>)}
                <button className={custom ? 'on' : ''} aria-pressed={custom} onClick={() => { setCustomOn(true); rrBox.current?.focus(); }}>Custom</button></span>
              {custom && <NumBox ref={rrBox} className="pp-rr" when="done" min={0.5} max={10} step={0.1} value={risk.rr} aria-label="Custom RR" title="Type your RR, then Enter" onValue={rr => onRisk({ rr })} autoFocus={customOn} onFocus={e => e.target.select()} />}
            </div>
            <label className="pp-row small check"><input type="checkbox" checked={risk.charges} onChange={e => onRisk({ charges: e.target.checked })} /> {fx ? 'Commission' : 'Charges'} in P&amp;L (no effect on lots)</label>
          </div>
        </div>
      </div>
      <p className="pp-model">{fut ? `${fx ? `$ = (price − entry) × lots × ${signedDollars(fx.value / fx.rate).slice(1)} for a long trade, the other way round for a short one; ₹ = $ × ${fx.rate}.` : 'Futures: ₹ = (price − entry) × quantity for a long trade, (entry − price) × quantity for a short one.'} ${x ? 'The patch is a drawing: only a side that says LIVE has an order, the same one as on the chart and in Positions.' : 'A patch is a plan, not an order.'} Times: ${name} as a random walk without direction, σ ${m.sigma.toFixed(1)} pts per minute (last 20 days). SIM.` : <>Model: the simulator's option model (Black-Scholes, today's IV {r.greeks.iv.toFixed(1)}% with the strike skew), Zerodha charges. Times: NIFTY as a random walk without direction, σ {m.sigma.toFixed(1)} pts per minute (last 20 days). These are estimates, not a guarantee. {trade ? 'The patch is a drawing: only a side that says LIVE has an order, the same one as on the chart and in Positions.' : 'A patch is a plan, not an order.'} SIM.</>}</p>
    </section>
  );
}
