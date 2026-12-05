# Cloud Wine

An open-source, self-hosted wine cellar app for a household.

Photograph a bottle. Cloud Wine reads the label, researches the wine on the web, and tells you when to drink it, how confident it is, and why. Mark bottles off as you drink them, keep a log of everything you have ever opened, and see what needs drinking soon.

It runs on a computer you own and is used from your phones. The AI features are meant to run on **your own ChatGPT plan** through Sign in with ChatGPT, so there are no metered API keys to manage. An API key can be used instead.

> Status: early build. Some of what is described here is still on its way; see [What works today](#what-works-today).

<p>
  <img src="docs/screenshots/cellar.png" width="260" alt="The cellar home: a strip of wines to drink soon, then every wine in the cellar with its status, most urgent first">
  <img src="docs/screenshots/wine.png" width="260" alt="A wine's page: its drinking window on a timeline with today marked, the confidence, the reason and the source">
  <img src="docs/screenshots/log.png" width="260" alt="The full log: every bottle in the cellar and every bottle opened, with export to CSV and JSON">
</p>

The screenshots are the demo's sample cellar. Every wine in it is invented.

## Try it
You need [Node.js](https://nodejs.org) 22 or newer (20.9 is the minimum) and Git.

```sh
git clone https://github.com/philstover01/cloud-wine.git
cd cloud-wine
npm ci
npm run demo
```

Then open http://localhost:3000 on the same computer. The demo is a sample cellar of 30 invented bottles answered by a built-in stub: no sign-in, no pairing, no key, nothing sent anywhere. (Only the browser on that computer is let straight in. Any other device is asked to pair, as it would be with a real cellar.) It keeps its own database in the system's temporary folder, never your real one, and starts from the same sample every time, so anything you add is gone at the next start.

## Quick start with your own cellar
```sh
cp .env.example .env.local
npm run build
npm start
```

Leave that running. Cloud Wine is private to your household, so a browser sees nothing until it has been paired with a person, and that includes the browser on the computer itself. In a second terminal, in the same folder, add yourself and make a one-time pairing code:

```sh
npm run member -- add "Rosa"
npm run member -- pair "Rosa"
```

Open http://localhost:3000. It lands on a page headed "Pair this device": type the code, and you are in. Add a bottle. (The same two steps are on the page at http://127.0.0.1:3000/host/members, which opens only on the computer itself. With `AI_PROVIDER=chatgpt` a person is added by signing in, not by name. [Section 4 of docs/SELF_HOST.md](docs/SELF_HOST.md#4-build-start-and-pair) has the whole of it.)

Your cellar is kept in `data/`: one SQLite file and a folder of label photos. Nothing is sent to a hosting service, and `data/` is never committed.

Out of the box `AI_PROVIDER` is `stub`, which answers with built-in sample wines so you can look around without an account. For real label reading and research, pick a provider in `.env.local`:

| `AI_PROVIDER` | What it uses | What you need |
|---|---|---|
| `stub` (default) | Built-in sample answers | Nothing |
| `openai` | The OpenAI API, billed to your API account | `OPENAI_API_KEY` in `.env.local` |
| `chatgpt` | Your ChatGPT plan, through Sign in with ChatGPT | A sign-in on the machine that runs the app; see below |

To keep it running on an always-on Mac, back it up, and reach it from your phones as a home-screen app, follow [docs/SELF_HOST.md](docs/SELF_HOST.md).

## How Sign in with ChatGPT is used
Sign in with ChatGPT lets an open-source, locally hosted app run AI requests on the plan of the person who signs in. Cloud Wine uses it for three things: reading a label photo, researching a wine's drinking window on the web, and suggesting what to open.

- **You sign in on the computer that runs the app.** The sign-in finishes at an address on that computer (`127.0.0.1`), so it happens in a browser there, started with `npm run signin`. It cannot be done from a phone.
- **Each person in the household signs in once**, and becomes a member with their own saved sign-in.
- **Phones pair instead.** The computer shows a one-time code or link for a member; opening it on a phone ties that phone to that member. A phone that has not been paired cannot see the cellar.
- **One person's plan is never used for another person's requests.** A request uses the plan of the member whose device made it. Research that runs in the background uses the plan of the member who queued it. If that plan is not available, the work waits and says why; it does not borrow someone else's.
- **What is kept, and where.** The sign-in is saved in a file only your account on that computer can read, inside the data folder. It is never put in the browser, the logs or the repository. Signing out withdraws it with OpenAI and removes it from the computer.
- **What it does not do.** It gives Cloud Wine no access to your ChatGPT conversations. There is no client secret and no key belonging to this project: the app talks to OpenAI directly from your computer.
- **If your plan cannot be used** for a request, Cloud Wine can fall back to an API key when you have set one; otherwise it tells you plainly.

The details the code follows are in [docs/reference/siwc/README.md](docs/reference/siwc/README.md).

## What works today
- Adding bottles by photo, several in a row, or by typing; editing a wine later.
- Drinking windows with a confidence level, a one-line reason and sources; researching again; setting your own dates.
- The cellar sorted by what most needs drinking, with search and filters; a page for each wine; marking a bottle opened with a rating and a note; the full log, with export to CSV and JSON.
- Household members and pairing: each phone or browser is paired once with a person, from the computer that runs the app.
- The map of where your wines come from, "What should we open?", events, and import from CellarTracker or InVintory.
- What the cellar is worth: an estimated retail price per bottle from the research (an estimate, not an appraisal), what you paid where you noted it, and a value screen that shows which valuable bottles are past their best.
- The `stub`, `openai` and `chatgpt` providers (Sign in with ChatGPT, with `npm run signin`), and the demo.

The plan is in [docs/ROADMAP.md](docs/ROADMAP.md).

## Documentation
- [docs/SELF_HOST.md](docs/SELF_HOST.md) — install it on your own Mac, back it up, and reach it from your phones
- [docs/ROADMAP.md](docs/ROADMAP.md) — product roadmap
- [DESIGN.md](DESIGN.md) — brand and interface rules
- [CONTRIBUTING.md](CONTRIBUTING.md) — how to work on the code
- [docs/ops/](docs/ops/) — how the unattended build workers operate

## License
[MIT](LICENSE)
