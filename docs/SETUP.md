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
- If the gatekeeper code changes: paste the new `server/Code.gs`, save, then **Deploy** → **Manage deployments** → pencil → Version: **New version** → **Deploy**. The link stays the same.
