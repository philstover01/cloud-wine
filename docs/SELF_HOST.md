# Run Cloud Wine on your own machine

Cloud Wine runs on a computer you own and is used from your phones as a home-screen web app. This guide sets it up on an always-on Mac (a Mac mini is ideal): install, start on boot, back up the data, and reach it from your phones over Tailscale.

Everything lives in two places: the folder you clone the code into, and the data folder inside it (`data/`: one SQLite file and the label photos). Nothing is sent to a hosting service.

> These steps were written for macOS and reviewed, but not yet run end to end on a real Mac. If a step does not behave as described, please open an issue.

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

### Sign in with ChatGPT

With `AI_PROVIDER=chatgpt`, Cloud Wine reads labels and researches wines on your own ChatGPT plan. Each person in the household signs in once, **in a browser on the Mac that runs Cloud Wine** (ChatGPT sends the browser back to `127.0.0.1`, so this cannot be done from a phone):

```sh
npm run signin
```

or, once the app is running, open http://127.0.0.1:3000/host/signin on the Mac. That page only opens on the Mac itself; from a phone it does not exist.

- `npm run signin -- --list` shows who is signed in.
- `npm run signin -- --sign-out you@example.com` signs someone out and revokes Cloud Wine's access.
- If nobody uses the app for 30 days, the sign-in lapses; sign in again the same way.
- Sign-ins are stored in `DATA_DIR/credentials/` as files only your macOS user can read. They are part of the DATA_DIR backup, so treat backups as private.

### The household and pairing phones

Cloud Wine is private to your household: a phone or browser sees nothing until it has been **paired** with a person. Pairing is done from the Mac, once per device.

1. **Add the people.**
   - With `AI_PROVIDER=chatgpt`, signing in (above) adds the person. Their label reading and research then run on their own ChatGPT plan, never on anyone else's.
   - With `AI_PROVIDER=stub` or `openai`, add each person by name: `npm run member -- add "Rosa"`.
2. **Make a pairing code.** On the Mac, once the app is running, open http://127.0.0.1:3000/host/members and choose "Pair a device" beside the person, or run `npm run member -- pair "Rosa"`. The code works once and lasts ten minutes.
3. **Enter it on the phone.** Open Cloud Wine on the phone (section 7 below). An unpaired phone is shown the pairing page; type the code. The phone stays paired for about a year of use.

To use Cloud Wine in a browser on the Mac itself, pair that browser the same way.

- `npm run member -- list` shows everyone and their paired devices.
- To unpair a lost or old phone, use "Unpair" on the household page, or `npm run member -- unpair <device id>`. It is asked for a code again at once.
- The household page, like the sign-in page, only opens on the Mac itself.

## 4. Build and start

```sh
npm run build && npm start
```

Open http://localhost:3000 on the Mac. You should see Cloud Wine. The app listens on the Mac itself only (`127.0.0.1`); phones reach it through Tailscale in step 7. Do not start it on a network address: the sign-in page relies on this. Press Control-C to stop it; the next step starts it for good.

## 5. Start on boot

macOS starts background programs with launchd. The template in `deploy/macos/com.cloudwine.app.plist` starts Cloud Wine when you log in and restarts it if it ever stops.

From the `cloud-wine` folder, fill in the template and load it:

```sh
mkdir -p ~/Library/LaunchAgents ~/Library/Logs
sed -e "s|__REPO_DIR__|$(pwd)|g" \
    -e "s|__NODE_BIN_DIR__|$(dirname "$(command -v node)")|g" \
    -e "s|__HOME__|$HOME|g" \
    deploy/macos/com.cloudwine.app.plist > ~/Library/LaunchAgents/com.cloudwine.app.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.cloudwine.app.plist
```

Check that it is running:

```sh
curl -I http://127.0.0.1:3000
tail -n 20 ~/Library/Logs/cloud-wine.log
```

Started this way, the app listens on the Mac itself only (`127.0.0.1`). Phones reach it through Tailscale in step 7.

Because this starts at login, set the Mac to log in and recover by itself:

- **System Settings → Users & Groups → Automatically log in as** → your account. (This option is unavailable while FileVault is on.)
- Keep the Mac awake and have it restart after a power cut:

```sh
sudo pmset -a sleep 0 autorestart 1
```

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
ls ~/cloud-wine-backups
```

A copy on the same disk protects you from mistakes, not from a failed disk. Also include `~/cloud-wine-backups` in Time Machine, or point `--to` at an external drive or a folder that syncs elsewhere. If the destination is an external drive or a protected folder such as Documents, macOS may ask you to give Node access the first time.

### Restore

```sh
launchctl bootout gui/$(id -u)/com.cloudwine.app
mv data data-before-restore
cp -R ~/cloud-wine-backups/cloud-wine-YYYY-MM-DD data
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.cloudwine.app.plist
```

Replace `YYYY-MM-DD` with the copy you want. Once you are happy with the result, delete `data-before-restore`.

## 7. Reach it from your phones with Tailscale

[Tailscale](https://tailscale.com) joins your Mac and your phones into a private network that only your devices can see. It also gives the app a real HTTPS address, which phones require before they allow the camera and a proper home-screen install.

1. Create a Tailscale account (the free personal plan is enough) and install Tailscale on the Mac and on each phone. Sign in to the same account everywhere.
2. In the Tailscale admin console, open **DNS** and turn on **MagicDNS** and **HTTPS Certificates**.
3. On the Mac, put HTTPS in front of the app:

```sh
tailscale serve --bg 3000
tailscale serve status
```

If the `tailscale` command is not found, the Mac App Store version keeps it inside the app. Run this once, then repeat the two commands above:

```sh
alias tailscale="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
```

`tailscale serve status` prints the address, which looks like `https://your-mac.your-tailnet.ts.net`. The `--bg` setting is remembered across restarts. Only devices signed in to your Tailscale network can open it; it is not on the public internet.

4. Set Tailscale on the Mac to start at login (Tailscale menu → Settings), so the address comes back after a restart.

## 8. Add it to your home screens

With Tailscale connected on the phone, open the `https://…ts.net` address.

- **iPhone:** in Safari, tap Share → **Add to Home Screen**.
- **Android:** in Chrome, tap the menu → **Add to Home screen** (or **Install app**).

Cloud Wine then opens full screen from its own icon. The first time you add a bottle, allow camera access.

### The map and OpenStreetMap

The map screen draws its background from [OpenStreetMap](https://www.openstreetmap.org/copyright). When someone opens the map, their phone asks `tile.openstreetmap.org` for map pictures directly, so OpenStreetMap sees that phone's internet address and which part of the world it is looking at. Nothing about your wines is sent: the marks and counts are drawn by the app itself. No account or key is needed, and no other screen makes this request. Without a connection the marks and the list of places still work on a blank background.

## 9. Update to a newer version

```sh
cd ~/cloud-wine
npm run backup
git pull
npm ci
npm run build
launchctl kickstart -k gui/$(id -u)/com.cloudwine.app
```

## If something is not working

| Symptom | Try |
|---|---|
| The page does not load on the Mac | `tail -n 50 ~/Library/Logs/cloud-wine.log`. If it mentions a missing build, run `npm run build` and restart the app. |
| It works on the Mac but not on a phone | Check that Tailscale is connected on the phone, and run `tailscale serve status` on the Mac. |
| The camera does not open on a phone | Use the `https://…ts.net` address, not an `http://` one. |
| Port 3000 is already in use | Change `3000` in `~/Library/LaunchAgents/com.cloudwine.app.plist`, restart the app, and run `tailscale serve --bg` with the new port. |
| The app is gone after a restart | Check automatic login (step 5), then `launchctl print gui/$(id -u)/com.cloudwine.app`. |
