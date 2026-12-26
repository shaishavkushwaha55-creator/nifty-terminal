import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { SettingsV2, ThemeName } from '../core/storage/schemas';
import { THEME_NAMES, palette } from '../chart/themes';
import { APP_VERSION } from '../core/storage/docs';
import { selfCheck } from '../selfcheck';
import { sign, type DayRates } from '../core/money';
import { inr } from './format';
import { MoneySettings } from './MoneySettings';
import { DRIVE } from '../core/storage/driveConfig';
import { AccountTab } from './AccountTab';
import { Invites } from './Invites';
import { AlertsTab } from './Alerts';
import { SoundsTab } from './SoundsTab';
import { soundPrefsOf } from '../core/sounds';
import { alertPrefsOf } from '../core/alerts';
import { limitsOf } from '../core/calc/guard';
import type { Account } from './App';
import { SaveNote, useDialog } from './inputs';
import type { SaveSign } from './saveSign';
import { MARKETS, type MarketDef } from '../core/markets';

type Tab = 'general' | 'chart' | 'alerts' | 'sounds' | 'simulation' | 'data' | 'account' | 'invite' | 'diagnostics';

interface Props {
  /** The part to begin with (the sign "Saved to Drive" opens Data & Backup). */
  start?: 'data';
  /** ₹ for one $, €, … of the day (0.55.0) */ rates: DayRates | null;
  settings: SettingsV2; seed: number; storageKind: string; account: Account | null; /** the market SIM shows (0.43.0) */ def: MarketDef;
  onChange: (s: SettingsV2) => void; onClose: () => void;
  /** This device only follows the market (0.27.1): a new market or a restore would be undone by the device that runs it. */
  following?: boolean;
  /** Google has not said yet where this market stands (0.66.0). */
  waiting?: boolean;
  /** Why the market of this device cannot be replaced now (0.30.0): in Multiplayer "Start new market" replaced the player's own SIM market behind his back. */
  notSim?: 'multi' | 'replay' | null;
  /** The Master, in a competition: Forward time or Real time for everybody in it (0.48.0). */
  cupTime?: ReactNode;
  /** What goes with the market when a new one starts. */
  trades?: number;
  /** Where the work is saved at the moment (0.33.0). */
  save?: SaveSign;
  /** Open the list of keys and mouse actions (0.29.0). */
  onKeys?: () => void; /** opens the chart settings window (0.32.0) */ onLook?: () => void;
  onNewWorld: (seed: number) => void; onExport: () => void; onCopy: () => Promise<boolean>; onImport: (f: File) => void;
}

export function SettingsDialog({ start, rates, def, settings, seed, storageKind, account, save, onChange, onClose, onKeys, onLook, following: follows, waiting = false, notSim, cupTime, trades, onNewWorld, onExport, onCopy, onImport }: Props) {
  const [tab, setTab] = useState<Tab>(start ?? 'general'), [say, setSay] = useState<string | null>(null);
  const following = follows || waiting;
  const [capital, setCapital] = useState(String(settings.paper.capital));
  const [newSeed, setNewSeed] = useState(String(Math.floor(Math.random() * 1e8)));
  const [sure, setSure] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [breakSec, setBreakSec] = useState(String(settings.sim.breakSec));
  const [minLoss, setMinLoss] = useState(String(settings.risk.minLoss));
  const [maxLoss, setMaxLoss] = useState(String(settings.risk.maxLoss));
  const [rr, setRr] = useState(String(settings.risk.rr));
  const lim = limitsOf(settings.risk.day);
  const [dayLoss, setDayLoss] = useState(lim.maxLoss ? String(lim.maxLoss) : ''), [dayTrades, setDayTrades] = useState(lim.maxTrades ? String(lim.maxTrades) : '');
  const [dayRule, setDayRule] = useState<'warn' | 'block'>(lim.rule);
  const dl = dayLoss.trim() === '' ? 0 : Number(dayLoss.replace(/[,₹\s]/g, '')), dt = dayTrades.trim() === '' ? 0 : Number(dayTrades);
  const dayOk = Number.isFinite(dl) && dl >= 0 && dl <= 1e8 && Number.isInteger(dt) && dt >= 0 && dt <= 100;
  const daySame = dl === lim.maxLoss && dt === lim.maxTrades && dayRule === lim.rule;
  const mn = Number(minLoss.replace(/[,₹\s]/g, '')), mx = Number(maxLoss.replace(/[,₹\s]/g, '')), rrN = Number(rr);
  const riskOk = Number.isFinite(mn) && Number.isFinite(mx) && mn >= 0 && mx >= 1000 && mn <= mx && rrN > 0 && rrN <= 10;
  const riskSame = mn === settings.risk.minLoss && mx === settings.risk.maxLoss && rrN === settings.risk.rr;
  const breakOk = breakSec !== '' && Number(breakSec) >= 1 && Number(breakSec) <= 600;
  const dlg = useDialog(onClose);
  // 0.26.3: Enter saves like the button; next to it: "Not saved yet" while something typed is not saved, then "Saved"
  const [savedKey, setSavedKey] = useState(''), savedT = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (savedT.current) clearTimeout(savedT.current); }, []);
  const saver = (key: string, can: boolean, save: () => void) => (e: FormEvent) => {
    e.preventDefault(); if (!can) return; save(); setSavedKey(key);
    if (savedT.current) clearTimeout(savedT.current); savedT.current = setTimeout(() => setSavedKey(''), 3000);
  };
  const saveRow = (key: string, label: ReactNode, ok: boolean, same: boolean, primary = true) => (
    <div className="save-row"><button className={'btn' + (primary ? ' primary' : '')} type="submit" disabled={!ok || same}>{label}</button><SaveNote changed={!same} ok={ok} saved={savedKey === key} /></div>);

  const cap = Number(capital.replace(/[,₹\s]/g, '')), as = (v: number) => sign() !== '₹' && Number.isFinite(v) && <small className="muted mono">= {inr(v)}</small>;      // what is typed in ₹, as he reads it
  const capOk = Number.isFinite(cap) && cap >= 10000 && cap <= 100000000;
  const checks = tab === 'diagnostics' ? selfCheck() : [];

  const owner = account && account.profile.role === 'admin' && account.profile.version >= 3 ? account : null;      // codes for new accounts: the owner only (0.33.0)
  const tabs: [Tab, string][] = [['general', 'General'], ['chart', 'Chart'], ['alerts', 'Alerts'], ['sounds', 'Sounds'], ['simulation', 'Simulation'], ['data', 'Data & Backup'],
    ...(account ? [['account', 'Account'] as [Tab, string]] : []), ...(owner ? [['invite', 'Invite friends'] as [Tab, string]] : []), ['diagnostics', 'Diagnostics']];
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label="Settings" tabIndex={-1} ref={dlg}>
        <div className="dialog-head"><h2>Settings</h2><button className="icon-btn" onClick={onClose} aria-label="Close settings">×</button></div>
        <div className="dialog-body">
          <nav className="side-tabs" role="tablist" aria-label="Settings sections">
            {tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>)}
          </nav>
          <div className="tab-body">
            {tab === 'invite' && owner && (<><div className="mc-top">{say && <p className="note" role="status" aria-live="polite">{say}</p>}</div><Invites gate={owner.gate} v4={owner.profile.version >= 4} say={setSay} /></>)}
            {tab === 'general' && (<>
              <MoneySettings money={settings.money} rates={rates} onChange={money => onChange({ ...settings, money })} />
              <h3>Paper trading capital</h3>
              <form onSubmit={saver('cap', capOk && cap !== settings.paper.capital, () => onChange({ ...settings, paper: { capital: cap } }))}>
                <label className="field">Starting balance (₹)
                  <input inputMode="numeric" value={capital} onChange={e => setCapital(e.target.value)} aria-invalid={!capOk} />{as(cap)}
                </label>
                {!capOk && <p className="err">Enter an amount between ₹10,000 and ₹10,00,00,000.</p>}
                {saveRow('cap', 'Save capital', capOk, cap === settings.paper.capital)}
              </form>
              <p className="note">Current: {inr(settings.paper.capital)}. This is simulated money for paper trading in the SIM market only. NIFTY futures and sold options tie up margin from it, as at a broker: about 12% of their value.</p>
              <h3>Risk and RR (Long/Short patch)</h3>
              <form onSubmit={saver('risk', riskOk && !riskSame, () => onChange({ ...settings, risk: { ...settings.risk, minLoss: mn, maxLoss: mx, rr: rrN } }))}>
              <div className="row-gap">
                <label className="field">Minimum loss at SL (₹)<input inputMode="numeric" value={minLoss} onChange={e => setMinLoss(e.target.value)} aria-invalid={!riskOk} />{as(mn)}</label>
                <label className="field">Maximum loss at SL (₹)<input inputMode="numeric" value={maxLoss} onChange={e => setMaxLoss(e.target.value)} aria-invalid={!riskOk} />{as(mx)}</label>
                <label className="field">My RR (1 : …)<input inputMode="decimal" value={rr} onChange={e => setRr(e.target.value)} aria-invalid={!riskOk} /></label>
              </div>
              {!riskOk && <p className="err">The minimum must not be above the maximum (at least ₹1,000), and RR must be between 0.1 and 10.</p>}
              <label className="check"><input type="checkbox" checked={settings.risk.chargesInPnl} onChange={e => onChange({ ...settings, risk: { ...settings.risk, chargesInPnl: e.target.checked } })} /> Charges in P&amp;L (no effect on lots)</label>
              {saveRow('risk', 'Save risk', riskOk, riskSame)}
              </form>
              <p className="note">Lots on a patch = the smaller of: the most lots whose loss at SL (by the patch end, without charges) stays within the maximum, and the most lots your paper balance can buy. Below the minimum shows a yellow warning. A patch whose ₹ RR (TP ₹ ÷ SL ₹, after theta) is below your RR gets ⚠.</p>
              <h3>Daily limits</h3>
              <p className="note tight">Your own numbers for one trading day. Empty or 0 = off. Checked before every new order (never before an exit), in Sim and in Multiplayer.</p>
              <form onSubmit={saver('day', dayOk && !daySame, () => onChange({ ...settings, risk: { ...settings.risk, day: { maxLoss: dl, maxTrades: dt, rule: dayRule } } }))}>
              <div className="row-gap">
                <label className="field">Max loss per day (₹)<input inputMode="numeric" value={dayLoss} placeholder="off" onChange={e => setDayLoss(e.target.value)} aria-invalid={!dayOk} />{dl > 0 && as(dl)}</label>
                <label className="field">Max trades per day<input inputMode="numeric" value={dayTrades} placeholder="off" onChange={e => setDayTrades(e.target.value.replace(/\D/g, ''))} aria-invalid={!dayOk} /></label>
                <label className="field">When reached
                  <select value={dayRule} onChange={e => setDayRule(e.target.value as 'warn' | 'block')}>
                    <option value="warn">Ask before each new order</option>
                    <option value="block">Block new orders for the day</option>
                  </select></label>
              </div>
              {!dayOk && <p className="err">Loss: a whole amount in ₹ (0 or more). Trades: 0 to 100.</p>}
              {saveRow('day', 'Save daily limits', dayOk, daySame)}
              </form>
              <p className="note">Today's loss counts trades closed today (after charges when "Charges in P&amp;L" is on) and every open position's P&amp;L now. Trades = positions opened today. The day is the market's own trading day.</p>
              <h3>Language</h3>
              <p className="note">The terminal interface is in English.</p>
            </>)}
            {tab === 'chart' && (<>
              {onKeys && <button className="btn" onClick={onKeys}>Keyboard and mouse…</button>}
              <h3>Theme</h3>
              <div className="theme-row">
                {THEME_NAMES.map(t => {
                  const p = palette(t.id as ThemeName, null);
                  return (
                    <button key={t.id} className={'theme-card' + (settings.theme === t.id ? ' on' : '')} aria-pressed={settings.theme === t.id} onClick={() => onChange({ ...settings, theme: t.id, customColors: null })}>
                      <span className="sw" style={{ background: p.bg }}><i style={{ background: p.up }} /><i style={{ background: p.dn }} /></span>{t.label}
                    </button>
                  );
                })}
              </div>
              <p className="note">The theme colours the whole terminal. Candle colours, borders, scales, grid, crosshair and templates are in the chart settings, where you see the change on the chart at once.</p>
              {onLook && <div className="row-gap"><button className="btn primary" onClick={onLook}>Chart settings…</button></div>}
            </>)}
            {tab === 'alerts' && <AlertsTab prefs={alertPrefsOf(settings.alerts)} onChange={a => onChange({ ...settings, alerts: a })} onSounds={() => setTab('sounds')} />}
            {tab === 'sounds' && <SoundsTab prefs={soundPrefsOf(settings.sounds, settings.alerts)} onChange={s => onChange({ ...settings, sounds: s })} />}
            {tab === 'simulation' && (<>
              {cupTime}
              <h3>SIM market hours</h3>
              <p className="note">Like {def.name}: each session runs {def.index ? '09:15 to 15:30 Indian time on trading days; futures and options trade on until 15:45, as in the real market since 7 December 2026, and what expires on a day ends at 15:30, ' + (def.mean ? 'settled at the average of NIFTY from 15:00 to 15:30' : 'settled at NIFTY’s last price. In a market that you start new it is settled at the average of NIFTY from 15:00 to 15:30, as by the exchange') : def.id === 'nifty' ? '09:15 to 15:30 Indian time on trading days. A market that you start new trades futures and options until 15:45 and settles an expiry at the average of NIFTY from 15:00 to 15:30, as the real one does since 7 December 2026' : '9:30 to 16:00 New York time on US trading days, and to 13:00 on days that close early'}. The market opens at real-time speed every time you open the terminal and keeps running until you press Pause.</p>
              <form onSubmit={saver('break', breakOk && Number(breakSec) !== settings.sim.breakSec, () => onChange({ ...settings, sim: { ...settings.sim, breakSec: Number(breakSec) } }))}>
                <label className="check"><input type="checkbox" checked={!!settings.sim.timer} onChange={e => onChange({ ...settings, sim: { ...settings.sim, timer: e.target.checked } })} /> Timer between sessions</label>
                <p className="note">{settings.sim.timer ? 'After the close a countdown runs, then the next session opens.' : 'Off: after the close the next session opens at once, and the market runs until you press Pause.'}</p>
                {settings.sim.timer && <label className="field">Seconds the market stays closed
                  <input inputMode="numeric" value={breakSec} onChange={e => setBreakSec(e.target.value.replace(/\D/g, ''))} aria-invalid={!breakOk} />
                </label>}
                {settings.sim.timer && !breakOk && <p className="err">Enter 1 to 600 seconds.</p>}
                {settings.sim.timer && saveRow('break', 'Save seconds', breakOk, Number(breakSec) === settings.sim.breakSec, false)}
              </form>
              {notSim ? <>
                <h3>Your SIM market</h3>
                <p className="note">{notSim === 'multi' ? 'You are in Multiplayer: this market belongs to the competition, and only the Master changes it. To start a new market of your own, switch to SIM first.' : 'A Bar Replay is open. Leave it to start a new market.'}</p>
              </> : <>
              <h3>Current simulated market: {def.name}</h3>
              <p className="note">World seed <b className="mono">{seed}</b>. The same seed always produces the same market, so your progress is restored exactly when you reopen the terminal.</p>
              <h3>Start a new simulated market</h3>
              {follows ? <p className="note warn-note">This market runs on another device. Take it over first ("Use the market here").</p> : waiting && <p className="note warn-note">Google Drive is asked for the latest of this market. A new one can be started in a moment.</p>}
              <label className="field">Seed<input inputMode="numeric" value={newSeed} onChange={e => setNewSeed(e.target.value.replace(/\D/g, ''))} /></label>
              {!sure
                ? <button className="btn danger" disabled={!newSeed || following} onClick={() => setSure(true)}>Start new market</button>
                : <div className="confirm" role="alert">
                    <p>Start a new simulated market with seed {newSeed}? Everything of the current market goes: its 5-year chart, drawings, open positions{trades ? `, and its ${trades === 1 ? '1 closed trade' : `${trades} closed trades`}` : ''}. The balance starts again at {inr(settings.paper.capital)}. Settings and templates stay{Object.keys(MARKETS).length > 1 ? `, and so does your other market` : ''}.{def.id !== 'nifty' || def.mean ? '' : ` In the new one ${def.index == null ? 'futures and options trade until 15:45, and ' : ''}what expires is settled at the average of NIFTY from 15:00 to 15:30.`}{trades ? ' Trades that are in the Journal (★) stay there with their reviews; to keep everything, download a backup first.' : ''}</p>
                    <div className="row-gap"><button className="btn danger" onClick={() => onNewWorld(Number(newSeed))}>Yes, start the new market</button>{!!trades && <button className="btn" onClick={onExport}>Download backup</button>}<button className="btn" onClick={() => setSure(false)}>Cancel</button></div>
                  </div>}
              </>}
            </>)}
            {tab === 'data' && (<>
              <h3>Where your data is saved</h3>
              {account
                ? <>{account.profile.role === 'admin'
                    ? <p className="note">In your Google Drive: My Drive › your folder › NIFTY_Terminal › NIFTY_Terminal_Data (one row per saved item). Your gatekeeper reads and writes it after checking your sign-in. <a href={DRIVE.sheetUrl} target="_blank" rel="noreferrer">Open it in Google Drive</a></p>
                    : <p className="note">In the organizer's Google Drive, in a sheet of your own that no other player can read.</p>}
                  <p className="note">Everything saves by itself: on this device within half a second, in Google Drive one to two seconds later. After a crash, a power cut or lost internet, the next opening here sends what was missing.</p>
                  <p className="note">To open at once, this browser also keeps your simulated market, settings, drawings and replays until you sign out. Your real trades, the journal and everything about your broker are not part of that copy.</p>
                  {save && <p className={'note save-now ' + save.tone} role="status"><span className={'dot ' + save.tone} aria-hidden="true" /> {save.tip}</p>}</>
                : storageKind === 'drive'
                ? <p className="note">In your Google Drive: My Drive › your folder › NIFTY_Terminal › NIFTY_Terminal_Data (one row per saved item). This device keeps a copy for speed. Any device that opens the terminal inside Claude gets the same data. <a href={DRIVE.sheetUrl} target="_blank" rel="noreferrer">Open it in Google Drive</a></p>
                : <p className="note">{storageKind === 'local' ? 'On this device, inside this browser. ' : 'Only in memory (browser storage is blocked). Data will be lost when you close the page. '}Open the terminal inside Claude to save to Google Drive and use it on any device.</p>}
              <h3>Backup</h3>
              <p className="note">One file with all saved data: download it (or copy it, where downloads are blocked), or restore from it. The current data is kept as a backup copy before a restore.</p>
              <div className="row-gap">
                <button className="btn" onClick={onExport}>Download backup</button>
                <button className="btn" onClick={() => { void onCopy().then(ok => setCopied(ok ? 'Backup copied. Paste it into a text file to keep it.' : 'Could not copy here.')); }}>Copy backup</button>
                <label className={'btn file-btn' + (following ? ' off' : '')} title={follows ? 'This market runs on another device. Take it over first.' : following ? 'Google Drive has not answered yet.' : undefined}>Restore from backup<input type="file" accept="application/json,.json" disabled={following} onChange={e => { const f = e.target.files?.[0]; if (f) onImport(f); }} /></label>
              </div>
              {copied && <p className="note" role="status">{copied}</p>}
            </>)}
            {tab === 'account' && account && <AccountTab account={account} />}
            {tab === 'diagnostics' && (<>
              <h3>Calculation self-check</h3>
              <p className="note">The calculation core must reproduce the numbers in the approved design. {checks.filter(c => c.ok).length}/{checks.length} correct.</p>
              <div className="table-box">
                <table>
                  <thead><tr><th scope="col">Check</th><th scope="col">Expected</th><th scope="col">Result</th><th scope="col"><span className="sr">Status</span></th></tr></thead>
                  <tbody>{checks.map(c => <tr key={c.what}><th scope="row">{c.what}</th><td className="mono">{c.expected}</td><td className="mono">{c.got}</td><td className={c.ok ? 'up' : 'down'}>{c.ok ? '✓' : '✕'}</td></tr>)}</tbody>
                </table>
              </div>
              <p className="note">App version {APP_VERSION}.</p>
            </>)}
          </div>
        </div>
      </div>
    </div>
  );
}
