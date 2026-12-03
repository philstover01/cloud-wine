# Contributing to Cloud Wine

Thank you for looking. Cloud Wine is a small household app; fixes, clearer wording and well-scoped features are all welcome.

## Before you start
- For anything larger than a small fix, open an issue first and say what you have in mind. [docs/ROADMAP.md](docs/ROADMAP.md) is the shape of the product and lists what is out of scope for now.
- Much of the code is written by scheduled Claude Code sessions working through [docs/ops/QUEUE.md](docs/ops/QUEUE.md). If a ticket there is `in-progress` or `in-review`, someone is already on it.

## Set up
You need Node.js 22 or newer (20.9 is the minimum) and Git.

```sh
git clone https://github.com/philstover01/cloud-wine.git
cd cloud-wine
npm ci
npm run demo
```

`npm run demo` starts the app on a sample cellar with no account or key. `npm run dev` starts it on your own `data/` folder instead.

## Check your work
All five must pass before a pull request; CI runs the same commands.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

## Rules of the house
- **Tests come with the change.** Every change adds or updates tests (Vitest, in `tests/`). Tests never touch the network or a real AI provider: use the stub provider and the fixtures in `lib/ai/stub/`.
- **Two doors.** Only `lib/db/` may import the database driver or Drizzle, and only `lib/ai/` may import an AI SDK. Everything else goes through them. After changing `lib/db/schema.ts`, run `npm run db:generate` and commit the new file in `drizzle/`.
- **Nothing private in the repository.** No secrets, tokens or personal data, in code, fixtures or logs. Nothing under `data/`. Keys belong in `.env.local`, which is never committed.
- **Original sample data only.** Do not copy text from wine critics or other sources into fixtures, and do not use real wineries in sample data; invent them.
- **No hosted services.** The app runs on its owner's machine. Do not add a dependency on a hosting platform, a hosted database or a service that needs an API key to show the page. Fonts are bundled, so the app asks nothing of Google.
- **Follow [DESIGN.md](DESIGN.md) for anything on screen**: the palette and type, a word with every status colour, sentence case, plain language, tap targets of at least 44px, and a layout that works on a phone at 375px wide.

[CLAUDE.md](CLAUDE.md) has a map of where things live in the code.

## Pull requests
- One change per pull request, branched from `main`.
- Say what changed, how you checked it, and any decision you made along the way.
- Pull requests are merged with a merge commit, not squashed.

## Screenshots in the README
They are taken from `npm run demo` at phone size (390 by 844, light mode): the cellar home, a wine's page and the full log, saved in `docs/screenshots/`. If your change alters one of those screens, retake it.

## Reporting a problem
Open an issue with what you did, what you expected and what happened. Leave out anything private: no keys, no sign-in files, and no cellar data you would not want public.

## Licence
Cloud Wine is [MIT-licensed](LICENSE). By contributing you agree that your contribution is under the same licence.
