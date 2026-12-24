// REAL, to look at (0.53.0): the real chart of an instrument, drawn by TradingView's own free widget in a frame of its own. The frame cannot reach anything of MAARG, and MAARG
// cannot read its prices: orders, patches and drawings stay in SIM and MULTI. NSE does not let the widget show its prices, so for NIFTY this page says what can be done.
import { FRESH, INSTRUMENTS, instrument } from '../core/instruments';

const DEFAULT = 'OANDA:NAS100USD', HERE = INSTRUMENTS.filter(x => x.fresh === 'live' || x.id === 'BSE:SENSEX');
/** The address of the widget with its settings, as TradingView's own script builds it. */
export function widgetUrl(o: { symbol: string; interval: string; zone: string; dark: boolean; bg: string; free: boolean }): string {
  return 'https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en#' + encodeURIComponent(JSON.stringify({ symbol: o.symbol, interval: o.interval, timezone: o.zone, theme: o.dark ? 'dark' : 'light', style: '1', backgroundColor: o.bg, gridColor: o.dark ? 'rgba(255,255,255,0.05)' : 'rgba(20,23,31,0.06)', allow_symbol_change: o.free, hide_side_toolbar: false, withdateranges: true, save_image: true, details: false, hotlist: false, calendar: false, width: '100%', height: '100%' }));
}
interface Props { /** what is shown; null: the one that everybody starts with */ id: string | null; favs: string[]; onFavs: (l: string[]) => void; onOpen: (id: string) => void; /** back to the market behind it, and its name */ onBack: () => void; back: string; onNifty: () => void; zone: string; dark: boolean; bg: string; /** the page for real NIFTY, which comes from his broker (0.57.0) */ nifty?: React.ReactNode }

export function RealView({ id: id0, favs, onFavs, onOpen, onBack, back, onNifty, zone, dark, bg, nifty }: Props) {
  const id = id0 ?? DEFAULT, x = instrument(id), name = x?.name ?? id.split(':').pop()!, fav = favs.includes(id), none = x?.fresh === 'none', nse = /^(NSE|MCX):/.test(id);
  return (
    <main className="real-view" aria-label="Real chart">
      <div className="card real-head">
        <div className="rh-name"><b>{name}</b><span className="muted">{x ? x.full : 'as TradingView has it'}</span></div>
        <span className="pill rv">REAL</span>{x && !(id === 'NSE:NIFTY' && nifty) && <span className={'pill ' + (x.fresh === 'live' ? 'open' : 'closed')}>{FRESH[x.fresh]}</span>}
        <button type="button" className={'icon-btn' + (fav ? ' on' : '')} aria-pressed={fav} aria-label={fav ? 'Take it out of your real charts' : 'Keep it at hand'} title={fav ? 'Take it out of your real charts' : 'Keep it at hand'} onClick={() => onFavs(fav ? favs.filter(f => f !== id) : [...favs, id].slice(-24))}>{fav ? '★' : '☆'}</button>
        <span className="spacer" />
        <button type="button" className="btn small" onClick={onBack}>Back to {back}</button>
        {favs.length > 0 && <div className="rh-favs" role="group" aria-label="Your real charts">{favs.map(f => <button key={f} type="button" className={'chip-btn' + (f === id ? ' on' : '')} aria-pressed={f === id} onClick={() => onOpen(f)}>{instrument(f)?.name ?? f.split(':').pop()}</button>)}</div>}
      </div>
      {id === 'NSE:NIFTY' && nifty ? nifty : none ? (
        <section className="card real-none" aria-label={`${name}, real prices`}>
          <h2>{name}: the real prices are not here yet</h2>
          <p>{nse ? 'NSE and MCX do not let free charts show their prices, so the chart that MAARG uses for the real market has none of them.' : 'The free chart does not have it.'} What you can do:</p>
          <div className="rn-ways">
            <div><h3>Now, on TradingView</h3><p>Its own website may show {name}. It opens in a new tab, with your account there.</p><a className="btn primary" href={'https://in.tradingview.com/chart/?symbol=' + encodeURIComponent(id)} target="_blank" rel="noopener noreferrer">Open {name} on TradingView</a></div>
            <div><h3>NIFTY 50, through your broker</h3><p>A broker sends its clients the exchange's live prices. With one of them connected, live NIFTY and its option chain open in MAARG. Other names of NSE come later.</p><button type="button" className="btn" onClick={() => onOpen('NSE:NIFTY')}>Open NIFTY 50</button></div>
            <div><h3>To practise now</h3><p>NIFTY in SIM moves and trades like the real one, day and night.</p><button type="button" className="btn" onClick={onNifty}>Open NIFTY in SIM</button></div>
          </div>
          <h3>Real charts that open here now</h3>
          <div className="rn-more">{HERE.map(i => <button key={i.id} type="button" className="chip-btn" onClick={() => onOpen(i.id)}>{i.name}</button>)}</div>
        </section>
      ) : (
        <section className="card real-box" aria-label={`Real chart of ${name}`}>
          <iframe key={id + dark + bg + zone} title={`Real chart of ${name}, by TradingView`} src={widgetUrl({ symbol: id, interval: x?.fresh === 'day' ? 'D' : '5', zone, dark, bg, free: !x })} allow="fullscreen" allowFullScreen sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-downloads" referrerPolicy="no-referrer-when-downgrade" />
          <p className="real-foot"><span>Chart by <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer nofollow">TradingView</a>. Only to look at: MAARG's orders, patches and drawings work in SIM and MULTI, and drawings made here are not kept.</span></p>
        </section>)}
    </main>);
}
