# Cloud Wine — notes for Claude Code

An open-source, self-hosted household wine cellar app. This repo is public.

Read before working:
1. [DESIGN.md](DESIGN.md) — brand and interface rules. Binding for anything visual.
2. [docs/ops/AGENT_OPS.md](docs/ops/AGENT_OPS.md) — standing orders for unattended workers: stack, run loop, decision rule, hard lines.
3. [docs/ops/QUEUE.md](docs/ops/QUEUE.md) — the ticket queue. [docs/ROADMAP.md](docs/ROADMAP.md) is the shape of the product.

## Commands
```
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```
All five must pass before a PR. `npm run dev` starts the app locally.

## Layout
- `app/` — Next.js App Router pages, layout, web manifest and icons.
- `components/` — shared UI.
- `app/globals.css` — Tailwind theme tokens copied from DESIGN.md (`bg-canvas`, `text-burgundy`, `font-display`, `text-status-ready`, …).
- `tests/` — Vitest. Tests never touch the network or a real AI provider.
- `scripts/generate-icons.mjs` — regenerates the app icons (see the header comment).
- `lib/db/` and `lib/ai/` (arriving in CW-02 and CW-03) are the only places that may import a database driver or an AI SDK.

## Rules worth repeating
- Never commit secrets, personal data, or anything under `data/`.
- Fonts are bundled from `@fontsource` packages so the app makes no requests to Google at build or run time.
- Parisienne is for the wordmark and at most one display heading per screen.
