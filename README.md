# Cloud Wine

An open-source, self-hosted wine cellar app for a household.

Photograph a bottle. Cloud Wine reads the label, researches the wine on the web, and tells you when to drink it, how confident it is, and why. Mark bottles off as you drink them, see everything you've ever logged on a map, and ask what to open for dinner.

AI features run on **your own ChatGPT subscription** through Sign in with ChatGPT, so there are no metered API keys to manage. An API key can be used instead.

> Status: early build. See [docs/ROADMAP.md](docs/ROADMAP.md).

## Try it
```
npm ci
npm run demo
```
Then open http://localhost:3000. The demo is a sample cellar of 30 invented bottles answered by a built-in stub: no sign-in, no key, nothing sent anywhere. It keeps its own database in the system's temporary folder, never your real one, and starts from the same sample every time, so anything you add is gone at the next start.

## How it runs
Cloud Wine is designed to run on a computer you own (for example an always-on Mac mini) and be used from your phones as a home-screen web app. Data stays on that machine: a single SQLite file and a folder of label photos.

## Documentation
- [DESIGN.md](DESIGN.md) — brand and interface rules
- [docs/SELF_HOST.md](docs/SELF_HOST.md) — install it on your own Mac, back it up, and reach it from your phones
- [docs/ROADMAP.md](docs/ROADMAP.md) — product roadmap
- [docs/ops/](docs/ops/) — how the unattended build workers operate

## Licence
MIT
