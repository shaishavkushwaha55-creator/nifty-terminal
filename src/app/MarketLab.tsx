import { useEffect, useRef, useState } from 'react';
import type { SimSource } from '../core/data/SimSource';
import { PUBLIC_EVENTS, REAL_SIZE, SMART_DEFAULTS, type LabControls } from '../core/sim/lab';
import { ContractsToday, SizeEditor, Turnover } from './Market';
import { FxEditor } from './FxSettings';
import type { FxPrefs } from '../core/markets';

const KIND: Record<string, string> = {
  open: 'Open', news: 'News', bignews: 'Big news', flash: 'Flash move', cascade: 'Stop cascade', liq: 'Liquidity',
  push: 'Stop hunt', trap: 'Trap', absorb: 'Absorption', ice: 'Iceberg', markup: 'Markup', exit: 'Exit', flat: 'Flat',
  leak: 'Leak', bp: 'Big Player', bpdone: 'Big Player'
};
const FREQ: { v: number; label: string }[] = [{ v: 0, label: 'Off' }, { v: 0.5, label: 'Rare' }, { v: 1, label: 'Real' }, { v: 2, label: 'Frequent' }];

type SliderKey = 'bp' | 'hfAgg' | 'mm' | 'fomo' | 'vol';
const SLIDERS: { key: SliderKey; label: string; hint: string; min: number }[] = [
  { key: 'bp', label: 'Big players', hint: 'Institutions working large orders for an hour or more; they create trends', min: 0 },
  { key: 'hfAgg', label: 'Hedge funds & sharks', hint: 'Stop hunts, traps, icebergs, trading ahead of news', min: 0 },
  { key: 'mm', label: 'Market makers', hint: 'Liquidity: lower means a thinner book and jumpier prices', min: 30 },
  { key: 'fomo', label: 'Retail traders', hint: 'Chasing moves and breakout stops (FOMO)', min: 0 },
  { key: 'vol', label: 'Background volatility', hint: 'Small random moves of fair value', min: 30 }
];

/** locked: this device only follows the market (0.27.1): events and strengths are shown, but made on the device that runs it. */
interface Props { src: SimSource; xray: boolean; tickKey: number; locked?: boolean; /** another rate, lot, margin or commission for this market (0.43.0); gives why not */ onMoney?: (v: FxPrefs) => string | null }

export function MarketLab({ src, xray, tickKey, locked, onMoney }: Props) {
  const [ctl, setCtl] = useState<LabControls>(() => src.controls());
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Partial<LabControls>>({});
  const flush = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; const d = pending.current; pending.current = {}; if (Object.keys(d).length) src.setControls(d); };
  useEffect(() => { setCtl(src.controls()); return flush; }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  const changes = src.actions.length;
  useEffect(() => { if (locked) setCtl(src.controls()); }, [locked, changes, src]);          // changed on the other device

  // slider moves are gathered for 250 ms and applied together (one recorded change, nothing lost)
  const commit = (data: Partial<LabControls>) => {
    setCtl(c => ({ ...c, ...data }));
    pending.current = { ...pending.current, ...data };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 250);
  };
  const pct = (k: SliderKey) => Math.round((k === 'hfAgg' && !ctl.hfOn ? 0 : ctl[k]) * 100);
  const setPct = (k: SliderKey, p: number) => {
    const v = p / 100;
    if (k === 'hfAgg') commit(v <= 0 ? { hfOn: false, hfAgg: 0.1 } : { hfOn: true, hfAgg: v });
    else commit({ [k]: v } as Partial<LabControls>);
  };
  const run = (name: Parameters<SimSource['command']>[0], dir: number, label: string) => {
    flush();
    const why = src.command(name, dir);
    setMsg(why ? `${label}: ${why}` : `${label}: done.`);
  };

  const events = src.events(60).filter(e => xray || PUBLIC_EVENTS.has(e.k)).slice(0, 25);
  void tickKey;   // re-render with the market

  return (
    <section className="card lab" aria-label="Market Lab">
      <div className="head"><h2>Market Lab</h2><span className="pill sim">SIMULATED</span></div>

      {locked && <p className="note warn-note">This market runs on another device. Take it over ("Use the market here") to change it from this screen.</p>}
      <fieldset className="lab-set" disabled={locked}>
      <h3>Players</h3>
      {SLIDERS.map(s => (
        <div className="lab-row" key={s.key}>
          <label htmlFor={'lab-' + s.key}><b>{s.label}</b><span className="mono">{pct(s.key)}%</span></label>
          <input id={'lab-' + s.key} type="range" min={s.min} max={200} step={10} value={Math.max(s.min, pct(s.key))}
            onChange={e => setPct(s.key, +e.target.value)} aria-describedby={'lab-h-' + s.key} />
          <small id={'lab-h-' + s.key} className="muted">{s.hint}</small>
        </div>
      ))}

      {ctl.fut != null && <><h3>Size of the market</h3>
        <SizeEditor value={{ fut: ctl.fut, opt: ctl.opt ?? REAL_SIZE.opt }} live="A change counts from now on: what has happened stays." onSave={v => { flush(); src.setControls(v ?? { ...REAL_SIZE }); setCtl(src.controls()); setMsg('The size of the market is changed.'); }} /></>}
      {src.fx && onMoney && <><h3>Size and money of this market</h3>
        <FxEditor def={src.def} value={{ ...src.mk.fx, volume: ctl.per ?? src.mk.fx.volume }} busy={locked} save="Save for this market" note="The rate is fixed while the market runs, so your balance moves only with your trades. It, the lot, the margin and the commission can be changed while no position and no order is open; the contracts at any time."
          onSave={v => { flush(); const no = onMoney(v); setCtl(src.controls()); return no; }} /></>}

      <h3>Random events</h3>
      <div className="lab-freq">
        <label>News<select value={ctl.news} onChange={e => commit({ news: +e.target.value })}>{FREQ.map(f => <option key={f.v} value={f.v}>{f.label}</option>)}</select></label>
        <label>Flash moves<select value={ctl.events} onChange={e => commit({ events: +e.target.value })}>{FREQ.map(f => <option key={f.v} value={f.v}>{f.label}</option>)}</select></label>
      </div>
      <p className="note">Real is a model estimate: minor news about 1–2 times a day, big news about every 2–3 weeks, flash moves about every 1–2 weeks.</p>
      <button className="btn" onClick={() => { commit({ ...SMART_DEFAULTS }); setMsg('Everything is back to normal strength.'); }}>Reset to normal</button>

      <h3>Make it happen now</h3>
      <div className="lab-actions">
        <button className="btn" onClick={() => run('bigNews', 1, 'Big good news')}>Big news ↑</button>
        <button className="btn" onClick={() => run('bigNews', -1, 'Big bad news')}>Big news ↓</button>
        <button className="btn" onClick={() => run('flash', 1, 'Flash move up')}>Flash move ↑</button>
        <button className="btn" onClick={() => run('flash', -1, 'Flash move down')}>Flash move ↓</button>
        <button className="btn" onClick={() => run('bpProgram', 1, 'Big Player buy program')}>Big Player buys</button>
        <button className="btn" onClick={() => run('bpProgram', -1, 'Big Player sell program')}>Big Player sells</button>
        <button className="btn" onClick={() => run('hunt', 1, 'Stop hunt up')}>Stop hunt ↑</button>
        <button className="btn" onClick={() => run('hunt', -1, 'Stop hunt down')}>Stop hunt ↓</button>
      </div>
      {msg && <p className="note" role="status">{msg}</p>}
      </fieldset>

      <Turnover src={src} /><ContractsToday src={src} />
      <h3>Market events</h3>
      {!xray && <p className="note">Hidden moves (stop hunts, icebergs, Big Player programs) appear here only when X-ray is on.</p>}
      <ol className="lab-events">
        {events.length === 0 && <li className="muted">Nothing yet.</li>}
        {events.map((e, i) => (
          <li key={i} className={PUBLIC_EVENTS.has(e.k) ? '' : 'hidden-move'}>
            <span className="mono muted">{e.date} {e.time}</span> <b>{KIND[e.k] || e.k}</b>
            <div>{e.msg}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}
