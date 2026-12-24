// The list of trades and the review of one (0.54.0): the same for a trade with real money, one of SIM and one of a competition. The review keeps the user's own order of
// analysis and his own words (Bias, PDA, HTF Friction, Gann Box, CL1 to CL3).
import { useEffect, useMemo, useRef, useState } from 'react';
import { AFTER_FIELDS, ANALYSIS_FIELDS, ENTRY_CL, JOURNAL_ENTRY, LOSS_CATEGORIES, PSYCHOLOGY, verdict, type JournalEntryV1 } from '../../core/journal';
import { dayOf, dayWords, isMarked, kindOf, net, realName, setupOf, type RealTrade, type Row } from '../../core/book';
import { shownZone } from '../../core/time';
import { inOrder, holdWords } from '../../core/bookStats';
import { MARKETS } from '../../core/markets';
import { FeeTable } from '../Charges';
import { f2, inr, lots1, sgn } from '../format';
import { plus, tone } from './Graphs';
import { dayLong, ownMoney, when } from './Parts';

const dayIso = (ms: number) => dayOf(ms, shownZone());
const PAGE = 60, sideWord = (x: Pick<Row, 'dir'>) => (x.dir > 0 ? 'Long' : 'Short');
/** Prices as this kind of trade writes them: ₹ with paise, forex with five places. */
export const price = (v: number, kind: Row['kind']) => (kind === 'forex' ? (v < 20 ? v.toFixed(5) : v.toFixed(3)) : v !== 0 && Math.abs(v) < 1 ? String(v) : f2(v));
/** "2 lots", "130 qty", "0.05 coins" */
export function sizeWord(x: Pick<Row, 'lots' | 'qty' | 'kind'>): string { return x.lots != null ? `${lots1(x.lots)} lot${x.lots === 1 ? '' : 's'}` : x.kind === 'stock' ? `${x.qty.toLocaleString('en-IN')} share${x.qty === 1 ? '' : 's'}` : x.kind === 'crypto' ? String(x.qty) : `${x.qty.toLocaleString('en-IN')} qty`; }

/** What can be done with several trades at once (0.55.0). */
export interface Bulk {
  /** his own setups */ setups: string[]; onSetup: (rows: Row[], p: Pick<JournalEntryV1, 'entryCl' | 'setup'>) => void;
  /** Real Trades: into another portfolio; '+' makes a new one */ portfolios?: { id: string; name: string }[]; onMove?: (rows: Row[], to: string) => void;
  /** takes them away; ask: what is asked before that */ drop?: { label: string; ask?: (n: number) => string; run: (rows: Row[]) => void };
}
interface ListProps { rows: Row[]; charges: boolean; sel: string | null; onSel: (key: string | null) => void; todo: boolean; onTodo: (on: boolean) => void; /** of the whole book, for the two buttons */ counts: { all: number; todo: number }; onCsv: () => void; /** trades with real money that are still open */ open: RealTrade[]; onEdit: (t: RealTrade) => void; /** the source is worth a line */ where?: (x: Row) => string; bulk: Bulk }
export function TradeList({ rows, charges, sel, onSel, todo, onTodo, counts, onCsv, open, onEdit, where, bulk }: ListProps) {
  const [most, setMost] = useState(PAGE), list = useMemo(() => [...inOrder(rows)].reverse(), [rows]), shown = list.slice(0, most), box = useRef<HTMLTableSectionElement>(null); useEffect(() => setMost(PAGE), [rows]);
  useEffect(() => { const i = sel ? list.findIndex(x => x.key === sel) : -1; if (i >= most) setMost(Math.ceil((i + 1) / PAGE) * PAGE); else if (i > 8) requestAnimationFrame(() => box.current?.querySelector('tr.sel')?.scrollIntoView({ block: 'nearest' })); }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  // several at once: only what is on the list now is ever changed, whatever was chosen before a filter
  const [pick, setPick] = useState<Set<string> | null>(null), last = useRef(-1), [ask, setAsk] = useState(false), chosen = useMemo(() => (pick ? list.filter(x => pick.has(x.key)) : []), [pick, list]), n = chosen.length, sum = chosen.reduce((a, x) => a + net(x, charges), 0), end = () => { setPick(null); setAsk(false); last.current = -1; };
  const toggle = (i: number, range: boolean) => { setAsk(false); const from = range && last.current >= 0 ? last.current : i, [a, b] = [Math.min(from, i), Math.max(from, i)], on = !pick!.has(list[i].key), next = new Set(pick); for (let k = a; k <= b; k++) if (on) next.add(list[k].key); else next.delete(list[k].key); last.current = i; setPick(next); };
  const after = (f: () => void) => { f(); end(); };
  return (<section className={'plate jr-list' + (pick ? ' picking' : '')} aria-label="Trades">
    <header>{pick ? (ask && n ? <><h3 role="alert">{bulk.drop!.ask!(n)}</h3><button type="button" className="btn small danger" onClick={() => after(() => bulk.drop!.run(chosen))}>{bulk.drop!.label}</button><button type="button" className="btn small" onClick={() => setAsk(false)}>Keep {n === 1 ? 'it' : 'them'}</button></> : <><h3 role="status">{n ? <>{n} chosen <span className={tone(sum)}>{plus(sum)}</span></> : 'Choose trades'}</h3>
      {n > 0 && <><select aria-label="Give them a setup" value="" onChange={e => { const v = e.target.value, cl = ENTRY_CL.find(c => c[0] === v); after(() => bulk.onSetup(chosen, cl ? { entryCl: cl[0], setup: undefined } : { entryCl: '', setup: v === '-' ? undefined : v.slice(1) })); }}><option value="" disabled>Setup…</option>{ENTRY_CL.map(([k, l]) => <option key={k} value={k}>{l}</option>)}{bulk.setups.map(x => <option key={x} value={'=' + x}>{x}</option>)}<option value="-">No setup</option></select>
        {bulk.onMove && <select aria-label="Move them to a portfolio" value="" onChange={e => { const to = e.target.value; after(() => bulk.onMove!(chosen, to)); }}><option value="" disabled>Move to…</option>{bulk.portfolios!.filter(p => chosen.some(x => x.pf !== p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}<option value="+">New portfolio…</option></select>}
        {bulk.drop && <button type="button" className="btn small danger" onClick={() => (bulk.drop!.ask ? setAsk(true) : after(() => bulk.drop!.run(chosen)))}>{bulk.drop.label}</button>}</>}
      <button type="button" className="btn small" onClick={() => setPick(new Set(n === list.length ? [] : list.map(x => x.key)))} disabled={!list.length} title="Shift and a click choose all between two trades">{n === list.length && n ? 'None' : `All ${list.length}`}</button><button type="button" className="btn small" onClick={end}>Done</button></>)
      : <><div className="seg small" role="group" aria-label="Show"><button type="button" className={todo ? '' : 'on'} aria-pressed={!todo} onClick={() => onTodo(false)}>All {counts.all}</button><button type="button" className={todo ? 'on' : ''} aria-pressed={todo} onClick={() => onTodo(true)}>To review {counts.todo}</button></div><span className="spacer" /><button type="button" className="btn small" onClick={() => setPick(new Set())} disabled={!list.length} title="Choose several trades: give them a setup, move or delete them">Select</button><button type="button" className="btn small" onClick={onCsv} disabled={!rows.length} title="For Google Sheets or Excel: the trades that are shown, with their reviews"><em className="full">Download CSV</em><em className="brief">CSV</em></button></>}</header>
    {open.length > 0 && !pick && <div className="jr-open"><h4>Still open</h4>{open.map(t => <button key={t.id} type="button" onClick={() => onEdit(t)}><span><b>{realName(t)}</b><small>{t.dir > 0 ? 'Long' : 'Short'} since {when(t.at0, !t.dayOnly)}, at {price(t.entry, t.kind)}{t.left ? `. ${lots1(t.left)} of ${lots1(t.qty)} still open` : ''}</small></span><em>{t.left ? 'Change' : 'Write the exit'}</em></button>)}</div>}
    {!list.length ? <p className="jr-empty">{todo ? 'Every trade here is reviewed.' : 'No trades fit this choice. Change the filters above.'}</p> : <div className="jr-tablebox"><table className="jr-t jr-trades"><thead><tr><th>{pick ? <span className="sr">Chosen</span> : '#'}</th><th>Closed</th><th>Trade</th><th>Side</th><th className="num p">Entry</th><th className="num p">Exit</th><th className="num">Result</th><th className="num">R</th><th>Setup</th><th><span className="sr">Reviewed</span></th></tr></thead>
      <tbody ref={box}>{shown.map((x, i) => { const v = net(x, charges), s = setupOf(x.e), on = !!pick?.has(x.key), go = (range: boolean) => (pick ? toggle(i, range) : onSel(x.key)), from = where?.(x); return (
        <tr key={x.key} className={(pick ? on : x.key === sel) ? 'sel' : ''} tabIndex={0} aria-selected={pick ? on : x.key === sel} onClick={e => { if (e.shiftKey) window.getSelection()?.removeAllRanges(); go(e.shiftKey); }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e.shiftKey); } }}>
          <td className="muted n">{pick ? <i className={'jr-box' + (on ? ' on' : '')} aria-hidden="true" /> : x.no}</td><td className="d">{when(x.at1, x.timed)}</td><td className="t"><b>{x.name}</b>{from && <small>{from}</small>}</td><td className="s">{sideWord(x)} {sizeWord(x)}</td><td className="num p">{price(x.entry, x.kind)}</td><td className="num p">{price(x.exit, x.kind)}</td>
          <td className={'num r ' + tone(v)}><b>{plus(v)}</b>{ownMoney(x, charges) && <small>{ownMoney(x, charges)}</small>}</td><td className={'num q ' + tone(x.r)}>{x.r == null ? '–' : sgn(x.r)}</td><td className="u">{s ? <span className="jr-tag">{s}</span> : null}{x.e?.rulesFollowed === false && <span className="jr-tag bad" title="Rules broken">rules ✗</span>}</td><td className="v">{x.e?.reviewedAt ? <span title="Reviewed" className="up">✓</span> : isMarked(x.e) ? <span title="Something is written about it" className="muted">•</span> : ''}</td></tr>); })}</tbody></table>
      {list.length > most && <button type="button" className="btn small jr-more" onClick={() => setMost(m => m + PAGE)}>Show {Math.min(PAGE, list.length - most)} more of {list.length}</button>}</div>}
  </section>);
}

/** CL1, CL2, CL3, his own names, and a new one. */
export function SetupPick({ e, own, onPick, onNew }: { e: Pick<JournalEntryV1, 'entryCl' | 'setup'> | undefined; own: string[]; onPick: (p: Pick<JournalEntryV1, 'entryCl' | 'setup'>) => void; onNew: (name: string) => void }) {
  const [add, setAdd] = useState<string | null>(null), now = setupOf(e as JournalEntryV1 | undefined), names = [...new Set([...own, ...(e?.setup ? [e.setup] : [])])], done = () => { const n = (add ?? '').trim().slice(0, 40); setAdd(null); if (!n) return; const cl = ENTRY_CL.find(x => x[0].toLowerCase() === n.toLowerCase() || x[1].toLowerCase() === n.toLowerCase()); if (cl) onPick({ entryCl: cl[0], setup: undefined }); else { onNew(n); onPick({ entryCl: '', setup: n }); } };
  return (<div className="chips jr-setup" role="group" aria-label="Setup">
    {ENTRY_CL.map(([k, l]) => <button key={k} type="button" className={'chip-btn' + (now === l ? ' on' : '')} aria-pressed={now === l} onClick={() => onPick(now === l ? { entryCl: '', setup: undefined } : { entryCl: k, setup: undefined })}>{l}</button>)}
    {names.map(n => <button key={n} type="button" className={'chip-btn' + (now === n ? ' on' : '')} aria-pressed={now === n} onClick={() => onPick(now === n ? { entryCl: '', setup: undefined } : { entryCl: '', setup: n })}>{n}</button>)}
    {add == null ? <button type="button" className="chip-btn new" onClick={() => setAdd('')}>+ Own setup</button> : <input autoFocus aria-label="Name of your own setup" placeholder="Its name" value={add} maxLength={40} onChange={x => setAdd(x.target.value)} onBlur={done} onKeyDown={x => { if (x.key === 'Enter') { x.preventDefault(); done(); } else if (x.key === 'Escape') { x.stopPropagation(); setAdd(null); } }} />}
  </div>);
}
/** A picture of the chart behind a link: TradingView's snapshots show themselves. */
function shotOf(link: string): string | null { const m = /tradingview\.com\/x\/([A-Za-z0-9]{6,12})\/?/.exec(link); return m ? `https://s3.tradingview.com/snapshots/${m[1][0].toLowerCase()}/${m[1]}.png` : /^https:\/\/\S+\.(png|jpe?g|webp)(\?\S*)?$/i.test(link) ? link : null; }
const safe = (link: string) => /^https?:\/\/[^\s]+$/i.test(link);

interface ReviewProps { x: Row; charges: boolean; edit: (p: Partial<JournalEntryV1>) => void; msg: string; ready: boolean; own: string[]; onNew: (name: string) => void; onClose: () => void; onEdit?: () => void; onDrop?: { label: string; run: () => void }; onReplay?: () => void; /** Real Trades with several portfolios */ portfolios?: { list: { id: string; name: string }[]; onMove: (to: string) => void } }
export function Review({ x, charges, edit, msg, ready, own, onNew, onClose, onEdit, onDrop, onReplay, portfolios }: ReviewProps) {
  const v = x.e ?? JOURNAL_ENTRY.defaults(), n = net(x, charges), vd = verdict(n, v.rulesFollowed), [sl, setSl] = useState(v.plannedSlPts == null ? '' : String(v.plannedSlPts)), [bad, setBad] = useState(false), index = x.kind === 'option', shot = v.link ? shotOf(v.link) : null, t = x.t, def = t ? MARKETS[x.symbol === 'NAS100' ? 'nas100' : 'nifty'] : null;
  const unit = index ? `${x.symbol} points` : 'points of the price', later = x.stop != null && v.plannedSlPts == null;
  return (<aside className="plate jr-review" aria-label={`Review of trade ${x.no}`}>
    <header><div><h3>{x.name}</h3><p>{sideWord(x)} {sizeWord(x)}, {dayWords(dayIso(x.at1), true)}</p></div><b className={'jr-res ' + tone(n)}>{plus(n)}{x.r != null && <small>{sgn(x.r)}R</small>}</b><button type="button" className="icon-btn jr-x" onClick={onClose} aria-label="Close the review">×</button></header>
    <h4>Setup</h4><SetupPick e={v} own={own} onPick={edit} onNew={onNew} />
    <h4>Rules followed?</h4><div className="seg small" role="group" aria-label="Rules followed">{([[true, 'Yes'], [false, 'No'], [null, 'Not set']] as const).map(([k, l]) => <button key={l} type="button" className={v.rulesFollowed === k ? 'on' : ''} aria-pressed={v.rulesFollowed === k} onClick={() => edit({ rulesFollowed: k })}>{l}</button>)}</div>
    {vd && <p className={'jr-verdict ' + (v.rulesFollowed ? 'ok' : 'bad')}>{vd}</p>}
    <dl className="kv jr-facts">
      <dt>Held</dt><dd>{x.timed ? `${when(x.at0)} to ${when(x.at1)} (${holdWords(x.at1 - x.at0)})` : `${dayLong(dayIso(x.at0))}${dayIso(x.at0) === dayIso(x.at1) ? '' : ` to ${dayLong(dayIso(x.at1))}`}`}</dd>
      <dt>{index ? 'Premium' : 'Price'}</dt><dd>{price(x.entry, x.kind)} to {price(x.exit, x.kind)} ({x.pts > 0 ? '+' : x.pts < 0 ? '−' : ''}{price(Math.abs(x.pts), x.kind)})</dd>
      {t?.spotIn != null && index && <><dt>{x.symbol}</dt><dd>{f2(t.spotIn)} to {f2(t.spotOut!)} ({sgn(x.under!)} in its direction)</dd></>}
      {x.real && index && x.real.u0 != null && x.real.u1 != null && <><dt>{x.symbol}</dt><dd>{f2(x.real.u0)} to {f2(x.real.u1)} ({sgn(x.under!)} in its direction)</dd></>}
      {x.dte != null && <><dt>Expiry</dt><dd>{x.dte === 0 ? 'on the day' : `${x.dte} day${x.dte === 1 ? '' : 's'} later`}{x.real?.expiry ? `, ${dayWords(x.real.expiry, true)}` : ''}</dd></>}
      <dt>Before charges</dt><dd>{plus(x.gross)}{ownMoney(x, false) ? `, ${ownMoney(x, false)} at ₹${x.rate}` : ''}</dd>
      <dt>{def?.money === '$' ? 'Commission' : 'Charges'}</dt><dd>{inr(x.fees)}{x.real && !x.real.own && x.fees > 0 ? ' (worked out)' : ''}</dd>
      {t?.fees && x.cur === '₹' && <dd className="j-fees"><FeeTable cols={[{ head: 'Entry and exit', fees: t.fees }]} /></dd>}
      {x.why && <><dt>Exit</dt><dd>{x.why}</dd></>}{x.book !== 'real' && <><dt>From</dt><dd>{x.from}</dd></>}{x.real?.fills && <><dt>Fills</dt><dd>{x.real.fills.length}</dd></>}{x.kind !== 'option' && x.kind !== 'future' && x.kind !== 'other' && <><dt>Kind</dt><dd>{kindOf(x.kind).name}</dd></>}{portfolios && <><dt>Portfolio</dt><dd><select className="jr-inline" aria-label="Portfolio of this trade" value={x.pf} onChange={e => portfolios.onMove(e.target.value)}>{portfolios.list.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></dd></>}</dl>
    <div className="jr-acts">{onEdit && <button type="button" className="btn small" onClick={onEdit}>Change the trade</button>}{onReplay && <button type="button" className="btn small" onClick={onReplay} title="The chart, the drawings and the patches of that replay, where it was left">Open this replay on the chart</button>}{onDrop && <button type="button" className="btn small" onClick={onDrop.run}>{onDrop.label}</button>}</div>
    {!ready ? <p className="jr-note">Loading your review…</p> : <>
    <label className="j-field">Planned stop ({unit})<input inputMode="decimal" value={sl} placeholder={later ? `${x.stop} (planned at entry)` : ''} onChange={e => { const s = e.target.value.replace(/[^0-9.]/g, ''); setSl(s); const k = Number(s); edit({ plannedSlPts: s && k > 0 ? k : null }); }} /></label>
    <p className="jr-note">{x.r != null ? <>Result: <b className={tone(x.r)}>{sgn(x.r)}R</b>, {x.under != null ? `${sgn(x.under)} ${x.symbol} points` : `${sgn(x.pts)} points`} for {x.stop} planned{later ? ', the stop at entry' : ''}.</> : index && x.under == null ? `R needs the levels of ${x.symbol} at entry and exit${x.real ? ': add them with "Change the trade"' : ', which older trades do not have'}.` : 'Write the planned stop to see the result in R.'}</p>
    <h4>Plan and context</h4>{ANALYSIS_FIELDS.map(([k, l]) => <label key={k} className="j-field">{l}<textarea rows={1} value={v[k]} onChange={e => edit({ [k]: e.target.value } as Partial<JournalEntryV1>)} /></label>)}
    <h4>After the trade</h4>{AFTER_FIELDS.map(([k, l]) => <label key={k} className="j-field">{l}<textarea rows={1} value={v[k]} onChange={e => edit({ [k]: e.target.value } as Partial<JournalEntryV1>)} /></label>)}
    <label className="j-field">Loss category{n > 0 ? ' (for losing trades)' : ''}<select value={v.category} onChange={e => edit({ category: e.target.value as JournalEntryV1['category'] })}><option value="">–</option>{LOSS_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
    <div className="j-field">Psychology (what you actually did)<div className="chips">{PSYCHOLOGY.map(p => { const on = v.psychology.includes(p); return <button key={p} type="button" className={'chip-btn' + (on ? ' on' : '')} aria-pressed={on} onClick={() => edit({ psychology: on ? v.psychology.filter(q => q !== p) : [...v.psychology, p] })}>{p}</button>; })}</div></div>
    <label className="j-field">Notes<textarea rows={3} value={v.notes} onChange={e => edit({ notes: e.target.value })} /></label>
    <label className="j-field">Picture of the chart (a link, for example TradingView's snapshot)<input type="url" inputMode="url" value={v.link ?? ''} placeholder="https://www.tradingview.com/x/…" onChange={e => { setBad(false); edit({ link: e.target.value.trim() || undefined }); }} /></label>
    {v.link && safe(v.link) && <a className="jr-shot" href={v.link} target="_blank" rel="noopener noreferrer">{shot && !bad ? <img src={shot} alt="The chart of this trade" loading="lazy" onError={() => setBad(true)} /> : 'Open the picture'}</a>}
    <label className="check"><input type="checkbox" checked={!!v.reviewedAt} onChange={e => edit({ reviewedAt: e.target.checked ? new Date().toISOString() : null })} /> Reviewed</label></>}
    <p className="jr-note" role="status">{msg}</p>
  </aside>);
}
