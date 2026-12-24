// Settings › General (0.55.0): the currency that amounts are read in, and whether large ones are written with every digit (₹14,80,00,000) or in words (₹14.8 crore).
import { useState } from 'react';
import { CURRENCIES, currencyOf, rateOf, type DayRates, type MoneyId, type MoneyPrefs } from '../core/money';
import { dayWords } from '../core/book';

const SAMPLE = 148_000_000;
/** How an amount would look with these choices, without choosing them. */
function look(id: MoneyId, rate: number, full: boolean): string {
  const c = currencyOf(id), a = SAMPLE / rate, n = (x: number) => x.toLocaleString(id === 'INR' ? 'en-IN' : 'en-US', { maximumFractionDigits: x < 10 ? 2 : x < 100 ? 1 : 0 });
  return c.sign + (full ? n(Math.round(a)) : id === 'INR' ? n(a / 1e7) + ' crore' : a >= 1e9 ? n(a / 1e9) + ' billion' : n(a / 1e6) + ' million');
}
export function MoneySettings({ money, rates, onChange }: { money: MoneyPrefs | undefined; rates: DayRates | null; onChange: (m: MoneyPrefs) => void }) {
  const p = money ?? {}, c = currencyOf(p.cur), own = p.own?.[c.id], rate = rateOf(c.id, p, rates), daily = rates?.r[c.id], [text, setText] = useState<string | null>(null), v = Number((text ?? '').replace(/[,\s₹]/g, '')), bad = text != null && text.trim() !== '' && !(v > c.rate / 20 && v < c.rate * 20);
  const save = () => { if (text == null || bad) return; const o = { ...p.own }; if (text.trim() === '') delete o[c.id]; else o[c.id] = v; onChange({ ...p, own: o }); setText(null); };
  return (<>
    <h3>Money on the screen</h3>
    <div className="ms-row">
      <label className="field">Currency<select value={c.id} onChange={e => { setText(null); onChange({ ...p, cur: e.target.value as MoneyId }); }}>{CURRENCIES.map(x => <option key={x.id} value={x.id}>{x.sign.trim()} {x.name}</option>)}</select></label>
      <div className="field">Large amounts<div className="seg ms-how" role="radiogroup" aria-label="Large amounts">{([[false, 'In words'], [true, 'Every digit']] as const).map(([f, l]) => <button key={l} type="button" role="radio" aria-checked={!!p.full === f} className={!!p.full === f ? 'on' : ''} onClick={() => onChange({ ...p, full: f })}><b>{look(c.id, rate, f)}</b><small>{l}</small></button>)}</div></div>
    </div>
    {c.id !== 'INR' && <form className="ms-rate" onSubmit={e => { e.preventDefault(); save(); }}>
      <label className="field">₹ for {c.id === 'JPY' ? 'one yen' : `one ${c.sign.trim()}`}<input inputMode="decimal" value={text ?? (own ? String(own) : '')} placeholder={String(daily ?? c.rate)} aria-invalid={bad || undefined} onChange={e => setText(e.target.value)} onBlur={save} /></label>
      <p className="note">{own ? <>Your own rate. <button type="button" className="link-btn" onClick={() => { const o = { ...p.own }; delete o[c.id]; setText(null); onChange({ ...p, own: o }); }}>Use the rate of the day{daily ? ` (${daily})` : ''}</button></> : daily ? `The reference rate of ${dayWords(rates!.day, true)}, renewed every day (frankfurter.dev, from central banks). Type another one to use yours.` : `The rate of 24 December 2026: today's could not be loaded yet. Type another one to use yours.`}</p>
      {bad && <p className="err">That is far from any rate of {c.name.toLowerCase()}. Check the number.</p>}</form>}
    <p className="note">This changes how amounts are written: balance, profit and loss, risk, charges. Every account is still counted in ₹, and prices stay as the exchange has them: index levels, premiums and the ₹ you type into an order or a setting.</p>
  </>);
}
