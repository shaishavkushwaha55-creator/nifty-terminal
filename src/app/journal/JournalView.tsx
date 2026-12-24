// The Journal (0.54.0, made new): three journals under one bar of glass. Real Trades (all, or only the setup trades), Sim Trades (only what was chosen) and Multiplayer
// (every competition). Each has the same five pages; a filter row above them decides which trades all of them speak of.
import './journal.css';
import './looks.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KINDS, NO_FILTER, SPANS, dayOf, isSetup, kindOf, net, realNotes, rowsCsv, setupOf, sift, spanFrom, type BookId, type Filter, type Kind, type RealTrade, type Row, type Span } from '../../core/book';
import type { JournalEntryV1 } from '../../core/journal';
import { MAIN, movedTo, pfOf, portfoliosOf, setupWith, withoutPortfolio, type Portfolio } from '../../core/portfolio';
import { moneyKey } from '../../core/money';
import { shownZone } from '../../core/time';
import type { Store } from '../../core/storage/Store';
import type { Notes } from '../useJournal';
import { Files, type Imported } from './Files';
import { GlassBar, LensTabs } from './Glass';
import { LookCtx, LookHead, LookMenu, letters, lookOf, type LookId } from './looks';
import { Analytics, Calendar, Overview, Time } from './Parts';
import { PickTrades } from './PickTrades';
import { Compare, PortfolioForm, PortfolioMenu, capitalOf, capitalText, type PfSum } from './Portfolios';
import { RealForm } from './RealForm';
import { Review, TradeList, type Bulk } from './Trades';
import { REAL_PAPER } from '../real/useRealMarket';
import { testRows, type TestBook } from '../past/usePastBook';
import { asRead, cupRows, numbered, otherSources, pfIn, realRows, simRows, type CupsBook, type RealBook, type SimBook, type Source } from './useBooks';

export type Part = 'overview' | 'calendar' | 'time' | 'analytics' | 'trades';
type View = Filter & { span: Span | 'own' };
/** Where the Journal stands: kept while the user trades, so he comes back to the same place. */
export interface JState { book: BookId; part: Part; f: Record<BookId, View>; /** the trade that is open */ sel: string | null; month: string | null; year: boolean; day: string | null; /** Real Trades: one portfolio; '' for all */ pf: string }
const ALL: View = { ...NO_FILTER, span: 'all' };
export const JOURNAL_START: JState = { book: 'real', part: 'overview', f: { real: ALL, sim: ALL, multi: ALL, test: ALL }, sel: null, month: null, year: false, day: null, pf: '' };
// The journal and the page that were open last: kept when another market is opened, and when the page is loaded again in this tab.
const KEEP = 'maarg-journal';
export function keptJournal(): JState { try { const k = JSON.parse(sessionStorage.getItem(KEEP) ?? '{}') as Partial<JState>; return { ...JOURNAL_START, ...(k.book && k.book in JOURNAL_START.f ? { book: k.book } : {}), ...(PARTS.some(p => p.id === k.part) ? { part: k.part! } : {}), ...(typeof k.pf === 'string' ? { pf: k.pf } : {}) }; } catch { return JOURNAL_START; } }
/** Straight to one trade, whatever was filtered before. */
export const atTrade = (s: JState, book: BookId, key: string | null): JState => ({ ...s, book, part: 'trades', f: { ...s.f, [book]: ALL }, sel: key, pf: '' });

interface Props {
  st: JState; onSt: (f: (s: JState) => JState) => void; store: Store; notes: Notes; real: RealBook; sim: SimBook; cups: CupsBook; /** the backtests (0.59.0) */ tests: TestBook; onTests: () => void; /** the accounts on the screen */ here: Source[];
  charges: boolean; onCharges: (on: boolean) => void; download: (name: string, text: string, mime: string) => void; say: (text: string, act?: { label: string; run: () => void }) => void;
  /** signed in: there are competitions */ signed: boolean; /** opens the replay a trade was made in, on the chart */ onReplay: (wk: string, id: number) => void; canReplay: (wk: string) => boolean; phone: boolean; /** how it looks (0.55.0) */ look: string | undefined; onLook: (id: LookId) => void;
}
const I = ({ d }: { d: string }) => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const PARTS: { id: Part; name: string; icon: React.ReactNode }[] = [{ id: 'overview', name: 'Overview', icon: <I d="M3 17c4 0 4-9 8-9s4 5 10-3" /> }, { id: 'calendar', name: 'Calendar', icon: <I d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" /> }, { id: 'time', name: 'Time', icon: <I d="M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 7v5l3 2" /> }, { id: 'analytics', name: 'Analytics', icon: <I d="M5 20v-6M12 20V5M19 20v-9" /> }, { id: 'trades', name: 'Trades', icon: <I d="M4 6h16M4 12h16M4 18h10" /> }];
/** One choice of the filter row. It stands outside of the view: a list that is open must not be built anew while the market behind the Journal moves. */
const Sel = ({ label, value, on, children }: { label: string; value: string; on: (v: string) => void; children: React.ReactNode }) => <select aria-label={label} className={value ? 'on' : ''} value={value} onChange={e => on(e.target.value)}>{children}</select>;
const many = (n: number) => `${n} trade${n === 1 ? '' : 's'}`;
const NAMES: Record<BookId, string> = { real: 'Real', sim: 'Sim', multi: 'Multiplayer', test: 'Backtest' }, FULL: Record<BookId, string> = { real: 'Real Trades', sim: 'Sim Trades', multi: 'Multiplayer', test: 'Backtest' };

export function JournalView({ st, onSt, store, notes, real, sim, cups, tests, onTests, here, charges, onCharges, download, say, signed, onReplay, canReplay, phone, look: lookId, onLook }: Props) {
  const look = lookOf(lookId); useEffect(() => letters(look), [look]);
  const zone = shownZone(), { book, part } = st, f = st.f[book], set = useCallback((p: Partial<JState>) => onSt(s => ({ ...s, ...p })), [onSt]), filter = (p: Partial<View>) => onSt(s => ({ ...s, f: { ...s.f, [book]: { ...s.f[book], ...p } }, day: null }));
  const [form, setForm] = useState<{ t: RealTrade | null } | null>(null), [file, setFile] = useState(false), [pick, setPick] = useState<Source[] | null>(null), [pfForm, setPfForm] = useState<{ p: Portfolio | null; move?: Row[] } | null>(null), top = useRef<HTMLDivElement>(null);
  const portfolios = useMemo(() => portfoliosOf(real.setup), [real.setup]), pf = st.pf && portfolios.some(p => p.id === st.pf) ? st.pf : '', mk = moneyKey(), R0 = useMemo(() => realRows(real.trades, notes.all, portfolios), [real.trades, notes.all, portfolios]), sim0 = useMemo(() => simRows(sim.docs, here, notes.all), [sim.docs, here, notes.all]), multi0 = useMemo(() => cupRows(cups.cups, notes.all), [cups.cups, notes.all]), test0 = useMemo(() => numbered(testRows(tests, notes.all)), [tests, notes.all]);
  // rows as they are read; a trade in the very money he reads in keeps its own amounts to the cent, whatever its ₹ were worth that day
  const R = useMemo(() => ({ rows: asRead(R0.rows), open: R0.open }), [R0, mk]), simR = useMemo(() => asRead(sim0), [sim0, mk]), multiR = useMemo(() => asRead(multi0), [multi0, mk]), testR = useMemo(() => asRead(test0), [test0, mk]); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = useMemo(() => (pf ? R.rows.filter(x => x.pf === pf) : R.rows), [R, pf]), all = book === 'real' ? mine : book === 'sim' ? simR : book === 'test' ? testR : multiR, ready = book === 'real' ? real.loaded : book === 'sim' ? sim.loaded : book === 'test' ? tests.loaded : cups.loaded, latest = useMemo(() => all.reduce((a, x) => Math.max(a, x.at1), 0), [all]);
  // "this month" of a simulated market is the month of its latest trade
  const now = book === 'real' ? Date.now() : latest || Date.now(), from = f.span === 'own' ? f.from : spanFrom(f.span, now, zone), rows = useMemo(() => sift(all, { ...f, from, to: f.span === 'own' ? f.to : null, todo: false }, zone), [all, f, from, zone]), shown = useMemo(() => (f.todo ? rows.filter(x => !x.e?.reviewedAt) : rows), [rows, f.todo]);
  const sums = useMemo(() => { const m = new Map<string, PfSum>(); for (const x of R.rows) { const s = m.get(x.pf!) ?? { n: 0, net: 0 }; s.n++; s.net += net(x, charges); m.set(x.pf!, s); } return m; }, [R, charges]), waiting = useMemo(() => (book !== 'real' ? [] : R.open.filter(t => (!pf || pfIn(t, portfolios) === pf))), [R, book, pf, portfolios]), open = useMemo(() => waiting.filter(t => (!f.kind || t.kind === f.kind) && (!f.symbol || t.symbol === f.symbol) && (!f.side || (f.side === 'long' ? t.dir > 0 : f.side === 'short' ? t.dir < 0 : t.opt?.type === f.side))), [waiting, f]);
  const nSetup = useMemo(() => all.filter(isSetup).length, [all]), of = <T extends string>(g: (x: Row) => T | null | undefined) => [...new Set(all.map(g).filter((v): v is T => !!v))].sort(), kinds = useMemo(() => { const n = new Map<Kind, number>(); for (const x of all) n.set(x.kind, (n.get(x.kind) ?? 0) + 1); return KINDS.map(k => ({ ...k, n: n.get(k.id) ?? 0 })).filter(k => k.n || book === 'real'); }, [all, book]), symbols = useMemo(() => of(x => x.symbol), [all]), setups = useMemo(() => of(x => setupOf(x.e)), [all]), sources = useMemo(() => of(x => x.from), [all]), sides = useMemo(() => [...(all.some(x => x.dir > 0) && all.some(x => x.dir < 0) ? [['long', 'Long'], ['short', 'Short']] : []), ...(all.some(x => x.opt === 'CE') && all.some(x => x.opt === 'PE') ? [['CE', 'Calls (CE)'], ['PE', 'Puts (PE)']] : [])], [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const narrowed = f.kind || f.symbol || f.side || f.name || f.source || f.span !== 'all' || f.setup, month = st.month ?? (rows.length ? dayOf(rows.reduce((a, x) => Math.max(a, x.at1), 0), zone) : dayOf(now, zone)).slice(0, 7);
  const sel = st.sel ? all.find(x => x.key === st.sel) ?? null : null, show = (key: string) => set({ part: 'trades', sel: key }), single = book === 'real' ? portfolios.find(p => p.id === pf) ?? (portfolios.length === 1 ? portfolios[0] : null) : null;
  // of all portfolios together only when each of those with trades has a capital
  const capital = useMemo(() => { const l = (single ? [single] : portfolios.filter(p => sums.has(p.id))).map(p => capitalOf(p, real.setup)); return l.length && l.every(v => v != null) ? l.reduce<number>((a, v) => a + v!, 0) : null; }, [single, portfolios, sums, real.setup]);
  useEffect(() => { try { sessionStorage.setItem(KEEP, JSON.stringify({ book, part, pf })); } catch { /* without storage it begins at the start */ } }, [book, part, pf]);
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
    const ids = new Set([...x.put.map(t => t.id), ...x.drop]), before = real.trades.filter(t => ids.has(t.id)), was = new Set(before.map(t => t.id)); real.put(x.put, x.drop); x.files.forEach(real.keepFile); for (const [id, n] of Object.entries(x.notes)) if (!notes.all[realNotes + id]) { notes.edit(realNotes + id, n); if (n.setup) newSetup(n.setup); }
    for (const [a, b] of x.heirs) { const e = notes.all[realNotes + a]; if (e && !notes.all[realNotes + b]) notes.edit(realNotes + b, e); }      // what he wrote goes along when a file completes a trade
    const said = [x.add ? `${many(x.add)} added` : '', x.change ? `${x.change} brought up to date` : '', x.moved ? `${x.moved} moved` : ''].filter(Boolean).join(', '); setFile(false); set({ book: 'real', part: 'overview', pf: pf ? x.pf : '' });
    say(`${said}${portfolios.length > 1 ? ` in ${portfolios.find(p => p.id === x.pf)?.name}` : ''}.`, { label: 'Undo', run: () => { real.put(before, x.put.filter(t => !was.has(t.id)).map(t => t.id)); x.files.forEach(real.dropFile); } });
  };

  // ----- several trades at once -----
  const setupAll = (l: Row[], p: Pick<JournalEntryV1, 'entryCl' | 'setup'>) => { const was = l.map((x): [string, Partial<JournalEntryV1>] => [x.note, { entryCl: x.e?.entryCl ?? '', setup: x.e?.setup }]); notes.editAll(l.map(x => [x.note, p])); say(`${many(l.length)}: ${setupOf(p as JournalEntryV1) || 'no setup'}.`, { label: 'Undo', run: () => notes.editAll(was) }); };
  const moveAll = (l: Row[], to: Pick<Portfolio, 'id' | 'name'>) => { const was = l.map(x => x.real!); real.put(was.map(t => movedTo(t, to.id))); say(`${many(l.length)} moved to ${to.name}.`, { label: 'Undo', run: () => real.put(was) }); };
  const dropAll = (l: Row[]) => { const was = l.map(x => x.real!), wrote = l.flatMap((x): [string, JournalEntryV1][] => { const e = notes.remove(x.note); return e ? [[x.note, e]] : []; }); real.put([], was.map(t => t.id)); set({ sel: null }); say(`${many(l.length)} deleted.`, { label: 'Undo', run: () => { real.put(was); notes.editAll(wrote); } }); };
  const takeOut = (l: Row[]) => {
    const by = new Map<string, { s: Parameters<SimBook['set']>[0]; t: NonNullable<Row['t']>[] }>();
    for (const x of l) { const [wk, k] = x.key.split(':'), d = sim.docs['journal/sim/' + wk], src = k[0] === 'r' ? 'replay' as const : 'paper' as const, g = by.get(wk + src) ?? { s: { wk, src, name: d.name, market: d.market, stops: {}, exp: d.exp ?? {} }, t: [] }; if (d.picks[k]?.stop) g.s.stops[x.id] = d.picks[k].stop!; g.t.push(x.t!); by.set(wk + src, g); }
    for (const g of by.values()) sim.set(g.s, g.t, false); set({ sel: null }); say(l.length === 1 ? 'Taken out. The trade itself and its review stay.' : `${many(l.length)} taken out. The trades themselves and their reviews stay.`, { label: 'Undo', run: () => { for (const g of by.values()) sim.set(g.s, g.t, true); } });
  };
  const bulk: Bulk = { setups: real.setup.setups, onSetup: setupAll, ...(book === 'real' ? { portfolios, onMove: (l, to) => (to === '+' ? setPfForm({ p: null, move: l }) : moveAll(l, portfolios.find(p => p.id === to)!)), drop: { label: 'Delete', ask: n => `Delete ${many(n)} and ${n === 1 ? 'its review' : 'their reviews'}?`, run: dropAll } } : book === 'sim' ? { drop: { label: 'Take out of the Journal', run: takeOut } } : {}) };

  // ----- portfolios -----
  const savePf = (p: Portfolio) => {
    const old = portfolios.some(x => x.id === p.id), move = pfForm?.move; real.change(setupWith(old ? portfolios.map(x => (x.id === p.id ? p : x)) : [...portfolios, p])); setPfForm(null); if (move) moveAll(move, p); else if (!old) { set({ pf: p.id, sel: null }); say(`${p.name} is ready. Add trades to it, or choose some under Trades and move them.`); }
  };
  const dropPf = (p: Portfolio, to: string) => {
    const list = portfolios.filter(x => x.id !== p.id), trades = real.trades.filter(t => withoutPortfolio(t, p.id, to) !== t), files = real.files.filter(f => f.pf === p.id), S = { capital: real.setup.capital, portfolios: real.setup.portfolios };
    if (trades.length) real.put(trades.map(t => withoutPortfolio(t, p.id, to))); for (const f of files) real.keepFile({ ...f, pf: to }); real.change(setupWith(list)); setPfForm(null); set({ pf: '', sel: null }); say(`${p.name} deleted.`, { label: 'Undo', run: () => { real.change(S); if (trades.length) real.put(trades); files.forEach(real.keepFile); } });
  };
  const choose = () => { setPick(here); void otherSources(store, [...new Set(here.filter(s => s.src === 'paper').map(s => s.wk))]).then(more => setPick(p => (p ? [...here, ...more.filter(m => !here.some(h => h.wk === m.wk && h.src === m.src))] : p))).catch(() => undefined); };
  const csv = () => { const inRupees = new Map((book === 'real' ? R0.rows : book === 'sim' ? sim0 : book === 'test' ? test0 : multi0).map(x => [x.key, x])); download(`maarg-${book === 'real' ? (f.setup ? 'setup-trades' : 'real-trades') + (pf && single ? '-' + single.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') : '') : book === 'sim' ? 'sim-trades' : book === 'test' ? 'backtest' : 'multiplayer'}-${new Date().toISOString().slice(0, 10)}.csv`, rowsCsv(shown.map(x => inRupees.get(x.key) ?? x), charges, zone), 'text/csv'); };

  const acts = book === 'real' ? <><button type="button" className="btn" disabled={!real.loaded} onClick={() => setFile(true)} title="Add trades from a CSV file, or remove a file again">Files</button><button type="button" className="btn primary" disabled={!real.loaded} onClick={() => setForm({ t: null })}>Add trade</button></> : book === 'sim' ? <button type="button" className="btn primary" disabled={!sim.loaded} onClick={choose}>Choose trades</button> : null;
  const books = <LensTabs className="books" label="Which journal" value={book} onPick={b => set({ book: b, sel: null, day: null, month: null })} items={(['real', 'sim', 'test', 'multi'] as BookId[]).map(b => ({ id: b, name: phone && b === 'multi' ? 'Multi' : NAMES[b], n: b === 'real' ? R.rows.length : b === 'sim' ? simR.length : b === 'test' ? testR.length : multiR.length }))} />, parts = <LensTabs className="parts" label="Page of the journal" value={part} onPick={go} items={PARTS.map(p => (phone ? p : { id: p.id, name: p.name }))} />;
  const running = book === 'multi' ? cups.cups.filter(c => c.running && !c.here) : [];

  // what is chosen, for the line that some looks have at their top
  const flags: [string, string?][] = [...(book === 'real' && portfolios.length > 1 ? [['portfolio', single ? single.name.toLowerCase().replace(/\s+/g, '-') : 'all'] as [string, string]] : []), ...(f.setup ? [['setups-only'] as [string]] : []), ...(f.kind ? [['kind', f.kind] as [string, string]] : []), ...(f.symbol ? [['symbol', f.symbol] as [string, string]] : []), ...(f.side ? [['side', f.side] as [string, string]] : []), ...(f.name ? [['setup', f.name === '-' ? 'none' : `"${f.name}"`] as [string, string]] : []), ...(f.source ? [['in', `"${f.source}"`] as [string, string]] : []), ...(from ? [['since', from] as [string, string]] : []), ...(f.span === 'own' && f.to ? [['until', f.to] as [string, string]] : []), [charges ? 'after-charges' : 'before-charges']];
  const head = <LookHead look={look} i={{ name: book === 'real' ? (single && portfolios.length > 1 ? single.name : FULL.real) : FULL[book], book, flags, rows, charges, zone, part }} />, theme = <LookMenu now={look.id} onPick={onLook} />, first = look.id === 'khata' || look.id === 'daily';

  // the narrower choices: beside the others when there are only a few (0.59.0)
  const oneRow = book !== 'real' && kinds.length <= 1 && !f.kind, more = <>
    {symbols.length > 1 && <Sel label="Symbol" value={f.symbol} on={v => filter({ symbol: v })}><option value="">Every symbol</option>{symbols.map(s => <option key={s} value={s}>{s}</option>)}</Sel>}
    {sides.length > 0 && <Sel label="Side" value={f.side} on={v => filter({ side: v as View['side'] })}><option value="">Every side</option>{sides.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Sel>}
    {setups.length > 0 && <Sel label="Setup" value={f.name} on={v => filter({ name: v })}><option value="">Every setup</option>{setups.map(s => <option key={s} value={s}>{s}</option>)}{nSetup < all.length && !f.setup && <option value="-">Without a setup</option>}</Sel>}
    {narrowed && <button type="button" className="link-btn" onClick={() => filter({ ...ALL })}>Clear</button>}</>;
  return (<LookCtx.Provider value={look}><div className={'jr' + (phone ? ' phone' : '')} data-book={book} data-look={look.id} ref={top}>
    {look.id === 'glass' && <div className="jr-light" aria-hidden="true"><i /><i /></div>}
    {look.id === 'hacker' && <><div className="jr-scan" aria-hidden="true"><i /></div><svg className="jr-defs" width="0" height="0" aria-hidden="true">{(['u', 'd'] as const).map(k => <pattern key={k} id={'jr-seg-' + k} width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="4.2" fill={k === 'u' ? 'var(--profit)' : 'var(--loss)'} /></pattern>)}</svg></>}
    {first && head}
    {phone ? <div className={'jr-head' + (acts ? '' : ' one')}>{books}<div className="jr-actions">{acts}{theme}</div></div> : <GlassBar className="jr-bar" label="The Journal">{books}<i className="bar-line" aria-hidden="true" />{parts}<div className="jr-actions">{acts}{theme}</div></GlassBar>}
    {!first && head}
    <div className="jr-page">
      {(all.length > 0 || (book === 'real' && R.rows.length + R.open.length > 0)) && <div className="jr-filter" role="group" aria-label="Which trades"><div>
        {book === 'real' && <PortfolioMenu list={portfolios} now={pf} sums={sums} onPick={id => set({ pf: id, sel: null, day: null, month: null })} onEdit={p => setPfForm({ p })} onNew={() => setPfForm({ p: null })} />}
        {book === 'real' && <div className="seg" role="group" aria-label="All trades or setup trades"><button type="button" className={f.setup ? '' : 'on'} aria-pressed={!f.setup} onClick={() => filter({ setup: false })}>All trades <small>{all.length}</small></button><button type="button" className={f.setup ? 'on' : ''} aria-pressed={f.setup} onClick={() => filter({ setup: true })} title="Trades that have a setup: CL1, CL2, CL3 or one of your own">Setup trades <small>{nSetup}</small></button></div>}
        {book !== 'real' && sources.length > 1 && <Sel label={book === 'multi' ? 'Competition' : 'Where it was traded'} value={f.source} on={v => filter({ source: v })}><option value="">{book === 'multi' ? `All competitions (${sources.length})` : book === 'test' ? 'Every market' : sources.includes(REAL_PAPER) ? 'Everywhere' : 'SIM and Bar Replay'}</option>{sources.map(s => <option key={s} value={s}>{s}</option>)}</Sel>}
        <Sel label="Time" value={f.span === 'all' ? '' : f.span} on={v => filter({ span: (v || 'all') as View['span'], ...(v === 'own' ? { from: f.from ?? (all.length ? dayOf(all.reduce((a, x) => Math.min(a, x.at1), Infinity), zone) : null), to: f.to ?? dayOf(latest || Date.now(), zone) } : {}) })}>{SPANS.map(([k, l]) => <option key={k} value={k === 'all' ? '' : k}>{l}</option>)}<option value="own">From … to …</option></Sel>
        {f.span === 'own' && <span className="jr-own"><input type="date" aria-label="From" value={f.from ?? ''} onChange={e => filter({ from: e.target.value || null })} /> to <input type="date" aria-label="To" value={f.to ?? ''} onChange={e => filter({ to: e.target.value || null })} /></span>}
        {oneRow && more}<span className="spacer" /><label className="check small"><input type="checkbox" checked={charges} onChange={e => onCharges(e.target.checked)} /> After charges</label>
        {single && <button type="button" className="link-btn" onClick={() => setPfForm({ p: single })}>{single.capital ? `Capital ${capitalText(single)}` : 'Set capital'}</button>}
        </div>{!oneRow && (kinds.length > 1 || symbols.length > 1 || sides.length > 0 || setups.length > 0 || narrowed) && <div>
        {(kinds.length > 1 || f.kind) && <div className="jr-kinds" role="radiogroup" aria-label="Kind"><button type="button" role="radio" aria-checked={!f.kind} className={'chip-btn' + (f.kind ? '' : ' on')} onClick={() => filter({ kind: '' })}>Every kind</button>{kinds.map(k => <button key={k.id} type="button" role="radio" aria-checked={f.kind === k.id} className={'chip-btn' + (f.kind === k.id ? ' on' : k.n ? '' : ' none')} onClick={() => filter({ kind: f.kind === k.id ? '' : k.id })}>{k.many}{k.n > 0 && <small>{k.n}</small>}</button>)}</div>}
        {more}</div>}</div>}
      {book === 'multi' && (cups.msg || running.length > 0) && <div className="jr-cups" role="status">{cups.msg && <span>{cups.msg}</span>}{running.map(c => <CupLine key={c.id} name={c.name} at={c.at} n={c.trades.length} ask={() => cups.refresh(c.id)} />)}</div>}
      {!ready ? <p className="jr-empty big">{(book === 'real' ? real.msg : book === 'sim' ? sim.msg : book === 'test' ? tests.msg : cups.msg) || `Opening ${FULL[book]}…`}</p>
        : !all.length && !waiting.length ? <Nothing book={book} portfolio={book === 'real' && pf && R.rows.length + R.open.length ? single!.name : ''} signed={signed} add={() => setForm({ t: null })} file={() => setFile(true)} choose={choose} tests={onTests} busy={cups.msg} />
        : f.kind && !all.some(x => x.kind === f.kind) && !open.length ? <section className="jr-nothing small"><h2>No {kindOf(f.kind).many.toLowerCase().replace('cfd', 'CFD')} here yet</h2><p>{f.kind === 'stock' ? 'Shares held for minutes or for years.' : f.kind === 'other' ? 'NAS100, US30, GER40 and other indices with a broker abroad.' : `For example ${kindOf(f.kind).hint}.`} Write a trade down, or bring them from a file: its kind is found by itself.</p><div><button type="button" className="btn primary" onClick={() => setForm({ t: null })}>Add trade</button><button type="button" className="btn" onClick={() => setFile(true)}>From a file</button></div></section>
        : part === 'trades' ? <div className={'jr-two' + (sel ? ' has' : '')}><TradeList rows={shown} charges={charges} sel={sel?.key ?? null} onSel={k => set({ sel: k })} todo={f.todo} onTodo={on => filter({ todo: on })} counts={{ all: rows.length, todo: rows.filter(x => !x.e?.reviewedAt).length }} onCsv={csv} open={open} onEdit={t => setForm({ t })} where={book === 'real' ? (portfolios.length > 1 && !pf ? x => portfolios.find(p => p.id === x.pf)!.name : undefined) : sources.length > 1 && !f.source ? x => x.from : undefined} bulk={bulk} />
          {sel ? <Review key={sel.key} x={sel} charges={charges} edit={p => notes.edit(sel.note, p)} msg={notes.msg} ready={notes.loaded} own={real.setup.setups} onNew={newSetup} onClose={() => set({ sel: null })} onEdit={sel.real ? () => setForm({ t: sel.real! }) : undefined} onReplay={(book === 'test' || (sel.from === 'Bar Replay' && canReplay(sel.key.split(':')[0]))) ? () => onReplay(sel.key.split(':')[0], sel.id) : undefined}
            onDrop={book === 'sim' ? { label: 'Take it out of the Journal', run: () => takeOut([sel]) } : undefined} portfolios={book === 'real' && portfolios.length > 1 ? { list: portfolios, onMove: to => moveAll([sel], portfolios.find(p => p.id === to)!) } : undefined} />
            : !phone && shown.length > 0 && <aside className="plate jr-review none"><p className="jr-empty">Choose a trade to see and write its review.</p></aside>}</div>
        : !rows.length ? <p className="jr-empty big">{f.setup && !nSetup ? <>No trade has a setup yet. Open a trade under Trades and choose CL1 · ST, CL2 · ST + Re, CL3 · ST + 2Re or a name of your own.</> : <>No trades fit this choice. <button type="button" className="link-btn" onClick={() => filter({ ...ALL })}>Show all {all.length}</button></>}</p>
        : part === 'overview' ? <Overview rows={rows} charges={charges} onTrade={show} onDay={onDay} capital={book === 'real' && !narrowed ? capital : null} setupLine={!f.setup && !f.name} onPart={go} compare={book === 'real' && !pf && portfolios.length > 1 ? <Compare rows={rows} list={portfolios} setup={real.setup} charges={charges} onPick={id => set({ pf: id })} /> : undefined} />
        : part === 'calendar' ? <Calendar rows={rows} charges={charges} onTrade={show} onDay={onDay} day={st.day} month={month} onMonth={m => set({ month: m, day: null })} year={st.year} onYear={y => set({ year: y, day: null })} />
        : part === 'time' ? <Time rows={rows} charges={charges} onTrade={show} onDay={onDay} />
        : <Analytics rows={rows} charges={charges} onTrade={show} onDay={onDay} onSymbol={s => filter({ symbol: s })} />}
      {ready && all.length > 0 && <p className="jr-foot">{book === 'real' ? 'Real money, as you wrote it down or your broker\'s file says it.' : book === 'sim' ? all.some(x => x.from === REAL_PAPER) ? 'Practice with paper money. It shows how you execute a setup; simulated markets prove no edge, and a few trades on real prices do not either.' : 'Practice in simulated markets. It shows how you execute a setup; it does not prove an edge in the real market.' : book === 'test' ? 'Practice money on real candles of the past; the option prices are worked out. A rule that did well here may still fail tomorrow: count many trades over many kinds of years.' : 'Competitions in simulated markets. They show how you trade against others; they do not prove an edge in the real market.'} {rows.length > 0 && (part === 'overview' || part === 'time' || part === 'analytics') ? 'A group of under 30 trades says little yet. ' : ''}Days and times are those of {zone === 'Asia/Kolkata' ? 'India' : zone.split('/').pop()!.replace('_', ' ')}.</p>}
    </div>
    {phone && <GlassBar className="jr-bar low" label="Pages of the journal">{parts}</GlassBar>}
    {form && <RealForm t={form.t} e={form.t ? notes.all[realNotes + form.t.id] : undefined} setup={real.setup} symbols={[...new Set(['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', ...R.rows.map(x => x.symbol)])]} portfolios={portfolios} pf={form.t ? pfOf(form.t) : pf || MAIN} kind={f.kind} onSave={saveReal} onDelete={form.t ? () => dropReal(form.t!) : undefined} onNewSetup={newSetup} onClose={() => setForm(null)} />}
    {file && <Files real={real} portfolios={portfolios} pf={pf || MAIN} onDone={imported} onClose={() => setFile(false)} />}
    {pick && <PickTrades sources={pick} sim={sim} notes={notes} charges={charges} onClose={() => setPick(null)} />}
    {pfForm && <PortfolioForm p={pfForm.p} list={portfolios} n={pfForm.p ? real.trades.filter(t => pfIn(t, portfolios) === pfForm.p!.id).length : 0} move={pfForm.move?.length} onSave={savePf} onDelete={pfForm.p && pfForm.p.id !== MAIN ? to => dropPf(pfForm.p!, to) : undefined} onClose={() => setPfForm(null)} />}
  </div></LookCtx.Provider>);
}

/** A competition that runs somewhere else than on this screen: its trades are those of the last time it was open. */
function CupLine({ name, at, n, ask }: { name: string; at?: number; n: number; ask: () => Promise<string> }) {
  const [msg, setMsg] = useState(''); return <span>{name} runs{at ? `; its ${n === 1 ? '1 trade here is' : `${n} trades here are`} from ${new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}. <button type="button" className="link-btn" disabled={msg === 'Asking…'} onClick={() => { setMsg('Asking…'); ask().then(r => setMsg(r || 'Up to date'), e => setMsg((e as Error).message || 'No answer')); }}>{msg || (at ? 'Get the newest' : 'Get your trades')}</button></span>;
}
/** An empty journal says what it is for and how it begins. */
function Nothing({ book, portfolio, signed, add, file, choose, tests, busy }: { tests: () => void; book: BookId; /** this portfolio is empty, others are not */ portfolio: string; signed: boolean; add: () => void; file: () => void; choose: () => void; busy: string }) {
  return (<section className="jr-nothing">{portfolio ? <><h2>No trades in {portfolio} yet</h2><p>Write one down, bring them from a file, or move some here: under Trades press Select, choose them, then Move to.</p><div><button type="button" className="btn primary" onClick={add}>Add trade</button><button type="button" className="btn" onClick={file}>From a file</button></div></>
    : book === 'real' ? <><h2>Your real trades, in one place</h2><p>Options, futures, shares, forex, crypto and commodities. Bring them from Zerodha's tradebook, or write them down one by one. Give a trade a setup, and it also counts under Setup trades.</p><div><button type="button" className="btn primary" onClick={file}>Bring them from a file</button><button type="button" className="btn" onClick={add}>Write one down</button></div></>
    : book === 'sim' ? <><h2>Only the trades you choose</h2><p>SIM is for trying things; not every trade there says something. Choose the ones you want to learn from. A trade that you mark (CL1, rules ✓) or review comes here by itself.</p><div><button type="button" className="btn primary" onClick={choose}>Choose trades</button></div></>
    : book === 'test' ? <><h2>Your backtests</h2><p>Every trade that you make in a replay of real candles comes here by itself, from all your backtests on NIFTY 50 and NAS100. Give each its setup, and you see which one held over the years.</p><div><button type="button" className="btn primary" onClick={tests}>Open BACKTEST</button></div></>
    : <><h2>Your trades in competitions</h2><p>{!signed ? 'Competitions run on the MAARG website, where you sign in with your own ID.' : busy || 'Every trade you close in a competition comes here by itself, also after the competition is over.'}</p></>}</section>);
}
