# Setting up your terminal website (one time)

Done on 20 Dec 2026. Website: https://shaishavkushwaha55-creator.github.io/nifty-terminal/
If you are signed in to several Google accounts in one browser, Google's permission window may open the wrong account and show "Sorry, unable to open the file". The permission is usually saved anyway: try the step again.

You need: your Google account (the one with the NIFTY_Terminal folder) and this repository.
Time: about 10 minutes.

## 1. Create the gatekeeper
1. Open https://script.google.com and click **New project**.
2. Click the title "Untitled project" and rename it **NIFTY Terminal Gatekeeper**.
3. In the editor, select everything in `Code.gs` and delete it.
4. Paste the whole content of `server/Code.gs` from this repository. Press **Ctrl+S**.
   Then **Project Settings** (gear) → tick **Show "appsscript.json" manifest file in editor** → open appsscript.json in the editor, paste `server/appsscript.json`, save. It limits the script to one permission, Google Sheets. Without it Google also asks for "Display and run third-party web content in prompts and sidebars", which the gatekeeper does not use (done on 22 Dec 2026 in the running project).
5. At the top, next to **Run**, choose the function **setup**, then click **Run**.
6. Google asks for permission: **Review permissions** → choose your account → "Google hasn't verified this app" → **Advanced** → **Go to NIFTY Terminal Gatekeeper (unsafe)** → **Allow**.
   This warning appears for every private script you write yourself. The script only opens your NIFTY_Terminal_Data spreadsheet.
7. The **Execution log** shows `YOUR SETUP CODE: 123456`. It is valid for 30 minutes. If it expires, run **setup** again.

## 2. Put the gatekeeper online
1. Click **Deploy** → **New deployment**.
2. Click the gear next to "Select type" → **Web app**.
3. Execute as: **Me**. Who has access: **Anyone**.
4. Click **Deploy**, then copy the **Web app URL** (it ends with `/exec`).
   "Anyone" only means the website can reach it; nothing is given out without your password.

## 3. First sign-in
1. Open the terminal website.
2. If it asks for the gatekeeper link, paste the Web app URL.
3. Type the setup code, choose a user ID and a password, and click **Create sign-in**.

On every other device: open the website and sign in with the same user ID and password.

## Later
- Forgot the password: run **setup** again in the Apps Script editor and use the new code on the sign-in page ("Forgot password or first time here?"). This signs every device out.
- If the gatekeeper code changes: paste the new `server/Code.gs`, save, then **Deploy** → **Manage deployments** → the deployment whose Web app URL is the website's link (`AKfycbzJ2-3swmQ…`; the project also has an older one called "Gatekeeper v1" that nothing uses) → pencil → Version: **New version** → **Deploy**. The link stays the same.
- "An error occurred" in Manage deployments: the code was not saved (look for a red "ParseError" message), or the browser is signed in to several Google accounts and another one is active. Save first; use the Google account that owns the project.


## Darbaan 4 (app 0.30.0): competitions with a live market, registration with one code
Done on 22 Dec 2026 at 15:31 (Google's version 5 of the project, deployment "MAARG website (gatekeeper 4)"; build 71bb9ffa5d95d79b, with many removals in one request for app 0.33.0). The way back is Google's version 4 of 22 Dec 2026, 2:46 AM (gatekeeper 3). After the click on Deploy, Google's computers still answered with the older version now and then for about a minute.
1. Open the Apps Script project "NIFTY Terminal Gatekeeper" in the Google account that owns it (in the address bar: `/u/1/`).
2. In Code.gs select everything (Ctrl+A) and paste the whole new server/Code.gs (about 332,000 characters; also on the website at docs/Code.gs.txt). Save (Ctrl+S) and wait until "Unsaved changes" is gone.
3. Deploy → Manage deployments → the deployment whose URL starts with `AKfycbzJ2-3swmQ` → pencil → Version: New version → Deploy. The Web app link stays the same.
4. Refresh the terminal. Master Control now has the sections Competition, Accounts, Activity and Registration.
- Nothing moves: accounts, passwords, signed-in devices, data and a running competition of the older kind stay as they are (tested: the same requests to version 3 and version 4 on the same data give the same market and the same money; the one difference is that a target or stop shrinks with a part exit).
- Registration is closed for people without a code until you open it (Master Control → Registration).
- The way back: Manage deployments → pencil → choose the previous version → Deploy. Tested on a copy: version 3 works on with the data that version 4 has used; competitions of the new kind wait until version 4 is back.
- New tab in the spreadsheet: "_arena" (the state of the competition, saved about once a minute, and the records of finished ones).

## Update to Darbaan v2 (live sync, app 0.14.0)
1. Open your Apps Script project "NIFTY Terminal Gatekeeper" (the Google account that owns it).
2. In Code.gs select everything (Ctrl+A) and paste the new Code.gs (server/Code.gs, version 2). Save (Ctrl+S).
3. Deploy → Manage deployments → the deployment whose URL starts with `AKfycbzJ2-3swmQ` (the website's link, not "Gatekeeper v1") → pencil → Version: New version → Deploy. The Web app link stays the same.
4. Refresh the terminal on every device. The status bar shows "Live sync".

## Darbaan 2.1 (app 0.15.2)
Same steps as Darbaan v2 above, with the new server/Code.gs. It fixes a reload of everything in the first seconds of live sync. If you never deployed v2, deploy this one directly.

## Darbaan 3 with the Multiplayer market (app 0.21.0)
Same steps as Darbaan v2 above. server/Code.gs is now one bigger file (about 134,000 characters): the gatekeeper and, after it, the Multiplayer code (made from the terminal's own engine, option model and account code). Select everything in the editor's Code.gs and paste the whole new file. Nothing else to set up: start the market from Master Control → Multiplayer.
- The tab "_market" keeps the market's days (one row per trading day, about 30,000 characters each) and each player's Multiplayer account (one row each).
- If you paste only an older Code.gs, the terminal works as before and the MULTI switch does not appear.

## Darbaan 3 (app 0.20.0): friends, Master Control
Same steps as Darbaan v2 above, with the new server/Code.gs (version 3). If you never deployed v2 or 2.1, deploy this one directly: it includes them.
- Your data does not move: it stays in the first tab. Your signed-in devices stay signed in (they move to the new layout on the first request).
- New: friends sign up with an invite code. Each one gets a tab "u_…" in the same spreadsheet with only their own data. A tab "_activity" keeps the activity log (the last 5,000 events).
- Master Control (the shield button in the top bar, only on your account): players, activity, sign out, disable, reset a password, rename, invite codes.
- Nobody can sign you out, disable you or change your password. Wrong passwords lock only the account they were typed for (15 minutes), and never a device that is already signed in.
- Limits (Google, consumer account): 30 requests at the same moment and 50,000 Properties reads/writes a day for the whole gatekeeper. A device that is open uses almost no Properties reads (it is remembered for 6 hours), so the 30 requests are the limit: about 25 people at once, 16 when everybody lets SIM run, 20 in one competition on Google, 41 in one on the live server (measured with one page of each kind and worked out from there, December 2026).
- Forgot your owner password: run **setup** in the editor, then on the sign-in page "Owner: first-time setup or forgotten password". This signs out only your own devices. A player who forgot theirs: Master Control → Reset password.
