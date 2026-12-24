// The looks of the Journal (0.55.0): six ways to show the same numbers. Each has its own colours, letters, corners and way of drawing the path, and one line of its own at the
// top that says something in its own voice. Nothing is hidden or worked out differently in any of them. Which one is open is saved with the settings.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Row } from '../../core/book';
import { net } from '../../core/book';
import { inOrder, summary, byDay } from '../../core/bookStats';
import { MON, WD, wallOf } from '../../core/time';
import { inr, sgn } from '../format';
import { plus, tone } from './Graphs';

export type LookId = 'glass' | 'pro' | 'hacker' | 'simple' | 'khata' | 'daily';
export interface Look {
  id: LookId; name: string; line: string;
  /** what is asked of Google Fonts, where the terminal's own letters come from too */ font?: string;
  /** how the path is drawn, and what lies under it */ path: 'smooth' | 'straight' | 'step'; fill: 'fade' | 'flat' | 'scan' | 'hatch' | 'dots' | 'none';
  /** corners of the columns */ bar: number;
}
export const LOOKS: Look[] = [
  { id: 'glass', name: 'Liquid Glass', line: 'Light behind glass', path: 'smooth', fill: 'fade', bar: 4 },
  { id: 'pro', name: 'Professional', line: 'A trading desk: dense, every number in reach', font: 'IBM+Plex+Sans+Condensed:wght@400;500;600;700', path: 'straight', fill: 'flat', bar: 0 },
  { id: 'hacker', name: 'Hacker', line: 'An old screen with green light', font: 'IBM+Plex+Mono:wght@400;500;600;700', path: 'step', fill: 'scan', bar: 0 },
  { id: 'simple', name: 'Simple', line: 'White, large, and said in words', path: 'smooth', fill: 'none', bar: 6 },
  { id: 'khata', name: 'Bahi Khata', line: 'The red account book of the bazaar', font: 'Eczar:wght@400..800', path: 'straight', fill: 'hatch', bar: 0 },
  { id: 'daily', name: 'Newspaper', line: 'Your account as the business page', font: 'Newsreader:opsz,wght@6..72,400..800&family=Libre+Franklin:wght@400;600;700', path: 'straight', fill: 'dots', bar: 0 }
];
export const lookOf = (id: string | undefined): Look => LOOKS.find(l => l.id === id) ?? LOOKS[0];
export const LookCtx = createContext<Look>(LOOKS[0]);
export const useLook = () => useContext(LookCtx);

/** Its letters come only when it is looked at. Without the internet the nearest letters of the device are used. */
export function letters(l: Look): void { if (!l.font || typeof document === 'undefined' || document.getElementById('jr-font-' + l.id)) return; const e = document.createElement('link'); e.id = 'jr-font-' + l.id; e.rel = 'stylesheet'; e.href = `https://fonts.googleapis.com/css2?family=${l.font}&display=swap`; document.head.append(e); }

/** The button with the six looks; each picture is drawn in its own colours. */
export function LookMenu({ now, onPick }: { now: LookId; onPick: (id: LookId) => void }) {
  const [pos, setPos] = useState<{ right: number; top: number } | null>(null), btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return; LOOKS.forEach(letters); box.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setPos(null); }, k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setPos(null); btn.current?.focus(); return; } const go = { ArrowRight: 1, ArrowDown: 2, ArrowLeft: -1, ArrowUp: -2 }[e.key]; if (!go) return; const l = [...box.current!.querySelectorAll('button')], i = l.indexOf(document.activeElement as HTMLButtonElement); l[Math.max(0, Math.min(l.length - 1, i + go))]?.focus(); e.preventDefault(); };
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k, true); return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k, true); };
  }, [pos]);
  return (<>
    <button ref={btn} type="button" className="btn look-btn" aria-haspopup="menu" aria-expanded={!!pos} aria-label={`Theme of the Journal: ${lookOf(now).name}`} title="Theme of the Journal" onClick={() => { const r = btn.current!.getBoundingClientRect(); setPos(pos ? null : { right: Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - 408)), top: r.bottom + 8 }); }}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.9 0-1.500-1.200-1.700-1.200-2.900 0-.9.8-1.700 1.900-1.700H17a4 4 0 0 0 4-4C21 6 17 3 12 3zM7.500 11.500h.01M10 7.500h.01M15 7.500h.01" /></svg></button>
    {pos && createPortal(<div ref={box} className="pf-menu look-menu" role="menu" aria-label="Theme of the Journal" style={pos}>{LOOKS.map(l => <button key={l.id} type="button" role="menuitemradio" aria-checked={l.id === now} className={'look-item' + (l.id === now ? ' on' : '')} onClick={() => { onPick(l.id); setPos(null); btn.current?.focus(); }}>
      <span className={'look-pic is-' + l.id} aria-hidden="true"><em>+42,850</em><Pic l={l} /></span><b>{l.name}</b><small>{l.line}</small></button>)}</div>, btn.current?.closest('.jr') ?? document.body)}
  </>);
}
const PTS = [[0, 34], [14, 26], [28, 30], [42, 18], [56, 23], [70, 9], [84, 14], [100, 3]];
function Pic({ l }: { l: Look }) {
  const d = l.path === 'step' ? PTS.map(([x, y], i) => (i ? `H${x}V${y}` : `M${x},${y}`)).join('') : l.path === 'straight' ? 'M' + PTS.map(p => p.join(',')).join('L') : PTS.map(([x, y], i) => (i ? `C${PTS[i - 1][0] + 6},${PTS[i - 1][1]} ${x - 6},${y} ${x},${y}` : `M${x},${y}`)).join('');
  return <svg viewBox="0 0 100 38" preserveAspectRatio="none"><path d={d} /></svg>;
}

// ---------------------------------------------------------------- the line of its own
export interface HeadInfo { /** "Real Trades", "Main" or the like */ name: string; book: string; /** what is chosen, as the flags of a command */ flags: [name: string, value?: string][]; rows: Row[]; charges: boolean; zone: string; /** the page that is open */ part: string }
/** What a look says above the page. The numbers are those of the trades that are shown. */
export function LookHead({ look, i }: { look: Look; i: HeadInfo }) {
  if (look.id === 'pro') return <Tape i={i} />; if (look.id === 'hacker') return <Prompt i={i} />; if (look.id === 'khata') return <Cover i={i} />; if (look.id === 'daily') return <Mast i={i} />; return null;
}
/** The numbers that count, on every page. */
function Tape({ i }: { i: HeadInfo }) {
  const S = summary(i.rows, i.charges, i.zone), last = inOrder(i.rows).slice(-12).map(x => net(x, i.charges)), days = byDay(i.rows, i.charges, i.zone), day = days[days.length - 1]; if (!S.n) return null;
  const T = ({ k, v, c }: { k: string; v: string; c?: string }) => <span><i>{k}</i><b className={c}>{v}</b></span>;
  return (<div className="lk-tape" role="group" aria-label="Key numbers"><T k="Net" v={plus(S.net)} c={tone(S.net)} /><T k="Trades" v={String(S.n)} /><T k="Won" v={S.winRate == null ? '–' : (S.winRate * 100).toFixed(1) + '%'} /><T k="Win to loss" v={S.payoff == null ? '–' : S.payoff.toFixed(2)} /><T k="Profit factor" v={S.pf == null ? '–' : S.pf.toFixed(2)} /><T k="Per trade" v={S.perTrade == null ? '–' : plus(S.perTrade)} c={tone(S.perTrade)} />{S.rSum != null && <T k="R" v={sgn(S.rSum)} c={tone(S.rSum)} />}<T k="Deepest fall" v={inr(S.dd)} c={S.dd < 0 ? 'down' : ''} />{day && <T k="Last day" v={plus(day.net)} c={tone(day.net)} />}
    <span className="lk-run"><i>Last {last.length}</i><b aria-label={`${last.filter(v => v > 0).length} of the last ${last.length} won`}>{last.map((v, k) => <u key={k} className={v > 0 ? 'up' : 'down'} />)}</b></span></div>);
}
/** What is shown, as the command that would ask for it. */
const Prompt = ({ i }: { i: HeadInfo }) => <p className="lk-prompt"><span className="who">trader@maarg</span><span className="sr">, </span><i aria-hidden="true">:~$ </i>journal {i.part} {i.flags.map(([k, v]) => <span key={k}><i>--{k}</i>{v ? ` ${v}` : ''} </span>)}<u aria-hidden="true" /></p>;
/** The first line of an account book: what it is, the wish, and the financial year, which begins in April. */
function Cover({ i }: { i: HeadInfo }) {
  const w = wallOf(i.zone, i.rows.reduce((a, x) => Math.max(a, x.at1), 0) || Date.now()), y = w.mo >= 4 ? w.y : w.y - 1, mine = i.rows.filter(x => { const t = wallOf(i.zone, x.at1); return (t.mo >= 4 ? t.y : t.y - 1) === y; }), v = mine.reduce((a, x) => a + net(x, i.charges), 0);
  return <div className="lk-cover"><b>{i.name}</b><span lang="hi" title="Shubh Labh: may it bring good fortune and gain. Traders write it at the head of an account book.">॥ शुभ लाभ ॥</span><p>Financial year {y} to {String(y + 1).slice(2)}: <b className={tone(v)}>{plus(v)}</b></p></div>;
}
/** The head of a newspaper. */
function Mast({ i }: { i: HeadInfo }) { const w = wallOf(i.zone, Date.now()); return <div className="lk-mast"><h2>The Daily Account</h2><p><span>{WD[w.wd]} {w.d} {MON[w.mo - 1]} {w.y}</span><span>{i.name}</span><span>{i.rows.length} trade{i.rows.length === 1 ? '' : 's'}</span></p></div>; }
/** The account in a sentence. */
export function Told({ S }: { S: ReturnType<typeof summary> }) {
  if (!S.n) return null; const rate = S.winRate == null ? null : Math.round(S.winRate * 100);
  return <p className="lk-told">You {S.net > 0 ? 'made' : S.net < 0 ? 'lost' : 'are even at'} <b className={tone(S.net)}>{inr(Math.abs(S.net))}</b> in {S.n} trade{S.n === 1 ? '' : 's'}.{rate != null && ` You win ${rate} of 100.`}{S.payoff != null && ` A win is ${S.payoff.toFixed(1)} times as large as a loss.`}{S.dd < 0 && ` At its worst the account was ${inr(-S.dd)} below its best.`}</p>;
}
