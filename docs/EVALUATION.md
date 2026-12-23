# MAARG: full evaluation (21 Dec 2026, app 0.15.0)

How this was checked: the live site (signed in, read only), a test copy driven by a browser on a PC-size and a phone-size screen, a speed test at 1x / 3,600x / 18,000x, the code (154 unit tests, about 7,000 lines in the main files), and your Trading System notes (01_Trading_System.md).
Labels: **Fact** = measured or seen; **Inference** = follows from facts; **Opinion** = my judgement.

## 1. Ratings

| Area | Score | Why (short) |
|---|---|---|
| UI/UX and visual design | 6 / 10 | Clean and consistent, but space is wasted on toolbars, the side tabs are cut, the top bar wraps on smaller screens and the phone shows the chart only in the lower half. Identity is pleasant but not yet distinctive. |
| Charting | 6.5 / 10 | Strong drawing set (patches, Fib, Gann Box, templates, magnet, favourites, folders, undo/redo, Ctrl snap). Missing: two charts side by side (HTF + execution TF), a drawing settings window, visibility per timeframe. |
| Trading functionality | 6 / 10 | Paper orders, brackets by NIFTY level, chain, risk lots, auto patches, alerts. NIFTY-level stops fire late in fast moves (see 3.1). Kite not connected yet (planned). |
| Risk management | 6.5 / 10 | Lots by ₹ risk and balance, ₹ RR after theta and charges, break-even win rate, open risk, alerts. No daily guardrails (max loss / max trades in a day). |
| Options analytics | 5 / 10 | Chain shows LTP and delta only. Premium projections exist inside patches. No theta / gamma / vega / IV view, no premium-over-time curve. Time to expiry ignores nights and weekends (see 3.2). |
| Simulator and replay | 7 / 10 | Order-book engine with bots, Market Lab, 5+ years of 1-minute history, NSE holidays, 1x to 18,000x, resume. Clearly labelled "Simulated market. Not real NIFTY data." No Bar Replay from a chosen date yet. |
| Performance | 8 / 10 | Fact: 60 frames/s and 16–19% main-thread load at 3,600x and 18,000x, no long tasks while running; 0.5 MB single file. Memory 130–170 MB (5 years of 1-minute candles). |
| Customization | 6 / 10 | Templates, favourites, magnet modes, panel resize/minimize/hide, alert settings. No saved layouts, no own shortcuts, no per-tool style defaults. |
| Data persistence and multi-device sync | 6.5 / 10 | Own login, Google Sheet storage, autosave, one device runs the market, live sync, backups. Fact: the live site still runs Darbaan v1, so live sync is off ("Live sync: update needed"). Polling gives 2–4 s delay. |
| Technical architecture and scalability | 7 / 10 | Typed core (engine, patch, alerts, storage) with 154 unit tests and a data-source plug for Kite. App.tsx carries too many jobs; browser tests live outside the repo; no automatic tests on GitHub. |

**Overall: 6.5 / 10.** Opinion: the core (simulator, patch model, risk maths, storage) is stronger than the shell around it (layout, phone, multi-chart, analytics views). The next gains come from making existing parts work better together, not from more buttons.

## 2. What is missing, weak, redundant or too complicated

### UI and layout (Fact unless marked)
- Desktop chart toolbar takes two rows; the second row is half empty (1440 px screen).
- Side panel tabs are cut ("Sta…") at 1440 px.
- On your own screen (about 1210 px wide, with an 8-digit paper balance) the top bar wraps: the bell and settings go to a second row.
- Phone (412 px): the chart starts 458 px down a 915 px screen, below a 3-row top bar, the banner and a 4-row chart toolbar; the chart is 355 × 319 px.
- Redundant: "Sim Lab" and "Data" tabs in the top bar are disabled placeholders; the tagline takes top-bar width on every screen.

### Charting
- One chart at a time. Your system reads Weekly/H4 for bias and context and a lower timeframe for execution (01_Trading_System.md, sections 3 and 5). Switching the timeframe back and forth loses the picture (Inference).
- No drawing settings window (colour, width, text, exact coordinates, visibility per timeframe).
- Indicators beyond Volume / VWAP / X-ray: **not needed** for your system (it uses PDA, market structure and candle science, no indicators). Adding RSI/MACD would be clutter (Opinion).

### Trading and risk
- 3.1 (below): stops/targets at a NIFTY level can fire late.
- No daily guardrails. Your journal already has "Revenge", "FOMO", "Risk Error" and "Rule Violation"; a daily max loss / max trades check would stop those before they happen (Inference). Your limits are not written in your notes, so they must be your numbers.

### Options analytics
- Chain: no theta, gamma, vega or IV columns.
- No view of how the premium of your patch's contract decays from now to the patch end.

### Sync and architecture
- Darbaan v2 not deployed (Fact), so live sync is off on the real site.
- Google Apps Script limits (Fact, Google quotas page): 30 simultaneous executions per user, 6 minutes per execution. With 2–3 devices polling every 2.5 s this is far from the limit (Inference).
- Browser tests and the speed test are not in the repo, so they cannot be re-run from your PC.

## 3. Calculation and projection errors

### 3.1 NIFTY-level stops and targets fire late (Fact)
The candle's high and low are built from every trade inside a 3-second step, but paper orders are checked only against the step's last price. So NIFTY can touch your stop on the chart (and the patch says "SL hit") while the paper stop fills only later, at a worse or better price. Seen in today's tests: "P2 · SL hit" alert, paper stop filled minutes later.
**Fix:** check NIFTY-level stops and targets against every price traded inside the step, like a real SL-M order that triggers on any trade.

### 3.2 No time decay over nights and weekends (Fact)
Time to expiry counts trading minutes only (375 per day, 252 days a year). An option held from Friday 15:29 to Monday 09:15 loses no time value in the sim; in the real market weekly options lose a noticeable part of their time value over a weekend (Inference from how weekly premiums behave). Intraday patches are almost unaffected; overnight patches and multi-day projections show too little decay.
**Fix:** count part of the non-trading time in the time to expiry (a weight for nights and weekends), keeping the same yearly volatility.

### Checked and fine
- Lots = the smaller of the risk limit and the balance limit, without charges and slippage (your rule).
- ₹ RR = TP ₹ ÷ SL ₹ after theta (your rule); risk lots use the premium at the SL level at the patch end.
- Win rate on TP/SL-closed trades and R in NIFTY points in the journal (matches your notes).

## 4. Roadmap (each item through your 5 questions)

| # | Change | Real problem? | Better decisions / workflow? | Already elsewhere? | Complexity | Decision |
|---|---|---|---|---|---|---|
| 1 | Stops/targets trigger on every trade in the step (0.15.1) | Yes (3.1) | Yes: execution matches the chart and alerts | No | Small | **Now** |
| 2 | Layout and density pass: one-row chart toolbar, top bar that never wraps, side tabs that fit, placeholders removed, phone layout with the chart first (0.16.0) | Yes (section 2) | Yes: more chart, less hunting | No | Medium | **Now** |
| 3 | Two charts side by side: HTF context + execution TF, same drawings and market (0.17.0) | Yes (your W/H4 → LTF process) | Yes | No | Large | **Next** |
| 4 | Options view: theta / gamma / vega / IV in the chain, premium-decay curve for a patch | Yes | Yes for an option buyer | Partly (patch ₹) | Medium | Next |
| 5 | Night and weekend decay in the option model | Yes (3.2) | Yes for overnight trades | No | Medium (touches prices everywhere) | Next, with your OK |
| 6 | Daily guardrails: max loss and max trades per day, warning + confirm (off until you set your numbers) | Yes | Yes | No | Small | Needs your numbers |
| 7 | Browser tests in the repo + automatic unit tests on GitHub; split App.tsx into smaller parts | Yes (safety of future changes) | Indirect | No | Medium | Later |
| 8 | Drawing settings window (style, text, coordinates, visibility per timeframe) | Yes | Yes | No | Medium–large | Later |
| 9 | Saved layouts and your own shortcuts | Partly | Some | Partly | Medium | Later |
| 10 | Bar Replay from a chosen date; real history | Yes | Yes | No | Large; real data needs Kite | After Kite |
| — | More indicators (RSI, MACD…) | No for your system | No | — | — | **Drop** |
| — | Floating/dockable panels everywhere | Small | Small | Resize/minimize/hide exist | Large | **Drop** |
| — | Decorative effects | No | No | — | — | **Drop** |

## 5. What you need to do
- Deploy Darbaan 2.1 (server/Code.gs, steps in docs/SETUP.md) so live sync works on the real site.
- Tell me your daily limits (max loss ₹ and max trades) if you want item 6.

## 6. Progress since this evaluation
- 0.44.0 (the same document, Multiplayer): NAS100 in competitions, and competitions that follow the real market's hours. Facts, measured over ten markets of 20 days: 1.01 times the 3 million contracts on average (single days 0.89 to 1.26; the first days are 6 to 26% too busy, because the bots begin without a position), a middle day's range of 1.17%, a spread of 1 point, about 2,500 contracts at each of the best prices, and no rupee or contract appears from nowhere. A move cannot be followed for profit: what it goes on is at most about one point after costs, at any holding time. A NIFTY competition stayed trade for trade the same. Different from your text, with the reason: (1) the rate, the lot and the margin are fixed for the whole competition, because a change in the middle would change the result of trades that are already open; commission and contracts a day can be changed. (2) Roles have 50 times the capital they have in NIFTY: NAS100 trades about 50 times as much money as our NIFTY futures, and with ₹10 crore a Big institution would be a small retail account there. You can change it in the form. (3) A competition with real hours has real opening times but simulated prices. Real live prices for all players would need a distribution licence of the exchange (about $2,170 a month and $35 a player); for your own screen alone there are cheaper ways, see the report of 23 December.
- 0.43.0 (your document of 22 Dec, 16:01, sections 3, 4, 6 and 7): NAS100 as a second market in SIM. Facts, measured: 400 simulated days have an average range of 1.24 to 1.29%, and after a move the price goes on as often as it turns; the average volume of 20 days lies between 0.95 and 1.06 of 3 million contracts in 24 markets (single days 0.6 to 1.6), and a day counted trade by trade, 3,052,696 contracts, equals its volume bars; the bid and the ask are 1.3 points apart on average; the first candle of 6 and 9 March 2026 stands at 20:00 and 19:00 in Kolkata and at 9:30 in New York, and no candle changes with the time zone; 1 lot from 27,900 to 27,950 gives $50.00 = ₹4,617.50. NIFTY passes all its earlier tests. One thing is not as in your text: "the rate is fixed when the Sim session starts" is kept for the whole life of a SIM market, because that market goes on over many days; you can change it while nothing is open. What stays an opinion: with ₹5,00,000 and 5% margin at most 3.8 lots fit, so a 40-point stop risks about ₹14,000 and your range of ₹20,000 to 30,000 needs a stop of 60 points or more, or more capital.
- 0.42.0 (your document of 23 Dec, 00:27, section 3): the volume of the real market and a deep order book. Facts, measured: a competition day trades about 42,000 futures lots (₹6,600 crore) and ₹33,500 crore of option premium; one day counted trade by trade, 45,093 futures lots and 4.57 crore option lots, came to exactly what the market itself and its candles said, nobody traded with himself and no rupee appeared; 20 prices hold about 700 futures lots a side, 500 and more 98% of the time; 100 lots fill within five prices in 94% of the cases, the rest 0.2 seconds later; the server needs about 0.05 ms for 3 seconds of market. Found on the way and changed: (1) in SIM the price drifted: after a move of 40 minutes it went on for 5 points on average in the old market, and 15 in the first version of the new one, because the market maker could get stuck with its position; now it is 2 ± 2, no memory. (2) Nights moved NIFTY more than the option prices assume. An at-the-money straddle bought and sold a day later earned 25% of its premium on average in SIM and 17% in competitions. That taught the wrong lesson to an option buyer. With smaller nights it is 10% and 8%. (3) Option trades no longer push NIFTY: options trade five times as much money as futures, and passing even a part of it on to the futures would have made them the larger of the two. Not changed, your decision: the last 8 to 10% need about 20 to 25% higher volatility in the option prices, which makes every option dearer (the real India VIX also stands above what NIFTY then moves, most of the time); and the capital and limits of the roles, because in the deeper market a role moves NIFTY about a third less:

  | Role | Most lots now | It moves NIFTY, before | Now | Proposed lots | It would move | Proposed capital |
  |---|---|---|---|---|---|---|
  | Big Player | 500 | 26 points | 18 | 750 | 26 | ₹15 crore (now 10) |
  | Hedge Fund | 800 | 39 | 27 | 1,200 | 41 | ₹37.5 crore (now 25) |
  | Market Maker | 300 | 17 | 11 | 450 | 16 | ₹15 crore (now 10) |
  | Volatility, Event, Market Lab | 100 | 7 | 4 | 150 | 6 | ₹3 crore (now 2) |

  (All lots bought or sold with one market order, 120 markets each; `lab/roles.lab.ts`. Retail stays at ₹5 lakh.)
- 0.41.0 (your document of 23 Dec, 00:27, section 4): charges. Fact, what was wrong: of your five suspicions one was true, brokerage on every part of an order. It was charged for each part of an exit, and for both sides each time. Measured: a 300-lot exit over 20 minutes (TWAP) paid ₹8,122 too much, a 300-lot iceberg ₹2,271, a 100-lot limit order ₹613, one lot nothing. The rates, the sides, the value they are counted on and the GST were already those of your table: one lot 25,500 → 25,550 cost ₹986 before as well. Fact: ₹830 of these ₹986 are STT, 0.05% of the whole contract; that is why futures look expensive for small moves, and it is the same at Zerodha. Added to your text: charges leave the balance when the order fills, so the ranking of a competition is right in every moment.
- 0.40.0 (your document of 23 Dec, 00:27, sections 1 and 2): the patch and TP/SL are two choices. Fact, the cause of the jump: on the server version that runs now the app itself put a stretched side back 0.03 seconds after you let go, because that server cannot change the target of an open trade and the old rule was "the patch is the order"; in SIM the same rule placed a real order from every stretch. No price update or refresh was involved. Added to your text: (1) "Trade this patch" has two ticks for target and stop, both off, so a plan can still bring its orders along; (2) the monitor says "no live SL", because a stop that is only drawn protects nothing; (3) a live side dropped beyond the price goes back to its order, otherwise the patch would show a stop that does not exist. Opinion: for an option buyer the SL switch belongs on right after the fill; the trade without it is what your rules call an Execution Failure.
- 0.39.0 (your document of 22 Dec, 16:01, section 5): time zone selector. Everything inside the terminal still counts in the market's own minutes; the zone is applied only where a time is written, so it cannot move a candle, a session or an order. Fact: checked by comparing all candles and prices before and after a change.
- 0.38.0 (your document of 22 Dec, 16:36, section 6): sounds. Changed on purpose against the text: several events in one moment make one sound, and a sound that matters also silences the button beside it; margin warning and square-off belong to the group Trades, because they are about your money. The sets are your choice in the settings instead of mine in the code.
- 0.37.0 (your document of 22 Dec, 17:30, section 4): the advanced panel. Changed on purpose against the text: (1) "Cancel everything" leaves the targets and stops of open positions, and these cannot be paused, because a position without its stop is what your rules call an Execution Failure; (2) icebergs, ladders, TWAP and VWAP only for futures, because options have no order book in this market; (3) when you take a role back the positions stay as you asked, but the role's capital is not there for new trades: the player can only close, then the Retail account starts; (4) TWAP and VWAP end at 15:30. Fact: every number of the estimate is measured, not assumed (60 markets against the same market without the order). Opinion: for a Hedge Fund the TWAP is the best tool here (300 lots cost 4 points instead of 8); an iceberg at the best price is cheapest, but it fills only when the market comes to it (87 to 94% within half an hour).
- 0.36.0 (your document of 22 Dec, 17:30, sections 1 to 3; your document of 16:36, sections 4 and 5; your messages of 17:49 and 18:00): faster liquidity providers, orders that go on until they are filled, exits, order flow candles and heatmap. **Why orders came in badly (Fact, 300 orders of 3 players in the lab):** (1) the screens were about 3 seconds behind and Google needs 1.5 to 2.7 seconds for an answer; (2) the market makers renewed their prices only every 3 seconds, so a player who came second found an empty book; (3) an order larger than 10 to 20% of the volume of the last 5 minutes was refused, and in a quiet minute that is fewer lots than anybody wants to trade: that was your message "This is too large for the market now". (2) and (3) are solved; (1) is Google's speed and needs another server. Changed on purpose against the text: the market makers are back in 0.2 seconds, but large orders still move the price (100 lots cost 3.2 points): with a book that never gives way, a Big Player would have no effect. Found on the way: other players could see roles in the ranking and names in announcements, although your documents say they are hidden; now they are, until the end. Opinion: the heatmap shows where orders wait, not where price will go; in this market it helps to choose exits, it is not an entry signal.
- 0.34.0 (your requests of 22 Dec, 16:01, sections 1 and 2): Bar Replay forms every candle tick by tick, and every timeframe stands at the same moment with its unfinished candle. Fact: the movement inside a minute is made, not recorded; open, high, low, close and volume of each minute are exact. Opinion: use it to train patience and entries at the candle's close; do not measure an edge with what happens inside one minute.
- 0.35.0 (your document of 22 Dec, 16:36, sections 1 to 3): futures patch, target and stop from the entry line. Changed on purpose against the text: (1) one target and one stop for the whole position instead of one pair for each entry, because several pairs on one average price cannot be read on a chart and could close more than is held; (2) a stop may stand beyond the entry (your point about locking a profit), so "wrong side" is only what the price has already crossed; (3) a trade that is closed leaves the chart completely, with a setting to show the boxes again. Fact: margin of a futures lot in SIM is shown but not blocked yet. Opinion: the lines are faster than the panel for moving a stop; the panel is better for exact prices.
- 0.33.1 (your request of 22 Dec, 16:20): the button Open market / Close market for all players, any day limit or none. Fact: the server could do this already, but it was called Pause and hidden in Master Control. Also: two open tabs of the terminal no longer overwrite each other.
- 0.33.0 (your requests of 22 Dec, 15:09 to 15:35): saving within half a second on the device and right after in Google Drive, with everything that follows from it (crash, no internet, two devices, signing out); invite codes in Settings with a link; MULTI opens the new kind of competition. Fact: Darbaan 4 is live since 15:31, so competitions start and end at any hour. Opinion: straight to Google every half second would have been the wrong way: Google needs one to two seconds per save and all players share one server.
- 0.32.0: customizable indicators, chart settings and templates, timeframes, saved layouts, shortcuts, panel side, quick buy buttons and the missing TradingView tools (the requests of 21 Dec 2026 that had been postponed or left out). Opinion: indicators and 55 drawing tools do not make a setup better; use the few your system needs, and hide the rest from the favourites bar.
- 0.30.0: competitions with a live market that the players move (roles, capital, limits, a closed circle of money; needs Darbaan 4), registration with one code, and a full test round as nine kinds of user (`docs/TEST_ROUND_0.30.0.md`, `docs/SCREEN_REVIEW.md`). Serious mistakes of earlier versions that it found: a target or stop kept the full number of lots after a part exit and then opened a position the other way; the balance left out the charges; in Multiplayer any changed setting put the SIM capital on the screen, and "Start new market" replaced the own SIM market. Lesson: earlier tests checked each feature in its own market; the mistakes were where two of them meet (part exit and bracket, settings and Multiplayer).
- 0.15.1: 3.1 fixed (stops/targets see every trade, checked every step). Also found and fixed: option IV depended on how often prices were read.
- 0.15.2: found and fixed: live sync reloaded everything in its first seconds and restarted the market device (Darbaan 2.1).
- 0.16.0: roadmap #2 (layout and density) done: one-row chart toolbar down to ~1210 px, top bar never wraps, side tabs fit, placeholders removed, phone chart at 190 px instead of 458 px.
- 0.17.0: roadmap #3 done: two charts, side by side or stacked, each with its own timeframe; same market, drawings and tools.
- 0.17.1: crosshair shown on both charts; draggable border between them. Found and fixed: a device that had just opened wrote its old settings back over a newer change.
- 0.18.0: roadmap #8 done: drawing settings window (Style, Text, Coordinates, Visibility per timeframe; Save as default per tool).
- 0.19.0: roadmap #4 done: chain for any expiry with Δ / IV / Θ / Γ / Vega; a patch shows its premium over time at TP, entry and SL.
- 0.19.1: roadmap #5 done, 3.2 fixed: each night (or weekend) before expiry counts as 67 session minutes (0.18 of a session, measured from the sim's own overnight gaps); options now open lower after a night with NIFTY unchanged.
- 0.20.0 (your request of 21 Dec): several users on Darbaan 3: invite-code sign-up with a required display name, each user's own tab and market, Master Control (players, activity, sign out, disable, reset, rename, invites); nobody can sign the owner out; per-account lock-outs. Also found and fixed: a save read every document of the tab (now column A only), the 2-second market position was written to the sheet (now the cache), a tab could not grow past 1,000 rows, a signed-out device did not notice until its next save.
- 0.21.0: Multiplayer market part 1: one simulated NIFTY for everyone, made by the gatekeeper on the real IST clock with the same engine, sent only up to now; SIM / MULTI switch, board, Master Control → Multiplayer. Trading (fills on the gatekeeper), P&L and the Top 3 come in 0.21.1.
- 0.21.1: Multiplayer trading: fills on the gatekeeper with the terminal's own option model and account code (moved into pricing.ts and paper.ts, Sim unchanged), stops played while players are away, Top 3 and rank by equity after charges, standings in Master Control.
- 0.22.0: roadmap #6 done: daily limits (max loss, max trades; ask or block), off until you set your numbers.
- 0.23.0: TradingView chart workflow: Ctrl+C / Ctrl+V and Clone for drawings and patches (a copied patch is a new plan, never linked to a trade), typed timeframes ("15" Enter, "4h", "D").
- 0.29.0: chart tools, mouse and keys compared with TradingView's own chart one action at a time and rebuilt to work the same way (drag without selecting, resize by any side, points on candles, copy by Ctrl + drag, arrow keys, menus, axis tags, touch). Two leftovers without a function removed: the grey band on a clicked candle and the "Go live" buttons that never showed. Left out on purpose: inverted / log / percent scale, brush, ellipse, channels, pitchforks.
- 0.28.0: setup testing: replay trades in the Journal, one-click CL1 / CL2 / CL3 and rules marks where the trade closes, automatic R from the planned stop, reviews synced live between devices.
- 0.27.1: a following screen shows the other device's real state and can no longer move its own copy of the market (found in the live check after live sync was switched on).
- 0.27.0: Bar Replay in SIM and MULTI (section 1 said "No Bar Replay from a chosen date yet"): any past candle, own practice account and drawings, nothing from the future, orders played minute by minute. The gatekeeper (version 3) is live since 22 Dec, so live sync, Master Control and Multiplayer work on the real site.
- 0.26.3: fixed: typing in Settings, Master Control, Custom RR and text size lost letters (your report). Earlier tests filled boxes in one go and could not see it; a letter-by-letter typing test of all boxes is part of the checks now.
- 0.26.2: fixed: Google's editor could not save the Multiplayer gatekeeper file (class fields); it is now built as ES2017, with a test.
- 0.26.1: REAL / SIM / MULTI always visible, with a Markets window that says what each needs (the hidden MULTI switch was a design mistake: you could not know the mode existed).
- 0.26.0: UI polish from screenshots and measurements (not decoration): one P&L for an open position everywhere, sticky side-panel tabs, phone toolbar / favourites bar / monitor / top bar fixed; fixed a settings sync bug (a quick change back was not saved to Drive).
- 0.25.0: journal breakdown by entry type (CL1/CL2/CL3), rules followed and mistakes, with the 95% range of each win rate and a "few trades" mark under 30; MULTI badge in Multiplayer; fixed: the journal scrolled sideways on phones.
- 0.24.0: drawing workflow part 2: Stay in drawing mode, label position (Left/Center/Right, Above/On line/Below), quick measure (Shift + click). Parallel channel and trend-line stats left out (little use for PDA / structure / Gann Box; the measure covers swing size).
