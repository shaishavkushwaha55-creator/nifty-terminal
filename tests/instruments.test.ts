// The search bar (0.53.0): what fits what was typed, and options written in words.
import { describe, expect, it } from 'vitest';
import { INSTRUMENTS, POPULAR, asSymbol, expiryFits, findInstruments, fits, instrument, readOption } from '../src/core/instruments';

const names = (q: string, n = 4) => findInstruments(q, n).map(x => x.name);
describe('finding an instrument', () => {
  it('by its name, by other words for it, and by a part of it', () => {
    expect(names('nas100')[0]).toBe('NAS100'); expect(names('nasdaq')[0]).toBe('NAS100'); expect(names('us100')[0]).toBe('NAS100'); expect(names('gold')[0]).toBe('Gold'); expect(names('XAU/USD')[0]).toBe('Gold'); expect(names('btc')[0]).toBe('BTCUSD'); expect(names('dow')[0]).toBe('US30'); expect(names('s&p 500')[0]).toBe('S&P 500'); expect(names('sp500')[0]).toBe('S&P 500');
    expect(names('relia')[0]).toBe('RELIANCE'); expect(names('hdfc')[0]).toBe('HDFCBANK'); expect(names('m&m')[0]).toBe('M&M'); expect(names('zomato')[0]).toBe('ETERNAL'); expect(names('dollar rupee')[0]).toBe('USDINR'); expect(names('usdinr')[0]).toBe('USDINR'); expect(names('chandi')[0]).toBe('Silver');
  });
  it('NIFTY of the real market is found, and says that it needs a broker', () => { const [n] = findInstruments('nifty'); expect(n.id).toBe('NSE:NIFTY'); expect(n.fresh).toBe('none'); expect(names('bank nifty')[0]).toBe('BANKNIFTY'); expect(instrument('MCX:GOLD1!')?.fresh).toBe('none'); });
  it('every typed word has to be found', () => { expect(findInstruments('gold banana')).toEqual([]); expect(findInstruments('zzz')).toEqual([]); expect(fits('', 'x')).toBe(1); expect(fits('eur', 'EURUSD', 'Euro in $')).toBeGreaterThan(fits('eur', 'GBPUSD', 'neuro')); });
  it('the list: no name twice, NSE and MCX never as if they could be shown, Indian shares only with day candles', () => { expect(new Set(INSTRUMENTS.map(x => x.id)).size).toBe(INSTRUMENTS.length); expect(new Set(INSTRUMENTS.map(x => x.name)).size).toBe(INSTRUMENTS.length); for (const x of INSTRUMENTS) { if (/^(NSE|MCX|NSEIX):/.test(x.id)) expect(x.fresh).toBe('none'); else expect(x.fresh).not.toBe('none'); if (x.id.startsWith('BSE:')) expect(x.fresh).toBe('day'); } for (const p of POPULAR) expect(instrument(p)).not.toBeNull(); });
  it('something that is not in the list can still be a symbol', () => { expect(asSymbol('adausd')).toBe('ADAUSD'); expect(asSymbol('nasdaq:pltr')).toBe('NASDAQ:PLTR'); expect(asSymbol('CME_MINI:NQ1!')).toBe('CME_MINI:NQ1!'); expect(asSymbol('24100')).toBeNull(); expect(asSymbol('two words')).toBeNull(); expect(asSymbol('<script>')).toBeNull(); expect(asSymbol('a')).toBeNull(); });
});
describe('an option in words', () => {
  it('strike and kind in any order, with or without NIFTY and an expiry', () => {
    expect(readOption('24100 pe')).toEqual({ K: 24100, types: ['PE'], exp: '' }); expect(readOption('NIFTY 24,100PE')).toEqual({ K: 24100, types: ['PE'], exp: '' }); expect(readOption('pe 24100')).toEqual({ K: 24100, types: ['PE'], exp: '' }); expect(readOption('24500 call 30 dec')).toEqual({ K: 24500, types: ['CE'], exp: '30 dec' }); expect(readOption('24500ce 30dec')).toEqual({ K: 24500, types: ['CE'], exp: '30 dec' });
    expect(readOption('24100')).toEqual({ K: 24100, types: ['CE', 'PE'], exp: '' }); expect(readOption('atm put')).toEqual({ K: null, types: ['PE'], exp: '' }); expect(readOption('ce')).toEqual({ K: null, types: ['CE'], exp: '' }); expect(readOption('24100 pe monthly')?.exp).toBe('monthly'); expect(readOption('24100 pe option')?.exp).toBe('');
  });
  it('anything else is no option', () => { for (const q of ['nifty', 'gold', 'nas100', 'us500', '15', 'reliance 24100 pe', 'btc 24100', '']) expect(readOption(q)).toBeNull(); });
  it('the expiry that was typed', () => { expect(expiryFits('30 Dec (W)', '')).toBe(true); expect(expiryFits('30 Dec (W)', '30 dec')).toBe(true); expect(expiryFits('30 Dec (W)', 'dec')).toBe(true); expect(expiryFits('30 Dec (W)', '30')).toBe(true); expect(expiryFits('30 Dec (W)', '6 jan')).toBe(false); expect(expiryFits('27 Jan (M)', 'monthly')).toBe(true); expect(expiryFits('30 Dec (W)', 'monthly')).toBe(false); expect(expiryFits('06 Jan (W)', '6 january')).toBe(true); });
});
