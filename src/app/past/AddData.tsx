// Files with candles become market data (0.59.0): read here, looked at together, then kept. What is wrong is said before anything is kept.
import { useMemo, useRef, useState } from 'react';
import type { PastHub } from '../../core/past/PastHub';
import { dropped } from '../../core/past/drop';
import { FILE_ZONES, FileError, aimed, dayWord, readFiles, reportOf, zoneName, type Piece, type Report } from '../../core/past/load';
import { MARKETS, type MarketId } from '../../core/markets';
import { useDialog } from '../inputs';
import './past.css';

const NAME: Record<MarketId, string> = { nifty: 'NIFTY 50', nas100: 'NAS100' }, IDS = Object.keys(MARKETS) as MarketId[];
type Step = { k: 'pick'; msg: string } | { k: 'read'; part: number; name: string } | { k: 'look' } | { k: 'keep' };
export function AddData({ hub, n, by, onDone, onClose }: { hub: PastHub; n: number; /** his name in MAARG */ by?: string; onDone: (text: string, id: MarketId) => void; onClose: () => void }) {
  void n; const shut = useRef(onClose), [step, setStep] = useState<Step>({ k: 'pick', msg: '' }), busy = step.k === 'read' || step.k === 'keep', dlg = useDialog(() => { if (!busy) shut.current(); }); shut.current = onClose;
  const [pieces, setPieces] = useState<Piece[]>([]), [left, setLeft] = useState<string[]>([]), [over, setOver] = useState(false), [all, setAll] = useState(true), [note, setNote] = useState(''), [err, setErr] = useState(''), pick = useRef<HTMLInputElement>(null), told = useRef(0);
  const toServer = hub.master && hub.server === 'on';
  const take = async (l: ArrayLike<File> | null, folder = false) => {
    if (!l || busy) return; const files = Array.from(l); setErr(''); if (!files.length) { setStep({ k: 'pick', msg: folder ? 'There is no CSV, text or ZIP file in this folder.' : 'Nothing that can be read was dropped here. Drop the file itself, or choose it.' }); return; } setStep({ k: 'read', part: 0, name: files[0].name });
    try { const r = await readFiles(files as never, (part, name) => { const t = Date.now(); if (t - told.current < 90 && part < 1) return; told.current = t; setStep({ k: 'read', part, name }); }); if (!r.pieces.length) { setStep({ k: 'pick', msg: `No candles were found in ${files.length === 1 ? files[0].name : 'these files'}. Each line has to have a date with its time, and open, high, low and close.` }); return; } setPieces(r.pieces); setLeft(r.left); setStep({ k: 'look' }); }
    catch (e) { setStep({ k: 'pick', msg: e instanceof FileError ? e.message : `${files.length === 1 ? files[0].name : 'One of these files'} could not be read to its end. Was it moved, or is another program writing to it? Choose it again.` }); }
  };
  const change = (i: number, p: Partial<Piece>) => setPieces(l => l.map((x, k) => (k !== i ? x : 'market' in p ? aimed({ ...x, ...p }) : { ...x, ...p })));
  // each market once: all its files together
  const sets = useMemo(() => IDS.filter(m => pieces.some(p => p.market === m)).map(m => ({ m, r: reportOf(m, pieces) })), [pieces]), good = sets.filter((s): s is { m: MarketId; r: Report } => !('why' in s.r)), had = (m: MarketId) => hub.entries.find(e => e.set.id === m && e.at === (toServer ? 'server' : 'device'));
  const keep = async () => {
    setErr(''); setStep({ k: 'keep' }); const said: string[] = []; try { for (const s of good) { const t = await hub.add(s.r, { by, note: note.trim().slice(0, 120) || undefined, share: all, send: toServer }); if (t) said.push(t); } } catch (e) { setErr(`${(e as Error).message} Press the button again: what has arrived already is not sent twice.`); setStep({ k: 'look' }); return; }
    const names = good.map(s => NAME[s.m]).join(' and '); onDone(`${names} ${good.length > 1 ? 'are' : 'is'} ready${toServer && all ? ' for everybody who signs in' : ''}.${said.length ? ' ' + said[0] : ''}`, good[0].m);
  };
  const job = hub.job, pct = (x: number) => `${Math.floor(x * 100)}%`;
  return (<div className="overlay"><div className="dialog ad-dlg" role="dialog" aria-modal="true" aria-label="Add market data" tabIndex={-1} ref={dlg}>
    <div className="dialog-head"><h2>Add market data</h2><button type="button" className="icon-btn" onClick={onClose} disabled={busy} aria-label="Close">×</button></div>
    <div className="ad-body">
      {step.k === 'pick' && <>
        <button type="button" className={'ad-drop' + (over ? ' on' : '')} onClick={() => pick.current?.click()} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); const d = e.dataTransfer, folder = Array.from(d.items).some(x => x.kind === 'file' && x.webkitGetAsEntry?.()?.isDirectory); void dropped(d.items as never, d.files).then(l => take(l, folder)); }}><b>Drop your files here, or choose them</b><span>CSV, text or ZIP with candles of NIFTY 50 or NAS100. Several at once are fine, and you can drop a whole folder.</span></button>
        <input ref={pick} type="file" accept=".csv,.txt,.tsv,.zip,.gz,text/csv,text/plain,application/zip" multiple hidden aria-label="Files with candles" onChange={e => { const l = Array.from(e.target.files ?? []); e.target.value = ''; if (l.length) void take(l); }} />
        {step.msg && <p className="err" role="alert">{step.msg}</p>}
        <p className="muted">One-minute candles are best: MAARG makes every other timeframe from them. Candles of 5 to 60 minutes work too, daily ones do not. The files are read on this device.</p>
        <details className="ad-how"><summary>What a file has to look like</summary><ul><li>A line for each candle: date and time, open, high, low, close, and the volume if there is one. The names of the columns and their order do not matter.</li><li>So do the files of HistData, MetaTrader, TradingView (Export chart data), Kaggle, and what a broker’s API writes.</li><li>The time zone is found by itself from the hour at which the market opens.</li></ul></details></>}
      {step.k === 'read' && <><div className="ad-now" role="status"><span>Reading {step.name}</span><b className="mono">{pct(step.part)}</b></div><div className="ad-bar"><i style={{ width: pct(step.part) }} /></div><p className="muted">A file with ten years takes a few seconds.</p></>}
      {step.k === 'keep' && <><div className="ad-now" role="status"><span>{job?.what ?? 'Preparing'}{good.length > 1 ? '' : ` ${NAME[good[0].m]}`}</span><b className="mono">{pct(job?.part ?? 0)}</b></div><div className="ad-bar"><i style={{ width: pct(job?.part ?? 0) }} /></div>{toServer && <p className="muted">Leave this window open until it is done.</p>}</>}
      {step.k === 'look' && <>
        {err && <p className="err" role="alert">{err}</p>}
        {pieces.some(p => !p.market || p.market === 'vix') && <div className="ad-set"><h3>Which market is this?</h3><div className="ad-files">{pieces.map((p, i) => (p.market && p.market !== 'vix' ? null : <div key={i}><span title={p.found.name}>{p.found.name}</span><small className="muted">{p.found.cols.n.toLocaleString('en-IN')} candles</small><select aria-label={`Market of ${p.found.name}`} value="" onChange={e => change(i, { market: e.target.value as MarketId })}><option value="">Leave it out</option>{IDS.map(m => <option key={m} value={m}>{NAME[m]}</option>)}</select></div>))}</div><p className="muted">Other markets than NIFTY 50 and NAS100 have no place here yet.</p></div>}
        {sets.map(({ m, r }) => { const l = pieces.map((p, i) => ({ p, i })).filter(x => x.p.market === m), old = had(m), one = l.every(x => x.p.zone === l[0].p.zone); return (<section key={m} className={'ad-set' + ('why' in r ? ' bad' : '')} aria-label={NAME[m]}><h3>{NAME[m]} <small>{l.length === 1 ? l[0].p.found.name : `${l.length} files`}</small></h3>
          {'why' in r && <p className="err" role="alert">{r.why}</p>}
          <div className="ad-two">{'why' in r ? null : <dl><div><dt>Days</dt><dd>{dayWord(r.from)} to {dayWord(r.to)}</dd></div><div><dt>Candles</dt><dd>{(r.step > 1 ? Math.round(r.cols.n / r.step) : r.cols.n).toLocaleString('en-IN')} of {r.step === 1 ? 'one minute' : `${r.step} minutes`}</dd></div><div><dt>Volume</dt><dd>{r.volume ? 'yes' : 'none in the file'}</dd></div>{r.bad > 0 && <div><dt>Left out</dt><dd>{r.bad.toLocaleString('en-IN')} lines that are no candle</dd></div>}</dl>}
          <label className="field">Times in the file{one && l[0].p.told ? ', found by MAARG' : ''}<select value={one ? l[0].p.zone ?? '' : ''} onChange={e => { const zone = e.target.value || null; setPieces(q => q.map(x => (x.market === m ? { ...x, zone, told: false, late: false } : x))); }}>{(!one || !l[0].p.zone) && <option value="">{one ? 'Choose the time zone' : 'As found in each file'}</option>}{FILE_ZONES.map(z => <option key={z.id} value={z.id}>{zoneName(z.id)}</option>)}</select></label></div>
          {!('why' in r) && r.step > 1 && <p className="muted">Inside a candle of {r.step} minutes MAARG lets the price go from the open to both ends and to the close. The candle itself stays exactly that of the file.</p>}
          {old && <p className="muted">{NAME[m]} from {dayWord(old.set.a)} to {dayWord(old.set.z)} is here already. The new candles are added; where both have a minute, the new one counts.</p>}</section>); })}
        {left.length > 0 && <p className="muted">Without candles: {left.slice(0, 4).join(', ')}{left.length > 4 ? ` and ${left.length - 4} more` : ''}.</p>}
        {good.length > 0 && (toServer ? <fieldset className="ad-who"><legend>Who can use it</legend>{([[true, 'Everybody who signs in to MAARG', `Each on his own chart, with his own replays. Share only data that you may pass on${good.some(s => s.m === 'nifty') ? '; of NIFTY the last 30 days are left out, as the regulator asks' : ''}.`], [false, 'Only you', 'On all your devices.']] as const).map(([v, t, d]) => <label key={String(v)} className={all === v ? 'on' : ''}><input type="radio" name="who" checked={all === v} onChange={() => setAll(v)} /><b>{t}</b><small>{d}</small></label>)}</fieldset>
          : <p className="muted">{hub.master && hub.server === 'old' ? 'The live server has to be updated before it can keep market data. Until then it stays on this device.' : 'It stays on this device, for you.'}</p>)}
        {good.length > 0 && <label className="field">Where it comes from (you may leave this empty)<input value={note} maxLength={120} placeholder="for example HistData.com, bid prices" onChange={e => setNote(e.target.value)} /></label>}
      </>}
    </div>
    {step.k === 'look' && <div className="ad-foot"><button type="button" className="btn" onClick={() => { setPieces([]); setStep({ k: 'pick', msg: '' }); }}>Other files</button><button type="button" className="btn primary" disabled={!good.length || !!hub.job} onClick={() => void keep()}>{good.length ? `Add ${good.map(s => NAME[s.m]).join(' and ')}` : 'Add'}</button></div>}
  </div></div>);
}
