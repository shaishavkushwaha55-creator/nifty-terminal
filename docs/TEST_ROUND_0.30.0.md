# Test round of 0.30.0 and 0.30.1 (22 Dec 2026)

The terminal was used like a person uses it, in a browser, on a test copy (own server, own accounts, no real user's data), as: a new player, a Retail trader, a Market Maker, a Hedge Fund, a Big Player, the three control roles and the Master; up to four signed-in people at the same time, with bots; on a laptop (1366×768), a large monitor (1920×1080) and two phones (412×915, 360×740; phone-size windows with touch, not real phones). Then what was found was changed, and the same test was done again.

Severity: **A** wrong money or prices, or data in danger; **B** something could not be done; **C** confusing; **D** looks.
Found and changed: 52. A: 13, B: 6, C: 25, D: 8.

| # | Where, as whom | Problem | Severity | Change | Tested again |
|---|---|---|---|---|---|
| 1 | Ranking + strip, every player | ranking, own result and "where the money went" never moved after opening the market ("no trade", 0.00%): the server forgot the ranking's version between two requests | A | version is part of the saved market (bv) | arena2 ok |
| 2 | Chart, SIM and MULTI, market closed | "Market closed · Open now" lay behind the favourites bar: button could not be clicked | B | the note sits below the bar | arena2, sim1 ok |
| 3 | Master without a role | top bar showed "Paper ₹5,00,000" though he has no account there | C | hidden | arena2 ok |
| 4 | Desk | old message ("Program started…") stayed | C | goes after 8 s | arena2 ok |
| 5 | End of a competition | only a toast; nothing said what to do next | C | results open by themselves, button Results in the strip | arena2 ok |
| 6 | Record | "less than 1 market days", same date twice, US date | D | fixed | arena2 ok |
| 7 | Master Control | table lines out of step; form crowded | D | fixed | seen on the screen |
| 8 | SIM + replay account | after a part was sold by hand, target/stop still had the full lots: the exit would sell more than held and open a new short | A | exits are cut to what is held | paper.test |
| 9 | SIM + replay account | target/stop was added to an order that only closes | A | only for newly opened lots | paper.test |
| 10 | SIM balance | balance did not subtract charges (P&L did) | A | balance after charges | paper.test |
| 11 | SIM | two waiting buy orders could spend the same money (balance below zero) | A | waiting orders reserve their money; checked again at the fill | paper.test |
| 12 | SIM | futures charges not counted | A | Zerodha futures rates | paper.test, openpnl.test |
| 13 | SIM | Exit also cancelled another waiting entry order of the contract | C | only the position's own target/stop | paper.test |
| 14 | SIM | buying back a sold option was refused without cash | B | allowed | paper.test |
| 15 | Trade panel, any market | alert popups lay over CE/PE, Buy/Sell and Lots until closed: no order possible | B | popups lie over the old candles on the left of the chart | arena3 ok |
| 16 | Chart | trade with a premium stop: patch showed another SL (30 points) and rang "SL hit" while the trade was open and in profit | C | patch SL/TP = NIFTY level of the premium stop/target | patch.test, arena3 ok |
| 17 | Chart | closed trades covered the chart to 15:15, labels on top of each other | C | closed trade = small box from entry to exit with its ₹; labels move apart; the chart can be dragged through them | arena3 ok |
| 18 | Chart | same contract bought again within a minute took over the old closed patch | C | new patch | patch.test |
| 19 | Ticket, Positions, Journal | futures: "Premium/NIFTY level" choice and "prem" for a price | C | price, points | seen on the screen |
| 20 | Market, competition | a few dozen lots moved NIFTY 40–69 points in 3 seconds without news (thin book, mostly just after 09:15) | A | patient orders always within 20 and 45 points, a book collected before the open: largest step without news 15–20 | measured over 40 market days |
| 21 | Offline | chart said "MULTI LIVE" and "No trading now LIVE" without a connection | C | "Reconnecting…", "No connection" | arena5 ok |
| 22 | Expiry day, competition | options were settled at the start of the last minute, not at 15:30: a move in the last minute was missing in the result | A | settled at the last step of the day | arena.host.test |
| 23 | Master Control › Activity | entries said "joined" without who; US and Indian dates mixed | C | the player's name, role and capital; "22 Dec, 07:37" everywhere | gatekeeper4.test |
| 24 | Ranking after a role change | rank 1 for somebody without a trade in the new role | C | rank and trades count only for the present role | arena.host.test |
| 25 | Player taken out of the competition | kept a balance on screen and got no message | C | message, balance hidden | arena2 ok |
| 26 | Role name | "Market Lab" is also the name of a screen | D | "Market Lab Controller" | seen on the screen |
| 27 | Phone, top bar | % change cut off next to the competition sign | D | the % leaves room for the price | layout phone ok |
| 28 | SIM paused, part of a trade sold | entry line and live monitor kept the old lots and ₹ until Play | A | redrawn at every fill | sim1 ok |
| 29 | Trade opened late in a minute | prices from before the fill counted as "SL hit" on the patch | C | only prices after the fill count | patch.test, sim1 ok |
| 30 | Popups of closed trades | stayed for ever, covered the Journal review and the closed note | C | gone after 10 s; Journal: one popup at the bottom right | pop ok |
| 31 | Same contract bought again at the same minute and price | drawn into the old trade's box | C | every position has its own number | patch.test, paper.test |
| 32 | Laptop 1366×768, chart | drawing buttons squashed; Undo, Redo, Hide and Delete below the edge, no sign that one can scroll | B | all buttons fit | layout laptop ok |
| 33 | Phone, Settings and Master Control | sections Account and Diagnostics, and half of the Competition page, lay right of the screen | B | tabs in two lines, page fits | layout phone, small ok |
| 34 | Phone, chart | newest candles and the entry label behind the favourites bar | C | the candles stay below the bar | layout phone ok |
| 35 | Phone, live monitor; Object tree | contract cut off ("L 24,10…"), the SL of a patch cut off | C | shorter bar; names on two lines | layout phone ok |
| 36 | Chart, time axis | the start of a day had no date on most days (only when it fell on a regular step) | C | the first candle of every day carries its date | seen at 7 zoom levels |
| 37 | Multiplayer (older kind, live now), Settings | changing any setting (theme, colours, an overlay) put the SIM capital on the screen of the competition: ₹5,00,000 became ₹10,00,000 | A | the SIM capital goes only to SIM | cap ok (gatekeeper 3 and 4) |
| 38 | Multiplayer, Settings › Simulation | "Start new market" was offered there and replaced the player's own SIM market with all its trades | A | not offered in Multiplayer and in a replay | cap ok |
| 39 | SIM, Settings › Simulation | the question before a new market did not say that trades, drawings and the Journal go | C | says it, with the number of trades and "Download backup" | cap ok |
| 40 | Chart, closed trades | "TP hit 09:45" printed next to the tag that says the same; another trade's box lay over the ₹ | D | one tag, on top | seen on the screen |
| 41 | SIM account saved by an older version | could still hold targets and stops for more lots than are left | A | put right when it is opened | paper.test |
| 42 | Multiplayer, chart | Footprint ("no flow data"), X-ray and a delta of "+0" were shown though a shared market has no such data | C | not shown there | flow ok |
| 43 | Multiplayer, side panel | tab "Cup" said nothing to a newcomer | C | "Ranking" | arena1 ok |
| 44 | Registration after the update | the first plan left it open for everybody who finds the public website: strangers could fill the owner's Drive and Google quota | A | closed until the Master opens it; one code is enough: an invite code, or the code of the competition | gatekeeper4.test, reg ok |
| 45 | Join window | "LIVE" and "not started yet" at the same time in the first seconds | C | "market day 1" | seen on the screen |
| 46 | Master Control | number of players in the head stayed as it was when the window was opened | D | read again with every section | reg ok |
| 47 | Two competitions at once (the older kind and a new one) | after a new one started, MULTI opened it on a reload although the player had trades in the older one, and nothing said how to get back | C | the device stays where the player was; a click on MULTI opens the choice | oldv4 ok |
| 48 | Position numbers, two devices with different versions | an older version drops the counter; two trades could get the same number | C | goes on after the highest number | paper.test |
| 49 | Alerts, several trades closed quickly | up to five popups covered half the chart | D | at most three; the bell keeps all | pop, alerts ok |
| 50 | Desk of a special role; Master Control; Settings › Account; Exit and Cancel | the answer to a button ("Close your positions first", "Player removed") or the question ("Remove…?") stood at the other end of the page: with ten players or on a phone nothing seemed to happen | B | next to the button, or fixed at the top of the window | say ok (0.30.1) |
| 51 | Refusals everywhere | looked like an ordinary grey remark | D | red | seen (0.30.1) |
| 52 | Order book | own waiting orders were not marked | C | underlined | arena8 ok (0.30.1) |

## What the test names mean

- Names ending in `.test`: automatic tests in `tests/` (they run with every release).
- arena1 to arena8, sim1, pop, cap, cross, rail, flow, reg, oldv4, say, layout: tests that click, type and trade in a real browser and compare the screen with numbers worked out separately. They need Google Chrome and a stand-in for Google's server, and are kept outside this folder.

## What was measured

- 28 trades worked out by hand with Zerodha's rates typed into the test itself (15 in a competition, 13 in SIM): entry, exit, result and balance equal. Part exit, adding to a position, target, stop, NIFTY-level stop, sold option, futures long and short, a stop entry, an order larger than the balance.
- The competition part again on the released 0.30.1, eight times: 121 closed trades, every closing balance equal to the hand calculation to the rupee. (In one more run the test script read the wrong line, because neither target nor stop was reached in three minutes; worked out by hand, the app's balance was right there too. The script now closes such a trade itself.)
- The 5-minute checklist of the handover report, step by step on 0.30.1 with a copy of the server version that is live today: 9 checks of 9.
- 30 minutes of competition with four signed-in users and bots: 432 comparisons, the same price on all four every time; no minute without volume (least 21 lots, middle 150), largest one-minute candle 26 points; the longest wait between two steps on a screen 9.1 seconds; memory steady at 51 to 53 MB.
- Five years of history: no candle whose high is below its open or close, no low above, no minute without volume; every larger timeframe equals the minutes inside it.
- Update of the server from version 3 to 4 in the middle of a running competition, and back: the same market and the same money.

## Not tested

- Google's real answer times with the new competitions (version 4 is not on Google yet), and more than four people in browsers at once.
- Real phones, Safari and Firefox (Chrome only).
- The REAL market (Kite is not connected).
