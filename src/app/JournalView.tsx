// Journal workspace (R4): every closed paper trade, the user's review of it, and the numbers across trades.
// 0.28.0: two books, the paper (or Multiplayer) account and Bar Replay, with the same review, numbers and breakdown. 0.45.0: and every finished competition.
import { FeeTable } from './Charges';
import { useMemo, useState } from 'react';
import type { ClosedTrade } from '../core/data/SimSource';
import {
  AFTER_FIELDS, ANALYSIS_FIELDS, ENTRY_CL, FEW_TRADES, JOURNAL_ENTRY, LOSS_CATEGORIES, PSYCHOLOGY, byMistake, byRules, bySetup, journalCsv, journalStats,
  netOf, niftyPts, rMultiple, rPts, verdict, withStops, type GroupRow, type JournalEntryV1
} from '../core/journal';
import type { Journal } from './useJournal';
import { f2, inr, sgn, usd } from './format';
import { HOME_ZONE, shownStamp } from '../core/time';

export type BookId = 'paper' | 'replay' | 'past';
/** One book: its trades (newest first), the reviews, and the stops planned at each fill (NIFTY points). */
export interface Book { trades: ClosedTrade[]; journal: Journal; stops: Record<number, number>; /** the number shown for a trade */ no: (t: ClosedTrade) => number }
/** The finished competitions this player was in, and the one that is open: its market, its dates, its book (null: not here yet, msg says why). */
export interface PastChoice { list: { id: string; label: string }[]; id: string | null; msg: string; name: string; when: string; market: string; fx: boolean; zone: string; book: Book | null }
const NO_BOOK: Book = { trades: [], journal: { entries: {}, loaded: false, msg: '', edit() { /* */ }, applyRemote: () => false }, stops: {}, no: t => t.id };
interface Props {
  books: Record<'paper' | 'replay', Book>; book: BookId; onBook: (b: BookId) => void; past?: PastChoice; onPast?: (id: string | null) => void;
  sel: number | null; onSel: (id: number | null) => void;
  chargesInPnl: boolean; onCharges: (on: boolean) => void; download: (name: string, text: string, mime: string) => void;
  /** Multiplayer (0.25.0): the badge says MULTI; each competition has its own journal. */
  multi?: boolean;
  /** The market's name; fx: priced in $, so the result in $ stands beside the ₹ (0.43.0). */
  name?: string; fx?: boolean; /** the zone of its stamps */ zone?: string;
  /** Opens the replay a trade was made in, on the chart. */
  onOpenReplay: (t: ClosedTrade) => void;
}
const pnlClass = (v: number | null) => (v == null ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '');
const pct = (v: number | null) => (v == null ? '–' : Math.round(v * 100) + '%');
const lotsWord = (n: number) => `${n} lot${n === 1 ? '' : 's'}`;

export function JournalView({ books, book, onBook, past, onPast, sel: selId, onSel, chargesInPnl, onCharges, download, multi, name: liveName = 'NIFTY', fx: liveFx = false, zone: liveZone = HOME_ZONE, onOpenReplay }: Props) {
  const P = book === 'past' && past?.id ? past : null, name = P ? P.market : liveName, fx = P ? P.fx : liveFx, zone = P ? P.zone : liveZone, replay = book === 'replay';
  const { trades, journal, stops, no } = P ? P.book ?? NO_BOOK : books[replay ? 'replay' : 'paper'], { loaded } = journal;
  const entries = useMemo(() => withStops(journal.entries, stops), [journal.entries, stops]);      // for the numbers; a review keeps only what was typed
  const [filter, setFilter] = useState<'all' | 'todo'>('all');
  const [brk, setBrk] = useState<'setup' | 'rules' | 'mistakes'>('setup');
  const sel = selId != null && trades.some(t => t.id === selId) ? selId : trades[0]?.id ?? null;
  const stats = useMemo(() => journalStats(trades, entries, chargesInPnl), [trades, trades.length, entries, chargesInPnl]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = filter === 'todo' ? trades.filter(t => !entries[t.id]?.reviewedAt) : trades;
  const t = trades.find(x => x.id === sel) ?? null;
  const csv = () => download(`maarg-${P ? (P.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'competition') + '-' : ''}${fx ? name.toLowerCase() + '-' : ''}${P ? '' : replay ? 'replay-' : multi ? 'multiplayer-' : 'paper-'}journal-${new Date().toISOString().slice(0, 10)}.csv`, journalCsv(trades, entries, chargesInPnl, no, name), 'text/csv'), fees = fx ? 'commission' : 'charges';
  const head = (
    <div className="head j-head"><h2>Journal</h2>
      <div className="seg" role="group" aria-label="Which trades">
        <button className={!replay && !P ? 'on' : ''} aria-pressed={!replay && !P} onClick={() => onBook('paper')}>{multi ? 'Multiplayer' : 'Paper'} ({books.paper.trades.length})</button>
        <button className={replay ? 'on' : ''} aria-pressed={replay} onClick={() => onBook('replay')}>Replay ({books.replay.trades.length})</button>
      </div>
      {past && past.list.length > 0 && <select className={'j-past' + (P ? ' on' : '')} aria-label="Finished competitions" value={P ? past.id! : ''} onChange={e => onPast?.(e.target.value || null)}>
        <option value="">Finished competitions ({past.list.length})</option>{past.list.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>}
      <span className={'pill sim' + (P ? ' multi' : replay ? ' rp' : multi ? ' multi' : '')}>{P ? 'OVER' : replay ? 'REPLAY' : multi ? 'MULTI' : 'SIM'}</span></div>);

  if (!trades.length) return (
    <div className="journal empty"><section className="card" aria-label="Journal numbers">{head}
      <p className="note">{P ? (P.book ? `You closed no trades in ${P.name}.` : P.msg || 'Loading its trades…') : replay
        ? 'No closed replay trades yet. Start a Bar Replay (Replay button above the chart, or right-click a candle), trade it like the live market, and every closed trade appears here: win rate, R, and the breakdown by CL1, CL2 and CL3.'
        : 'No closed paper trades yet. Place a trade in the side panel (Trade), close it, and it appears here with its result. You can then review it step by step.'}</p></section></div>
  );

  return (
    <div className="journal">
      <div className="j-main">
        <section className="card j-stats" aria-label="Journal numbers">
          {head}
          <div className="tiles">
            <Tile label="Trades" value={String(stats.trades)} sub={`${stats.reviewed} reviewed`} />
            <Tile label="Win rate" value={pct(stats.winRate)} sub={`${stats.wins} won · ${stats.losses} lost`} />
            <Tile label={`Net P&L (${chargesInPnl ? 'after' : 'before'} ${fees})`} value={inr(stats.net)} cls={pnlClass(stats.net)} sub={`${fx ? 'Commission' : 'Charges'} ${inr(stats.charges)}`} />
            <Tile label="Average win / loss" value={`${stats.avgWin == null ? '–' : inr(stats.avgWin)} / ${stats.avgLoss == null ? '–' : inr(stats.avgLoss)}`} />
            <Tile label="Profit factor" value={stats.profitFactor == null ? '–' : stats.profitFactor.toFixed(2)} sub={`Per trade ${stats.expectancy == null ? '–' : inr(stats.expectancy)}`} />
            <Tile label="Longest losing streak" value={String(stats.maxLossStreak)} cls={stats.maxLossStreak > 3 ? 'down' : ''}
              sub={stats.maxLossStreak > 3 ? 'More than 3 in a row: breaks your rule' : `Now ${stats.currentLossStreak} · your limit is 3`} />
            <Tile label={`R (${name} points)`} value={stats.totalR == null ? '–' : sgn(stats.totalR) + 'R'} cls={pnlClass(stats.totalR)}
              sub={stats.rTrades ? `${stats.rTrades} trade${stats.rTrades === 1 ? '' : 's'} with a planned SL · avg ${sgn(stats.avgR!)}R` : replay ? `Trade a patch, or add a ${name} stop, to see R` : 'Add a planned SL to see R'} />
          </div>
          <Breakdown view={brk} onView={setBrk} rows={brk === 'setup' ? bySetup(trades, entries, chargesInPnl) : brk === 'rules' ? byRules(trades, entries, chargesInPnl) : byMistake(trades, entries, chargesInPnl)} />
          <p className="note">{P ? `${P.name}, ${P.when}: a finished competition in a simulated market. You can still write and change your reviews.` : replay ? 'Bar Replay of the simulated market: every replay together.' : multi ? 'Multiplayer: a simulated market shared by the players.' : 'Simulated market.'} These numbers are practice results: they show how you execute each setup, they do not prove an edge in the real market. Small samples can mislead.</p>
        </section>

        <section className="card j-list" aria-label="Closed trades">
          <div className="head">
            <div className="seg" role="group" aria-label="Show">
              <button className={filter === 'all' ? 'on' : ''} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All ({trades.length})</button>
              <button className={filter === 'todo' ? 'on' : ''} aria-pressed={filter === 'todo'} onClick={() => setFilter('todo')}>To review ({trades.length - stats.reviewed})</button>
            </div>
            <div className="row-gap tight">
              <label className="check small"><input type="checkbox" checked={chargesInPnl} onChange={e => onCharges(e.target.checked)} /> After {fees}</label>
              <button className="btn small" onClick={csv}>Download CSV</button>
            </div>
          </div>
          <div className="table-box">
            <table className="j-table">
              <thead><tr><th scope="col">#</th><th scope="col">Closed</th><th scope="col">Instrument</th><th scope="col">Side</th><th scope="col">Pts</th><th scope="col">Net ₹</th><th scope="col">{fx ? 'Net $' : 'NIFTY pts'}</th><th scope="col">R</th><th scope="col">Verdict</th><th scope="col"><span className="sr">Reviewed</span>✓</th></tr></thead>
              <tbody>
                {shown.map(x => {
                  const e = entries[x.id], n = netOf(x, chargesInPnl), np = niftyPts(x), r = rMultiple(x, e);
                  return (
                    <tr key={x.id} className={x.id === sel ? 'sel' : ''} onClick={() => onSel(x.id)} tabIndex={0} onKeyDown={ev => { if (ev.key === 'Enter') onSel(x.id); }} aria-selected={x.id === sel}>
                      <td className="mono muted">{no(x)}</td><td className="mono">{shownStamp(x.closedAt, zone, null, x.at1)}</td><td>{x.name.replace('NIFTY ', '')}</td>
                      <td>{x.dir > 0 ? 'Long' : 'Short'} {x.lots}</td>
                      <td className={'mono ' + pnlClass(x.pts)}>{sgn(x.pts)}</td>
                      <td className={'mono ' + pnlClass(n)}>{inr(n)}</td>
                      {fx ? <td className={'mono ' + pnlClass(n)}>{x.usd == null ? '–' : usd(n / (x.rate || 1), true)}</td> : <td className={'mono ' + pnlClass(np)}>{np == null ? '–' : sgn(np)}</td>}
                      <td className={'mono ' + pnlClass(r)}>{r == null ? '–' : sgn(r) + 'R'}</td>
                      <td className="small-text">{e?.entryCl ? <b>{e.entryCl}{' '}</b> : null}{verdict(n, e?.rulesFollowed ?? null) || (e?.category ?? '')}</td>
                      <td>{e?.reviewedAt ? '✓' : ''}</td>
                    </tr>);
                })}
              </tbody>
            </table>
          </div>
          {!loaded && <p className="note">Loading your reviews…</p>}
        </section>
      </div>

      {t ? <Review key={t.id} t={t} no={no(t)} e={journal.entries[t.id]} stop={stops[t.id]} chargesInPnl={chargesInPnl} edit={p => journal.edit(t.id, p)} saveMsg={journal.msg} name={name} fx={fx} zone={zone}
        onOpenReplay={replay ? () => onOpenReplay(t) : undefined} /> :
        <aside className="card j-detail"><p className="note">Choose a trade to review it.</p></aside>}
    </div>
  );
}

/** The journal's breakdown (0.25.0): the same numbers by entry type, by rules followed, or by mistake. */
function Breakdown({ view, onView, rows }: { view: 'setup' | 'rules' | 'mistakes'; onView: (v: 'setup' | 'rules' | 'mistakes') => void; rows: GroupRow[] }) {
  const mist = view === 'mistakes';
  return (
    <div className="j-break">
      <div className="j-break-head"><h3>Breakdown</h3>
        <div className="seg" role="group" aria-label="Breakdown by">
          {([['setup', 'Entry type'], ['rules', 'Rules followed'], ['mistakes', 'Mistakes']] as const).map(([k, l]) =>
            <button key={k} className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => onView(k)}>{l}</button>)}
        </div>
      </div>
      {mist && !rows.length ? <p className="muted small">No mistakes marked yet. In a trade's review: Loss category and Psychology.</p> : (
        <div className="table-box"><table className="j-btable" aria-label={`Breakdown by ${view === 'setup' ? 'entry type' : view === 'rules' ? 'rules followed' : 'mistake'}`}>
          <thead><tr>
            <th>{view === 'setup' ? 'Entry' : view === 'rules' ? 'Rules' : 'Mistake'}</th><th className="num">Trades</th>
            {mist && <th className="num">Lost ₹</th>}
            <th className="num">Win rate</th><th className="num">Net ₹</th><th className="num">Per trade</th>
            {!mist && <th className="num">Profit factor</th>}<th className="num">Avg R</th>
          </tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.key} className={r.trades ? '' : 'muted'}>
              <td>{r.label}{r.trades > 0 && r.trades < FEW_TRADES && <span className="j-few" title={`Fewer than ${FEW_TRADES} trades: too few to judge`}> · few trades</span>}</td>
              <td className="num">{r.trades}</td>
              {mist && <td className={'num ' + pnlClass(r.lost)}>{inr(r.lost)}</td>}
              <td className="num">{pct(r.winRate)}{r.range && <small className="j-range" title="95% range for this many trades"> {Math.round(r.range[0] * 100)}–{Math.round(r.range[1] * 100)}%</small>}</td>
              <td className={'num ' + pnlClass(r.trades ? r.net : null)}>{r.trades ? inr(r.net) : '–'}</td>
              <td className={'num ' + pnlClass(r.perTrade)}>{r.perTrade == null ? '–' : inr(r.perTrade)}</td>
              {!mist && <td className="num">{r.profitFactor == null ? '–' : r.profitFactor.toFixed(2)}</td>}
              <td className={'num ' + pnlClass(r.avgR)} title={r.rTrades ? `${r.rTrades} trade${r.rTrades === 1 ? '' : 's'} with a planned SL` : 'Add a planned SL in the review to see R'}>{r.avgR == null ? '–' : sgn(r.avgR) + 'R'}</td>
            </tr>))}
          </tbody>
        </table></div>)}
      <p className="muted small">{mist ? 'Lost ₹: the losing trades with this mark. One trade can carry several marks. Valid Loss is not a mistake and is left out.' : 'Win rate range: where the true win rate lies (95%) for this many trades.'}</p>
    </div>
  );
}

function Tile({ label, value, sub, cls }: { label: string; value: string; sub?: string; cls?: string }) {
  return <div className="tile"><span className="muted">{label}</span><b className={'mono ' + (cls ?? '')}>{value}</b>{sub && <small className={cls === 'down' ? 'down' : 'muted'}>{sub}</small>}</div>;
}

/** stop: the stop on the chart planned when the trade was opened (points), used while no planned SL is typed. */
function Review({ t, no, e, stop, chargesInPnl, edit, saveMsg, name, fx, zone, onOpenReplay }: { name: string; fx: boolean; zone: string; t: ClosedTrade; no: number; e: JournalEntryV1 | undefined; stop?: number; chargesInPnl: boolean; edit: (p: Partial<JournalEntryV1>) => void; saveMsg: string; onOpenReplay?: () => void }) {
  const v = e ?? JOURNAL_ENTRY.defaults(), slPts = v.plannedSlPts ?? stop ?? null;
  const n = netOf(t, chargesInPnl), np = niftyPts(t), r = rMultiple(t, { ...v, plannedSlPts: slPts });
  const [sl, setSl] = useState(v.plannedSlPts == null ? '' : String(v.plannedSlPts));
  const vd = verdict(n, v.rulesFollowed);
  return (
    <aside className="card j-detail" aria-label={`Review of trade ${no}`}>
      <div className="head"><h2>Trade {no}: {t.name.replace('NIFTY ', '')}</h2><span className={'mono ' + pnlClass(n)}>{inr(n)}</span></div>
      <dl className="kv j-facts">
        <dt>Side</dt><dd>{t.dir > 0 ? 'Long' : 'Short'} {lotsWord(t.lots)}{fx ? '' : ` (${t.qty} qty)`}</dd>
        <dt>Opened → closed (sim)</dt><dd className="mono">{shownStamp(t.openedAt, zone, null, t.at0)} → {shownStamp(t.closedAt, zone, null, t.at1)}</dd>
        <dt>{t.inst?.type === 'FUT' ? 'Price' : 'Premium'}</dt><dd className="mono">{f2(t.entry)} → {f2(t.exit)} ({sgn(t.pts)} pts)</dd>
        {fx && t.usd != null && <><dt>Result in $</dt><dd className="mono">{usd(t.usd, true)} · $1 = ₹{t.rate}</dd></>}
        <dt>Gross · {fx ? 'commission' : 'charges'}</dt><dd className="mono">{inr(t.gross)} · {t.charges == null ? 'not counted (futures)' : inr(t.charges)}</dd>
        {t.fees && !fx && <dd className="j-fees"><FeeTable cols={[{ head: 'Entry and exit', fees: t.fees }]} /></dd>}
        {!fx && <><dt>NIFTY</dt><dd className="mono">{t.spotIn == null ? 'not recorded (older trade)' : `${f2(t.spotIn)} → ${f2(t.spotOut!)} (${sgn(np!)} pts in the trade's direction)`}</dd></>}
        <dt>Exit</dt><dd>{t.exitWhy || '–'}</dd>
      </dl>
      {onOpenReplay && <button className="btn small" onClick={onOpenReplay} title="The chart, the drawings and the patches of that replay, where it was left">Open this replay on the chart</button>}

      <h3>Plan and context</h3>
      {ANALYSIS_FIELDS.map(([k, label]) => (
        <label key={k} className="j-field">{label}<textarea rows={2} value={v[k]} onChange={ev => edit({ [k]: ev.target.value } as Partial<JournalEntryV1>)} /></label>
      ))}
      <div className="t-grid">
        <label className="j-field">Entry<select value={v.entryCl} onChange={ev => edit({ entryCl: ev.target.value as JournalEntryV1['entryCl'] })}>
          <option value="">–</option>{ENTRY_CL.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="j-field">Planned SL ({name} points)<input inputMode="decimal" value={sl} placeholder={stop != null ? `${stop} (planned at entry)` : ''}
          onChange={ev => { const s = ev.target.value.replace(/[^0-9.]/g, ''); setSl(s); const x = Number(s); edit({ plannedSlPts: s && x > 0 ? x : null }); }} /></label>
      </div>
      <p className="note tight">{r == null ? (np == null ? `R needs the ${name} levels, which older trades do not have.` : 'Add the planned SL to see the result in R.') : <>Result: <b className={pnlClass(r)}>{sgn(r)}R</b> ({sgn(rPts(t)!)} {name} pts ÷ {slPts} SL{v.plannedSlPts == null ? ', the stop planned at entry' : ''})</>}</p>

      <h3>After the trade</h3>
      {AFTER_FIELDS.map(([k, label]) => (
        <label key={k} className="j-field">{label}<textarea rows={2} value={v[k]} onChange={ev => edit({ [k]: ev.target.value } as Partial<JournalEntryV1>)} /></label>
      ))}
      <div className="j-field">Rules followed?
        <div className="seg" role="group" aria-label="Rules followed">
          <button className={v.rulesFollowed === true ? 'on' : ''} aria-pressed={v.rulesFollowed === true} onClick={() => edit({ rulesFollowed: true })}>Yes</button>
          <button className={v.rulesFollowed === false ? 'on' : ''} aria-pressed={v.rulesFollowed === false} onClick={() => edit({ rulesFollowed: false })}>No</button>
          <button className={v.rulesFollowed === null ? 'on' : ''} aria-pressed={v.rulesFollowed === null} onClick={() => edit({ rulesFollowed: null })}>Not set</button>
        </div>
      </div>
      {vd && <p className={'note tight verdict ' + (v.rulesFollowed ? 'ok-note' : 'err')}>{vd}</p>}
      <label className="j-field">Loss category{n > 0 ? ' (for losing trades)' : ''}<select value={v.category} onChange={ev => edit({ category: ev.target.value as JournalEntryV1['category'] })}>
        <option value="">–</option>{LOSS_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
      <div className="j-field">Psychology (what you actually did)
        <div className="chips">{PSYCHOLOGY.map(p => {
          const on = v.psychology.includes(p);
          return <button key={p} className={'chip-btn' + (on ? ' on' : '')} aria-pressed={on} onClick={() => edit({ psychology: on ? v.psychology.filter(x => x !== p) : [...v.psychology, p] })}>{p}</button>;
        })}</div>
      </div>
      <label className="j-field">Notes<textarea rows={3} value={v.notes} onChange={ev => edit({ notes: ev.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={!!v.reviewedAt} onChange={ev => edit({ reviewedAt: ev.target.checked ? new Date().toISOString() : null })} /> Reviewed</label>
      <p className="note tight" role="status">{saveMsg}</p>
    </aside>
  );
}
