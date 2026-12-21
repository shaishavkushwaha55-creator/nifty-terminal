# MAARG

*Khoji ko maarg mil jayega.* (The seeker will find the path.)

MAARG is the name of this terminal since 20 Dec 2026 (formerly "NIFTY Terminal v3"). The folder, the GitHub link, the Drive folder and saved data keep their old names, so nothing had to move.

Personal NIFTY 50 option-trading terminal. Built by Claude. App version 0.15.0 (21 Dec 2026): patch alerts at the trading system's levels (entry, Gann 0.5, halfway to SL, TP, SL, time up) with pop-ups, sound, desktop notifications, a log behind the bell and an optional market pause. 0.14.0: live sync between devices (needs Darbaan v2), mini live monitor, magnet and favourite stars in the drawing rail, Ctrl snaps a patch to your trade's entry, patches no longer shrink when dragged on 1h/4h. 0.13.1: where the market got to inside a patch. 0.13.0: trades and patches as one system: candle countdown, entry line with live P&L for every open position, a patch made (or linked) for every option fill, ₹-RR targets, lots by risk in the ticket, free patch sizing, panel resize/minimize, hide, and candles that light up inside a patch. Before: the Long/Short patch (0.12.0), Fib retracement and Gann Box (0.11.0), TradingView-style drawing (0.10.0: magnet with Ctrl/Shift, templates, favourites bar, text on drawings, multi-select, foldable folders), drawing tools Stage 1 (0.9.0), Paper journal (0.8.0), paper trading (0.7.0), own website with your own sign-in (0.6.0), new name MAARG (0.6.1).
v2 (`..\NIFTY_SIM_v2`) is untouched and still works on its own.
Plan: Claude Doc "NIFTY Terminal: development plan". Design: canvas "NIFTY Terminal: Phase 0 wireframes".

## How to open (any device): your own website
- Open your terminal website in any browser, on any device: https://shaishavkushwaha55-creator.github.io/nifty-terminal/ . Claude is not needed to use it.
- Code: https://github.com/shaishavkushwaha55-creator/nifty-terminal (public; the site is served from its `docs/` folder). Gatekeeper: Apps Script project "NIFTY Terminal Gatekeeper" in the Google account that owns NIFTY_Terminal_Data, deployment "Gatekeeper v1" (link in `src/core/storage/gatewayConfig.ts`).
- Sign in with your own user ID and password. The device then remembers only the sign-in; it keeps no terminal data. Settings › Account lists the signed-in devices and can sign out one or all of them, or change the password.
- Data path: website → your gatekeeper (Google Apps Script running inside your Google account, `server/Code.gs`) → the spreadsheet NIFTY_Terminal_Data in your Google Drive. The gatekeeper checks the sign-in on every request. It uses the same rows as before, so no data had to move.
- Security: the password is never stored, only a salted, repeated SHA-256 fingerprint inside your Apps Script. 5 wrong tries lock sign-in for 15 minutes. First setup and a forgotten password need a setup code that only you can see in your Apps Script editor. A device unused for 180 days is signed out. The website code is public on GitHub but holds no passwords, keys or data.
- One device runs the market at a time. A second device shows "This market is running on another device" and can take it over; the gatekeeper then refuses market saves from the first device, which stops within one save (about 5 seconds).
- Setup steps: `docs/SETUP.md`.

## How to open inside Claude (older way, still works)
- Open the terminal inside Claude: https://claude.ai/artifact/Dr1n11PNwDZUJgWknxnzvY (private to your Claude account). Works on any computer or phone where you are signed in to Claude. The first time, Claude asks to let the page use Google Sheets: choose Allow.
- Your data is saved in your Google Drive: My Drive › your folder › NIFTY_Terminal › NIFTY_Terminal_Data (a spreadsheet, one row per saved item). Everything saves by itself: to Google Drive every 5 seconds (Google allows about 60 writes a minute), at once on Pause or a Market Lab change, and when the page closes. This device also keeps a copy for speed; on opening, the newer copy wins.
- One device runs the market at a time. Opening it on a second device shows "This market is running on another device" with a button to take it over there.
- The seed never changes unless you start a new market yourself (Settings › Simulation), so the 5-year chart stays exactly the same everywhere. A test pins reference prices of the default seed's history so a code change cannot quietly alter it.

## How to open on this PC only (offline)
1. Double-click `Start Terminal.bat`.
2. A black window opens (the local server) and the browser opens `http://localhost:51800/`.
3. Keep the black window open while you use the terminal. Close it to stop.

Only this computer can open that address. No Node.js and no admin rights are needed.
If the local server cannot start, the batch file opens the offline version instead.
`Start Terminal Offline.bat` opens `dist\index.html` directly. Data saved there is kept separately from the local-server version, and Google Drive sign-in (Release 2) will not work there. Use `Start Terminal.bat` as the normal way.

## Paper trading (side panel → Trade)
- Order ticket: CE / PE / FUT, expiry, strike, Buy / Sell, lots (65 per lot), Market / Limit / Stop orders. Optional bracket: target and stop on the premium, or on NIFTY levels; when one side fills, the other is cancelled.
- Click any CE or PE price in the Option Chain to open the ticket for that strike.
- Positions with live P&L (rupees and points) and an Exit button; open orders with Cancel; closed trades with entry, exit, points and rupees, before or after charges (the "After charges" switch is saved in your settings).
- Charges: Zerodha's option rates (`src/core/calc/charges.ts`), counted for each closed piece as one buy and one sell order. Futures charges are not counted yet, and the panel says so.
- Option buys need paper cash (starting capital from Settings, plus booked P&L, minus premium in open buys). Margin for option selling and futures is not blocked yet.
- Orders can only be placed while the live market is open, and only on the device that runs the market.
- The paper account (positions, orders, closed trades) is saved with the market in Google Drive after every order and fill, so every device shows the same account. Closed trades are kept for the Paper journal, which comes next.

## Paper journal (top bar → Journal)
- Every closed paper trade appears automatically, newest first, with premium points, net rupees (before or after charges), NIFTY points in the trade's direction, R and your verdict.
- Numbers: trades and reviewed count, win rate, net P&L and charges paid, average win and loss, profit factor, rupees per trade, longest losing streak (red above your limit of 3), and R from NIFTY points.
- Review of each trade in your Trade Analysis Order: Bias, Market Objective (Origin PDA → Target PDA), HTF PDA, Market Structure, Context, PDA Hierarchy, HTF Friction, Gann Box, Entry (CL1 · ST, CL2 · ST + Re, CL3 · ST + 2Re), planned SL in NIFTY points, Risk, Execution, Outcome, Learning; Rules followed (your Win rule then labels it: Valid win, Valid but unsuccessful, Profitable but the rule change is not validated, Rule violation); Loss category; Psychology (observable behaviour); Notes; Reviewed.
- Each review is its own row in Google Drive (`journal/paper/<seed>-<market start>/<trade>`), so a review written on the phone never overwrites the market running on the PC. Reviews save 0.7 s after typing stops.
- R = NIFTY points gained in the trade's direction ÷ planned SL in NIFTY points. NIFTY levels are recorded from app 0.8.0; older trades show "not recorded".
- Download CSV: every trade with its review, oldest first, for Google Sheets or Excel.

## Drawing tools (left of the chart) and Objects (side panel)
- Tools: Trend line, Ray, Arrow, Horizontal line, Horizontal ray, Vertical line, Rectangle (zone), Text, Price range (points, % and bars). Two-point tools: drag, or click the first point and then the second. After one drawing the cursor comes back (like TradingView).
- Every point is anchored to time and price (the global minute g, not a bar number), so a drawing made on 5m sits at the same time on 1m, 15m, 1h, 4h, D, W and M.
- Magnet on: points snap to the nearest open, high, low or close.
- Select a drawing to move it (drag its body) or reshape it (drag a round handle). The bar above the chart sets colour, width, dashed, zone fill, text, lock and delete; new drawings use the last style.
- Keys: Delete removes the selected drawing, Esc cancels or deselects, Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) undo and redo, Alt+T trend line, Alt+H horizontal line, Alt+V vertical line. Double-click a text to edit it. The eye button hides all drawings.
- Long position / Short position (the approved patch, design "Patch ki poori jaankari" and "Real desk"): one click puts a patch on the chart: entry where you click, SL 30 points away, TP = SL × your RR, end today 15:15 (after 15:00: 30 minutes, at most 15:29). Handles: entry (right edge, also moves the end), TP and SL at the start (also move the start) and at the end (also move the end); drag the body to move it. TP stays on the profit side and SL on the loss side; a patch stays inside one session (overnight comes with BTST in the planner). Names P1, P2, … Saved to Drive like drawings (Object tree, folders, hide, lock, timeframes).
  - Contract: the strike last clicked in the option chain (CE for Long, PE for Short), else the default: current expiry ATM of the entry, Long → CE buy, Short → PE buy (dashed chip). Change strike, CE/PE, Buy/Sell and expiry in the panel, or go back to the default.
  - On the chart (selected): TP and SL labels with NIFTY points, net ₹ P&L and the time it is counted at, entry chip (contract, lots, ₹ RR, AUTO/MANUAL/POSITION), average TP/SL time lines, the time ruler, and entry/TP/SL on the price axis. Not selected: light colours and a small tag (P1, ⚠ when ₹ RR is below your RR, "idea" when not IN).
  - Click a patch: the details panel (beside the patch): entry/TP/SL with premiums; lots = the smaller of the risk limit (loss at SL by the patch end, without charges, within your maximum) and the balance limit, −/+ to set them yourself (MANUAL, Auto to go back), locked to your paper position if you hold that contract (POSITION); loss band against your ₹ range with warnings; 1-lot risk, money needed, orders split by the freeze limit (1,800 qty); ₹ at TP and SL with premium and theta; ₹ RR against your RR; Greeks at entry; average time to TP and SL, chance TP or SL is hit inside the patch, TP-first chance; premium table at +10 min, +30 min, +1 hour, patch end and 15:30 for NIFTY flat, at TP and at SL; IN trade switch; contract and note; RR (1:1, 1:2, 1:3, custom) and charges in P&L.
  - Model (SIM): the simulator's own option model (the same as the option chain), today's IV with the strike skew, time to expiry in trading minutes, Zerodha charges. Times: NIFTY as a random walk without direction, σ from the last 20 days of 1-minute bars. Estimates, not a guarantee. A patch is a plan, not an order.
- Patch alerts (0.15.0). Every patch is watched from its start to its end, on every device (a device that follows the market rings too). The levels are the trading system's: Entry reached (entry not filled yet), Back at entry, Gann 0.5 (middle of TP and SL; before the entry it says "missed move check"), Halfway to SL (50% of entry to SL), TP hit and SL hit (first touch on 1-minute bars, the same as the patch's water levels), Time up (an IN patch ended without TP or SL). Near TP at a set % is there but off by default. A level rings again only after NIFTY moved away from it by a quarter of entry-to-SL (at least 5 points) and came back; TP, SL, entry and time up ring once. Opening the page, making, moving or resizing a patch rings nothing old; a patch made for a fill rings from the fill. How it shows: a pop-up at the top right (TP, SL and warnings stay until closed, others go after 10 s; click opens the patch), a sound (TP rises, SL falls twice, levels ping; the browser allows sound after the first click on the page), desktop notifications while the terminal is in the background (Settings → Alerts → Allow), and the bell in the top bar with the session's log. The bell on a patch turns only that patch off. Settings → Alerts: which alerts, Near TP %, sound and volume with test buttons, desktop notifications, and "Pause the market on an alert" (off by default; on TP or SL, or on every alert; only the device that runs the market pauses).
- Live sync between devices (0.14.0, needs the gatekeeper Darbaan v2): every 2.5 s (15 s in the background) each device asks the gatekeeper what changed and takes it. The device that runs the market is the primary: Play, Pause, speed, Market Lab and paper trades happen there, and it writes where it is (sim/live) every 2 s while playing. Every other device follows: its chart keeps moving with the same candles (same seed + same actions + same steps), a few seconds behind, with the same positions; the banner says "Following the market on … live". Drawings, patches, templates and settings (not the layout, which is per device) can be changed on any device and appear on the others within a few seconds. If two devices change the same drawing, the later save wins; a drawing you are dragging is not touched by the other device until you let go. With the old gatekeeper (v1) live sync switches itself off ("Live sync: update needed") and everything works as before.
- Mini live monitor (0.14.0, design "Panel: mini live monitor"): a small box in a chart corner (away from an open patch panel) with every IN patch: contract and lots, a bar from SL to TP with a dot for NIFTY now, "62% → TP" / "TP hit" / "entry pending · X pts", live ₹ (your position's ₹ after estimated charges, or the model's for a manual IN patch), ⚠ when the ₹ RR is below yours; total ₹ and open risk at the top. ▾ makes it a small pill; click a row to open that patch.
- Drawing rail (0.14.0): Magnet button with a menu (off, weak, strong; a W or S on the button), like TradingView; the top-bar magnet button is gone (the right-click menu still has it). Each tool shows a star on hover: star it to put it on the floating favourites bar, which comes back if it was closed.
- Ctrl while moving or making a patch (0.14.0): its entry snaps to an open trade's entry line when within 12 px. Without Ctrl, movement is free. (Press Ctrl after you start dragging; Ctrl + click on a drawing selects it.)
- Patches move by whole minutes as one piece, so their length never changes when dragged (before, on 1h and 4h, the shorter last candle of the day made them shrink).
- One truth for a trade (0.13.0): the paper position. Its entry line, its patch and (next) its monitoring all read it.
  - Entry line: every open position gets a thin blue line at the NIFTY level where it was entered (quantity-weighted if you added), from the entry candle to the right edge, with the contract, lots, average price, NIFTY points moved in your favour and live ₹ (after estimated charges when "Charges in P&L" is on), and its level on the price axis. It is not a drawing: it goes away when the position closes.
  - Patch for every option fill: a new position gets a patch from its fill (entry = NIFTY at the fill, SL = the bracket's NIFTY stop or 30 points, TP = the bracket's NIFTY target or the TP that gives your ₹ RR). "Trade this patch" fills the ticket from a patch (contract, lots for the risk as of now, NIFTY target and stop); its fill then links to that patch and moves the patch's entry to the fill, so no second patch is made. While the position is open the patch is IN and in POSITION mode (lots locked, entry premium = your real average), Delete waits until it is closed; when it closes the patch is marked closed. Only the device running the market does this, after the drawings have loaded, so nothing is made twice. Futures get the entry line only (the patch model is for options).
  - RR is in ₹ (your rule): new and trade patches get the TP for your ₹ RR after theta and charges. For an option buyer this is usually not 2× the SL distance in points; the RR card shows both.
  - Ticket: with a stop (premium or NIFTY level) the ticket shows the lots for your risk range (premium stop: exact; NIFTY stop: the contract repriced at that level by 15:15 or by the patch end) with a Use button.
  - Patches stretch freely: any size, any time, over several sessions (times then show the date). Only TP stays on the profit side and SL on the loss side of the entry. A sixth handle moves the entry and the start together.
  - Patch panel: drag its inner edge to resize, – to minimize to one line (contract, lots, TP ₹, SL ₹, RR), ▢ to expand; size and state are kept. Hide hides only the drawing (the trade, numbers, entry line and monitoring stay); show it again from the panel or the Objects tab. Break-even win rate at the patch's ₹ replaces the old chance line; the random-walk numbers stay, labelled as a baseline without edge.
  - Where the market got to (0.13.1, replaces the 0.13.0 candle glow): after price trades at the entry (at once for a position), a step line in the TP zone and one in the SL zone rise to the furthest NIFTY has gone that way, with a soft fill from the entry that is brighter near the level ("water level"), and "max 72%" when selected. While the patch runs: a dashed now-line through it, NIFTY now to the patch end, a glowing dot and "62% → TP" (or SL). The first of TP or SL to trade decides the patch (by 1-minute bars): that line lights up with "TP hit 11:56" / "SL hit …" (amber if both in one minute), the rest of the patch dims, and the tag says TP ✓ or SL ✗. Before the entry trades nothing fills and the panel says "Entry pending". The panel has the same as a bar (SL side, TP side, white dot = now) and one line of text.
- Candle countdown: under the last price on the price axis, the time left in the forming candle of the chosen timeframe (sim clock, candles from 09:15; 1m to 4h and D). Hidden when the market is closed or the chart shows history. W and M have none.
- Settings → General → Risk and RR: minimum and maximum loss at SL (default ₹20,000–30,000), your RR, charges in P&L.
- Fib retracement (Alt+F): like TradingView, 1 is the first point you click and 0 the second; levels 0, 0.236, 0.382, 0.5, 0.618, 0.786, 1 and 1.618 (1.272, 2, 2.618, −0.272, −0.618 ready but off). Each level shows its value and price. Background, Extend right, Reverse.
- Gann Box: price levels and time levels at 0, 0.25, 0.382, 0.5, 0.618, 0.75, 1 from the first point to the second, labels on all four sides, four corner handles, Background, Reverse (price levels).
- Levels… (Fib and Gann Box): turn each level on or off, change its value (e.g. 0.705) and colour, add or remove levels, one colour for all, reset. One Save is one undo step. Templates keep the levels, Reverse and Extend, so "My Fib" draws with your levels every time. When zoomed out, a level label that would sit on another is skipped.
- Magnet (button above the chart, or right-click menu): Off → Weak (snaps to open/high/low/close only within 12 px) → Strong (always snaps). Hold Ctrl while drawing or moving a point to flip it for that moment (Off/Weak ↔ Strong, Strong → Off), like TradingView. Hold Shift to keep a trend line, ray or arrow level, upright or at 45°.
- Rectangle: four corner handles; "Extend right" carries the zone to the right edge (good for FVG and OB). "Add text" puts a label on any drawing; the label also shows in the Objects list.
- Templates (★ in the tool rail): starter templates FVG, OB, Liquidity, Swing High, Swing Low; "Template ▾" on a selected drawing applies one or saves its style as a new template. Star tools and templates to put them on the floating favourites bar; drag the bar by its grip; × hides it. Saved to Drive (`drawings/presets`, bar in settings), so the phone shows the same.
- Several drawings: Ctrl+click adds or removes one; Ctrl + drag (left or right mouse button) on empty chart selects every drawing the box touches (no right-click menu after a right-drag). Then drag one to move all, set colour/width/dashed for all, Lock/Unlock all, Delete all, or Group… into a new folder. Ctrl+Z undoes the whole step.
- Objects tab: every drawing with hide, lock and settings (rename, folder, delete, and which timeframes it shows on: any set of 1m…M, or All / this TF and higher / only this TF). Folders (e.g. "Weekly PDA", "H4 Context") hide or lock everything inside; deleting a folder keeps its drawings. ▾/▸ folds a folder. Drag a row onto a folder (or onto "Not in a folder"); if the row is selected, all selected rows move. Ctrl+click rows to select several, "Group selected" makes a folder from them; clicking a folder name selects everything in it.
- Saved to Google Drive one row per drawing (`drawings/sim/<market>/<id>`, folders in `…/folders`), 0.7 s after a change. Not under `sim/`, so drawings made on a phone are kept while the PC runs the market. Sim and (later) Real drawings are separate.
- Stage 2 (planned): Gann Box, Fib retracement, your presets (FVG, OB, Swing High/Low, Liquidity), templates and a favourites bar.

## 5 years of history (any seed)
- Every simulated market opens with just over 5 years of 1-minute candles (1,310 trading days, from late Nov 2021) and one more year of daily candles before that, so D, W and M show about 6 years and every intraday timeframe shows 5 years.
- The history comes from a statistical model (`src/core/sim/history.ts`), not from the bots: it builds in under a second for any seed. The live market after 27 Nov 2026 is made by the bots.
- It has market regimes (trend up, trend down, range, volatile, lasting days to weeks), day types (trend, range, reversal, news), opening gaps (some fill during the day), sudden moves with volume spikes, U-shaped intraday volume, and busier expiry days (last 90 minutes).
- Expiry days follow the real NIFTY rule: Thursday until 28 Aug 2025, Tuesday from 2 Sep 2025, the trading day before on a holiday.
- The calendar has the real NSE trading holidays for 2021–2026 (from NSE circulars, including late additions such as 15 Jan 2026), so those days have no candles. 2027 is provisional until NSE publishes its list (`src/core/sim/nseHolidays.ts`).
- Checked over 8 seeds: typical daily move 0.87–1.03 %, gaps above 0.5 % on 8–12 % of days, biggest fall from a high 20–37 %. These are model numbers, not NIFTY data.

## Market Lab (side panel → Market Lab)
- The live market is made by bots: market makers (liquidity), hedge funds and sharks (stop hunts, traps, icebergs, trading ahead of news), Big Players (institutions working large buy or sell programs for 30–120 minutes, VWAP-style, sometimes a block at the open), retail traders (chasing moves, breakout stops) and noise.
- Sliders set each group's strength from 0 % to 200 %. News and flash moves can be Off, Rare, Real or Frequent.
- Real is a model estimate, not measured NIFTY data: minor news about 1.5 times a day, big news about once every 12 trading days (sometimes the hedge fund learns of it a few minutes early), flash moves about once every 8 trading days.
- Make it happen now: big news up or down, flash move up or down, Big Player buy or sell program, stop hunt up or down.
- Market events: public events (open, news, flash moves, stop cascades) always; hidden moves (hunts, icebergs, Big Player programs, liquidity changes) only with X-ray on. On the chart: N news, F flash move, O open.
- Every change and command is saved with the exact engine step, so the same market comes back after a reload. A market saved before 0.4.0 keeps its past; smart bots start from where it stopped.

## How the simulated market runs
- It opens at real-time speed (1x: a 1-minute candle takes 1 real minute) every time you open the terminal, from exactly where you left it, and keeps running until you press Pause.
- It does not run while the terminal is closed.
- Next to the Play/Pause button a badge shows the state: LIVE (green, pulsing), PAUSED (amber) or CLOSED, with the sim time to the second. The button shows what it will do (▶ Play or ❚❚ Pause).
- Market hours are like NIFTY: 09:15 to 15:30 on trading days, no weekends or holidays, and each new day opens with a gap.
- At 15:30 it shows "Market closed", waits a short pause (10 s by default, Settings → Simulation, 0 allowed), then opens the next session at 09:15. "Open now" skips the pause.
- Speeds: 1x (real), 5x, 10x, 60x, 300x, 3,600x, 18,000x. At 1x the price moves every 3 seconds (the engine runs 20 steps per minute).
- The sim keeps correct time even when its browser tab is in the background; the screen just updates less often there.

## What R1 contains
| Part | Files | What it does |
|---|---|---|
| Local server | `serve.ps1`, `Start Terminal.bat` | Serves `dist` at a fixed localhost address (needed for Google sign-in later) |
| Chart | `src/chart/Chart.ts`, `themes.ts` | Drag to pan, wheel zoom at the cursor, drag the price axis to scale, drag the time axis to change bar width, double-click an axis to reset, pinch zoom, crosshair, magnet, volume, VWAP, footprint, X-ray. 8 timeframes. 4 themes plus custom colours. Drawing layer: 13 tools (Fib retracement, Gann Box, Long and Short position patch included), magnet Off/Weak/Strong with Ctrl and Shift, multi-select and area select |
| App shell | `src/app/*` | English UI: top bar, chart toolbar, simulator controls, option chain, simulation panel, status bar, right-click menu, settings |
| Layout | `src/app/App.tsx`, `src/app/Splitter.tsx` | Resizable side panel, hide/show panel, full screen chart, chart height on phones |
| Settings | `src/app/SettingsDialog.tsx` | Paper capital (default ₹5,00,000, editable), theme and colours, new sim market, backup and restore, diagnostics |
| Storage | `src/core/storage/*` | Every saved item is a versioned document. Old versions are upgraded by migrations, with a backup copy kept first. Data from a newer app version is never overwritten |
| Sim clock | `src/core/data/SimSource.ts` | Real-time clock, speeds, market close and next session, resume from the saved seed and step count |
| Engine, market, calculations | `src/core/sim/*`, `src/core/calc/*` | From Phase 1, unchanged |

## Where data is saved
- Website (and `Start Terminal.bat`, which now shows the same sign-in page): only Google Drive, through your gatekeeper. Nothing but the sign-in is kept in the browser.
- Inside Claude: Google Drive through Claude's Sheets connector, plus a copy in the browser. Same spreadsheet, so both ways show the same market.
- Settings save 0.4 s after a change. The sim saves every 15 s while playing, on Pause, on +1 min, and when the page is closed.
- Settings are now version 2 (the old saved speed was dropped because the sim always opens at real-time speed). Version 1 data is upgraded automatically and a backup copy is kept.
- Backup: Settings → Data & Backup → Download backup or Copy backup (one JSON file). Restore keeps a copy of the current data first.
- Zerodha secrets will never be saved in the browser or on Drive.

## Chart scrolling
- Scroll freely both ways: past the latest candle until the screen is blank, and back to the oldest candle.
- While the latest candle is on screen the chart moves with new candles and keeps the empty space you chose on the right. Live (or right-click → Go to live, or Alt+R) brings back the normal view.

## Layout
- Drag the bar between the chart and the side panel to make either wider. Double-click the bar to reset. Arrow keys work when the bar is focused.
- The side-panel button in the chart toolbar hides the panel for a full-width chart, and shows it again.
- Full screen chart: the button at the right of the chart toolbar, or Shift+F. Esc or Shift+F to leave. Opening Settings leaves full screen.
- On narrow screens (phones) the side panel goes below the chart, and the bar under the chart changes the chart height.
- Right-click → Reset layout restores the default sizes. All sizes are saved.

## Shortcuts
- Alt+R: reset chart view
- Shift+F: full screen chart
- Right-click on the chart: reset view, copy price, go to live, magnet, chart settings
- Esc: close a menu or dialog

## Tests
- `tests/engine.parity.test.ts`: v2 and v3 produce identical output for the same seed.
- `tests/calc.test.ts`: all numbers of the approved P1 and P3 patches.
- `tests/simsource.test.ts`: data plug, resume from saved steps, editable capital, chart feed, real-time speed, background-tab timing, market close and next session, a 160-day saved world, the per-second clock.
- `tests/storage.test.ts`: defaults, save and load, migration with backup (including settings v1 → v2), newer-version protection, backup export and import.
- `tests/history.test.ts`: NSE holidays and holiday-shifted expiries, 5-year coverage, same seed = same history, history ends where the live market starts, daily move size, gaps, trends both ways, U-shaped volume, expiry-day behaviour, the expiry rule.
- `tests/lab.test.ts`: smart bots for 10 days without broken numbers, Big Player programs per day, news pace, Off switches, exact replay of Market Lab changes and commands, busy bots, upgrade of an old saved market.
- `tests/engine.parity.test.ts` now compares event kinds and times with v2 (the messages are in English now); with smart mode off the bots behave exactly as in v2.
- `tests/sync.test.ts`: Google Drive rows, large documents split over cells, two devices (newer copy wins), the one-device lock, plain-language errors.
- `tests/history.test.ts` also pins reference prices of seed 20261220's history.
- `tests/gatekeeper.test.ts` (with `tests/gasMock.ts`, stand-ins for Google's services): setup code, password never stored, 15-minute lock after 5 wrong tries, no data without a device pass, sign out one/all devices, password change and reset, 180-day sign-out, reading the rows saved inside Claude, safe splitting of big documents, only the market-running device may change the market, three devices opening one market and a take-over.
- `tests/paper.test.ts`: market fill at the ask, closed-trade record with points, rupees and Zerodha charges (long and short), futures without charges, brackets on premium and on NIFTY levels, limit and cancel, refusals in plain English, save after orders and fills, the account restored after a reload on another device, old saved markets without an account.
- `tests/engine.parity.test.ts` compares v2's paper-account fields exactly; v3's new closed-trade fields are left out of that comparison.
- `tests/journal.test.ts`: win rate, net, averages, profit factor, charges; losing streak in time order; R from NIFTY points (long/short, CE/PE); the Win rule labels; CSV quoting; one row per review and reviews from two devices both kept; NIFTY levels on closed trades; signed numbers without "+-0.00".
- `tests/drawings.test.ts`: a point drawn on 1m keeps its time on 5m, 15m, 1h and D, and in the empty space after the last bar; segment distance and rays; add/change/remove with undo and redo, a drag as one undo step; folders hide, lock and keep drawings when deleted; timeframe visibility; names; one row per drawing from two devices.
- `tests/drawings.test.ts` (0.10.0): weak/strong/off magnet, Shift to level/upright/45°, rectangle resize from all four corners, changing or grouping several drawings in one undo step, area-select boxes, label in the name, starter templates.
- `tests/alerts.test.ts` (0.15.0, 19 tests): the levels (Gann 0.5 = middle of TP and SL, halfway = 50% of entry to SL, re-arm distance); nothing rings for the past on opening; a plan rings Entry reached once then TP once and nothing after; an IN trade rings halfway to SL, back at entry from either side, Gann 0.5 toward TP, halfway again and SL, in order; a level rings again only after the re-arm distance; a jump of many minutes misses nothing; a muted patch is silent and unmuting does not ring the past; moving a patch across the price rings nothing; time up only for IN patches; switched-off types and Near TP; short patches; a following device rings the same alerts; the SL that closes the position still rings; opening the position or switching IN does not repeat the entry; a patch that arrives late rings from its fill but not from before the device started watching.
- Browser test 0.15.0 (21 Dec 2026, test copy, PC + phone): nothing rings on opening; a paper trade with a NIFTY target and stop: PC and phone both show "Gann 0.5 crossed toward TP", "Back at entry", "Halfway to SL", "SL hit" (phone within 0.3–2.8 s of the PC); sound notes played on both; the bell shows "4 new", its log lists them with time, text and levels; clicking a pop-up opens its patch; a reload rings nothing old; Settings → Alerts lists the 8 types; the patch bell turns off and on and is saved with the patch; "Pause on TP or SL" paused the market within 3 s of the SL and the clock stayed still; pop-ups fit a 412 px phone. Live sync and trade tests of 0.14.0 run again: all pass. No page errors.
- `tests/gatekeeper.test.ts` (0.14.0): "changes" lists changed documents once each with the newest copy and removals; a full reload is asked for when the short list does not reach back; a phone sees the PC's drawing in one round and the PC does not see its own write; the later save wins between devices; an old gatekeeper switches live sync off.
- Browser test 0.14.0 (21 Dec 2026, test copy, PC + phone): the phone shows "Following the market … live" and its clock moves with the PC at 60x (about 1.5 s behind); PC drawing on the phone in 4.3 s, phone drawing on the PC in 3.6 s; a paper trade on the PC: its patch on the phone in 3.6 s, its position and the mini monitor there too; a timeframe change reaches the phone in 2.2 s; magnet menu; star a tool and the closed favourites bar comes back; a 1h patch dragged 892 minutes keeps its length; Ctrl puts a new patch's entry exactly on the trade's entry (24,109) while without Ctrl it stays free (24,104.68). No page errors.
- `tests/patch.test.ts` (0.13.1): patch progress (waits for the entry, furthest reach both ways, first of TP/SL decides, later candles ignored, now share, a position starts at once, both in one minute).
- `tests/patch.test.ts` (0.13.0): a held position uses its real average; break-even win rate; which patch a trade is; auto patch points from a bracket; trades ↔ patches sync (make once, link a pending patch and move its entry to the fill, mark closed, ignore futures); TP for a ₹ RR; free handles and the sixth handle.
- Browser test 0.13.0 (21 Dec 2026, test copy): ticket lots by risk (10 lots, Use) → buy → patch P1 made from the fill (SL from the bracket, ₹ RR 2.00) with POSITION, real average, IN locked and Delete off; minimize, expand, resize (384 → 504 px); hide and show; exit → P1 closed; Long patch at the current NIFTY → Trade this patch → ticket 10 lots with the same risk as its suggestion → fill linked to P2 (no third patch, entry moved to the fill); phone sees the same and makes nothing extra; candle glow checked on screenshots. No page errors.
- `tests/patch.test.ts` (0.12.0): the approved design's P1 numbers (entry premium ₹160.75, SL premium at patch end ₹149.90, lots 42 by risk / 22 by balance, 41 lots held = POSITION, average times 144 and 82 min, 78% decided, +₹59,016 at TP, −₹28,568 at SL, theta ₹198 per 10 min, delta −0.452, gamma 0.00085) and P3 (18 lots by balance, risk ₹19,913, below the range); manual lots and charges off; default contract; new patch points; handles keep TP/SL on their sides and the patch inside one session; names; sigma without the overnight jumps.
- Browser test 0.12.0 (21 Dec 2026, test copy): Short patch with the default ATM PE, panel numbers, IN trade, lots +1 = MANUAL and back to AUTO, close; chain CE click → Long patch with that strike; entry handle drag changes entry and end (end stops at 15:29), Ctrl+Z; Object tree names; Settings risk section; phone shows both patches and opens the panel. No page errors.
- `tests/drawings.test.ts` (0.11.0): Fib prices (1 at the first point, 0 at the second, 1.618 beyond, Reverse), Gann Box prices and times, default levels like TradingView, own levels kept, names, templates keep levels and Reverse as copies.
- Browser test 0.11.0 (20 Dec 2026): Alt+F, Fib from a low to a high, click on a level selects it, Levels… (hide 0.236, 0.786 → 0.705) saved and undone in one step, Reverse, Extend right (click at the far right selects it), template "My Fib" saved with its levels and drawn again, Gann Box with corner resize and a time level hidden, area select of all three, same on 15m, phone shows the same names. No page errors.
- Browser test 0.10.0 (20 Dec 2026): magnet cycle, strong snap to a candle price, Ctrl turns snapping off for one click, Shift keeps a trend line level, zone extend + label + corner resize, save and apply a template, star → favourites bar, draw from the bar, move the bar, Ctrl+click two drawings → colour both → Group, Ctrl+left-drag selects 5, Ctrl+right-drag selects 3 with no menu, Delete 5 and undo, fold a folder, drag a row into a folder, and the phone shows the same templates, favourites and drawings.
- Browser test (20 Dec 2026): all 9 tools with the mouse, select, Delete, undo/redo, moving a zone, pan and zoom unchanged, folder hide/show/lock, timeframe visibility on 15m/1h, hide all, and the same 9 drawings and folder on a phone.
- Result on 20 Dec 2026: 106/106 pass. A browser test with two separate devices against a local copy of the gatekeeper passed too (setup, wrong code, wrong password, same market on both, take-over stopped the first device after 7 seconds, Account tab). Settings → Diagnostics repeats the 13 calculation checks inside the browser.

## Changing the code (needs Node.js)
```
npm install
npm test          # all tests
npm run dev       # live in the browser
npm run build     # rebuilds dist\index.html
```
`node_modules` is not kept here because it is large. `npm install` brings it back.

## Next releases
R2 Google Drive sync (done: own website + own sign-in through a gatekeeper in your Google account; the Claude connector way still works), R3 sim realism (done so far: 5-year history with regimes, gaps, expiry days; Market Lab done; replay of past days comes with R4), R4 replay, paper trading and journal, R5 options planner with the approved Long/Short patch (patch and details panel done in 0.12.0; mini monitor and alerts next, then the dock planner), risk monitor and alerts. Kite after the subscription. Mobile later.

## Honesty
The simulator teaches mechanics. It does not give an edge, and sim P&L is not proof of an edge.
All sim data is synthetic and is always labelled SIM.
