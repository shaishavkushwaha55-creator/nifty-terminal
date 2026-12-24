// Quick marks of a closed trade (0.28.0): entry type (CL1, CL2, CL3) and rules followed, right where the trade closed, so testing a
// setup over many trades needs no trip to the Journal. They are the same fields as in the review.
import type { ClosedTrade } from '../core/data/SimSource';
import { ENTRY_CL, type JournalEntryV1 } from '../core/journal';
import type { Journal } from './useJournal';

/** What the side panel and the replay strip need to mark a trade of the account they show. */
export interface MarkBook { journal: Journal; idOf: (t: ClosedTrade) => number; stops: Record<number, number>; onReview: (id: number) => void; /** in SIM and in a Bar Replay: whether a trade is in the Journal (0.54.0); a competition's trades always are */ star?: { has: (id: number) => boolean; toggle: (id: number) => void } }
/** ☆ puts a closed trade into the Journal, ★ takes it out. */
export function Star({ id, book }: { id: number; book: MarkBook }) { if (!book.star) return null; const on = book.star.has(id); return <button type="button" className={'star-btn' + (on ? ' on' : '')} aria-pressed={on} aria-label={on ? 'In the Journal: take it out' : 'Add to the Journal'} title={on ? 'In the Journal (Sim Trades). Click to take it out.' : 'Add to the Journal (Sim Trades)'} onClick={() => book.star!.toggle(id)}>{on ? '★' : '☆'}</button>; }

export const marksText = (e: JournalEntryV1 | undefined) => [e?.entryCl, e?.rulesFollowed == null ? '' : e.rulesFollowed ? 'rules ✓' : 'rules ✗'].filter(Boolean).join(' · ');

export function TradeMarks({ id, book, compact }: { id: number; book: MarkBook; compact?: boolean }) {
  const e = book.journal.entries[id], set = (p: Partial<JournalEntryV1>) => book.journal.edit(id, p);
  return (
    <span className="tm" role="group" aria-label="Mark this trade">
      <span className="seg small" role="group" aria-label="Entry type">{ENTRY_CL.map(([k, l]) =>
        <button key={k} type="button" className={e?.entryCl === k ? 'on' : ''} aria-pressed={e?.entryCl === k} title={l} onClick={() => set({ entryCl: e?.entryCl === k ? '' : k })}>{k}</button>)}</span>
      <span className="seg small" role="group" aria-label="Rules followed">
        <button type="button" className={e?.rulesFollowed === true ? 'on' : ''} aria-pressed={e?.rulesFollowed === true} title="Rules followed" onClick={() => set({ rulesFollowed: e?.rulesFollowed === true ? null : true })}>{compact ? '✓' : 'Rules ✓'}</button>
        <button type="button" className={e?.rulesFollowed === false ? 'on' : ''} aria-pressed={e?.rulesFollowed === false} title="Rules not followed" onClick={() => set({ rulesFollowed: e?.rulesFollowed === false ? null : false })}>✗</button></span>
      <button type="button" className="link-btn" onClick={() => book.onReview(id)} title="The full review in the Journal">Review</button><Star id={id} book={book} />
    </span>
  );
}
