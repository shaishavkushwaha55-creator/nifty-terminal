// Portfolios of Real Trades (0.55.0): the menu that says which of them the Journal speaks of, the window for one of them, and their comparison on the Overview.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MONEY, type BookSetup, type Row } from '../../core/book';
import { curve, summary } from '../../core/bookStats';
import { MAIN, MOST_PORTFOLIOS, freeName, type Portfolio } from '../../core/portfolio';
import { shownZone } from '../../core/time';
import { useDialog } from '../inputs';
import { shownMoney } from '../../core/money';
import { inr, sgn } from '../format';
import { plus, tone } from './Graphs';
import { Plate } from './Glass';

const trades = (n: number) => `${n} trade${n === 1 ? '' : 's'}`;
/** The capital of a portfolio in ₹. */
export const capitalOf = (p: Portfolio, S: BookSetup): number | null => { if (!p.capital) return null; const M = shownMoney(); return p.capital * (!p.cur || p.cur === '₹' ? 1 : p.cur === M.c.sign ? M.rate : S.rates[p.cur] ?? 0) || null; };
/** "₹3,00,000", "$5,000" as it was typed. */
export const capitalText = (p: Portfolio) => (!p.capital ? '' : p.cur && p.cur !== '₹' ? p.cur + p.capital.toLocaleString('en-US') : inr(p.capital));

export interface PfSum { n: number; net: number }
export function PortfolioMenu({ list, now, sums, onPick, onEdit, onNew }: { list: Portfolio[]; /** '': all of them */ now: string; sums: Map<string, PfSum>; onPick: (id: string) => void; onEdit: (p: Portfolio) => void; onNew: () => void }) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null), btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null), all = [...sums.values()].reduce((a, s) => ({ n: a.n + s.n, net: a.net + s.net }), { n: 0, net: 0 });
  useEffect(() => {
    if (!pos) return; box.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
    const h = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setPos(null); }, k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setPos(null); btn.current?.focus(); } if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const l = [...box.current!.querySelectorAll('button')], i = l.indexOf(document.activeElement as HTMLButtonElement); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length]?.focus(); e.preventDefault(); } };
    window.addEventListener('pointerdown', h); window.addEventListener('keydown', k, true); return () => { window.removeEventListener('pointerdown', h); window.removeEventListener('keydown', k, true); };
  }, [pos]);
  const close = () => { setPos(null); btn.current?.focus(); }, name = list.length === 1 ? list[0].name : list.find(p => p.id === now)?.name ?? 'All portfolios';
  const item = (id: string, label: string, s: PfSum | undefined, cap: string, p?: Portfolio) => <div key={id || 'all'} className="pf-row"><button type="button" role="menuitemradio" aria-checked={id === now} className={'pf-item' + (id === now ? ' on' : '')} onClick={() => { close(); onPick(id); }}><b>{label}</b><span className={'num ' + tone(s?.net)}>{s?.n ? plus(s.net) : ''}</span><small>{s?.n ? trades(s.n) : 'no trades yet'}{cap ? `, capital ${cap}` : ''}</small></button>{p && <button type="button" role="menuitem" className="icon-btn pf-edit" onClick={() => { close(); onEdit(p); }} aria-label={`Name and capital of ${p.name}`} title="Name and capital"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" /></svg></button>}</div>;
  return (<>
    <button ref={btn} type="button" className="pf-btn" aria-haspopup="menu" aria-expanded={!!pos} aria-label={`Portfolio: ${name}`} onClick={() => { const r = btn.current!.getBoundingClientRect(); setPos(pos ? null : { left: Math.max(8, Math.min(r.left, window.innerWidth - 348)), top: r.bottom + 6 }); }}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h18v11H3zM8 8V5h8v3M3 13h18" /></svg><span>{name}</span><i aria-hidden="true">▾</i></button>
    {pos && createPortal(<div ref={box} className="pf-menu" role="menu" aria-label="Portfolios" style={pos}>
      {list.length > 1 && item('', 'All portfolios', all, '')}
      {list.map(p => item(list.length === 1 ? now : p.id, p.name, sums.get(p.id), capitalText(p), p))}
      {list.length < MOST_PORTFOLIOS && <button type="button" role="menuitem" className="pf-new" onClick={() => { close(); onNew(); }}>+ New portfolio</button>}</div>, btn.current?.closest('.jr') ?? document.body)}
  </>);
}

/** One portfolio: its name and its capital. move: trades that wait to go into a new one. */
export function PortfolioForm({ p, list, n, move = 0, onSave, onDelete, onClose }: { p: Portfolio | null; list: Portfolio[]; /** trades that stand in it */ n: number; move?: number; onSave: (p: Portfolio) => void; onDelete?: (to: string) => void; onClose: () => void }) {
  const dlg = useDialog(onClose), [name, setName] = useState(p?.name ?? ''), [cap, setCap] = useState(p?.capital ? String(p.capital) : ''), [cur, setCur] = useState(p?.cur ?? '₹'), [ask, setAsk] = useState(false), others = list.filter(x => x.id !== p?.id), [to, setTo] = useState(others[0]?.id ?? MAIN);
  useEffect(() => { dlg.current?.querySelector('input')?.focus(); }, [dlg]); const v = Number(cap.replace(/[,\s₹$€£¥]/g, '')), ok = cap.trim() === '' || (Number.isFinite(v) && v >= 0);
  return (<div className="overlay" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}><div ref={dlg} tabIndex={-1} className="dialog jr-form jr-cap" role="dialog" aria-modal="true" aria-label={p ? `Portfolio ${p.name}` : 'New portfolio'}>
    <form className="jf-body" onSubmit={e => { e.preventDefault(); if (!ok) return; onSave({ id: p?.id ?? 'p' + Date.now().toString(36), name: freeName(name, list, p?.id), capital: v > 0 ? v : null, ...(cur !== '₹' ? { cur } : {}) }); }}>
      <h2>{p ? 'Portfolio' : 'New portfolio'}</h2>{!p && <p className="jr-note top">{move ? `${trades(move)} ${move === 1 ? 'goes' : 'go'} into it.` : 'For an account or a way of trading that you want to judge on its own: Zerodha options, long-term shares, forex.'}</p>}
      <label className="j-field">Name<input value={name} maxLength={30} onChange={e => setName(e.target.value)} placeholder={p ? '' : 'For example Swing'} autoComplete="off" /></label>
      <div className="pf-cap"><label className="j-field">Capital at the start<input inputMode="decimal" value={cap} onChange={e => setCap(e.target.value)} placeholder="empty: not shown" aria-invalid={!ok || undefined} /></label><label className="j-field">In<select value={cur} onChange={e => setCur(e.target.value)}>{MONEY.map(m => <option key={m} value={m}>{m}</option>)}</select></label></div>
      <p className="jr-note top">With it, the Overview also says what your trades made in % of it.</p>
      {ask && <div className="jr-sure" role="alert"><p>Delete {p!.name}? {n ? <>{n === 1 ? 'Its trade goes' : `Its ${n} trades go`} to <select aria-label="Where its trades go" value={to} onChange={e => setTo(e.target.value)}>{others.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></> : 'It has no trades.'}</p><div><button type="button" className="btn small danger" onClick={() => onDelete!(to)}>Delete the portfolio</button><button type="button" className="btn small" onClick={() => setAsk(false)}>Keep it</button></div></div>}
      <div className="jf-foot">{onDelete && !ask && <button type="button" className="btn small danger" onClick={() => setAsk(true)}>Delete</button>}<span className="spacer" /><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn primary" disabled={!ok || (!p && !name.trim())}>{p ? 'Save' : move ? 'Create and move' : 'Create'}</button></div></form></div></div>);
}

/** A small path of one portfolio, trade by trade. */
function Spark({ sums }: { sums: number[] }) {
  const W = 132, H = 30, lo = Math.min(0, ...sums), hi = Math.max(0, ...sums), y = (v: number) => 2 + (hi - v) / Math.max(1, hi - lo) * (H - 4), n = Math.max(1, sums.length), d = `M0,${y(0).toFixed(1)}` + sums.map((s, i) => `L${((i + 1) / n * W).toFixed(1)},${y(s).toFixed(1)}`).join('');
  return <svg className="pf-spark" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true"><path className="jg-zero" d={`M0,${y(0).toFixed(1)}H${W}`} /><path className="jg-line" d={d} /></svg>;
}
/** The portfolios next to each other: result, and what it is worth against the capital and the fall it took. */
export function Compare({ rows, list, setup, charges, onPick }: { rows: Row[]; list: Portfolio[]; setup: BookSetup; charges: boolean; onPick: (id: string) => void }) {
  const zone = shownZone(), l = useMemo(() => list.map(p => { const mine = rows.filter(x => x.pf === p.id); return { p, S: summary(mine, charges, zone), sums: curve(mine, charges).map(s => s.sum) }; }).filter(x => x.S.n).sort((a, b) => b.S.net - a.S.net), [rows, list, charges, zone]); if (l.length < 2) return null;
  return (<Plate title="Portfolios" className="full" note="Choose one to see only its trades."><div className="jr-tablebox"><table className="jr-t pf-table"><thead><tr><th>Portfolio</th><th><span className="sr">Its path</span></th><th className="num">Result</th><th className="num">Of capital</th><th className="num">Trades</th><th className="num">Won</th><th className="num">Profit factor</th><th className="num">Deepest fall</th></tr></thead><tbody>{l.map(({ p, S, sums }) => { const c = capitalOf(p, setup); return (
    <tr key={p.id}><td className="a"><button type="button" className="link-btn" onClick={() => onPick(p.id)}>{p.name}</button></td><td className="b"><Spark sums={sums} /></td><td className={'num r ' + tone(S.net)}><b>{plus(S.net)}</b></td><td className={'num c ' + (c ? tone(S.net) : '')}>{c ? sgn(S.net / c * 100, 1) + '%' : '–'}</td><td className="num n">{S.n}</td><td className="num w">{S.winRate == null ? '–' : Math.round(S.winRate * 100) + '%'}</td><td className="num f">{S.pf == null ? '–' : S.pf.toFixed(2)}</td><td className="num d">{S.dd < 0 ? inr(S.dd) : inr(0)}{c && S.dd < 0 ? <small>{sgn(S.dd / c * 100, 1)}%</small> : null}</td></tr>); })}</tbody></table></div></Plate>);
}
