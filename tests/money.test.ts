// Amounts as the player reads them (0.55.0): in full or short, in his currency, and the sentences of the server with them.
import { afterEach, describe, expect, it } from 'vitest';
import { CURRENCIES, amount, amountWords, bare, brief, inDollars, moneyKey, moneyText, rateOf, readRates, showMoney, sign } from '../src/core/money';
import { inr, inrWords } from '../src/app/format';
import { rupees, signedMoney, signedRupees } from '../src/core/patch';

afterEach(() => showMoney(undefined));
describe('rupees', () => {
  it('as before: whole rupees, lakh and crore in words', () => {
    expect([500000, -540, 0, 148000000].map(v => amount(v))).toEqual(['₹5,00,000', '−₹540', '₹0', '₹14,80,00,000']); expect([500000, 148000000, 99994, -25000000].map(v => amountWords(v))).toEqual(['₹5 lakh', '₹14.8 crore', '₹99,994', '−₹2.5 crore']); expect(amountWords(500000, 1e7)).toBe('₹5,00,000');
    expect([950, 4200, 125000, 25000000, -1500].map(v => brief(v))).toEqual(['950', '4.2k', '1.25L', '2.5Cr', '−1.5k']); expect(brief(4200, true)).toBe('+4.2k'); expect(amount(74.234, { fine: true })).toBe('₹74.23'); expect(amount(12, { plus: true })).toBe('+₹12'); expect(bare(30000)).toBe('30,000');
  });
  it('in full: every digit, everywhere', () => { showMoney({ full: true }); expect([500000, 148000000].map(v => amountWords(v))).toEqual(['₹5,00,000', '₹14,80,00,000']); expect(inrWords(148000000)).toBe('₹14,80,00,000'); expect(moneyText('You are in: Big Player with ₹15 crore.')).toBe('You are in: Big Player with ₹15,00,00,000.'); });
  it('nothing is a minus zero', () => { expect([amount(-0.3), amount(0.3, { plus: true }), signedRupees(-0.2), brief(-0.2)]).toEqual(['₹0', '₹0', '₹0', '0']); });
});
describe('another currency', () => {
  it('cents while it is small, none when it is large, thousands in threes', () => {
    showMoney({ cur: 'USD', own: { USD: 100 } }); expect([540, 99999, 100000, 14800000, -25].map(v => amount(v))).toEqual(['$5.40', '$999.99', '$1,000', '$148,000', '−$0.25']); expect(amountWords(1480000000)).toBe('$14.8 million'); expect(brief(12500000)).toBe('125k'); expect(brief(250000000)).toBe('2.5M'); expect([brief(120), brief(0), brief(5000)]).toEqual(['1.2', '0', '50']);
    expect(inr(500000)).toBe('$5,000'); expect(rupees(-540)).toBe('−$5.40'); expect(signedRupees(540)).toBe('+$5.40'); expect(sign()).toBe('$'); expect(inDollars()).toBe(true);
    showMoney({ cur: 'JPY', own: { JPY: 0.5 } }); expect(amount(540)).toBe('¥1,080'); expect(amount(74.2, { fine: true })).toBe('¥148'); showMoney({ cur: 'AED', own: { AED: 25 } }); expect(amount(500000)).toBe('AED 20,000');
  });
  it('a market in $ keeps its own rate, and its $ are not said twice', () => {
    const m = { fx: { rate: 92.35 } } as never; expect(signedMoney(9235, m)).toBe('+$100 · +₹9,235'); showMoney({ cur: 'EUR', own: { EUR: 100 } }, null, 92.35); expect(signedMoney(9235, m)).toBe('+$100 · +€92.35'); showMoney({ cur: 'USD' }, null, 92.35); expect(signedMoney(9235, m)).toBe('+$100'); expect(amount(9235)).toBe('$100.00');
  });
  it('the sentences of the server: amounts change, prices stay', () => {
    showMoney({ cur: 'USD', own: { USD: 100 } }); expect(moneyText('Not enough balance: this order needs about ₹1,20,000, available ₹45,000.')).toBe('Not enough balance: this order needs about $1,200, available $450.00.'); expect(moneyText('Filled at ₹123.15')).toBe('Filled at ₹123.15'); expect(moneyText('equity (−₹5,000) and ₹2.5 crore')).toBe('equity (−$50.00) and $250,000'); expect(moneyText('futures ₹500 to 1,00,000 crore')).toBe('futures ₹500 to 1,00,000 crore');
  });
  it('his own rate first, then the day\'s, then the one that is built in; the key changes with each', () => {
    const day = { day: '2026-12-24', at: 1, r: { USD: 93 } }; expect([rateOf('USD', { own: { USD: 90 } }, day), rateOf('USD', {}, day), rateOf('EUR', {}, day), rateOf('INR', {}, day)]).toEqual([90, 93, 99.1, 1]); const k = [undefined, { full: true }, { cur: 'USD' as const }, { cur: 'USD' as const, own: { USD: 90 } }].map(p => { showMoney(p, day); return moneyKey(); }); expect(new Set(k).size).toBe(4);
  });
  it('reads the answer of the rate service and does not believe nonsense', () => {
    const r = readRates([{ date: '2026-12-24', base: 'INR', quote: 'USD', rate: 0.010783 }, { date: '2026-12-23', base: 'INR', quote: 'JPY', rate: 1.7453 }, { date: '2026-12-24', base: 'INR', quote: 'EUR', rate: 5 }, { quote: 'XYZ', rate: 1 }], 7)!; expect(r).toEqual({ day: '2026-12-24', at: 7, r: { USD: 92.739, JPY: 0.57297 } }); expect(readRates({ error: 1 }, 1)).toBeNull(); expect(readRates([], 1)).toBeNull(); expect(CURRENCIES[0].id).toBe('INR');
  });
});
