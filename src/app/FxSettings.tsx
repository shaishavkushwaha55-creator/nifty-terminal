// The owner's numbers of a market priced in dollars (0.43.0): the rate, one lot, the margin, the commission and the contracts of a day. In Master Control they are
// what a new SIM market and a new competition start with; in the Lab they are those of the private market on the screen.
import { useState } from 'react';
import { FX_KEYS, fxDefaults, fxLimits, type FxPrefs, type MarketDef } from '../core/markets';
import { inr, usd, usdText } from './format';

const TEXT: Record<keyof FxPrefs, [string, string]> = {
  rate: ['Rupees for one dollar', '₹'], lot: ['Contracts in one lot', ''], margin: ['Margin, % of the value', '%'], fee: ['Commission per lot, each way', '$'], volume: ['Contracts on an average day', '']
};
const same = (a: FxPrefs, b: FxPrefs) => FX_KEYS.every(k => a[k] === b[k]), words = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });

export function FxEditor({ def, value, note, busy = false, save, onSave, also }: { def: MarketDef; value: FxPrefs; note: string; busy?: boolean; save: string; /** gives why not, or nothing */ onSave: (v: FxPrefs) => string | null | void; /** a second button, for the market on the screen */ also?: { label: string; run: (v: FxPrefs) => string | null } }) {
  const text = (v: FxPrefs) => Object.fromEntries(FX_KEYS.map(k => [k, String(v[k])])) as Record<keyof FxPrefs, string>, [t, setT] = useState(() => text(value)), [was, setWas] = useState(value), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!same(was, value)) { setWas(value); setT(text(value)); }      // changed on another device
  const lim = fxLimits(def), usual = fxDefaults(def), num = (k: keyof FxPrefs) => (/^\d*\.?\d+$|^\d+\.?$/.test(t[k].trim()) ? Number(t[k]) : NaN), bad = (k: keyof FxPrefs) => !(num(k) >= lim[k][0] && num(k) <= lim[k][1]) || (k === 'volume' && !Number.isInteger(num(k))), wrong = FX_KEYS.some(bad), next = Object.fromEntries(FX_KEYS.map(k => [k, num(k)])) as unknown as FxPrefs;
  const done = (r: string | null | void, ok: string) => setMsg(r ? { ok: false, text: r } : { ok: true, text: ok }), price = def.history.to;
  return (<form className="fx-form" onSubmit={e => { e.preventDefault(); if (!wrong) done(onSave(next), 'Saved.'); }}>
    {FX_KEYS.map(k => <label key={k} className="fx-row"><span>{TEXT[k][0]}</span><span className="fx-in"><i aria-hidden="true">{TEXT[k][1]}</i><input className="mono" inputMode="decimal" value={t[k]} disabled={busy} aria-label={TEXT[k][0]} aria-invalid={bad(k) || undefined} onFocus={e => e.target.select()} onChange={e => { setMsg(null); setT({ ...t, [k]: e.target.value.replace(/[^\d.]/g, '').slice(0, 9) }); }} /></span>
      <small className={bad(k) ? 'err' : 'muted'}>{bad(k) ? `${words(lim[k][0])} to ${words(lim[k][1])}` : k === 'lot' ? `a point of one lot is ${usdText(num('lot') * def.pointValue)}` : k === 'margin' ? `1:${words(100 / num('margin'))}; at ${words(price)} one lot needs ${inr(price * def.pointValue * num('lot') * num('rate') * num('margin') / 100)}` : k === 'fee' ? (num('fee') ? 'both ways: ' + usd(2 * num('fee')) : 'no commission') : k === 'volume' ? 'the bots trade so much; more makes their orders larger' : num(k) === usual.rate ? 'the interbank close of 18 December 2026' : 'usual: ' + usual.rate}</small></label>)}
    <p className="note tight">{note}</p>
    <div className="row-gap tight"><button type="submit" className="btn primary" disabled={busy || wrong || same(next, value)}>{save}</button>{also && <button type="button" className="btn" disabled={busy || wrong} onClick={() => done(also.run(next), 'Your SIM market uses these numbers now.')}>{also.label}</button>}{!same(next, usual) && <button type="button" className="btn" disabled={busy} onClick={() => { setMsg(null); setT(text(usual)); }}>Usual values</button>}</div>
    {msg && <p className={'note ' + (msg.ok ? 'ok-note' : 'err')} role="status">{msg.text}</p>}
  </form>);
}
