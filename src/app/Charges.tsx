// What a trade costs beside its price (0.41.0): before an order is sent, in the trade history, and the rates that the Master of a competition sets.
import { useState } from 'react';
import { FEE_NAMES, NSE_RATES, RATE_FIELDS, addFees, fillFees, readRates, sameRates, sumFees, type ChargeRates, type Rates } from '../core/calc/charges';

const money = (v: number) => '₹' + (Math.round(v * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 0.0000183 → "0.00183" (a share of the value, written in %). */
const pct = (v: number) => String(Math.round(v * 1e10) / 1e8);

/** Brokerage, STT, exchange, SEBI, stamp duty and GST, one column for each list, and their sum. */
export function FeeTable({ cols }: { cols: { head: string; fees: readonly number[] }[] }) {
  return (<table className="fee-table"><thead><tr><th scope="col">Charge</th>{cols.map(c => <th key={c.head} scope="col">{c.head}</th>)}</tr></thead>
    <tbody>{FEE_NAMES.map((n, i) => <tr key={n}><th scope="row">{n}</th>{cols.map(c => <td key={c.head} className="mono">{money(c.fees[i])}</td>)}</tr>)}</tbody>
    <tfoot><tr><th scope="row">Total</th>{cols.map(c => <td key={c.head} className="mono">{money(sumFees(c.fees))}</td>)}</tr></tfoot></table>);
}

/** In the order ticket: what this order will cost, and what the way out costs at the same price. closing: it only makes a position smaller.
 *  The line is always there and always one line high, so the button below it never moves away under the finger. */
export function FeeEstimate({ kind, side, value, rates, closing }: { kind: string; side: number; value: number; rates: ChargeRates; closing: boolean }) {
  if (!rates.off && !(value > 0)) return <p className="fee-idle">Charges: enter lots</p>; if (rates.off) return <p className="note tight">No charges in this competition.</p>;
  const a = fillFees(kind, side, value, 0, rates), b = fillFees(kind, -side, value, 0, rates), both = addFees(a, b);
  return (<details className="fee-box"><summary><span>Charges <b className="mono">{money(sumFees(a))}</b>{closing ? '' : <> now · <b className="mono">{money(sumFees(both))}</b> with the exit</>}</span></summary>
    <FeeTable cols={closing ? [{ head: 'This order', fees: a }] : [{ head: 'This order', fees: a }, { head: 'Exit', fees: b }, { head: 'Both', fees: both }]} />
    <p className="note tight">{closing ? '' : 'The exit is counted at the same price. '}Brokerage counts once per order, also when it fills in many parts.</p></details>);
}

/** In the trade history: a closed trade's charges, one press opens the parts. */
export function TradeFees({ charges, fees }: { charges: number | null; fees?: number[] }) {
  const [open, setOpen] = useState(false); if (charges == null) return null;
  return (<><button type="button" className="link-btn fee-link" aria-expanded={open} onClick={() => setOpen(!open)} title="What the charges are made of">Charges {money(charges)}</button>
    {open && (fees ? <FeeTable cols={[{ head: 'Entry and exit', fees }]} /> : <p className="note tight fee-old">Closed before version 0.41.0: only the sum is known.</p>)}</>);
}

/** Master Control: every rate for futures and options, Zerodha's rates back with one press, or no charges at all. */
export function RatesEditor({ rates, busy, onSave }: { rates: ChargeRates; busy: boolean; onSave: (r: ChargeRates | null) => void }) {
  const text = (r: ChargeRates) => Object.fromEntries((['fut', 'opt'] as const).map(k => [k, Object.fromEntries(RATE_FIELDS.map(([f, , u]) => [f, u === '₹' ? String(r[k][f]) : pct(r[k][f])]))])) as Record<'fut' | 'opt', Record<keyof Rates, string>>;
  const [v, setV] = useState(() => text(rates)), [was, setWas] = useState(rates); if (!sameRates(was, rates)) { setWas(rates); setV(text(rates)); }
  const num = (s: string) => (/^\d*\.?\d+$/.test(s.trim()) ? Number(s) : NaN), side = (k: 'fut' | 'opt') => Object.fromEntries(RATE_FIELDS.map(([f, , u]) => [f, u === '₹' ? num(v[k][f]) : num(v[k][f]) / 100])), next = readRates({ fut: side('fut'), opt: side('opt'), off: rates.off });
  const changed = !!next && !sameRates(next, rates), own = !sameRates({ ...rates, off: false }, NSE_RATES);
  const cell = (k: 'fut' | 'opt', f: keyof Rates, label: string) => { const x = num(v[k][f]), bad = !Number.isFinite(x); return <input className="mono" inputMode="decimal" aria-label={`${label}, ${k === 'fut' ? 'futures' : 'options'}`} aria-invalid={bad} value={v[k][f]} onFocus={e => e.target.select()} onChange={e => setV({ ...v, [k]: { ...v[k], [f]: e.target.value.replace(/[^\d.]/g, '').slice(0, 12) } })} />; };
  return (<form className="rates" onSubmit={e => { e.preventDefault(); if (next && changed) onSave(next); }}>
    <button type="button" role="switch" aria-checked={!rates.off} className={'sw-row' + (rates.off ? '' : ' on')} disabled={busy} onClick={() => onSave({ ...rates, off: !rates.off })}><span>Charges</span><small>{rates.off ? 'off: a trade costs only its price' : own ? 'on, with your rates' : 'on, Zerodha’s rates of December 2026'}</small><span className="sw" aria-hidden="true"><i /></span></button>
    {!rates.off && <><table className="fee-table edit"><thead><tr><th scope="col">Rate</th><th scope="col">Futures</th><th scope="col">Options</th></tr></thead>
      <tbody>{RATE_FIELDS.map(([f, label, u]) => <tr key={f}><th scope="row">{label} <small className="muted">{u}</small></th><td>{cell('fut', f, label)}</td><td>{f === 'pct' ? cell('opt', f, label + ' (0: always the amount above)') : cell('opt', f, label)}</td></tr>)}</tbody></table>
      <p className="note tight">Futures are counted on the contract’s value, options on the premium. A change counts for trades from now on, and every player is told. Bots pay nothing.</p>
      {!next && <p className="err">A rate is not a number, or too high (₹1,000 an order, 2% of the value, GST 50% at most).</p>}
      <div className="row-gap"><button className="btn primary" type="submit" disabled={busy || !changed}>Save the rates</button>{own && <button className="btn" type="button" disabled={busy} onClick={() => onSave(null)}>Back to Zerodha’s rates</button>}</div></>}
  </form>);
}
