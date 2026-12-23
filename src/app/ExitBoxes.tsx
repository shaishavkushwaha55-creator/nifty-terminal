// The target and stop of an open trade as two boxes (0.35.0): in the Positions card and in the patch of the trade. They read and write
// the same account as the lines on the chart, so all three always show the same.
import { useState } from 'react';
import { exitMark, levelOf, typeExit, type Pos, type Trades } from './tradeLines';
import type { ExitAt, ExitKind } from '../core/exits';

const num = (s: string) => { const v = Number(s.replace(/[,₹\s]/g, '')); return s.trim() !== '' && Number.isFinite(v) ? v : NaN; };
const show = (v: number) => String(Math.round(v * 100) / 100);

export function ExitBoxes({ t, x, onSay, onChanged }: { t: Trades; x: Pos; onSay: (text: string, bad: boolean) => void; onChanged: () => void }) {
  const can = t.can && t.src.canSetExits, opt = x.type !== 'FUT'; if (!can && !x.tp && !x.sl) return null;
  return <div className="exit-boxes">{(['tp', 'sl'] as const).map(k => <Box key={k} t={t} x={x} kind={k} opt={opt} can={can} onSay={onSay} onChanged={onChanged} />)}</div>;
}
function Box({ t, x, kind, opt, can, onSay, onChanged }: { t: Trades; x: Pos; kind: ExitKind; opt: boolean; can: boolean; onSay: (text: string, bad: boolean) => void; onChanged: () => void }) {
  const now = x[kind], [text, setText] = useState<string | null>(null), [prem, setPrem] = useState<boolean | null>(null), [busy, setBusy] = useState(false);
  const isPrem = opt && (prem ?? now?.prem ?? false), K = kind.toUpperCase(), level = levelOf(t, x, now), mark = now && level != null ? exitMark(t, x, kind, level) : null;
  const send = async (e: ExitAt | null) => { let bad = false; setBusy(true); await typeExit(t, x, kind, e, (text, no) => { bad ||= no; onSay(text, no); }, onChanged); if (!bad) onSay('', false); setBusy(false); setText(null); setPrem(null); onChanged(); };
  const finish = () => { if (text == null) return; const v = num(text); if (text.trim() === '') { if (now) void send(null); else setText(null); return; } if (Number.isNaN(v) || (now && Math.abs(v - now.v) < 0.004 && !!now.prem === isPrem)) { setText(null); return; } void send({ v, ...(isPrem ? { prem: true } : {}) }); };
  return (
    <div className={'exit-box ' + kind + (now ? ' set' : '')}>
      <label><span>{K}</span><input className="mono" inputMode="decimal" disabled={!can || busy} aria-label={`${kind === 'tp' ? 'Target' : 'Stop'} of ${x.name}`} placeholder={can ? 'not set' : '–'} value={text ?? (now ? show(now.v) : '')} title={opt ? 'A NIFTY level or a premium: Enter sets it' : t.src.fx ? 'The price: Enter sets it' : 'The futures price: Enter sets it'}
        onFocus={e => e.target.select()} onChange={e => setText(e.target.value)} onBlur={finish} onKeyDown={e => { if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); } else if (e.key === 'Escape') { setText(null); setPrem(null); (e.target as HTMLInputElement).value = now ? show(now.v) : ''; (e.target as HTMLInputElement).blur(); } }} /></label>
      {opt && <button type="button" className="exit-unit" disabled={!can || busy} title="What the number is: a level of NIFTY, or the option's premium" onMouseDown={e => e.preventDefault()} onClick={() => { setPrem(!isPrem); setText(''); }}>{isPrem ? '₹ prem' : 'NIFTY'}</button>}
      {now && can && <button type="button" className="exit-x" disabled={busy} aria-label={`Remove the ${kind === 'tp' ? 'target' : 'stop'}`} onClick={() => void send(null)}>×</button>}
      <small className={'mono ' + (mark ? (mark.up ? 'up' : 'dn') : 'muted')}>{busy ? 'sending…' : mark ? mark.short.slice(3) : ''}</small>
    </div>);
}
