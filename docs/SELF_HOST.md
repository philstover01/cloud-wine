# Run Cloud Wine on your own machine

Cloud Wine runs on a computer you own and is used from your phones as a home-screen web app. This guide sets it up on an always-on Mac (a Mac mini is ideal): install, start it whenever the Mac starts, back up the data, and reach it from your phones over Tailscale.

Everything lives in two places: the folder you clone the code into, and the data folder inside it (`data/`: one SQLite file and the label photos). Nothing is sent to a hosting service.

> These steps have been followed from start to finish on a real Mac mini with an iPhone. If a step does not behave as described, please open an issue.

## 1. What you need

- A Mac that stays on, with an admin account you can log in to.
- [Node.js](https://nodejs.org) 22 or newer (20.9 is the minimum). The installer from nodejs.org works, or `brew install node` if you use Homebrew.
- Git and Apple's command line tools:

```sh
xcode-select --install
```

Check that both are there:

```sh
node --version
git --version
```

## 2. Install

```sh
cd ~
git clone https://github.com/philstover01/cloud-wine.git
cd cloud-wine
npm ci
```

`npm ci` prints a few "deprecated" and "vulnerabilities" lines; they are about tools used to build the app and can be passed over.

**About install scripts.** Newer versions of npm run a package's install script only when the project names that package. Cloud Wine names the ones it needs in `package.json`, under `allowScripts`: `better-sqlite3` (the database; its script fetches or compiles the part that talks to SQLite) and `esbuild` (a build tool, three versions of it). `fsevents`, a Mac-only helper used while developing, is named as not needing its script. So `npm ci` should print no `install-scripts` or `allowScripts` warning. If it does print one, a package has changed since this was written; `npm install-scripts ls` shows which, and the app will not start until `better-sqlite3` is allowed, so please open an issue.

## 3. Configure

Settings live in `.env.local`, which is never committed.

```sh
cp .env.example .env.local
```

Open `.env.local` in a text editor. The defaults work as they are:

| Setting | Default | What it does |
|---|---|---|
| `DATA_DIR` | `./data` | Where the SQLite file and label photos live. |
| `AI_PROVIDER` | `stub` | `stub` uses built-in sample answers and needs no account. `chatgpt` uses your ChatGPT plan (see below). `openai` uses an API key. Details are in `.env.example`. |
| `RESEARCH_PACE_SECONDS` | `2` | How long the research queue waits between one wine and the next. Wines waiting for research are kept in the database, so the queue carries on after a restart. |

Keep API keys and anything else private in `.env.local` only.

The data folder is private to your macOS account. Cloud Wine creates `DATA_DIR`, the database, the label photos and the sign-ins so that only you can open them (folders `drwx------`, files `-rw-------`), and puts that right each time it starts if an older install left them open. Other accounts on the same Mac cannot read your cellar. Check with `ls -la data` once the app has run.

### Sign in with ChatGPT

With `AI_PROVIDER=chatgpt`, Cloud Wine reads labels and researches wines on your own ChatGPT plan. Each person in the household signs in once, **in a browser on the Mac that runs Cloud Wine** (ChatGPT sends the browser back to `127.0.0.1`, so this cannot be done from a phone):

```sh
npm run signin
```

or, once the app is running, open http://127.0.0.1:3000/host/signin on the Mac. That page only opens on the Mac itself; from a phone it does not exist.

- `npm run signin -- --list` shows who is signed in.
- `npm run signin -- --sign-out you@example.com` signs someone out and revokes Cloud Wine's access.
- If nobody uses the app for 30 days, the sign-in lapses; sign in again the same way.
- Signing in also adds the person to the household (section 4).
- Sign-ins are stored in `DATA_DIR/credentials/` as files only your macOS user can read. They are part of the DATA_DIR backup, so treat backups as private.

## 4. Build, start and pair

Cloud Wine is private to your household: a phone or browser sees nothing until it has been **paired** with a person. Pairing is done from the Mac, once per device, and that includes the browser on the Mac itself. So the order is: start the app, add the people, pair, and only then open it.

1. **Build and start.**

```sh
npm run build && npm start
```

   Leave this Terminal window running and open a second one in the `cloud-wine` folder for the next steps. The app listens on the Mac itself only (`127.0.0.1`); phones reach it through Tailscale in section 7. Do not start it on a network address: the sign-in page relies on this.

2. **Add the people.**
   - With `AI_PROVIDER=chatgpt`, signing in (section 3) adds the person. Their label reading and research then run on their own ChatGPT plan, never on anyone else's.
   - With `AI_PROVIDER=stub` or `openai`, add each person by name: `npm run member -- add "Rosa"`.
3. **Make a pairing code.** Run `npm run member -- pair "Rosa"`, or open http://127.0.0.1:3000/host/members on the Mac and choose "Pair a device" beside the person. (That household page needs no pairing, and only opens on the Mac itself.) The code works once and lasts ten minutes.
4. **Open the app and enter the code.** Open http://localhost:3000 on the Mac. A browser that is not paired yet does not see the cellar: it lands on a page headed **Pair this device**. That is expected. Type the code, and you should see Cloud Wine.

Phones are paired the same way once they can reach the app (section 8): make a code for the person, open Cloud Wine on the phone, type the code on "Pair this device". A device stays paired for about a year of use.

- `npm run member -- list` shows everyone and their paired devices.
- To unpair a lost or old phone, use "Unpair" on the household page, or `npm run member -- unpair <device id>`. It is asked for a code again at once.
- To remove a person, use "Remove" on the household page, or `npm run member -- remove "Rosa"`. While they still have paired devices you are asked first (in the terminal, add `--yes`); their devices are unpaired with them. The cellar is not changed. A person who joined by signing in with ChatGPT cannot be removed this way yet: sign them out and unpair their devices.
- If you added someone by hand and they later sign in with ChatGPT, they are in the household twice: once by the name you typed, once by their email. The household and sign-in pages offer "Move devices here" beside the signed-in person, which hands the phones already paired to them, with nothing to pair again; in the terminal it is `npm run member -- move "Rosa" "rosa@example.com"`. Then remove the hand-added name.

When everything works, press Control-C in the first Terminal window to stop the app; the next section starts it for good.

## 5. Start whenever the Mac starts

macOS starts background programs with launchd. The template in `deploy/macos/com.cloudwine.app.plist` starts Cloud Wine **when you log in** to your macOS account, and restarts it if it ever stops.

It does not start when the Mac is switched on. After a restart or a power cut, a Mac waits at the login window, and until someone logs in Cloud Wine is not running and no phone can reach it. Step 3 below makes the Mac log in by itself, which is what turns "at login" into "whenever the Mac starts". Do not skip it.

1. **Install the launchd agent.** From the `cloud-wine` folder, fill in the template and load it:

```sh
mkdir -p ~/Library/LaunchAgents ~/Library/Logs
sed -e "s|__REPO_DIR__|$(pwd)|g" \
    -e "s|__NODE_BIN_DIR__|$(dirname "$(command -v node)")|g" \
    -e "s|__HOME__|$HOME|g" \
    deploy/macos/com.cloudwine.app.plist > ~/Library/LaunchAgents/com.cloudwine.app.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.cloudwine.app.plist
```

2. **Check that it is running.**

```sh
curl -I http://127.0.0.1:3000
tail -n 20 ~/Library/Logs/cloud-wine.log
```

   `curl` should answer with a first line starting `HTTP/` (a redirect to the pairing page is fine: `curl` is not a paired device). Started this way, the app listens on the Mac itself only (`127.0.0.1`).

3. **Turn on automatic login.** **System Settings → Users & Groups → Automatically log in as** → your account. This option is unavailable while FileVault is on; with FileVault you have to log in by hand after every restart before Cloud Wine comes back.

4. **Keep the Mac awake, and have it restart after a power cut.**

```sh
sudo pmset -a sleep 0 autorestart 1
```

5. **Try it.** Restart the Mac, do not touch it, and after a minute or two open Cloud Wine from another device (or run the `curl` line from step 2 once you are back at the Mac).

Useful commands later:

```sh
# restart the app
launchctl kickstart -k gui/$(id -u)/com.cloudwine.app
# stop it and remove it from start-up
launchctl bootout gui/$(id -u)/com.cloudwine.app
```

## 6. Back up your cellar

Your cellar is the `data/` folder. The backup script makes a dated copy of it:

```sh
npm run backup
```

This writes `~/cloud-wine-backups/cloud-wine-YYYY-MM-DD` and keeps the newest 14 copies. It is safe to run while the app is in use: the database is snapshotted with the `sqlite3` tool that ships with macOS.

A second backup on the same day does not replace the first. It gets the time added to its name, `cloud-wine-YYYY-MM-DD-HHMMSS` (for example `cloud-wine-2026-12-03-153000` for half past three in the afternoon), so a backup you make by hand before an update sits beside the nightly one. Each copy counts towards the 14.

Backups hold everything the data folder does, including the sign-ins, so they are made for your macOS account only: the script creates `~/cloud-wine-backups` and every copy in it with folders `drwx------` and files `-rw-------`. A backup folder that already existed is left as it was (it may be a shared drive); only the copies inside are closed. If you made backups with an earlier version, close the old ones once:

```sh
chmod -R go-rwx ~/cloud-wine-backups
```

A drive formatted for Windows (exFAT, FAT) has no such permissions; anyone who can open the drive can read a backup kept there.

Options:

```sh
# put the copies somewhere else (an external drive, a synced folder)
npm run backup -- --to /Volumes/Backup/cloud-wine
# keep 30 copies instead of 14 (0 keeps them all)
npm run backup -- --keep 30
```

`BACKUP_DIR` sets the destination the same way as `--to`. If you changed `DATA_DIR` in `.env.local`, pass the same value to the script, for example `DATA_DIR=/path/to/data npm run backup`.

### Back up every night

The second template runs the backup at 3:30 every night:

```sh
sed -e "s|__REPO_DIR__|$(pwd)|g" \
    -e "s|__NODE_BIN_DIR__|$(dirname "$(command -v node)")|g" \
    -e "s|__HOME__|$HOME|g" \
    deploy/macos/com.cloudwine.backup.plist > ~/Library/LaunchAgents/com.cloudwine.backup.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.cloudwine.backup.plist
```

Run it once now to make sure it works, then look at the result:

```sh
launchctl kickstart gui/$(id -u)/com.cloudwine.backup
cat ~/Library/Logs/cloud-wine-backup.log
ls -l ~/cloud-wine-backups
```

If you already backed up today, the new copy is the one with the time in its name.

A copy on the same disk protects you from mistakes, not from a failed disk. Also include `~/cloud-wine-backups` in Time Machine, or point `--to` at an external drive or a folder that syncs elsewhere. If the destination is an external drive or a protected folder such as Documents, macOS may ask you to give Node access the first time.

### Restore

```sh
launchctl bootout gui/$(id -u)/com.cloudwine.app
mv data data-before-restore
cp -R ~/cloud-wine-backups/cloud-wine-YYYY-MM-DD data
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.cloudwine.app.plist
```

Replace `YYYY-MM-DD` with the copy you want (include the time if its name has one). Once you are happy with the result, delete `data-before-restore`.

## 7. Reach it from your phones with Tailscale

[Tailscale](https://tailscale.com) joins your Mac and your phones into a private network that only your devices can see. It also gives the app a real HTTPS address, which phones require before they allow the camera and a proper home-screen install.

1. Create a Tailscale account (the free personal plan is enough) and install Tailscale on the Mac and on each phone. Sign in to the same account everywhere.
2. In the Tailscale admin console, open **DNS** and turn on **MagicDNS** and **HTTPS Certificates**.
3. On the Mac, check what Tailscale is already serving. On a Mac that has not used `tailscale serve` or Funnel before, both commands print "No serve config":

```sh
tailscale serve status
tailscale funnel status
```

   If the `tailscale` command is not found, the Mac App Store version keeps it inside the app. Run this once, then repeat the two commands above:

```sh
alias tailscale="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
```

   If either command lists something, the Mac already has a configuration, perhaps from another project. **Funnel** in particular publishes an address to the whole internet, which is not what you want for your cellar. If nothing else on this Mac depends on it, clear it before going on:

```sh
tailscale funnel reset
tailscale serve reset
```

   If something else does depend on it, leave it, and make sure port 443 is free for Cloud Wine or pick another with `tailscale serve --bg --https=8443 3000`.

4. Put HTTPS in front of the app, and look at the result:

```sh
tailscale serve --bg 3000
tailscale serve status
```

   `tailscale serve status` prints the address, which looks like `https://your-mac.your-tailnet.ts.net`, and beside it must read **(tailnet only)**:

```
https://your-mac.your-tailnet.ts.net (tailnet only)
|-- / proxy http://127.0.0.1:3000
```

   "Tailnet only" means that only devices signed in to your Tailscale network can open it; it is not on the public internet. If it reads "Funnel on" instead, run `tailscale funnel reset` and then the two commands above again. The `--bg` setting is remembered across restarts.

5. Check the certificate from the Mac, using the address `serve status` printed:

```sh
curl -I https://your-mac.your-tailnet.ts.net
```

   A first line starting `HTTP/` (a redirect to `/pair` is fine) means the address and its certificate work. The first request can take up to a minute while Tailscale fetches the certificate. An error that mentions the certificate means **HTTPS Certificates** is not on yet (step 2); "could not resolve host" means **MagicDNS** is not on, or Tailscale is not connected.

6. Set Tailscale on the Mac to start at login (Tailscale menu → Settings), so the address comes back after a restart.

## 8. Add it to your home screens

With Tailscale connected on the phone, open the `https://…ts.net` address. The phone lands on **Pair this device**: make a code for its owner on the Mac (section 4, step 3) and type it in.

**iPhone with iCloud Private Relay.** Safari may show a notice that Private Relay cannot be used for this site, with a **Show IP Address** button. This is expected, and safe to accept. Private Relay hides your address from websites on the public internet by passing traffic through Apple; your Cloud Wine address is private to your Tailscale network, so Apple's relay cannot reach it. Tap **Show IP Address**: the only thing shown is the phone's Tailscale address, and the only computer that sees it is your own Mac. Nothing changes for other websites.

Then add it to the home screen:

- **iPhone:** in Safari, tap Share → **Add to Home Screen**.
- **Android:** in Chrome, tap the menu → **Add to Home screen** (or **Install app**).

Cloud Wine then opens full screen from its own icon. If the home-screen app shows "Pair this device" the first time it opens, make one more code and type it there. The first time you add a bottle, allow camera access.

### The map and OpenStreetMap

The map screen draws its background from [OpenStreetMap](https://www.openstreetmap.org/copyright). When someone opens the map, their phone asks `tile.openstreetmap.org` for map pictures directly, so OpenStreetMap sees that phone's internet address and which part of the world it is looking at. Nothing about your wines is sent: the marks and counts are drawn by the app itself. No account or key is needed, and no other screen makes this request. Without a connection the marks and the list of places still work on a blank background.

## 9. Update to a newer version

One command does it:

```sh
cd ~/cloud-wine
npm run update
```

What it does, in order:

1. Checks that no file of the app was changed in this folder. If one was, it stops and lists them. Your data folder and `.env.local` do not count.
2. Asks GitHub whether there is a newer version. If there is not, it says "Already up to date" and stops; nothing is touched and no backup is made.
3. Backs up your cellar, the same way as `npm run backup` (section 6).
4. Fetches the new version (`git pull --ff-only`) and installs its packages (`npm ci`).
5. Builds the new version. It is built once in a folder of its own first, which the running app does not read, so a version that does not build never reaches the app you are using.
6. Restarts the app, if it runs as the launchd service from section 5. If it does not, the command says so and tells you how to restart it yourself.

At the end it prints the version it started from and the one it ended on, and whether the app answered on the Mac:

```
Updated from 4082186 to 9c1e2aa.
The app was restarted and answers on http://127.0.0.1:3000.
```

If the packages cannot be installed or the new version does not build, the app keeps running as it was, the code is put back to the version that was running, and the command says what went wrong. Try again after the next release, or open an issue.

If you changed the port in the launchd file, tell the command which one to ask afterwards: `PORT=3100 npm run update`. If you moved `DATA_DIR` or the backup folder, pass them as you do to the backup (section 6).

### Update every night (optional)

A third template runs the update at 4:15 every night, after the nightly backup. Most nights there is nothing new and it does nothing. When there is a new version, the app restarts by itself, which takes a few seconds.

Leave this out if you would rather choose when to update: a new version then arrives without you having looked at it.

```sh
sed -e "s|__REPO_DIR__|$(pwd)|g" \
    -e "s|__NODE_BIN_DIR__|$(dirname "$(command -v node)")|g" \
    -e "s|__HOME__|$HOME|g" \
    deploy/macos/com.cloudwine.update.plist > ~/Library/LaunchAgents/com.cloudwine.update.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.cloudwine.update.plist
```

Run it once now, then read what it did:

```sh
launchctl kickstart gui/$(id -u)/com.cloudwine.update
cat ~/Library/Logs/cloud-wine-update.log
```

To stop updating every night:

```sh
launchctl bootout gui/$(id -u)/com.cloudwine.update
rm ~/Library/LaunchAgents/com.cloudwine.update.plist
```

## If something is not working

| Symptom | Try |
|---|---|
| The page does not load on the Mac | `tail -n 50 ~/Library/Logs/cloud-wine.log`. If it mentions a missing build, run `npm run build` and restart the app. |
| The browser shows "Pair this device" | Expected for a device that is not paired yet: make a code on the Mac (section 4, step 3). |
| It works on the Mac but not on a phone | Check that Tailscale is connected on the phone, and run `tailscale serve status` on the Mac: it should list the address with "(tailnet only)". Then try `curl -I` on that address from the Mac (section 7, step 5). |
| Safari says Private Relay is unavailable for the site | Expected for a private address; tap "Show IP Address" (section 8). |
| The camera does not open on a phone | Use the `https://…ts.net` address, not an `http://` one. |
| Port 3000 is already in use | Change `3000` in `~/Library/LaunchAgents/com.cloudwine.app.plist`, restart the app, and run `tailscale serve --bg` with the new port. |
| The app is gone after a restart | It starts when you log in, not when the Mac is switched on: check automatic login (section 5, step 3), then `launchctl print gui/$(id -u)/com.cloudwine.app`. |
