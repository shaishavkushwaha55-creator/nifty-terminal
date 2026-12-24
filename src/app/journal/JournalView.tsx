// The Journal (0.54.0, made new): three journals under one bar of glass. Real Trades (all, or only the setup trades), Sim Trades (only what was chosen) and Multiplayer
// (every competition). Each has the same five pages; a filter row above them decides which trades all of them speak of.
import './journal.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KINDS, NO_FILTER, SPANS, dayOf, isSetup, realNotes, rowsCsv, setupOf, sift, spanFrom, type BookId, type Filter, type RealTrade, type Row, type Span } from '../../core/book';
import { shownZone } from '../../core/time';
import type { Store } from '../../core/storage/Store';
import type { Notes } from '../useJournal';
import { inr } from '../format';
import { GlassBar, LensTabs } from './Glass';
import { Analytics, Calendar, Overview, Time } from './Parts';
import { PickTrades } from './PickTrades';
import { ImportTrades, RealForm, type Imported } from './RealForm';
import { Review, TradeList } from './Trades';
import { cupRows, otherSources, realRows, simRows, type CupsBook, type RealBook, type SimBook, type Source } from './useBooks';

export type Part = 'overview' | 'calendar' | 'time' | 'analytics' | 'trades';
type View = Filter & { span: Span | 'own' };
/** Where the Journal stands: kept while the user trades, so he comes back to the same place. */
export interface JState { book: BookId; part: Part; f: Record<BookId, View>; /** the trade that is open */ sel: string | null; month: string | null; year: boolean; day: string | null }
const ALL: View = { ...NO_FILTER, span: 'all' };
export const JOURNAL_START: JState = { book: 'real', part: 'overview', f: { real: ALL, sim: ALL, multi: ALL }, sel: null, month: null, year: false, day: null };
// The journal and the page that were open last: kept when another market is opened, and when the page is loaded again in this tab.
const KEEP = 'maarg-journal';
export function keptJournal(): JState { try { const k = JSON.parse(sessionStorage.getItem(KEEP) ?? '{}') as Partial<JState>; return { ...JOURNAL_START, ...(k.book && k.book in JOURNAL_START.f ? { book: k.book } : {}), ...(PARTS.some(p => p.id === k.part) ? { part: k.part! } : {}) }; } catch { return JOURNAL_START; } }
/** Straight to one trade, whatever was filtered before. */
export const atTrade = (s: JState, book: BookId, key: string | null): JState => ({ ...s, book, part: 'trades', f: { ...s.f, [book]: ALL }, sel: key });

interface Props {
  st: JState; onSt: (f: (s: JState) => JState) => void; store: Store; notes: Notes; real: RealBook; sim: SimBook; cups: CupsBook; /** the accounts on the screen */ here: Source[];
  charges: boolean; onCharges: (on: boolean) => void; download: (name: string, text: string, mime: string) => void; say: (text: string, act?: { label: string; run: () => void }) => void;
  /** signed in: there are competitions */ signed: boolean; /** opens the replay a trade was made in, on the chart */ onReplay: (wk: string, id: number) => void; canReplay: (wk: string) => boolean; phone: boolean;
}
const I = ({ d }: { d: string }) => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const PARTS: { id: Part; name: string; icon: React.ReactNode }[] = [{ id: 'overview', name: 'Overview', icon: <I d="M3 17c4 0 4-9 8-9s4 5 10-3" /> }, { id: 'calendar', name: 'Calendar', icon: <I d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" /> }, { id: 'time', name: 'Time', icon: <I d="M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 7v5l3 2" /> }, { id: 'analytics', name: 'Analytics', icon: <I d="M5 20v-6M12 20V5M19 20v-9" /> }, { id: 'trades', name: 'Trades', icon: <I d="M4 6h16M4 12h16M4 18h10" /> }];
/** One choice of the filter row. It stands outside of the view: a list that is open must not be built anew while the market behind the Journal moves. */
const Sel = ({ label, value, on, children }: { label: string; value: string; on: (v: string) => void; children: React.ReactNode }) => <select aria-label={label} className={value ? 'on' : ''} value={value} onChange={e => on(e.target.value)}>{children}</select>;
const NAMES: Record<BookId, string> = { real: 'Real', sim: 'Sim', multi: 'Multiplayer' }, FULL: Record<BookId, string> = { real: 'Real Trades', sim: 'Sim Trades', multi: 'Multiplayer' };

export function JournalView({ st, onSt, store, notes, real, sim, cups, here, charges, onCharges, download, say, signed, onReplay, canReplay, phone }: Props) {
  const zone = shownZone(), { book, part } = st, f = st.f[book], set = useCallback((p: Partial<JState>) => onSt(s => ({ ...s, ...p })), [onSt]), filter = (p: Partial<View>) => onSt(s => ({ ...s, f: { ...s.f, [book]: { ...s.f[book], ...p } }, day: null }));
  const [form, setForm] = useState<{ t: RealTrade | null } | null>(null), [file, setFile] = useState(false), [pick, setPick] = useState<Source[] | null>(null), [cap, setCap] = useState(false), top = useRef<HTMLDivElement>(null);
  const R = useMemo(() => realRows(real.trades, notes.all), [real.trades, notes.all]), simR = useMemo(() => simRows(sim.docs, here, notes.all), [sim.docs, here, notes.all]), multiR = useMemo(() => cupRows(cups.cups, notes.all), [cups.cups, notes.all]);
  const all = book === 'real' ? R.rows : book === 'sim' ? simR : multiR, ready = book === 'real' ? real.loaded : book === 'sim' ? sim.loaded : cups.loaded, latest = useMemo(() => all.reduce((a, x) => Math.max(a, x.at1), 0), [all]);
  // "this month" of a simulated market is the month of its latest trade
  const now = book === 'real' ? Date.now() : latest || Date.now(), from = f.span === 'own' ? f.from : spanFrom(f.span, now, zone), rows = useMemo(() => sift(all, { ...f, from, to: f.span === 'own' ? f.to : null, todo: false }, zone), [all, f, from, zone]), shown = useMemo(() => (f.todo ? rows.filter(x => !x.e?.reviewedAt) : rows), [rows, f.todo]);
  const nSetup = useMemo(() => all.filter(isSetup).length, [all]), of = <T extends string>(g: (x: Row) => T | null | undefined) => [...new Set(all.map(g).filter((v): v is T => !!v))].sort(), kinds = useMemo(() => KINDS.filter(k => all.some(x => x.kind === k.id)), [all]), symbols = useMemo(() => of(x => x.symbol), [all]), setups = useMemo(() => of(x => setupOf(x.e)), [all]), sources = useMemo(() => of(x => x.from), [all]), sides = useMemo(() => [...(all.some(x => x.dir > 0) && all.some(x => x.dir < 0) ? [['long', 'Long'], ['short', 'Short']] : []), ...(all.some(x => x.opt === 'CE') && all.some(x => x.opt === 'PE') ? [['CE', 'Calls (CE)'], ['PE', 'Puts (PE)']] : [])], [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const narrowed = f.kind || f.symbol || f.side || f.name || f.source || f.span !== 'all' || f.setup, month = st.month ?? (rows.length ? dayOf(rows.reduce((a, x) => Math.max(a, x.at1), 0), zone) : dayOf(now, zone)).slice(0, 7);
  const sel = st.sel ? all.find(x => x.key === st.sel) ?? null : null, open = (key: string) => set({ part: 'trades', sel: key });
  useEffect(() => { try { sessionStorage.setItem(KEEP, JSON.stringify({ book, part })); } catch { /* without storage it begins at the start */ } }, [book, part]);
  useEffect(() => { top.current?.scrollTo?.({ top: 0 }); if (phone) window.scrollTo({ top: 0 }); }, [part, book]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (p: Part) => set({ part: p, ...(p !== 'trades' ? { sel: null } : {}) }), onDay = (day: string) => set({ part: 'calendar', day, month: day.slice(0, 7), year: false });

  // ----- real trades -----
  const newSetup = (name: string) => { if (!real.setup.setups.includes(name)) real.change({ setups: [...real.setup.setups, name].slice(-40) }); };
  const saveReal = (t: RealTrade, note: Parameters<Notes['edit']>[1], again: boolean) => {
    const path = realNotes + t.id, e = notes.all[path], wants = Object.entries(note).some(([k, v]) => (v ?? '') !== ((e as unknown as Record<string, unknown> | undefined)?.[k] ?? '')); real.put([t]); if (wants) notes.edit(path, note);
    const s = real.setup, up: Partial<typeof s> = {}; if (t.lot && s.lots[t.symbol] !== t.lot) up.lots = { ...s.lots, [t.symbol]: t.lot }; if (t.cur !== '₹' && s.rates[t.cur] !== t.rate) up.rates = { ...s.rates, [t.cur]: t.rate }; if (Object.keys(up).length) real.change(up);
    if (!again) { setForm(null); say(t.exit == null ? 'Saved. It counts when you write its exit.' : 'Trade saved.'); if (t.exit != null) onSt(x => ({ ...x, book: 'real', sel: 'real:' + t.id })); }
  };
  const dropReal = (t: RealTrade) => { const path = realNotes + t.id, e = notes.remove(path); real.put([], [t.id]); setForm(null); set({ sel: null }); say('Trade deleted.', { label: 'Undo', run: () => { real.put([t]); if (e) notes.edit(path, e); } }); };
  const imported = (x: Imported) => {
    const ids = new Set(x.put.map(t => t.id)), before = real.trades.filter(t => ids.has(t.id) || x.drop.includes(t.id)), was = new Set(before.map(t => t.id)); real.put(x.put, x.drop); for (const [id, n] of Object.entries(x.notes)) if (!notes.all[realNotes + id]) { notes.edit(realNotes + id, n); if (n.setup) newSetup(n.setup); }
    setFile(false); set({ book: 'real', part: 'overview' }); say(`${x.add ? `${x.add} trade${x.add === 1 ? '' : 's'} added` : ''}${x.add && x.change ? ', ' : ''}${x.change ? `${x.change} brought up to date` : ''}.`, { label: 'Undo', run: () => { real.put(before, x.put.filter(t => !was.has(t.id)).map(t => t.id)); } });
  };
  const choose = () => { setPick(here); void otherSources(store, [...new Set(here.filter(s => s.src === 'paper').map(s => s.wk))]).then(more => setPick(p => (p ? [...here, ...more.filter(m => !here.some(h => h.wk === m.wk && h.src === m.src))] : p))).catch(() => undefined); };
  const csv = () => download(`maarg-${book === 'real' ? (f.setup ? 'setup-trades' : 'real-trades') : book === 'sim' ? 'sim-trades' : 'multiplayer'}-${new Date().toISOString().slice(0, 10)}.csv`, rowsCsv(shown, charges, zone), 'text/csv');

  const acts = book === 'real' ? <><button type="button" className="btn" disabled={!real.loaded} onClick={() => setFile(true)}>From a file</button><button type="button" className="btn primary" disabled={!real.loaded} onClick={() => setForm({ t: null })}>Add trade</button></> : book === 'sim' ? <button type="button" className="btn primary" disabled={!sim.loaded} onClick={choose}>Choose trades</button> : null;
  const books = <LensTabs className="books" label="Which journal" value={book} onPick={b => set({ book: b, sel: null, day: null, month: null })} items={(['real', 'sim', 'multi'] as BookId[]).map(b => ({ id: b, name: NAMES[b], n: b === 'real' ? R.rows.length : b === 'sim' ? simR.length : multiR.length }))} />, parts = <LensTabs className="parts" label="Page of the journal" value={part} onPick={go} items={PARTS.map(p => (phone ? p : { id: p.id, name: p.name }))} />;
  const running = book === 'multi' ? cups.cups.filter(c => c.running && !c.here) : [];

  return (<div className={'jr' + (phone ? ' phone' : '')} data-book={book} ref={top}>
    <div className="jr-light" aria-hidden="true"><i /><i /></div>
    {phone ? <div className="jr-head">{books}{acts && <div className="jr-actions">{acts}</div>}</div> : <GlassBar className="jr-bar" label="The Journal">{books}<i className="bar-line" aria-hidden="true" />{parts}{acts && <div className="jr-actions">{acts}</div>}</GlassBar>}
    <div className="jr-page">
      {all.length > 0 && <div className="jr-filter" role="group" aria-label="Which trades">
        {book === 'real' && <div className="seg" role="group" aria-label="All trades or setup trades"><button type="button" className={f.setup ? '' : 'on'} aria-pressed={!f.setup} onClick={() => filter({ setup: false })}>All trades <small>{all.length}</small></button><button type="button" className={f.setup ? 'on' : ''} aria-pressed={f.setup} onClick={() => filter({ setup: true })} title="Trades that have a setup: CL1, CL2, CL3 or one of your own">Setup trades <small>{nSetup}</small></button></div>}
        {book !== 'real' && sources.length > 1 && <Sel label={book === 'multi' ? 'Competition' : 'Where it was traded'} value={f.source} on={v => filter({ source: v })}><option value="">{book === 'multi' ? `All competitions (${sources.length})` : 'SIM and Bar Replay'}</option>{sources.map(s => <option key={s} value={s}>{s}</option>)}</Sel>}
        <Sel label="Time" value={f.span === 'all' ? '' : f.span} on={v => filter({ span: (v || 'all') as View['span'], ...(v === 'own' ? { from: f.from ?? dayOf(all.reduce((a, x) => Math.min(a, x.at1), Infinity), zone), to: f.to ?? dayOf(latest, zone) } : {}) })}>{SPANS.map(([k, l]) => <option key={k} value={k === 'all' ? '' : k}>{l}</option>)}<option value="own">From … to …</option></Sel>
        {f.span === 'own' && <span className="jr-own"><input type="date" aria-label="From" value={f.from ?? ''} onChange={e => filter({ from: e.target.value || null })} /> to <input type="date" aria-label="To" value={f.to ?? ''} onChange={e => filter({ to: e.target.value || null })} /></span>}
        {kinds.length > 1 && <Sel label="Kind" value={f.kind} on={v => filter({ kind: v as View['kind'] })}><option value="">Every kind</option>{kinds.map(k => <option key={k.id} value={k.id}>{k.many}</option>)}</Sel>}
        {symbols.length > 1 && <Sel label="Symbol" value={f.symbol} on={v => filter({ symbol: v })}><option value="">Every symbol</option>{symbols.map(s => <option key={s} value={s}>{s}</option>)}</Sel>}
        {sides.length > 0 && <Sel label="Side" value={f.side} on={v => filter({ side: v as View['side'] })}><option value="">Every side</option>{sides.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Sel>}
        {setups.length > 0 && <Sel label="Setup" value={f.name} on={v => filter({ name: v })}><option value="">Every setup</option>{setups.map(s => <option key={s} value={s}>{s}</option>)}{nSetup < all.length && !f.setup && <option value="-">Without a setup</option>}</Sel>}
        {narrowed && <button type="button" className="link-btn" onClick={() => filter({ ...ALL })}>Clear</button>}
        <span className="spacer" /><label className="check small"><input type="checkbox" checked={charges} onChange={e => onCharges(e.target.checked)} /> After charges</label>
        {book === 'real' && <button type="button" className="link-btn" onClick={() => setCap(true)}>{real.setup.capital ? `Capital ${inr(real.setup.capital)}` : 'Set capital'}</button>}</div>}
      {book === 'multi' && (cups.msg || running.length > 0) && <div className="jr-cups" role="status">{cups.msg && <span>{cups.msg}</span>}{running.map(c => <CupLine key={c.id} name={c.name} at={c.at} n={c.trades.length} ask={() => cups.refresh(c.id)} />)}</div>}
      {!ready ? <p className="jr-empty big">{(book === 'real' ? real.msg : book === 'sim' ? sim.msg : cups.msg) || `Opening ${FULL[book]}…`}</p>
        : !all.length && !(book === 'real' && R.open.length) ? <Nothing book={book} signed={signed} add={() => setForm({ t: null })} file={() => setFile(true)} choose={choose} busy={cups.msg} />
        : part === 'trades' ? <div className={'jr-two' + (sel ? ' has' : '')}><TradeList rows={shown} charges={charges} sel={sel?.key ?? null} onSel={k => set({ sel: k })} todo={f.todo} onTodo={on => filter({ todo: on })} counts={{ all: rows.length, todo: rows.filter(x => !x.e?.reviewedAt).length }} onCsv={csv} open={book === 'real' ? R.open : []} onEdit={t => setForm({ t })} sources={book !== 'real' && sources.length > 1 && !f.source} />
          {sel ? <Review key={sel.key} x={sel} charges={charges} edit={p => notes.edit(sel.note, p)} msg={notes.msg} ready={notes.loaded} own={real.setup.setups} onNew={newSetup} onClose={() => set({ sel: null })} onEdit={sel.real ? () => setForm({ t: sel.real! }) : undefined} onReplay={sel.from === 'Bar Replay' && canReplay(sel.key.split(':')[0]) ? () => onReplay(sel.key.split(':')[0], sel.id) : undefined}
            onDrop={book === 'sim' ? { label: 'Take it out of the Journal', run: () => { const [wk, k] = sel.key.split(':'), d = sim.docs['journal/sim/' + wk], s: Pick<Source, 'wk' | 'src' | 'name' | 'market' | 'stops' | 'exp'> = { wk, src: k[0] === 'r' ? 'replay' : 'paper', name: d.name, market: d.market, stops: sel.t && d.picks[k]?.stop ? { [sel.id]: d.picks[k].stop! } : {}, exp: d.exp ?? {} }, t = sel.t!; sim.set(s, [t], false); set({ sel: null }); say('Taken out. The trade itself and its review stay.', { label: 'Undo', run: () => sim.set(s, [t], true) }); } } : undefined} />
            : !phone && shown.length > 0 && <aside className="plate jr-review none"><p className="jr-empty">Choose a trade to see and write its review.</p></aside>}</div>
        : !rows.length ? <p className="jr-empty big">{f.setup && !nSetup ? <>No trade has a setup yet. Open a trade under Trades and choose CL1 · ST, CL2 · ST + Re, CL3 · ST + 2Re or a name of your own.</> : <>No trades fit this choice. <button type="button" className="link-btn" onClick={() => filter({ ...ALL })}>Show all {all.length}</button></>}</p>
        : part === 'overview' ? <Overview rows={rows} charges={charges} onTrade={open} onDay={onDay} capital={book === 'real' && !narrowed ? real.setup.capital : null} setupLine={!f.setup && !f.name} onPart={go} />
        : part === 'calendar' ? <Calendar rows={rows} charges={charges} onTrade={open} onDay={onDay} day={st.day} month={month} onMonth={m => set({ month: m, day: null })} year={st.year} onYear={y => set({ year: y, day: null })} />
        : part === 'time' ? <Time rows={rows} charges={charges} onTrade={open} onDay={onDay} />
        : <Analytics rows={rows} charges={charges} onTrade={open} onDay={onDay} onSymbol={s => filter({ symbol: s })} />}
      {ready && all.length > 0 && <p className="jr-foot">{book === 'real' ? 'Real money, as you wrote it down or your broker\'s file says it.' : book === 'sim' ? 'Practice in simulated markets. It shows how you execute a setup; it does not prove an edge in the real market.' : 'Competitions in simulated markets. They show how you trade against others; they do not prove an edge in the real market.'} {rows.length > 0 && (part === 'overview' || part === 'time' || part === 'analytics') ? 'A group of under 30 trades says little yet. ' : ''}Days and times are those of {zone === 'Asia/Kolkata' ? 'India' : zone.split('/').pop()!.replace('_', ' ')}.</p>}
    </div>
    {phone && <GlassBar className="jr-bar low" label="Pages of the journal">{parts}</GlassBar>}
    {form && <RealForm t={form.t} e={form.t ? notes.all[realNotes + form.t.id] : undefined} setup={real.setup} symbols={[...new Set(['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', ...R.rows.map(x => x.symbol)])]} onSave={saveReal} onDelete={form.t ? () => dropReal(form.t!) : undefined} onNewSetup={newSetup} onClose={() => setForm(null)} />}
    {file && <ImportTrades have={real.trades} setup={real.setup} onDone={imported} onClose={() => setFile(false)} />}
    {pick && <PickTrades sources={pick} sim={sim} notes={notes} charges={charges} onClose={() => setPick(null)} />}
    {cap && <CapitalBox now={real.setup.capital} onSave={v => { real.change({ capital: v }); setCap(false); }} onClose={() => setCap(false)} />}
  </div>);
}

/** A competition that runs somewhere else than on this screen: its trades are those of the last time it was open. */
function CupLine({ name, at, n, ask }: { name: string; at?: number; n: number; ask: () => Promise<string> }) {
  const [msg, setMsg] = useState(''); return <span>{name} runs{at ? `; its ${n === 1 ? '1 trade here is' : `${n} trades here are`} from ${new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}. <button type="button" className="link-btn" disabled={msg === 'Asking…'} onClick={() => { setMsg('Asking…'); ask().then(r => setMsg(r || 'Up to date'), e => setMsg((e as Error).message || 'No answer')); }}>{msg || (at ? 'Get the newest' : 'Get your trades')}</button></span>;
}
function CapitalBox({ now, onSave, onClose }: { now: number | null; onSave: (v: number | null) => void; onClose: () => void }) {
  const [v, setV] = useState(now ? String(now) : ''), box = useRef<HTMLDivElement>(null); useEffect(() => { box.current?.querySelector('input')?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="overlay" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}><div ref={box} className="dialog jr-form jr-cap" role="dialog" aria-modal="true" aria-label="Capital"><form className="jf-body" onSubmit={e => { e.preventDefault(); const n = Number(v.replace(/[,\s₹]/g, '')); onSave(n > 0 ? n : null); }}><h2>Capital at the start</h2><label className="j-field">₹ in your real account before the first trade<input inputMode="decimal" value={v} onChange={e => setV(e.target.value)} placeholder="empty: not shown" /></label><p className="jr-note">The Overview then says what your trades made in % of it.</p><div className="jf-foot"><span className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn primary">Save</button></div></form></div></div>;
}
/** An empty journal says what it is for and how it begins. */
function Nothing({ book, signed, add, file, choose, busy }: { book: BookId; signed: boolean; add: () => void; file: () => void; choose: () => void; busy: string }) {
  return (<section className="jr-nothing">{book === 'real' ? <><h2>Your real trades, in one place</h2><p>Options, futures, shares, forex, crypto and commodities. Bring them from Zerodha's tradebook, or write them down one by one. Give a trade a setup, and it also counts under Setup trades.</p><div><button type="button" className="btn primary" onClick={file}>Bring them from a file</button><button type="button" className="btn" onClick={add}>Write one down</button></div></>
    : book === 'sim' ? <><h2>Only the trades you choose</h2><p>SIM is for trying things; not every trade there says something. Choose the ones you want to learn from. A trade that you mark (CL1, rules ✓) or review comes here by itself.</p><div><button type="button" className="btn primary" onClick={choose}>Choose trades</button></div></>
    : <><h2>Your trades in competitions</h2><p>{!signed ? 'Competitions run on the MAARG website, where you sign in with your own ID.' : busy || 'Every trade you close in a competition comes here by itself, also after the competition is over.'}</p></>}</section>);
}
