// The files of Real Trades (0.54.0, their list 0.55.0): read a new one (core/tradebook.ts), see which ones were read, and take one out again as if it had never been read
// (core/tradeFiles.ts).
import { useMemo, useRef, useState } from 'react';
import { closedQty, dayOf, dayWords, realName, rowOfReal, type RealTrade } from '../../core/book';
import { inAccount, movedTo, pfOf, type Portfolio } from '../../core/portfolio';
import { ZONES, cityOf, shownZone } from '../../core/time';
import { fillsOf, readFile, compare, type FileTrades } from '../../core/tradebook';
import { fileOf, tradesOf, withoutFile, type TradeFile } from '../../core/tradeFiles';
import { useDialog } from '../inputs';
import { lots1 } from '../format';
import { plus, tone } from './Graphs';
import { when } from './Parts';
import { byPoint } from './RealForm';
import { price, sizeWord } from './Trades';
import { asRead, type RealBook } from './useBooks';

export interface Imported { put: RealTrade[]; drop: number[]; notes: FileTrades['notes']; add: number; change: number; moved: number; pf: string; files: TradeFile[]; /** a trade that a file completed got a new number: its review goes along */ heirs: [from: number, to: number][] }
const num = (s: string) => { const v = Number(s.replace(/[,\s₹$]/g, '')); return s.trim() && Number.isFinite(v) ? v : null; }, trades = (n: number) => `${n} trade${n === 1 ? '' : 's'}`;
const span = (l: RealTrade[]) => { const z = shownZone(), a = dayOf(Math.min(...l.map(t => t.at0)), z), b = dayOf(Math.max(...l.map(t => t.at1 ?? t.at0)), z); return a === b ? dayWords(a, true) : `${dayWords(a, a.slice(0, 4) !== b.slice(0, 4))} to ${dayWords(b, true)}`; };

export function Files({ real, portfolios, pf: first, onDone, onClose }: { real: RealBook; portfolios: Portfolio[]; /** the portfolio that is looked at */ pf: string; onDone: (x: Imported) => void; onClose: () => void }) {
  const have = real.trades, dlg = useDialog(onClose), [files, setFiles] = useState<{ name: string; text: string }[]>([]), [zone, setZone] = useState(shownZone()), [usd, setUsd] = useState(String(real.setup.rates.$ ?? '')), [pf, setPf] = useState(first), [bring, setBring] = useState(false), [over, setOver] = useState(false), pick = useRef<HTMLInputElement>(null), [big, setBig] = useState('');
  const take = async (l: FileList | File[] | null) => { if (!l?.length) return; const out = []; setBig(''); setBring(false); for (const f of [...l]) { if (f.size > 20_000_000) { setBig(`${f.name} is larger than 20 MB.`); continue; } out.push({ name: f.name, text: await f.text() }); } setFiles(out); }, nameOf = (id: string) => portfolios.find(p => p.id === id)?.name ?? portfolios[0].name;
  const got = useMemo(() => {
    if (!files.length) return null; let mine = have.filter(t => inAccount(t, pf)); const other = new Map(have.filter(t => !inAccount(t, pf)).map(t => [t.id, t])), put = new Map<number, RealTrade>(), drop = new Set<number>(), notes: FileTrades['notes'] = {}, added = new Set<number>(), changed = new Set<number>(), away = new Map<number, RealTrade>(); let same = 0; const parts = files.map(f => {
      const r = readFile(f.text, { zone, usd: num(usd) || 1, have: mine, now: Date.now(), pf }), d = compare(r, mine); same += d.same; for (const t of d.add) { const o = other.get(t.id); if (o) { away.set(o.id, o); continue; } put.set(t.id, t); drop.delete(t.id); added.add(t.id); } for (const t of d.change) { put.set(t.id, t); if (!added.has(t.id)) changed.add(t.id); } for (const t of d.drop) { put.delete(t.id); if (added.has(t.id)) added.delete(t.id); else drop.add(t.id); changed.delete(t.id); } Object.assign(notes, r.notes); mine = [...mine.filter(t => !put.has(t.id) && !drop.has(t.id)), ...put.values()]; return { name: f.name, r }; });
    return { parts, list: [...put.values()].sort((a, b) => b.at0 - a.at0), drop: [...drop], notes, add: added.size, change: changed.size, same, away: [...away.values()], usd: [...put.values()].some(t => t.cur !== '₹') };
  }, [files, zone, usd, have, pf]);
  const none = got && got.parts.every(p => p.r.form === 'none'), problems = got?.parts.flatMap(p => p.r.problems.map(x => ({ ...x, name: p.name }))) ?? [], moves = got && bring ? got.away.length : 0, n = got ? got.add + got.change + moves : 0, where = got?.away.length ? [...new Set(got.away.map(t => nameOf(pfOf(t))))].join(' and ') : '';
  const done = () => {
    const g = got!, at = Date.now(), put = [...g.list, ...(bring ? g.away.map(t => { const x = movedTo(t, pf); delete x.into; return x; }) : [])], gone = have.filter(t => g.drop.includes(t.id));
    const heirs = gone.flatMap((t): [number, number][] => { const k = fillsOf(t)[0]?.[0], h = put.find(x => x.code === t.code && fillsOf(x).some(f => f[0] === k)); return h ? [[t.id, h.id]] : []; });
    onDone({ put, drop: g.drop, notes: g.notes, add: g.add, change: g.change, moved: moves, pf, heirs, files: g.parts.filter(p => p.r.form !== 'none').map((p, i) => fileOf(at + i, p.name, pf, p.r)) });
  };
  return (<div className="overlay"><div className="dialog jr-form jr-import" role="dialog" aria-modal="true" aria-label="Files" tabIndex={-1} ref={dlg}>
    <div className="dialog-head"><h2>Trades from files</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close">×</button></div>
    <div className="jf-body">
      <button type="button" className={'jr-drop' + (over ? ' on' : '')} onClick={() => pick.current?.click()} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files); }}><b>{files.length ? files.map(f => f.name).join(', ') : 'Choose the CSV file, or drop it here'}</b><span>{files.length ? 'Choose another file' : 'Several files at once are fine. The same file twice adds nothing.'}</span></button>
      <input ref={pick} type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" multiple hidden onChange={e => { void take(e.target.files); e.target.value = ''; }} aria-label="CSV file" />{big && <p className="err">{big}</p>}
      {!files.length && <FileList real={real} several={portfolios.length > 1} nameOf={nameOf} />}
      {!files.length && <details className="jr-how" open={!real.files.length}><summary>How to get the file from Zerodha</summary><ol><li>Open <a href="https://console.zerodha.com/reports/tradebook" target="_blank" rel="noopener noreferrer">Console, Reports, Tradebook</a>.</li><li>Choose the segment (F&amp;O, equity, currency or commodity) and the dates, then press the arrow.</li><li>Download it as CSV and choose that file here.</li></ol><p className="jr-note">Orders become trades from flat to flat: three buys and two sells of one option are one trade. A list with one trade a line works too (another journal, MetaTrader): it needs the symbol, side, quantity, entry, exit and the dates. The file is read on this device only.</p></details>}
      {none && <div className="jr-how"><p className="err">This file has no trades that could be read.</p><p className="jr-note">Its columns: {got!.parts[0].r.head.slice(0, 14).join(', ') || 'none'}. Needed: the symbol, buy or sell, quantity, price, time and order or trade number of every fill; or the symbol, side, quantity, entry price, exit price and exit date of every trade.</p></div>}
      {got && !none && <>
        <div className="jr-found2"><b>{got.add} new</b>{got.change > 0 && <span>{got.change} that go on or changed</span>}{got.same > 0 && <span>{got.same} already here</span>}{got.list.some(t => t.exit == null) && <span>{got.list.filter(t => t.exit == null).length} still open</span>}</div>
        <div className="jf-grid">{portfolios.length > 1 && <label className="j-field two">Into the portfolio<select value={pf} onChange={e => { setPf(e.target.value); setBring(false); }}>{portfolios.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}<label className="j-field two">Times in the file are of<select value={zone} onChange={e => setZone(e.target.value)}>{ZONES.map(z => <option key={z.id} value={z.id}>{cityOf(z.id)}</option>)}</select></label>{got.usd && <label className="j-field">₹ for one $<input inputMode="decimal" value={usd} onChange={e => setUsd(e.target.value)} /></label>}</div>
        {got.away.length > 0 && <label className="check jr-away"><input type="checkbox" checked={bring} onChange={e => setBring(e.target.checked)} /> {trades(got.away.length)} of this file {got.away.length === 1 ? 'is' : 'are'} already in {where}. Move {got.away.length === 1 ? 'it' : 'them'} to {nameOf(pf)}</label>}
        {got.list.length > 0 && <div className="jr-tablebox"><table className="jr-t"><thead><tr><th>Entry</th><th>Trade</th><th>Side</th><th className="num">Entry</th><th className="num">Exit</th><th className="num">Result</th></tr></thead><tbody>{got.list.slice(0, 8).map(t => { const r0 = rowOfReal(t, undefined, 0), r = r0 && asRead([r0])[0], k = { qty: closedQty(t) || t.qty, lots: t.lot ? (closedQty(t) || t.qty) / t.lot : byPoint(t.kind) ? t.qty : null, kind: t.kind }; return <tr key={t.id}><td>{when(t.at0, !t.dayOnly)}</td><td><b>{realName(t)}</b></td><td>{t.dir > 0 ? 'Long' : 'Short'} {sizeWord(k)}</td><td className="num">{price(t.entry, t.kind)}</td><td className="num">{t.exit == null ? 'open' : price(t.exit, t.kind)}{t.left ? ` (${lots1(t.left)} open)` : ''}</td><td className={'num ' + tone(r ? r.gross - r.fees : null)}>{r ? plus(r.gross - r.fees) : '–'}</td></tr>; })}</tbody></table>{got.list.length > 8 && <p className="jr-note">and {got.list.length - 8} more.</p>}</div>}
        {problems.length > 0 && <details className="jr-prob"><summary>{problems.length} line{problems.length === 1 ? '' : 's'} could not be read</summary><ul>{problems.slice(0, 30).map((p, i) => <li key={i}>{got.parts.length > 1 ? p.name + ', ' : ''}line {p.line}: {p.why}</li>)}</ul></details>}
        <p className="jr-note">Charges are worked out from Zerodha's rates of the day; a tradebook does not contain them. You can type the exact amount into a trade later.</p></>}
      <div className="jf-foot"><span className="spacer" /><button type="button" className="btn" onClick={onClose}>{files.length ? 'Cancel' : 'Close'}</button>{files.length > 0 && <button type="button" className="btn primary" disabled={!n} onClick={done}>{n ? (got!.add ? `Add ${trades(got!.add)}` : got!.change ? `Add ${got!.change} change${got!.change === 1 ? '' : 's'}` : `Move ${trades(moves)}`) : 'Add trades'}</button>}</div>
    </div></div></div>);
}

/** What taking a file out does to the trades that hold something of it. */
function effectOf(f: TradeFile, l: RealTrade[], real: RealBook) {
  const x = withoutFile(f, real.files.filter(o => o.id !== f.id), real.trades, Date.now()), by = new Map(real.trades.map(t => [t.id, t])), next = x.put.filter(t => !by.has(t.id)), off = new Set(x.drop), ch = new Set(x.put.map(t => t.id));
  const turned = x.drop.filter(id => next.some(t => t.code === by.get(id)?.code && fillsOf(t).some(a => fillsOf(by.get(id)!).some(b => a[0] === b[0])))).length;      // it goes on under another number
  return { x, gone: x.drop.length - turned, back: x.put.length - next.length + turned, stay: l.filter(t => !off.has(t.id) && !ch.has(t.id)).length };
}
/** The files that were read, each with a way out. What is taken out can be put back while the window is open. */
function FileList({ real, several, nameOf }: { real: RealBook; several: boolean; nameOf: (pf: string) => string }) {
  const [ask, setAsk] = useState<number | null>(null), [gone, setGone] = useState<{ f: TradeFile; n: number; undo: () => void }[]>([]);
  const list = useMemo(() => real.files.map(f => ({ f, l: tradesOf(f, real.trades) })), [real.files, real.trades]); if (!list.length && !gone.length) return null;
  const out = (f: TradeFile, l: RealTrade[]) => {
    const { x, gone: n } = effectOf(f, l, real), ids = new Set([...x.put.map(t => t.id), ...x.drop]), before = real.trades.filter(t => ids.has(t.id)), was = new Set(before.map(t => t.id)); real.put(x.put, x.drop); real.dropFile(f); setAsk(null);
    setGone(g => [{ f, n, undo: () => { real.put(before, x.put.filter(t => !was.has(t.id)).map(t => t.id)); real.keepFile(f); setGone(h => h.filter(y => y.f.id !== f.id)); } }, ...g]);
  };
  const title = (f: TradeFile) => f.name || 'A file, read before names were kept', it = (n: number) => (n === 1 ? 'it' : 'them');
  return (<section className="jr-files" aria-label="Files in the Journal"><h4>Files in the Journal</h4><ul>
    {gone.map(g => <li key={'x' + g.f.id} className="gone" role="status"><span><b>{title(g.f)}</b><small>{g.n ? `Removed, with ${trades(g.n)}.` : 'Removed.'}</small></span><button type="button" className="btn small" onClick={g.undo}>Undo</button></li>)}
    {list.map(({ f, l }) => { const w = ask === f.id ? effectOf(f, l, real) : null; return <li key={f.id}><span><b>{title(f)}</b><small>{l.length ? `${trades(l.length)}, ${span(l)}` : 'No trades are left of it'}{several ? `, in ${nameOf(f.pf)}` : ''}. {f.day ? 'From your broker by itself.' : `Read on ${when(f.id)}.`}</small></span>
      {!w && <button type="button" className="btn small danger" onClick={() => (l.length ? setAsk(f.id) : out(f, l))} aria-label={`Remove ${title(f)}`}>Remove</button>}
      {w && <div className="jr-sure" role="alert"><p>{w.gone ? `Remove this file and ${w.gone === 1 ? 'its trade' : `its ${w.gone} trades`}?` : 'Remove this file?'}{w.back > 0 && ` ${trades(w.back)} ${w.back === 1 ? 'goes' : 'go'} back to what ${w.back === 1 ? 'it was' : 'they were'} without it.`}{w.stay > 0 && ` ${trades(w.stay)} ${w.stay === 1 ? 'stays' : 'stay'}: another file has ${it(w.stay)} too.`}{w.gone > 0 && ` What you wrote about ${it(w.gone)} is kept, and is there again if you read the file once more.`}</p><div><button type="button" className="btn small danger" onClick={() => out(f, l)}>Remove</button><button type="button" className="btn small" onClick={() => setAsk(null)}>Keep it</button></div></div>}</li>; })}</ul></section>);
}
