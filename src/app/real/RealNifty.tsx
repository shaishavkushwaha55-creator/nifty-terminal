// Real NIFTY while it is not on the screen yet (0.57.0): what is missing, and what to press. When a broker is logged in, the chart takes the place of this page (App.tsx).
import type { RealHub } from '../../core/real/RealHub';
import { BROKERS } from '../../core/broker/brokers';
import { Brokers } from './Brokers';
import { Account, type JournalFeed } from './RealDock';

export function RealNifty({ hub, onNote, onNifty, journal, onJournal }: { /** null: only the owner of MAARG can connect a broker */ hub: RealHub | null; onNote: (t: string) => void; onNifty: () => void; journal: JournalFeed; onJournal: () => void }) {
  const p = hub?.phase ?? 'off', names = (daily: boolean) => hub?.brokers.filter(b => b.at && !b.locked && BROKERS[b.id as 'zerodha']?.daily === daily).map(b => BROKERS[b.id as 'zerodha'].name) ?? [], need = names(true), once = names(false), tv = <a href="https://in.tradingview.com/chart/?symbol=NSE%3ANIFTY" target="_blank" rel="noopener noreferrer">on TradingView</a>;
  return (<section className="card real-none" aria-label="NIFTY, real prices">
    {!hub ? <><h2>NIFTY: the real prices are not here</h2><p>NSE gives its live prices to brokers and not to free charts. In MAARG only its owner can connect a broker, and the prices are for him alone. You can see NIFTY {tv}.</p></>
      : p === 'load' || p === 'on' ? <><h2>Opening NIFTY 50</h2><p role="status">{hub.text || 'One moment…'}</p></>
      : p === 'off' || p === 'ask' || p === 'idle' ? <><h2>NIFTY 50</h2><p role="status">Asking your live server which broker is connected…</p></>
      : p === 'stop' ? <><h2>NIFTY cannot be opened now</h2><p className="err" role="alert">{hub.text}</p><div className="row-gap"><button type="button" className="btn primary" onClick={() => void hub.start()}>Try again</button></div>{hub.brokers.length > 0 && <Brokers hub={hub} onNote={onNote} />}</>
      : p === 'trades' ? <><h2>Your trades are here, the prices are not yet</h2>{hub.text && <p className="err" role="alert">{hub.text}</p>}<p>This app at Zerodha is a Personal one: free, with your trades and positions, without prices. For live NIFTY either connect Upstox below, whose Analytics token is free, or make a Connect app at Zerodha (₹500 a month) and type in its keys.</p><Brokers hub={hub} onNote={onNote} /><div className="rn-own"><Account hub={hub} journal={journal} onJournal={onJournal} /></div></>
      : p === 'login' && !need.length ? <><h2>{once.join(' and ') || 'Your broker'} needs a new token</h2>{hub.text ? <p className="err" role="alert">{hub.text}</p> : <p>The one that is here has ended. Make a new one there and type it in.</p>}<Brokers hub={hub} onNote={onNote} /></>
      : p === 'login' ? <><h2>Log in to {need.length === 1 ? need[0] : 'your broker'} to open NIFTY</h2><p>{hub.text ? hub.text + ' ' : ''}Once on every trading day: by regulation a session ends early the next morning.</p><Brokers hub={hub} onNote={onNote} /></>
      : <><h2>Real NIFTY comes from your broker</h2><p>NSE gives its live prices to brokers, and a broker to its own clients. Connect yours once; then NIFTY 50, its option chain and your own trades open here, with your drawings and patches. MAARG only reads: there is no way to send an order from here.</p><Brokers hub={hub} onNote={onNote} /></>}
    <div className="rn-ways"><div><h3>To practise now</h3><p>NIFTY in SIM moves and trades like the real one, day and night.</p><button type="button" className="btn" onClick={onNifty}>Open NIFTY in SIM</button></div></div>
  </section>);
}
