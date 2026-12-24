// BACKTEST without an open chart (0.59.0): the market data that is there, each set as one long line over all its years. A click on the line opens the chart on that day.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Entry, PastHub } from '../../core/past/PastHub';
import { dayWord } from '../../core/past/load';
import { PLANS, plansOf, type PlanId } from '../../core/past/plan';
import { setBytes, spanText } from '../../core/past/sets';
import type { ReplayDoc } from '../../core/storage/schemas';
import { f2 } from '../format';
import './past.css';

/** The years of a market: closing prices on a scale where the same height is the same percent. */
export function Years({ hub, entry, plan, onPick, mark }: { hub: PastHub; entry: Entry; plan: PlanId; /** a day (since 1970) */ onPick: (day: number) => void; /** the replay stands here, days since 1970 */ mark?: number | null }) {
  const [x, setX] = useState<{ t: Int32Array; c: Float64Array } | 'bad' | null>(null), [w, setW] = useState(0), [at, setAt] = useState<number | null>(null), box = useRef<HTMLDivElement>(null), H = 148, LOW = 20, TOP = 24, /** the prices stand at the right, as beside a chart */ AXIS = 46;
  useEffect(() => { let on = true; setX(null); hub.years(entry, plan).then(v => { if (on) setX(v); }, () => { if (on) setX('bad'); }); return () => { on = false; }; }, [hub, entry, plan]);
  useEffect(() => { const el = box.current; if (!el) return; const o = new ResizeObserver(() => setW(Math.round(el.clientWidth))); o.observe(el); setW(Math.round(el.clientWidth)); return () => o.disconnect(); }, []);
  const g = useMemo(() => {
    if (!x || x === 'bad' || !x.t.length || w < 140) return null; const W = w - AXIS, { t, c } = x, n = t.length, a = t[0], z = Math.max(a + 1, t[n - 1]); let lo = Infinity, hi = 0; for (const v of c) { if (v < lo) lo = v; if (v > hi) hi = v; } const l0 = Math.log(lo * 0.94), l1 = Math.log(hi * 1.03), X = (d: number) => (d - a) / (z - a) * W, Y = (p: number) => TOP + (l1 - Math.log(p)) / (l1 - l0) * (H - LOW - TOP);
    let d = ''; for (let i = 0; i < n; i++) d += `${i ? 'L' : 'M'}${X(t[i]).toFixed(1)} ${Y(c[i]).toFixed(1)}`; const y0 = new Date(a * 864e5).getUTCFullYear(), y1 = new Date(z * 864e5).getUTCFullYear(), step = [1, 2, 3, 4, 5, 10].find(s => W / ((y1 - y0 + 1) / s) >= 54) ?? 10, years: [number, string][] = []; for (let y = y0 + 1; y <= y1; y++) if ((y1 - y) % step === 0) { const q = X(Date.UTC(y, 0, 1) / 864e5); if (q > 14 && q < W - 8) years.push([q, String(y)]); }
    let round = [1, 2, 5].flatMap(m => [100, 1000, 10_000, 100_000].map(p => m * p)).filter(p => p > lo * 1.04 && p < hi * 0.97).sort((p, q) => p - q);
    /* a year or two: even steps */ if (round.length < 2) { const e = 10 ** Math.floor(Math.log10((hi - lo) / 2)), s = [5, 2, 1].map(m => m * e).find(q => q <= (hi - lo) / 2) ?? e; round = []; for (let p = Math.ceil(lo / s) * s; p <= hi; p += s) round.push(p); } return { t, c, n, X, Y, W, line: d, area: `${d}L${W} ${H - LOW}L0 ${H - LOW}Z`, years, round, a, z };
  }, [x, w]);
  const near = (px: number) => { if (!g) return null; const day = g.a + px / g.W * (g.z - g.a); let lo = 0, hi = g.n - 1; while (lo < hi) { const k = (lo + hi) >> 1; if (g.t[k] < day) lo = k + 1; else hi = k; } return lo && day - g.t[lo - 1] < g.t[lo] - day ? lo - 1 : lo; }, px = (e: { clientX: number }) => e.clientX - box.current!.getBoundingClientRect().left, i = at, tip = g && i != null ? { x: g.X(g.t[i]), y: g.Y(g.c[i]) } : null;
  return (<div className="pv-years" ref={box} role="img" aria-label={`Closing prices, ${spanText(entry.set)}`} onPointerMove={e => setAt(near(px(e)))} onPointerLeave={() => setAt(null)} onClick={e => { const k = near(px(e)); if (g && k != null) onPick(g.t[k]); }}>
    {!g ? <p className="pv-wait">{x === 'bad' ? 'The picture of its years did not come.' : ''}</p> : <svg width={w} height={H} aria-hidden="true">
      {g.round.map(p => <line key={p} x1={0} x2={g.W} y1={g.Y(p)} y2={g.Y(p)} className="pv-grid" />)}
      <path d={g.area} className="pv-area" /><path d={g.line} className="pv-line" />{g.round.map(p => <text key={p} x={g.W + 6} y={g.Y(p) + 4}>{p.toLocaleString('en-IN')}</text>)}{g.years.map(([q, y]) => <text key={y} x={q} y={H - 5} textAnchor="middle">{y}</text>)}
      {mark != null && mark >= g.a && mark <= g.z && <line x1={g.X(mark)} x2={g.X(mark)} y1={TOP - 4} y2={H - LOW} className="pv-mark" />}
      {tip && <><line x1={tip.x} x2={tip.x} y1={TOP - 4} y2={H - LOW} className="pv-at" /><circle cx={tip.x} cy={tip.y} r={4} className="pv-dot" /></>}</svg>}
    {tip && g && i != null && <span className="pv-tip mono" style={tip.x > w / 2 ? { right: Math.max(0, w - tip.x - 70) } : { left: Math.max(0, tip.x - 70) }}>{dayWord(g.t[i])} · {f2(g.c[i])}</span>}</div>);
}

interface Props { hub: PastHub; /** what changes in the hub */ n: number; /** the replay of each market that was used last */ last: Partial<Record<PlanId, ReplayDoc>>; hours: PlanId; onOpen: (p: PlanId, day?: number) => void; onGoOn: (p: PlanId, id: string) => void; onAdd: () => void; onNote: (text: string, act?: { label: string; run: () => void }) => void; /** back to the chart that is open, or to the market */ onBack: () => void; back: string; signed: boolean }
const mb = (n: number) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
function SetCard({ e, hub, last, hours, onOpen, onGoOn, onNote }: Pick<Props, 'hub' | 'last' | 'hours' | 'onOpen' | 'onGoOn' | 'onNote'> & { e: Entry }) {
  const plans = plansOf(e.set.id), [plan, setPlan] = useState<PlanId>(PLANS[hours].market === e.set.id ? hours : plans[0].id), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [more, setMore] = useState(false), doc = last[plan], s = e.set, mine = e.at === 'device' || hub.master, name = s.id === 'nifty' ? 'NIFTY 50' : 'NAS100';
  const act = (f: () => Promise<unknown>, said: string) => { setBusy(true); void f().then(() => onNote(said), x => onNote((x as Error).message)).finally(() => { setBusy(false); setSure(false); }); }, toServer = e.at === 'device' && hub.master && hub.server === 'on';
  return (<section className="card pv-set" aria-label={name}>
    <header><h2>{name}</h2><span className="muted">{spanText(s)}</span>{plans.length > 1 && <span className="seg" role="group" aria-label="Hours of a day">{plans.map(p => <button key={p.id} type="button" className={p.id === plan ? 'on' : ''} aria-pressed={p.id === plan} title={p.hours} onClick={() => setPlan(p.id)}>{p.id === 'nas100' ? 'Whole day' : 'US session'}</button>)}</span>}</header>
    <Years hub={hub} entry={e} plan={plan} onPick={d => onOpen(plan, d)} mark={doc ? Math.floor(doc.g / 864e5) : null} />
    <footer>{doc ? <button type="button" className="btn primary" onClick={() => onGoOn(plan, doc.id)}>Go on from {doc.label.replace(/^\w+ /, '')}</button> : null}<button type="button" className={'btn' + (doc ? '' : ' primary')} onClick={() => onOpen(plan)}>Open the chart</button><span className="muted pv-hint">or click a day on the line</span><span className="spacer" />
      <button type="button" className="link-btn" aria-expanded={more} onClick={() => setMore(m => !m)}>{more ? 'Less' : 'About this data'}</button></footer>
    {more && <div className="pv-more"><dl className="kv"><dt>Candles</dt><dd className="mono">{s.n.toLocaleString('en-IN')} of one minute{s.step > 1 ? `, made from ${s.step}-minute ones` : ''}</dd><dt>Hours of a day</dt><dd>{PLANS[plan].hours}</dd>{s.short > 0 && <><dt>Days with minutes missing</dt><dd className="mono">{s.short.toLocaleString('en-IN')}</dd></>}<dt>Size</dt><dd className="mono">{mb(setBytes(s))}</dd>{s.note && <><dt>Source</dt><dd>{s.note}</dd></>}<dt>Who can use it</dt><dd>{e.at === 'device' ? 'You, on this device' : s.shared ? 'Everybody who signs in to MAARG' : 'You, on all your devices'}</dd></dl>
      {mine && <div className="row-gap">{e.at === 'server' && <button type="button" className="btn small" disabled={busy} onClick={() => act(() => hub.share(s.id, !s.shared), s.shared ? `${name}: only you can use it now.` : `${name}: everybody who signs in can use it now.`)}>{s.shared ? 'Stop sharing' : 'Share with everybody'}</button>}{toServer && <button type="button" className="btn small" disabled={busy || !!hub.job} onClick={() => act(() => hub.send(s.id, true), `${name}: everybody who signs in can use it now.`)}>Share with everybody</button>}
        {!sure ? <button type="button" className="btn small danger" disabled={busy} onClick={() => setSure(true)}>Remove…</button> : <><span>{e.at === 'server' && s.shared ? 'It goes for everybody.' : 'It goes.'} Replays and their trades stay in the Journal.</span><button type="button" className="btn small danger" disabled={busy} onClick={() => act(() => hub.drop(e), `${name} was removed.`)}>Remove it</button><button type="button" className="btn small" onClick={() => setSure(false)}>Keep it</button></>}</div>}</div>}
  </section>);
}
export function PastView({ hub, n, last, hours, onOpen, onGoOn, onAdd, onNote, onBack, back, signed }: Props) {
  void n; const E = hub.entries, asking = hub.server === 'ask' && !!signed;
  return (<main className="real-view past" aria-label="Backtest"><div className="pv-page">
    <header className="pv-head"><div><h1>Backtest</h1><p>Real candles of the past. Go to any day, let it form again candle by candle, and trade it with practice money.</p></div><div className="row-gap"><button type="button" className={'btn' + (E.length ? '' : ' primary')} onClick={onAdd}>Add data</button><button type="button" className="btn" onClick={onBack}>Back to {back}</button></div></header>
    {hub.phase === 'stop' && <p className="note err" role="alert">{hub.text}</p>}{hub.phase === 'load' && <section className="card pv-none"><p role="status">{hub.text}</p></section>}
    {hub.server === 'away' && <p className="note" role="status">The live server does not answer now{E.length ? ': here is what this device has' : ''}. <button type="button" className="link-btn" onClick={() => void hub.look()}>Try again</button></p>}
    {hub.phase !== 'load' && E.map(e => <SetCard key={`${e.at}/${e.set.id}/${e.set.rev}`} e={e} hub={hub} last={last} hours={hours} onOpen={onOpen} onGoOn={onGoOn} onNote={onNote} />)}
    {!E.length && hub.phase !== 'load' && <section className="card pv-none">{asking ? <p role="status">Looking for market data…</p> : <><h2>No market data is here yet</h2><p>{hub.master ? 'Choose the files with candles that you have downloaded: CSV or ZIP, for NIFTY 50 or NAS100. What you share, everybody who signs in to MAARG can use.' : 'When the Master shares some, it appears here by itself. Files with candles that you have yourself (CSV or ZIP, for NIFTY 50 or NAS100) you can add for this device.'}</p><button type="button" className="btn primary" onClick={onAdd}>Add data</button></>}</section>}
    {E.length > 0 && hub.phase !== 'load' && <p className="pv-foot muted">What NIFTY’s options cost in those years is not in a file of candles. MAARG works their prices out from how much NIFTY moved until that moment, with the expiries of that time. Charges, margin and lot size are those of today. A backtest shows how a rule would have done on these candles; it proves nothing about tomorrow.</p>}
  </div></main>);
}
